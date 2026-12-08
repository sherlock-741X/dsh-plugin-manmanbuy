#!/usr/bin/env node
/** 客户端离线自检：把构建产物当模块加载，验证「只有一张设置卡」与纯函数行为。
 *
 *  无宿主、无网络、不渲染（渲染需要宿主主题环境，交给真机复核）：
 *   ① stub `window.__ModuleLoader__.load` 取出模块导出；
 *   ② 假 slots 上下文调 apply：注册次数 / 声明 / 幂等 / 卸载后可重挂；
 *   ③ 纯函数单测；
 *   ④ 断言样式与文案里不出现任何会话票式的明文。
 *
 *  用法：node scripts/smoke-client.mjs
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const CLIENT = join(HERE, '..', 'lib', 'client.js')
const PANEL_ID = 'dsh-plugin-manmanbuy'
const SLOT = 'plugins.bundle.config'

let pass = 0
let fail = 0
function check(id, cond, detail = '') {
  if (cond) {
    pass++
    console.log(`[ PASS ] ${id}`)
  } else {
    fail++
    console.log(`[ FAIL ] ${id}${detail !== '' ? ` — ${detail}` : ''}`)
  }
}
function eq(id, a, b) {
  check(id, JSON.stringify(a) === JSON.stringify(b), `实际=${JSON.stringify(a)}`)
}

const reactStub = new Proxy(
  {},
  {
    get: (_t, k) => {
      if (k === '__esModule') return true
      if (k === 'default') return reactStub
      return () => ({})
    },
  },
)

let loaded = null
globalThis.window = {
  __ModuleLoader__: {
    load: (def) => {
      const factory = def.factory
      const mod = factory((name) => (name === 'react' || name === 'react/jsx-runtime' ? reactStub : {}))
      loaded = { id: def.id, exports: mod }
    },
  },
}

await import(CLIENT)
check('C1 客户端包已加载', loaded !== null && loaded.id === PANEL_ID, String(loaded?.id))
const ex = loaded.exports
check('C2 导出 apply / inject / MMB_CSS', typeof ex.apply === 'function' && Array.isArray(ex.inject) && typeof ex.MMB_CSS === 'string')
eq('C3 inject 只声明 slots', ex.inject, ['slots'])
check('C4 样式非空且含主题变量', ex.MMB_CSS.length > 2000 && ex.MMB_CSS.includes('--dsw-alias-'))

// ── 挂载语义：只注册一张卡、幂等、可卸载 ──
{
  let registerCount = 0
  let disposed = 0
  const ctx = {
    slots: {
      inject: (name, cb) => {
        eq('C5 inject 的槽位名正确', name, SLOT)
        globalThis.__cb = cb
        return () => {}
      },
      register: (decl) => {
        registerCount++
        eq('C6 注册声明 key', decl.key, PANEL_ID)
        eq('C7 注册声明 name', decl.name, SLOT)
        return { dispose: () => { disposed++ } }
      },
    },
  }
  ex.apply(ctx)
  const cleanup = globalThis.__cb()
  eq('C8 首次触发注册 1 次', registerCount, 1)
  globalThis.__cb()
  eq('C9 重复触发不重复注册', registerCount, 1)
  if (typeof cleanup === 'function') cleanup()
  eq('C10 卸载调用 dispose', disposed, 1)
  globalThis.__cb()
  eq('C11 卸载后可重挂', registerCount, 2)
}

// ── 纯函数 ──
{
  const t = ex.__test
  check('F1 导出纯函数集', typeof t.fmtLocal === 'function' && typeof t.whenText === 'function')
  eq('F2 非法时间原样返回', t.fmtLocal('not-a-date'), 'not-a-date')
  check('F3 空时间返回空串', t.fmtLocal(null) === '')
  eq('F4 alive → 有效', t.sessionLabel('alive'), '登录态有效')
  eq('F5 dead → 需重新登录', t.sessionLabel('dead'), '需要重新登录')
  check('F6 proxy 校验：空串可接受', t.proxyLooksOk('') === true)
  check('F7 proxy 校验：http 可接受', t.proxyLooksOk('http://127.0.0.1:7890') === true)
  check('F8 proxy 校验：socks 拒绝', t.proxyLooksOk('socks5://127.0.0.1:1080') === false)
}

// ── 明文纪律：构建产物里不能出现疑似会话票/token 的字面量 ──
{
  const src = readFileSync(CLIENT, 'utf-8')
  const suspicious = /(3rd_session|60014_mmmuser\s*=\s*["'][A-Za-z0-9]{16,}|session_3rd)/.exec(src)
  check('S1 产物不含小程序票字段', suspicious === null, String(suspicious?.[0] ?? ''))
  check('S2 产物不含硬编码 cookie 值', !/60014_mmmuser["']?\s*[:=]\s*["'][A-Za-z0-9_-]{20,}/.test(src))
}

console.log(`\n合计 ${String(pass + fail)} 条断言：PASS ${String(pass)}，FAIL ${String(fail)}`)
process.exitCode = fail === 0 ? 0 : 1
