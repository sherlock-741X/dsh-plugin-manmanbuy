/** 响应解析：JSONP 剥壳、序列解析、`/Date()/` 解析。
 *
 *  纪律：不信 Content-Type（趋势端点与杂项端点的头都是 text/html，正文却是 JSON）。
 *  解析只看正文。 */
import { MmbError, caliberOfLabel, formatLocal, type Caliber } from './shared.js'

/**
 * JSONP 剥壳（契约 §7.2）。
 *
 *  - 包装与不包装都要能解（实测 index_json.ashx 带 jsoncallback 时两种形态都出现过）。
 *  - 只剥一层：不做 `callback(...)` 具名包装的猜测性剥离。
 *  - 解析结果不是对象时原样返回，由端点函数各自判读。
 *  - `secrets` 用于把上游正文片段里的票值打码后再进错误消息（§8.7d）。
 */
export function stripJsonp(text: string, secrets: readonly string[] = []): unknown {
  const raw = typeof text === 'string' ? text : ''
  let s = raw.trim()
  if (s.startsWith('(') && s.endsWith(')')) s = s.slice(1, -1).trim()
  try {
    return JSON.parse(s) as unknown
  } catch {
    let snippet = s.slice(0, 120)
    for (const secret of secrets) {
      if (typeof secret === 'string' && secret.length >= 4) snippet = snippet.split(secret).join('***')
    }
    throw new MmbError('parse_error', `响应不是合法 JSON（剥壳后前 120 字）：${snippet}`, { snippet })
  }
}

export interface TrendPoint {
  ts: number
  price: number
  label: string
}

export interface SeriesParse {
  points: TrendPoint[]
  warnings: string[]
}

/**
 * 序列解析（契约 §6.3 / D 组）。
 *
 * 服务端给的是字符串：`"[ts,price,label],[ts,price,label],…"`，可能带首尾逗号，
 * 元素内部也可能出现多余的尾逗号（`[ts,price,]`，实测夹具 D1 即如此），
 * 因此补括号前先把 `,]` 收成 `]`，再做一次严格的 JSON.parse。
 * 整体解析失败不抛错：点列给空数组，warnings 里放 `series_parse_error`
 * ——「有商品无曲线」是正常业务情形。
 */
export function parseSeries(raw: unknown): SeriesParse {
  const s = typeof raw === 'string' ? raw.trim() : ''
  const body = s.replace(/^,+/, '').replace(/,+$/, '').trim()
  if (body === '') return { points: [], warnings: [] }
  const json = `[${body.replace(/,\s*\]/g, ']')}]`
  let arr: unknown
  try {
    arr = JSON.parse(json) as unknown
  } catch {
    return { points: [], warnings: ['series_parse_error'] }
  }
  if (!Array.isArray(arr)) return { points: [], warnings: ['series_parse_error'] }
  const points: TrendPoint[] = []
  for (const el of arr) {
    if (!Array.isArray(el) || el.length < 2) continue
    const ts = Number(el[0])
    const price = Number(el[1])
    if (!Number.isFinite(ts) || !Number.isFinite(price)) continue
    const label = el.length >= 3 && typeof el[2] === 'string' ? el[2] : ''
    points.push({ ts, price, label })
  }
  return { points, warnings: [] }
}

/** `/Date(1762971040000-0000)/` → 本地 `YYYY-MM-DD HH:mm`；解析不了原样返回。 */
export function parseMsDate(v: unknown): string {
  if (typeof v === 'number' && Number.isFinite(v)) return formatLocal(v)
  if (typeof v !== 'string') return ''
  const s = v.trim()
  const m = /^\/?Date\(\s*(-?\d+)(?:[+-]\d{4})?\s*\)\/?$/.exec(s)
  if (m === null) return s
  const ms = Number(m[1])
  if (!Number.isFinite(ms)) return s
  return formatLocal(ms)
}

export interface CaliberPoint extends TrendPoint {
  dt: string
  caliber: Caliber
}

/** 把原始点补上 dt 与口径（契约 §11 L-3：口径只由 label 的显式文字决定）。 */
export function decoratePoints(points: readonly TrendPoint[]): CaliberPoint[] {
  return points.map((p) => ({ ...p, dt: formatLocal(p.ts), caliber: caliberOfLabel(p.label) }))
}
