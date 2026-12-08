/** 「慢慢买 · 历史价格查询」插件设置卡（客户端半边）。
 *
 *  网页通道版：登录从「手填会话票」换成「微信扫码」，查询全部走网页。
 *  挂载方式与 zhihu / xhs 同构：只等 `plugins.bundle.config` 槽位，注册一张设置卡。
 *
 *  三条纪律：
 *   - 登录 cookie 只写不打印：卡片只显示「已登录 / cookie 项数 / 保存时间」，不回显任何值；
 *   - 失效不静默：未登录或 cookie 失效时，卡片顶部就是状态条并给出扫码入口；
 *   - 给人读的结论：状态区一律说人话，stage 原样留在括号里便于排障。
 *
 *  样式只引用宿主主题 token（--dsw-alias-*），局部变量统一映射成 --mmb-* 并带回退值。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

const PANEL_ID = 'dsh-plugin-manmanbuy'
const SLOT = 'plugins.bundle.config'
const NAME = '慢慢买'
const VERSION = '0.2.0'

/** 卡片自发请求只打这几条同源路由。 */
const API = {
  status: '/api/dsh-plugin-manmanbuy/status',
  settings: '/api/dsh-plugin-manmanbuy/settings',
  probe: '/api/dsh-plugin-manmanbuy/probe',
  loginStart: '/api/dsh-plugin-manmanbuy/login/start',
  loginPoll: '/api/dsh-plugin-manmanbuy/login/poll',
  loginLogout: '/api/dsh-plugin-manmanbuy/login/logout',
}

// ────────────────────────────── 服务端出参 ──────────────────────────────

export interface MmbEnvelope {
  ok: boolean
  status: 'ok' | 'empty' | 'error'
  stage: string
  count: number
  elapsed_ms: number
  text: string
  data: unknown
}

export interface MmbSession {
  result: 'alive' | 'dead' | 'unknown'
  error_code?: string | null
  code?: number | null
  restrict_action?: string | null
  where?: string[]
  form?: string | null
  checked_at?: string
  checked_by?: string
  endpoint?: string
  elapsed_ms: number
}

export interface MmbStatus {
  session: MmbSession
  login: { logged_in: boolean; cookie_names: string[]; saved_at: string | null }
  probe: {
    interval_min: number
    next_at: string | null
    last_check_at: string | null
    result: string | null
    elapsed_ms: number | null
  }
  last_ok_at: string | null
  last_error: { at?: string; stage?: string; text?: string; endpoint?: string } | null
  config: { timeout_ms: number; web_host?: string; probe_interval_min?: number }
  probe_now?: Record<string, unknown>
}

export interface QrStart {
  qr_code_url: string
  scene_str: string
  timeout_sec: number
}

type Tone = 'ok' | 'warn' | 'err' | 'unknown'

// ────────────────────────────── 样式（只吃宿主主题 token） ──────────────────────────────

export const MMB_CSS = `
/* 主题适配约定（同 zhihu / xhs / tennis）：颜色只出现在描边/填充/圆点/胶囊上，文字一律用 label token；
   淡色块用 color-mix(label N%) 而不是写死某个透明色值，亮/暗两套主题都保证对比度。
   变量映射集中在这里，组件里不写任何色值。 */
.mmb{
  --mmb-ok:var(--dsw-alias-state-success-primary,#16a34a);
  --mmb-warn:var(--dsw-alias-state-warn-primary,#d97706);
  --mmb-err:var(--dsw-alias-state-error-primary,#dc2626);
  --mmb-t1:var(--dsw-alias-label-primary,#1f2937);
  --mmb-t2:var(--dsw-alias-label-secondary,#6b7280);
  --mmb-brand:var(--dsw-alias-brand-primary,currentColor);
  --mmb-line:var(--dsw-alias-border-l2,rgba(127,127,127,.28));
  --mmb-line3:var(--dsw-alias-border-l3,rgba(127,127,127,.18));
  --mmb-fill:var(--dsw-alias-button-primary-fill,var(--dsw-alias-label-primary,currentColor));
  --mmb-on-fill:var(--dsw-alias-label-primary-foreground,var(--dsw-alias-bg-base,#fff));
  --mmb-tint:color-mix(in srgb,var(--mmb-t1) 3.5%,transparent);
  --mmb-tint2:color-mix(in srgb,var(--mmb-t1) 6%,transparent);
  --mmb-tint3:color-mix(in srgb,var(--mmb-t1) 10%,transparent);
  box-sizing:border-box;max-width:880px;display:flex;flex-direction:column;gap:12px;
  padding:2px 0 4px;color:var(--mmb-t1);font-variant-numeric:tabular-nums}
.mmb *{box-sizing:border-box}

/* ── 顶部状态条（任何输入字段之前；失效不静默） ── */
.mmb-statusbar{display:flex;align-items:flex-start;gap:9px;flex-wrap:wrap;font-size:12px;line-height:18px;
  padding:9px 12px;border-radius:10px;border:.5px solid var(--mmb-line);background:var(--mmb-tint);color:var(--mmb-t1)}
.mmb-statusbar b{font-weight:620}
.mmb-statusbar .mmb-bar-text{flex:1 1 260px;min-width:0;display:flex;flex-direction:column;gap:2px}
.mmb-statusbar .mmb-bar-sub{color:var(--mmb-t2);font-size:11.5px;line-height:17px}
.mmb-statusbar .mmb-bar-actions{display:flex;gap:8px;align-items:center;margin-left:auto}
.mmb-statusbar.ok{background:color-mix(in srgb,var(--mmb-ok) 11%,transparent);
  border-color:color-mix(in srgb,var(--mmb-ok) 42%,transparent)}
.mmb-statusbar.warn{background:color-mix(in srgb,var(--mmb-warn) 12%,transparent);
  border-color:color-mix(in srgb,var(--mmb-warn) 44%,transparent)}
.mmb-statusbar.dead{background:color-mix(in srgb,var(--mmb-err) 13%,transparent);
  border-color:color-mix(in srgb,var(--mmb-err) 46%,transparent)}
.mmb-bar-dot{width:7px;height:7px;border-radius:50%;flex:none;margin-top:6px;background:var(--mmb-t2)}
.mmb-statusbar.ok .mmb-bar-dot{background:var(--mmb-ok)}
.mmb-statusbar.warn .mmb-bar-dot{background:var(--mmb-warn)}
.mmb-statusbar.dead .mmb-bar-dot{background:var(--mmb-err)}

/* ── 抬头 ── */
.mmb-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.mmb-head-text{display:flex;flex-direction:column;gap:0;min-width:0}
.mmb-head-text b{font-size:13.5px;line-height:19px;font-weight:640;color:var(--mmb-t1)}
.mmb-head-text span{font-size:11px;line-height:16px;color:var(--mmb-t2)}
.mmb-pill{margin-left:auto;display:inline-flex;align-items:center;gap:6px;font-size:11px;line-height:16px;
  padding:3px 10px;border-radius:99px;border:.5px solid var(--mmb-line);color:var(--mmb-t2);background:var(--mmb-tint2)}
.mmb-pill.ok{color:color-mix(in srgb,var(--mmb-ok) 76%,var(--mmb-t1));
  border-color:color-mix(in srgb,var(--mmb-ok) 42%,transparent);background:color-mix(in srgb,var(--mmb-ok) 11%,transparent)}
.mmb-pill.warn{color:color-mix(in srgb,var(--mmb-warn) 80%,var(--mmb-t1));
  border-color:color-mix(in srgb,var(--mmb-warn) 44%,transparent);background:color-mix(in srgb,var(--mmb-warn) 12%,transparent)}
.mmb-pill.err{color:color-mix(in srgb,var(--mmb-err) 82%,var(--mmb-t1));
  border-color:color-mix(in srgb,var(--mmb-err) 46%,transparent);background:color-mix(in srgb,var(--mmb-err) 12%,transparent)}
.mmb-pill i{width:6px;height:6px;border-radius:50%;background:currentColor;font-style:normal}

.mmb-sub{margin:0;font-size:11.5px;line-height:17px;color:var(--mmb-t2)}

/* ── 分区 ── */
.mmb-sec{display:flex;flex-direction:column;gap:10px;padding:12px 13px;border-radius:11px;
  border:.5px solid var(--mmb-line);background:var(--mmb-tint)}
.mmb-sec-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:space-between}
.mmb-sec-head h3{margin:0;font-size:12.5px;line-height:18px;font-weight:620;color:var(--mmb-t1)}
.mmb-sec-head span{font-size:11px;line-height:16px;color:var(--mmb-t2)}
.mmb-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px}

/* ── 字段 ── */
.mmb-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.mmb-field>label{font-size:11.5px;line-height:16px;color:var(--mmb-t2)}
.mmb-input{font:inherit;font-size:12.5px;line-height:19px;padding:7px 10px;border-radius:8px;
  border:.5px solid var(--mmb-line);background:var(--mmb-tint2);color:var(--mmb-t1);min-width:0;width:100%}
.mmb-input::placeholder{color:var(--mmb-t2)}
.mmb-input:focus{outline:none;border-color:var(--mmb-brand)}
.mmb-input:disabled{opacity:.6}
.mmb-hint{font-size:11px;line-height:16px;color:var(--mmb-t2);overflow-wrap:anywhere}
.mmb-hint b{font-weight:600;color:var(--mmb-t1)}
.mmb-mask{display:inline-flex;align-items:center;gap:6px;font-size:11px;line-height:16px;color:var(--mmb-t2)}
.mmb-mask code{font-family:inherit;letter-spacing:.08em;color:var(--mmb-t1);background:var(--mmb-tint2);
  border-radius:5px;padding:0 5px}

/* ── 按钮 ── */
.mmb-foot{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
.mmb-btn{font:inherit;font-size:12px;line-height:18px;padding:6px 13px;border-radius:9px;cursor:pointer;
  border:.5px solid var(--mmb-line);background:transparent;color:var(--mmb-t1);
  transition:background .15s,border-color .15s,transform .12s}
.mmb-btn:hover:not(:disabled){background:var(--mmb-tint2)}
.mmb-btn:active:not(:disabled){transform:translateY(1px)}
.mmb-btn:disabled{opacity:.42;cursor:not-allowed}
.mmb-btn.primary{background:var(--mmb-fill);border-color:transparent;color:var(--mmb-on-fill);font-weight:600}
.mmb-btn.primary:hover:not(:disabled){filter:brightness(1.06)}
.mmb-btn.sm{padding:4px 10px;font-size:11.5px;line-height:16px}

/* ── 状态区（人话，不是 JSON） ── */
.mmb-kv{display:grid;grid-template-columns:96px minmax(0,1fr);gap:6px 12px;margin:0;font-size:12px;line-height:18px}
.mmb-kv dt{color:var(--mmb-t2)}
.mmb-kv dd{margin:0;color:var(--mmb-t1);min-width:0;overflow-wrap:anywhere}
.mmb-kv dd code{font-family:inherit;font-size:11.5px;padding:0 4px;border-radius:5px;background:var(--mmb-tint2);color:var(--mmb-t1)}
.mmb-t-ok{color:color-mix(in srgb,var(--mmb-ok) 74%,var(--mmb-t1))}
.mmb-t-warn{color:color-mix(in srgb,var(--mmb-warn) 78%,var(--mmb-t1))}
.mmb-t-err{color:color-mix(in srgb,var(--mmb-err) 80%,var(--mmb-t1))}
.mmb-tips{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px;
  font-size:11px;line-height:16px;color:var(--mmb-t2)}
.mmb-tips li::before{content:"·";margin-right:6px}

/* ── 消息 / 空 / 加载 / 错误 ── */
.mmb-msg{margin:0;font-size:12px;line-height:18px;padding:8px 11px;border-radius:9px;
  border:.5px solid var(--mmb-line);background:var(--mmb-tint2);color:var(--mmb-t1);white-space:pre-wrap}
.mmb-msg.ok{border-color:color-mix(in srgb,var(--mmb-ok) 42%,transparent);
  background:color-mix(in srgb,var(--mmb-ok) 10%,transparent)}
.mmb-msg.bad{border-color:color-mix(in srgb,var(--mmb-err) 42%,transparent);
  background:color-mix(in srgb,var(--mmb-err) 10%,transparent)}
.mmb-empty{margin:0;font-size:12px;line-height:18px;color:var(--mmb-t2)}
.mmb-loading{display:flex;align-items:center;gap:9px;font-size:12px;line-height:18px;color:var(--mmb-t2)}
.mmb-spinner{width:12px;height:12px;border-radius:50%;border:1.6px solid var(--mmb-line);
  border-top-color:var(--mmb-brand);animation:mmb-spin .9s linear infinite;flex:none}
@keyframes mmb-spin{to{transform:rotate(360deg)}}
.mmb-err{margin:0;font-size:12px;line-height:18px;color:var(--mmb-t1);overflow-wrap:anywhere}

@media (max-width:640px){
  .mmb-kv{grid-template-columns:82px minmax(0,1fr)}
  .mmb-statusbar .mmb-bar-actions{margin-left:0}
}

.mmb-qr{display:flex;gap:16px;align-items:center;padding:12px;border:1px solid var(--mmb-line);border-radius:10px;background:var(--mmb-tint)}
.mmb-qr img{display:block;border-radius:8px;background:#fff;padding:6px}
.mmb-qr-side{display:flex;flex-direction:column;gap:6px}
`

// ────────────────────────────── 小件：时间 / 文案 ──────────────────────────────

function fmtLocal(iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso === '') return ''
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return String(iso)
  const d = new Date(ms)
  const p = (n: number): string => (n < 10 ? '0' + String(n) : String(n))
  return `${String(d.getFullYear())}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function relFuture(iso: string | null, nowMs: number): string {
  if (iso === null) return ''
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return ''
  const diff = Math.round((ms - nowMs) / 60_000)
  if (diff <= 0) return '即将'
  if (diff < 60) return `${String(diff)} 分钟后`
  const h = Math.round(diff / 60)
  if (h < 48) return `${String(h)} 小时后`
  return `${String(Math.round(h / 24))} 天后`
}

function whenText(iso: string | null | undefined, nowMs: number): string {
  if (iso === null || iso === undefined || iso === '') return '尚无'
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return String(iso)
  const diff = Math.round((nowMs - ms) / 60_000)
  const span = diff < 60 ? `${String(Math.max(diff, 0))} 分钟前` : diff < 1440 ? `${String(Math.round(diff / 60))} 小时前` : `${String(Math.round(diff / 1440))} 天前`
  return `${fmtLocal(iso)}（${span}）`
}

function resultText(result: string | null | undefined): string {
  if (result === 'alive') return '登录态有效'
  if (result === 'dead') return '登录态已失效'
  if (result === 'skipped') return '未登录，跳过'
  if (result === 'unknown') return '无法判定'
  return '尚未探测'
}

function sessionLabel(result: string | undefined): string {
  return result === 'alive' ? '登录态有效' : result === 'dead' ? '需要重新登录' : '尚未验证'
}

function sessionTone(result: string | undefined): Tone {
  return result === 'alive' ? 'ok' : result === 'dead' ? 'err' : 'unknown'
}

function proxyLooksOk(v: string): boolean {
  if (v === '') return true
  try {
    const u = new URL(v)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

async function request(url: string, body?: unknown): Promise<MmbEnvelope> {
  const init: RequestInit =
    body === undefined
      ? { method: 'GET', headers: { Accept: 'application/json' } }
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
  const res = await fetch(url, init)
  const j = (await res.json()) as MmbEnvelope
  return j
}

// ────────────────────────────── 状态条 ──────────────────────────────

function toneOf(t: string | null | undefined): Tone {
  if (t === 'alive') return 'ok'
  if (t === 'dead') return 'err'
  return 'unknown'
}

export function StatusBar(props: { status?: MmbStatus | null; onProbe?: () => void; probing?: boolean }) {
  const s = props.status ?? null
  const logged = s?.login?.logged_in === true
  const result = s?.session?.result ?? 'unknown'
  const tone = logged ? toneOf(result) : 'warn'
  const title = !logged ? '未登录：需要扫码' : result === 'dead' ? '登录态已失效，请重新扫码' : result === 'alive' ? '登录态有效' : '尚未验证'
  const sub = !logged
    ? '在下面的「扫码登录」里生成二维码，用微信扫一下即可'
    : s?.login?.saved_at != null
      ? `登录 cookie 保存于 ${fmtLocal(s.login.saved_at)}（${String(s.login.cookie_names.length)} 项）`
      : ''
  return (
    <div className={`mmb-statusbar mmb-t-${tone}`} data-testid="mmb-statusbar">
      <span className="mmb-dot" aria-hidden="true" />
      <div className="mmb-bar-text">
        <b>{title}</b>
        {sub !== '' ? <span className="mmb-bar-sub">{sub}</span> : null}
      </div>
      <div className="mmb-bar-actions">
        <button className="mmb-btn" type="button" disabled={props.probing === true} onClick={props.onProbe}>
          {props.probing === true ? '探测中…' : '立即探测'}
        </button>
      </div>
    </div>
  )
}

// ────────────────────────────── 状态摘要 ──────────────────────────────

export function StatusSummary(props: { status: MmbStatus; nowMs?: number }) {
  const s = props.status
  const nowMs = props.nowMs ?? Date.now()
  const session = s.session ?? { result: 'unknown' as const, elapsed_ms: 0 }
  const login = s.login ?? { logged_in: false, cookie_names: [], saved_at: null }
  const probe = s.probe ?? { interval_min: 360, next_at: null, last_check_at: null, result: null, elapsed_ms: null }
  const cfg = s.config ?? { timeout_ms: 20000 }
  const lastError = s.last_error ?? null
  const tone = sessionTone(session.result)

  const lastOk = s.last_ok_at ?? null
  const lastOkText = lastOk !== null && lastOk !== '' ? whenText(lastOk, nowMs) : '尚无（还没有一次成功的查询）'
  const lastErrText =
    lastError === null
      ? '没有记录到错误'
      : [
          fmtLocal(lastError.at ?? null) !== '' ? fmtLocal(lastError.at ?? null) : '时间未知',
          lastError.text !== undefined && lastError.text !== '' ? lastError.text : '请求失败',
          `（${String(lastError.stage ?? 'unknown')}）`,
        ].join(' · ')

  const probeBits: string[] = [resultText(probe.result)]
  if (typeof probe.elapsed_ms === 'number') probeBits.push(`耗时 ${String(probe.elapsed_ms)}ms`)
  if (probe.last_check_at !== null) probeBits.push(`最近 ${fmtLocal(probe.last_check_at)}`)
  const nextText =
    probe.interval_min === 0
      ? '探针已关闭（间隔 0）'
      : probe.next_at !== null
        ? `下次 ${fmtLocal(probe.next_at)}（${relFuture(probe.next_at, nowMs)}）`
        : '下次待定'

  return (
    <section className="mmb-sec" data-testid="mmb-status-summary">
      <div className="mmb-sec-head">
        <h3>状态</h3>
        <span>探针每 ${String(probe.interval_min)} 分钟打开一次工具页判断登录态</span>
      </div>
      <dl className="mmb-kv">
        <dt>登录态</dt>
        <dd className={login.logged_in ? 'mmb-t-ok' : 'mmb-t-warn'}>
          {login.logged_in ? `已登录（cookie ${String(login.cookie_names.length)} 项）` : '未登录'}
        </dd>

        <dt>登录时间</dt>
        <dd>{login.saved_at !== null ? whenText(login.saved_at, nowMs) : '尚无'}</dd>

        <dt>会话验证</dt>
        <dd className={tone === 'ok' ? 'mmb-t-ok' : tone === 'err' ? 'mmb-t-err' : undefined}>{sessionLabel(session.result)}</dd>

        <dt>上次成功</dt>
        <dd>{lastOkText}</dd>

        <dt>最近错误</dt>
        <dd className={lastError === null ? undefined : 'mmb-t-err'}>{lastErrText}</dd>

        <dt>探针</dt>
        <dd>
          {probeBits.join(' · ')} · {nextText}
        </dd>

        <dt>查询主机</dt>
        <dd>{cfg.web_host !== undefined && cfg.web_host !== '' ? cfg.web_host : '—'}</dd>

        <dt>单请求预算</dt>
        <dd>{typeof cfg.timeout_ms === 'number' ? `${String(cfg.timeout_ms)} ms` : '—'}</dd>
      </dl>
    </section>
  )
}

// ────────────────────────────── 设置卡 ──────────────────────────────

function Field(props: { id: string; label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="mmb-field">
      <label className="mmb-label" htmlFor={props.id}>
        {props.label}
      </label>
      {props.children}
      {props.hint !== undefined ? <span className="mmb-hint">{props.hint}</span> : null}
    </div>
  )
}

export function ManmanbuySettingsCard() {
  const [status, setStatus] = useState<MmbStatus | null>(null)
  const [statusError, setStatusError] = useState('')
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  const [probing, setProbing] = useState(false)

  const [proxyDraft, setProxyDraft] = useState('')
  const [intervalDraft, setIntervalDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState('')
  const [saveTone, setSaveTone] = useState<'ok' | 'warn' | 'bad'>('ok')

  const [qr, setQr] = useState<QrStart | null>(null)
  const [qrNote, setQrNote] = useState('')
  const [starting, setStarting] = useState(false)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)

  const loadStatus = useCallback(async () => {
    try {
      const env = await request(API.status)
      setNowMs(Date.now())
      if (env.status === 'error') {
        setStatusError(`${env.stage !== '' ? `${env.stage}：` : ''}${env.text}`)
      } else {
        setStatus(env.data as MmbStatus)
        setStatusError('')
      }
    } catch (e) {
      setStatusError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  useEffect(() => {
    void loadStatus()
    const id = setInterval(() => void loadStatus(), 30_000)
    return () => clearInterval(id)
  }, [loadStatus])

  useEffect(() => {
    return () => {
      if (timer.current !== null) clearInterval(timer.current)
    }
  }, [])

  const stopPolling = (): void => {
    if (timer.current !== null) {
      clearInterval(timer.current)
      timer.current = null
    }
  }

  const poll = useCallback(
    async (scene: string) => {
      try {
        const env = await request(API.loginPoll, { scene })
        const data = env.data as { status?: number; logged_in?: boolean } | null
        if (data?.logged_in === true) {
          stopPolling()
          setQr(null)
          setQrNote('登录成功')
          await loadStatus()
          return
        }
        const st = data?.status ?? 0
        setQrNote(st === 0 ? '等待扫码…' : `已扫码，等待手机确认（status=${String(st)}）`)
      } catch (e) {
        setQrNote(e instanceof Error ? e.message : String(e))
      }
    },
    [loadStatus],
  )

  const startLogin = useCallback(async () => {
    setStarting(true)
    setQrNote('')
    try {
      const env = await request(API.loginStart, {})
      if (env.status === 'error') {
        setQrNote(`${env.stage}：${env.text}`)
        return
      }
      const data = env.data as QrStart
      setQr(data)
      setQrNote('等待扫码…')
      stopPolling()
      timer.current = setInterval(() => void poll(data.scene_str), 2000)
    } catch (e) {
      setQrNote(e instanceof Error ? e.message : String(e))
    } finally {
      setStarting(false)
    }
  }, [poll])

  const logout = useCallback(async () => {
    stopPolling()
    setQr(null)
    try {
      await request(API.loginLogout, {})
      setQrNote('已退出登录')
      await loadStatus()
    } catch (e) {
      setQrNote(e instanceof Error ? e.message : String(e))
    }
  }, [loadStatus])

  const doProbe = useCallback(async () => {
    setProbing(true)
    try {
      await request(API.probe, {})
      await loadStatus()
    } finally {
      setProbing(false)
    }
  }, [loadStatus])

  const save = useCallback(async () => {
    const body: Record<string, unknown> = {}
    if (proxyDraft !== '') body.proxy = proxyDraft
    if (intervalDraft !== '') body.probeIntervalMin = Number(intervalDraft)
    if (Object.keys(body).length === 0) {
      setSaveMessage('没有要保存的改动')
      setSaveTone('warn')
      return
    }
    setSaving(true)
    try {
      const env = await request(API.settings, body)
      if (env.status === 'error') {
        setSaveMessage(`保存失败：${env.stage}：${env.text}`)
        setSaveTone('bad')
      } else {
        setSaveMessage('已保存')
        setSaveTone('ok')
        setStatus(env.data as MmbStatus)
      }
    } catch (e) {
      setSaveMessage(e instanceof Error ? e.message : String(e))
      setSaveTone('bad')
    } finally {
      setSaving(false)
    }
  }, [proxyDraft, intervalDraft])

  const s = status
  const logged = s?.login?.logged_in === true
  const disabled = false

  return (
    <div className="mmb" data-testid="mmb-card">
      <style>{MMB_CSS}</style>
      <div className="mmb-head">
        <h2>
          {NAME} <span className="mmb-ver">v{VERSION}</span>
        </h2>
        <span className="mmb-head-sub">网页通道 · 微信扫码登录 · 只读</span>
      </div>

      {statusError !== '' ? (
        <div className="mmb-statusbar mmb-t-err">
          <span className="mmb-dot" aria-hidden="true" />
          <div className="mmb-bar-text">
            <b>取状态失败</b>
            <span className="mmb-bar-sub">{statusError}</span>
          </div>
        </div>
      ) : null}

      <StatusBar status={s} onProbe={() => void doProbe()} probing={probing} />

      <section className="mmb-sec" data-testid="mmb-login">
        <div className="mmb-sec-head">
          <h3>扫码登录</h3>
          <span>二维码由服务端直出，微信扫一下即可；登录 cookie 存本机 0600 文件</span>
        </div>
        {logged ? (
          <div className="mmb-grid">
            <div className="mmb-field">
              <span className="mmb-label">当前状态</span>
              <span>
                已登录（{String(s?.login?.cookie_names.length ?? 0)} 项 cookie，保存于 {fmtLocal(s?.login?.saved_at ?? null) || '—'}）
              </span>
            </div>
            <div className="mmb-foot">
              <button className="mmb-btn" type="button" onClick={() => void logout()}>
                退出登录
              </button>
              <button className="mmb-btn primary" type="button" disabled={starting} onClick={() => void startLogin()}>
                {starting ? '生成中…' : '重新扫码'}
              </button>
            </div>
          </div>
        ) : (
          <div className="mmb-grid">
            <div className="mmb-field">
              <button className="mmb-btn primary" type="button" disabled={starting} onClick={() => void startLogin()}>
                {starting ? '生成中…' : '生成登录二维码'}
              </button>
              {qrNote !== '' ? <span className="mmb-hint">{qrNote}</span> : null}
            </div>
          </div>
        )}
        {qr !== null ? (
          <div className="mmb-qr">
            <img src={qr.qr_code_url} alt="慢慢买微信登录二维码" width={180} height={180} />
            <div className="mmb-qr-side">
              <b>打开微信 → 扫一扫</b>
              <span className="mmb-hint">二维码 {String(qr.timeout_sec)} 秒内有效；过期点「生成登录二维码」重来</span>
              <span className="mmb-hint">{qrNote}</span>
            </div>
          </div>
        ) : null}
      </section>

      <section className="mmb-sec">
        <div className="mmb-sec-head">
          <h3>网络与探针</h3>
          <span>只覆盖本机行为，改动即时生效</span>
        </div>
        <div className="mmb-grid">
          <Field id="mmb-proxy" label="代理 proxy" hint={proxyLooksOk(proxyDraft) ? '留空 = 直连' : '只支持 http:// 或 https://'}>
            <input
              id="mmb-proxy"
              name="proxy"
              className="mmb-input"
              type="text"
              value={proxyDraft}
              placeholder="留空 = 直连"
              spellCheck={false}
              disabled={disabled}
              onChange={(e) => setProxyDraft(e.target.value)}
            />
          </Field>
          <Field id="mmb-interval" label="探针间隔（分钟）" hint="默认 360（6 小时）；0 = 关闭">
            <input
              id="mmb-interval"
              name="probeIntervalMin"
              className="mmb-input"
              type="number"
              min={0}
              max={10080}
              step={1}
              value={intervalDraft}
              placeholder={String(s?.probe?.interval_min ?? 360)}
              disabled={disabled}
              onChange={(e) => setIntervalDraft(e.target.value)}
            />
          </Field>
        </div>
        <div className="mmb-foot">
          <button className="mmb-btn primary" type="button" disabled={saving} onClick={() => void save()}>
            {saving ? '保存中…' : '保存'}
          </button>
          <button className="mmb-btn" type="button" disabled={probing} onClick={() => void doProbe()}>
            {probing ? '探测中…' : '立即探测'}
          </button>
          {saveMessage !== '' ? <span className={`mmb-hint mmb-t-${saveTone === 'bad' ? 'err' : saveTone === 'warn' ? 'warn' : 'ok'}`}>{saveMessage}</span> : null}
        </div>
      </section>

      {s !== null ? <StatusSummary status={s} nowMs={nowMs} /> : null}
    </div>
  )
}

// ────────────────────────────── 挂载 ──────────────────────────────

interface Disposable {
  dispose: () => void
}

interface SlotsContext {
  slots: {
    inject: (name: string, cb: () => (() => void) | void) => unknown
    register: (decl: Record<string, unknown>, component: unknown) => unknown
  }
}

function asDisposable(d: unknown): Disposable {
  if (typeof d === 'function') return { dispose: d as () => void }
  if (d !== null && typeof d === 'object' && typeof (d as Disposable).dispose === 'function') return d as Disposable
  return { dispose: () => {} }
}

export const inject = ['slots']

export function apply(ctx: SlotsContext): void {
  let mounted: Disposable | null = null
  ctx.slots.inject(SLOT, () => {
    if (mounted === null) {
      mounted = asDisposable(ctx.slots.register({ key: PANEL_ID, name: SLOT }, ManmanbuySettingsCard))
    }
    return () => {
      if (mounted !== null) {
        const d = mounted
        mounted = null
        d.dispose()
      }
    }
  })
}

/** 离线烟测注入口：只暴露纯函数。 */
export const __test = {
  fmtLocal,
  relFuture,
  whenText,
  resultText,
  sessionLabel,
  sessionTone,
  proxyLooksOk,
}
