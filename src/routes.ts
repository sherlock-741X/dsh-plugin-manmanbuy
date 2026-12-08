/** 宿主半边同源路由（设置页用）。网页通道版：
 *
 *  ① `GET  /api/dsh-plugin-manmanbuy/status`     不联网，只读状态
 *  ② `POST /api/dsh-plugin-manmanbuy/settings`   写 proxy / 探针间隔
 *  ③ `POST /api/dsh-plugin-manmanbuy/probe`      立即探一枪
 *  ④ `POST /api/dsh-plugin-manmanbuy/login/start`  出二维码
 *  ⑤ `POST /api/dsh-plugin-manmanbuy/login/poll`   查扫码结果
 *  ⑥ `POST /api/dsh-plugin-manmanbuy/login/logout` 退出
 *
 *  纪律：每条都声明 `requestBody: 'buffered'`（缺省会落到宿主流式分支，GET 会直接 400）；
 *  HTTP 状态码只区分入参非法（400）与其余（200），成败看信封；响应头 no-store（返回里有元数据）。
 */
import type { Config } from './config.js'
import { saveSettings } from './store.js'
import type { Envelope } from './shared.js'
import { createToolHandlers, type SchedulerLike, type ToolDeps } from './tools.js'

export const ROUTE_PREFIX = '/api/dsh-plugin-manmanbuy'
const NO_STORE = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: NO_STORE })
}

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

export function registerManmanbuyRoutes(
  ctx: { inject: (deps: string[], cb: (cctx: unknown) => void) => void },
  cfg: Config,
  deps: ToolDeps,
): void {
  const handlers = createToolHandlers(deps, cfg)

  ctx.inject(['connection'], (cctxRaw: unknown) => {
    const cctx = cctxRaw as {
      effect: (fn: () => () => void, label?: string) => unknown
      connection?: { fetch?: { register?: (def: Record<string, unknown>) => unknown } }
    }
    const register = cctx.connection?.fetch?.register
    if (typeof register !== 'function') {
      console.warn('[dsh-plugin-manmanbuy] connection 服务不可用：/api 路由未注册，设置卡将无法取数')
      return
    }
    const reg = (def: Record<string, unknown>): void => {
      cctx.effect(() => {
        register.call(null, def)
        return () => {}
      }, 'manmanbuy: ' + String(def.path))
    }

    // ① 状态：不联网，只读本地状态
    reg({
      path: `${ROUTE_PREFIX}/status`,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async () => envResponse(await handlers.status({})),
    })

    // ② 设置：只写 proxy 与探针间隔（登录态走扫码，不再手填）
    reg({
      path: `${ROUTE_PREFIX}/settings`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request: Request) => {
        const body = await readJsonBody(request)
        if (body === null) return badRequest('请求体不是合法 JSON 对象')
        const hasProxy = Object.prototype.hasOwnProperty.call(body, 'proxy')
        const hasInterval = Object.prototype.hasOwnProperty.call(body, 'probeIntervalMin')
        if (!hasProxy && !hasInterval) return badRequest('请求体至少要带 proxy / probeIntervalMin 之一')
        let proxyNext = ''
        if (hasProxy) {
          if (typeof body.proxy !== 'string') return badRequest('proxy 须为字符串（空串 = 直连）')
          proxyNext = body.proxy.trim()
          if (proxyNext !== '') {
            try {
              const u = new URL(proxyNext)
              if (u.protocol !== 'http:' && u.protocol !== 'https:') return badRequest('proxy 只接受 http:// 或 https:// 地址')
            } catch {
              return badRequest('proxy 只接受 http:// 或 https:// 地址，空串 = 直连')
            }
          }
        }
        let intervalNext = 0
        if (hasInterval) {
          const n = Number(body.probeIntervalMin)
          if (!Number.isInteger(n) || (n !== 0 && (n < 10 || n > 10080))) {
            return badRequest('probeIntervalMin 须为 0（关闭）或 10–10080 的整数')
          }
          intervalNext = n
        }
        saveSettings(cfg, {
          ...(hasProxy ? { proxy: proxyNext } : {}),
          ...(hasInterval ? { probeIntervalMin: intervalNext } : {}),
        })
        deps.scheduler?.refresh()
        return envResponse(await handlers.status({}))
      },
    })

    // ③ 立即探测
    reg({
      path: `${ROUTE_PREFIX}/probe`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async () => {
        const probe = (await deps.scheduler?.probeNow('probe')) ?? { result: 'skipped', text: '探针未运行' }
        const text = typeof (probe as { text?: unknown }).text === 'string' ? (probe as { text: string }).text : ''
        return envResponse({ ok: true, status: 'ok', stage: '', count: 0, elapsed_ms: 0, text, data: probe })
      },
    })

    // ④ 出二维码
    reg({
      path: `${ROUTE_PREFIX}/login/start`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async () => envResponse(await handlers.login({ action: 'start' })),
    })

    // ⑤ 查扫码结果
    reg({
      path: `${ROUTE_PREFIX}/login/poll`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request: Request) => {
        const body = await readJsonBody(request)
        if (body === null) return badRequest('请求体不是合法 JSON 对象')
        const scene = typeof body.scene === 'string' ? body.scene : ''
        return envResponse(await handlers.login({ action: 'poll', scene }))
      },
    })

    // ⑥ 退出
    reg({
      path: `${ROUTE_PREFIX}/login/logout`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async () => envResponse(await handlers.login({ action: 'logout' })),
    })
  })
}

export type { SchedulerLike }
