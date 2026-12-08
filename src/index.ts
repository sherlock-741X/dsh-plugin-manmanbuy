/** dsh-plugin-manmanbuy —— 慢慢买「历史价格查询」只读插件（纯 TS，node 内置能力，零运行时第三方依赖）。
 *
 *  网页通道版（2026-12 起，已替换微信小程序通道）：
 *  1. 登录：设置页/工具出微信扫码二维码，服务端直连，扫完拿一年期 cookie；
 *  2. 查询：先打开工具页取票据，再带签名调接口——路径与真人点击一致；
 *  3. 探针：定时打开一次工具页判断登录态是否仍然有效。
 *
 *  启动期不再做任何凭证导入；数据目录只放登录 cookie、状态、日志与页签设置。
 */
import type { Context } from '@deepseek-ai/cordis'

import { Config, liveConfig, type Config as ConfigType } from './config.js'
import { parseMsDate, parseSeries, stripJsonp } from './parse.js'
import { Scheduler, probeNow } from './probe.js'
import { registerManmanbuyRoutes } from './routes.js'
import { createToolHandlers, registerManmanbuyTools, summarize, type ToolDeps } from './tools.js'
import { loadWebSession, parseSetCookies, parseSearchRows, rotateTicket, signParams, webSessionPath } from './web.js'

export const name = 'dsh-plugin-manmanbuy'
export const inject = ['tools']
export { Config }

export function apply(ctx: Context, config: ConfigType = {} as ConfigType): void {
  const cfg = liveConfig(config)

  // 工具与路由共用一个 scheduler（探针计划），业务实现只有一份
  const scheduler = new Scheduler(cfg)
  const deps: ToolDeps = { scheduler }
  registerManmanbuyTools(ctx as unknown as { tools: { register: (t: unknown) => void } }, cfg, deps)
  registerManmanbuyRoutes(ctx as unknown as { inject: (d: string[], cb: (c: unknown) => void) => void }, cfg, deps)

  // 探针定时器随插件 effect 安装/卸载
  const c = ctx as unknown as { effect?: (fn: () => () => void, label?: string) => unknown }
  if (typeof c.effect === 'function') {
    c.effect(
      () => {
        scheduler.start()
        return () => scheduler.stop()
      },
      'manmanbuy: probe',
    )
  } else {
    scheduler.start()
  }
}

/** 离线烟测注入口：全部可注入、零网络。 */
export const __test = {
  stripJsonp,
  parseSeries,
  parseMsDate,
  summarize,
  handlers: (cfg: ConfigType, deps: ToolDeps) => createToolHandlers(deps, cfg),
  probeNow: (cfg: ConfigType) => probeNow(cfg),
  scheduler: (cfg: ConfigType) => new Scheduler(cfg),
  // 网页通道纯函数（可在离线测试里断言）
  signParams,
  rotateTicket,
  parseSetCookies,
  parseSearchRows,
  webSessionPath,
  loadWebSession,
}
