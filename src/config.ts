/** 配置面（契约 §4）：全部 volatile（改配置即时生效，不做启动期快照）。
 *  零密钥字段：session / dev_id / 它们的片段或哈希一律不进配置面（C-4.1）。 */
import Schema from '@deepseek-ai/schemastery'

export interface Config {
  /** 搜索与到手价共享的主机根地址（末尾无斜杠）。 */
  readonly searchBaseUrl?: string
  /** 历史曲线端点主机根地址。 */
  readonly historyBaseUrl?: string
  /** 杂项分发端点主机根地址（不作探针）。 */
  readonly miscBaseUrl?: string
  /** 单个 HTTP 请求的预算毫秒；非法值一律回落 20000。 */
  readonly timeoutMs?: number
  /** 数据目录；空 = $DSH_HOME/data/dsh-plugin-manmanbuy。 */
  readonly dataDir?: string
  /** HTTP(S) 代理；空 = 直连。 */
  readonly proxy?: string
  /** 探针间隔分钟；0 = 关闭。 */
  readonly probeIntervalMin?: number
  /** 是否允许首次启动时一次性只读导入旧凭证。 */
  readonly importFromHermes?: boolean
  /** 旧凭证文件完整路径；空 = 内置默认（只给离线烟测喂夹具用）。 */
  readonly importSourcePath?: string
}

export const CONFIG_DEFAULTS = {
  searchBaseUrl: 'https://apapia-search-weblogic.manmanbuy.com',
  historyBaseUrl: 'https://apapia-history.manmanbuy.com',
  miscBaseUrl: 'https://apapia.manmanbuy.com',
  timeoutMs: 20000,
  dataDir: '',
  proxy: '',
  probeIntervalMin: 360,
  importFromHermes: true,
  importSourcePath: '',
} as const

const fields = () => ({
  searchBaseUrl: Schema.string().default(CONFIG_DEFAULTS.searchBaseUrl).description('搜索 + 到手价主机根地址'),
  historyBaseUrl: Schema.string().default(CONFIG_DEFAULTS.historyBaseUrl).description('历史曲线主机根地址'),
  miscBaseUrl: Schema.string().default(CONFIG_DEFAULTS.miscBaseUrl).description('杂项分发主机根地址（不作探针）'),
  timeoutMs: Schema.number().default(CONFIG_DEFAULTS.timeoutMs).description('单次 HTTP 预算（毫秒）'),
  dataDir: Schema.string().default('').description('数据目录（空 = 宿主数据目录）'),
  proxy: Schema.string().default('').description('HTTP(S) 代理；空 = 直连'),
  probeIntervalMin: Schema.number().default(CONFIG_DEFAULTS.probeIntervalMin).description('会话探针间隔（分钟，0=关闭）'),
  importFromHermes: Schema.boolean().default(true).description('首次启动允许一次性只读导入旧凭证'),
  importSourcePath: Schema.string().default('').description('旧凭证文件路径（空 = 内置默认；仅烟测用）'),
})

/** 新代（dsh >= 0.2）配置：全部 volatile 引用。 */
export const Config = Schema.object(
  Object.fromEntries(Object.entries(fields()).map(([k, s]) => [k, s.volatile()])),
)

export function readLive(v: unknown): unknown {
  if (v !== null && typeof v === 'object' && typeof (v as { get?: unknown }).get === 'function') {
    return (v as { get: () => unknown }).get()
  }
  return v
}

/** 摊平成可直接读的 live 视图：每次属性访问都经 .get() 现取。 */
export function liveConfig(raw: Config | undefined): Config {
  const src = (raw ?? {}) as Record<string, unknown>
  return new Proxy({} as Record<string, unknown>, {
    get: (_t, k) => (typeof k === 'string' ? readLive(src[k]) : undefined),
    has: (_t, k) => typeof k === 'string' && k in src,
    ownKeys: () => Reflect.ownKeys(src),
    getOwnPropertyDescriptor: (_t, k) => ({
      enumerable: true,
      configurable: true,
      value: typeof k === 'string' ? readLive(src[k]) : undefined,
    }),
  }) as Config
}

/** 契约 C-4.3：timeoutMs 的唯一取值入口 —— 有限正数才用，否则 20000。 */
export function timeoutOf(cfg: Config): number {
  const n = Number(cfg.timeoutMs)
  return Number.isFinite(n) && n > 0 ? n : 20000
}

/** 探针间隔：有限非负数才用，否则回落 360；0 = 关闭。 */
export function probeIntervalOf(raw: unknown): number {
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) return 360
  return Math.floor(n)
}

/** 主机根地址：去尾部斜杠，缺省回落契约默认值。 */
export function baseUrlOf(v: unknown, fallback: string): string {
  const s = typeof v === 'string' ? v.trim() : ''
  const base = s === '' ? fallback : s
  return base.replace(/\/+$/, '')
}
