#!/usr/bin/env node
/** 装机校验（契约 §14.4 V1–V10 + 任务书第 4 条「路由契约检查」）。
 *
 *  离线：没有宿主、没有网络、没有真实票。做法是
 *    ① 用 stub `ctx`（tools.register / inject / effect）真实 `import lib/index.js` 并调 `apply`；
 *    ② 客户端包走真宿主同一条加载路径（`window.__ModuleLoader__.load`）；
 *    ③ 路由不只看「注册了几条」，还用**假传输层**把三条路由真的调一遍：
 *       GET /status（离网）、GET /status?probe=1（不得出网）、POST /settings（四项一次写入）、
 *       POST /probe（死票 → HTTP 200 + 信封 stage=token_dead，绝不能被当成正常）。
 *
 *  临时数据目录：`DSH_HOME` 指向 mkdtemp，绝不碰真实数据目录与真实旧凭证（V6）。
 *
 *  用法：node scripts/verify-install.mjs
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const require = createRequire(join(REPO, 'package.json'))

const HOME_TMP = mkdtempSync(join(tmpdir(), 'mmb-verify-install-'))
process.env.DSH_HOME = HOME_TMP
const TMP_DIRS = [HOME_TMP]
function tmpDir(prefix) {
  const d = mkdtempSync(join(tmpdir(), prefix))
  TMP_DIRS.push(d)
  return d
}
function cleanup() {
  for (const d of TMP_DIRS) {
    try {
      rmSync(d, { recursive: true, force: true })
    } catch {
      /* 清不掉不影响结论 */
    }
  }
}
process.on('exit', cleanup)

// ------------------------------------------------------------------ 断言
const results = []
/** 两种写法都支持：check(id, name, ok, detail) 与 check('V8a 描述', ok, detail)。 */
function check(id, a, b, c) {
  let ok
  let detail = ''
  let name = ''
  if (typeof a === 'string') {
    name = a
    ok = b
    detail = c ?? ''
  } else {
    ok = a
    detail = b ?? ''
  }
  results.push({ id, ok: Boolean(ok) })
  const suffix = detail === '' || detail === undefined ? '' : ' — ' + String(detail)
  console.log(`[ ${ok ? 'PASS' : 'FAIL'} ] ${id}${name === '' ? '' : ' ' + name}${suffix}`)
}
function section(t) {
  console.log(`\n-- ${t} --`)
}

/** 夹具：死票形态 A（search/prom 族），与契约 §2.1 同形（restrict 在 data 与 result 两处）。 */
const FIXTURE_FORM_A = JSON.stringify({
  code: 7700,
  msg: '请登录',
  data: { restrict: true, restrictAction: 'requestLogin', rows: [] },
  result: { restrict: true, restrictAction: 'requestLogin' },
})
/** 夹具：死票形态 B（趋势族）code=0 + msg="token失效"。 */
const FIXTURE_FORM_B = JSON.stringify({ code: 0, msg: 'token失效', data: null })

const FAKE_TOKEN = 'FAKE_SESSION_0123456789'
const FAKE_DEV_ID = 'FAKE_DEV_0123456789'

function makeFakePost() {
  const calls = []
  const post = async (url, params, opts) => {
    calls.push({ url, params, proxy: opts?.proxy ?? '' })
    if (url.includes('/weixin/trendApp.ashx')) return { status: 200, text: FIXTURE_FORM_B }
    return { status: 200, text: FIXTURE_FORM_A }
  }
  return { post, calls }
}

// ------------------------------------------------------------------ V1/V2：stub 上下文 import lib/index.js
section('V1/V2 服务端入口与 5 个工具')
let plugin = null
try {
  plugin = await import(join(REPO, 'lib', 'index.js'))
} catch (e) {
  check('V1', 'import lib/index.js 成功', false, String(e && e.message))
}

function makeCtx(options = {}) {
  const tools = []
  const routeDefs = []
  const effects = []
  const injectDeps = []
  const fake = makeFakePost()
  const post = options.post ?? fake.post
  const cctx = {
    effect: (fn, label) => {
      const d = fn()
      return { kind: 'cctx-effect', label: String(label ?? ''), dispose: d }
    },
    connection: {
      fetch: {
        register: (def) => {
          routeDefs.push(def)
          return undefined
        },
      },
    },
  }
  const ctx = {
    tools: {
      register: (t) => {
        tools.push(t)
      },
    },
    inject: (deps, cb) => {
      injectDeps.push(deps)
      if (Array.isArray(deps) && deps.includes('connection')) cb(cctx)
    },
    effect: (fn, label) => {
      const dispose = fn()
      effects.push({ label: String(label ?? ''), dispose })
      return dispose
    },
  }
  return { ctx, tools, routeDefs, effects, injectDeps, fake, post }
}

let applyRun = null
if (plugin !== null) {
  check('V1a', "name === 'dsh-plugin-manmanbuy'", plugin.name === 'dsh-plugin-manmanbuy', String(plugin.name))
  const inject = Array.isArray(plugin.inject) ? plugin.inject : []
  check('V1b', "inject 含 'tools'", inject.includes('tools'), JSON.stringify(inject))
  check('V1c', 'Config 已导出（schemastery schema）', plugin.Config !== undefined && plugin.Config !== null, typeof plugin.Config)

  // ---- V6/V7：apply 全流程（关导入、探针间隔非 0 以便验证定时器清理）
  const applyDir = tmpDir('mmb-apply-')
  const run = makeCtx()
  applyRun = run
  const cfgApply = {
    dataDir: applyDir,
    importFromHermes: false,
    importSourcePath: '',
    probeIntervalMin: 360,
    timeoutMs: 20000,
    proxy: '',
  }
  // 计时器计数（V7）：包一层 setTimeout / clearTimeout
  const realSetTimeout = globalThis.setTimeout
  const realClearTimeout = globalThis.clearTimeout
  const created = new Set()
  const cleared = new Set()
  globalThis.setTimeout = (fn, ms, ...rest) => {
    const h = realSetTimeout(fn, ms, ...rest)
    created.add(h)
    return h
  }
  globalThis.clearTimeout = (h, ...rest) => {
    if (h !== null && h !== undefined) cleared.add(h)
    return realClearTimeout(h, ...rest)
  }
  let applyThrew = ''
  const disposed = []
  try {
    plugin.apply(run.ctx, cfgApply)
    // V7 的 dispose 必须在包装仍然生效时跑，否则 clearTimeout 计数不到
    for (const eff of run.effects) {
      if (eff.dispose && typeof eff.dispose.dispose === 'function') {
        eff.dispose.dispose()
        disposed.push(eff.label)
      } else if (typeof eff.dispose === 'function') {
        eff.dispose()
        disposed.push(eff.label)
      }
    }
  } catch (e) {
    applyThrew = e instanceof Error ? e.message : String(e)
  } finally {
    globalThis.setTimeout = realSetTimeout
    globalThis.clearTimeout = realClearTimeout
  }
  check('V6a apply 不抛错（临时数据目录 + importFromHermes:false）', applyThrew === '', applyThrew)

  const names = run.tools.map((t) => (t && typeof t.name === 'string' ? t.name : String(t))).sort()
  const expected = ['mmb_prom', 'mmb_search', 'mmb_status', 'mmb_token', 'mmb_trend']
  check('V2 stub tools.register 恰为 5 个工具（无多无少）', JSON.stringify(names) === JSON.stringify(expected), JSON.stringify(names))

  check(
    'V6b 临时数据目录里没有 token.txt（没去读真实旧凭证）',
    !existsSync(join(applyDir, 'token.txt')) && !existsSync(join(applyDir, 'dev_id.txt')),
    `dir=${applyDir}`,
  )
  check(
    'V6c 启动期装了探针定时器（effect 钩子，随插件卸载清理）',
    run.effects.length === 1 && run.effects[0].label === 'manmanbuy: probe',
    JSON.stringify(run.effects.map((e) => e.label)),
  )

  // V7：dispose 后定时器全清
  const leaked = [...created].filter((h) => !cleared.has(h))
  check(
    'V7 dispose 后探针定时器被清（创建过的 timer 全部 clearTimeout）',
    created.size >= 1 && leaked.length === 0,
    `effects=${JSON.stringify(run.effects.map((e) => e.label))} created=${created.size} cleared=${cleared.size} leaked=${leaked.length}`,
  )
}

// ------------------------------------------------------------------ V5：dataDir 落 $DSH_HOME/data/dsh-plugin-manmanbuy
section('V5 数据目录')
try {
  const store = await import(join(REPO, 'lib', 'store.js'))
  const got = store.dataDir(undefined)
  const want = join(HOME_TMP, 'data', 'dsh-plugin-manmanbuy')
  check('V5 dataDir() === $DSH_HOME/data/dsh-plugin-manmanbuy', got === want, `${got}`)
  const configured = store.dataDir('/tmp/custom-dir')
  check('V5b 显式 dataDir 优先', configured === '/tmp/custom-dir', configured)
} catch (e) {
  check('V5 dataDir() 可读', false, String(e && e.message))
}

// ------------------------------------------------------------------ V3/V10：客户端 = 恰好 1 张 plugins.bundle.config 设置卡
section('V3/V10 客户端设置卡（唯一 slot）')
try {
  const clientPath = join(REPO, 'lib', 'client.js')
  const src = readFileSync(clientPath, 'utf8')
  const marker = 'window.__ModuleLoader__.load('
  const markerCount = src.split(marker).length - 1
  check('V10 lib/client.js 以 __ModuleLoader__.load( 开头且只出现一次', src.trimStart().startsWith(marker) && markerCount === 1, `count=${markerCount}`)

  let def = null
  globalThis.window = { __ModuleLoader__: { load: (d) => { def = d } } }
  const mod = require(clientPath)
  check('V3a loader id === 包名', def !== null && def.id === 'dsh-plugin-manmanbuy', String(def?.id))
  const exports_ = def === null ? null : def.factory((id) => require(id))
  const inject = exports_ !== null && Array.isArray(exports_.inject) ? exports_.inject : []
  check('V3b 客户端 inject 恰为 [slots]', JSON.stringify(inject) === JSON.stringify(['slots']), JSON.stringify(inject))

  const injects = []
  const regs = []
  const ctx = {
    slots: {
      inject: (name, cb) => {
        injects.push(name)
        const cleanup = cb()
        return typeof cleanup === 'function' ? cleanup : () => {}
      },
      register: (decl, comp) => {
        regs.push({ decl, comp })
        return { dispose: () => {} }
      },
    },
  }
  let threw = ''
  try {
    exports_.apply(ctx)
  } catch (e) {
    threw = e instanceof Error ? e.message : String(e)
  }
  check('V3c slots.inject 恰 1 次、槽位名 plugins.bundle.config', threw === '' && injects.length === 1 && injects[0] === 'plugins.bundle.config', `throws=${threw} injects=${JSON.stringify(injects)}`)
  const reg = regs[0] ?? { decl: {} }
  const declKeys = Object.keys(reg.decl ?? {}).sort()
  check('V3d slots.register 恰 1 次', regs.length === 1, `regs=${regs.length}`)
  check(
    'V3e 声明深等于 { key: dsh-plugin-manmanbuy, name: plugins.bundle.config }（无多余键）',
    JSON.stringify(declKeys) === JSON.stringify(['key', 'name']) &&
      reg.decl.key === 'dsh-plugin-manmanbuy' &&
      reg.decl.name === 'plugins.bundle.config' &&
      typeof reg.comp === 'function',
    JSON.stringify(reg.decl),
  )
  const otherSlots = [...injects, ...regs.map((r) => r.decl?.name)].filter((n) => n !== 'plugins.bundle.config')
  check('V3f 没有第二个 slot / 侧栏页（sidebar.panellist / main 均不出现）', otherSlots.length === 0, JSON.stringify(otherSlots))
} catch (e) {
  check('V3 客户端包可加载', false, String(e && e.message))
}

// ------------------------------------------------------------------ V4：恰好 3 条路由 + 功能契约
section('V4 路由契约（恰好 3 条：GET /status、POST /settings、POST /probe）')
let routes = null
let fake = null
try {
  const routesMod = await import(join(REPO, 'lib', 'routes.js'))
  const v4dir = tmpDir('mmb-routes-')
  const f = makeFakePost()
  fake = f
  const stub = makeCtx({ post: f.post })
  const cfg4 = {
    dataDir: v4dir,
    importFromHermes: false,
    importSourcePath: '',
    probeIntervalMin: 30,
    timeoutMs: 20000,
    proxy: '',
  }
  routesMod.registerManmanbuyRoutes(stub.ctx, cfg4, {
    post: f.post,
    scheduler: { status: () => ({ interval_min: 30, next_at: null, last_check_at: null, result: null, elapsed_ms: null }), refresh: () => {} },
  })
  routes = { defs: stub.routeDefs, dir: v4dir, register: routesMod }
  void stub

  const paths = routes.defs.map((d) => String(d.path)).sort()
  const wantPaths = [
    '/api/dsh-plugin-manmanbuy/probe',
    '/api/dsh-plugin-manmanbuy/settings',
    '/api/dsh-plugin-manmanbuy/status',
  ]
  check('V4a 注册的路由恰为 status / settings / probe 三条', JSON.stringify(paths) === JSON.stringify(wantPaths), JSON.stringify(paths))
  check(
    'V4b 不得有 search / trend / prom 的页面代理路由',
    !routes.defs.some((d) => /\/(search|trend|prom)\b/.test(String(d.path))),
    JSON.stringify(routes.defs.map((d) => d.path)),
  )
  check('V4c 每条都声明 requestBody: buffered（GET 也不例外）', routes.defs.every((d) => d.requestBody === 'buffered'), JSON.stringify(routes.defs.map((d) => [d.path, d.requestBody])))
  const byName = (p) => routes.defs.find((d) => String(d.path).endsWith('/' + p))
  const statusDef = byName('status')
  const settingsDef = byName('settings')
  const probeDef = byName('probe')
  check(
    'V4d 方法与路径：GET /status、POST /settings、POST /probe',
    statusDef !== undefined &&
      Array.isArray(statusDef.methods) &&
      statusDef.methods.includes('GET') &&
      settingsDef !== undefined &&
      Array.isArray(settingsDef.methods) &&
      settingsDef.methods.includes('POST') &&
      probeDef !== undefined &&
      Array.isArray(probeDef.methods) &&
      probeDef.methods.includes('POST'),
    JSON.stringify({
      status: statusDef?.methods,
      settings: settingsDef?.methods,
      probe: probeDef?.methods,
    }),
  )
} catch (e) {
  check('V4 路由注册可执行', false, String(e && e.message))
}

if (routes !== null) {
  const call = async (spec, { method = 'GET', body } = {}) => {
    const [name, query = ''] = spec.split('?')
    const def = routes.defs.find((d) => String(d.path).endsWith('/' + name))
    if (def === undefined) throw new Error('缺少路由 ' + name)
    const init = { method }
    if (body !== undefined) {
      init.body = typeof body === 'string' ? body : JSON.stringify(body)
      init.headers = { 'Content-Type': 'application/json' }
    }
    const url = 'http://127.0.0.1' + String(def.path) + (query === '' ? '' : '?' + query)
    const res = await def.fetch(new Request(url, init))
    const text = await res.text()
    let json = null
    try {
      json = JSON.parse(text)
    } catch {
      json = null
    }
    return { status: res.status, json, text, headers: res.headers }
  }

  // ---- ① GET /status（离网）
  try {
    const r = await call('status')
    check('V4e GET /status → HTTP 200 + 信封', r.status === 200 && r.json !== null && typeof r.json === 'object', `HTTP ${r.status}`)
    check('V4f GET /status 不联网（U-12.3h）', fake.calls.length === 0, `上游调用 ${fake.calls.length} 次`)
    check('V4g GET /status 响应头带 Cache-Control: no-store', String(r.headers.get('cache-control') ?? '').includes('no-store'), String(r.headers.get('cache-control')))
    const data = r.json?.data ?? {}
    check('V4h 未配置票时 token.configured=false（不静默）', data.token?.configured === false, JSON.stringify(data.token ?? null))
  } catch (e) {
    check('V4e GET /status 可调用', false, String(e && e.message))
  }

  // ---- ①' GET /status?probe=1 不得出网（立即探测只走 ③）
  try {
    const before = fake.calls.length
    const r = await call('status?probe=1')
    check('V4i GET /status?probe=1 不触发探测（读状态与出网两件事）', r.status === 200 && fake.calls.length === before, `上游调用 ${fake.calls.length - before} 次`)
  } catch (e) {
    check('V4i GET /status?probe=1 可调用', false, String(e && e.message))
  }

  // ---- ② POST /settings：token + dev_id + proxy + 探针间隔一次写入
  try {
    const before = fake.calls.length
    const r = await call('settings', { method: 'POST', body: { token: FAKE_TOKEN, dev_id: FAKE_DEV_ID, proxy: '', probeIntervalMin: 30 } })
    check('V4j POST /settings → HTTP 200', r.status === 200 && r.json !== null, `HTTP ${r.status}`)
    check('V4k 响应里不含 token 明文（只写不打印）', !r.text.includes(FAKE_TOKEN) && !r.text.includes(FAKE_DEV_ID), '响应已检查')
    const tok = join(routes.dir, 'token.txt')
    const mode = existsSync(tok) ? (statSync(tok).mode & 0o777).toString(8) : '(none)'
    check('V4l token 落盘为 0600 普通文件', existsSync(tok) && mode === '600', `mode=${mode}`)
    const settingsFile = join(routes.dir, 'settings.json')
    let settings = null
    try {
      settings = JSON.parse(readFileSync(settingsFile, 'utf8'))
    } catch {
      settings = null
    }
    check(
      'V4m proxy 与 probeIntervalMin 一次写入 settings.json',
      settings !== null && settings.proxy === '' && settings.probeIntervalMin === 30,
      JSON.stringify(settings),
    )
    const probeCalls = fake.calls.length - before
    check('V4n 提交 token 后立刻探一枪（探针=最小搜索，恰 1 次）', probeCalls === 1, `上游调用 ${probeCalls} 次`)
    const probeResult = r.json?.data?.probe?.result ?? r.json?.data?.probe_now?.result ?? null
    check('V4o 死票下写入仍成功，但 probe.result=dead（不假装活票）', r.json?.status === 'ok' && probeResult === 'dead', `status=${String(r.json?.status)} probe.result=${String(probeResult)}`)
  } catch (e) {
    check('V4j POST /settings 可调用', false, String(e && e.message))
  }

  // ---- ①'' GET /status 现在必须自己报 dead
  try {
    const r = await call('status')
    const session = r.json?.data?.session ?? {}
    check('V4p 死票后 GET /status 报 dead 且带 code/restrictAction', session.result === 'dead' && (typeof session.code === 'number' || typeof session.restrict_action === 'string'), `session=${JSON.stringify(session)}`)
  } catch (e) {
    check('V4p GET /status 死票视图可调用', false, String(e && e.message))
  }

  // ---- ③ POST /probe：死票 → HTTP 200 + 信封 stage=token_dead，绝不能被判为正常
  try {
    const before = fake.calls.length
    const r = await call('probe', { method: 'POST', body: {} })
    check('V4q POST /probe → HTTP 200（请求本身成功了，失效体现在信封）', r.status === 200, `HTTP ${r.status}`)
    const env = r.json ?? {}
    check('V4r 死票信封 status=error + stage=token_dead', env.status === 'error' && env.stage === 'token_dead', `status=${String(env.status)} stage=${String(env.stage)}`)
    check('V4s 死票不得被判为正常（ok/status=ok/result=alive 均为 FAIL）', env.ok !== true && env.status !== 'ok', `ok=${String(env.ok)}`)
    const d = env.data ?? {}
    check('V4t 信封 data 带 result=dead 与 code/restrictAction', d.result === 'dead' && (d.code === 7700 || typeof d.restrict_action === 'string'), JSON.stringify({ result: d.result, code: d.code, restrict_action: d.restrict_action }))
    check('V4u POST /probe 真的打了一次上游（探针=最小搜索）', fake.calls.length - before === 1, `上游调用 ${fake.calls.length - before} 次`)
    check('V4v 探针打的是业务端点 search，不是杂项分发 index_json.ashx', fake.calls.every((c) => !c.url.includes('index_json.ashx')) && fake.calls.some((c) => c.url.includes('/japi/sprice/queryMiniPrograms')), JSON.stringify([...new Set(fake.calls.map((c) => c.url))]))
  } catch (e) {
    check('V4q POST /probe 可调用', false, String(e && e.message))
  }
}

// ------------------------------------------------------------------ V8/V9：包与配置面
section('V8/V9 包约定与零密钥配置面')
try {
  const pkg = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'))
  check('V8a name', pkg.name === 'dsh-plugin-manmanbuy', pkg.name)
  check('V8b engines.dsh 与 engines.node', typeof pkg.engines?.dsh === 'string' && typeof pkg.engines?.node === 'string', JSON.stringify(pkg.engines))
  check(
    'V8c dsh.capabilities',
    JSON.stringify(pkg.dsh?.capabilities) === JSON.stringify(['tools:register', 'network:egress', 'fs:read', 'fs:write']),
    JSON.stringify(pkg.dsh?.capabilities),
  )
  check('V8d dsh.client = { platform: web, inject: [slots] }', pkg.dsh?.client?.platform === 'web' && JSON.stringify(pkg.dsh?.client?.inject) === JSON.stringify(['slots']), JSON.stringify(pkg.dsh?.client))
  check('V8e files = [lib, cordis.patch.yml]', JSON.stringify(pkg.files) === JSON.stringify(['lib', 'cordis.patch.yml']), JSON.stringify(pkg.files))
  check(
    'V8f exports 含 . 与 ./client',
    typeof pkg.exports?.['.'] === 'object' && typeof pkg.exports?.['./client'] === 'object',
    JSON.stringify(Object.keys(pkg.exports ?? {})),
  )

  // V9：cordis.patch.yml 解析（结构固定，手写最小解析，不引第三方依赖）
  const yml = readFileSync(join(REPO, 'cordis.patch.yml'), 'utf8')
  const lines = yml.split(/\r?\n/)
  const idLine = lines.findIndex((l) => /^\s*-\s*id:\s*dsh-plugin-manmanbuy\s*$/.test(l))
  const cfgLine = lines.findIndex((l) => /^\s{6}config:\s*$/.test(l))
  const cfgKeys = []
  if (cfgLine !== -1) {
    for (let i = cfgLine + 1; i < lines.length; i++) {
      const l = lines[i]
      if (/^\s*#/.test(l) || l.trim() === '') continue
      const indent = l.length - l.trimStart().length
      if (indent <= 6) break
      const m = /^\s{8}([A-Za-z_][\w]*):/.exec(l)
      if (m !== null) cfgKeys.push(m[1])
    }
  }
  const wantKeys = [
    'searchBaseUrl',
    'historyBaseUrl',
    'miscBaseUrl',
    'timeoutMs',
    'dataDir',
    'proxy',
    'probeIntervalMin',
    'importFromHermes',
    'importSourcePath',
  ]
  check('V9a bundle patch 含 id: dsh-plugin-manmanbuy', idLine !== -1, `line=${idLine + 1}`)
  check('V9b config 的键恰为契约 §4 的 9 个', JSON.stringify([...cfgKeys].sort()) === JSON.stringify([...wantKeys].sort()), JSON.stringify(cfgKeys))
  const badKeys = cfgKeys.filter((k) => /token|session|secret|dev_id/i.test(k))
  check('V9c config 零密钥字段（没有 token/session/secret/dev_id 键）', badKeys.length === 0, JSON.stringify(badKeys))
} catch (e) {
  check('V8/V9 包与配置面可读', false, String(e && e.message))
}

// ------------------------------------------------------------------ 汇总
const failed = results.filter((r) => !r.ok)
const total = results.length
console.log(`\n== ${total - failed.length}/${total} 通过${failed.length === 0 ? '' : '；失败：' + failed.map((r) => r.id).join(', ')} ==`)
process.exit(failed.length === 0 ? 0 : 1)
