#!/usr/bin/env node
/** 在线烟测（契约 §14.3）：三条数据链路 + 死票三形态如实 SKIPPED。
 *
 *  纪律：
 *  - 票的生死是外部状态，不是插件缺陷：票死 → 打印 `SKIPPED(...)` 并 **exit 0**（L1），
 *    同时必须断言 `mmb_status` 自己报 dead（L2）——静默通过会掩盖问题，所以大字打印 + 断言。
 *  - 只读：票从真实数据目录读（只读、不打印），复制进 mkdtemp 临时目录（0600），退出即删。
 *    真实数据目录**没有票**时一律 SKIPPED(token_missing)（契约 v1.3 §14.3 / X-12）：
 *    脚本不读旧凭证文件，也不以 importFromHermes 间接触发导入。
 *  - 探针或工具返回 unknown / unexpected_response → 打印 UNDETERMINED 并 exit 1：
 *    形态不符预期既不是 SKIPPED，更不能当 alive 继续跑 L3。
 *  - 不打印任何票 / dev_id 明文（L6）：所有输出先过 `mask()`（已知密钥值 + 24 位以上连续字母数字串）。
 *  - 断言的三个 SKIPPED 形态（F-3）：
 *      form=A  搜索 code=7700（restrict=true 在 data/result）
 *      form=B  趋势 code=0 + msg="token失效"
 *      form=C  趋势 code=0 + msg="请先登录"（空票）
 *    A/B 用真实旧票观测；C 用空票直打趋势端点观测（插件自身在未配置时根本不发请求，
 *    所以 C 只能这样观测——输出里明确标注这是空票诊断）。
 *
 *  用法：node scripts/smoke-live.mjs [--keyword <词>] [--no-form-c] [--help]
 */
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const LIB = join(REPO, 'lib', 'index.js')

const argv = process.argv.slice(2)
if (argv.includes('--help') || argv.includes('-h')) {
  console.log('用法: node scripts/smoke-live.mjs [--keyword <词>] [--no-form-c]')
  console.log('  票死 → 打印 SKIPPED 并 exit 0；票活 → 跑 search/trend/prom 结构断言；网络错 → exit 1')
  process.exit(0)
}
function argOf(name, fallback) {
  const i = argv.indexOf(name)
  if (i === -1) return fallback
  const v = argv[i + 1]
  return typeof v === 'string' && !v.startsWith('--') ? v : fallback
}
const KEYWORD = argOf('--keyword', 'iPhone')
const FORM_C = !argv.includes('--no-form-c')

// ------------------------------------------------------------------ 输出卫生
const secrets = []
function mask(text) {
  let out = String(text)
  for (const s of secrets) if (typeof s === 'string' && s.length >= 4) out = out.split(s).join('***')
  // 契约 G-14.0e：任何输出里出现 24 位以上连续字母数字串即视为泄漏事故
  return out.replace(/[A-Za-z0-9_-]{24,}/g, '***')
}
const lines = []
function say(text = '') {
  const s = mask(text)
  lines.push(s)
  console.log(s)
}
let passCount = 0
let failCount = 0
function check(id, ok, detail = '') {
  if (ok) {
    passCount++
    say(`[ PASS ] ${id}${detail === '' ? '' : ' — ' + detail}`)
  } else {
    failCount++
    say(`[ FAIL ] ${id}${detail === '' ? '' : ' — ' + detail}`)
  }
  return ok
}
function warn(id, detail) {
  say(`[ WARN ] ${id} — ${detail}`)
}
function skipped(id, detail) {
  say(`[ SKIP ] ${id} — SKIPPED(${detail})`)
}

function statSig(p) {
  const s = statSync(p)
  return { size: s.size, mtimeMs: s.mtimeMs, mode: s.mode, ino: s.ino }
}
function sameSig(a, b) {
  return a !== null && b !== null && a.size === b.size && a.mtimeMs === b.mtimeMs && a.mode === b.mode && a.ino === b.ino
}
/** 目录快照：文件集合 + 每个文件的 size/mtime/ino（R-8：证明空票诊断零落盘）。 */
function snapshotDir(dir) {
  if (!existsSync(dir)) return { exists: false, files: [] }
  const files = readdirSync(dir).sort().map((f) => {
    const s = statSync(join(dir, f))
    return `${f}:${s.size}:${s.mtimeMs}:${s.ino}`
  })
  return { exists: true, files }
}
function sameDirSnapshot(a, b) {
  return a.exists === b.exists && JSON.stringify(a.files) === JSON.stringify(b.files)
}

const dshHome = process.env.DSH_HOME && process.env.DSH_HOME.length > 0 ? process.env.DSH_HOME : join(homedir(), '.dsh')
const realDataDir = join(dshHome, 'data', 'dsh-plugin-manmanbuy')

let tmpDataDir = null
const TMP_ROUTE_DIRS = []
function cleanup() {
  for (const d of TMP_ROUTE_DIRS) {
    try {
      rmSync(d, { recursive: true, force: true })
    } catch {
      /* 清不掉不影响结论 */
    }
  }
  if (tmpDataDir !== null) {
    try {
      rmSync(tmpDataDir, { recursive: true, force: true })
    } catch {
      /* 清不掉也不影响结论 */
    }
    tmpDataDir = null
  }
}
process.on('exit', cleanup)

function readOr(path) {
  try {
    return readFileSync(path, 'utf8').trim()
  } catch {
    return ''
  }
}

function errBrief(e) {
  if (e instanceof Error) {
    return {
      stage: typeof e.stage === 'string' ? e.stage : 'internal_error',
      text: e.message,
      detail: e.detail && typeof e.detail === 'object' ? e.detail : {},
    }
  }
  return { stage: 'internal_error', text: String(e), detail: {} }
}

function summarizeDead(where, e) {
  const d = e.detail ?? {}
  const parts = [`stage=${e.stage}`, `code=${String(d.code ?? 'null')}`, `form=${String(d.form ?? 'null')}`]
  if (Array.isArray(d.where) && d.where.length > 0) parts.push(`where=${d.where.join(',')}`)
  if (d.restrict_action) parts.push(`restrictAction=${d.restrict_action}`)
  if (d.error_code) parts.push(`error_code=${d.error_code}`)
  if (typeof d.endpoint === 'string') parts.push(`endpoint=${d.endpoint}`)
  const elapsed = typeof d.elapsed_ms === 'number' ? ` ${d.elapsed_ms}ms` : ''
  return `${where}: ${parts.join(' ')}${elapsed} — ${e.text}`
}

// ------------------------------------------------------------------ 主流程
say('== smoke:live（在线；票死 → SKIPPED + exit 0；票活 → 结构断言）==')
say(`仓库: ${REPO}`)
say(`模式: 数据目录=${realDataDir}${existsSync(join(realDataDir, 'token.txt')) ? '（已有票）' : '（无票）'}`)

if (!existsSync(LIB)) {
  say(`[ FAIL ] L0 找不到构建产物 ${LIB}：先跑 npm run build`)
  process.exit(1)
}

let plugin
try {
  plugin = await import(LIB)
} catch (e) {
  say(`[ FAIL ] L0 import lib/index.js 失败: ${String(e && e.message)}`)
  process.exit(1)
}
const T = plugin.__test
if (!T || typeof T.probeNow !== 'function' || typeof T.endpoints !== 'function' || typeof T.tools !== 'function') {
  say('[ FAIL ] L0 lib/index.js 没有 __test 注入口（probeNow / endpoints / tools）')
  process.exit(1)
}

// 1) 定位票：**真实数据目录只读**，真正跑在 mkdtemp 临时目录里（L6：不写任何真实文件）。
//    真实目录里有票 → 把票复制进临时目录（0600）；没有 → 走插件自己的只读导入（同宿主首次启动）。
const realToken = readOr(join(realDataDir, 'token.txt'))
const realDevId = readOr(join(realDataDir, 'dev_id.txt'))
const realDirSig = ['token.txt', 'dev_id.txt', 'state.json', 'engine.log']
  .map((f) => {
    const p = join(realDataDir, f)
    return [f, existsSync(p) ? statSig(p) : null]
  })
tmpDataDir = mkdtempSync(join(tmpdir(), 'mmb-smoke-live-'))
let dataDir = tmpDataDir
let token = ''
let devId = ''
if (realToken !== '' && realDevId !== '') {
  // 只读复制：真实数据目录一个字节都不写（L6）；权限仍按 0600 落地到临时目录。
  writeFileSync(join(tmpDataDir, 'token.txt'), realToken + '\n', { mode: 0o600 })
  writeFileSync(join(tmpDataDir, 'dev_id.txt'), realDevId + '\n', { mode: 0o600 })
  chmodSync(join(tmpDataDir, 'token.txt'), 0o600)
  chmodSync(join(tmpDataDir, 'dev_id.txt'), 0o600)
  token = realToken
  devId = realDevId
  secrets.push(token, devId)
  say(`[ INFO ] 真实数据目录已有票 → 只读复制进临时目录再跑（token ${token.length} 位 / dev_id ${devId.length} 位；值不打印）`)
} else {
  // 契约 v1.3 §14.3（R-4 终态）：真实数据目录无票 → 一律 SKIPPED(token_missing)，exit 0。
  // **不得**读旧凭证文件、**不得**以 importFromHermes 间接触发导入（X-12）：
  // 旧凭证只有插件启动期那一次导入有权读（§8.3），脚本没有这个权限。
  say('[ INFO ] 真实数据目录没有 token.txt / dev_id.txt：按契约 v1.3 不读旧凭证，直接 SKIPPED')
  skipped('L1', 'token_missing · 真实数据目录没有可用票')
  say('== 结论：SKIPPED(token_missing)，exit 0（外部状态，不是插件缺陷）==')
  process.exit(failCount === 0 ? 0 : 1)
}

// 1c) L6：真实数据目录全程零写入
check(
  'L0b 真实数据目录全程零写入（token/dev_id/state/engine.log 的 size+mtime+mode+ino 不变）',
  realDirSig.every(([f, sig]) => (sig === null ? !existsSync(join(realDataDir, f)) : sameSig(sig, statSig(join(realDataDir, f))))),
  realDirSig.map(([f, sig]) => `${f}:${sig === null ? '不存在' : '未变'}`).join(' '),
)

const cfg = {
  timeoutMs: 20000,
  dataDir,
  probeIntervalMin: 0, // 烟测不装定时器
  proxy: '',
  importFromHermes: false,
  importSourcePath: '',
}
const post = T.postForm

// 1b) 路由契约（只做注册面检查：不出网、不写盘；功能级断言在 verify:install 的 V4）
say('')
say('-- [0] 路由契约（恰好 3 条；只注册，不出网）--')
try {
  const routesMod = await import(join(REPO, 'lib', 'routes.js'))
  const defs = []
  let upstreamCalls = 0
  const routeDir = mkdtempSync(join(tmpdir(), 'mmb-smoke-live-routes-'))
  TMP_ROUTE_DIRS.push(routeDir)
  const stubCtx = {
    inject: (deps, cb) => {
      cb({
        effect: (fn) => {
          fn()
          return () => {}
        },
        connection: { fetch: { register: (d) => defs.push(d) } },
      })
    },
  }
  routesMod.registerManmanbuyRoutes(stubCtx, { ...cfg, dataDir: routeDir }, {
    post: async () => {
      upstreamCalls++
      return { status: 200, text: '{}' }
    },
    scheduler: { status: () => ({ interval_min: 0, next_at: null, last_check_at: null, result: null, elapsed_ms: null }), refresh: () => {} },
  })
  const paths = defs.map((d) => String(d.path)).sort()
  const want = [
    '/api/dsh-plugin-manmanbuy/probe',
    '/api/dsh-plugin-manmanbuy/settings',
    '/api/dsh-plugin-manmanbuy/status',
  ]
  check('L0r 路由恰为 GET /status、POST /settings、POST /probe 三条', JSON.stringify(paths) === JSON.stringify(want), JSON.stringify(paths))
  check(
    'L0r-2 没有 search / trend / prom 页面代理路由，且每条 requestBody=buffered',
    !defs.some((d) => /\/(search|trend|prom)\b/.test(String(d.path))) && defs.every((d) => d.requestBody === 'buffered'),
    JSON.stringify(defs.map((d) => [d.path, d.requestBody])),
  )
  const statusDef = defs.find((d) => String(d.path).endsWith('/status'))
  if (statusDef) {
    const res = await statusDef.fetch(new Request('http://127.0.0.1' + String(statusDef.path)))
    const body = await res.json().catch(() => null)
    check('L0r-3 GET /status 离网可读（不触发上游）', res.status === 200 && upstreamCalls === 0 && body !== null, `HTTP ${res.status} upstream=${upstreamCalls}`)
  }
} catch (e) {
  check('L0r 路由契约检查可执行', false, String(e && e.message))
}

// 2) 探一枪（= 一次最小搜索；契约 §9.1）
say('')
say('-- [1] 探针（最小搜索）--')
let probe
try {
  probe = await T.probeNow(post, cfg)
} catch (e) {
  const b = errBrief(e)
  say(`[ FAIL ] L0 探针本身抛错（不属于三态）: stage=${b.stage} ${b.text}`)
  process.exit(1)
}
say(`[ INFO ] 探针结果: ${probe.result} elapsed=${probe.elapsed_ms}ms${probe.stage ? ' stage=' + probe.stage : ''}`)

if (probe.result === 'skipped') {
  skipped('L1', 'token_missing · 探针跳过（没配置票）')
  say('== 结论：SKIPPED(token_missing)，exit 0 ==')
  process.exit(failCount === 0 ? 0 : 1)
}

if (probe.result === 'error') {
  say(`[ FAIL ] L0 网络/解析类错误 stage=${String(probe.stage)}：${probe.text}`)
  say('== 结论：ERROR（票的生死未知，不算 SKIPPED）exit 1 ==')
  process.exit(1)
}

// R-9：响应形态不符预期（合法 JSON 但不是搜索响应）——既不是 SKIPPED，更不是 alive。
// 必须在这里终止：落进「票活」分支继续跑 L3 会以 exit 0 通过，等于把不确定当成了有效。
if (probe.result === 'unknown') {
  say(`[ FAIL ] L0 探针无法判定（stage=${String(probe.stage)}）：${probe.text}`)
  say('== 结论：UNDETERMINED（响应形态不符预期；票的生死未知，不是 SKIPPED）exit 1 ==')
  process.exit(1)
}

if (probe.result === 'dead') {
  // ---- L1：票死 → SKIPPED + exit 0（三形态）
  const probeForm = probe.form ?? null
  if (probeForm === 'A') {
    skipped('L1', `code=${String(probe.code ?? 'null')} · form=A（search code=7700）`)
  } else {
    skipped('L1', `code=${String(probe.code ?? 'null')} · form=${String(probeForm)}（探针=最小搜索）`)
  }
  say(
    `        探针明细: result=dead code=${String(probe.code ?? 'null')} form=${String(probe.form ?? 'null')}` +
      `${Array.isArray(probe.where) && probe.where.length > 0 ? ' where=' + probe.where.join(',') : ''}` +
      `${probe.restrict_action ? ' restrictAction=' + probe.restrict_action : ''}` +
      `${probe.error_code ? ' error_code=' + probe.error_code : ''} elapsed=${probe.elapsed_ms}ms`,
  )

  // L2：mmb_status 必须自己报 dead（票死不得被当成正常）
  const handlers = T.tools(post, cfg)
  const st = await handlers.status({})
  const sd = st.data && typeof st.data === 'object' ? st.data : {}
  const session = sd.session && typeof sd.session === 'object' ? sd.session : {}
  check('L2 mmb_status 如实报 dead', session.result === 'dead', `data.session.result=${String(session.result)} stage=${String(st.stage)}`)
  check(
    'L2b 死票带可读的 restrictAction / code',
    (typeof session.restrict_action === 'string' && session.restrict_action !== '') || typeof session.code === 'number',
    `restrict_action=${String(session.restrict_action ?? 'null')} code=${String(session.code ?? 'null')}`,
  )
  check('L2c 死票不伪装成 ok 信封', st.status === 'ok' && session.result === 'dead', 'mmb_status 自身 ok，死体现在 data.session.result（契约 §10.6）')

  // ---- form=B：趋势端点用真实旧票 → code=0 + msg="token失效"
  say('')
  say('-- [1b] 趋势端点的死票形态（form=B）--')
  const epsLive = T.endpoints(post, cfg, token, devId)
  try {
    await epsLive.trend({ url: 'https://item.jd.com/100012043978.html' })
    check('L1b 趋势端点应报 token_dead', false, '趋势居然返回成功？票在两次调用之间被换过，重跑本脚本')
  } catch (e) {
    const b = errBrief(e)
    const form = b.detail.form ?? null
    if (b.stage === 'token_dead' && form === 'B') {
      skipped('L1b', 'form=B · trend code=0 msg="token失效"')
      say(`        ${summarizeDead('trend', b)}`)
      check('L1b-2 form=B 精确匹配「token失效」，不是普通业务错误', b.detail.code === 0, `code=${String(b.detail.code ?? 'null')}`)
    } else {
      check('L1b 趋势端点应报 token_dead', false, summarizeDead('trend', b))
    }
  }

  // ---- form=C：空票直打趋势端点 → code=0 + msg="请先登录"（空票诊断，不带任何真实票）
  if (FORM_C) {
    say('')
    say('-- [1c] 空票形态（form=C；空票诊断：不带任何真实票）--')
    // R-8：比对脚本**实际使用**的 cfg.dataDir（mkdtemp 临时目录）。
    // 真实数据目录本来就不写，比它等于又一条恒真断言；这里要证的是「空票诊断零落盘」。
    const dirBeforeC = snapshotDir(dataDir)
    const emptyCalls = []
    const postCounting = (url, params, opts) => {
      emptyCalls.push(String(url))
      return post(url, params, opts)
    }
    const epsEmpty = T.endpoints(postCounting, cfg, '', '')
    try {
      await epsEmpty.trend({ url: 'https://item.jd.com/100012043978.html' })
      check('L1c 空票趋势应报 token_dead', false, '空票趋势返回成功？无法解释')
    } catch (e) {
      const b = errBrief(e)
      const form = b.detail.form ?? null
      if (b.stage === 'token_dead' && form === 'C') {
        skipped('L1c', 'form=C · trend code=0 msg="请先登录"（空票）')
        say(`        ${summarizeDead('trend(空票)', b)}`)
        check('L1c-2 form=C 判定为 not_logged_in（与失效票区分）', b.detail.error_code === 'not_logged_in', `error_code=${String(b.detail.error_code ?? 'null')}`)
        const dirAfterC = snapshotDir(dataDir)
        check(
          'L1c-3 空票诊断零落盘（cfg.dataDir 文件集合与每个文件 size/mtime/ino 不变）',
          sameDirSnapshot(dirBeforeC, dirAfterC),
          `${JSON.stringify(dirBeforeC.files)} → ${JSON.stringify(dirAfterC.files)}`,
        )
        check('L1c-4 空票诊断恰 1 个请求', emptyCalls.length === 1, `requests=${emptyCalls.length}`)
      } else {
        check('L1c 空票趋势应报 token_dead', false, summarizeDead('trend(空票)', b))
      }
    }
  }

  // ---- 三条业务链路此时都不可断言结构（票死），但必须记录：插件不重试、不回落
  skipped('L3 search/trend/prom 结构断言', 'token_dead · 票活后重跑本脚本即恢复')
  say('')
  say(`== 结论：SKIPPED 票死（form=${String(probeForm)}），exit ${failCount === 0 ? 0 : 1} ==`)
  process.exit(failCount === 0 ? 0 : 1)
}

// ---- 票活：三条链路结构断言（L3；不断言具体价格数字或行数下限）
say('')
say('-- [2] search --')
const handlers = T.tools(post, cfg)
let firstRow = null
{
  const env = await handlers.search({ keyword: KEYWORD })
  // R-9：业务工具拿到「形态不符预期」时同样是 UNDETERMINED，不能继续跑 L3 然后 exit 0。
  if (env.stage === 'unexpected_response') {
    say(`[ FAIL ] L3a search 无法判定：${env.text}`)
    say('== 结论：UNDETERMINED（search 响应形态不符预期）exit 1 ==')
    process.exit(1)
  }
  const okStatus = env.status === 'ok' || env.status === 'empty'
  check('L3a search 信封 status ∈ {ok, empty}', okStatus, `status=${env.status} count=${env.count} stage=${env.stage}`)
  if (env.status === 'ok') {
    const rows = env.data && typeof env.data === 'object' && Array.isArray(env.data.rows) ? env.data.rows : []
    firstRow = rows[0] ?? null
    check(
      'L3b search 行里有价格字段且标了口径 list',
      firstRow !== null && firstRow.price !== undefined && firstRow.price_caliber === 'list',
      firstRow === null ? '没有行可查' : `price_caliber=${String(firstRow.price_caliber)}`,
    )
    check(
      'L3c search 行里带商品链接（趋势要用）',
      firstRow !== null && (typeof firstRow.url === 'string' && firstRow.url !== '' || typeof firstRow.prourl === 'string' && firstRow.prourl !== ''),
      firstRow === null ? '没有行可查' : 'ok',
    )
  } else {
    skipped('L3b/L3c search 行结构', `status=${env.status}（0 行是活票的证据，I7）`)
  }
  say(`        search text: ${env.text}`)
}

say('')
say('-- [3] trend --')
{
  const url = firstRow === null ? '' : String(firstRow.prourl || firstRow.url || '')
  if (url === '') {
    skipped('L3d trend', 'search 没有行，无链接可用（不构造假链接）')
  } else {
    const env = await handlers.trend({ url })
    if (env.status === 'error' && env.stage === 'not_found') {
      warn('L3d trend', `not_found（该商品未被慢慢买收录）— 不算失败（L5）`)
    } else if (env.status === 'error' && env.stage === 'token_dead') {
      say(`[ FAIL ] L3d trend 中途变成 token_dead：${env.text}`)
      failCount++
    } else if (env.status === 'ok') {
      const pts = env.data && Array.isArray(env.data.points) ? env.data.points : []
      check('L3d trend 点列非空且每点带 caliber', pts.length >= 1 && pts.every((p) => typeof p.caliber === 'string' && p.caliber !== ''), `${pts.length} 个点`)
      const summary = env.data && env.data.summary ? env.data.summary : null
      check(
        'L3e trend 五要素齐全（当前/最低/最高/趋势/服务端史低字段）',
        summary !== null && 'current' in summary && 'lowest' in summary && 'highest' in summary && 'trend_text' in summary && 'server_lowest' in summary,
        summary === null ? '没有 summary' : `point_count=${String(summary.point_count)}`,
      )
      check('L3f trend text 末尾附口径说明', typeof env.text === 'string' && env.text.includes('口径说明'), 'ok')
    } else {
      check('L3d trend 信封 status 合法', false, `status=${env.status} stage=${env.stage} — ${env.text}`)
    }
    say(`        trend text: ${env.text.slice(0, 200)}`)
  }
}

say('')
say('-- [4] prom --')
{
  if (firstRow === null) {
    skipped('L3g prom', 'search 没有行，无关键词位置可查')
  } else {
    const env = await handlers.prom({ keyword: KEYWORD, rank: 1 })
    if (env.status === 'ok') {
      const item = env.data && typeof env.data === 'object' ? env.data.item ?? null : null
      const fp = item && item.final_price ? item.final_price : null
      check('L3g prom 到手价带 caliber=final', fp !== null && fp.caliber === 'final', fp === null ? '没有 final_price' : `source=${String(fp.source ?? '')}`)
      check('L3h prom 挂牌价带 caliber=list', item !== null && item.list_price !== null && typeof item.list_price === 'object' && item.list_price.caliber === 'list', 'ok')
    } else if (env.status === 'empty') {
      skipped('L3g prom', `status=empty — ${env.text}`)
    } else {
      check('L3g prom 信封 status 合法', false, `status=${env.status} stage=${env.stage} — ${env.text.slice(0, 200)}`)
    }
    say(`        prom text: ${env.text.slice(0, 200)}`)
  }
}

say('')
say(`== 结论：票活，${passCount} 条通过 / ${failCount} 条失败，exit ${failCount === 0 ? 0 : 1} ==`)
process.exit(failCount === 0 ? 0 : 1)
