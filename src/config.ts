/** 配置面：全部 volatile（改配置即时生效，不做启动期快照）。
 *  零密钥字段：登录 cookie 与它的片段一律不进配置面——只落数据目录的 0600 文件。 */
import Schema from '@deepseek-ai/schemastery'

export interface Config {
  /** 网页通道（历史价格查询工具站）根地址。 */
  readonly webBaseUrl?: string
  /** 单个 HTTP 请求的预算毫秒；非法值一律回落 20000。 */
  readonly timeoutMs?: number
  /** 数据目录；空 = $DSH_HOME/data/dsh-plugin-manmanbuy。 */
  readonly dataDir?: string
  /** HTTP(S) 代理；空 = 直连。 */
  readonly proxy?: string
  /** 探针间隔分钟；0 = 关闭。 */
  readonly probeIntervalMin?: number
  /** 旧凭证文件完整路径；空 = 内置默认（只给离线烟测喂夹具用）。 */
  readonly importSourcePath?: string
}

export const CONFIG_DEFAULTS = {
  /** 网页通道（历史价格查询工具站）根地址；扫码登录后所有查询都走这里。 */
  webBaseUrl: 'https://tool.manmanbuy.com',
  timeoutMs: 20000,
  dataDir: '',
  proxy: '',
  probeIntervalMin: 360,
} as const

const fields = () => ({
    webBaseUrl: Schema.string().default(CONFIG_DEFAULTS.webBaseUrl).description('网页通道根地址（扫码登录后查询走这里）'),
  timeoutMs: Schema.number().default(CONFIG_DEFAULTS.timeoutMs).description('单次 HTTP 预算（毫秒）'),
  dataDir: Schema.string().default('').description('数据目录（空 = 宿主数据目录）'),
  proxy: Schema.string().default('').description('HTTP(S) 代理；空 = 直连'),
  probeIntervalMin: Schema.number().default(CONFIG_DEFAULTS.probeIntervalMin).description('会话探针间隔（分钟，0=关闭）'),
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

/** 主机根地址：去尾部斜杠，缺省回落到网页通道默认值。 */
export function baseUrlOf(v: unknown, fallback: string): string {
  const s = typeof v === 'string' ? v.trim() : ''
  const base = s === '' ? fallback : s
  return base.replace(/\/+$/, '')
}
