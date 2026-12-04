/** 10 个公共参数（契约 §6.1 / F-1）。
 *
 *  注意：任务书早期版本写「11 个公共参数」，实测 Hermes `_common()` 只返回 10 个键；
 *  本文件逐字对齐那 10 个键，不多不少。键名、取值都不改（契约硬约束）。 */

/** `c_mjtNameConfig` 原文，照 Hermes `MJT_CONFIG`。 */
export const MJT_CONFIG = '{"津贴":"补贴","猫超补贴":"猫超津贴","慢津贴":"慢慢买补贴"}'

/** 巧合校验用的键序列（离线烟测 F1 断言「恰好 10 个」）。 */
export const PUBLIC_KEYS = [
  't',
  'v',
  'jsoncallback',
  'sign',
  'lsjyhm',
  'c_from',
  '3rd_session',
  'c_app',
  'c_mmbDevId',
  'c_mjtNameConfig',
] as const

export interface Credentials {
  token: string
  devId: string
}

/**
 * 铺公共参数。`t` 与 `sign` 必须是同一个值（服务端不校验签名，但不能两处取两次时间）。
 * `3rd_session` 是数字开头的键名，作为表单键完全合法。
 */
export function commonParams(creds: Credentials, nowMs: number = Date.now()): Record<string, string> {
  const t = String(Math.trunc(nowMs))
  return {
    t,
    v: '2',
    jsoncallback: '?',
    sign: t,
    lsjyhm: '',
    c_from: 'wx_trend',
    '3rd_session': creds.token,
    c_app: 'lsj_mini',
    c_mmbDevId: creds.devId,
    c_mjtNameConfig: MJT_CONFIG,
  }
}
