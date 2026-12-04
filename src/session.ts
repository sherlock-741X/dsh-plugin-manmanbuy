/** 会话失效识别（契约 §7.3 / F-2 / F-3）。
 *
 *  两个端点族的失效形态**不一样**，只认 `code=7700` 会把趋势端点的死票误报成普通业务错误：
 *
 *  | 形态 | 条件 | 实测来源 |
 *  |---|---|---|
 *  | A | `root.code === 7700`（数字或字符串 "7700"）；或 root / data / result / resultObj 任一处 `restrict === true` | search / prom2（P1/P2/P6） |
 *  | B | `root.code === 0` 且 `root.msg === "token失效"` | trendApp.ashx 死票（P3/P4） |
 *  | C | `root.code === 0` 且 `root.msg === "请先登录"` | trendApp.ashx 空票（P5） |
 *
 *  四个 restrict 位置逐个独立判断（不短路、不要求同时出现）；顶层形态实测未复现
 *  （只在 Hermes 笔记里），作为防御识别，不承担主路径。
 *  形态 B/C 是**精确匹配** msg：`msg="链接失效"` 与票无关，误判成死票会让用户白白换票。
 */
import { MmbError, maskSecrets } from './shared.js'

export type SessionForm = 'A' | 'B' | 'C' | null

export interface SessionClass {
  dead: boolean
  code: number | null
  restrictAction: string | null
  where: string[]
  form: SessionForm
  /** 死票细分：A/B = session_invalid，C = not_logged_in（空票与失效票给不同错误码）。 */
  errorCode: 'session_invalid' | 'not_logged_in' | null
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

function asNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}

export function classifySession(body: unknown): SessionClass {
  const root = asRecord(body) ?? {}
  const code = asNumber(root.code)
  const positions: Array<[string, Record<string, unknown> | null]> = [
    ['root', root],
    ['data', asRecord(root.data)],
    ['result', asRecord(root.result)],
    ['resultObj', asRecord(root.resultObj)],
  ]

  // S-7.1：四个位置逐个独立判断，where 记录全部命中位置。
  const where: string[] = []
  for (const [name, node] of positions) {
    if (node !== null && node.restrict === true) where.push(name)
  }

  // S-7.3：restrictAction 依次从四个位置取第一个非空值。
  let restrictAction: string | null = null
  for (const [, node] of positions) {
    if (node === null) continue
    const a = node.restrictAction
    if (typeof a === 'string' && a.trim() !== '') {
      restrictAction = a.trim()
      break
    }
  }

  const msg = typeof root.msg === 'string' ? root.msg : ''
  let form: SessionForm = null
  if (code === 7700 || root.code === '7700' || where.length > 0) form = 'A'
  else if (code === 0 && msg === 'token失效') form = 'B'
  else if (code === 0 && msg === '请先登录') form = 'C'

  const errorCode = form === 'C' ? 'not_logged_in' : form === null ? null : 'session_invalid'
  return { dead: form !== null, code: form === null ? code : code ?? (form === 'A' ? 7700 : 0), restrictAction, where, form, errorCode }
}

/** 死票的诊断对象（契约 §7.5 的 data，外加区分空票/失效票的 error_code）。 */
export function sessionDeadData(cls: SessionClass, endpoint: string): Record<string, unknown> {
  return {
    session: 'dead',
    error_code: cls.errorCode ?? 'session_invalid',
    code: cls.code,
    restrict_action: cls.restrictAction,
    where: cls.where,
    form: cls.form,
    endpoint,
  }
}

export function deadText(cls: SessionClass): string {
  if (cls.form === 'C') {
    return '未登录：服务端返回「请先登录」（空票或票未带上）。这是确定性错误，勿重试，请在设置页填入会话票。'
  }
  const action = cls.restrictAction !== null ? `（restrictAction=${cls.restrictAction}）` : ''
  const where = cls.where.length > 0 ? `[命中位置 ${cls.where.join(',')}]` : ''
  return `会话票已失效${action}${where}。这是确定性错误，勿重试，请换票后重试。`
}

/**
 * 死票判定**先于**一切业务码判断（S-7.4）：命中即抛 `token_dead`，
 * 调用方不需要再判 code。非死票原样返回判定结果，供状态卡使用。
 */
export function throwIfDead(body: unknown, endpoint: string, secrets: readonly string[] = []): SessionClass {
  const cls = classifySession(body)
  if (!cls.dead) return cls
  throw new MmbError('token_dead', maskSecrets(deadText(cls), secrets), sessionDeadData(cls, endpoint))
}
