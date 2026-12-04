/** dsh-plugin-manmanbuy —— 慢慢买「历史价格查询」只读插件（纯 TS，node 内置能力，零运行时第三方依赖）。
 *
 *  三件事：
 *  1. 数据面：搜索 / 历史曲线 / 到手价 / 杂项分发四个端点（§6）；
 *  2. 会话票自持：首次从旧凭证一次性**只读**导入，之后只认数据目录里的 0600 普通文件（§8）；
 *  3. 真实业务端点探针：打最小搜索，票死如实报 dead（§9；禁用杂项分发端点假绿，见 endpoints.misc）。
 *
 *  启动期只做两件事：加固 token 文件（软链自愈）+ 评估一次导入。都不抛错、不阻断启动。
 */
import type { Context } from '@deepseek-ai/cordis'
import { Config, liveConfig, type Config as ConfigType } from './config.js'
import { createEndpoints } from './endpoints.js'
import { postForm, type Transport } from './http.js'
import { ensureLegacyImport, type ImportOutcome } from './legacy-import.js'
import { classifySession } from './session.js'
import { parseMsDate, parseSeries, stripJsonp } from './parse.js'
import { Scheduler, probeNow } from './probe.js'
import { registerManmanbuyRoutes } from './routes.js'
import { devIdPath, hardenFile, tokenPath } from './store.js'
import { createToolHandlers, registerManmanbuyTools, summarize, type SchedulerLike, type ToolDeps } from './tools.js'

export const name = 'dsh-plugin-manmanbuy'
export const inject = ['tools']
export { Config }

export interface ApplyOnceResult {
  hardened: { token: boolean; dev_id: boolean }
  import: ImportOutcome
}

/** 启动期的加固与一次性导入（`__test.applyOnce` 也走这一份，不写第二套）。 */
export function applyOnce(cfg: ConfigType): ApplyOnceResult {
  const token = hardenFile(tokenPath(cfg))
  const dev = hardenFile(devIdPath(cfg))
  if (token.migrated) console.warn('[dsh-plugin-manmanbuy] token.txt 原本是软链接，已复制成本地普通文件（0600）并删除软链接')
  if (dev.migrated) console.warn('[dsh-plugin-manmanbuy] dev_id.txt 原本是软链接，已复制成本地普通文件（0600）并删除软链接')
  const importOutcome = ensureLegacyImport(cfg)
  return { hardened: { token: token.migrated, dev_id: dev.migrated }, import: importOutcome }
}

export function apply(ctx: Context, config: ConfigType = {} as ConfigType): void {
  const cfg = liveConfig(config)

  // 1) 自愈 + 一次性只读导入（失败只落 state.import.result，不阻断启动）
  applyOnce(cfg)

  // 2) 工具与路由共用一个 scheduler（探针计划），业务实现也只有一份
  const scheduler = new Scheduler(cfg, { post: postForm })
  const deps: ToolDeps = { post: postForm, scheduler }
  registerManmanbuyTools(ctx as unknown as { tools: { register: (t: unknown) => void } }, cfg, deps)
  registerManmanbuyRoutes(ctx as unknown as { inject: (deps: string[], cb: (cctx: unknown) => void) => void }, cfg, deps)

  // 3) 探针定时器随插件 effect 安装/卸载（§9.2）
  const c = ctx as unknown as { effect?: (fn: () => () => void, label?: string) => unknown }
  if (typeof c.effect === 'function') {
    c.effect(() => {
      scheduler.start()
      return () => scheduler.stop()
    }, 'manmanbuy: probe')
  } else {
    scheduler.start()
  }
}

/**
 * 离线烟测注入口（契约 §14.1）。传输层可注入：`post` 换成假实现就全程零网络。
 */
export const __test = {
  stripJsonp,
  classifySession,
  parseSeries,
  parseMsDate,
  summarize,
  applyOnce,
  endpoints: (post: Transport, cfg: ConfigType, token: string, devId: string) =>
    createEndpoints(post, cfg, { token, devId }),
  tools: (post: Transport, cfg: ConfigType, scheduler?: SchedulerLike) => createToolHandlers(scheduler === undefined ? { post } : { post, scheduler }, cfg),
  probeNow: (post: Transport, cfg: ConfigType) => probeNow(cfg, { post }),
  postForm,
  createScheduler: (cfg: ConfigType, post: Transport) => new Scheduler(cfg, { post }),
}
