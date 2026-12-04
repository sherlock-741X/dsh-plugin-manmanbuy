/** 唯一出网点（契约 §5）：POST 表单 + 超时 + 可选代理。
 *
 *  全仓的 `fetch(` / `httpsRequest(` 只允许出现在本文件。
 *
 *  两条通道：
 *  · 直连 = Node 内置 fetch（用宿主的 globalThis.fetch，不另起一套）。
 *  · 代理 = `node:net` CONNECT → `node:tls` 握手 → 一次性 Agent 交给 `node:https` 的 request。
 *    为什么不用 fetch 走代理：内置 fetch 要按请求指定代理只能靠第三方 ProxyAgent（第三方禁止），
 *    `NODE_USE_ENV_PROXY` 是进程级全局开关，会波及宿主与其它插件的出网。
 *
 *  纪律（H-5.x）：
 *  · 代理地址只接受 http:// 或 https://，其它在发请求前判 bad_input；
 *  · 代理配了但连不上 → 报错，**不悄悄直连**（静默绕过等于替用户换了出口）；
 *  · 每个请求一个总预算 timeoutMs，到点销毁套接字；
 *  · 无重试：一次工具调用发多少个请求是常量。
 */
import { request as httpsRequest, Agent as HttpsAgent } from 'node:https'
import type { RequestOptions } from 'node:https'
import { connect as netConnect } from 'node:net'
import type { Duplex } from 'node:stream'
import { connect as tlsConnect } from 'node:tls'
import type { TLSSocket } from 'node:tls'
import { MmbError, errText } from './shared.js'

/** 2026-11-06/07 实测可用的一组（Hermes `DEFAULT_UA` 原文）。不要在实现里自作主张改（Q-4）。 */
export const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36 ' +
  'MicroMessenger/7.0.20.1781(0x6700143B) NetType/WIFI ' +
  'MiniProgramEnv/Windows WindowsWechat/WMPF ' +
  'WindowsWechat(0x63090a13) UnifiedPCWindowsWechat(0xf2541f37) XWEB/25799'

export const REFERER = 'https://servicewechat.com/wxd2eb94e7f5be3c4e/64/page-frame.html'

export interface PostOptions {
  /** 单请求预算毫秒（已由 timeoutOf() 归一）。 */
  timeoutMs: number
  /** 空 = 直连；否则 http:// 或 https:// 代理地址。 */
  proxy?: string
}

export interface PostResult {
  status: number
  text: string
}

/** 传输层签名：工具与路由都只经它出网，离线烟测注入假实现。 */
export type Transport = (url: string, params: Record<string, string>, opts: PostOptions) => Promise<PostResult>

/** 表单编码：WHATWG 语义（同 `URLSearchParams().toString()`，空格转 `+`）。 */
export function formEncode(params: Record<string, string>): string {
  const usp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) usp.append(k, v)
  return usp.toString()
}

/** 拼 URL：去 base 尾部斜杠，path 必须以 `/` 开头。缺 base 直接抛，不留 `undefined` 进 URL。 */
export function joinUrl(base: string, path: string): string {
  const b = (base ?? '').trim().replace(/\/+$/, '')
  if (b === '') throw new MmbError('internal_error', '端点主机地址为空')
  return b + (path.startsWith('/') ? path : `/${path}`)
}

/** 代理地址合法性（H-5.1）：只接受 http:// 与 https://。 */
export function proxySchemeOk(proxy: string): boolean {
  if (proxy === '') return true
  try {
    const u = new URL(proxy)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

function proxyParts(proxy: string): { host: string; port: number; auth: string | null; tls: boolean } {
  const u = new URL(proxy)
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new MmbError('bad_input', `代理地址只支持 http:// 或 https://：${proxy}`)
  }
  const auth =
    u.username !== '' || u.password !== ''
      ? Buffer.from(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`).toString('base64')
      : null
  return {
    host: u.hostname,
    port: u.port === '' ? (u.protocol === 'https:' ? 443 : 80) : Number(u.port),
    auth,
    tls: u.protocol === 'https:',
  }
}

/** 先经 HTTP CONNECT 建隧道，再在隧道里做 TLS 握手。 */
function openTls(proxy: string, host: string, port: number): Promise<TLSSocket> {
  return new Promise((resolve, reject) => {
    const p = proxyParts(proxy)
    const raw = p.tls
      ? tlsConnect({ host: p.host, port: p.port, servername: p.host })
      : netConnect({ host: p.host, port: p.port })
    const fail = (e: Error): void => {
      raw.destroy()
      reject(e)
    }
    raw.once('error', fail)
    raw.once(p.tls ? 'secureConnect' : 'connect', () => {
      const head = [`CONNECT ${host}:${port} HTTP/1.1`, `Host: ${host}:${port}`]
      if (p.auth !== null) head.push(`Proxy-Authorization: Basic ${p.auth}`)
      raw.write(`${head.join('\r\n')}\r\n\r\n`)
    })
    let buf = ''
    const onData = (chunk: Buffer): void => {
      buf += chunk.toString('latin1')
      if (!buf.includes('\r\n\r\n')) return
      raw.off('data', onData)
      raw.off('error', fail)
      const sep = buf.indexOf('\r\n\r\n')
      const line = buf.slice(0, sep).split('\r\n')[0] ?? ''
      if (!/^HTTP\/\d(?:\.\d)? 200\b/.test(line)) {
        raw.destroy()
        reject(new Error(`代理拒绝建立隧道：${line}`))
        return
      }
      const rest = buf.slice(sep + 4)
      if (rest !== '') raw.unshift(Buffer.from(rest, 'latin1'))
      const s = tlsConnect({ socket: raw, servername: host })
      s.once('secureConnect', () => {
        s.off('error', reject)
        resolve(s)
      })
      s.once('error', reject)
    }
    raw.on('data', onData)
  })
}

/** 只服务一次请求的 Agent：把建好的 TLS 套接字交给它；超时后迟到的套接字直接销毁，不泄漏。 */
class OneShotAgent extends HttpsAgent {
  private pending: Promise<TLSSocket> | null
  private released = false
  sock: TLSSocket | null = null

  constructor(socketPromise: Promise<TLSSocket>) {
    super({ keepAlive: false })
    this.pending = socketPromise
  }

  release(): void {
    this.released = true
    this.sock?.destroy()
    this.destroy()
  }

  override createConnection(_options: RequestOptions, callback?: (err: Error | null, stream: Duplex) => void): Duplex | undefined {
    const p = this.pending
    this.pending = null
    if (p === null) {
      callback?.(new Error('连接已被使用'), null as unknown as Duplex)
      return undefined
    }
    void p.then(
      (s) => {
        if (this.released) {
          s.destroy()
          callback?.(new Error('请求已结束'), null as unknown as Duplex)
          return
        }
        this.sock = s
        callback?.(null, s)
      },
      (e: Error) => {
        callback?.(e, null as unknown as Duplex)
      },
    )
    return undefined
  }
}

function isTimeoutError(e: unknown): boolean {
  if (e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError')) return true
  const code = e !== null && typeof e === 'object' ? String((e as { code?: unknown }).code ?? '') : ''
  return code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT' || code === 'UND_ERR_HEADERS_TIMEOUT'
}

async function tunneledPost(url: URL, body: string, headers: Record<string, string>, proxy: string, budgetMs: number): Promise<PostResult> {
  const host = url.hostname
  const port = url.port === '' ? 443 : Number(url.port)
  return new Promise((resolve, reject) => {
    let agent: OneShotAgent | null = null
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      agent?.release()
      reject(new MmbError('timeout', `请求超时（代理通道，${budgetMs}ms）`, { proxy: true }))
    }, budgetMs)
    const fail = (e: unknown): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      agent?.release()
      reject(isTimeoutError(e) ? new MmbError('timeout', `请求超时（代理通道）：${errText(e)}`, { proxy: true }) : e)
    }
    try {
      agent = new OneShotAgent(openTls(proxy, host, port))
      const req = httpsRequest(url, { method: 'POST', headers, agent, servername: host }, (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => {
          chunks.push(c)
        })
        res.on('error', fail)
        res.on('aborted', () => {
          fail(new Error('响应中断'))
        })
        res.on('end', () => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          agent?.release()
          resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') })
        })
      })
      req.on('error', fail)
      req.write(body)
      req.end()
    } catch (e) {
      fail(e)
    }
  })
}

/** 请求头（F5 断言用：表单 Content-Type + 微信小程序 UA + Referer，三个都不改）。 */
export function postHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/x-www-form-urlencoded',
    'User-Agent': USER_AGENT,
    Referer: REFERER,
  }
}

/**
 * POST 表单。返回原始状态码与正文；**不在这里解析 JSON、不在这里判死票**。
 * 传输层失败抛 MmbError：network_error / timeout / bad_input（代理地址非法）。
 */
export async function postForm(url: string, params: Record<string, string>, opts: PostOptions): Promise<PostResult> {
  const budget = Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0 ? opts.timeoutMs : 20000
  const proxy = (opts.proxy ?? '').trim()
  if (!proxySchemeOk(proxy)) {
    throw new MmbError('bad_input', `代理地址只支持 http:// 或 https://：${proxy}`, { proxy: false })
  }
  const headers = postHeaders()
  const body = formEncode(params)

  if (proxy === '') {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(budget),
      })
      const text = await res.text()
      return { status: res.status, text }
    } catch (e) {
      if (isTimeoutError(e)) throw new MmbError('timeout', `请求超时（直连，${budget}ms）`, { proxy: false, url })
      throw new MmbError('network_error', `网络异常（直连）：${errText(e)}`, { proxy: false, url })
    }
  }

  try {
    return await tunneledPost(new URL(url), body, headers, proxy, budget)
  } catch (e) {
    if (e instanceof MmbError) {
      if (e.stage === 'bad_input') throw e
      throw new MmbError(e.stage, e.message, { ...e.detail, proxy: true })
    }
    throw new MmbError('network_error', `网络异常（代理 ${proxyHost(proxy)}）：${errText(e)}`, { proxy: true, url })
  }
}

/** 只给页签显示 `host:port`；代理地址里的用户名密码绝不出（契约 §10.6）。 */
export function proxyHost(proxy: string): string | null {
  if (proxy === '') return null
  try {
    const u = new URL(proxy)
    const port = u.port === '' ? (u.protocol === 'https:' ? '443' : '80') : u.port
    return `${u.hostname}:${port}`
  } catch {
    return null
  }
}
