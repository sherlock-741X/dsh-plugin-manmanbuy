/** 「慢慢买 · 历史价格查询」插件设置卡（客户端半边，契约 v1.1 §12）。
 *
 *  挂载方式与 zhihu / xhs 逐行同构：只等 `plugins.bundle.config` 槽位声明后注册**一张**设置卡，
 *  整个客户端只有这一次 `slots.register`：没有侧栏入口、没有第二个 slot、没有前端查询面板。
 *  查询能力只在工具侧（mmb_search / mmb_trend / mmb_prom，§12.2a）。
 *
 *  三条纪律写死在渲染里：
 *   - 只写不打印（§8.7）：token / dev_id 两个密码框不设 value、不回填、不提供「显示」按钮；
 *     保存后只显示「••••（N 位）· 更新于 …」。
 *   - 失效不静默（§12.6）：票失效 / 票缺失时卡片顶部就是状态条，带 restrictAction 与「请填新票」指引；
 *     服务端把死票也回成 HTTP 200，所以判死活只看信封的 stage，绝不看 HTTP 状态码。
 *   - 给人读的结论（§12.5）：状态区一律说人话（票龄 / 上次业务成功 / 最近错误 / 探针结果），
 *     不把服务端 JSON 甩到界面上；stage 原样留在括号里，便于排障。
 *
 *  样式只引用宿主主题 token（--dsw-alias-*），局部变量统一映射成 --mmb-* 并带回退值（§12.7）。
 */
import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'

const PANEL_ID = 'dsh-plugin-manmanbuy'
const SLOT = 'plugins.bundle.config'
const NAME = '慢慢买'
/** 与 package.json 的 version 同步；只在卡片抬头展示。 */
const VERSION = '0.1.0'

/** 卡片自发请求只打这三条同源路由（§12.3）。 */
const API = {
  status: '/api/dsh-plugin-manmanbuy/status',
  settings: '/api/dsh-plugin-manmanbuy/settings',
  probe: '/api/dsh-plugin-manmanbuy/probe',
}

// ────────────────────────────── 服务端出参（§10.5 / §10.6 / §12.3） ──────────────────────────────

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
  code?: number | null
  error_code?: string | null
  restrict_action?: string | null
  checked_at?: string | null
  checked_by?: string | null
  endpoint?: string | null
  stage?: string | null
  text?: string | null
}

export interface MmbProbeNow {
  /** unknown = 响应形态不符预期（合法 JSON 但不是搜索响应），无法判定（t13 R-2a）。 */
  result: 'alive' | 'dead' | 'error' | 'skipped' | 'unknown'
  stage?: string
  code: number | null
  restrict_action: string | null
  where?: string[]
  form?: string | null
  elapsed_ms: number
}

export interface MmbStatus {
  session: MmbSession
  token: {
    configured: boolean
    length: number
    updated_at: string | null
    age_hours: number | null
    mode: string | null
    symlink: boolean
  }
  dev_id: { configured: boolean; length: number; updated_at?: string | null }
  probe: {
    interval_min: number
    next_at: string | null
    last_check_at: string | null
    result: string | null
    elapsed_ms: number | null
  }
  last_ok_at: string | null
  last_error: { at?: string; stage?: string; text?: string; endpoint?: string } | null
  import: { attempted_at?: string; result?: string } | null
  config: {
    timeout_ms: number
    proxy_in_use: boolean
    proxy_host: string | null
    search_host?: string
  }
  probe_now?: MmbProbeNow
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
`

// ────────────────────────────── 小件：时间 / 文案 ──────────────────────────────

/** ISO → 本地 `YYYY-MM-DD HH:mm`。 */
function fmtLocal(iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso === '') return ''
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return String(iso)
  const d = new Date(ms)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 相对时间（「3 小时前」）；解析不了返回空串。 */
function relTime(iso: string | null | undefined, nowMs: number): string {
  if (iso === null || iso === undefined || iso === '') return ''
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return ''
  const diff = nowMs - ms
  if (diff < 0) return '刚刚'
  const min = Math.floor(diff / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h} 小时前`
  return `${Math.floor(h / 24)} 天前`
}

/** 相对未来的时间（「21 小时后」）；解析不了返回空串。 */
function relFuture(iso: string | null | undefined, nowMs: number): string {
  if (iso === null || iso === undefined || iso === '') return ''
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return ''
  const diff = ms - nowMs
  if (diff <= 0) return '已到点'
  const min = Math.floor(diff / 60000)
  if (min < 60) return `${min} 分钟后`
  if (min < 1440) return `${Math.floor(min / 60)} 小时后`
  return `${Math.round((diff / 86400000) * 10) / 10} 天后`
}

/** 「2026-11-07 23:10（22 天前）」；缺值给空串。 */
function whenText(iso: string | null | undefined, nowMs: number): string {
  const abs = fmtLocal(iso)
  if (abs === '') return ''
  const rel = relTime(iso, nowMs)
  return rel !== '' ? `${abs}（${rel}）` : abs
}

/** 探针/会话结果 → 人话。 */
function resultText(result: string | null | undefined): string {
  switch (result) {
    case 'alive':
      return '有效'
    case 'dead':
      return '已失效'
    case 'error':
      return '无法判定（网络或解析问题，不代表票失效）'
    case 'skipped':
      return '已跳过（凭证不完整）'
    case null:
    case undefined:
    case '':
      return '未探测'
    case 'unknown':
      return '无法判定'
    default:
      return String(result)
  }
}

/** 旧凭证导入结果 → 人话（原值留在括号里，§12.5「原样显示」）。 */
function importText(impr: MmbStatus['import'], nowMs: number): string {
  if (impr === null) return '未尝试'
  const raw = String(impr.result ?? 'unknown')
  const human =
    raw === 'ok'
      ? '已从旧 Hermes 凭证一次性只读导入'
      : raw === 'disabled'
        ? '未启用（配置里关掉了导入）'
        : raw === 'already_attempted'
          ? '已尝试过，不再读旧路径'
          : raw === 'token_exists'
            ? '本机已有票，未导入'
            : raw === 'source_missing'
              ? '没有找到旧凭证文件'
              : raw === 'source_unreadable'
                ? '旧凭证文件读不出来'
                : raw === 'parse_error'
                  ? '旧凭证格式无法解析'
                  : raw === 'field_missing'
                    ? '旧凭证里缺字段'
                    : raw === 'field_invalid'
                      ? '旧凭证里的值不合规'
                      : raw === 'skipped_token_exists'
                        ? '导入时本机已有票，跳过'
                        : '结果未知'
  const at = whenText(impr.attempted_at ?? null, nowMs)
  return `${human}（${raw}）${at !== '' ? ` · ${at}` : ''}`
}

/** 票龄：给人读的时长 + 写入口径说明（§12.5）。 */
function ageText(token: MmbStatus['token']): string {
  if (!token.configured) return '尚无（还没有配置会话票）'
  if (typeof token.age_hours !== 'number') return '写入时间读不出来'
  const hours = token.age_hours
  const days = Math.round((hours / 24) * 10) / 10
  const when = fmtLocal(token.updated_at)
  const span = hours >= 48 ? `约 ${hours} 小时（约 ${days} 天）` : `约 ${hours} 小时`
  return `${span}${when !== '' ? `，写入于 ${when}` : ''}（按 token.txt 写入时间估算，不是服务端剩余寿命）`
}

/** 掩码行（只给长度与更新时间；§8.7）。 */
function maskLine(configured: boolean, length: number, updatedAt: string | null): string {
  if (!configured) return '未配置（粘贴后点保存，此后只显示长度与更新时间）'
  const when = fmtLocal(updatedAt)
  return `••••（${length} 位）${when !== '' ? ` · 更新于 ${when}` : ''}`
}

function sessionTone(result: string | undefined): Tone {
  return result === 'alive' ? 'ok' : result === 'dead' ? 'err' : 'unknown'
}

function sessionLabel(result: string | undefined): string {
  return result === 'alive' ? '会话票有效' : result === 'dead' ? '会话票已失效' : '尚未探测'
}

// ────────────────────────────── 状态条 ──────────────────────────────

export interface StatusBarProps {
  status?: MmbStatus | null
  statusError?: string
  probing?: boolean
  canProbe?: boolean
  /** 相对时间基准（离线渲染给固定值）。 */
  nowMs?: number
  onProbe?: () => void
  onReload?: () => void
}

/** 卡片顶部的会话状态条（§12.6）：dead / 未配置 / 未探测 / 有效，四种人话结论 + 下一步动作。 */
export function StatusBar(props: StatusBarProps) {
  const err = props.statusError ?? ''
  const probing = props.probing === true
  const canProbe = props.canProbe !== false
  const probeBtn = props.onProbe !== undefined ? (
    <button
      className="mmb-btn sm"
      type="button"
      disabled={probing || !canProbe}
      title={canProbe ? '打一枪真实业务端点' : '先填好 token 与 dev_id 再探测'}
      onClick={props.onProbe}
    >
      {probing ? '探测中…' : '立即探测'}
    </button>
  ) : null

  if (err !== '') {
    return (
      <div className="mmb-statusbar warn" data-testid="mmb-statusbar">
        <i className="mmb-bar-dot" aria-hidden="true" />
        <div className="mmb-bar-text">
          <b>读不到状态</b>
          <span className="mmb-bar-sub">{err}</span>
        </div>
        <div className="mmb-bar-actions">
          {props.onReload !== undefined ? (
            <button className="mmb-btn sm" type="button" onClick={props.onReload}>重试</button>
          ) : null}
        </div>
      </div>
    )
  }

  const status = props.status
  if (status === null || status === undefined) {
    return (
      <div className="mmb-statusbar" data-testid="mmb-statusbar">
        <i className="mmb-bar-dot" aria-hidden="true" />
        <div className="mmb-bar-text"><span>正在读取状态…</span></div>
      </div>
    )
  }

  const result = status.session?.result ?? 'unknown'
  const tokenOk = status.token?.configured === true
  const devOk = status.dev_id?.configured === true
  const action = status.session?.restrict_action
  const nowMs = props.nowMs ?? Date.now()

  if (result === 'dead') {
    return (
      <div className="mmb-statusbar dead" data-testid="mmb-statusbar">
        <i className="mmb-bar-dot" aria-hidden="true" />
        <div className="mmb-bar-text">
          <b>会话票已失效，请填新票</b>
          <span className="mmb-bar-sub">
            {`服务端拒绝这次请求${
              action !== null && action !== undefined ? `（restrictAction=${String(action)}）` : ''
            }：把新票粘到下面「会话票 token」，点保存后会立即探测。`}
          </span>
        </div>
        <div className="mmb-bar-actions">{probeBtn}</div>
      </div>
    )
  }

  if (!tokenOk || !devOk) {
    const what = !tokenOk && !devOk ? '未配置会话票与 dev_id' : !tokenOk ? '未配置会话票 token' : '未配置 dev_id'
    return (
      <div className="mmb-statusbar warn" data-testid="mmb-statusbar">
        <i className="mmb-bar-dot" aria-hidden="true" />
        <div className="mmb-bar-text">
          <b>{what}，请填写</b>
          <span className="mmb-bar-sub">填好并保存后查价工具才能用（token 只写不打印）。</span>
        </div>
        <div className="mmb-bar-actions">{probeBtn}</div>
      </div>
    )
  }

  // R2-2 / 契约 §12.6：已探测过但拿不到活票证据（上游形态不符）——
  // 中性色说「无法判定」，不能说「尚未探测」（那是在说还没探过）。
  if (result === 'unknown' && status.last_error?.stage === 'unexpected_response') {
    return (
      <div className="mmb-statusbar" data-testid="mmb-statusbar">
        <i className="mmb-bar-dot" aria-hidden="true" />
        <div className="mmb-bar-text">
          <b>无法判定：上游响应形态异常</b>
          <span className="mmb-bar-sub">拿不到活票证据，会话是否可用未知；可稍后重试或点「立即探测」。</span>
        </div>
        <div className="mmb-bar-actions">{probeBtn}</div>
      </div>
    )
  }

  // §12.6（v1.4）：已探测过但有别的错误（network_error / timeout …）——
  // 中性色说「无法判定」+ 该 stage，不得显示「尚未探测」（那是在说还没探过）。
  if (result === 'unknown' && status.last_error !== null && status.last_error !== undefined) {
    const stage = status.last_error.stage !== '' ? status.last_error.stage : 'unknown'
    return (
      <div className="mmb-statusbar" data-testid="mmb-statusbar">
        <i className="mmb-bar-dot" aria-hidden="true" />
        <div className="mmb-bar-text">
          <b>无法判定</b>
          <span className="mmb-bar-sub">{`上次探测没有得出结论（${stage}），不代表会话失效；可稍后重试或点「立即探测」。`}</span>
        </div>
        <div className="mmb-bar-actions">{probeBtn}</div>
      </div>
    )
  }

  if (result === 'unknown') {
    return (
      <div className="mmb-statusbar" data-testid="mmb-statusbar">
        <i className="mmb-bar-dot" aria-hidden="true" />
        <div className="mmb-bar-text">
          <b>尚未探测会话票</b>
          <span className="mmb-bar-sub">探针打的是真实业务端点：点「立即探测」，或等下一枪自动跑。</span>
        </div>
        <div className="mmb-bar-actions">{probeBtn}</div>
      </div>
    )
  }

  return (
    <div className="mmb-statusbar ok" data-testid="mmb-statusbar">
      <i className="mmb-bar-dot" aria-hidden="true" />
      <div className="mmb-bar-text">
        <b>会话票有效</b>
        <span className="mmb-bar-sub">
          上次业务成功：{status.last_ok_at !== null && status.last_ok_at !== '' ? whenText(status.last_ok_at, nowMs) : '尚无记录'}
        </span>
      </div>
      <div className="mmb-bar-actions">{probeBtn}</div>
    </div>
  )
}

// ────────────────────────────── 状态区（人话） ──────────────────────────────

export interface StatusSummaryProps {
  status: MmbStatus
  nowMs?: number
}

/** 状态区（§12.5）：票龄 / 上次业务成功 / 最近错误 / 探针结果 + 凭证与代理的生效值。
 *  全部是给人读的句子；stage 与 code 原样留在括号里便于排障，但不打印服务端 JSON。 */
export function StatusSummary(props: StatusSummaryProps) {
  const s = props.status
  const nowMs = props.nowMs ?? Date.now()
  const session = s.session ?? { result: 'unknown' as const }
  const token = s.token ?? { configured: false, length: 0, updated_at: null, age_hours: null, mode: null, symlink: false }
  const devId = s.dev_id ?? { configured: false, length: 0 }
  const probe = s.probe ?? { interval_min: 360, next_at: null, last_check_at: null, result: null, elapsed_ms: null }
  const cfg = s.config ?? { timeout_ms: 20000, proxy_in_use: false, proxy_host: null }
  const lastError = s.last_error ?? null
  const tone = sessionTone(session.result)

  const lastOk = s.last_ok_at ?? null
  const lastOkText = lastOk !== null && lastOk !== '' ? whenText(lastOk, nowMs) : '尚无（还没有一次成功的业务请求）'

  const lastErrText =
    lastError === null
      ? '没有记录到错误'
      : [
          fmtLocal(lastError.at ?? null) !== '' ? fmtLocal(lastError.at ?? null) : '时间未知',
          lastError.text !== undefined && lastError.text !== '' ? lastError.text : '请求失败',
          `（${String(lastError.stage ?? 'unknown')}）`,
        ].join(' · ') +
        (lastError.endpoint !== undefined && lastError.endpoint !== '' ? ` · 端点 ${lastError.endpoint}` : '')

  const probeBits: string[] = []
  probeBits.push(resultText(probe.result))
  if (session.code !== undefined && session.code !== null) probeBits.push(`code ${session.code}`)
  if (session.restrict_action !== undefined && session.restrict_action !== null) {
    probeBits.push(`restrictAction=${session.restrict_action}`)
  }
  if (typeof probe.elapsed_ms === 'number') probeBits.push(`耗时 ${probe.elapsed_ms}ms`)
  if (probe.last_check_at !== null) probeBits.push(`最近 ${fmtLocal(probe.last_check_at)}`)
  const nextText =
    probe.interval_min === 0
      ? '探针已关闭（间隔 0）'
      : probe.next_at !== null
        ? `下次 ${fmtLocal(probe.next_at)}（${relFuture(probe.next_at, nowMs)}）`
        : '下次待定'
  const probeText = `${probeBits.join(' · ')} · ${nextText}`

  const modeBits: string[] = []
  if (token.configured) modeBits.push(`已配置（${token.length} 位）`)
  else modeBits.push('未配置')
  if (token.configured && token.mode !== null) modeBits.push(`权限 ${token.mode}`)
  if (token.configured && token.symlink === true) modeBits.push('是软链（应为普通文件）')
  const modeWarn = token.configured && (token.mode !== '0600' || token.symlink === true)

  return (
    <section className="mmb-sec" data-testid="mmb-status-summary">
      <div className="mmb-sec-head">
        <h3>状态</h3>
        <span>票龄按 token.txt 写入时间估算；探针打的是真实业务端点</span>
      </div>
      <dl className="mmb-kv">
        <dt>会话状态</dt>
        <dd className={tone === 'ok' ? 'mmb-t-ok' : tone === 'err' ? 'mmb-t-err' : tone === 'warn' ? 'mmb-t-warn' : undefined}>
          {sessionLabel(session.result)}
          {session.error_code !== undefined && session.error_code !== null && session.error_code !== ''
            ? `（${String(session.error_code)}）`
            : ''}
        </dd>

        <dt>票龄</dt>
        <dd>{ageText(token)}</dd>

        <dt>上次业务成功</dt>
        <dd>{lastOkText}</dd>

        <dt>最近错误</dt>
        <dd className={lastError === null ? undefined : 'mmb-t-err'}>{lastErrText}</dd>

        <dt>探针结果</dt>
        <dd>{probeText}</dd>

        <dt>token 文件</dt>
        <dd className={modeWarn ? 'mmb-t-warn' : undefined}>
          {modeBits.join(' · ')}
          {modeWarn ? '（建议改成 0600 的普通文件）' : ''}
        </dd>

        <dt>dev_id</dt>
        <dd>{devId.configured ? `已配置（${devId.length} 位）` : '未配置'}</dd>

        <dt>旧凭证导入</dt>
        <dd>{importText(s.import ?? null, nowMs)}</dd>

        <dt>代理</dt>
        <dd>
          {cfg.proxy_in_use === true
            ? `走代理 ${cfg.proxy_host ?? ''}（本卡只显示 host:port，地址里的账号密码不回显）`
            : '直连（没有配置代理）'}
        </dd>

        <dt>单请求预算</dt>
        <dd>{typeof cfg.timeout_ms === 'number' ? `${cfg.timeout_ms} ms` : '—'}</dd>
      </dl>
    </section>
  )
}

// ────────────────────────────── 设置卡（纯展示） ──────────────────────────────

export interface SettingsViewProps {
  status?: MmbStatus | null
  statusError?: string
  probing?: boolean
  nowMs?: number
  tokenDraft?: string
  devIdDraft?: string
  proxyDraft?: string
  intervalDraft?: string
  /** 保存成功后自增，用来换 key 重挂载两个密码框（清空输入，不回填明文）。 */
  tokenEpoch?: number
  devIdEpoch?: number
  saving?: boolean
  saveMessage?: string
  /** 保存提示的色调：dead → bad，error/skipped/未探测 → warn（中性），alive/仅存设置 → ok（R-3）。 */
  saveTone?: 'ok' | 'warn' | 'bad'
  saveError?: string
  probeNote?: string
  probeTone?: 'ok' | 'warn' | 'err' | 'unknown'
  onToken?: (v: string) => void
  onDevId?: (v: string) => void
  onProxy?: (v: string) => void
  onInterval?: (v: string) => void
  onSave?: () => void
  onProbe?: () => void
  onReload?: () => void
}

function Field(props: { id: string; label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="mmb-field">
      <label htmlFor={props.id}>{props.label}</label>
      {props.children}
      {props.hint !== undefined ? <span className="mmb-hint">{props.hint}</span> : null}
    </div>
  )
}

export function ManmanbuySettingsView(props: SettingsViewProps) {
  const status = props.status ?? null
  const saving = props.saving === true
  const disabled = saving
  const tokenOk = status?.token?.configured === true
  const devOk = status?.dev_id?.configured === true
  const canProbe = tokenOk && devOk
  const tokenMask = maskLine(tokenOk, status?.token?.length ?? 0, status?.token?.updated_at ?? null)
  const devMask = maskLine(devOk, status?.dev_id?.length ?? 0, status?.dev_id?.updated_at ?? null)
  const proxyHint =
    status !== null && status.config?.proxy_in_use === true
      ? `留空 = 保持当前代理 ${status.config.proxy_host ?? ''}；填 http:// 或 https:// 覆盖`
      : '留空 = 直连；只接受 http:// 或 https:// 地址'
  const result = status?.session?.result ?? 'unknown'
  const pillTone: Tone = sessionTone(result)

  return (
    <div className="mmb" data-testid="mmb-settings-card">
      <style>{MMB_CSS}</style>

      {/* §12.6 / U-12.6a：状态条在卡片顶部，任何输入字段之前。 */}
      <StatusBar
        status={status}
        statusError={props.statusError}
        probing={props.probing}
        canProbe={canProbe}
        nowMs={props.nowMs}
        onProbe={props.onProbe}
        onReload={props.onReload}
      />

      <header className="mmb-head">
        <div className="mmb-head-text">
          <b>{NAME} · 历史价格查询</b>
          <span>只读插件 · v{VERSION}</span>
        </div>
        <span className={`mmb-pill ${pillTone === 'unknown' ? '' : pillTone}`} data-testid="mmb-session-pill">
          <i aria-hidden="true" />{sessionLabel(result)}
        </span>
      </header>
      <p className="mmb-sub">
        查询请在会话中调用 <code>mmb_search</code> / <code>mmb_trend</code> / <code>mmb_prom</code>；
        这张卡只负责会话凭证、代理、探针与状态。
      </p>

      <section className="mmb-sec">
        <div className="mmb-sec-head">
          <h3>会话凭证</h3>
          <span>只写不打印：保存后只显示长度与更新时间，不回填明文、不提供「显示」</span>
        </div>
        <div className="mmb-grid">
          <Field
            id="mmb-token"
            label="会话票 token"
            hint={<span className="mmb-mask" data-testid="mmb-token-mask"><code>{tokenMask}</code></span>}
          >
            <input
              key={`token-${props.tokenEpoch ?? 0}`}
              id="mmb-token"
              name="token"
              className="mmb-input"
              type="password"
              autoComplete="new-password"
              spellCheck={false}
              placeholder="粘贴新票后保存（不回显）"
              disabled={disabled}
              onChange={(e) => { if (props.onToken !== undefined) props.onToken(e.target.value) }}
            />
          </Field>
          <Field
            id="mmb-devid"
            label="dev_id（unionId，账号级身份标识）"
            hint={<span className="mmb-mask" data-testid="mmb-devid-mask"><code>{devMask}</code></span>}
          >
            <input
              key={`devid-${props.devIdEpoch ?? 0}`}
              id="mmb-devid"
              name="dev_id"
              className="mmb-input"
              type="password"
              autoComplete="new-password"
              spellCheck={false}
              placeholder="与票同等对待，粘贴后保存（不回显）"
              disabled={disabled}
              onChange={(e) => { if (props.onDevId !== undefined) props.onDevId(e.target.value) }}
            />
          </Field>
        </div>
        <ul className="mmb-tips">
          <li>票与 dev_id 落在宿主数据目录（token.txt / dev_id.txt，0600 原子写），不进配置文件、不进日志。</li>
          <li>保存后服务端会立即探一枪真实业务端点；探测结论直接显示在下面的状态里。</li>
          <li>换票不需要重启宿主；票失效时探针照常运行，换票后自动恢复。</li>
        </ul>
      </section>

      <section className="mmb-sec">
        <div className="mmb-sec-head">
          <h3>网络与探针</h3>
          <span>只覆盖本机行为，改动即时生效</span>
        </div>
        <div className="mmb-grid">
          <Field id="mmb-proxy" label="代理 proxy" hint={proxyHint}>
            <input
              id="mmb-proxy"
              name="proxy"
              className="mmb-input"
              type="text"
              value={props.proxyDraft ?? ''}
              placeholder="留空 = 直连"
              spellCheck={false}
              disabled={disabled}
              onChange={(e) => { if (props.onProxy !== undefined) props.onProxy(e.target.value) }}
            />
          </Field>
          <Field
            id="mmb-interval"
            label="探针间隔（分钟）"
            hint="默认 360（6 小时）。票失效后探针照常运行，换票后自动恢复。0 = 关闭。"
          >
            <input
              id="mmb-interval"
              name="probeIntervalMin"
              className="mmb-input"
              type="number"
              min={0}
              max={10080}
              step={1}
              value={props.intervalDraft ?? ''}
              placeholder="360"
              disabled={disabled}
              onChange={(e) => { if (props.onInterval !== undefined) props.onInterval(e.target.value) }}
            />
          </Field>
        </div>
        <div className="mmb-foot">
          <button className="mmb-btn primary" type="button" disabled={disabled} onClick={props.onSave}>
            {saving ? '保存中…' : '保存'}
          </button>
          <button
            className="mmb-btn"
            type="button"
            disabled={disabled || props.probing === true || !canProbe}
            title={canProbe ? '打一枪真实业务端点' : '先填好 token 与 dev_id 再探测'}
            onClick={props.onProbe}
          >
            {props.probing === true ? '探测中…' : '立即探测'}
          </button>
          <span className="mmb-hint">
            {canProbe ? '只提交改动过的字段：没动 token / dev_id 就不带这两个键' : '未配置凭证时不能探测'}
          </span>
        </div>
        {props.saveError !== undefined && props.saveError !== '' ? (
          <p className="mmb-msg bad" data-testid="mmb-save-error">{props.saveError}</p>
        ) : null}
        {props.saveMessage !== undefined && props.saveMessage !== '' ? (
          <p
            className={`mmb-msg${props.saveTone === 'bad' ? ' bad' : props.saveTone === 'warn' ? '' : ' ok'}`}
            data-testid="mmb-save-ok"
          >
            {props.saveMessage}
          </p>
        ) : null}
        {props.probeNote !== undefined && props.probeNote !== '' ? (
          <p
            className={`mmb-msg ${props.probeTone === 'ok' ? 'ok' : props.probeTone === 'err' ? 'bad' : ''}`}
            data-testid="mmb-probe-note"
          >
            {props.probeNote}
          </p>
        ) : null}
      </section>

      {status === null ? (
        (props.statusError ?? '') !== '' ? null : (
          <section className="mmb-sec">
            <div className="mmb-loading"><span className="mmb-spinner" aria-hidden="true" /><span>正在读取状态…</span></div>
          </section>
        )
      ) : (
        <StatusSummary status={status} nowMs={props.nowMs} />
      )}
    </div>
  )
}

// ────────────────────────────── 容器（取数 + 交互） ──────────────────────────────

/** 只解析信封：HTTP 状态码不参与判定（§12.3e：死票也是 HTTP 200）。 */
async function request(path: string, init?: RequestInit): Promise<MmbEnvelope> {
  let res: Response
  try {
    res = await fetch(path, { cache: 'no-store', credentials: 'same-origin', ...init })
  } catch (e) {
    throw new Error(`请求没送到（${path}）：${e instanceof Error ? e.message : String(e)}`)
  }
  const raw = await res.text()
  if (raw.trim() === '') {
    throw new Error(`服务端返回空响应（HTTP ${res.status}）：/api 路由可能没注册`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    throw new Error(`响应不是 JSON（HTTP ${res.status}）：${raw.slice(0, 120)}`)
  }
  const env = parsed as MmbEnvelope
  if (env === null || typeof env !== 'object' || typeof env.status !== 'string') {
    throw new Error(`响应信封不合法（HTTP ${res.status}）`)
  }
  return env
}

/** §8.2 的格式（服务端是唯一裁判，这里只做前置拦截，少打一次必失败的请求）。 */
const TOKEN_RE = /^[A-Za-z0-9_-]{16,256}$/
const DEV_ID_RE = /^[A-Za-z0-9_-]{1,128}$/

function proxyLooksOk(v: string): boolean {
  if (v === '') return true
  return /^https?:\/\/\S+$/i.test(v)
}

/** 探测结论 → 一句人话（不被 JSON 淹没）。只看信封里的 result / stage。 */
function probeSentence(p: MmbProbeNow, stage: string, nowMs: number): string {
  const bits: string[] = []
  if (p.code !== null && p.code !== undefined) bits.push(`code ${p.code}`)
  if (p.restrict_action !== null && p.restrict_action !== undefined) bits.push(`restrictAction=${p.restrict_action}`)
  if (stage !== '') bits.push(`stage ${stage}`)
  if (typeof p.elapsed_ms === 'number' && p.elapsed_ms > 0) bits.push(`${p.elapsed_ms}ms`)
  const dead = p.result === 'dead' || stage === 'token_dead'
  const head = dead
    ? '已失效'
    : p.result === 'unknown'
      ? '无法判定（响应形态不符预期）'
      : resultText(p.result)
  const tail = dead
    ? '，请把新票填进「会话票 token」后保存。'
    : p.result === 'alive'
      ? `，${fmtLocal(new Date(nowMs).toISOString())} 起可用。`
      : p.result === 'skipped'
        ? '，填好凭证后再探测。'
        : '，可稍后重试（不代表票失效）。'
  return `探测结论：${head}${bits.length > 0 ? `（${bits.join(' · ')}）` : ''}${tail}`
}

export function ManmanbuySettingsCard() {
  const [status, setStatus] = useState<MmbStatus | null>(null)
  const [statusError, setStatusError] = useState('')
  const [probing, setProbing] = useState(false)
  const [nowMs, setNowMs] = useState<number>(() => Date.now())

  const [tokenDraft, setTokenDraft] = useState('')
  const [devIdDraft, setDevIdDraft] = useState('')
  const [tokenEpoch, setTokenEpoch] = useState(0)
  const [devIdEpoch, setDevIdEpoch] = useState(0)
  const [proxyDraft, setProxyDraft] = useState('')
  const [intervalDraft, setIntervalDraft] = useState('')
  const [proxyTouched, setProxyTouched] = useState(false)
  const [intervalTouched, setIntervalTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState('')
  const [saveTone, setSaveTone] = useState<'ok' | 'warn' | 'bad'>('ok')
  const [saveError, setSaveError] = useState('')
  const [probeNote, setProbeNote] = useState('')
  const [probeTone, setProbeTone] = useState<'ok' | 'warn' | 'err' | 'unknown'>('unknown')

  /** 读状态（①）：不联网，只读 state.json。 */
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

  useEffect(() => { void loadStatus() }, [loadStatus])

  // 服务端状态里有生效的探针间隔时回填输入框（用户动过就不覆盖）。
  useEffect(() => {
    if (intervalTouched) return
    const n = status?.probe?.interval_min
    if (typeof n === 'number') setIntervalDraft(String(n))
  }, [status, intervalTouched])

  /** 立即探测（③）：POST /probe，只看信封；死票是 HTTP 200 + stage=token_dead。 */
  const onProbe = useCallback(() => {
    setProbeNote('')
    setProbing(true)
    void (async () => {
      try {
        const env = await request(API.probe, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        })
        const data = env.data as MmbProbeNow | null
        if (data !== null && typeof data === 'object' && typeof data.result === 'string') {
          setProbeNote(probeSentence(data, env.stage, Date.now()))
          setProbeTone(data.result === 'dead' || env.stage === 'token_dead' ? 'err' : data.result === 'alive' ? 'ok' : 'warn')
        } else if (env.status === 'error') {
          setProbeNote(`探测结论：没能完成（${env.stage !== '' ? env.stage : 'unknown'}）——${env.text}`)
          setProbeTone('warn')
        } else {
          setProbeNote(`探测结论：${env.text}`)
          setProbeTone('ok')
        }
      } catch (e) {
        setProbeNote(`探测结论：请求没送到——${e instanceof Error ? e.message : String(e)}`)
        setProbeTone('warn')
      } finally {
        setProbing(false)
        void loadStatus()
      }
    })()
  }, [loadStatus])

  const onSave = useCallback(() => {
    setSaveError('')
    setSaveMessage('')
    setProbeNote('')
    const body: Record<string, unknown> = {}
    const token = tokenDraft.trim()
    if (token !== '') {
      if (!TOKEN_RE.test(token)) {
        setSaveError('token 格式不合规（16–256 位 A-Za-z0-9_-）；不合规的票不会被提交')
        return
      }
      body.token = token
    }
    const devId = devIdDraft.trim()
    if (devId !== '') {
      if (!DEV_ID_RE.test(devId)) {
        setSaveError('dev_id 格式不合规（1–128 位 A-Za-z0-9_-）')
        return
      }
      body.dev_id = devId
    }
    if (proxyTouched) {
      const proxy = proxyDraft.trim()
      if (!proxyLooksOk(proxy)) {
        setSaveError('代理地址须以 http:// 或 https:// 开头；留空 = 直连')
        return
      }
      body.proxy = proxy
    }
    if (intervalTouched) {
      const n = Number(intervalDraft)
      if (!Number.isInteger(n) || (n !== 0 && (n < 10 || n > 10080))) {
        setSaveError('探针间隔须为 0（关闭）或 10–10080 的整数')
        return
      }
      body.probeIntervalMin = n
    }
    if (Object.keys(body).length === 0) {
      setSaveMessage('没有可保存的改动')
      setSaveTone('warn')
      return
    }
    setSaving(true)
    void (async () => {
      try {
        const env = await request(API.settings, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        if (env.status === 'error') {
          setSaveError(`${env.stage !== '' ? `${env.stage}：` : ''}${env.text}`)
        } else {
          const data = env.data as { probe?: MmbProbeNow } | null
          const probe = data?.probe
          const verdict =
            probe === undefined || probe === null
              ? ''
              : probe.result === 'alive'
                ? '新票探测有效。'
                : probe.result === 'dead'
                  ? '但新票探测为已失效，请确认票的来源与时效。'
                  : probe.result === 'skipped'
                    ? '凭证不完整，探测已跳过。'
                    : '探测没能得出结论（网络或解析问题，不代表票失效）。'
          setSaveMessage(`${env.text}${verdict !== '' ? ` ${verdict}` : ''}`)
          // R-3：保存提示的色调必须跟探测结论一致——新票探测 dead 不能还是绿色成功样式。
          setSaveTone(
            probe === undefined || probe === null
              ? 'ok'
              : probe.result === 'alive'
                ? 'ok'
                : probe.result === 'dead'
                  ? 'bad'
                  : 'warn',
          )
          if (probe !== undefined && probe !== null) {
            setProbeNote(probeSentence(probe, '', Date.now()))
            setProbeTone(probe.result === 'alive' ? 'ok' : probe.result === 'dead' ? 'err' : 'warn')
          }
          setTokenDraft('')
          setDevIdDraft('')
          setTokenEpoch((n) => n + 1)
          setDevIdEpoch((n) => n + 1)
          setProxyTouched(false)
          setProxyDraft('')
          setIntervalTouched(false)
        }
      } catch (e) {
        setSaveError(e instanceof Error ? e.message : String(e))
      } finally {
        setSaving(false)
        void loadStatus()
      }
    })()
  }, [devIdDraft, intervalDraft, intervalTouched, loadStatus, proxyDraft, proxyTouched, tokenDraft])

  return (
    <ManmanbuySettingsView
      status={status}
      statusError={statusError}
      probing={probing}
      nowMs={nowMs}
      tokenDraft={tokenDraft}
      devIdDraft={devIdDraft}
      proxyDraft={proxyDraft}
      intervalDraft={intervalDraft}
      tokenEpoch={tokenEpoch}
      devIdEpoch={devIdEpoch}
      saving={saving}
      saveMessage={saveMessage}
      saveTone={saveTone}
      saveError={saveError}
      probeNote={probeNote}
      probeTone={probeTone}
      onToken={setTokenDraft}
      onDevId={setDevIdDraft}
      onProxy={(v) => { setProxyDraft(v); setProxyTouched(true) }}
      onInterval={(v) => { setIntervalDraft(v); setIntervalTouched(true) }}
      onSave={onSave}
      onProbe={onProbe}
      onReload={() => { void loadStatus() }}
    />
  )
}

// ────────────────────────────── 挂载（唯一一个槽位） ──────────────────────────────

interface Disposable {
  dispose: () => void
}

interface SlotsContext {
  slots: {
    inject: (name: string, cb: () => (() => void) | void) => unknown
    register: (decl: Record<string, unknown>, component: unknown) => unknown
  }
}

/** 宿主不同版本里 register 的返回值可能是清理函数，也可能是 `{ dispose }`：两种都接住。 */
function asDisposable(d: unknown): Disposable {
  if (typeof d === 'function') return { dispose: d as () => void }
  if (d !== null && typeof d === 'object' && typeof (d as Disposable).dispose === 'function') {
    return d as Disposable
  }
  return { dispose: () => {} }
}

/** 整个客户端只有这一次注册（§12.1）：一张 `plugins.bundle.config` 设置卡，与 zhihu / xhs 同构。
 *  宿主重复触发回调时靠 `mounted === null` 守卫避免重复注册；清理函数 dispose 并置空，之后可重挂。 */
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

/** 离线烟测的注入口（与 tennis / zhihu 同做法）：只暴露纯函数，不暴露任何状态或密钥。 */
export const __test = {
  maskLine,
  ageText,
  importText,
  resultText,
  sessionLabel,
  fmtLocal,
  relTime,
  whenText,
  relFuture,
  proxyLooksOk,
  probeSentence,
  TOKEN_RE,
  DEV_ID_RE,
}
