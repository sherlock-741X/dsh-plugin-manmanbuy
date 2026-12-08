#!/usr/bin/env node
/**
 * 离线核心烟测（网页通道版）。铁律：
 *  1. **零外网**：只测纯函数与「不满足前置条件就直接返回」的分支；
 *  2. **不碰真实数据目录**：一律 mkdtemp；
 *  3. 夹具 cookie 用明显为假的串，并断言它不出现在任何输出里。
 *
 * 用法：node scripts/smoke-core.mjs
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { __test } from '../lib/index.js'
import { saveWebSession, webSessionPath, loadWebSession, webLoggedIn } from '../lib/web.js'
import { summarize } from '../lib/tools.js'

const ROOT = mkdtempSync(join(tmpdir(), 'mmb-smoke-'))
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

function eq(id, actual, expected) {
  check(id, JSON.stringify(actual) === JSON.stringify(expected), `实际=${JSON.stringify(actual)} 期望=${JSON.stringify(expected)}`)
}

function section(t) {
  console.log(`\n—— ${t} ——`)
}

function newDir(tag) {
  const d = join(ROOT, tag)
  mkdirSync(d, { recursive: true })
  return d
}

function cfgOf(dir) {
  return { dataDir: dir, proxy: '', timeoutMs: 5000, webBaseUrl: 'https://tool.manmanbuy.com', probeIntervalMin: 0 }
}

const FAKE_COOKIE = 'FAKE_MMBUSER_0123456789abcdef'

// ─────────────────────────── 1. 签名（真实向量回归） ───────────────────────────
section('签名：与站点 customRequest.getNewParam 的实测向量一致')
{
  // 向量来自对站点 JS 的实测：method=zzTest, key=abc123, t=1796711648312
  const p = __test.signParams({ method: 'zzTest', key: 'abc123' }, 1796711648312)
  eq('S1 token 与实测向量一致', p.token, '3F39A52E421DCF0D06E30B05E5D1375D')
  eq('S1 参数含 t', p.t, '1796711648312')
  const p2 = __test.signParams({ method: 'zzTest', key: 'abc123' }, 1796711648313)
  check('S2 换时间戳即换签名', p2.token !== p.token)
  const p3 = __test.signParams({ method: 'getHistoryTrend', key: 'https://item.jd.com/1.html' }, 1796711648312)
  check('S3 以大写 secret 包裹（长度 32）', typeof p3.token === 'string' && p3.token.length === 32)
}

// ─────────────────────────── 2. 票据与 cookie 解析 ───────────────────────────
section('票据轮转 / Set-Cookie 解析')
{
  eq('T1 末 4 位挪到最前', __test.rotateTicket('ABCDEFGH'), 'EFGHABCD')
  eq('T2 短票据原样返回', __test.rotateTicket('AB'), 'AB')
  const jar = __test.parseSetCookies([
    '60014_mmmuser=abc123; Domain=.manmanbuy.com; Expires=Wed, 08-Dec-2027 06:31:15 GMT; Path=/',
    'ASP.NET_SessionId=xyz; path=/; HttpOnly',
    'garbage-line',
  ])
  eq('T3 解析出两个 cookie', Object.keys(jar).sort(), ['60014_mmmuser', 'ASP.NET_SessionId'])
  eq('T4 值不带属性', jar['60014_mmmuser'], 'abc123')
}

// ─────────────────────────── 3. 搜索页解析 ───────────────────────────
section('搜索页 HTML 解析')
{
  const html =
    '<div class="flex DiscountItemPC_discountItem__x"><div class="c"><a target="_blank" title="致态 Ti600 1TB" href="https://cu.manmanbuy.com/discuxiao_1.aspx"><img/></a></div>' +
    '<div class="DiscountItemPC_itemTitle__a"><a title="致态 Ti600 1TB" href="https://cu.manmanbuy.com/discuxiao_1.aspx">致态 Ti600 1TB</a></div>' +
    '<div class="DiscountItemPC_itemSubTitle__b"><a target="_blank" title="致态 Ti600 1TB" href="https://cu.manmanbuy.com/discuxiao_1.aspx">929元</a></div>' +
    '<div class="DiscountItemPC_itemTag__c">低于618</div>' +
    '<div class="DiscountItemPC_itemMeta__d"><span class="DiscountItemPC_itemTime__e">12-07 09:05</span><span class="DiscountItemPC_itemMall__f">京东自营</span></div></div>'
  const rows = __test.parseSearchRows(html)
  eq('P1 解析出一行', rows.length, 1)
  eq('P2 价格取链接文本而非 title 属性', rows[0].price, '929元')
  eq('P3 标签', rows[0].tag, '低于618')
  eq('P4 店铺', rows[0].mall, '京东自营')
  eq('P5 时间', rows[0].time, '12-07 09:05')
  eq('P6 无商品行时返回空数组', __test.parseSearchRows('<html></html>').length, 0)
}

// ─────────────────────────── 4. 五要素摘要 ───────────────────────────
section('五要素摘要（对网页 datePrice 序列）')
{
  const single = {
    spName: '测试商品',
    currentPrice: 800,
    lowerPrice: 700,
    lowerDate: '2025-11-17T02:14:04',
    changPriceRemark: '涨幅11%',
    changePriceCount: 3,
    avgPrice60: 780.5,
    datePrice: '[1700000000000,700.00,"到手价700.00"],[1700100000000,900.00,"页面价900"],[1700200000000,800.00,"到手价800.00"]',
  }
  const pts = __test.parseSeries(single.datePrice).points
  const dec = __test.summarize === undefined ? null : null
  void dec
  const sum = summarize(single, pts.map((p) => ({ ...p, caliber: 'unknown' })))
  eq('M1 点数', sum.point_count, 3)
  eq('M2 自算最低价', sum.lowest.price, 700)
  eq('M3 自算最高价', sum.highest.price, 900)
  eq('M4 服务端史低原样透出', sum.server_lowest.price, 700)
  eq('M5 当前价', sum.current_price, 800)
  eq('M6 60 日均价', sum.avg_price_60d, 780.5)
}

// ─────────────────────────── 5. 登录 cookie 落盘 ───────────────────────────
section('登录 cookie 持久化（0600，不回显）')
{
  const dir = newDir('sess')
  const cfg = cfgOf(dir)
  check('L1 初始未登录', webLoggedIn(cfg) === false)
  saveWebSession(cfg, { '60014_mmmuser': FAKE_COOKIE, mmbuser_ext: 'x' })
  check('L2 写入后已登录', webLoggedIn(cfg) === true)
  const p = webSessionPath(cfg)
  const mode = statSync(p).mode & 0o777
  eq('L3 文件权限 0600', mode.toString(8), '600')
  const raw = readFileSync(p, 'utf-8')
  check('L4 文件内确实有 cookie', raw.includes(FAKE_COOKIE))
  eq('L5 读回一致', loadWebSession(cfg).login['60014_mmmuser'], FAKE_COOKIE)
  saveWebSession(cfg, {})
  check('L6 退出后未登录', webLoggedIn(cfg) === false)
}

// ─────────────────────────── 6. 工具层：前置条件与入参校验 ───────────────────────────
section('工具层：不满足前置条件时零网络返回')
{
  const dir = newDir('tools')
  const cfg = cfgOf(dir)
  const h = __test.handlers(cfg, {})

  const t1 = await h.trend({ url: 'https://item.jd.com/1.html' })
  eq('H1 未登录时 trend 报 login_required', t1.stage, 'login_required')
  check('H1b 提示里不含假 cookie', !JSON.stringify(t1).includes(FAKE_COOKIE))

  const t2 = await h.trend({ url: '' })
  eq('H2 空 url → bad_input', t2.stage, 'bad_input')

  const s1 = await h.search({ keyword: '' })
  eq('H3 空 keyword → bad_input', s1.stage, 'bad_input')

  const s2 = await h.search({ keyword: 'x', page: 0 })
  eq('H4 page=0 → bad_input', s2.stage, 'bad_input')

  const l1 = await h.login({ action: 'nope' })
  eq('H5 非法 action → bad_input', l1.stage, 'bad_input')

  const l2 = await h.login({ action: 'poll' })
  eq('H6 poll 缺 scene → bad_input', l2.stage, 'bad_input')

  const l3 = await h.login({ action: 'status' })
  check('H7 status 正常返回', l3.ok === true && l3.data.logged_in === false)
  check('H7b status 不回显任何 cookie 值', !JSON.stringify(l3).includes(FAKE_COOKIE))

  const st = await h.status({})
  check('H8 status 总览正常', st.ok === true)
  eq('H8b 未登录时 session 为 unknown', st.data.session.result, 'unknown')
}

// ─────────────────────────── 7. 探针：未登录时跳过 ───────────────────────────
section('探针：未登录 → skipped（不产生 dead）')
{
  const dir = newDir('probe')
  const cfg = cfgOf(dir)
  const r = await __test.probeNow(cfg)
  eq('N1 未登录时探针 skipped', r.result, 'skipped')
}

// ─────────────────────────── 8. 密钥不落日志 ───────────────────────────
section('密钥纪律')
{
  const dir = newDir('leak')
  const cfg = cfgOf(dir)
  saveWebSession(cfg, { '60014_mmmuser': FAKE_COOKIE })
  const h = __test.handlers(cfg, {})
  const st = await h.status({})
  const text = JSON.stringify(st)
  check('K1 status 输出不含 cookie 值', !text.includes(FAKE_COOKIE))
  const sessFile = readFileSync(join(dir, 'web-session.json'), 'utf-8')
  check('K2 cookie 只存在于 0600 会话文件', sessFile.includes(FAKE_COOKIE))
  let logExists = true
  try {
    readFileSync(join(dir, 'engine.log'), 'utf-8')
  } catch {
    logExists = false
  }
  if (logExists) {
    const log = readFileSync(join(dir, 'engine.log'), 'utf-8')
    check('K3 日志不含 cookie 值', !log.includes(FAKE_COOKIE))
  } else {
    check('K3 日志不存在（未产生写入）', true)
  }
  writeFileSync(join(dir, 'marker'), 'ok')
}

// ─────────────────────────── 汇总 ───────────────────────────
console.log(`\n合计 ${String(pass + fail)} 条断言：PASS ${String(pass)}，FAIL ${String(fail)}`)
rmSync(ROOT, { recursive: true, force: true })
process.exitCode = fail === 0 ? 0 : 1
