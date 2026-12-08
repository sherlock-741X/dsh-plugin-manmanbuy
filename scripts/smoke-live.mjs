#!/usr/bin/env node
/** 在线烟测（网页通道版）：登录态存在才跑真实查询，否则 SKIPPED。
 *
 *  纪律：
 *  - 只读：登录 cookie 从真实数据目录**只读复制**到 mkdtemp（0600），退出即删；
 *  - 未登录 → SKIPPED(login_missing) 并 exit 0（登录是外部状态，不是插件缺陷）；
 *  - 不打印任何 cookie 值；输出只给结论与计数。
 *
 *  用法：node scripts/smoke-live.mjs
 */
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const dshHome = process.env.DSH_HOME !== undefined && process.env.DSH_HOME !== '' ? process.env.DSH_HOME : join(homedir(), '.dsh')
const realDir = join(dshHome, 'data', 'dsh-plugin-manmanbuy')
const realSession = join(realDir, 'web-session.json')
const PRODUCT = process.env.MMB_TEST_URL ?? 'https://item.jd.com/100059649310.html'

if (!existsSync(realSession)) {
  console.log('SKIPPED(login_missing)：真实数据目录没有 web-session.json，先扫码登录再跑在线烟测')
  process.exit(0)
}

const tmp = mkdtempSync(join(tmpdir(), 'mmb-live-'))
copyFileSync(realSession, join(tmp, 'web-session.json'))

const { __test } = await import('../lib/index.js')
const cfg = { dataDir: tmp, proxy: '', timeoutMs: 25000, webBaseUrl: 'https://tool.manmanbuy.com', probeIntervalMin: 0 }
const h = __test.handlers(cfg, {})

let fails = 0
function report(id, ok, detail) {
  if (ok) console.log(`[ PASS ] ${id}${detail !== '' ? ` — ${detail}` : ''}`)
  else {
    fails++
    console.log(`[ FAIL ] ${id}${detail !== '' ? ` — ${detail}` : ''}`)
  }
}

try {
  const st = await h.status({})
  report('L1 status 可读', st.ok === true, st.text)

  const tr = await h.trend({ url: PRODUCT, tail: 5 })
  report('L2 trend 查询成功', tr.ok === true, tr.ok ? `${String(tr.count)} 点` : `${tr.stage}：${tr.text}`)
  if (tr.ok) {
    const sum = tr.data.summary
    console.log(`       当前价 ${String(sum.current_price)} · 史低 ${String(sum.lower_price ?? sum.server_lowest?.price)} · ${String(sum.price_remark)}`)
  }

  const sr = await h.search({ keyword: '固态硬盘 2TB' })
  report('L3 search 查询成功', sr.ok === true, sr.ok ? `${String(sr.count)} 行` : `${sr.stage}：${sr.text}`)
} catch (e) {
  fails++
  console.error(`[ FAIL ] 在线烟测异常：${e instanceof Error ? e.message : String(e)}`)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

console.log(fails === 0 ? '\n在线烟测通过' : `\n在线烟测失败 ${String(fails)} 项`)
process.exitCode = fails === 0 ? 0 : 1
