/** 工具层（网页通道版，2026-12 起）。
 *
 *  对外仍是四个工具：
 *   - `mmb_login`  扫码登录 / 查登录态 / 退出
 *   - `mmb_search` 关键词比价（免登录页，服务端渲染）
 *   - `mmb_trend`  历史价格曲线 + 五要素摘要（需登录）
 *   - `mmb_status` 插件总览（登录态 / 探针 / 最近错误）
 *
 *  纪律：不打印任何 cookie 值；只回长度、时间与结论。
 */
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'

import type { Config } from './config.js'
import { decoratePoints, parseMsDate, parseSeries, type CaliberPoint } from './parse.js'
import { CALIBER_LABEL, emptyEnvelope, errorEnvelope, isMmbError, maskSecrets, okEnvelope, withElapsed, type Caliber, type Envelope } from './shared.js'
import { effectiveProbeIntervalMin, loadState, patchState, recordConclusion } from './store.js'
import {
  loadWebSession,
  pollWebLogin,
  saveWebSession,
  startWebLogin,
  webLoggedIn,
  webSearch,
  webSessionPath,
  webTrend,
  type WebConfigLike,
} from './web.js'

type Json = Record<string, unknown>

export interface SchedulerLike {
  status(): unknown
  probeNow(by?: string): Promise<unknown>
  refresh(): void
}

export interface ToolDeps {
  scheduler?: SchedulerLike
}

export interface ToolHandlers {
  search(args: Record<string, unknown>): Promise<Envelope>
  trend(args: Record<string, unknown>): Promise<Envelope>
  login(args: Record<string, unknown>): Promise<Envelope>
  status(args: Record<string, unknown>): Promise<Envelope>
}

export const CALIBER_NOTE =
  '口径说明：序列混有页面价/到手价/补贴价，未做清洗；最高最低为原始极值，请结合各点标签判断。'

const SEARCH_ROW_KEYS = ['title', 'price', 'tag', 'mall', 'time', 'url'] as const

function bad(text: string): Envelope {
  return errorEnvelope('bad_input', text, null)
}

function asConfig(cfg: Config): WebConfigLike {
  return cfg as unknown as WebConfigLike
}

function numOrNull(v: unknown): number | null {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}

function priceObj(price: number | null, dt: string | null, label: string | null, caliber: Caliber): Json {
  return { price, dt, label, caliber }
}

/** 五要素摘要：点列全量参与统计，不受 `tail` 影响。 */
export function summarize(single: Json, decorated: readonly CaliberPoint[]): Json {
  const last = decorated.length > 0 ? decorated[decorated.length - 1] : null
  let lo: CaliberPoint | null = null
  let hi: CaliberPoint | null = null
  for (const p of decorated) {
    if (lo === null || p.price < lo.price) lo = p
    if (hi === null || p.price > hi.price) hi = p
  }
  const serverLow = numOrNull(single.lowerPrice)
  return {
    point_count: decorated.length,
    range: decorated.length > 0 ? { from: decorated[0].dt, to: decorated[decorated.length - 1].dt } : null,
    current: last === null ? null : priceObj(last.price, last.dt, last.label, last.caliber),
    lowest: lo === null ? null : priceObj(lo.price, lo.dt, lo.label, lo.caliber),
    lowest_date: lo === null ? null : lo.dt,
    highest: hi === null ? null : priceObj(hi.price, hi.dt, hi.label, hi.caliber),
    highest_date: hi === null ? null : hi.dt,
    // 服务端单独给了「史低」，口径未标明 → unknown，不与我们自己算的极值互相校正。
    server_lowest: { price: serverLow, date: parseMsDate(single.lowerDate) || null, caliber: 'unknown' as Caliber },
    current_price: numOrNull(single.currentPrice),
    price_remark: typeof single.changPriceRemark === 'string' ? single.changPriceRemark : '',
    price_change_count: numOrNull(single.changePriceCount),
    avg_price_60d: numOrNull(single.avgPrice60),
    caliber_note: CALIBER_NOTE,
    caliber_legend: CALIBER_LABEL,
  }
}

export function createToolHandlers(deps: ToolDeps, cfg: Config): ToolHandlers {
  const web = asConfig(cfg)

  async function doSearch(args: Record<string, unknown>): Promise<Envelope> {
    const t0 = Date.now()
    const keyword = typeof args.keyword === 'string' ? args.keyword.trim() : ''
    if (keyword === '') return withElapsed(t0, bad('keyword 不能为空'))
    const page = args.page === undefined || args.page === null ? 1 : Number(args.page)
    if (!Number.isInteger(page) || page < 1) return withElapsed(t0, bad('page 须为 ≥1 的整数'))
    try {
      const rows = await webSearch(web, keyword, page)
      if (rows.length === 0) {
        return withElapsed(
          t0,
          emptyEnvelope(`「${keyword}」第 ${String(page)} 页没有结果。分词较宽松（搜 2TB 会混进 1TB），可换关键词。`, {
            keyword,
            page,
            rows: [],
            count: 0,
          }),
        )
      }
      const lines = rows
        .slice(0, 15)
        .map((r) => `${r.price || '?'} | ${r.tag || '—'} | ${r.mall || ''} | ${r.title.slice(0, 44)}`)
      const text = `「${keyword}」命中 ${String(rows.length)} 行（价格口径=页面价/挂牌价）：\n${lines.join('\n')}`
      const projected = rows.map((r) => {
        const o: Json = {}
        for (const k of SEARCH_ROW_KEYS) o[k] = r[k]
        o.price_caliber = 'list'
        return o
      })
      return withElapsed(t0, okEnvelope(text, { keyword, page, rows: projected, count: projected.length }, projected.length))
    } catch (e) {
      return withElapsed(t0, failEnvelope(e, 'search'))
    }
  }

  async function doTrend(args: Record<string, unknown>): Promise<Envelope> {
    const t0 = Date.now()
    const url = typeof args.url === 'string' ? args.url.trim() : ''
    if (url === '') return withElapsed(t0, bad('url 不能为空（商品链接，京东/淘宝/天猫）'))
    const tail = args.tail === undefined || args.tail === null ? 30 : Number(args.tail)
    if (!Number.isInteger(tail) || tail < 0) return withElapsed(t0, bad('tail 须为 ≥0 的整数（0 = 全量）'))
    if (!webLoggedIn(web)) {
      return withElapsed(t0, errorEnvelope('login_required', '还没有网页登录态：先调 mmb_login(action=start) 扫码登录', null))
    }
    try {
      const out = await webTrend(web, url)
      const single = out.raw
      const parsed = parseSeries(single.datePrice)
      const decorated = decoratePoints(parsed.points)
      const shown = tail === 0 ? decorated : decorated.slice(-tail)
      const summary = summarize(single, decorated)
      const warnings = Array.isArray(parsed.warnings) ? parsed.warnings : []
      const head = [
        String(single.spName ?? '（未命名商品）'),
        `${String(single.siteName ?? '')} | 当前 ${String(summary.current_price ?? '—')} 元 | 史低 ${String(numOrNull(single.lowerPrice) ?? '—')} 元（${String((summary.server_lowest as { date?: string | null }).date ?? '—')}）| ${String(summary.price_remark || '')}`,
        `曲线 ${String(decorated.length)} 点 | 60 日均价 ${String(summary.avg_price_60d ?? '—')}`,
      ]
      if (warnings.length > 0) head.push(`⚠ 解析告警：${warnings.join(',')}`)
      const data = {
        product: {
          name: String(single.spName ?? ''),
          site: String(single.siteName ?? ''),
          url: typeof single.spUrl === 'string' ? single.spUrl : url,
          bpid: single.spbh ?? null,
        },
        summary,
        points: shown,
        warnings,
      }
      recordConclusion(cfg, { result: 'alive', text: 'trend 成功' })
      return withElapsed(t0, okEnvelope(head.join('\n'), data, shown.length))
    } catch (e) {
      const env = failEnvelope(e, 'trend')
      const stage = env.stage
      if (stage === 'login_required') recordConclusion(cfg, { result: 'dead', text: '上游要求重新登录', stage: 'login_required' })
      else recordConclusion(cfg, { result: 'unknown', text: `trend 失败：${stage}` })
      return withElapsed(t0, env)
    }
  }

  async function doLogin(args: Record<string, unknown>): Promise<Envelope> {
    const t0 = Date.now()
    const action = typeof args.action === 'string' ? args.action.trim() : ''
    if (action === 'status') {
      const session = loadWebSession(web)
      const names = Object.keys(session.login)
      const logged = webLoggedIn(web)
      const text = logged
        ? `已登录（cookie ${String(names.length)} 项，保存于 ${String(session.saved_at ?? '—')}）`
        : '未登录：调 mmb_login(action=start) 取二维码，用微信扫码'
      return withElapsed(
        t0,
        okEnvelope(text, {
          logged_in: logged,
          cookie_names: names,
          saved_at: session.saved_at,
          session_file: webSessionPath(web),
          probe: (deps.scheduler?.status() as Json) ?? null,
        }),
      )
    }
    if (action === 'logout') {
      saveWebSession(web, {})
      patchState(cfg, (st) => {
        st.session = { result: 'unknown' }
      })
      return withElapsed(t0, okEnvelope('已退出：本地登录 cookie 已清空', { logged_in: false }))
    }
    if (action === 'start') {
      try {
        const qr = await startWebLogin(web)
        return withElapsed(
          t0,
          okEnvelope(`二维码已生成（${String(qr.timeoutSec)} 秒内有效）：用微信扫码登录`, {
            qr_code_url: qr.qrCodeURL,
            scene_str: qr.sceneStr,
            timeout_sec: qr.timeoutSec,
          }),
        )
      } catch (e) {
        return withElapsed(t0, failEnvelope(e, 'login'))
      }
    }
    if (action === 'poll') {
      const scene = typeof args.scene === 'string' ? args.scene.trim() : ''
      if (scene === '') return withElapsed(t0, bad('poll 需要带 scene（start 返回的 scene_str）'))
      try {
        const r = await pollWebLogin(web, scene)
        if (r.loggedIn) {
          recordConclusion(cfg, { result: 'alive', text: '扫码登录成功' })
          deps.scheduler?.refresh()
          return withElapsed(t0, okEnvelope('登录成功', { status: r.status, logged_in: true }))
        }
        const text = r.status === 0 ? '等待扫码' : `上游状态 ${String(r.status)}（尚未登录成功）`
        return withElapsed(t0, okEnvelope(text, { status: r.status, logged_in: false }))
      } catch (e) {
        return withElapsed(t0, failEnvelope(e, 'login'))
      }
    }
    return withElapsed(t0, bad('action 只支持 start / poll / status / logout'))
  }

  async function doStatus(args: Record<string, unknown>): Promise<Envelope> {
    const t0 = Date.now()
    const refresh = args.refresh === true
    let probe: Json | null = null
    if (refresh) {
      probe = ((await deps.scheduler?.probeNow('status')) ?? null) as Json | null
    }
    const st = loadState(cfg)
    const session = loadWebSession(web)
    const names = Object.keys(session.login)
    const logged = webLoggedIn(web)
    const sched = (deps.scheduler?.status() as Json) ?? {}
    const data: Json = {
      session: st.session ?? { result: 'unknown' },
      login: { logged_in: logged, cookie_names: names, saved_at: session.saved_at },
      probe: {
        interval_min: effectiveProbeIntervalMin(cfg),
        next_at: sched.next_at ?? null,
        last_check_at: st.probe?.last_check_at ?? null,
        result: st.probe?.result ?? null,
        elapsed_ms: typeof st.probe?.elapsed_ms === 'number' ? st.probe.elapsed_ms : null,
      },
      last_ok_at: st.last_ok_at ?? null,
      last_error: st.last_error ?? null,
      config: {
        timeout_ms: Number(cfg.timeoutMs ?? 20000),
        web_host: String(cfg.webBaseUrl ?? ''),
        probe_interval_min: effectiveProbeIntervalMin(cfg),
      },
      ...(probe !== null ? { probe_now: probe } : {}),
    }
    const text = logged ? '网页登录态已配置' : '未登录：请扫码登录'
    return withElapsed(t0, okEnvelope(text, data))
  }

  return { search: doSearch, trend: doTrend, login: doLogin, status: doStatus }
}

function failEnvelope(e: unknown, endpoint: string): Envelope {
  if (isMmbError(e)) {
    // 上游/DOM 片段可能夹带凭据痕迹：统一过一遍打码再进信封。
    const msg = maskSecrets(e.message, [])
    if (e.stage === 'login_required') return errorEnvelope('login_required', msg, { ...e.detail, endpoint })
    return errorEnvelope(e.stage, msg, { ...e.detail, endpoint })
  }
  return errorEnvelope('internal_error', e instanceof Error ? e.message : String(e), null)
}

// ---------------------------------------------------------------------------
// 工具注册
// ---------------------------------------------------------------------------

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
  render: (_args: unknown, value: unknown): ContentBlock[] => [{ type: 'text', text: JSON.stringify(value) }],
} as const

function toResult(env: Envelope): any {
  return {
    ok: env.ok,
    status: env.status,
    stage: env.stage,
    count: env.count,
    elapsed_ms: env.elapsed_ms,
    text: env.text,
    data: env.data ?? null,
  }
}

export function registerManmanbuyTools(
  ctx: { tools: { register: (t: unknown) => void } },
  cfg: Config,
  deps: ToolDeps,
): void {
  const h = createToolHandlers(deps, cfg)
  const reg = (t: unknown): void => ctx.tools.register(t)
  const web = asConfig(cfg)

  reg(
    defineTool({
      name: 'mmb_login',
      description:
        '慢慢买网页登录（微信扫码）。action=start 出二维码（返回 qr_code_url 与 scene_str）；action=poll 带 scene 查扫码结果；action=status 看登录态；action=logout 清空本地登录 cookie。登录 cookie 是账号级凭据，只落 0600 文件、不回显。',
      parameters: {
        action: { type: 'string', description: 'start | poll | status | logout' },
        scene: { type: 'string', description: 'action=poll 时必填：start 返回的 scene_str' },
      },
      output: resultOutput,
      timeoutMs: 30000,
      isConcurrencySafe: () => true,
      async execute(args: Record<string, unknown>) {
        return toResult(await h.login(args))
      },
    }),
  )

  reg(
    defineTool({
      name: 'mmb_search',
      description:
        '只读：慢慢买关键词比价（免登录，服务端渲染的 PC 搜索页）。返回价格、优惠标签（历史最低/历史新低/低于618）、店铺与时间。价格口径=页面价/挂牌价；要看真实到手价曲线用 mmb_trend。失败 stage 含 login_required/unexpected_response/network_error/timeout。',
      parameters: {
        keyword: { type: 'string', description: '关键词，如「固态硬盘 2TB」' },
        page: { type: 'number', description: '页码，1 起；默认 1' },
      },
      output: resultOutput,
      timeoutMs: 40000,
      isConcurrencySafe: () => true,
      async execute(args: Record<string, unknown>) {
        return toResult(await h.search(args))
      },
    }),
  )

  reg(
    defineTool({
      name: 'mmb_trend',
      description:
        '只读：商品历史价格曲线（需先扫码登录）。url 传京东/淘宝/天猫商品链接。返回五要素摘要（当前价 / 史低 / 史高 / 60 日均价 / 涨跌备注）+ 规范化的点列，每个点带 caliber 口径（list 页面价 / final 到手价 / unknown 说不清）。tail 控制返回末尾点数，0=全量（摘要始终用全部点）。失败 stage：login_required（未登录或 cookie 失效，先 mmb_login）。',
      parameters: {
        url: { type: 'string', description: '商品链接（京东/淘宝/天猫）' },
        tail: { type: 'number', description: '返回末尾多少个点，默认 30；0 = 全量' },
      },
      output: resultOutput,
      timeoutMs: 60000,
      isConcurrencySafe: () => false,
      async execute(args: Record<string, unknown>) {
        return toResult(await h.trend(args))
      },
    }),
  )

  reg(
    defineTool({
      name: 'mmb_status',
      description:
        '只读：插件总览——网页登录态（是否已登录 / cookie 项数 / 保存时间 / 文件路径）、会话探针计划与结果、上次成功、最近错误、当前配置。不联网（refresh=true 时先打一次探针）。',
      parameters: {
        refresh: { type: 'boolean', description: 'true = 先探一针再报状态（默认 false，不联网）' },
      },
      output: resultOutput,
      timeoutMs: 40000,
      isConcurrencySafe: () => true,
      async execute(args: Record<string, unknown>) {
        return toResult(await h.status(args))
      },
    }),
  )
}
