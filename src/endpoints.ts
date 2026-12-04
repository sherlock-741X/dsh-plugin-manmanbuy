/** 四个业务端点（契约 §6）：搜索 / 历史曲线 / 到手价 / 杂项分发。
 *
 *  - 三台主机：搜索与到手价共用 searchBaseUrl，历史曲线走 historyBaseUrl，
 *    杂项分发走 miscBaseUrl（F-7：单 baseUrl 拼不出来）。
 *  - 请求体一律「10 个公共参数 + 各自专属参数」，公共参数由 params.ts 铺。
 *  - 死票判定先于业务码（S-7.4）：`call()` 里统一 throwIfDead。
 *  - index_json.ashx 只作为内部函数存在：不暴露成工具、**禁止用作探针**（E4-2/E4-3）。
 */
import { CONFIG_DEFAULTS, baseUrlOf, timeoutOf, type Config } from './config.js'
import { joinUrl, type PostOptions, type PostResult, type Transport } from './http.js'
import { commonParams, type Credentials } from './params.js'
import { stripJsonp } from './parse.js'
import { MmbError, maskSecrets, type Stage } from './shared.js'
import { throwIfDead } from './session.js'
import { effectiveProxy } from './store.js'

export const SEARCH_PATH = '/japi/sprice/queryMiniPrograms'
export const PROM_PATH = '/japi/appsearching/prom2MiniPrograms'
export const TREND_PATH = '/weixin/trendApp.ashx'
export const MISC_PATH = '/index_json.ashx'

export type Json = Record<string, unknown>

function asRecord(v: unknown): Json | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null
}

function okStatus(status: number): boolean {
  return status >= 200 && status < 300
}

/**
 * 上游业务错误里的 message/msg 先打码再进信封（契约 P-8.7d / t8 R-1）。
 * 上游正常不会回显票值，但不能假设它永远不回显：网关/WAF 的报错常把请求体片段贴回来。
 */
function maskedMsg(root: Json, secrets: readonly string[]): string {
  const raw = root.message ?? root.msg
  const text = typeof raw === 'string' ? raw : raw === undefined || raw === null ? '' : String(raw)
  return maskSecrets(text, secrets)
}

/** 从响应体里取 searchData 行；`shapeOk` = 这确实是一份搜索响应（而不是网关的任意 JSON）。 */
function extractSearch(root: Json | null): { rows: Json[]; shapeOk: boolean } {
  if (root === null) return { rows: [], shapeOk: false }
  const top = root.searchData
  if (Array.isArray(top)) return { rows: top.filter((r): r is Json => asRecord(r) !== null), shapeOk: true }
  const nested = asRecord(root.data)?.searchData
  if (Array.isArray(nested)) return { rows: nested.filter((r): r is Json => asRecord(r) !== null), shapeOk: true }
  return { rows: [], shapeOk: false }
}

/**
 * R-2a / R-2b 新增的运行时 stage。`Stage` 联合类型住在 shared.ts（不在本轮改动面），
 * 这里用一次显式断言引入该取值；信封与 UI 都按字符串处理，不影响类型收敛。
 */
const UNEXPECTED_RESPONSE = 'unexpected_response' as unknown as Stage

/** 探针看到的搜索响应画像：只有 shapeOk 才算「这次请求真的问到了搜索接口」。 */
export interface ProbeSearchResult {
  shapeOk: boolean
  rows: Json[]
  code: unknown
  /** 响应的 JSON 顶层形态，供日志/诊断用（不含票值）。 */
  shape: 'object' | 'array' | 'null' | 'primitive'
}

export interface EndpointBundle {
  search(args: { keyword: string; page?: number; orderby?: string }): Promise<Json[]>
  /** 探针专用：与 search 同一个端点/同一份请求构造，但把「响应形态是否像搜索」一并返回（R-2a）。 */
  probeSearch(args: { keyword: string; page?: number; orderby?: string }): Promise<ProbeSearchResult>
  trend(args: { url: string }): Promise<Json>
  prom2(row: Json, keyword: string): Promise<Json | null>
  /**
   * 到手价的完整画像（R-9.7 三列判定需要）：obj / code / 正文形态。
   * prom2 保留旧的 Json|null 签名（其它调用方与既有断言不变），内部委托给它。
   */
  prom2Detail(row: Json, keyword: string): Promise<{ obj: Json | null; code: unknown; bodyShape: 'object' | 'non-object' }>
  misc(methodName: string, extra?: Record<string, string>): Promise<unknown>
}

/**
 * 端点工厂。`post` 可注入：离线烟测注入假实现，全程零网络（契约 §5「传输层可注入」）。
 * 配置与代理每次调用现取（C-4.2），不做启动期快照。
 */
export function createEndpoints(post: Transport, cfg: Config, creds: Credentials): EndpointBundle {
  const secrets = [creds.token, creds.devId]

  async function call(endpoint: string, base: string, path: string, extra: Record<string, string>): Promise<unknown> {
    const params: Record<string, string> = { ...commonParams(creds), ...extra }
    const opts: PostOptions = { timeoutMs: timeoutOf(cfg), proxy: effectiveProxy(cfg) }
    const url = joinUrl(base, path)
    const res: PostResult = await post(url, params, opts)
    if (!okStatus(res.status)) {
      throw new MmbError('http_error', `HTTP ${res.status}（${endpoint}）`, {
        status: res.status,
        endpoint,
        proxy: opts.proxy !== '',
      })
    }
    const body = stripJsonp(res.text, secrets)
    throwIfDead(body, endpoint, secrets)
    return body
  }

  /**
   * E3 到手价的唯一请求构造点（prom2 与 prom2Detail 共用）。
   * 除 `api_error` 以外的判定留给调用方：R-9.7 需要区分「记 alive / 业务 empty / 形态不符」，
   * 而这三列取决于 `code` 与正文形态，不能在这里压成 Json|null。
   */
  async function prom2DetailOf(row: Json, keyword: string): Promise<{ obj: Json | null; code: unknown; bodyShape: 'object' | 'non-object' }> {
    const productInfos = JSON.stringify([promItem(row)])
    const body = await call('prom2', baseUrlOf(cfg.searchBaseUrl, CONFIG_DEFAULTS.searchBaseUrl), PROM_PATH, {
      sourceFrom: 'mp_search_list',
      productInfos,
      priceHtml: '',
      discountHtml: '',
      searchKey: keyword,
      searchId: '',
      isNeedUserName: '0',
      hasPullPromotion: 'false',
      callScene: 'search_price_list',
      allowanceFormulaTestGroup: 'b',
      govPriceTestGroup: 'false',
    })
    const bodyShape: 'object' | 'non-object' =
      body !== null && typeof body === 'object' && !Array.isArray(body) ? 'object' : 'non-object'
    const root = asRecord(body) ?? {}
    const code = root.code
    if (code !== undefined && code !== null && Number(code) !== 1000) {
      const msg = maskedMsg(root, secrets)
      throw new MmbError('api_error', `到手价接口业务错误：code=${String(code)} msg=${msg}`, {
        code,
        msg,
        endpoint: 'prom2',
      })
    }
    const obj = asRecord(root.obj)
    return { obj: obj !== null && Object.keys(obj).length > 0 ? obj : null, code, bodyShape }
  }

  /** 搜索请求的唯一构造点（search 与 probeSearch 共用，避免两份参数表漂移）。 */
  async function searchRequest(args: { keyword: string; page?: number; orderby?: string }): Promise<unknown> {
    return call('search', baseUrlOf(cfg.searchBaseUrl, CONFIG_DEFAULTS.searchBaseUrl), SEARCH_PATH, {
      page: String(args.page ?? 1),
      key: args.keyword,
      iszy: '',
      orderby: args.orderby ?? 'MR',
    })
  }

  return {
    /** E1 搜索：返回 searchData 行数组（不做分词过滤，原样返回）。 */
    async search(args): Promise<Json[]> {
      const body = await searchRequest(args)
      const root = asRecord(body)
      const { rows, shapeOk } = extractSearch(root)
      if (shapeOk) return rows
      // 没有 searchData 时才能判业务码：成功码未记录（Hermes 从不检查），
      // 因此只把「明确的异常码」判 api_error（0/1/200/1000 视作成功族的已知取值），
      // 其余情况按 0 行处理（E1-2：0 行 → empty，是活票的证据）。
      const code = root?.code
      const num = code === undefined || code === null ? null : Number(code)
      if (num !== null && Number.isFinite(num) && ![0, 1, 200, 1000].includes(num)) {
        const msg = maskedMsg(root ?? {}, secrets)
        throw new MmbError('api_error', `搜索接口业务错误：code=${String(code)} msg=${msg}`, {
          code,
          msg,
          endpoint: 'search',
        })
      }
      // R-2b：合法 JSON 但没有 searchData、也不是已知成功码——这不是「0 行」，
      // 是「响应形态不符预期」。旧实现返回 [] 会让 mmb_search / mmb_prom 把会话记成 alive，
      // 与 566 小时假绿同类。真正的 0 行响应是 { searchData: [] }（shapeOk=true，走上面的分支）。
      const shape = body === null ? 'null' : Array.isArray(body) ? 'array' : root === null ? 'primitive' : 'object'
      throw new MmbError(
        UNEXPECTED_RESPONSE,
        `搜索响应形态不符预期（顶层 ${shape}，没有可用的 searchData），无法据此判定会话有效；这不是「0 行」`,
        { endpoint: 'search', shape, code: root?.code ?? null },
      )
    },

    /**
     * 探针专用（R-2a）：与 search 同一个端点、同一份请求构造，但额外回答
     * 「响应形态像不像搜索」。探针**不能**因为「拿到了合法 JSON」就判活票——
     * 网关/WAF/杂项端点的任意 JSON 都会让状态条转绿，那正是 566 小时假绿的同类风险。
     */
    async probeSearch(args): Promise<ProbeSearchResult> {
      const body = await searchRequest(args)
      const root = asRecord(body)
      const { rows, shapeOk } = extractSearch(root)
      return {
        shapeOk,
        rows,
        code: root?.code ?? null,
        shape: body === null ? 'null' : Array.isArray(body) ? 'array' : root === null ? 'primitive' : 'object',
      }
    },

    /** E2 历史曲线：成功码 1；data.single 缺失/为空 → not_found（确定性的「没有」，不重试）。 */
    async trend(args): Promise<Json> {
      const body = await call('trend', baseUrlOf(cfg.historyBaseUrl, CONFIG_DEFAULTS.historyBaseUrl), TREND_PATH, {
        method: 'get_history_trend',
        p_url: args.url,
        cFrom: 'weixin',
      })
      const root = asRecord(body) ?? {}
      const code = Number(root.code)
      if (code !== 1) {
        const msg = maskedMsg(root, secrets)
        throw new MmbError('api_error', `趋势接口业务错误：code=${String(root.code ?? '')} msg=${msg}`, {
          code: root.code ?? null,
          msg,
          endpoint: 'trend',
        })
      }
      const single = asRecord(asRecord(root.data)?.single)
      if (single === null || Object.keys(single).length === 0) {
        throw new MmbError('not_found', '该链接未被慢慢买收录（趋势接口返回空 single）', { endpoint: 'trend', url: args.url })
      }
      return single
    },

    /** E3 到手价：productInfos 只由真实搜索行构造；`code` 存在且不是 1000 → api_error。 */
    async prom2(row, keyword): Promise<Json | null> {
      return (await prom2DetailOf(row, keyword)).obj
    },

    async prom2Detail(row, keyword) {
      return prom2DetailOf(row, keyword)
    },

    /**
     * E4 杂项分发（methodName = isHistoryLink / getTrendTopNum / GetHtmlTemp …）。
     * 仅内部使用：不暴露成工具，**禁止**用来判断会话存活（R-9.2 / E4-3 / X-10）——
     * 实测该方法的链接判定对死票照常返回，作为探针已连续假绿 566 小时。
     */
    async misc(methodName, extra = {}): Promise<unknown> {
      return call('misc', baseUrlOf(cfg.miscBaseUrl, CONFIG_DEFAULTS.miscBaseUrl), MISC_PATH, {
        methodName,
        ...extra,
      })
    },
  }
}

/**
 * E3 的搜索行 → productInfos 元素（契约 §6.4，照 Hermes `_prom_item()` 原样移植）。
 * 两处改名、一处必带：`price → currentPrice`、`promInfo → prominfo`、`stteId` 必带。
 */
export function promItem(row: Json): Json {
  const pr = row.promInfo
  const promInfoStr = typeof pr === 'string' ? pr : JSON.stringify(pr ?? '')
  const url = typeof row.prourl === 'string' && row.prourl !== '' ? row.prourl : row.url ?? ''
  const sku = row.skuid !== undefined && row.skuid !== null && row.skuid !== '' ? row.skuid : row.itemid ?? ''
  return {
    id: row.id ?? '',
    scid: String(row.siteid ?? '1'),
    skuid: String(sku),
    url,
    currentPrice: row.price ?? '',
    actprice: String(row.actprice || '0'),
    acturl: row.acturl ?? '',
    actinfo: row.actinfo ?? '',
    derivePrice: row.derivePrice ?? '',
    prominfo: promInfoStr,
    discountCard: row.discountCard ?? '',
    classid: String(row.classid ?? ''),
    acttype: row.acttype ?? '',
    priceTag: typeof row.priceTag === 'string' ? row.priceTag : '',
    actStartTime: row.actStartTime ?? '1970-01-01 08:00:00',
    actEndTime: row.actEndTime ?? '1970-01-01 08:00:00',
    actList: row.actList ?? [],
    actutime: row.actutime ?? '1970-01-01 08:00:00',
    spbh: row.spbh ?? '',
    shopId: String(row.shopId ?? ''),
    baicaiFinalPromotion: row.baicaiFinalPromotion ?? [],
    baicaiFinalPromotionPrice: row.baicaiFinalPromotionPrice ?? '',
    sptag: row.sptag ?? [],
    goodsClassId: String(row.goodsClassId ?? ''),
    goodsUpdateTime: row.goodsUpdateTime ?? '',
    count: String(row.count ?? '0'),
    stteId: row.stteId ?? '',
  }
}
