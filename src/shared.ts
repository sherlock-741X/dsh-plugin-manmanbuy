/** 共用小件：错误类型（带 stage）、结果信封、密钥打码、时间格式化。
 *  全仓的 error 分类都在这里定义，工具与路由只认这些 stage。 */

export type Stage =
  | 'network_error'
  | 'timeout'
  | 'http_error'
  | 'parse_error'
  | 'token_dead'
  | 'api_error'
  | 'not_found'
  | 'bad_input'
  | 'config_missing'
  | 'internal_error'

export class MmbError extends Error {
  override readonly name = 'MmbError'
  readonly stage: Stage
  readonly detail: Record<string, unknown>

  constructor(stage: Stage, message: string, detail: Record<string, unknown> = {}) {
    super(message)
    this.stage = stage
    this.detail = detail
  }
}

export function isMmbError(e: unknown): e is MmbError {
  return e instanceof MmbError
}

export type ToolStatus = 'ok' | 'empty' | 'error'

/** 工具与路由共用的信封（契约 §7.4）。 */
export interface Envelope {
  ok: boolean
  status: ToolStatus
  stage: string
  count: number
  elapsed_ms: number
  text: string
  data: unknown
}

export function okEnvelope(text: string, data: unknown, count = 0): Envelope {
  return { ok: true, status: 'ok', stage: '', count, elapsed_ms: 0, text, data: data ?? null }
}

export function emptyEnvelope(text: string, data: unknown = null): Envelope {
  return { ok: true, status: 'empty', stage: '', count: 0, elapsed_ms: 0, text, data: data ?? null }
}

export function errorEnvelope(stage: Stage | string, text: string, data: unknown = null): Envelope {
  return { ok: false, status: 'error', stage, count: 0, elapsed_ms: 0, text, data: data ?? null }
}

export function withElapsed(t0: number, env: Envelope): Envelope {
  return { ...env, elapsed_ms: Math.max(0, Date.now() - t0) }
}

/** 契约 L-7：每个趋势类结果的 text 末尾固定附这一句。 */
export const CALIBER_NOTE =
  '口径说明：序列混有挂牌价/补贴价/到手价，未做清洗；最高最低值为原始极值，请结合各点标注判断。'

/** 价格口径（契约 §11）。没有 caliber 的裸价格数字不允许出现在输出里。 */
export type Caliber = 'list' | 'final' | 'subsidy' | 'unknown'

export const CALIBER_LABEL: Record<Caliber, string> = {
  list: '挂牌',
  final: '到手',
  subsidy: '补贴',
  unknown: '未知',
}

/** 会话票与 dev_id 的格式（契约 §8.2）。 */
export const SESSION_RE = /^[A-Za-z0-9_-]{16,256}$/
export const DEV_ID_RE = /^[A-Za-z0-9_-]{1,128}$/

/** 只写不打印：把已知密钥值从任意文本里抹掉（契约 §8.7d）。 */
export function maskSecrets(text: string, secrets: readonly string[]): string {
  let out = text
  for (const s of secrets) {
    if (typeof s === 'string' && s.length >= 4) out = out.split(s).join('***')
  }
  return out
}

/** 本地时区的 `YYYY-MM-DD HH:mm`（趋势点的 dt）。 */
export function formatLocal(ms: number): string {
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export function numOrNull(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string') {
    const s = v.trim()
    if (s === '') return null
    const n = Number(s)
    return Number.isFinite(n) ? n : null
  }
  return null
}

export function intOr(v: unknown, fallback: number): number {
  const n = numOrNull(v)
  return n === null || !Number.isInteger(n) ? fallback : n
}

export function errText(e: unknown): string {
  if (e instanceof Error) return e.message
  return String(e)
}

/** 趋势点 label → 口径（契约 L-3：只看显式文字，不放宽）。 */
export function caliberOfLabel(label: string): Caliber {
  if (label.includes('补贴')) return 'subsidy'
  if (label.includes('到手')) return 'final'
  if (label.includes('挂牌')) return 'list'
  return 'unknown'
}
