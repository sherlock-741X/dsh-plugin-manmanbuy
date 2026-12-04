/** 会话探针（契约 §9）。
 *
 *  探针 = **一次最小搜索**（固定 key="mmb_probe"）。理由写死在契约 §2.2：
 *  Hermes 用杂项分发端点里的链接判定方法探活，对一张早已失效的票连续 566 小时报 OK ——
 *  那个方法只回答「这段文本像不像商品链接」，不回答「票活没活」。本文件与全仓任何地方
 *  都不得用杂项分发端点（index_json.ashx）判断会话（R-9.2 / X-10）。
 *
 *  三态：alive / dead / error。`error`（网络、超时、非 2xx、解析失败）是「不确定」，
 *  不得把之前的 alive/dead 改掉（R-9.5）。
 *  每次探测（无论三态）都落 state.json 的 probe 段并写一行 engine.log；dead 带 ★（§9.3）。
 */
import type { Config } from './config.js'
import { createEndpoints } from './endpoints.js'
import type { Transport } from './http.js'
import { MmbError, errText, maskSecrets } from './shared.js'
import { effectiveProbeIntervalMin, loadDevId, loadState, loadToken, logLine, patchState, recordConclusion, type ProbeState } from './store.js'

/** 探针专用关键词（固定，不随调用方变化）。 */
export const PROBE_KEYWORD = 'mmb_probe'

export interface ProbeDeps {
  post: Transport
}

export interface ProbeOutcome {
  /** `unknown` = 响应形态不符预期（合法 JSON 但不是搜索响应），无法判定票的生死（R-2a）。 */
  result: 'alive' | 'dead' | 'error' | 'skipped' | 'unknown'
  /** 仅 result=unknown 时有值：响应的顶层 JSON 形态，供诊断（object/array/null/primitive）。 */
  shape?: string
  stage?: string
  session?: 'alive' | 'dead' | 'unknown'
  error_code?: string | null
  code?: number | null
  restrict_action?: string | null
  where?: string[]
  form?: string | null
  elapsed_ms: number
  text: string
  at: string
}

function nowIso(): string {
  return new Date().toISOString()
}

function patchProbe(cfg: Config, result: string, elapsedMs: number): void {
  patchState(cfg, (st) => {
    const probe: ProbeState = { last_check_at: nowIso(), elapsed_ms: Math.round(elapsedMs), result }
    st.probe = probe
  })
}

/**
 * 立即探一枪。返回三态（外加 skipped：没配置票时跳过，不算结论）。
 * 写盘：state.probe（三态都写）+ state.session（只有 alive/dead 这类确定结论才覆盖）。
 */
export async function probeNow(cfg: Config, deps: ProbeDeps, checkedBy = 'probe'): Promise<ProbeOutcome> {
  const token = loadToken(cfg)
  const devId = loadDevId(cfg)
  const at = nowIso()
  if (token === '' || devId === '') {
    logLine(cfg, `探针跳过：未配置 ${token === '' ? 'token' : ''}${token === '' && devId === '' ? ' 与 ' : ''}${devId === '' ? 'dev_id' : ''}`)
    return { result: 'skipped', session: 'unknown', elapsed_ms: 0, text: '未配置会话票或 dev_id，探针跳过', at }
  }

  const t0 = Date.now()
  const secrets = [token, devId]
  try {
    const eps = createEndpoints(deps.post, cfg, { token, devId })
    const res = await eps.probeSearch({ keyword: PROBE_KEYWORD, page: 1, orderby: 'MR' })
    const elapsed = Date.now() - t0
    if (!res.shapeOk) {
      // R-2a：合法 JSON 但不是搜索响应（null / [] / {} / 缺 searchData / 杂项端点形态）
      // 一律不判活票。网关/WAF 回一段任意 JSON 就让状态条转绿，是 566 小时假绿的同类风险。
      const code = typeof res.code === 'number' && Number.isFinite(res.code) ? res.code : null
      const text = `响应形态不符预期（顶层 ${res.shape}，没有可用的 searchData），无法判定票是否有效`
      // R-9.5：之前是 alive 的撤回为 unknown；之前是 dead 的保持 dead。
      recordUnexpectedResponse(cfg, { endpoint: 'search', checkedBy, text, code })
      patchProbe(cfg, 'unknown', elapsed)
      logLine(cfg, `探针 unknown stage=unexpected_response shape=${res.shape}${code === null ? '' : ` code=${String(code)}`}（${elapsed}ms）：不判活票`)
      return { result: 'unknown', stage: 'unexpected_response', session: 'unknown', code, shape: res.shape, elapsed_ms: elapsed, text, at }
    }
    recordConclusion(cfg, { result: 'alive', endpoint: 'search', checkedBy })
    patchProbe(cfg, 'alive', elapsed)
    logLine(cfg, `探针 alive（${elapsed}ms）`)
    return { result: 'alive', session: 'alive', elapsed_ms: elapsed, text: '会话票有效', at }
  } catch (e) {
    const elapsed = Date.now() - t0
    if (e instanceof MmbError && e.stage === 'token_dead') {
      const d = e.detail
      const code = typeof d.code === 'number' ? d.code : null
      const restrictAction = typeof d.restrict_action === 'string' ? d.restrict_action : null
      const where = Array.isArray(d.where) ? (d.where as string[]) : []
      const form = typeof d.form === 'string' ? d.form : null
      const errorCode = typeof d.error_code === 'string' ? d.error_code : null
      recordConclusion(cfg, {
        result: 'dead',
        endpoint: 'search',
        checkedBy,
        errorCode,
        code,
        restrictAction,
        where,
        form,
        stage: 'token_dead',
        text: maskSecrets(e.message, secrets),
      })
      patchProbe(cfg, 'dead', elapsed)
      logLine(cfg, `探针 dead code=${String(code ?? '')} restrictAction=${String(restrictAction ?? '')}${where.length > 0 ? ` where=${where.join(',')}` : ''}（${elapsed}ms）`, true)
      return {
        result: 'dead',
        stage: 'token_dead',
        session: 'dead',
        error_code: errorCode,
        code,
        restrict_action: restrictAction,
        where,
        form,
        elapsed_ms: elapsed,
        text: maskSecrets(e.message, secrets),
        at,
      }
    }
    const stage = e instanceof MmbError ? e.stage : 'internal_error'
    // 同一路径会写 state.last_error 与 engine.log：上游片段先打码（P-8.7d / R-1）。
    const text = maskSecrets(e instanceof MmbError ? e.message : errText(e), secrets)
    patchProbe(cfg, 'error', elapsed)
    patchState(cfg, (st) => {
      st.last_error = { at, stage, text, endpoint: 'search' }
    })
    logLine(cfg, `探针 error stage=${stage}（${elapsed}ms）：${text}`)
    return { result: 'error', stage, session: undefined, elapsed_ms: elapsed, text, at }
  }
}

/**
 * 形态不符（unknown + unexpected_response）的统一落盘（契约 R-9.5 / R-9.6；t14 R2-1）。
 *
 *  - 写 `last_error.stage='unexpected_response'`；
 *  - 若当前 `session.result === 'alive'` → **撤回为 `unknown`**：此刻拿不到活票证据，
 *    就不能继续显示「有效」（不得转绿，X-13）；
 *  - 已有的 `dead` **保持不变**：「不确定」不能把失效改回未知，更不能改回有效。
 *
 * 探针路径与业务路径（tools.failFrom / mmb_prom）共用这一份实现，不写第二套。
 */
export function recordUnexpectedResponse(
  cfg: Config,
  opts: { endpoint: string; checkedBy: string; text: string; code?: number | null },
): void {
  const at = nowIso()
  patchState(cfg, (st) => {
    st.last_error = { at, stage: 'unexpected_response', text: opts.text, endpoint: opts.endpoint }
    if (st.session?.result === 'alive') {
      st.session = {
        result: 'unknown',
        error_code: 'unexpected_response',
        ...(typeof opts.code === 'number' && Number.isFinite(opts.code) ? { code: opts.code } : {}),
        checked_at: at,
        checked_by: opts.checkedBy,
        endpoint: opts.endpoint,
      }
    }
  })
}

export interface ProbeStatus {
  interval_min: number
  next_at: string | null
  last_check_at: string | null
  result: string | null
  elapsed_ms: number | null
}

/** 宿主内定时器：挂在插件 effect 上，卸载即清（契约 §9.2）。 */
export class Scheduler {
  private timer: NodeJS.Timeout | null = null
  private disposed = false
  private running = false
  private nextAt: number | null = null

  constructor(private readonly cfg: Config, private readonly deps: ProbeDeps) {}

  start(): void {
    this.arm(30_000)
  }

  stop(): void {
    this.disposed = true
    this.clear()
  }

  /** 改设置、`mmb_token set` 之后重排。 */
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

  /** 手动探一枪（工具与路由复用同一个实现）。 */
  async probeNow(checkedBy = 'probe'): Promise<ProbeOutcome> {
    return probeNow(this.cfg, this.deps, checkedBy)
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
    // 上一枪还没回来就不叠加下一枪（§9.2）。
    if (this.running) {
      this.schedule(min * 60_000)
      return
    }
    this.running = true
    try {
      await probeNow(this.cfg, this.deps, 'probe')
    } finally {
      this.running = false
    }
    if (this.disposed) return
    this.schedule(min * 60_000)
  }
}
