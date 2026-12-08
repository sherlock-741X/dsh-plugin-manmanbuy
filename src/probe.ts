/** 会话探针（网页通道版）。
 *
 *  判据不再是「打业务接口看 code」——网页通道下最便宜且最准的一枪是：
 *  带着登录 cookie 打开一次工具页，看页面里有没有「历史优惠」块。
 *  没登录就直接 skipped，不算结论；只有明确失效才写 dead。
 */
import type { Config } from './config.js'
import { effectiveProbeIntervalMin, loadState, logLine, patchState, recordConclusion } from './store.js'
import { isMmbError } from './shared.js'
import { loadWebSession, webLoggedIn, webSessionAlive } from './web.js'

type Json = Record<string, unknown>

export interface ProbeStatus {
  interval_min: number
  next_at: string | null
  last_check_at: string | null
  result: string | null
  elapsed_ms: number | null
}

export interface ProbeOutcome extends Json {
  result: 'alive' | 'dead' | 'unknown' | 'skipped'
  elapsed_ms: number
  text: string
  at: string
}

function nowIso(): string {
  return new Date().toISOString()
}

function patchProbe(cfg: Config, result: string, elapsedMs: number): void {
  patchState(cfg, (st) => {
    st.probe = { last_check_at: nowIso(), elapsed_ms: Math.round(elapsedMs), result }
  })
}

/** 立即探一枪。 */
export async function probeNow(cfg: Config, checkedBy = 'probe'): Promise<ProbeOutcome> {
  const at = nowIso()
  const session = loadWebSession(cfg)
  if (!webLoggedIn(cfg)) {
    logLine(cfg, `探针跳过：未登录（cookie ${String(Object.keys(session.login).length)} 项）`)
    return { result: 'skipped', elapsed_ms: 0, text: '未登录，探针跳过', at }
  }
  const t0 = Date.now()
  try {
    const r = await webSessionAlive(cfg)
    const elapsed = Date.now() - t0
    if (r.alive) {
      recordConclusion(cfg, { result: 'alive', text: r.detail, endpoint: 'web', checkedBy })
      patchProbe(cfg, 'alive', elapsed)
      logLine(cfg, `探针 alive（${String(elapsed)}ms）`)
      return { result: 'alive', elapsed_ms: elapsed, text: r.detail, at }
    }
    recordConclusion(cfg, { result: 'dead', text: r.detail, endpoint: 'web', checkedBy, stage: 'login_required' })
    patchProbe(cfg, 'dead', elapsed)
    logLine(cfg, `探针 dead：${r.detail}（${String(elapsed)}ms）`, true)
    return { result: 'dead', elapsed_ms: elapsed, text: r.detail, at }
  } catch (e) {
    const elapsed = Date.now() - t0
    const msg = isMmbError(e) ? e.message : e instanceof Error ? e.message : String(e)
    // 网络/解析问题不代表登录态失效：只记 unknown，不写 dead。
    recordConclusion(cfg, { result: 'unknown', text: msg, endpoint: 'web', checkedBy })
    patchProbe(cfg, 'unknown', elapsed)
    logLine(cfg, `探针 unknown（${String(elapsed)}ms）：${msg}`)
    return { result: 'unknown', elapsed_ms: elapsed, text: msg, at }
  }
}

/** 定时探针：间隔取设置页覆盖或配置默认；0 = 关闭。 */
export class Scheduler {
  private timer: ReturnType<typeof setTimeout> | null = null
  private disposed = false
  private running = false
  private nextAt: number | null = null

  constructor(private readonly cfg: Config) {}

  start(): void {
    this.arm(30_000)
  }

  stop(): void {
    this.disposed = true
    this.clear()
  }

  /** 改设置、登录成功之后重排。 */
  refresh(): void {
    if (this.disposed) return
    this.arm(0)
  }

  status(): ProbeStatus {
    const st = loadState(this.cfg)
    return {
      interval_min: effectiveProbeIntervalMin(this.cfg),
      next_at: this.nextAt !== null ? new Date(this.nextAt).toISOString() : null,
      last_check_at: st.probe?.last_check_at ?? null,
      result: st.probe?.result ?? null,
      elapsed_ms: typeof st.probe?.elapsed_ms === 'number' ? st.probe.elapsed_ms : null,
    }
  }

  async probeNow(checkedBy = 'probe'): Promise<ProbeOutcome> {
    return probeNow(this.cfg, checkedBy)
  }

  private clear(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.nextAt = null
  }

  private arm(firstDelayMs: number): void {
    this.clear()
    if (this.disposed) return
    const min = effectiveProbeIntervalMin(this.cfg)
    if (min <= 0) return // 0 = 关闭
    this.schedule(firstDelayMs)
  }

  private schedule(delayMs: number): void {
    if (this.disposed) return
    const wait = Math.max(0, delayMs)
    this.nextAt = Date.now() + wait
    this.timer = setTimeout(() => {
      this.timer = null
      void this.tick()
    }, wait)
    if (typeof this.timer.unref === 'function') this.timer.unref()
  }

  private async tick(): Promise<void> {
    if (this.disposed) return
    const min = effectiveProbeIntervalMin(this.cfg)
    if (min <= 0) {
      this.nextAt = null
      return
    }
    if (this.running) {
      this.schedule(min * 60_000)
      return
    }
    this.running = true
    try {
      await probeNow(this.cfg, 'probe')
    } finally {
      this.running = false
    }
    if (this.disposed) return
    this.schedule(min * 60_000)
  }
}
