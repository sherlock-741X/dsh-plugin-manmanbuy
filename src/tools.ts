/** 5 个工具（契约 §10）：mmb_search / mmb_trend / mmb_prom / mmb_token / mmb_status。
 *
 *  一条纪律贯穿全文：**只读、不判断**。插件只搬数据、标注口径、如实报错；
 *  「这个点是不是脏数据、现在划不划算」留给调用方（契约 L-8）。
 *
 *  业务实现写成纯函数（`createToolHandlers`），`defineTool` 只做薄包装；
 *  路由（routes.ts）复用同一份实现，不写第二套（U-12.3d）。离线烟测也从这里注入假 post。
 */
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { CONFIG_DEFAULTS, baseUrlOf, timeoutOf, type Config } from './config.js'
import { createEndpoints, type Json } from './endpoints.js'
import { proxyHost, type Transport } from './http.js'
import { decoratePoints, parseMsDate, parseSeries, type CaliberPoint } from './parse.js'
import { probeNow, recordUnexpectedResponse, type ProbeOutcome } from './probe.js'
import {
  CALIBER_NOTE,
  DEV_ID_RE,
  SESSION_RE,
  emptyEnvelope,
  errorEnvelope,
  errText,
  isMmbError,
  maskSecrets,
  numOrNull,
  okEnvelope,
  withElapsed,
  type Caliber,
  type Envelope,
} from './shared.js'
import { deadText, classifySession, type SessionClass } from './session.js'
import {
  devIdMeta,
  effectiveProbeIntervalMin,
  effectiveProxy,
  loadDevId,
  loadState,
  loadToken,
  markImportUserSet,
  patchState,
  recordConclusion,
  saveDevId,
  saveToken,
  tokenMeta,
} from './store.js'

export interface SchedulerLike {
  refresh(): void
  status(): { interval_min: number; next_at: string | null; last_check_at: string | null; result: string | null; elapsed_ms: number | null }
}

export interface ToolDeps {
  post: Transport
  scheduler?: SchedulerLike
}

export interface ToolHandlers {
  search(args: Record<string, unknown>): Promise<Envelope>
  trend(args: Record<string, unknown>): Promise<Envelope>
  prom(args: Record<string, unknown>): Promise<Envelope>
  token(args: Record<string, unknown>): Promise<Envelope>
  status(args: Record<string, unknown>): Promise<Envelope>
}

/** 搜索行的白名单投影（契约 §10.2）：只保留行里实际存在的键。 */
const SEARCH_ROW_KEYS = [
  'id',
  'title',
  'price',
  'mall',
  'mallDisplayName',
  'spbh',
  'skuid',
  'stteId',
  'siteid',
  'url',
  'prourl',
  'actprice',
  'promInfo',
  'priceTag',
  'acttype',
] as const

/** 与远端打过交道、能作为会话证据的 stage（§9.4）。入参类错误不是证据。 */
const EVIDENCE_STAGES = new Set(['network_error', 'timeout', 'http_error', 'parse_error', 'token_dead', 'api_error', 'not_found', 'unexpected_response'])

function asRecord(v: unknown): Json | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null
}

function bad(text: string): Envelope {
  return errorEnvelope('bad_input', text, null)
}

function credsOf(cfg: Config): { token: string; devId: string; missing: string[] } {
  const token = loadToken(cfg)
  const devId = loadDevId(cfg)
  const missing: string[] = []
  if (token === '') missing.push('token')
  if (devId === '') missing.push('dev_id')
  return { token, devId, missing }
}

const MISSING_TEXT: Record<string, string> = {
  token: '未配置会话票 token',
  dev_id: '未配置 dev_id（unionId）',
}

function configMissingEnvelope(missing: string[]): Envelope {
  const names = missing.map((m) => MISSING_TEXT[m] ?? m).join('、')
  return errorEnvelope('config_missing', `${names}：请在设置页填入，或用 mmb_token(action=set) 写入。会话票只能由真实微信客户端签发，插件不自造。`, {
    missing,
  })
}

/** 统一错误 → 信封；同时按 §9.4 把确定结论写回 state。 */
/** 递归打码任意 detail 结构里的字符串（P-8.7d / t8 R-1 的统一兜底）。 */
function maskTree(v: unknown, secrets: readonly string[]): unknown {
  if (typeof v === 'string') return maskSecrets(v, secrets)
  if (Array.isArray(v)) return v.map((x) => maskTree(x, secrets))
  if (v !== null && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = maskTree(val, secrets)
    return out
  }
  return v
}

function failFrom(cfg: Config, e: unknown, endpoint: string, secrets: readonly string[]): Envelope {
  // 统一兜底：无论上游 message 从哪条路径漏进来，进入 text / data / state.json / engine.log
  // 之前都在这里过一遍 secrets（契约 P-8.7d；t8 R-1 的必修项）。
  const msg = maskSecrets(isMmbError(e) ? e.message : errText(e), secrets)
  if (isMmbError(e)) {
    const d = maskTree(e.detail, secrets) as Record<string, unknown>
    if (e.stage === 'token_dead') {
      recordConclusion(cfg, {
        result: 'dead',
        endpoint,
        checkedBy: endpoint,
        errorCode: typeof d.error_code === 'string' ? d.error_code : null,
        code: typeof d.code === 'number' ? d.code : null,
        restrictAction: typeof d.restrict_action === 'string' ? d.restrict_action : null,
        where: Array.isArray(d.where) ? (d.where as string[]) : [],
        form: typeof d.form === 'string' ? d.form : null,
        stage: 'token_dead',
        text: msg,
      })
      return errorEnvelope('token_dead', msg, d)
    }
    // Stage 联合类型在 shared.ts（不在本轮改动面）：按字符串比较，语义等价。
    if (String(e.stage) === 'unexpected_response') {
      // R-9.7：业务路径拿到「预期成功形态之外」的响应 → 会话结论记 unknown，
      // 并把之前的 alive 撤回为 unknown（之前 dead 的保持 dead）。
      recordUnexpectedResponse(cfg, {
        endpoint,
        checkedBy: endpoint,
        text: msg,
        code: typeof d.code === 'number' ? d.code : null,
      })
    } else if (EVIDENCE_STAGES.has(e.stage)) {
      recordConclusion(cfg, { result: 'unknown', endpoint, stage: e.stage, text: msg })
    }
    return errorEnvelope(e.stage, msg, { ...d, detail: d, endpoint })
  }
  recordConclusion(cfg, { result: 'unknown', endpoint, stage: 'internal_error', text: msg })
  return errorEnvelope('internal_error', msg, null)
}

function projectRow(row: Json, includeRaw: boolean): Json {
  const out: Json = {}
  for (const k of SEARCH_ROW_KEYS) {
    if (row[k] !== undefined) out[k] = row[k]
  }
  // 契约 L-1：每个价格数字都要带口径。搜索行的 price 是挂牌价，actprice 说不清。
  if (out.price !== undefined) out.price_caliber = 'list' satisfies Caliber
  if (out.actprice !== undefined) out.actprice_caliber = 'unknown' satisfies Caliber
  if (includeRaw) out.raw = row
  return out
}

function priceObj(price: number | null, raw: unknown, dt: string | null, label: string | null, caliber: Caliber): Json {
  return { price, raw: raw ?? null, dt, label, caliber }
}

/**
 * 五要素摘要（契约 §10.3）：全部点参与统计，不受 `tail` 影响。
 * `lowest` 与 `server_lowest` 是两个独立数字，不互相校正、不取较保守者（L-4）。
 */
export function summarize(single: Json, decorated?: readonly CaliberPoint[]): Json {
  const points = decorated ?? decoratePoints(parseSeries(single.jiagequshiyh).points)
  const last = points.length > 0 ? points[points.length - 1] : null
  let lo: CaliberPoint | null = null
  let hi: CaliberPoint | null = null
  for (const p of points) {
    if (lo === null || p.price < lo.price) lo = p
    if (hi === null || p.price > hi.price) hi = p
  }
  return {
    point_count: points.length,
    range: points.length > 0 ? { from: points[0].dt, to: points[points.length - 1].dt } : null,
    current: last === null ? null : priceObj(last.price, last.price, last.dt, last.label, last.caliber),
    lowest: lo === null ? null : priceObj(lo.price, lo.price, lo.dt, lo.label, lo.caliber),
    lowest_date: lo === null ? null : lo.dt,
    highest: hi === null ? null : priceObj(hi.price, hi.price, hi.dt, hi.label, hi.caliber),
    highest_date: hi === null ? null : hi.dt,
    // 服务端给的历史最低价没说这是哪种口径 → unknown（L-2）。
    server_lowest: {
      price: numOrNull(single.lowerPriceyh),
      date: parseMsDate(single.lowerDateyh) || null,
      caliber: 'unknown' satisfies Caliber,
    },
    trend_text: typeof single.qushi === 'string' ? single.qushi : '',
    status: typeof single.currentPriceyhStatus === 'string' ? single.currentPriceyhStatus : '',
    caliber_note: CALIBER_NOTE,
  }
}

function buildPromItem(row: Json, obj: Json): Json {
  const zk = asRecord(obj.zkTitleDesc)
  const zkPrice = zk !== null ? zk.price : undefined
  const thirdParty = obj.thirdPartyCurrentPrice
  const hasZk = zkPrice !== undefined && zkPrice !== null
  const hasThird = thirdParty !== undefined && thirdParty !== null
  const finalPrice: Json = hasZk
    ? { value: numOrNull(zkPrice), raw: zkPrice, caliber: 'final' satisfies Caliber, source: 'zkTitleDesc' }
    : hasThird
      ? { value: numOrNull(thirdParty), raw: thirdParty, caliber: 'unknown' satisfies Caliber, source: 'thirdPartyCurrentPrice' }
      : { value: null, raw: null, caliber: 'unknown' satisfies Caliber, source: null }
  return {
    title: typeof row.title === 'string' ? row.title : '',
    url: typeof row.prourl === 'string' && row.prourl !== '' ? row.prourl : typeof row.url === 'string' ? row.url : '',
    list_price: { value: numOrNull(row.price), raw: row.price ?? null, caliber: 'list' satisfies Caliber },
    final_price: finalPrice,
    third_party_price: { value: numOrNull(thirdParty), raw: thirdParty ?? null, caliber: 'unknown' satisfies Caliber },
    price_trend_tag: typeof obj.priceTrendTag === 'string' ? obj.priceTrendTag : String(obj.priceTrendTag ?? ''),
    prom_info:
      typeof row.promInfo === 'string' ? row.promInfo : JSON.stringify(row.promInfo ?? ''),
  }
}

function probeView(p: ProbeOutcome): Json {
  return {
    result: p.result,
    ...(p.stage !== undefined ? { stage: p.stage } : {}),
    code: p.code ?? null,
    restrict_action: p.restrict_action ?? null,
    where: p.where ?? [],
    form: p.form ?? null,
    elapsed_ms: p.elapsed_ms,
  }
}

/** 界面上「会话票已失效」的一句话（设置页与工具文案共用）。 */
function deadSentence(cls: SessionClass): string {
  return deadText(cls)
}

export function createToolHandlers(deps: ToolDeps, cfg: Config): ToolHandlers {
  const post = deps.post

  async function doSearch(args: Record<string, unknown>): Promise<Envelope> {
    const t0 = Date.now()
    const keyword = typeof args.keyword === 'string' ? args.keyword.trim() : ''
    if (keyword === '') return withElapsed(t0, bad('keyword 不能为空'))
    const page = args.page === undefined || args.page === null ? 1 : Number(args.page)
    if (!Number.isInteger(page) || page < 1) return withElapsed(t0, bad('page 须为 ≥1 的整数'))
    const orderby = args.orderby === undefined || args.orderby === null ? 'MR' : String(args.orderby)
    if (orderby !== 'MR') return withElapsed(t0, bad('orderby 只支持 "MR"（唯一有实测记录的取值）'))
    const creds = credsOf(cfg)
    if (creds.missing.length > 0) return withElapsed(t0, configMissingEnvelope(creds.missing))
    try {
      const eps = createEndpoints(post, cfg, { token: creds.token, devId: creds.devId })
      const rows = await eps.search({ keyword, page, orderby })
      recordConclusion(cfg, { result: 'alive', endpoint: 'search', checkedBy: 'search' })
      const includeRaw = args.include_raw === true
      const projected = rows.map((r) => projectRow(r, includeRaw))
      if (projected.length === 0) {
        return withElapsed(
          t0,
          emptyEnvelope(`「${keyword}」服务端返回 0 行。分词很宽松（搜 2TB 会混进 1TB），可换关键词，或直接用 mmb_trend 查商品链接。`, {
            keyword,
            page,
            rows: [],
            count: 0,
          }),
        )
      }
      const lines = projected
        .slice(0, 15)
        .map((r) => `${String(r.price ?? '?')} | ${String(r.mall ?? r.mallDisplayName ?? '')} | ${String(r.title ?? '').slice(0, 56)}`)
      const text = `「${keyword}」命中 ${projected.length} 行（价格口径=挂牌价）：\n${lines.join('\n')}`
      return withElapsed(t0, okEnvelope(text, { keyword, page, rows: projected, count: projected.length }, projected.length))
    } catch (e) {
      return withElapsed(t0, failFrom(cfg, e, 'search', [creds.token, creds.devId]))
    }
  }

  async function doTrend(args: Record<string, unknown>): Promise<Envelope> {
    const t0 = Date.now()
    const url = typeof args.url === 'string' ? args.url.trim() : ''
    if (url === '') return withElapsed(t0, bad('url 不能为空'))
    const tail = args.tail === undefined || args.tail === null ? 30 : Number(args.tail)
    if (!Number.isInteger(tail) || tail < 0) return withElapsed(t0, bad('tail 须为 ≥0 的整数（0 = 全量点）'))
    const creds = credsOf(cfg)
    if (creds.missing.length > 0) return withElapsed(t0, configMissingEnvelope(creds.missing))
    try {
      const eps = createEndpoints(post, cfg, { token: creds.token, devId: creds.devId })
      const single = await eps.trend({ url })
      recordConclusion(cfg, { result: 'alive', endpoint: 'trend', checkedBy: 'trend' })
      const series = parseSeries(single.jiagequshiyh)
      const points = decoratePoints(series.points)
      const summary = summarize(single, points)
      const shown = tail === 0 ? points : points.slice(-tail)
      const product = {
        title: typeof single.title === 'string' ? single.title : '',
        mall: typeof single.zk_scname === 'string' ? single.zk_scname : '',
        url: typeof single.url === 'string' ? single.url : url,
        spbh: typeof single.spbh === 'string' ? single.spbh : '',
      }
      const cur = summary.current as Json | null
      const low = summary.lowest as Json | null
      const high = summary.highest as Json | null
      const line = (label: string, o: Json | null): string =>
        o === null ? `${label}：—` : `${label}：${String(o.price ?? '—')}（${String(o.caliber ?? 'unknown')}，${String(o.dt ?? '')}）`
      const text = [
        `商品：${product.title}（${product.mall}）`,
        `序列：${String(summary.point_count)} 点，${summary.range === null ? '无可用点' : `${String((summary.range as Json).from)} ~ ${String((summary.range as Json).to)}`}`,
        line('当前', cur),
        line('历史最低', low),
        line('历史最高', high),
        `服务端标注的史低：${String((summary.server_lowest as Json).price ?? '—')}（${String((summary.server_lowest as Json).date ?? '—')}，口径 unknown）`,
        `趋势：${String(summary.trend_text)} / ${String(summary.status)}`,
        CALIBER_NOTE,
      ].join('\n')
      return withElapsed(
        t0,
        okEnvelope(text, { product, summary, points: shown, warnings: series.warnings }, shown.length),
      )
    } catch (e) {
      if (isMmbError(e) && e.stage === 'not_found') {
        return withElapsed(t0, errorEnvelope('not_found', `该链接未被慢慢买收录（新品/下架/非标准链接）：${url}。这是确定性的「没有」，不要换链接重试。`, e.detail))
      }
      return withElapsed(t0, failFrom(cfg, e, 'trend', [creds.token, creds.devId]))
    }
  }

  async function doProm(args: Record<string, unknown>): Promise<Envelope> {
    const t0 = Date.now()
    const keyword = typeof args.keyword === 'string' ? args.keyword.trim() : ''
    if (keyword === '') return withElapsed(t0, bad('keyword 不能为空'))
    const rank = args.rank === undefined || args.rank === null ? 1 : Number(args.rank)
    if (!Number.isInteger(rank) || rank < 1) return withElapsed(t0, bad('rank 须为 ≥1 的整数'))
    const page = args.page === undefined || args.page === null ? 1 : Number(args.page)
    if (!Number.isInteger(page) || page < 1) return withElapsed(t0, bad('page 须为 ≥1 的整数'))
    const creds = credsOf(cfg)
    if (creds.missing.length > 0) return withElapsed(t0, configMissingEnvelope(creds.missing))
    try {
      const eps = createEndpoints(post, cfg, { token: creds.token, devId: creds.devId })
      // 第一步：必须先真实搜一次；productInfos 只能由真实搜索行构造（E3-3）。
      const rows = await eps.search({ keyword, page, orderby: 'MR' })
      recordConclusion(cfg, { result: 'alive', endpoint: 'search', checkedBy: 'prom' })
      if (rows.length === 0) {
        return withElapsed(t0, emptyEnvelope(`「${keyword}」搜索 0 行，无法取到手价。换关键词再试。`, { keyword, page, count: 0 }))
      }
      if (rank > rows.length) {
        return withElapsed(t0, emptyEnvelope(`「${keyword}」共 ${rows.length} 行，rank=${rank} 越界。`, { keyword, page, count: rows.length }))
      }
      const row = rows[rank - 1]
      // 第二步：拿这一行去问到价（改名映射与 stteId 透传都在 endpoints.prom2 里）。
      // R-9.7 / R-9.8：prom2 有三列——记 alive / 业务 empty（不作证据）/ 形态不符（unknown + 撤回）。
      const detail = await eps.prom2Detail(row, keyword)
      if (detail.bodyShape !== 'object') {
        // 形态不符：正文不是对象（null / [] / 字符串…）→ 撤回本次调用搜索步刚记下的 alive。
        recordUnexpectedResponse(cfg, {
          endpoint: 'prom2',
          checkedBy: 'prom',
          text: '到手价接口正文不是对象（形态不符）',
          code: typeof detail.code === 'number' ? detail.code : null,
        })
        return withElapsed(
          t0,
          errorEnvelope('unexpected_response', `「${keyword}」第 ${rank} 行：到手价接口响应形态不符预期（正文不是对象），无法判定；本次未记为有效。`, {
            keyword,
            rank,
            endpoint: 'prom2',
          }),
        )
      }
      const promCode = detail.code === undefined || detail.code === null ? null : Number(detail.code)
      if (detail.obj === null) {
        if (promCode === 1000) {
          // code===1000 是正向证据：即使 obj 为空也记 alive（工具返回值按 §6.4 E3-2 仍是 empty）。
          // 别把这条与 trend 的 not_found 混为一谈（契约 v1.5 §19 K-19b）：trend 的 code=1 + 空 single
          // 走 not_found，**不记 alive**、也不改动既有结论；prom2 的 code=1000 + 空 obj **仍记 alive**。
          // 两格不一致是 v1.5 登记的有意取舍（§19），不要按「与 search / prom2 的撤回规则一致」去改。
          recordConclusion(cfg, { result: 'alive', endpoint: 'prom2', checkedBy: 'prom' })
          return withElapsed(t0, emptyEnvelope(`「${keyword}」第 ${rank} 行：到手价接口返回空 obj（成功码 1000，会话仍记为有效）。`, { keyword, rank }))
        }
        // 业务 empty：不作会话证据，也不改动既有结论（R-9.8）。
        return withElapsed(t0, emptyEnvelope(`「${keyword}」第 ${rank} 行：到手价接口返回业务 empty（无 obj，不作会话证据）。`, { keyword, rank }))
      }
      const obj = detail.obj
      recordConclusion(cfg, { result: 'alive', endpoint: 'prom2', checkedBy: 'prom' })
      const item = buildPromItem(row, obj)
      const finalPrice = item.final_price as Json
      const listPrice = item.list_price as Json
      const text = [
        `商品：${String(item.title).slice(0, 60)}`,
        `挂牌价：${String(listPrice.value ?? '—')}（list）`,
        `到手价：${String(finalPrice.value ?? '—')}（${String(finalPrice.caliber)}，来源 ${String(finalPrice.source ?? '—')}）`,
        `第三方当前价：${String((item.third_party_price as Json).value ?? '—')}（unknown）`,
        `价格标签：${String(item.price_trend_tag ?? '') || '—'}`,
      ].join('\n')
      return withElapsed(t0, okEnvelope(text, { item, raw_obj: obj }, 1))
    } catch (e) {
      return withElapsed(t0, failFrom(cfg, e, 'prom2', [creds.token, creds.devId]))
    }
  }

  async function doToken(args: Record<string, unknown>): Promise<Envelope> {
    const t0 = Date.now()
    const action = typeof args.action === 'string' ? args.action.trim() : ''
    if (action !== 'set' && action !== 'check' && action !== 'status') {
      return withElapsed(t0, bad('action 只支持 set / check / status'))
    }

    if (action === 'status') {
      const creds = credsOf(cfg)
      const data = {
        token: tokenMeta(cfg),
        dev_id: devIdMeta(cfg),
        session: loadState(cfg).session ?? { result: 'unknown' },
      }
      const text =
        creds.missing.length > 0
          ? `未配置 ${creds.missing.join(' 与 ')}（token 只写不打印）`
          : `已配置：token ${tokenMeta(cfg).length} 位、dev_id ${devIdMeta(cfg).length} 位；会话状态 ${String(data.session.result)}`
      return withElapsed(t0, okEnvelope(text, data))
    }

    if (action === 'check') {
      const creds = credsOf(cfg)
      if (creds.missing.length > 0) return withElapsed(t0, configMissingEnvelope(creds.missing))
      const probe = await probeNow(cfg, deps, 'probe')
      if (probe.result === 'dead') {
        const cls: SessionClass = { dead: true, code: probe.code ?? null, restrictAction: probe.restrict_action ?? null, where: probe.where ?? [], form: (probe.form ?? null) as SessionClass['form'], errorCode: probe.error_code === 'not_logged_in' ? 'not_logged_in' : 'session_invalid' }
        return withElapsed(t0, errorEnvelope('token_dead', deadSentence(cls), probeView(probe)))
      }
      if (probe.result === 'alive') return withElapsed(t0, okEnvelope(`会话票有效（探测 ${probe.elapsed_ms}ms）`, probeView(probe)))
      if (probe.result === 'unknown') {
        // R-2a：拿到合法 JSON 但不是搜索响应——不判活票，也不判死票。
        return withElapsed(t0, errorEnvelope('unexpected_response', `响应形态不符预期，无法判定（不代表票失效）：${probe.text}`, probeView(probe)))
      }
      return withElapsed(t0, errorEnvelope(probe.stage ?? 'internal_error', `探测失败（不确定，不代表票失效）：${probe.text}`, probeView(probe)))
    }

    // action === 'set'
    const token = typeof args.token === 'string' ? args.token.trim() : ''
    if (token === '') return withElapsed(t0, bad('token 不能为空'))
    if (!SESSION_RE.test(token)) return withElapsed(t0, bad('token 格式不合规（16–256 位 A-Za-z0-9_-）；不合规的票不落盘'))
    const devIdRaw = args.dev_id === undefined || args.dev_id === null ? '' : String(args.dev_id).trim()
    if (devIdRaw !== '' && !DEV_ID_RE.test(devIdRaw)) {
      return withElapsed(t0, bad('dev_id 格式不合规（1–128 位 A-Za-z0-9_-）；不合规的值不落盘'))
    }
    saveToken(cfg, token)
    if (devIdRaw !== '') saveDevId(cfg, devIdRaw)
    markImportUserSet(cfg)
    // 换票后旧结论作废：先清成 unknown，再由下面的探测给出新结论。
    patchState(cfg, (st) => {
      st.session = { result: 'unknown' }
      st.last_error = null
    })
    deps.scheduler?.refresh()
    const probe = await probeNow(cfg, deps, 'probe')
    const data = {
      saved: true,
      // 只回元数据：不回显 token / dev_id（P-8.7a）。
      token: tokenMeta(cfg),
      dev_id: devIdMeta(cfg),
      probe: probeView(probe),
    }
    const verdict =
      probe.result === 'alive' ? '有效' : probe.result === 'dead' ? '已失效（请换一张新票）' : probe.result === 'error' ? '不确定（网络/解析问题，不代表票失效）' : '未探测'
    return withElapsed(t0, okEnvelope(`已写入；探测结果：${verdict}`, data))
  }

  async function doStatus(args: Record<string, unknown>): Promise<Envelope> {
    const t0 = Date.now()
    const refresh = args.refresh === true
    let probe: ProbeOutcome | null = null
    if (refresh) {
      // 状态是只读视图：没配票也照样返回 ok（探针会自己跳过），
      // 让设置页在「还没填票」时也能拿到完整的元数据与未配置文案。
      probe = await probeNow(cfg, deps, 'probe')
    }
    const st = loadState(cfg)
    const tm = tokenMeta(cfg)
    const dm = devIdMeta(cfg)
    const proxy = effectiveProxy(cfg)
    const sched = deps.scheduler?.status()
    const session = st.session ?? { result: 'unknown' as const }
    const data = {
      session,
      token: tm,
      dev_id: dm,
      probe: {
        interval_min: effectiveProbeIntervalMin(cfg),
        next_at: sched?.next_at ?? null,
        last_check_at: st.probe?.last_check_at ?? null,
        result: st.probe?.result ?? null,
        elapsed_ms: typeof st.probe?.elapsed_ms === 'number' ? st.probe.elapsed_ms : null,
      },
      last_ok_at: st.last_ok_at ?? null,
      last_error: st.last_error ?? null,
      import: st.import ?? null,
      config: {
        timeout_ms: timeoutOf(cfg),
        proxy_in_use: proxy !== '',
        proxy_host: proxyHost(proxy),
        search_host: baseUrlOf(cfg.searchBaseUrl, CONFIG_DEFAULTS.searchBaseUrl),
      },
      ...(probe !== null ? { probe_now: probeView(probe) } : {}),
    }
    let text: string
    if (!tm.configured && !dm.configured) text = '未配置会话票与 dev_id：请在设置页填入（token 只写不打印）'
    else if (!tm.configured) text = '未配置会话票 token：请在设置页填入'
    else if (!dm.configured) text = '未配置 dev_id（unionId）：请在设置页填入'
    else if (session.result === 'dead') {
      text = `会话票${String(session.error_code) === 'not_logged_in' ? '未生效（服务端要求登录）' : '已失效'}${session.restrict_action != null ? `（restrictAction=${String(session.restrict_action)}）` : ''}，请换票。`
    } else if (session.result === 'alive') text = `会话票有效（上次业务成功 ${String(st.last_ok_at ?? '—')}）`
    else if (st.last_error?.stage === 'unexpected_response') text = '无法判定：上游响应形态异常（不是票失效，也还没有活票证据）；可稍后重试或点「立即探测」'
    else text = '尚未探测：点「立即探测」或等下一枪（探针打的是业务端点）'
    return withElapsed(t0, okEnvelope(text, data))
  }

  return { search: doSearch, trend: doTrend, prom: doProm, token: doToken, status: doStatus }
}

// ---------------- defineTool 包装 ----------------

type TextBlock = { type: 'text'; text: string }

interface ToolResult {
  [k: string]: JsonValue
  ok: boolean
  status: string
  stage: string
  count: number
  elapsed_ms: number
  text: string
  data: JsonValue
}

const resultOutput = {
  schema: {
    type: 'object',
    additionalProperties: true,
    properties: {
      ok: { type: 'boolean', required: true },
      status: { type: 'string', required: true },
      stage: { type: 'string' },
      count: { type: 'number', required: true },
      elapsed_ms: { type: 'number', required: true },
      text: { type: 'string' },
      data: { type: 'json' },
    },
  },
  render: (_args: unknown, value: unknown): TextBlock[] => [{ type: 'text', text: JSON.stringify(value) }],
} as const

function toResult(env: Envelope): ToolResult {
  return {
    ok: env.ok,
    status: env.status,
    stage: env.stage,
    count: env.count,
    elapsed_ms: env.elapsed_ms,
    text: env.text,
    data: (env.data ?? null) as JsonValue,
  }
}

export function registerManmanbuyTools(
  ctx: { tools: { register: (t: unknown) => void } },
  cfg: Config,
  deps: ToolDeps,
): void {
  const h = createToolHandlers(deps, cfg)
  const reg = (t: unknown): void => ctx.tools.register(t)

  reg(
    defineTool({
      name: 'mmb_search',
      description:
        '只读：慢慢买关键词搜索（3 条数据链路之一）。返回搜索行，price 标注口径为「挂牌价」（list）。判读：status=ok 有行 / empty 0 行（分词宽松，换关键词）/ error 看 stage。stage=token_dead 是确定性失效，勿重试，请换票；config_missing 表示还没填票。',
      parameters: {
        keyword: { type: 'string', description: '关键词，如「固态硬盘 2TB」' },
        page: { type: 'number', description: '页码，1 起；默认 1' },
        orderby: { type: 'string', description: '排序，只支持 MR（默认）' },
        include_raw: { type: 'boolean', description: '每行额外带服务端原始行（默认 false）' },
      },
      output: resultOutput,
      timeoutMs: 30000,
      isConcurrencySafe: () => true,
      async execute(args: Record<string, unknown>): Promise<ToolResult> {
        return toResult(await h.search(args))
      },
    }),
  )

  reg(
    defineTool({
      name: 'mmb_trend',
      description:
        '只读：慢慢买历史价格曲线。返回规范化点列 + 五要素摘要（当前价 / 历史最低 / 历史最高 / 趋势文字 / 服务端标注的史低）。**每个价格数字都带 caliber 口径**（list 挂牌 / final 到手 / subsidy 补贴 / unknown 说不清）：同一序列混有不同口径，插件不做清洗、不做脏点判断、不跨口径合并——这个点是不是脏的、现在划不划算由你判断。status=ok 但 warnings 含 series_parse_error 表示服务端给了商品没给可用曲线。',
      parameters: {
        url: { type: 'string', description: '商品链接（京东/淘宝/天猫），明文直传' },
        tail: { type: 'number', description: '返回末尾多少个点，默认 30；0 = 全量点（摘要始终用全部点）' },
      },
      output: resultOutput,
      timeoutMs: 30000,
      isConcurrencySafe: () => true,
      async execute(args: Record<string, unknown>): Promise<ToolResult> {
        return toResult(await h.trend(args))
      },
    }),
  )

  reg(
    defineTool({
      name: 'mmb_prom',
      description:
        '只读：慢慢买到手价（固定两步：先按关键词搜一次，取第 rank 行，再问到价；不透传调用方自己造的行）。返回挂牌价（list）与到手价（final，来源 zkTitleDesc；缺失时回落 thirdPartyCurrentPrice 并标 unknown）并排分列，另含第三方当前价（unknown）与价格标签。两口径不合并，别写成「原价→现价」。',
      parameters: {
        keyword: { type: 'string', description: '关键词，如「AirPods Pro」' },
        rank: { type: 'number', description: '取搜索第几条（1 起），默认 1' },
        page: { type: 'number', description: '搜索页码，默认 1' },
      },
      output: resultOutput,
      timeoutMs: 60000,
      isConcurrencySafe: () => true,
      async execute(args: Record<string, unknown>): Promise<ToolResult> {
        return toResult(await h.prom(args))
      },
    }),
  )

  reg(
    defineTool({
      name: 'mmb_token',
      description:
        '只读：管理慢慢买会话票（只写不打印）。action=set 写入新票（可同时写 dev_id），写盘后立刻探一枪；check 立即探测一次；status 不联网只报告元数据。返回值只有元数据（长度 / 更新时间 / 权限 / 是否软链），任何情况下都不回显票值。会话票只能由真实微信客户端签发，插件不自造。',
      parameters: {
        action: { type: 'string', description: 'set | check | status' },
        token: { type: 'string', description: 'action=set 时必填：3rd_session 原文（16–256 位 A-Za-z0-9_-）' },
        dev_id: { type: 'string', description: '可选：unionId（1–128 位 A-Za-z0-9_-）' },
      },
      output: resultOutput,
      timeoutMs: 30000,
      isConcurrencySafe: () => false,
      async execute(args: Record<string, unknown>): Promise<ToolResult> {
        return toResult(await h.token(args))
      },
    }),
  )

  reg(
    defineTool({
      name: 'mmb_status',
      description:
        '只读：慢慢买插件总览——会话状态（alive/dead/unknown，含 code 与 restrictAction）、token/dev_id 元数据（不回显值）、探针计划、上次业务成功、最近错误、导入记录、超时与代理。不联网（refresh=true 时先探一枪）。票死时本工具本身仍返回 ok，死体现在 data.session.result="dead" 与 data.session.restrict_action。',
      parameters: {
        refresh: { type: 'boolean', description: 'true = 先探一枪再报状态（默认 false，不联网）' },
      },
      output: resultOutput,
      timeoutMs: 30000,
      isConcurrencySafe: () => true,
      async execute(args: Record<string, unknown>): Promise<ToolResult> {
        return toResult(await h.status(args))
      },
    }),
  )
}
