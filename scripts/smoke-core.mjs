#!/usr/bin/env node
/**
 * 离线核心烟测（契约 §14.1，A–J 组）。
 *
 * 三条铁律（G-14.0）：
 *  1. **不发任何外网请求**：一律注入假的 `post`。唯二的 socket 是回环地址上的假代理（C6）
 *     与本地假 HTTP 服务（不用到）。
 *  2. **不碰真实旧凭证与真实数据目录**：数据目录一律 mkdtemp；导入来源是临时目录里造的夹具。
 *  3. 夹具票是明显为假的短串（`FAKE_SESSION_*` / `FAKE_DEV_*`），且全程断言它们不出现在
 *     任何输出、state.json、engine.log 里。
 *
 * 断言的「必须报 dead」是真的打工具、真的走端点包装，不是直接调 classifySession 自证。
 */
import { createServer } from 'node:net'
import { createHash } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { __test, apply } from '../lib/index.js'
import { registerManmanbuyRoutes } from '../lib/routes.js'
import { MmbError } from '../lib/shared.js'
import { postHeaders } from '../lib/http.js'
import { PUBLIC_KEYS } from '../lib/params.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = mkdtempSync(join(tmpdir(), 'mmb-smoke-'))
const SRC_DIR = join(HERE, '..', 'src')
const FAKE_SESSION = 'FAKE_SESSION_0123456789'
const FAKE_DEV = 'FAKE_DEV_0123456789'
const FAKE_SESSION_2 = 'FAKE_SESSION_SECOND_98765'

// ---------------- 断言与输出 ----------------

let pass = 0
let fail = 0
const failures = []

function out(line) {
  process.stdout.write(line + '\n')
}

function check(id, cond, detail = '') {
  if (cond) {
    pass += 1
    out(`[ PASS ] ${id}`)
  } else {
    fail += 1
    failures.push(`${id} ${detail}`)
    out(`[ FAIL ] ${id}${detail === '' ? '' : ' — ' + detail}`)
  }
}

function section(title) {
  out(`\n—— ${title} ——`)
}

function eq(id, actual, expected) {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  check(id, a === e, `期望 ${e}，实际 ${a}`)
}

function safeJson(v) {
  try {
    const s = JSON.stringify(v)
    return s === undefined ? String(v) : s
  } catch {
    return String(v)
  }
}

function throwsStage(fn, stage) {
  try {
    fn()
    return false
  } catch (e) {
    return e instanceof MmbError && e.stage === stage
  }
}

// 控制台捕获（G14：插件的任何 console.* 都不得带票值）
const capturedConsole = []
for (const k of ['log', 'warn', 'error', 'info', 'debug']) {
  console[k] = (...args) => {
    capturedConsole.push(args.map((a) => (typeof a === 'string' ? a : safeJson(a))).join(' '))
  }
}

// 所有工具返回值都过这里，供 G14 统一查泄漏
const envelopes = []
async function call(promise) {
  const env = await promise
  envelopes.push(env)
  return env
}

// ---------------- 测试夹具 ----------------

let seq = 0
function newDir(tag = 'd') {
  const d = join(ROOT, `${tag}-${String(++seq).padStart(2, '0')}`)
  mkdirSync(d, { recursive: true })
  return d
}

function writeCreds(dir, session = FAKE_SESSION, dev = FAKE_DEV) {
  writeFileSync(join(dir, 'token.txt'), session + '\n', { mode: 0o600 })
  writeFileSync(join(dir, 'dev_id.txt'), dev + '\n', { mode: 0o600 })
}

function cfgOf(over = {}) {
  return {
    searchBaseUrl: 'https://search.example.invalid',
    historyBaseUrl: 'https://history.example.invalid',
    miscBaseUrl: 'https://misc.example.invalid',
    timeoutMs: 5000,
    dataDir: newDir('cfg'),
    proxy: '',
    probeIntervalMin: 0,
    // G-14.0c：离线脚本默认绝不允许读旧凭证
    importFromHermes: false,
    importSourcePath: '',
    ...over,
  }
}

function toolsIn(dir, post, over = {}) {
  const cfg = cfgOf({ dataDir: dir, ...over })
  return { cfg, h: __test.tools(post, cfg) }
}

/** 假 post：记录每次调用；handler 返回 {status,text} 或 Error（抛出）。 */
function makePost(handler) {
  const calls = []
  const post = async (url, params, opts) => {
    calls.push({ url, params, opts })
    const r = await handler(url, params, opts, calls)
    if (r instanceof Error) throw r
    return r
  }
  post.calls = calls
  return post
}

function res(obj, status = 200) {
  return { status, text: typeof obj === 'string' ? obj : JSON.stringify(obj) }
}

function stateOf(dir) {
  const p = join(dir, 'state.json')
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf-8')) : null
}

function logOf(dir) {
  const p = join(dir, 'engine.log')
  return existsSync(p) ? readFileSync(p, 'utf-8') : ''
}

function fmtLocal(ms) {
  const d = new Date(ms)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

// 契约 §2.1 形态 A 原文（实测响应样本，逐字照抄）
const FORM_A =
  '{"code":7700,"message":"请稍后再试!","requestId":null,"success":false,"resultObj":null,"data":{"restrict":true,"restrictAction":"requestLogin","restrictType":null,"restrictReason":null,"setTime":0,"sliderAuthUrl":null,"controls":null,"restrictDesc":null,"buttonDesc":null},"result":{"restrict":true,"restrictAction":"requestLogin","restrictType":null,"restrictReason":null,"setTime":0,"sliderAuthUrl":null,"controls":null,"restrictDesc":null,"buttonDesc":null}}'

const SEARCH_ROW = {
  id: 1001,
  title: 'Fake 固态硬盘 2TB',
  price: '499.00',
  mall: '京东',
  mallDisplayName: '京东自营',
  spbh: 'sp123',
  skuid: 998877,
  stteId: 'STTEID-FAKE-1',
  siteid: 4,
  url: 'https://item.jd.com/1.html',
  prourl: 'https://u.jd.com/abc',
  actprice: '459',
  promInfo: '满 400 减 40',
  priceTag: '补贴',
  acttype: '1',
}

const TREND_SINGLE = {
  title: 'Fake 商品',
  zk_scname: '京东',
  url: 'https://item.jd.com/1.html',
  spbh: 'sp123',
  jiagequshiyh:
    '[1700000000000,4999,"挂牌"],[1700086400000,4799,"到手"],[1700172800000,4599,"百亿补贴"],[1700259200000,4899,""]',
  lowerPriceyh: 4599,
  lowerDateyh: '/Date(1700172800000-0000)/',
  qushi: '下跌',
  currentPriceyhStatus: '近期低价',
}

async function main() {
  // ==================== A 组：JSONP 剥壳 ====================
  section('A 组：JSONP 剥壳')
  eq('A1', __test.stripJsonp('({"a":1})'), { a: 1 })
  eq('A2', __test.stripJsonp('  ( {"a":1} )  '), { a: 1 })
  eq('A3', __test.stripJsonp('{"status":"true","isHistoryLink":"false"}'), { status: 'true', isHistoryLink: 'false' })
  check('A4', throwsStage(() => __test.stripJsonp('(<html><body>err'), 'parse_error'), '应抛 parse_error')
  check('A5', throwsStage(() => __test.stripJsonp(''), 'parse_error'), '应抛 parse_error')
  check('A6', throwsStage(() => __test.stripJsonp('((1))'), 'parse_error'), '只剥一层，应抛 parse_error')
  {
    let masked = false
    let threw = false
    try {
      __test.stripJsonp(`not-json ${FAKE_SESSION}`, [FAKE_SESSION])
    } catch (e) {
      threw = true
      masked = e instanceof MmbError && e.stage === 'parse_error' && !e.message.includes(FAKE_SESSION)
    }
    check('A7 打码', threw && masked, 'parse_error 消息里不得含票值')
  }

  // ==================== B 组：会话失效识别 ====================
  section('B 组：会话失效识别（四位置 + 形态 B/C）')

  // B1：形态 A 原文，走 mmb_search
  {
    const dir = newDir('b1')
    writeCreds(dir)
    const post = makePost(() => res(FORM_A))
    const { h } = toolsIn(dir, post)
    const env = await call(h.search({ keyword: 'x' }))
    check('B1 stage', env.stage === 'token_dead', safeJson(env).slice(0, 200))
    check('B1 data.session', env.data?.session === 'dead')
    check('B1 data.code', env.data?.code === 7700, String(env.data?.code))
    check('B1 restrict_action', env.data?.restrict_action === 'requestLogin')
    check('B1 where', Array.isArray(env.data?.where) && env.data.where.includes('data') && env.data.where.includes('result'), safeJson(env.data?.where))
  }
  // B2：顶层 restrict（实测未复现，只作防御）
  {
    const dir = newDir('b2')
    writeCreds(dir)
    const post = makePost(() => res('{"code":7700,"restrict":true,"restrictAction":"requestLogin"}'))
    const { h } = toolsIn(dir, post)
    const env = await call(h.search({ keyword: 'x' }))
    check('B2 top-level restrict', env.stage === 'token_dead' && env.data?.where?.includes('root'))
  }
  // B3：只在 data
  {
    const dir = newDir('b3')
    writeCreds(dir)
    const post = makePost(() => res('{"code":0,"data":{"restrict":true,"restrictAction":"requestLogin"}}'))
    const { h } = toolsIn(dir, post)
    const env = await call(h.search({ keyword: 'x' }))
    eq('B3 where', env.data?.where, ['data'])
  }
  // B4：只在 result，且没有 restrictAction
  {
    const dir = newDir('b4')
    writeCreds(dir)
    const post = makePost(() => res('{"code":0,"result":{"restrict":true}}'))
    const { h } = toolsIn(dir, post)
    const env = await call(h.search({ keyword: 'x' }))
    check('B4 dead', env.stage === 'token_dead')
    check('B4 restrict_action null', env.data?.restrict_action === null)
  }
  // B4b：只在 resultObj（第三处嵌套位置）
  {
    const dir = newDir('b4b')
    writeCreds(dir)
    const post = makePost(() => res('{"code":0,"resultObj":{"restrict":true,"restrictAction":"sliderLogin"}}'))
    const { h } = toolsIn(dir, post)
    const env = await call(h.search({ keyword: 'x' }))
    eq('B4b resultObj 位置', env.data?.where, ['resultObj'])
    check('B4b restrict_action', env.stage === 'token_dead' && env.data?.restrict_action === 'sliderLogin')
  }
  // B5/B6/B7：趋势端点族（死票不返回 7700）
  {
    const dir = newDir('b5')
    writeCreds(dir)
    const post = makePost(() => res('{"code":0,"msg":"token失效","data":null}'))
    const { h } = toolsIn(dir, post)
    const env = await call(h.trend({ url: 'https://item.jd.com/1.html' }))
    check('B5 form B', env.stage === 'token_dead' && env.data?.form === 'B', safeJson(env).slice(0, 160))
    check('B5 code 0', env.data?.code === 0)
  }
  {
    const dir = newDir('b6')
    writeCreds(dir)
    const post = makePost(() => res('{"code":0,"msg":"请先登录","data":null}'))
    const { h } = toolsIn(dir, post)
    const env = await call(h.trend({ url: 'https://item.jd.com/1.html' }))
    check('B6 form C', env.stage === 'token_dead' && env.data?.form === 'C')
    check('B6 空票单独错误码', env.data?.error_code === 'not_logged_in', String(env.data?.error_code))
  }
  {
    const dir = newDir('b7')
    writeCreds(dir)
    const post = makePost(() => res('{"code":0,"msg":"链接失效","data":null}'))
    const { h } = toolsIn(dir, post)
    const env = await call(h.trend({ url: 'https://item.jd.com/1.html' }))
    check('B7 精确匹配', env.stage === 'api_error' && env.stage !== 'token_dead', String(env.stage))
  }
  // B8：普通业务错误不改会话状态
  {
    const dir = newDir('b8')
    writeCreds(dir)
    const post = makePost(() => res('{"code":500,"message":"系统异常","data":null}'))
    const { h } = toolsIn(dir, post)
    const env = await call(h.search({ keyword: 'x' }))
    check('B8 api_error', env.stage === 'api_error', String(env.stage))
    check('B8 状态不变', stateOf(dir)?.session?.result === 'unknown', safeJson(stateOf(dir)?.session))
  }

  // ==================== C 组：死票用例（必须报 dead） ====================
  section('C 组：死票用例（禁止假绿）')
  {
    const dir = newDir('c1')
    writeCreds(dir)
    const post = makePost(() => res(FORM_A))
    const { h } = toolsIn(dir, post)
    const s = await call(h.search({ keyword: 'x' }))
    const t = await call(h.trend({ url: 'https://item.jd.com/1.html' }))
    const p = await call(h.prom({ keyword: 'x' }))
    check('C1 search dead', s.stage === 'token_dead')
    check('C1 trend dead', t.stage === 'token_dead')
    check('C1 prom dead', p.stage === 'token_dead')

    const st = await call(h.status({}))
    check('C2 status 仍 ok', st.status === 'ok')
    check('C2 session dead', st.data?.session?.result === 'dead')
    check('C2 restrictAction 透出', st.data?.session?.restrict_action === 'requestLogin', safeJson(st.data?.session))

    const ck = await call(h.token({ action: 'check' }))
    check('C3 check dead', ck.status === 'error' && ck.stage === 'token_dead')
  }
  // C4/C5：假绿守卫 —— 探针绝不能落到 index_json.ashx
  {
    const dir = newDir('c4')
    writeCreds(dir)
    const post = makePost((url) => {
      if (url.includes('index_json.ashx')) return res('{"status":"true","isHistoryLink":"true"}')
      return res(FORM_A)
    })
    const { h } = toolsIn(dir, post)
    const env = await call(h.token({ action: 'check' }))
    check('C4 探针报 dead', env.stage === 'token_dead')
    check('C4 未打 index_json', !post.calls.some((c) => c.url.includes('index_json.ashx')), safeJson(post.calls.map((c) => c.url)))
    check('C4 恰 1 次 queryMiniPrograms', post.calls.filter((c) => c.url.includes('queryMiniPrograms')).length === 1, safeJson(post.calls.map((c) => c.url)))
    const before = post.calls.length
    const env2 = await call(h.token({ action: 'check' }))
    check('C5 再探仍 dead', env2.stage === 'token_dead' && post.calls.length === before + 1)
  }
  // C6：真传输层 + 本地假代理（对 CONNECT 一律 403）——证明走了代理、没有悄悄直连
  {
    let connects = 0
    const server = createServer((socket) => {
      socket.on('error', () => {})
      socket.once('data', () => {
        connects += 1
        socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n')
      })
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const port = server.address().port
    try {
      const dir = newDir('c6')
      writeCreds(dir)
      const cfg = cfgOf({ dataDir: dir, proxy: `http://127.0.0.1:${String(port)}`, timeoutMs: 4000 })
      const h = __test.tools(__test.postForm, cfg)
      const env = await call(h.search({ keyword: 'x' }))
      check('C6 network_error', env.stage === 'network_error', `${String(env.stage)} ${env.text}`)
      check('C6 detail.proxy=true', env.data?.detail?.proxy === true, safeJson(env.data))
      check('C6 不是 token_dead/parse_error', env.stage !== 'token_dead' && env.stage !== 'parse_error')
      check('C6 假代理恰好 1 个 CONNECT', connects === 1, String(connects))
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
  }

  // ==================== D 组：序列解析与五要素 ====================
  section('D 组：序列解析与五要素')
  const D1_RAW = '[1700000000000,10,"a"],[1700086400000,5,"补贴"],[1700172800000,20,]'
  {
    const { points, warnings } = __test.parseSeries(D1_RAW)
    check('D1 3 点', points.length === 3, String(points.length))
    check('D1 ts 数字', typeof points[0].ts === 'number')
    check('D1 price 数字', typeof points[1].price === 'number')
    check('D1 label 原样', points[1].label === '补贴')
    check('D1 无 warnings', warnings.length === 0, safeJson(warnings))
  }
  for (const [i, v] of ['', ',', null].entries()) {
    const r = __test.parseSeries(v)
    check(`D2-${String(i + 1)} 空输入 → []`, Array.isArray(r.points) && r.points.length === 0)
  }
  {
    const r = __test.parseSeries('not json')
    check('D3 乱码 → [] + warning', r.points.length === 0 && r.warnings.includes('series_parse_error'), safeJson(r))
  }
  {
    const sum = __test.summarize({ jiagequshiyh: D1_RAW })
    check('D4 current=20', sum.current?.price === 20, safeJson(sum.current))
    check('D4 lowest=5', sum.lowest?.price === 5)
    check('D4 highest=20', sum.highest?.price === 20)
    check('D4 lowest_date 格式', /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(String(sum.lowest_date)), String(sum.lowest_date))
    check('D4 每个价格都有口径', sum.current?.caliber !== undefined && sum.lowest?.caliber !== undefined && sum.highest?.caliber !== undefined)
  }
  {
    const pts = Array.from({ length: 10 }, (_, i) => [1700000000000 + i * 86400000, 4000 + i * 10, ''])
    pts[3][1] = 9999
    const raw = pts.map((p) => JSON.stringify(p)).join(',')
    const sum = __test.summarize({ jiagequshiyh: raw })
    check('D5 不清洗尖峰', sum.highest?.price === 9999, String(sum.highest?.price))
    check('D5 不丢点', sum.point_count === 10, String(sum.point_count))
  }
  {
    const ms = 1762971040000
    check('D6 /Date()/ 解析', __test.parseMsDate(`/Date(${String(ms)}-0000)/`) === fmtLocal(ms), __test.parseMsDate(`/Date(${String(ms)}-0000)/`))
    check('D6 解析不了原样返回', __test.parseMsDate('不是日期') === '不是日期')
  }
  {
    const dir = newDir('d7')
    writeCreds(dir)
    const post = makePost(() => res({ code: 1, data: { single: TREND_SINGLE } }))
    const { h } = toolsIn(dir, post)
    const env = await call(h.trend({ url: TREND_SINGLE.url }))
    check('D7 status ok', env.status === 'ok', safeJson(env).slice(0, 160))
    const pts = env.data?.points ?? []
    check('D7 每点有 caliber', pts.length === 4 && pts.every((p) => typeof p.caliber === 'string'), safeJson(pts))
    check('D7 补贴点 → subsidy', pts.some((p) => p.label.includes('补贴') && p.caliber === 'subsidy'))
    const minPoint = pts.reduce((a, b) => (b.price < a.price ? b : a), pts[0])
    check('D7 summary.lowest.caliber 对齐最低点', env.data?.summary?.lowest?.caliber === minPoint.caliber, `${String(env.data?.summary?.lowest?.caliber)} vs ${String(minPoint.caliber)}`)
    check('D7 text 含口径说明', typeof env.text === 'string' && env.text.includes('口径说明'))
    check('D7 五要素齐', env.data?.summary?.current?.price !== undefined && env.data?.summary?.highest?.price !== undefined)
  }
  {
    const dir = newDir('d8')
    writeCreds(dir)
    const post = makePost(() => res({ code: 1, data: {} }))
    const { h } = toolsIn(dir, post)
    const env = await call(h.trend({ url: 'https://item.jd.com/1.html' }))
    check('D8 not_found', env.status === 'error' && env.stage === 'not_found', String(env.stage))
    check('D8 只发 1 个请求（不重试）', post.calls.length === 1, String(post.calls.length))
  }
  {
    const dir = newDir('d9')
    writeCreds(dir)
    const post = makePost(() => res({ code: 1, data: { single: { ...TREND_SINGLE, jiagequshiyh: '乱码不是序列' } } }))
    const { h } = toolsIn(dir, post)
    const env = await call(h.trend({ url: TREND_SINGLE.url }))
    check('D9 有商品无曲线仍 ok', env.status === 'ok', String(env.status))
    check('D9 points 为空', Array.isArray(env.data?.points) && env.data.points.length === 0)
    eq('D9 warnings', env.data?.warnings, ['series_parse_error'])
  }

  // ==================== E 组：到手价映射 ====================
  section('E 组：到手价映射（两步 + 改名 + stteId）')
  const promPost = (promBody) =>
    makePost((url) => {
      if (url.includes('prom2MiniPrograms')) return res(promBody)
      return res({ searchData: [SEARCH_ROW] })
    })
  {
    const dir = newDir('e1')
    writeCreds(dir)
    const post = promPost({ code: 1000, obj: { zkTitleDesc: { price: '429' }, thirdPartyCurrentPrice: '435', priceTrendTag: '近期低价' } })
    const { h } = toolsIn(dir, post)
    const env = await call(h.prom({ keyword: '固态硬盘' }))
    check('E1 共 2 个请求', post.calls.length === 2, String(post.calls.length))
    const pi = JSON.parse(post.calls[1].params.productInfos)[0]
    check('E1 currentPrice=price', pi.currentPrice === SEARCH_ROW.price, safeJson(pi.currentPrice))
    check('E1 prominfo=promInfo', pi.prominfo === SEARCH_ROW.promInfo, safeJson(pi.prominfo))
    check('E1 无 price 键', !('price' in pi))
    check('E1 无 promInfo 键', !('promInfo' in pi))
    check('E1 stteId 必带', pi.stteId === SEARCH_ROW.stteId, safeJson(pi.stteId))
    check('E1 scid 来自 siteid', pi.scid === '4', safeJson(pi.scid))
    check('E2 final 口径', env.data?.item?.final_price?.caliber === 'final')
    check('E2 final 来源 zkTitleDesc', env.data?.item?.final_price?.source === 'zkTitleDesc')
    check('E2 list 口径', env.data?.item?.list_price?.caliber === 'list')
    check('E1 返回 raw_obj', env.data?.raw_obj !== undefined)
  }
  {
    const dir = newDir('e3')
    writeCreds(dir)
    const post = promPost({ code: 1000, obj: { thirdPartyCurrentPrice: '435' } })
    const { h } = toolsIn(dir, post)
    const env = await call(h.prom({ keyword: 'x' }))
    check('E3 回落 thirdPartyCurrentPrice', env.data?.item?.final_price?.source === 'thirdPartyCurrentPrice')
    check('E3 回落时口径 unknown', env.data?.item?.final_price?.caliber === 'unknown', String(env.data?.item?.final_price?.caliber))
  }
  {
    const dir = newDir('e4')
    writeCreds(dir)
    const post = promPost({ code: 500, message: '限流' })
    const { h } = toolsIn(dir, post)
    const env = await call(h.prom({ keyword: 'x' }))
    check('E4 api_error', env.stage === 'api_error', String(env.stage))
    const p = post.calls[1].params
    check('E4 callScene', p.callScene === 'search_price_list')
    check('E4 10 个公共参数齐', PUBLIC_KEYS.every((k) => k in p), safeJson(PUBLIC_KEYS.filter((k) => !(k in p))))
  }
  {
    const dir = newDir('e5')
    writeCreds(dir)
    const post = makePost(() => res({ searchData: [] }))
    const { h } = toolsIn(dir, post)
    const env = await call(h.prom({ keyword: '不存在' }))
    check('E5 empty', env.status === 'empty', String(env.status))
    check('E5 只发 1 个请求', post.calls.length === 1, String(post.calls.length))
  }

  // ==================== F 组：公共参数与请求形态 ====================
  section('F 组：公共参数与请求形态')
  {
    const dir = newDir('f1')
    writeCreds(dir)
    const post = makePost(() => res({ searchData: [] }))
    const { h } = toolsIn(dir, post)
    await call(h.search({ keyword: 'x' }))
    const p = post.calls[0].params
    const keys = Object.keys(p)
    check('F1 公共键恰好 10 个', PUBLIC_KEYS.every((k) => keys.includes(k)) && keys.length === PUBLIC_KEYS.length + 4, safeJson(keys))
    check('F2 t===sign 且 13 位', p.t === p.sign && /^\d{13}$/.test(p.t), `${String(p.t)} / ${String(p.sign)}`)
    check('F3 票与 dev 透传', p['3rd_session'] === FAKE_SESSION && p.c_mmbDevId === FAKE_DEV)
    check('F4 固定取值', p.v === '2' && p.c_from === 'wx_trend' && p.c_app === 'lsj_mini' && p.lsjyhm === '' && p.jsoncallback === '?', safeJson({ v: p.v, c_from: p.c_from, c_app: p.c_app, lsjyhm: p.lsjyhm, jsoncallback: p.jsoncallback }))
  }
  {
    const hd = postHeaders()
    check('F5 Content-Type 表单', String(hd['Content-Type']).includes('application/x-www-form-urlencoded'))
    check('F5 UA 是微信小程序', String(hd['User-Agent']).includes('MicroMessenger'))
    check('F5 Referer', String(hd.Referer).includes('servicewechat.com'))
  }
  {
    const dir = newDir('f6')
    writeCreds(dir)
    const post = makePost(() => res({ searchData: [], code: 1, data: { single: TREND_SINGLE }, status: 'true' }))
    const cfg = cfgOf({ dataDir: dir, searchBaseUrl: 'https://search.example.invalid/', historyBaseUrl: 'https://history.example.invalid/', miscBaseUrl: 'https://misc.example.invalid/' })
    const eps = __test.endpoints(post, cfg, FAKE_SESSION, FAKE_DEV)
    await eps.search({ keyword: 'x' })
    await eps.trend({ url: 'https://item.jd.com/1.html' })
    await eps.misc('getTrendTopNum', { x: '1' })
    const urls = post.calls.map((c) => c.url)
    check('F6 search URL', urls[0] === 'https://search.example.invalid/japi/sprice/queryMiniPrograms', urls[0])
    check('F6 trend URL', urls[1] === 'https://history.example.invalid/weixin/trendApp.ashx', urls[1])
    check('F6 misc URL', urls[2] === 'https://misc.example.invalid/index_json.ashx', urls[2])
    check('F6 无 undefined / 双斜杠', urls.every((u) => !u.includes('undefined') && !u.includes('.invalid//')), safeJson(urls))
  }

  // ==================== G 组：token 导入与存储 ====================
  section('G 组：token 导入与存储（0600 普通文件 + 一次性）')
  const KNOWN_MTIME = Date.UTC(2026, 10, 7, 4, 7, 0)
  function writeSource(dir, payload, mtimeMs = KNOWN_MTIME) {
    const p = join(dir, 'legacy-credential.json')
    writeFileSync(p, typeof payload === 'string' ? payload : JSON.stringify(payload), { mode: 0o600 })
    utimesSync(p, mtimeMs / 1000, mtimeMs / 1000)
    return p
  }
  {
    const dir = newDir('g1')
    const srcDir = newDir('g1-src')
    const src = writeSource(srcDir, { session: FAKE_SESSION, dev_id: FAKE_DEV })
    const cfg = cfgOf({ dataDir: dir, importFromHermes: true, importSourcePath: src })
    const r = __test.applyOnce(cfg)
    check('G1 import ok', r.import.result === 'ok', safeJson(r))
    const tp = join(dir, 'token.txt')
    const dp = join(dir, 'dev_id.txt')
    check('G1 token.txt 普通文件', lstatSync(tp).isFile() && !lstatSync(tp).isSymbolicLink())
    check('G1 dev_id.txt 普通文件', lstatSync(dp).isFile() && !lstatSync(dp).isSymbolicLink())
    check('G1 token 0600', (statSync(tp).mode & 0o777) === 0o600, (statSync(tp).mode & 0o777).toString(8))
    check('G1 token 内容', readFileSync(tp, 'utf-8') === FAKE_SESSION + '\n')
    check('G1 dev_id 分开存', readFileSync(dp, 'utf-8') === FAKE_DEV + '\n')
    check('G1 mtime 继承', Math.abs(statSync(tp).mtimeMs - KNOWN_MTIME) <= 2000, String(statSync(tp).mtimeMs - KNOWN_MTIME))
    check('G1 state.import.result', stateOf(dir)?.import?.result === 'ok')
    const attempted = stateOf(dir)?.import?.attempted_at

    // G2：换来源、再跑一遍 —— 一次性
    writeSource(srcDir, { session: FAKE_SESSION_2, dev_id: FAKE_DEV }, KNOWN_MTIME + 86400000)
    __test.applyOnce(cfg)
    check('G2 token 不变', readFileSync(tp, 'utf-8') === FAKE_SESSION + '\n')
    check('G2 attempted_at 不变', stateOf(dir)?.import?.attempted_at === attempted)

    // G3：删来源、再跑 —— 不抛错
    rmSync(src, { force: true })
    let threw = false
    try {
      __test.applyOnce(cfg)
    } catch {
      threw = true
    }
    check('G3 来源删掉不抛错', threw === false)
    check('G3 token 仍不变', readFileSync(tp, 'utf-8') === FAKE_SESSION + '\n')
  }
  {
    // G10（严格）：重造夹具，前后取哈希/权限/mtime
    const dir = newDir('g10')
    const srcDir = newDir('g10-src')
    const src = writeSource(srcDir, { session: FAKE_SESSION, dev_id: FAKE_DEV })
    const before = hashOf(src)
    __test.applyOnce(cfgOf({ dataDir: dir, importFromHermes: true, importSourcePath: src }))
    check('G10 来源内容未变', before.hash === hashOf(src).hash)
    check('G10 来源权限未变', before.mode === hashOf(src).mode)
    check('G10 来源 mtime 未变', before.mtimeMs === hashOf(src).mtimeMs)
  }
  {
    // G4：来源不存在
    const dir = newDir('g4')
    const cfg = cfgOf({ dataDir: dir, importFromHermes: true, importSourcePath: join(newDir('g4-missing'), 'nope.json') })
    const r = __test.applyOnce(cfg)
    check('G4 source_missing', r.import.result === 'source_missing', safeJson(r.import))
    check('G4 无 token.txt', !existsSync(join(dir, 'token.txt')))
    const st = await call(__test.tools(makePost(() => res({})), cfg).status({}))
    check('G4 status token 未配置', st.data?.token?.configured === false)
  }
  {
    // G5：来源乱码
    const dir = newDir('g5')
    const src = writeSource(newDir('g5-src'), 'not-json{{{')
    const r = __test.applyOnce(cfgOf({ dataDir: dir, importFromHermes: true, importSourcePath: src }))
    check('G5 parse_error', r.import.result === 'parse_error', safeJson(r.import))
    check('G5 无 token.txt', !existsSync(join(dir, 'token.txt')))
  }
  {
    // G6：来源缺 dev_id —— 两者缺一不导入
    const dir = newDir('g6')
    const src = writeSource(newDir('g6-src'), { session: FAKE_SESSION })
    const r = __test.applyOnce(cfgOf({ dataDir: dir, importFromHermes: true, importSourcePath: src }))
    check('G6 field_missing', r.import.result === 'field_missing', safeJson(r.import))
    check('G6 无 token.txt', !existsSync(join(dir, 'token.txt')))
  }
  {
    // G7：token.txt 已存在 → 不导入，也不写 attempted_at
    const dir = newDir('g7')
    writeFileSync(join(dir, 'token.txt'), 'existing-content\n', { mode: 0o600 })
    const src = writeSource(newDir('g7-src'), { session: FAKE_SESSION, dev_id: FAKE_DEV })
    const r = __test.applyOnce(cfgOf({ dataDir: dir, importFromHermes: true, importSourcePath: src }))
    check('G7 不导入', r.import.evaluated === false, safeJson(r.import))
    check('G7 attempted_at 为空', stateOf(dir)?.import?.attempted_at === undefined)
    check('G7 token 未被覆盖', readFileSync(join(dir, 'token.txt'), 'utf-8') === 'existing-content\n')
  }
  {
    // G8：importFromHermes:false
    const dir = newDir('g8')
    const src = writeSource(newDir('g8-src'), { session: FAKE_SESSION, dev_id: FAKE_DEV })
    const r = __test.applyOnce(cfgOf({ dataDir: dir, importFromHermes: false, importSourcePath: src }))
    check('G8 不导入', r.import.evaluated === false && r.import.result === 'disabled', safeJson(r.import))
    check('G8 attempted_at 为空', stateOf(dir)?.import?.attempted_at === undefined)
  }
  {
    // G9：token.txt 是软链 → 收敛成普通文件 0600
    const dir = newDir('g9')
    const extDir = newDir('g9-ext')
    const ext = join(extDir, 'outside-token.txt')
    writeFileSync(ext, FAKE_SESSION + '\n', { mode: 0o600 })
    symlinkSync(ext, join(dir, 'token.txt'))
    const r = __test.applyOnce(cfgOf({ dataDir: dir, importFromHermes: false }))
    const tp = join(dir, 'token.txt')
    check('G9 已迁移', r.hardened.token === true, safeJson(r))
    check('G9 非软链', !lstatSync(tp).isSymbolicLink() && lstatSync(tp).isFile())
    check('G9 内容取自链接目标', readFileSync(tp, 'utf-8') === FAKE_SESSION + '\n')
    check('G9 权限 0600', (statSync(tp).mode & 0o777) === 0o600)
  }
  {
    // G11–G13：mmb_token set
    const dir = newDir('g11')
    const post = makePost(() => res(FORM_A))
    const { h } = toolsIn(dir, post)
    const bad = await call(h.token({ action: 'set', token: 'SHORT' }))
    check('G11 短票 bad_input', bad.stage === 'bad_input' && !existsSync(join(dir, 'token.txt')))

    const env = await call(h.token({ action: 'set', token: FAKE_SESSION, dev_id: FAKE_DEV }))
    check('G12 set 返回 ok', env.status === 'ok', safeJson(env).slice(0, 200))
    check('G12 不回显票值', !safeJson(env).includes(FAKE_SESSION), '返回值里出现了夹具票')
    check('G12 不回显 dev_id', !safeJson(env).includes(FAKE_DEV), '返回值里出现了夹具 dev_id')
    check('G12 probe=dead', env.data?.probe?.result === 'dead', safeJson(env.data?.probe))
    check('G12 probe 带 restrictAction', env.data?.probe?.restrict_action === 'requestLogin', safeJson(env.data?.probe))
    const tp = join(dir, 'token.txt')
    const dp = join(dir, 'dev_id.txt')
    check('G13 token 0600 普通文件', lstatSync(tp).isFile() && !lstatSync(tp).isSymbolicLink() && (statSync(tp).mode & 0o777) === 0o600)
    check('G13 dev_id 独立文件 0600', lstatSync(dp).isFile() && (statSync(dp).mode & 0o777) === 0o600)
    check('G13 import=skipped_user_set', stateOf(dir)?.import?.result === 'skipped_user_set', safeJson(stateOf(dir)?.import))

    // 分开存储：只写票（不带 dev_id）不得动 dev_id.txt
    const dir2 = newDir('g13b')
    const h2 = toolsIn(dir2, post).h
    const env2 = await call(h2.token({ action: 'set', token: FAKE_SESSION_2 }))
    check('G13b set 只写票', env2.status === 'ok' && !existsSync(join(dir2, 'dev_id.txt')), safeJson(env2).slice(0, 120))
  }

  // ==================== H 组：缺配置与非法入参 ====================
  section('H 组：缺配置与非法入参')
  {
    const dir = newDir('h1')
    const post = makePost(() => res({ searchData: [] }))
    const { h } = toolsIn(dir, post)
    const env = await call(h.search({ keyword: 'x' }))
    check('H1 config_missing 两项', env.stage === 'config_missing' && Array.isArray(env.data?.missing) && env.data.missing.length === 2, safeJson(env.data))
    check('H1 0 个请求', post.calls.length === 0)

    const st0 = await call(h.status({ refresh: true }))
    check('H1b status 没票也 ok', st0.status === 'ok' && st0.data?.probe_now?.result === 'skipped', safeJson(st0).slice(0, 200))
    check('H1b status 文案直说未配置', String(st0.text).includes('未配置'), String(st0.text))

    writeFileSync(join(dir, 'token.txt'), FAKE_SESSION + '\n', { mode: 0o600 })
    const env2 = await call(h.search({ keyword: 'x' }))
    eq('H2 只缺 dev_id', env2.data?.missing, ['dev_id'])
    check('H2 0 个请求', post.calls.length === 0)
  }
  {
    const dir = newDir('h3')
    writeCreds(dir)
    const post = makePost(() => res({ searchData: [] }))
    const { h } = toolsIn(dir, post)
    check('H3 空关键词 bad_input', (await call(h.search({ keyword: '   ' }))).stage === 'bad_input')
    check('H4 page=0 bad_input', (await call(h.search({ keyword: 'x', page: 0 }))).stage === 'bad_input')
    check('H4 orderby 非法 bad_input', (await call(h.search({ keyword: 'x', orderby: 'XX' }))).stage === 'bad_input')
    check('H5 trend url 空', (await call(h.trend({ url: '' }))).stage === 'bad_input')
    check('H5 prom rank=0', (await call(h.prom({ keyword: 'x', rank: 0 }))).stage === 'bad_input')
    check('H6 token action 非法', (await call(h.token({ action: 'nope' }))).stage === 'bad_input')
    check('H* 非法入参 0 请求', post.calls.length === 0, String(post.calls.length))
  }
  {
    for (const [label, timeoutMs] of [['0', 0], ['-1', -1], ['NaN', Number.NaN]]) {
      const dir = newDir('h7')
      writeCreds(dir)
      const post = makePost(() => res({ searchData: [] }))
      const { h } = toolsIn(dir, post, { timeoutMs })
      await call(h.search({ keyword: 'x' }))
      check(`H7 timeoutMs=${label} 回落 20000`, post.calls[0]?.opts?.timeoutMs === 20000, String(post.calls[0]?.opts?.timeoutMs))
    }
  }
  {
    const dir = newDir('h8')
    writeCreds(dir)
    const cfg = cfgOf({ dataDir: dir, proxy: 'socks5://127.0.0.1:1080' })
    const h = __test.tools(__test.postForm, cfg)
    const env = await call(h.search({ keyword: 'x' }))
    check('H8 工具层 bad_input', env.stage === 'bad_input', String(env.stage))
    let direct = false
    try {
      await __test.postForm('https://search.example.invalid/x', {}, { timeoutMs: 1000, proxy: 'socks5://127.0.0.1:1080' })
    } catch (e) {
      direct = e instanceof MmbError && e.stage === 'bad_input'
    }
    check('H8 传输层发请求前就拒绝', direct)
  }

  // ==================== I 组：状态与错误分类 ====================
  section('I 组：状态与错误分类')
  {
    const dir = newDir('i1')
    writeCreds(dir)
    const post = makePost(() => new MmbError('network_error', 'boom', { proxy: false }))
    const { h } = toolsIn(dir, post)
    const env = await call(h.search({ keyword: 'x' }))
    check('I1 network_error', env.stage === 'network_error', String(env.stage))
    check('I1 会话状态不变', stateOf(dir)?.session?.result === 'unknown', safeJson(stateOf(dir)?.session))
    const st = await call(h.status({}))
    check('I8 网络错误不改会话结论', st.data?.session?.result === 'unknown', safeJson(st.data?.session))
    check('I1 last_error 已记', st.data?.last_error?.stage === 'network_error', safeJson(st.data?.last_error))
  }
  {
    const dir = newDir('i2')
    writeCreds(dir)
    const post = makePost(() => new MmbError('timeout', 'slow', { proxy: false }))
    const { h } = toolsIn(dir, post)
    check('I2 timeout', (await call(h.search({ keyword: 'x' }))).stage === 'timeout')
  }
  {
    const dir = newDir('i3')
    writeCreds(dir)
    const post = makePost(() => ({ status: 503, text: 'x' }))
    const { h } = toolsIn(dir, post)
    check('I3 http_error', (await call(h.search({ keyword: 'x' }))).stage === 'http_error')
  }
  {
    const dir = newDir('i4')
    writeCreds(dir)
    const post = makePost(() => ({ status: 200, text: '<html>err</html>' }))
    const { h } = toolsIn(dir, post)
    check('I4 parse_error', (await call(h.search({ keyword: 'x' }))).stage === 'parse_error')
  }
  {
    const dir = newDir('i5')
    writeCreds(dir)
    const rows = [SEARCH_ROW, { ...SEARCH_ROW, id: 2 }, { ...SEARCH_ROW, id: 3 }]
    const post = makePost(() => res({ searchData: rows }))
    const { h } = toolsIn(dir, post)
    const env = await call(h.search({ keyword: 'x' }))
    check('I5 ok/count=3', env.status === 'ok' && env.count === 3, `${String(env.status)}/${String(env.count)}`)
    check('I5 状态 alive', stateOf(dir)?.session?.result === 'alive', safeJson(stateOf(dir)?.session))
    check('I5 last_ok_at 刷新', typeof stateOf(dir)?.last_ok_at === 'string')
    check('I6 默认不带 raw', env.data.rows.every((r) => r.raw === undefined))
    const env2 = await call(h.search({ keyword: 'x', include_raw: true }))
    check('I6 include_raw 带 raw', env2.data.rows.every((r) => r.raw !== undefined))
    const env3 = await call(h.search({ keyword: 'x' }))
    check('I6 行上有口径标注', env3.data.rows[0].price_caliber === 'list', safeJson(env3.data.rows[0].price_caliber))
  }
  {
    const dir = newDir('i7')
    writeCreds(dir)
    const post = makePost(() => res({ searchData: [] }))
    const { h } = toolsIn(dir, post)
    const env = await call(h.search({ keyword: 'x' }))
    check('I7 empty', env.status === 'empty')
    check('I7 0 行也是活票证据', stateOf(dir)?.session?.result === 'alive', safeJson(stateOf(dir)?.session))
  }

  // ==================== J 组：注册面（5 工具 / 3 路由）与静态红线 ====================
  section('J 组：注册面（5 工具 / 3 路由）与静态红线')
  {
    const dir = newDir('j')
    const stub = stubCtx()
    apply(stub.ctx, cfgOf({ dataDir: dir, probeIntervalMin: 0 }))
    const names = stub.tools.map((t) => t.name).sort()
    eq('J1 5 个工具名', names, ['mmb_prom', 'mmb_search', 'mmb_status', 'mmb_token', 'mmb_trend'])
    check('J1 每个工具都有入参 schema 与描述', stub.tools.every((t) => typeof t.description === 'string' && t.description.startsWith('只读：') && t.parameters !== undefined))
    const paths = stub.routes.map((r) => `${String(r.methods?.[0])} ${String(r.path)}`)
    // 契约 v1.1 §12.3 / U-12.3g：恰好这 3 条，顺序即表序。
    eq('J2 恰好 3 条路由（§12.3）', paths, [
      'GET /api/dsh-plugin-manmanbuy/status',
      'POST /api/dsh-plugin-manmanbuy/settings',
      'POST /api/dsh-plugin-manmanbuy/probe',
    ])
    check('J2 每条 requestBody=buffered', stub.routes.every((r) => r.requestBody === 'buffered'))
    // U-12.2c：不得再有 search / trend / prom 页面代理路由。
    const proxyRoutes = stub.routes.map((r) => String(r.path)).filter((p2) => /\/(search|trend|prom)$/.test(p2))
    eq('J2 无 search/trend/prom 路由', proxyRoutes, [])
    check('J3 dispose 不抛错', stub.disposeAll())
    check('J5 未导入旧凭证（临时目录无 token.txt）', !existsSync(join(dir, 'token.txt')))
  }
  // J6：① 不接受 probe 参数 —— 传了也忽略，读状态绝不顺带出网（U-12.3h）
  {
    const dir = newDir('j6')
    writeCreds(dir)
    const post = makePost(() => res({ searchData: [] }))
    const { routes } = routeHarness(dir, post)
    const r = await hitRoute(routes, '/api/dsh-plugin-manmanbuy/status', { query: 'probe=1&refresh=true' })
    check('J6 status HTTP 200', r.http === 200, String(r.http))
    check('J6 status 信封 ok', r.json?.status === 'ok', safeJson(r.json).slice(0, 160))
    check('J6 status 忽略 probe 参数（0 个上游请求）', post.calls.length === 0, String(post.calls.length))
    check('J6 status data 无 probe_now', r.json?.data?.probe_now === undefined)
    check('J6 status data 是 mmb_status 形状', r.json?.data?.token !== undefined && r.json?.data?.session !== undefined && r.json?.data?.probe !== undefined && r.json?.data?.config !== undefined)
    check('J6 cache no-store', r.cache === 'no-store')
  }
  // J7：③ 死票 = HTTP 200 + stage=token_dead + data.result=dead + restrictAction 透出
  {
    const dir = newDir('j7')
    writeCreds(dir)
    const post = makePost(() => res(FORM_A))
    const { routes } = routeHarness(dir, post)
    const r = await hitRoute(routes, '/api/dsh-plugin-manmanbuy/probe', { method: 'POST', body: {} })
    check('J7 死票 HTTP 200（不用状态码表达死票）', r.http === 200, String(r.http))
    check('J7 stage=token_dead', r.json?.status === 'error' && r.json?.stage === 'token_dead', `${String(r.json?.status)}/${String(r.json?.stage)}`)
    check('J7 data.result=dead', r.json?.data?.result === 'dead', safeJson(r.json?.data))
    check('J7 restrictAction 透出', r.json?.data?.restrict_action === 'requestLogin', safeJson(r.json?.data?.restrict_action))
    check('J7 code 透出', r.json?.data?.code === 7700, String(r.json?.data?.code))
    eq('J7 data 键恰为 §12.3 ③ 的 6 个', Object.keys(r.json?.data ?? {}).sort(), ['code', 'elapsed_ms', 'form', 'restrict_action', 'result', 'where'])
    check('J7 恰 1 次最小搜索', post.calls.filter((c) => c.url.includes('queryMiniPrograms')).length === 1, String(post.calls.length))
    check('J7 探针结论落 state.json', stateOf(dir)?.session?.result === 'dead', safeJson(stateOf(dir)?.session))
    check('J7 cache no-store', r.cache === 'no-store')
  }
  // J8：③ 活票 = HTTP 200 + status ok + data.result=alive
  {
    const dir = newDir('j8')
    writeCreds(dir)
    const post = makePost(() => res({ searchData: [] }))
    const { routes } = routeHarness(dir, post)
    const r = await hitRoute(routes, '/api/dsh-plugin-manmanbuy/probe', { method: 'POST', body: {} })
    check('J8 活票 HTTP 200 + ok', r.http === 200 && r.json?.status === 'ok', `${String(r.http)}/${String(r.json?.status)}`)
    check('J8 data.result=alive', r.json?.data?.result === 'alive', safeJson(r.json?.data))
    check('J8 stage 为空', r.json?.stage === '', String(r.json?.stage))
  }
  // J9：③ 未配置凭证 = HTTP 200 + stage=not_configured，不是 500、不是 config_missing
  {
    const dir = newDir('j9')
    const post = makePost(() => res(FORM_A))
    const { routes } = routeHarness(dir, post)
    const r = await hitRoute(routes, '/api/dsh-plugin-manmanbuy/probe', { method: 'POST', body: {} })
    check('J9 未配置 HTTP 200', r.http === 200, String(r.http))
    check('J9 stage=not_configured', r.json?.stage === 'not_configured', String(r.json?.stage))
    check('J9 data.result=skipped', r.json?.data?.result === 'skipped', safeJson(r.json?.data))
    check('J9 未配置时 0 个上游请求', post.calls.length === 0, String(post.calls.length))
  }
  // J10：② 设置至少带一项；写 token 时附带探测；不回显票值
  {
    const dir = newDir('j10')
    const post = makePost(() => res(FORM_A))
    const { routes } = routeHarness(dir, post)
    const empty = await hitRoute(routes, '/api/dsh-plugin-manmanbuy/settings', { method: 'POST', body: {} })
    check('J10 空 body → 400', empty.http === 400 && empty.json?.stage === 'bad_input', String(empty.http))
    const shortToken = await hitRoute(routes, '/api/dsh-plugin-manmanbuy/settings', { method: 'POST', body: { token: 'SHORT' } })
    check('J10 短票 → 400 且不落盘', shortToken.http === 400 && !existsSync(join(dir, 'token.txt')))
    const interval = await hitRoute(routes, '/api/dsh-plugin-manmanbuy/settings', { method: 'POST', body: { probeIntervalMin: 600 } })
    check('J10 只改间隔 → 200', interval.http === 200 && interval.json?.status === 'ok', `${String(interval.http)}/${String(interval.json?.status)}`)
    check('J10 间隔写入 settings.json', stateOf2(dir, 'settings.json')?.probeIntervalMin === 600, safeJson(stateOf2(dir, 'settings.json')))
    check('J10 只改间隔不触发探测', post.calls.length === 0, String(post.calls.length))
    const saved = await hitRoute(routes, '/api/dsh-plugin-manmanbuy/settings', { method: 'POST', body: { token: FAKE_SESSION, dev_id: FAKE_DEV } })
    check('J10 写票 → 200 且带 probe', saved.http === 200 && saved.json?.status === 'ok' && saved.json?.data?.probe?.result === 'dead', safeJson(saved.json?.data?.probe))
    check('J10 写票不回显票值', !JSON.stringify(saved.json).includes(FAKE_SESSION), '返回值里出现了夹具票')
    check('J10 token 0600 落盘', existsSync(join(dir, 'token.txt')) && (statSync(join(dir, 'token.txt')).mode & 0o777) === 0o600)
  }
  {
    const s = __test.createScheduler(cfgOf({ probeIntervalMin: 360 }), makePost(() => res({ searchData: [] })))
    s.start()
    const armed = s.status().next_at
    s.stop()
    check('J3 定时器 start 后已排程', typeof armed === 'string', String(armed))
    check('J3 stop 后 next_at 清空', s.status().next_at === null)
  }
  {
    // X-2：运行期对旧凭证路径的引用只允许出现在 legacy-import.ts
    const files = readdirSync(SRC_DIR).filter((f) => f.endsWith('.ts'))
    // 针在运行期拼出来：本文件自己不该命中 X-2 的 grep（这里没有任何读旧凭证的逻辑）
    const needle = '.' + 'hermes'
    const hermes = files.filter((f) => readFileSync(join(SRC_DIR, f), 'utf-8').includes(needle))
    eq('J4 旧凭证路径只命中 legacy-import.ts', hermes, ['legacy-import.ts'])
    // X-10：isHistoryLink 只允许出现在 endpoints.ts 的 misc 注释里
    const link = files.filter((f) => readFileSync(join(SRC_DIR, f), 'utf-8').includes('isHistoryLink'))
    eq('J4 isHistoryLink 只命中 endpoints.ts', link, ['endpoints.ts'])
    // 服务端代码不得直接 fetch / httpsRequest（只允许 http.ts）
    const rawNet = files.filter((f) => {
      if (f === 'http.ts') return false
      const t = readFileSync(join(SRC_DIR, f), 'utf-8')
      return /\bfetch\s*\(/.test(t) || /\bhttpsRequest\s*\(/.test(t)
    })
    eq('J4 fetch/httpsRequest 只在 http.ts', rawNet, [])
  }

  // ==================== P 组：上游回显票值必须打码（t8 R-1） ====================
  section('P 组：上游回显票值必须打码（P-8.7d / t8 R-1）')
  {
    const dir = newDir('p1')
    writeCreds(dir)
    // 假传输层把 token/dev_id 回显进上游 message —— 网关/WAF 报错常这么干
    const post = makePost(() => res({ code: 500, message: `bad ${FAKE_SESSION} / ${FAKE_DEV}` }))
    const { h } = toolsIn(dir, post)
    const env = await call(h.search({ keyword: 'x' }))
    check('P1 search api_error', env.stage === 'api_error', String(env.stage))
    check('P1 工具 text 无票值', !String(env.text).includes(FAKE_SESSION) && !String(env.text).includes(FAKE_DEV), String(env.text).slice(0, 160))
    check('P1 工具 data 无票值', !safeJson(env).includes(FAKE_SESSION) && !safeJson(env).includes(FAKE_DEV))
    const st = stateOf(dir)
    check('P1 state.last_error 无票值', !safeJson(st?.last_error).includes(FAKE_SESSION) && !safeJson(st?.last_error).includes(FAKE_DEV), safeJson(st?.last_error).slice(0, 160))
    check('P1 打码占位符在', String(st?.last_error?.text ?? '').includes('***') || String(env.text).includes('***'), String(st?.last_error?.text ?? '').slice(0, 120))
  }
  {
    const dir = newDir('p2')
    writeCreds(dir)
    const post = makePost(() => res({ code: 2, msg: `trend bad ${FAKE_DEV}` }))
    const { h } = toolsIn(dir, post)
    const env = await call(h.trend({ url: 'https://item.jd.com/1.html' }))
    check('P2 trend api_error 打码', env.stage === 'api_error' && !safeJson(env).includes(FAKE_DEV) && !String(env.text).includes(FAKE_DEV), safeJson(env).slice(0, 160))
    check('P2 data.msg 也打码', !safeJson(env.data?.msg).includes(FAKE_DEV), safeJson(env.data?.msg))
  }
  {
    const dir = newDir('p3')
    writeCreds(dir)
    const post = makePost((url) => (url.includes('prom2MiniPrograms') ? res({ code: 500, message: `prom bad ${FAKE_SESSION}` }) : res({ searchData: [SEARCH_ROW] })))
    const { h } = toolsIn(dir, post)
    const env = await call(h.prom({ keyword: 'x' }))
    check('P3 prom2 api_error 打码', env.stage === 'api_error' && !safeJson(env).includes(FAKE_SESSION) && !String(env.text).includes(FAKE_SESSION), safeJson(env).slice(0, 160))
  }
  {
    const dir = newDir('p4')
    writeCreds(dir)
    // 传输层错误消息里带票值：探针的 error 分支会把它写进 state.last_error 与 engine.log
    const post = makePost(() => new MmbError('network_error', `boom ${FAKE_DEV}`, { proxy: false }))
    const cfg = cfgOf({ dataDir: dir })
    const p = await __test.probeNow(post, cfg)
    check('P4 探针 error', p.result === 'error', String(p.result))
    check('P4 engine.log 无票值', !logOf(dir).includes(FAKE_DEV) && !logOf(dir).includes(FAKE_SESSION), logOf(dir).slice(-160))
    check('P4 state.last_error 无票值', !safeJson(stateOf(dir)?.last_error).includes(FAKE_DEV), safeJson(stateOf(dir)?.last_error).slice(0, 160))
  }

  // ==================== Q 组：形态不符预期不得判 alive（R-2a / R-2b） ====================
  section('Q 组：非搜索形态不得判 alive（R-2a 探针 / R-2b 业务路径）')
  const SHAPES = [
    ['null', 'null'],
    ['array', '[]'],
    ['object', '{}'],
    ['misc', '{"status":"true","isHistoryLink":"false"}'],
  ]
  for (const [name, body] of SHAPES) {
    const dir = newDir('q')
    writeCreds(dir)
    const post = makePost(() => res(body))
    const cfg = cfgOf({ dataDir: dir })
    const p = await __test.probeNow(post, cfg)
    check(`Q1-${name} 探针 unknown`, p.result === 'unknown', String(p.result))
    check(`Q1-${name} stage=unexpected_response`, p.stage === 'unexpected_response', String(p.stage))
    check(`Q1-${name} 会话未记 alive`, stateOf(dir)?.session?.result !== 'alive', safeJson(stateOf(dir)?.session))
    check(`Q1-${name} state.probe.result=unknown`, stateOf(dir)?.probe?.result === 'unknown', safeJson(stateOf(dir)?.probe))
    check(`Q1-${name} engine.log 记了 stage`, logOf(dir).includes('unexpected_response'), logOf(dir).slice(-120))
  }
  {
    // 边界：真正的 0 行是 { searchData: [] }，必须仍然是活票证据（不能过度收紧）
    const dir = newDir('q5')
    writeCreds(dir)
    const post = makePost(() => res({ searchData: [] }))
    const cfg = cfgOf({ dataDir: dir })
    const p = await __test.probeNow(post, cfg)
    check('Q5 searchData:[] 仍判 alive', p.result === 'alive', String(p.result))
    check('Q5 会话记 alive', stateOf(dir)?.session?.result === 'alive', safeJson(stateOf(dir)?.session))
  }
  {
    const dir = newDir('q6')
    writeCreds(dir)
    const post = makePost(() => res('{}'))
    const { h } = toolsIn(dir, post)
    const env = await call(h.search({ keyword: 'x' }))
    check('Q6 mmb_search 形态不符 → unexpected_response', env.status === 'error' && env.stage === 'unexpected_response', `${String(env.status)}/${String(env.stage)}`)
    check('Q6 不得把会话记 alive', stateOf(dir)?.session?.result !== 'alive', safeJson(stateOf(dir)?.session))
  }
  {
    const dir = newDir('q7')
    writeCreds(dir)
    const post = makePost(() => res('{}'))
    const { h } = toolsIn(dir, post)
    const env = await call(h.prom({ keyword: 'x' }))
    check('Q7 mmb_prom 形态不符 → unexpected_response', env.status === 'error' && env.stage === 'unexpected_response', `${String(env.status)}/${String(env.stage)}`)
    check('Q7 不得把会话记 alive', stateOf(dir)?.session?.result !== 'alive', safeJson(stateOf(dir)?.session))
  }
  {
    const dir = newDir('q8')
    writeCreds(dir)
    const post = makePost(() => res('null'))
    const { routes } = routeHarness(dir, post)
    const r = await hitRoute(routes, '/api/dsh-plugin-manmanbuy/probe', { method: 'POST', body: {} })
    check('Q8 /probe 形态不符 HTTP 200', r.http === 200, String(r.http))
    check('Q8 /probe stage=unexpected_response + data.result=unknown', r.json?.stage === 'unexpected_response' && r.json?.data?.result === 'unknown', safeJson(r.json?.data))
  }
  {
    const dir = newDir('q9')
    writeCreds(dir)
    const post = makePost(() => res({ searchData: [] }))
    const { h } = toolsIn(dir, post)
    const env = await call(h.search({ keyword: 'x' }))
    check('Q9 真 0 行仍是 empty（不误伤）', env.status === 'empty', String(env.status))
    check('Q9 真 0 行仍记 alive', stateOf(dir)?.session?.result === 'alive', safeJson(stateOf(dir)?.session))
  }

  // Q10–Q12：R2-1——形态不符要撤回之前的 alive（dead 不受影响），探针与业务路径同改
  {
    const dir = newDir('q10')
    writeCreds(dir)
    const post = makePost((url, params, opts, calls) => (calls.length === 1 ? res({ searchData: [] }) : res('{}')))
    const cfg = cfgOf({ dataDir: dir })
    const h = __test.tools(post, cfg)
    const ok = await call(h.search({ keyword: 'x' }))
    check('Q10 先拿到 alive', ok.status === 'empty' && stateOf(dir)?.session?.result === 'alive', `${String(ok.status)}/${safeJson(stateOf(dir)?.session)}`)
    const p = await __test.probeNow(post, cfg)
    check('Q10 再拿 unknown', p.result === 'unknown' && p.stage === 'unexpected_response', `${String(p.result)}/${String(p.stage)}`)
    check('Q10 之前的 alive 被撤回为 unknown', stateOf(dir)?.session?.result === 'unknown', safeJson(stateOf(dir)?.session))
    check('Q10 last_error.stage=unexpected_response', stateOf(dir)?.last_error?.stage === 'unexpected_response', safeJson(stateOf(dir)?.last_error))
    const st = await call(h.status({}))
    check('Q10 mmb_status.text 不含「有效」', !String(st.text).includes('有效'), String(st.text))
    check('Q10 mmb_status.text 说「无法判定」', String(st.text).includes('无法判定'), String(st.text))
  }
  {
    const dir = newDir('q11')
    writeCreds(dir)
    const post = makePost((url, params, opts, calls) => (calls.length === 1 ? res(FORM_A) : res('{}')))
    const cfg = cfgOf({ dataDir: dir })
    const p1 = await __test.probeNow(post, cfg)
    check('Q11 先拿到 dead', p1.result === 'dead' && stateOf(dir)?.session?.result === 'dead', String(p1.result))
    const p2 = await __test.probeNow(post, cfg)
    check('Q11 再拿 unknown', p2.result === 'unknown', String(p2.result))
    check('Q11 已有的 dead 保持不变', stateOf(dir)?.session?.result === 'dead', safeJson(stateOf(dir)?.session))
  }
  {
    // 业务路径：mmb_search 拿到 {} 时同样撤回 alive
    const dir = newDir('q12')
    writeCreds(dir)
    const post = makePost((url, params, opts, calls) => (calls.length === 1 ? res({ searchData: [] }) : res('{}')))
    const { h } = toolsIn(dir, post)
    await call(h.search({ keyword: 'x' }))
    check('Q12 业务路径先 alive', stateOf(dir)?.session?.result === 'alive', safeJson(stateOf(dir)?.session))
    const env = await call(h.search({ keyword: 'x' }))
    check('Q12 业务路径 unknown + unexpected_response', env.stage === 'unexpected_response', String(env.stage))
    check('Q12 业务路径也撤回 alive', stateOf(dir)?.session?.result === 'unknown', safeJson(stateOf(dir)?.session))
    const st = await call(h.status({}))
    check('Q12 mmb_status.text 不含「有效」', !String(st.text).includes('有效'), String(st.text))
  }
  // Q13（N7）：prom2 的业务 empty（`{}` / `{"code":null,"obj":{}}`）不作会话证据、不改既有结论
  for (const [name, promBody] of [['{}', {}], ['code:null+obj:{}', { code: null, obj: {} }]]) {
    const dir = newDir('q13')
    writeCreds(dir)
    const post = makePost((url) => (url.includes('prom2MiniPrograms') ? res(promBody) : res({ searchData: [SEARCH_ROW] })))
    const { h } = toolsIn(dir, post)
    await call(h.search({ keyword: 'x' })) // 先让会话记成 alive
    const before = stateOf(dir)?.session
    const beforeErr = stateOf(dir)?.last_error ?? null
    const env = await call(h.prom({ keyword: 'x' }))
    check(`Q13-${name} 工具 status=empty（E3-2）`, env.status === 'empty', String(env.status))
    // N7 只要求「结论不变」（result）；同一次 prom 的搜索步会合法地刷新 checked_by，不算改结论。
    check(`Q13-${name} 会话结论不变`, stateOf(dir)?.session?.result === before?.result && stateOf(dir)?.session?.result === 'alive', `${String(before?.result)} → ${String(stateOf(dir)?.session?.result)}`)
    check(`Q13-${name} last_error 不是 unexpected_response`, (stateOf(dir)?.last_error?.stage ?? '') !== 'unexpected_response', safeJson(stateOf(dir)?.last_error))
    check(`Q13-${name} last_error 未被改写`, safeJson(stateOf(dir)?.last_error ?? null) === safeJson(beforeErr), `${safeJson(beforeErr)} → ${safeJson(stateOf(dir)?.last_error)}`)
  }
  // Q14（N8）：prom2 正文不是对象 → 形态不符：error + unexpected_response，并撤回同一次调用搜索步记下的 alive
  {
    const dir = newDir('q14')
    writeCreds(dir)
    const post = makePost((url) => (url.includes('prom2MiniPrograms') ? res('null') : res({ searchData: [SEARCH_ROW] })))
    const { h } = toolsIn(dir, post)
    const env = await call(h.prom({ keyword: 'x' }))
    check('Q14 正文非对象 → error + unexpected_response', env.status === 'error' && env.stage === 'unexpected_response', `${String(env.status)}/${String(env.stage)}`)
    check('Q14 搜索步的 alive 被撤回为 unknown', stateOf(dir)?.session?.result === 'unknown', safeJson(stateOf(dir)?.session))
    check('Q14 last_error.stage=unexpected_response', stateOf(dir)?.last_error?.stage === 'unexpected_response', safeJson(stateOf(dir)?.last_error))
  }
  // Q15：prom2 code===1000 但 obj 为空 —— 成功码是正向证据，仍记 alive（工具返回 empty）
  {
    const dir = newDir('q15')
    writeCreds(dir)
    const post = makePost((url) => (url.includes('prom2MiniPrograms') ? res({ code: 1000, obj: {} }) : res({ searchData: [SEARCH_ROW] })))
    const { h } = toolsIn(dir, post)
    const env = await call(h.prom({ keyword: 'x' }))
    check('Q15 code=1000 + 空 obj → 工具 empty', env.status === 'empty', String(env.status))
    check('Q15 仍记 alive', stateOf(dir)?.session?.result === 'alive', safeJson(stateOf(dir)?.session))
    check('Q15 文案说明成功码口径', String(env.text).includes('成功码 1000'), String(env.text))
  }

  // ==================== R 组：运行期软链一律拒绝读取（R-7） ====================
  section('R 组：运行期 token 软链拒绝读取（K-8.3 / R-7）')
  {
    const dir = newDir('r1')
    const extDir = newDir('r1-ext')
    const ext = join(extDir, 'outside-token.txt')
    writeFileSync(ext, FAKE_SESSION + '\n', { mode: 0o600 })
    symlinkSync(ext, join(dir, 'token.txt'))
    writeFileSync(join(dir, 'dev_id.txt'), FAKE_DEV + '\n', { mode: 0o600 })
    const post = makePost(() => res({ searchData: [SEARCH_ROW] }))
    const { h } = toolsIn(dir, post)
    const env = await call(h.search({ keyword: 'x' }))
    check('R1 软链视作未配置（config_missing token）', env.stage === 'config_missing' && safeJson(env.data?.missing) === '["token"]', `${String(env.stage)} ${safeJson(env.data?.missing)}`)
    check('R1 且不跟随软链出网', post.calls.length === 0, String(post.calls.length))
    const st = await call(h.status({}))
    check('R2 状态卡如实报 configured=false', st.data?.token?.configured === false, safeJson(st.data?.token))
    check('R2 状态卡如实报 symlink=true', st.data?.token?.symlink === true, safeJson(st.data?.token))
    const p = await __test.probeNow(post, cfgOf({ dataDir: dir }))
    check('R3 探针跳过（软链不算配置）', p.result === 'skipped' && post.calls.length === 0, `${String(p.result)} calls=${String(post.calls.length)}`)
  }

  // ==================== S 组：/settings 先整体校验再落盘（R-6） ====================
  section('S 组：POST /settings 校验失败零写入（R-6）')
  {
    const dir = newDir('s1')
    const post = makePost(() => res(FORM_A))
    const { routes } = routeHarness(dir, post)
    const bad = await hitRoute(routes, '/api/dsh-plugin-manmanbuy/settings', {
      method: 'POST',
      body: { proxy: 'http://127.0.0.1:7890', probeIntervalMin: 5 },
    })
    check('S1 间隔非法 → 400', bad.http === 400 && bad.json?.stage === 'bad_input', String(bad.http))
    const settings = stateOf2(dir, 'settings.json')
    check('S1 代理不得被半写（settings.json 无 proxy）', settings === null || !('proxy' in settings), safeJson(settings))
    const badToken = await hitRoute(routes, '/api/dsh-plugin-manmanbuy/settings', {
      method: 'POST',
      body: { token: 'SHORT', proxy: 'http://127.0.0.1:7890', probeIntervalMin: 600 },
    })
    check('S2 token 非法 → 400 且零写入', badToken.http === 400 && !existsSync(join(dir, 'token.txt')) && stateOf2(dir, 'settings.json') === null, `http=${String(badToken.http)} settings=${safeJson(stateOf2(dir, 'settings.json'))}`)
    const good = await hitRoute(routes, '/api/dsh-plugin-manmanbuy/settings', {
      method: 'POST',
      body: { proxy: 'http://127.0.0.1:7890', probeIntervalMin: 600 },
    })
    const saved = stateOf2(dir, 'settings.json')
    check('S3 合法 → 200 且两项一次写入', good.http === 200 && saved?.proxy === 'http://127.0.0.1:7890' && saved?.probeIntervalMin === 600, safeJson(saved))
    check('S3 不触发探测', post.calls.length === 0, String(post.calls.length))
  }

  // ==================== G14：全局泄漏检查 ====================
  section('G14：全局泄漏检查（票值不出现在任何输出）')
  {
    const haystack = [
      capturedConsole.join('\n'),
      JSON.stringify(envelopes),
      ...readdirSync(ROOT)
        .filter((d) => /^[bcgijpqrs]/.test(d))
        .flatMap((d) => {
          const full = join(ROOT, d)
          const out2 = []
          try {
            if (!statSync(full).isDirectory()) return []
            for (const f of readdirSync(full)) {
              if (f === 'state.json' || f === 'engine.log' || f === 'settings.json') out2.push(readFileSync(join(full, f), 'utf-8'))
            }
          } catch {
            return []
          }
          return out2
        }),
    ].join('\n')
    check('G14 不含夹具票', !haystack.includes(FAKE_SESSION) && !haystack.includes(FAKE_SESSION_2), '输出里出现了夹具票')
    check('G14 不含夹具 dev_id', !haystack.includes(FAKE_DEV), '输出里出现了夹具 dev_id')
  }

  // ---------------- 收尾 ----------------
  out(`\n合计 ${String(pass + fail)} 条断言：PASS ${String(pass)}，FAIL ${String(fail)}`)
  if (fail > 0) {
    out('失败清单：')
    for (const f of failures) out(`  - ${f}`)
  }
  return fail === 0 ? 0 : 1
}

// ---------------- 辅助（J 组） ----------------

/** 只注册路由的 harness：deps.post 注入假实现，全程零网络。 */
function routeHarness(dir, post, over = {}) {
  const cfg = cfgOf({ dataDir: dir, ...over })
  const routes = []
  const ctx = {
    inject: (deps, cb) => {
      if (!Array.isArray(deps) || !deps.includes('connection')) return
      cb({
        effect: (fn) => {
          const d = fn()
          return typeof d === 'function' ? d : () => {}
        },
        connection: { fetch: { register: (def) => routes.push(def) } },
      })
    },
  }
  registerManmanbuyRoutes(ctx, cfg, { post })
  return { cfg, routes }
}

/** 打一次已注册的路由（真 Request，真 Response）。 */
async function hitRoute(routes, path, { method = 'GET', body, query = '' } = {}) {
  const def = routes.find((r) => String(r.path) === path)
  if (def === undefined) throw new Error(`路由未注册：${path}`)
  const url = 'http://host' + path + (query === '' ? '' : '?' + query)
  const init = { method }
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body)
    init.headers = { 'content-type': 'application/json' }
  }
  const res = await def.fetch(new Request(url, init))
  const text = await res.text()
  return { http: res.status, cache: res.headers.get('cache-control'), json: text === '' ? null : JSON.parse(text) }
}

function stateOf2(dir, file) {
  const p = join(dir, file)
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf-8')) : null
}

function hashOf(path) {
  const st = statSync(path)
  return { hash: createHash('sha256').update(readFileSync(path)).digest('hex'), mode: st.mode & 0o777, mtimeMs: st.mtimeMs }
}

/** 最小 stub 上下文：tools.register / inject('connection') / effect，够 apply() 跑通。 */
function stubCtx() {
  const tools = []
  const routes = []
  const disposers = []
  const ctx = {
    tools: { register: (t) => tools.push(t) },
    inject: (deps, cb) => {
      if (!Array.isArray(deps) || !deps.includes('connection')) return
      cb({
        effect: (fn, label) => {
          const d = fn()
          disposers.push({ label, d })
          return d
        },
        connection: { fetch: { register: (def) => routes.push(def) } },
      })
    },
    effect: (fn, label) => {
      const d = fn()
      disposers.push({ label, d })
      return d
    },
  }
  return {
    ctx,
    tools,
    routes,
    disposers,
    disposeAll() {
      try {
        for (const { d } of disposers) {
          if (typeof d === 'function') d()
        }
        return true
      } catch {
        return false
      }
    },
  }
}

let code = 1
try {
  code = await main()
} catch (e) {
  out(`[ FAIL ] 烟测自身抛错：${e instanceof Error ? e.stack ?? e.message : String(e)}`)
  code = 1
} finally {
  try {
    rmSync(ROOT, { recursive: true, force: true })
  } catch {
    /* 清理失败不影响结论 */
  }
}
process.exitCode = code
