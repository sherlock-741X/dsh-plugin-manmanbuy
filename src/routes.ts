/** 宿主半边同源路由（契约 v1.1 §12.3，**恰好 3 条**）：
 *
 *  ① `GET  /api/dsh-plugin-manmanbuy/status`   不联网，只读 state.json（同 `mmb_status` 的 data）
 *  ② `POST /api/dsh-plugin-manmanbuy/settings` 一次写入 token / dev_id / proxy / 探针间隔
 *  ③ `POST /api/dsh-plugin-manmanbuy/probe`    立即探测（与 `mmb_token(action='check')` 同一函数）
 *
 *  v1.1 起前端不再有查询面板：search / trend / prom 三条页面代理路由已删除（U-12.2c / U-12.3g），
 *  查询能力只经三个工具，从路线上杜绝「前端绕过工具直接查」。
 *
 *  纪律：
 *  - 每条都声明 `requestBody: 'buffered'`，GET 也不例外（U-12.3a）：缺省会落到宿主的 streaming
 *    分支，用 GET 带流式 body 组 Request 直接抛错，宿主回 400 + 空 body，卡片只看到
 *    `Unexpected end of JSON input`。这个坑在 tennis 上真实发生过。
 *  - 每条各占一个 `cctx.effect`，返回清理函数（U-12.3b）。
 *  - 业务逻辑全部复用 tools.ts / probe.ts 的同一份实现，不写第二套（U-12.3d）。
 *  - HTTP 状态码：入参非法 → 400；其余一律 200，成败看信封（U-12.3e）。**死票也是 200**：
 *    请求本身成功了，失效体现在 `stage='token_dead'` 与 `data.result='dead'`。
 *  - 响应头带 `Cache-Control: no-store`（U-12.3f，返回里有 token 元数据）。
 */
import { DEV_ID_RE, SESSION_RE, type Envelope } from './shared.js'
import { markImportUserSet, saveDevId, saveSettings } from './store.js'
import { createToolHandlers, type ToolDeps, type ToolHandlers } from './tools.js'
import type { Config } from './config.js'

export const ROUTE_PREFIX = '/api/dsh-plugin-manmanbuy'

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

/** 信封 → HTTP：入参非法 400，其余 200（成败看信封）。 */
function envResponse(env: Envelope): Response {
  const status = env.status === 'error' && env.stage === 'bad_input' ? 400 : 200
  return jsonResponse(status, env)
}

function badRequest(text: string): Response {
  return jsonResponse(400, { ok: false, status: 'error', stage: 'bad_input', count: 0, elapsed_ms: 0, text, data: null })
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const v = (await request.json()) as unknown
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function proxyAcceptable(proxy: string): boolean {
  if (proxy === '') return true
  try {
    const u = new URL(proxy)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

/** ③ 的 data 形状（§12.3 ③）：只有这 6 个键，供卡片直接渲染。 */
interface ProbeView {
  result: string
  code: number | null
  restrict_action: string | null
  where: string[]
  form: string | null
  elapsed_ms: number
}

function probeViewOf(env: Envelope): ProbeView {
  const d = env.data !== null && typeof env.data === 'object' ? (env.data as Record<string, unknown>) : {}
  return {
    result: typeof d.result === 'string' ? d.result : env.ok ? 'alive' : 'error',
    code: typeof d.code === 'number' ? d.code : null,
    restrict_action: typeof d.restrict_action === 'string' ? d.restrict_action : null,
    where: Array.isArray(d.where) ? d.where.filter((w): w is string => typeof w === 'string') : [],
    form: typeof d.form === 'string' ? d.form : null,
    elapsed_ms: typeof d.elapsed_ms === 'number' ? d.elapsed_ms : env.elapsed_ms,
  }
}

/**
 * ③ 的信封：**HTTP 一律 200**（死票不是 HTTP 错误，是业务结论）。
 * 未配置凭证单独给 `stage='not_configured'`（不是 config_missing，也不是 500），
 * `data.result='skipped'` 与探针自身的跳过语义一致。
 */
function probeResponse(env: Envelope): Response {
  if (env.stage === 'config_missing') {
    return jsonResponse(200, {
      ok: false,
      status: 'error',
      stage: 'not_configured',
      count: 0,
      elapsed_ms: env.elapsed_ms,
      text: env.text,
      data: { result: 'skipped', code: null, restrict_action: null, where: [], form: null, elapsed_ms: 0 } satisfies ProbeView,
    })
  }
  return jsonResponse(200, {
    ok: env.ok,
    status: env.status,
    stage: env.stage,
    count: 0,
    elapsed_ms: env.elapsed_ms,
    text: env.text,
    data: probeViewOf(env),
  })
}

export function registerManmanbuyRoutes(
  ctx: { inject: (deps: string[], cb: (cctx: unknown) => void) => void },
  cfg: Config,
  deps: ToolDeps,
): void {
  const handlers: ToolHandlers = createToolHandlers(deps, cfg)

  ctx.inject(['connection'], (cctxRaw: unknown) => {
    const cctx = cctxRaw as {
      effect: (fn: () => () => void, label?: string) => unknown
      connection?: { fetch?: { register?: (def: Record<string, unknown>) => unknown } }
    }
    const register = cctx.connection?.fetch?.register
    if (typeof register !== 'function') {
      // 静默跳过会让卡片拿到 404/空响应（浏览器侧只报 "Unexpected end of JSON input"）。
      console.warn('[dsh-plugin-manmanbuy] connection 服务不可用：/api 路由未注册，设置卡将无法取数')
      return
    }
    const reg = (def: Record<string, unknown>): void => {
      cctx.effect(() => {
        register.call(null, def)
        return () => {}
      }, 'manmanbuy: ' + String(def.path))
    }

    // ① 状态：不联网、只读 state.json。URL 上的查询参数一律不看 ——「立即探测」只走 ③，
    //    读状态与打上游是两个动作，不让读状态顺带出网（U-12.3h）。
    reg({
      path: `${ROUTE_PREFIX}/status`,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (): Promise<Response> => envResponse(await handlers.status({})),
    })

    // ② 设置：一次写入 token / dev_id / proxy / 探针间隔；只提交改动过的字段。
    reg({
      path: `${ROUTE_PREFIX}/settings`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request: Request): Promise<Response> => {
        const body = await readJsonBody(request)
        if (body === null) return badRequest('请求体不是合法 JSON 对象')

        const hasToken = Object.prototype.hasOwnProperty.call(body, 'token')
        const hasDevId = Object.prototype.hasOwnProperty.call(body, 'dev_id')
        const hasProxy = Object.prototype.hasOwnProperty.call(body, 'proxy')
        const hasInterval = Object.prototype.hasOwnProperty.call(body, 'probeIntervalMin')
        if (!hasToken && !hasDevId && !hasProxy && !hasInterval) {
          return badRequest('请求体至少要带 token / dev_id / proxy / probeIntervalMin 之一')
        }

        const token = hasToken && typeof body.token === 'string' ? body.token.trim() : ''
        const devId = hasDevId && typeof body.dev_id === 'string' ? body.dev_id.trim() : ''
        if (hasToken && token === '') return badRequest('token 为空；不填就不要带这个键')
        if (hasToken && !SESSION_RE.test(token)) return badRequest('token 格式不合规（16–256 位 A-Za-z0-9_-）')
        if (hasDevId && devId !== '' && !DEV_ID_RE.test(devId)) return badRequest('dev_id 格式不合规（1–128 位 A-Za-z0-9_-）')

        // R-6：四项**全部**校验通过后才落盘。任何一项不合法都必须零写入——
        // 不允许出现「代理已存进 settings.json、间隔却回 400」的半写状态。
        let proxyNext = ''
        if (hasProxy) {
          if (typeof body.proxy !== 'string') return badRequest('proxy 须为字符串（空串 = 直连）')
          proxyNext = body.proxy.trim()
          if (!proxyAcceptable(proxyNext)) return badRequest('proxy 只接受 http:// 或 https:// 地址，空串 = 直连')
        }
        let intervalNext = 0
        if (hasInterval) {
          const n = Number(body.probeIntervalMin)
          if (!Number.isInteger(n) || (n !== 0 && (n < 10 || n > 10080))) {
            return badRequest('probeIntervalMin 须为 0（关闭）或 10–10080 的整数')
          }
          intervalNext = n
        }
        // 到这里 proxy / 间隔 / token / dev_id 都已合法：一次写入（两项合并成一次原子写）。
        if (hasProxy || hasInterval) {
          saveSettings(cfg, {
            ...(hasProxy ? { proxy: proxyNext } : {}),
            ...(hasInterval ? { probeIntervalMin: intervalNext } : {}),
          })
        }
        if (hasDevId && devId !== '' && !hasToken) {
          saveDevId(cfg, devId)
          markImportUserSet(cfg)
        }

        if (hasToken) {
          // 与 mmb_token(set) 同一实现：写盘 + 清旧结论 + 立即探测；探测结果随信封带回。
          const env = await handlers.token({ action: 'set', token, ...(hasDevId && devId !== '' ? { dev_id: devId } : {}) })
          deps.scheduler?.refresh()
          return envResponse(env)
        }

        deps.scheduler?.refresh()
        // data 为 token / dev_id 元数据（同 mmb_token set 的元数据；不回显明文）。
        return envResponse(await handlers.token({ action: 'status' }))
      },
    })

    // ③ 立即探测：与 mmb_token(action='check') 是**同一个** handler、同一个 probeNow，
    //    结果同样落 state.json（U-12.3d）。死票 → HTTP 200 + stage=token_dead + data.result=dead。
    reg({
      path: `${ROUTE_PREFIX}/probe`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (): Promise<Response> => probeResponse(await handlers.token({ action: 'check' })),
    })
  })
}

/** 供排障脚本使用：路由清单（与 §12.3 的 3 条逐项对应）。 */
export const ROUTES = [
  { path: `${ROUTE_PREFIX}/status`, methods: ['GET'] },
  { path: `${ROUTE_PREFIX}/settings`, methods: ['POST'] },
  { path: `${ROUTE_PREFIX}/probe`, methods: ['POST'] },
] as const
