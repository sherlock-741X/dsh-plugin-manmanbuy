/** 网页通道（2026-12 起替代微信小程序通道）。
 *
 *  为什么不走小程序：`3rd_session` 只能由真实微信客户端签发（服务端 code2session 强校验），
 *  要用户手动抓包更新。网页端走「微信扫码登录」拿一年期 cookie，之后全部服务端直连。
 *
 *  与真实浏览器对齐的点（避免以后被识别/改版打挂）：
 *  - 头：Chrome UA + Accept + Accept-Language + sec-ch-ua 系列 + 正确的 Referer/Origin；
 *  - cookie 罐：登录 cookie（.manmanbuy.com）+ 每次页面下发的 ASP.NET_SessionId 一并回传；
 *  - 顺序：先 GET 页面拿 `#ticket`，再带票据调 `api.ashx`（票据与 session 绑定，不能跨会话复用）；
 *  - 节奏：任意两次请求之间至少间隔 MIN_GAP_MS，不做并发。
 *
 *  签名（`api.ashx` 的 `token` 参数）公式由站点 `customRequest.js` 实测还原，未内嵌其混淆代码：
 *    token = MD5(大写 secret + Σ(大写键+大写值, 按 key 排序) + 大写 secret).toUpperCase()
 *  `Authorization` 头为 `BasicAuth ` + 票据「末 4 位挪到最前」后的结果。
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { CONFIG_DEFAULTS, baseUrlOf } from './config.js'
import { MmbError, errText } from './shared.js'
import { atomicWrite, dataDir } from './store.js'

/** 站点签名 secret（网页工具端 JS 内的常量，非用户凭据）。 */
const SIGN_SECRET = 'C5C3F201A8E8FC634D37A766A0299218'
/** 与站点登录页一致的浏览器标识。 */
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
/** 低频纪律：任意两次请求的最小间隔。 */
const MIN_GAP_MS = 1200

export interface WebConfigLike {
  dataDir?: string
  proxy?: string
  timeoutMs?: number
  webBaseUrl?: string
}

interface QrTokenResp {
  code?: number
  data?: { qrCodeURL?: string; sceneStr?: string; timeout?: number }
}
interface QrCheckResp {
  code?: number
  data?: { status?: number }
}
interface TrendResp {
  code?: number
  msg?: string
  data?: Record<string, unknown> | null
}

export interface WebCookies {
  /** 登录 cookie（域 .manmanbuy.com，一年期）——等同账号凭据，只落 0600 文件。 */
  login: Record<string, string>
  saved_at: string | null
}

export function webSessionPath(cfg: WebConfigLike): string {
  return join(dataDir(cfg.dataDir), 'web-session.json')
}

export function loadWebSession(cfg: WebConfigLike): WebCookies {
  try {
    const raw = JSON.parse(readFileSync(webSessionPath(cfg), 'utf-8')) as Partial<WebCookies>
    const login = raw && typeof raw.login === 'object' && raw.login !== null ? (raw.login as Record<string, string>) : {}
    const clean: Record<string, string> = {}
    for (const [k, v] of Object.entries(login)) if (typeof v === 'string' && v !== '') clean[k] = v
    return { login: clean, saved_at: typeof raw?.saved_at === 'string' ? raw.saved_at : null }
  } catch {
    return { login: {}, saved_at: null }
  }
}

export function saveWebSession(cfg: WebConfigLike, login: Record<string, string>): void {
  const next: WebCookies = { login, saved_at: new Date().toISOString() }
  atomicWrite(webSessionPath(cfg), JSON.stringify(next, null, 1) + '\n', 0o600)
}

export function webLoggedIn(cfg: WebConfigLike): boolean {
  const s = loadWebSession(cfg)
  return typeof s.login['60014_mmmuser'] === 'string' && s.login['60014_mmmuser'] !== ''
}

function webHost(cfg: WebConfigLike): string {
  return baseUrlOf(cfg.webBaseUrl ?? '', CONFIG_DEFAULTS.webBaseUrl ?? 'https://tool.manmanbuy.com').replace(/\/+$/, '')
}

/** 页面型请求用的全套浏览器头（Accept 按文档/表单区分）。 */
function browserHeaders(cfg: WebConfigLike, kind: 'document' | 'xhr', referer?: string): Record<string, string> {
  const h: Record<string, string> = {
    'User-Agent': UA,
    Accept:
      kind === 'document'
        ? 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8'
        : '*/*',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    'Accept-Encoding': 'gzip, deflate, br',
    'Cache-Control': 'no-cache',
    Pragma: 'no-cache',
    'sec-ch-ua': '"Chromium";v="120", "Not(A:Brand";v="24", "Google Chrome";v="120"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Windows"',
  }
  if (referer !== undefined) h.Referer = referer
  return h
}

// ---------------------------------------------------------------------------
// 请求节流 + 简单 cookie 罐
// ---------------------------------------------------------------------------

let lastRequestAt = 0

async function throttle(): Promise<void> {
  const wait = MIN_GAP_MS - (Date.now() - lastRequestAt)
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  lastRequestAt = Date.now()
}

/** 把 Set-Cookie 行解析成 name→value（忽略属性）。 */
export function parseSetCookies(lines: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of lines) {
    const first = line.split(';')[0] ?? ''
    const eq = first.indexOf('=')
    if (eq <= 0) continue
    const name = first.slice(0, eq).trim()
    const value = first.slice(eq + 1).trim()
    if (name !== '' && value !== '') out[name] = value
  }
  return out
}

function cookieHeader(jar: Record<string, string>): string {
  return Object.entries(jar)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ')
}

interface WebResponse {
  status: number
  text: string
  setCookies: Record<string, string>
}

async function webRequest(
  cfg: WebConfigLike,
  url: string,
  init: {
    method: 'GET' | 'POST'
    kind: 'document' | 'xhr'
    body?: string
    referer?: string
    jar: Record<string, string>
    extraHeaders?: Record<string, string>
  },
): Promise<WebResponse> {
  await throttle()
  const headers = browserHeaders(cfg, init.kind, init.referer)
  if (init.extraHeaders !== undefined) Object.assign(headers, init.extraHeaders)
  if (init.method === 'POST') headers['Content-Type'] = 'application/x-www-form-urlencoded'
  const cookie = cookieHeader(init.jar)
  if (cookie !== '') headers.Cookie = cookie
  const configured = Number(cfg.timeoutMs ?? 0)
  const budget = Number.isFinite(configured) && configured > 0 ? configured : 20000
  let res: Response
  try {
    res = await fetch(url, { method: init.method, headers, body: init.body, redirect: 'follow', signal: AbortSignal.timeout(budget) })
  } catch (e) {
    const msg = errText(e)
    if (/timeout|aborted/i.test(msg)) throw new MmbError('timeout', `网页通道请求超时（${budget}ms）`, { url })
    throw new MmbError('network_error', `网页通道网络异常：${msg}`, { url })
  }
  const text = await res.text()
  const setCookies = parseSetCookies(res.headers.getSetCookie?.() ?? [])
  return { status: res.status, text, setCookies }
}

// ---------------------------------------------------------------------------
// 登录：微信扫码（服务端出码，页面直接展示）
// ---------------------------------------------------------------------------

export interface QrLoginStart {
  qrCodeURL: string
  sceneStr: string
  timeoutSec: number
}

export async function startWebLogin(cfg: WebConfigLike): Promise<QrLoginStart> {
  const url = `https://home.manmanbuy.com/reg.ashx?method=weixinQrCodeToken&timestamp=${String(Date.now())}`
  const res = await webRequest(cfg, url, { method: 'POST', kind: 'xhr', body: '', referer: 'https://home.manmanbuy.com/dist/login.html', jar: {} })
  let j: QrTokenResp
  try {
    j = JSON.parse(res.text) as QrTokenResp
  } catch {
    throw new MmbError('unexpected_response', '取二维码返回的不是 JSON', { status: res.status })
  }
  if (j?.code !== 2000 || typeof j.data?.qrCodeURL !== 'string' || typeof j.data?.sceneStr !== 'string') {
    throw new MmbError('unexpected_response', `取二维码失败（code=${String(j?.code ?? '')}）`, { status: res.status })
  }
  return { qrCodeURL: j.data.qrCodeURL, sceneStr: j.data.sceneStr, timeoutSec: Number(j.data.timeout ?? 180) }
}

export interface QrLoginPoll {
  /** 0=等待扫码；1=登录成功；其它按原样透出。 */
  status: number
  loggedIn: boolean
}

export async function pollWebLogin(cfg: WebConfigLike, sceneStr: string): Promise<QrLoginPoll> {
  const url = `https://home.manmanbuy.com/reg.ashx?method=weixinQrCodeCheck&sceneStr=${encodeURIComponent(sceneStr)}&timestamp=${String(Date.now())}`
  const res = await webRequest(cfg, url, { method: 'POST', kind: 'xhr', body: '', referer: 'https://home.manmanbuy.com/dist/login.html', jar: loadWebSession(cfg).login })
  let j: QrCheckResp
  try {
    j = JSON.parse(res.text) as QrCheckResp
  } catch {
    throw new MmbError('unexpected_response', '扫码状态返回的不是 JSON', { status: res.status })
  }
  const status = Number(j?.data?.status ?? 0)
  const fromServer = res.setCookies
  const login = { ...loadWebSession(cfg).login }
  let touched = false
  for (const [k, v] of Object.entries(fromServer)) {
    // 只收登录态相关 cookie；ASP.NET_SessionId 是每个子站自己的会话，不跨站持久化。
    if (k === 'ASP.NET_SessionId') continue
    login[k] = v
    touched = true
  }
  const ok = status === 1 || typeof fromServer['60014_mmmuser'] === 'string'
  if (touched || (ok && webLoggedIn(cfg) === false && typeof login['60014_mmmuser'] === 'string')) saveWebSession(cfg, login)
  return { status, loggedIn: ok && typeof login['60014_mmmuser'] === 'string' }
}

export async function logoutWeb(cfg: WebConfigLike): Promise<void> {
  saveWebSession(cfg, {})
}

// ---------------------------------------------------------------------------
// 签名与查询
// ---------------------------------------------------------------------------

/** 复刻站点 `getNewParam`：加 t → 键排序 → 大写键值拼接 → 两侧夹大写 secret → md5 转大写。 */
export function signParams(params: Record<string, string>, nowMs: number = Date.now()): Record<string, string> {
  const withT: Record<string, string> = { ...params, t: String(Math.trunc(nowMs)) }
  const body = Object.keys(withT)
    .sort()
    .filter((k) => withT[k] !== '')
    .map((k) => encodeURIComponent(k).toUpperCase() + encodeURIComponent(withT[k]).toUpperCase())
    .join('')
  const token = createHash('md5')
    .update(SIGN_SECRET + body + SIGN_SECRET, 'utf8')
    .digest('hex')
    .toUpperCase()
  return { ...withT, token }
}

/** 站点 `getTicket`：票据末 4 位挪到最前。 */
export function rotateTicket(ticket: string): string {
  return ticket.length > 4 ? ticket.slice(-4) + ticket.slice(0, -4) : ticket
}

interface PageContext {
  ticket: string
  jar: Record<string, string>
  loggedIn: boolean
}

/** 打开工具页：取票据 + 该站的会话 cookie，并顺带判断登录态。 */
async function openToolPage(cfg: WebConfigLike): Promise<PageContext> {
  const base = webHost(cfg)
  const jar = { ...loadWebSession(cfg).login }
  const res = await webRequest(cfg, `${base}/HistoryLowest.aspx`, {
    method: 'GET',
    kind: 'document',
    referer: 'https://www.manmanbuy.com/',
    jar,
  })
  for (const [k, v] of Object.entries(res.setCookies)) jar[k] = v
  const ticket = /id="ticket"\s+value="([^"]*)"/.exec(res.text)?.[1] ?? ''
  // 登录态判据：页面出现「历史优惠」块（未登录只有登录框）。
  const loggedIn = /历史优惠|到手价/.test(res.text)
  return { ticket, jar, loggedIn }
}

/** 登录态探测：只打一次页面，不发业务接口。 */
export async function webSessionAlive(cfg: WebConfigLike): Promise<{ alive: boolean; detail: string }> {
  if (!webLoggedIn(cfg)) return { alive: false, detail: '未登录（还没有网页登录 cookie）' }
  const page = await openToolPage(cfg)
  return page.loggedIn ? { alive: true, detail: '网页登录态有效' } : { alive: false, detail: '网页登录态已失效，需要重新扫码' }
}

export interface WebTrendResult {
  raw: Record<string, unknown>
  points: number
}

/** 历史价格曲线（登录后可用）。返回上游 `single` 原样 + 曲线点数。 */
export async function webTrend(cfg: WebConfigLike, productUrl: string): Promise<WebTrendResult> {
  if (!webLoggedIn(cfg)) throw new MmbError('login_required', '网页通道未登录：请先在设置页扫码登录', { stage: 'login_required' })
  const base = webHost(cfg)
  const page = await openToolPage(cfg)
  if (page.ticket === '') throw new MmbError('unexpected_response', '页面没有下发查询票据（可能被风控）', {})
  const params = signParams({ method: 'getHistoryTrend', key: productUrl })
  const body = new URLSearchParams(params).toString()
  const res = await webRequest(cfg, `${base}/api.ashx`, {
    method: 'POST',
    kind: 'xhr',
    body,
    referer: `${base}/HistoryLowest.aspx`,
    jar: page.jar,
    // 站点把页面票据做成鉴权头：`BasicAuth ` + 票据（末 4 位挪到最前）。
    extraHeaders: { Authorization: `BasicAuth ${rotateTicket(page.ticket)}` },
  })
  const trimmed = res.text.trim()
  // 上游在「未登录 / 需要验证 / 采集中」时直接回裸数字串（402 / 403 / 4030）。
  if (/^\d{2,5}$/.test(trimmed)) {
    const code = Number(trimmed)
    if (code === 402) throw new MmbError('login_required', '上游要求重新登录（402）', { stage: 'login_required' })
    throw new MmbError('upstream_state', `上游返回状态码 ${String(code)}`, { code })
  }
  let j: TrendResp
  try {
    j = JSON.parse(trimmed) as TrendResp
  } catch {
    throw new MmbError('parse_error', '历史价格接口返回的不是 JSON', { size: trimmed.length })
  }
  if (j.code !== 0) throw new MmbError('api_error', `历史价格接口业务错误：code=${String(j.code ?? '')} msg=${String(j.msg ?? '')}`, { code: j.code ?? null })
  const single = j.data?.single ?? j.data
  if (single === null || typeof single !== 'object') throw new MmbError('not_found', '该链接未被慢慢买收录', {})
  const series = String((single as Record<string, unknown>).datePrice ?? '')
  const points = (series.match(/\[\d+,[\d.]+,"/g) ?? []).length
  return { raw: single as Record<string, unknown>, points }
}

/** 是否已存在历史存根文件（供 UI 区分「首次」与「已登录」）。 */
export function webSessionFileExists(cfg: WebConfigLike): boolean {
  return existsSync(webSessionPath(cfg))
}

// ---------------------------------------------------------------------------
// 搜索（免登录的比价搜索页）
// ---------------------------------------------------------------------------

export interface SearchRow {
  title: string
  price: string
  tag: string
  mall: string
  time: string
  url: string
}

/** 解析搜索页 HTML 中的商品行（站点结构改版时这里要跟着改）。 */
export function parseSearchRows(html: string): SearchRow[] {
  const rows: SearchRow[] = []
  const parts = html.split('<div class="flex DiscountItemPC_discountItem__').slice(1)
  for (const b of parts) {
    const head = /title="([^"]+)"\s+href="(https:\/\/cu\.manmanbuy\.com\/[^"]+)"/.exec(b)
    if (head === null) continue
    rows.push({
      title: unescapeHtml(head[1]),
      url: head[2],
      price: unescapeHtml(/DiscountItemPC_itemSubTitle__[^"]*"><a[^>]*>([^<]+)<\/a>/.exec(b)?.[1] ?? ''),
      tag: unescapeHtml(/DiscountItemPC_itemTag__[^"]*">([^<]+)</.exec(b)?.[1] ?? ''),
      mall: unescapeHtml(/DiscountItemPC_itemMall__[^"]*">([^<]+)</.exec(b)?.[1] ?? ''),
      time: unescapeHtml(/DiscountItemPC_itemTime__[^"]*">([^<]+)</.exec(b)?.[1] ?? ''),
    })
  }
  return rows
}

const HTML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' }

function unescapeHtml(s: string): string {
  return s.replace(/&(#?\w+);/g, (m, e: string) => HTML_ENTITIES[e] ?? m)
}

/** 关键词搜索：走免登录的 PC 比价搜索页，服务端渲染。 */
export async function webSearch(cfg: WebConfigLike, keyword: string, page = 1): Promise<SearchRow[]> {
  const q = encodeURIComponent(keyword)
  const pageQs = page > 1 ? `&pageId=${String(page)}` : ''
  const url = `https://s.manmanbuy.com/pc/search/result?keyword=${q}&orderby=default&infoType=0${pageQs}`
  const res = await webRequest(cfg, url, {
    method: 'GET',
    kind: 'document',
    referer: 'https://www.manmanbuy.com/',
    jar: {},
  })
  if (res.status !== 200) throw new MmbError('http_error', `搜索页返回 HTTP ${String(res.status)}`, { status: res.status })
  const rows = parseSearchRows(res.text)
  // 瘦版本（未带完整浏览器头时站点会返回不含商品行的降级页）：明确报错而不是当成 0 行
  if (rows.length === 0 && res.text.length < 80_000) {
    throw new MmbError('unexpected_response', '搜索页返回了不含商品行的降级版本（可能被判定为非浏览器）', { size: res.text.length })
  }
  return rows
}
