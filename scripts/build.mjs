#!/usr/bin/env node
/** 构建：先编服务端（本插件 t4 的交付面），客户端页签存在时再编客户端。
 *
 *  为什么客户端是「存在才编」：页签（src/client.tsx、wrap-client.cjs、tsconfig.client.json）
 *  由另一条任务线交付；在它落地之前，`npm run build` 也必须能绿，不能因为缺一个文件就红。
 *  客户端三件套一旦齐备，这里自动把它编进 lib/client.js，无需改脚本。
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc')

function run(args, label) {
  const r = spawnSync(process.execPath, [tsc, ...args], { cwd: root, stdio: 'inherit' })
  if (r.status !== 0) {
    console.error(`[build] ${label} 失败（tsc 退出码 ${r.status ?? 'null'}）`)
    process.exit(r.status ?? 1)
  }
}

if (!existsSync(tsc)) {
  console.error('[build] 找不到本地 typescript（先跑 npm install）')
  process.exit(2)
}

run(['-p', 'tsconfig.json'], '服务端 tsc')

const hasClientTsx = existsSync(join(root, 'src', 'client.tsx'))
if (!hasClientTsx) {
  console.log('[build] 服务端已编译；未发现 src/client.tsx，跳过客户端（页签由 t5 交付）')
  process.exit(0)
}

if (existsSync(join(root, 'tsconfig.client.json'))) run(['-p', 'tsconfig.client.json'], '客户端 tsc')
else console.warn('[build] 有 src/client.tsx 但缺 tsconfig.client.json，跳过客户端编译')

const wrap = join(root, 'wrap-client.cjs')
if (existsSync(wrap)) {
  const r = spawnSync(process.execPath, [wrap], { cwd: root, stdio: 'inherit' })
  if (r.status !== 0) {
    console.error(`[build] wrap-client 失败（退出码 ${r.status ?? 'null'}）`)
    process.exit(r.status ?? 1)
  }
} else {
  console.warn('[build] 缺 wrap-client.cjs，lib/client.js 未包装')
}
console.log('[build] 完成')
