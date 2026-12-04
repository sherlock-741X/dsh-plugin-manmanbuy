#!/usr/bin/env node
/** smoke:client —— 客户端包离线自检 + 离线渲染预览（契约 v1.1 §14.2 U1–U20）。
 *
 *  范围：整个客户端只有**一张** `plugins.bundle.config` 设置卡（§12.1）；没有侧栏页、
 *  没有第二个 slot、没有任何前端查询入口（§12.2）。
 *
 *  无宿主、无网络：
 *    ① stub `window.__ModuleLoader__.load` 取出模块（U1）
 *    ② 假 slots 上下文调 apply：注册次数 / 声明 / 幂等 / 卸载后重挂（U2–U7）
 *    ③ 用夹具渲染卡片的 加载 / 未配置 / 失效 / 有效 / 未探测 / 拉取失败 / 探测中（U8–U20）
 *    ④ 样式 token 与票明文不泄漏（U17–U18），纯逻辑单测附在末尾
 *    ⑤ 写 preview/index.html（亮/暗双主题）给人眼复核；`--no-preview` 只跑断言
 *
 *  用法：node scripts/smoke-client.mjs [--no-preview]
 *
 *  纪律：夹具里的「票」是专门造的无意义串（LEAK_PROBE），断言它**绝不出现**在任何渲染结果里；
 *        真实 token 不进仓库、不进夹具。
 */
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const require = createRequire(new URL('../package.json', import.meta.url))
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const h = React.createElement
const NOW = Date.parse('2026-11-30T20:33:15+08:00')
const PACKAGE_ID = 'dsh-plugin-manmanbuy'
const SLOT = 'plugins.bundle.config'
/** 泄漏探针：形状像票，但只是夹具。 */
const LEAK_PROBE = 'TESTONLYleakprobe_9f2c4a1b8e7d6c5f'
const LEAK_PROBE_DEV = 'TESTONLYleakprobe_dev_1a2b3c4d5e6f'

// ── 加载客户端包 ──
let def = null
globalThis.window = { __ModuleLoader__: { load: (d) => { def = d } } }
require(fileURLToPath(new URL('../lib/client.js', import.meta.url)))

const results = []
function check(id, name, ok, detail) {
  results.push({ id, name, ok: Boolean(ok), detail })
  console.log(`  ${ok ? '✓' : '✗'} ${id} ${name}${ok || detail === undefined ? '' : `  ← ${detail}`}`)
}

// ── U1 loader ──
check('U1', `loader id === ${PACKAGE_ID}`, def?.id === PACKAGE_ID, `实际 ${String(def?.id)}`)

const mod = def === null ? null : def.factory((id) => (id === 'react' ? React : require(id)))
console.log('导出:', mod === null ? '(none)' : Object.keys(mod).join(', '))

// ── 假 slots 上下文：inject 记录 name 并调用 cb 取回清理函数；register 返回带 spy 的 { dispose } ──
function makeCtx() {
  const injects = []
  const regs = []
  const disposals = []
  const cbs = []
  const ctx = {
    slots: {
      inject: (name, cb) => {
        injects.push(name)
        cbs.push(cb)
        const cleanup = cb()
        return typeof cleanup === 'function' ? cleanup : () => {}
      },
      register: (decl, comp) => {
        const entry = { decl, comp, disposed: 0 }
        regs.push(entry)
        return {
          dispose: () => {
            entry.disposed += 1
            disposals.push(decl?.name)
          },
        }
      },
    },
  }
  return { ctx, injects, regs, disposals, cbs }
}

// ── U2 ──
const injectList = Array.isArray(mod?.inject) ? mod.inject : []
check(
  'U2',
  "inject 恰为 ['slots']，导出 apply 函数",
  injectList.length === 1 && injectList[0] === 'slots' && typeof mod?.apply === 'function',
  JSON.stringify(injectList),
)

const run = makeCtx()
let applyThrew = ''
try {
  mod.apply(run.ctx)
} catch (e) {
  applyThrew = e instanceof Error ? e.message : String(e)
}

// ── U3 inject ──
check(
  'U3',
  "slots.inject 恰调用 1 次，槽位名 === 'plugins.bundle.config'",
  applyThrew === '' && run.injects.length === 1 && run.injects[0] === SLOT,
  `throws=${applyThrew} injects=${JSON.stringify(run.injects)}`,
)

// ── U4 register 声明 ──
const reg = run.regs[0] ?? { decl: {} }
const declKeys = Object.keys(reg.decl ?? {})
const declOk =
  run.regs.length === 1 &&
  declKeys.length === 2 &&
  reg.decl.key === PACKAGE_ID &&
  reg.decl.name === SLOT &&
  typeof reg.comp === 'function'
check(
  'U4',
  'slots.register 恰调用 1 次，声明深等于 { key, name }（无 order/label/id 等多余键），第二参是函数组件',
  declOk,
  `regs=${run.regs.length} decl=${JSON.stringify(reg.decl)} keys=${JSON.stringify(declKeys)}`,
)

// ── U5 幂等：回调再触发 3 次仍只注册 1 次 ──
const cb0 = run.cbs[0]
for (let i = 0; i < 3; i += 1) cb0()
check('U5', '再触发注入回调 3 次，累计仍只有 1 次注册（mounted 守卫）', run.regs.length === 1, `regs=${run.regs.length}`)

// ── U6 卸载后重挂：清理函数 dispose 一次；再触发 → 累计 2 次注册 ──
const cleanup0 = cb0()
if (typeof cleanup0 === 'function') cleanup0()
const disposedOnce = (run.regs[0]?.disposed ?? 0) === 1
cb0()
check(
  'U6',
  '清理函数 dispose 恰触发 1 次；再触发注入回调后累计 2 次注册（卸载后可重挂）',
  disposedOnce && run.regs.length === 2,
  `disposed=${run.regs.map((r) => r.disposed).join(',')} regs=${run.regs.length}`,
)

// ── U7 不得注册第二个 slot；源码与产物里也不得出现侧栏/主面板槽位名 ──
const clientSrc = readFileSync(fileURLToPath(new URL('../src/client.tsx', import.meta.url)), 'utf8')
const clientLib = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
const forbiddenSlots = ['sidebar.panellist', 'main']
const forbiddenInSource = forbiddenSlots.filter((w) => clientSrc.includes(w))
const forbiddenInLib = forbiddenSlots.filter((w) => clientLib.includes(w))
check(
  'U7',
  "没有任何其它槽位：注入名与注册声明里都不含 sidebar.panellist / main，源码与产物全文也不含",
  run.injects.every((n) => n === SLOT) &&
    run.regs.every((r) => r.decl?.name === SLOT) &&
    forbiddenInSource.length === 0 &&
    forbiddenInLib.length === 0,
  `src=[${forbiddenInSource.join(',')}] lib=[${forbiddenInLib.join(',')}]`,
)

// ── 夹具 ──
const statusDead = {
  session: { result: 'dead', code: 7700, restrict_action: 'requestLogin', checked_at: '2026-11-30T04:33:15.000Z', checked_by: 'probe', endpoint: 'search' },
  token: { configured: true, length: 32, updated_at: '2026-11-07T14:00:00.000Z', age_hours: 566.1, mode: '0600', symlink: false },
  dev_id: { configured: true, length: 28, updated_at: '2026-11-07T14:00:00.000Z' },
  probe: { interval_min: 360, next_at: '2026-12-01T09:50:31.000Z', last_check_at: '2026-11-30T04:33:15.000Z', result: 'dead', elapsed_ms: 149 },
  last_ok_at: '2026-11-07T15:10:02.000Z',
  last_error: { at: '2026-11-30T04:33:15.000Z', stage: 'token_dead', text: '会话票已失效（code=7700）', endpoint: 'search' },
  import: { attempted_at: '2026-11-07T14:00:00.000Z', result: 'ok' },
  config: { timeout_ms: 20000, proxy_in_use: false, proxy_host: null, search_host: 'https://apapia-search-weblogic.manmanbuy.com' },
}

const statusAlive = {
  session: { result: 'alive', code: null, restrict_action: null, checked_at: '2026-11-30T04:40:00.000Z', checked_by: 'search', endpoint: 'search' },
  token: { configured: true, length: 32, updated_at: '2026-11-30T04:20:00.000Z', age_hours: 0.2, mode: '0600', symlink: false },
  dev_id: { configured: true, length: 28, updated_at: '2026-11-30T04:20:00.000Z' },
  probe: { interval_min: 360, next_at: '2026-12-01T09:50:31.000Z', last_check_at: '2026-11-30T04:40:00.000Z', result: 'alive', elapsed_ms: 171 },
  last_ok_at: '2026-11-30T04:40:00.000Z',
  last_error: null,
  import: { attempted_at: '2026-11-07T14:00:00.000Z', result: 'ok' },
  config: { timeout_ms: 20000, proxy_in_use: true, proxy_host: '127.0.0.1:7890', search_host: 'https://apapia-search-weblogic.manmanbuy.com' },
}

const statusUnknown = {
  ...statusAlive,
  session: { result: 'unknown' },
  probe: { interval_min: 360, next_at: null, last_check_at: null, result: null, elapsed_ms: null },
  last_ok_at: null,
}

const statusUnconfigured = {
  session: { result: 'unknown' },
  token: { configured: false, length: 0, updated_at: null, age_hours: null, mode: null, symlink: false },
  dev_id: { configured: false, length: 0, updated_at: null },
  probe: { interval_min: 360, next_at: null, last_check_at: null, result: null, elapsed_ms: null },
  last_ok_at: null,
  last_error: null,
  import: { attempted_at: '2026-11-30T04:20:00.000Z', result: 'source_missing' },
  config: { timeout_ms: 20000, proxy_in_use: false, proxy_host: null, search_host: 'https://apapia-search-weblogic.manmanbuy.com' },
}

const probeNowDead = {
  result: 'dead',
  stage: 'token_dead',
  code: 7700,
  restrict_action: 'requestLogin',
  where: ['data', 'result'],
  form: 'A',
  elapsed_ms: 149,
}

const noop = () => {}
const actions = {
  onToken: noop,
  onDevId: noop,
  onProxy: noop,
  onInterval: noop,
  onSave: noop,
  onProbe: noop,
  onReload: noop,
}

function render(over) {
  return renderToStaticMarkup(h(mod.ManmanbuySettingsView, { nowMs: NOW, ...actions, ...over }))
}

const htmlLoading = render({ status: null })
const htmlUnconfigured = render({ status: statusUnconfigured, intervalDraft: '360' })
const htmlDead = render({ status: statusDead, intervalDraft: '360', tokenDraft: LEAK_PROBE, devIdDraft: LEAK_PROBE_DEV })
const htmlAlive = render({ status: statusAlive, intervalDraft: '360' })
const htmlUnknown = render({ status: statusUnknown, intervalDraft: '360' })
const htmlLoadError = render({ status: null, statusError: 'network_error：连不上宿主 connection 服务' })
const htmlProbing = render({ status: statusDead, intervalDraft: '360', probing: true })
const htmlProbeNote = render({
  status: statusDead,
  intervalDraft: '360',
  probeNote: mod.__test.probeSentence(probeNowDead, 'token_dead', NOW),
  probeTone: 'err',
})

const inputTags = (html) => (html.match(/<input[^>]*>/g) ?? [])
const passwordTags = (html) => inputTags(html).filter((t) => /type="password"/.test(t))
const probeButtons = (html) => (html.match(/<button[^>]*>[^<]*(?:立即探测|探测中…)[^<]*<\/button>/g) ?? [])
const barOf = (html) => {
  const i = html.indexOf('data-testid="mmb-statusbar"')
  if (i < 0) return ''
  const end = html.indexOf('<header', i)
  return html.slice(i, end < 0 ? i + 900 : end)
}

// ── U8 字段与按钮 ──
check(
  'U8a',
  'alive 夹具：type="password" 输入框恰好 2 个（token、dev_id）',
  passwordTags(htmlAlive).length === 2,
  `实际 ${passwordTags(htmlAlive).length} 个`,
)
check(
  'U8b',
  'alive 夹具：<input 元素恰好 4 个（token / dev_id / proxy / 探针间隔）',
  inputTags(htmlAlive).length === 4,
  `实际 ${inputTags(htmlAlive).length} 个：${inputTags(htmlAlive).map((t) => (t.match(/id="([^"]+)"/) ?? [])[1]).join(',')}`,
)
check(
  'U8c',
  '有代理输入、探针间隔输入、「保存」按钮、「立即探测」按钮',
  /id="mmb-proxy"[^>]*type="text"|type="text"[^>]*id="mmb-proxy"/.test(htmlAlive) &&
    /id="mmb-interval"[^>]*type="number"|type="number"[^>]*id="mmb-interval"/.test(htmlAlive) &&
    /<button[^>]*>保存<\/button>/.test(htmlAlive) &&
    probeButtons(htmlAlive).length >= 1,
  `probe buttons=${probeButtons(htmlAlive).length}`,
)

// ── U9 无查询入口 ──
check(
  'U9a',
  '不含 <textarea / <svg / <canvas（没有曲线图、没有图标组件、没有大段输入）',
  !htmlDead.includes('<textarea') && !htmlDead.includes('<svg') && !htmlDead.includes('<canvas'),
)
check(
  'U9b',
  'HTML 不含「搜索」「曲线」（查询只经工具）',
  !htmlDead.includes('搜索') && !htmlDead.includes('曲线') && !htmlAlive.includes('搜索') && !htmlAlive.includes('曲线'),
  `dead: 搜索=${htmlDead.includes('搜索')} 曲线=${htmlDead.includes('曲线')}`,
)

// ── U10 dead 状态条 ──
const barIdx = htmlDead.indexOf('data-testid="mmb-statusbar"')
const firstInputIdx = htmlDead.indexOf('<input')
check(
  'U10',
  'dead：状态条在卡片顶部（第一个 <input 之前），文案含「会话票已失效」与「填新票」',
  barIdx >= 0 &&
    firstInputIdx > barIdx &&
    htmlDead.includes('会话票已失效') &&
    htmlDead.includes('填新票') &&
    htmlDead.includes('restrictAction=requestLogin'),
  `bar@${barIdx} input@${firstInputIdx}`,
)

// ── U11 未配置 ──
check('U11', 'token 未配置：状态条文案含「未配置」', barOf(htmlUnconfigured).includes('未配置'), barOf(htmlUnconfigured).slice(0, 120))

// ── U12 alive ──
const barAlive = barOf(htmlAlive)
check('U12', 'alive：状态条含「有效」且不出现「失效」', barAlive.includes('有效') && !barAlive.includes('失效'), barAlive.slice(0, 120))

// ── U13 unknown 且已配置 ──
check(
  'U13',
  'unknown 且已配置：状态条含「尚未探测」',
  barOf(htmlUnknown).includes('尚未探测'),
  barOf(htmlUnknown).slice(0, 120),
)

// ── U14 状态区夹具 ──
const statusBits = ['票龄', '566.1', '上次业务成功', '最近错误', '探针结果', 'token_dead', 'requestLogin']
check(
  'U14',
  '状态区渲染票龄数值、上次业务成功、最近错误 stage、requestLogin',
  statusBits.every((m) => htmlDead.includes(m)),
  `缺 ${statusBits.filter((m) => !htmlDead.includes(m)).join(',')}`,
)
check(
  'U14b',
  '状态区是人话：不含 JSON 片段，且导入结果翻译成人话（原值留括号）',
  !htmlDead.includes('{"') &&
    !htmlDead.includes('":') &&
    htmlDead.includes('已从旧 Hermes 凭证一次性只读导入') &&
    htmlDead.includes('（ok）') &&
    htmlDead.includes('直连'),
)

// ── U15 密码框无 value；未配置时探测按钮禁用 ──
const pw = passwordTags(htmlUnconfigured)
const unconfProbeBtns = probeButtons(htmlUnconfigured)
check(
  'U15',
  '密码框没有 value 属性；token 未配置夹具下「立即探测」按钮 disabled',
  pw.length === 2 && pw.every((t) => !/\svalue=/.test(t)) && unconfProbeBtns.length >= 1 && unconfProbeBtns.every((b) => /\sdisabled(=|\s|>)/.test(b)),
  `pw=${pw.length} probe=${unconfProbeBtns.filter((b) => !/\sdisabled(=|\s|>)/.test(b)).join('|')}`,
)

// ── U16 掩码 ──
check(
  'U16',
  'token 已配置：渲染出「••••」、长度 32 与更新时间',
  htmlDead.includes('••••') && htmlDead.includes('32 位') && htmlDead.includes('更新于 2026-11-07 22:00'),
)

// ── U17 样式只用主题 token ──
/** 剥掉 var(--x, 回退值)：回退值是宿主没装 token 时的兜底，按契约 §12.7 允许。 */
function stripVarFallbacks(css) {
  let out = ''
  let i = 0
  while (i < css.length) {
    const start = css.indexOf('var(', i)
    if (start < 0) {
      out += css.slice(i)
      break
    }
    out += css.slice(i, start)
    let depth = 0
    let j = start + 3
    for (; j < css.length; j += 1) {
      if (css[j] === '(') depth += 1
      else if (css[j] === ')') {
        depth -= 1
        if (depth === 0) { j += 1; break }
      }
    }
    if (depth !== 0) {
      out += css.slice(start)
      break
    }
    i = j
  }
  return out
}
const css = typeof mod.MMB_CSS === 'string' ? mod.MMB_CSS : ''
const allHtml = [htmlLoading, htmlUnconfigured, htmlDead, htmlAlive, htmlUnknown, htmlLoadError, htmlProbing, htmlProbeNote]
const hardcoded = stripVarFallbacks(css).match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g)
const inlineColor = allHtml.join('\n').match(/style="[^"]*(#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\()/g)
check(
  'U17',
  '样式文本无硬编码色值（var() 回退值除外），HTML 无内联色值',
  css !== '' && hardcoded === null && inlineColor === null,
  `css=${JSON.stringify(hardcoded?.slice(0, 5) ?? null)} inline=${JSON.stringify(inlineColor?.slice(0, 3) ?? null)}`,
)
const usedTokens = [...new Set((css.match(/--dsw-alias-[a-z0-9-]+/g) ?? []))]
check('U17b', '颜色全部经 --dsw-alias-* 主题 token（≥8 个不同 token）', usedTokens.length >= 8, `${usedTokens.length} 个`)

// ── U18 票明文不泄漏 ──
check(
  'U18',
  '全部渲染结果都不含夹具票 / 夹具 dev_id 明文',
  allHtml.every((x) => !x.includes(LEAK_PROBE) && !x.includes(LEAK_PROBE_DEV)),
)

// ── U19 加载态 / 拉取失败态 ──
check('U19a', '状态拉取中：含加载文案', htmlLoading.includes('正在读取状态'))
check(
  'U19b',
  '状态拉取失败：含错误文案与「重试」',
  htmlLoadError.includes('读不到状态') &&
    htmlLoadError.includes('network_error：连不上宿主 connection 服务') &&
    /<button[^>]*>重试<\/button>/.test(htmlLoadError),
)

// ── U20 探测进行中禁用 ──
const probingBtns = probeButtons(htmlProbing)
check(
  'U20',
  '探测进行中：「立即探测」按钮 disabled 且文案变「探测中…」',
  probingBtns.length >= 1 && probingBtns.every((b) => /\sdisabled(=|\s|>)/.test(b)) && htmlProbing.includes('探测中…'),
  `buttons=${probingBtns.join('|')}`,
)

// ── 附加：探测结论句（死票必须被判成红色结论，不能被 HTTP 200 骗成绿色） ──
const T = mod.__test ?? {}
check(
  'U-E1',
  '探测结论（信封 stage=token_dead）被判为「已失效」并指向填新票，含 code / restrictAction / 毫秒',
  T.probeSentence?.(probeNowDead, 'token_dead', NOW)?.includes('探测结论：已失效') === true &&
    T.probeSentence?.(probeNowDead, 'token_dead', NOW)?.includes('code 7700') === true &&
    T.probeSentence?.(probeNowDead, 'token_dead', NOW)?.includes('restrictAction=requestLogin') === true &&
    T.probeSentence?.(probeNowDead, 'token_dead', NOW)?.includes('149ms') === true &&
    T.probeSentence?.(probeNowDead, 'token_dead', NOW)?.includes('请把新票填进') === true,
  String(T.probeSentence?.(probeNowDead, 'token_dead', NOW)),
)
check(
  'U-E2',
  '探测结论（网络问题）：明说「不代表票失效」',
  T.probeSentence?.({ result: 'error', stage: 'network_error', code: null, restrict_action: null, elapsed_ms: 0 }, 'network_error', NOW)?.includes('不代表票失效') === true,
)
check(
  'U-E3',
  '掩码行 / 票龄 / 导入 / 结果 / 时间文案的纯函数行为',
  T.maskLine?.(false, 0, null)?.includes('未配置') === true &&
    T.maskLine?.(true, 32, '2026-11-07T14:00:00.000Z') === '••••（32 位） · 更新于 2026-11-07 22:00' &&
    T.ageText?.(statusDead.token)?.includes('约 566.1 小时') === true &&
    T.ageText?.(statusDead.token)?.includes('约 23.6 天') === true &&
    T.ageText?.(statusDead.token)?.includes('不是服务端剩余寿命') === true &&
    T.ageText?.(statusUnconfigured.token)?.includes('尚无') === true &&
    T.importText?.({ result: 'ok', attempted_at: '2026-11-07T14:00:00.000Z' }, NOW)?.includes('已从旧 Hermes 凭证一次性只读导入') === true &&
    T.importText?.({ result: 'source_missing' }, NOW)?.includes('没有找到旧凭证文件') === true &&
    T.importText?.(null, NOW) === '未尝试' &&
    T.resultText?.('alive') === '有效' &&
    T.resultText?.('dead') === '已失效' &&
    T.resultText?.(null) === '未探测' &&
    T.sessionLabel?.('alive') === '会话票有效' &&
    T.sessionLabel?.('dead') === '会话票已失效' &&
    T.sessionLabel?.('unknown') === '尚未探测' &&
    T.fmtLocal?.('2026-11-30T04:33:15.000Z') === '2026-11-30 12:33' &&
    T.relTime?.('2026-11-30T01:00:00.000Z', Date.parse('2026-11-30T04:00:00.000Z')) === '3 小时前' &&
    T.whenText?.('2026-11-30T04:00:00.000Z', Date.parse('2026-11-30T05:00:00.000Z')) === '2026-11-30 12:00（1 小时前）' &&
    T.relFuture?.('2026-12-01T09:50:31.000Z', NOW) === '21 小时后' &&
    T.relFuture?.('2026-11-30T12:33:15.000Z', NOW) === '已到点' &&
    T.relFuture?.('nope', NOW) === '' &&
    T.proxyLooksOk?.('') === true &&
    T.proxyLooksOk?.('http://127.0.0.1:7890') === true &&
    T.proxyLooksOk?.('ftp://127.0.0.1:21') === false &&
    T.proxyLooksOk?.('127.0.0.1:7890') === false &&
    T.TOKEN_RE?.test('a'.repeat(32)) === true &&
    T.TOKEN_RE?.test('a'.repeat(15)) === false &&
    T.DEV_ID_RE?.test('b'.repeat(28)) === true &&
    T.DEV_ID_RE?.test('') === false,
  `mask=${String(T.maskLine?.(true, 32, '2026-11-07T14:00:00.000Z'))}`,
)
check('U-E4', '同一夹具重复渲染逐字节相同（SSR 可复现）', render({ status: statusDead, intervalDraft: '360' }) === render({ status: statusDead, intervalDraft: '360' }))

// ── U21（t13 R-2a）：unknown 时状态区「无法判定」中性态，不得渲染成绿色/有效 ──
const statusProbeUnknown = {
  ...statusUnknown,
  probe: { interval_min: 360, next_at: null, last_check_at: '2026-11-30T05:00:00.000Z', result: 'unknown', elapsed_ms: 120 },
  last_error: { at: '2026-11-30T05:00:00.000Z', stage: 'unexpected_response', text: '响应形态不符预期（顶层 object，没有可用的 searchData）', endpoint: 'search' },
}
const htmlProbeUnknown = render({ status: statusProbeUnknown, intervalDraft: '360' })
const barClassOf = (html) => (html.match(/class="(mmb-statusbar[^"]*)"/) ?? [])[1] ?? ''
const barUnknown = barOf(htmlProbeUnknown)
check(
  'U21',
  'unknown + unexpected_response：状态条文案为「无法判定：上游响应形态异常」中性色，不得是「尚未探测」/绿色/有效',
  barUnknown.includes('无法判定：上游响应形态异常') &&
    !barUnknown.includes('尚未探测') &&
    !barUnknown.includes('有效') &&
    !barClassOf(htmlProbeUnknown).includes('ok'),
  `bar=${barClassOf(htmlProbeUnknown)} text=${barUnknown.replace(/<[^>]*>/g, '').slice(0, 120)}`,
)

// ── U22（v1.4 §12.6）：其它错误（network_error）也不得显示「尚未探测」──
const statusNetError = {
  ...statusUnknown,
  probe: { interval_min: 360, next_at: null, last_check_at: '2026-11-30T05:10:00.000Z', result: 'error', elapsed_ms: 900 },
  last_error: { at: '2026-11-30T05:10:00.000Z', stage: 'network_error', text: '网络异常（直连）：getaddrinfo ENOTFOUND', endpoint: 'search' },
}
const htmlNetError = render({ status: statusNetError, intervalDraft: '360' })
const barNetError = barOf(htmlNetError)
check(
  'U22',
  'unknown + network_error：状态条为「无法判定」+ stage，中性色，不得是「尚未探测」',
  barNetError.includes('无法判定') && barNetError.includes('network_error') && !barNetError.includes('尚未探测') && !barClassOf(htmlNetError).includes('ok'),
  `bar=${barClassOf(htmlNetError)} text=${barNetError.replace(/<[^>]*>/g, '').slice(0, 120)}`,
)

// ── S1（t13 R-3）：保存提示的色调跟探测结论一致（dead 不得再是绿色） ──
const saveClassOf = (html) => (html.match(/class="(mmb-msg[^"]*)"[^>]*data-testid="mmb-save-ok"/) ?? [])[1] ?? ''
const htmlSaveDead = render({ status: statusDead, intervalDraft: '360', saveMessage: '已写入；探测结果：已失效', saveTone: 'bad' })
const htmlSaveAlive = render({ status: statusAlive, intervalDraft: '360', saveMessage: '已写入；探测结果：有效', saveTone: 'ok' })
const htmlSaveNeutral = render({ status: statusDead, intervalDraft: '360', saveMessage: '已写入；探测结果：不确定', saveTone: 'warn' })
check(
  'S1a',
  '保存提示 dead → 红色（bad），不是绿色成功样式',
  saveClassOf(htmlSaveDead).includes('bad') && !saveClassOf(htmlSaveDead).includes('ok'),
  saveClassOf(htmlSaveDead),
)
check(
  'S1b',
  '保存提示 alive → 绿色（ok）；error/skipped → 中性（既非 ok 也非 bad）',
  saveClassOf(htmlSaveAlive).includes('ok') && !saveClassOf(htmlSaveNeutral).includes('ok') && !saveClassOf(htmlSaveNeutral).includes('bad'),
  `alive=${saveClassOf(htmlSaveAlive)} neutral=${saveClassOf(htmlSaveNeutral)}`,
)

// ── 附加：客户端用的路由必须是契约 §12.3 的 3 条 ──
const clientApis = [...clientSrc.matchAll(/^ {2}(\w+): '(\/api\/[^']+)',$/gm)].map((m) => m[2])
const CONTRACT_ROUTES = [
  '/api/dsh-plugin-manmanbuy/status',
  '/api/dsh-plugin-manmanbuy/settings',
  '/api/dsh-plugin-manmanbuy/probe',
]
const routesSrc = readFileSync(fileURLToPath(new URL('../src/routes.ts', import.meta.url)), 'utf8')
const serverHasProbe = /ROUTE_PREFIX\}\/probe/.test(routesSrc)
const serverHasQueryRoutes = /ROUTE_PREFIX\}\/(search|trend|prom)/.test(routesSrc)
check(
  'U-E5',
  '卡片只打契约 §12.3 的三条路由（status / settings / probe），没有 search / trend / prom',
  clientApis.length === 3 &&
    CONTRACT_ROUTES.every((p) => clientApis.includes(p)) &&
    !clientApis.some((p) => /\/(search|trend|prom)$/.test(p)),
  JSON.stringify(clientApis),
)
if (!serverHasProbe || serverHasQueryRoutes) {
  // 服务端路由是另一条任务线（t4）的交付面：这里如实报出差异，不把自己的验收染红。
  console.log(
    `  ! 服务端路由尚未同步契约 §12.3：${serverHasProbe ? '' : '缺 POST /probe；'}${serverHasQueryRoutes ? '仍有 search/trend/prom 路由（应删）；' : ''}` +
      '客户端已按契约实现，服务端同步后自动一致。',
  )
}

// ── 预览（亮/暗双主题，人眼复核） ──
if (!process.argv.includes('--no-preview')) {
  // 宿主 ui-theme 的真实 token 值（亮/暗两套）。预览必须注入它们，
  // 否则只能看到 CSS 兜底色，等于没验证主题适配。
  const LIGHT = `--dsw-alias-bg-base:#fff;--dsw-alias-bg-layer-1:#fff;--dsw-alias-bg-layer-2:#fff;
    --dsw-alias-label-primary:#0f1115;--dsw-alias-label-secondary:#61666b;
    --dsw-alias-border-l2:rgba(0,0,0,.10);--dsw-alias-border-l3:rgba(0,0,0,.12);
    --dsw-alias-brand-primary:#0f1115;--dsw-alias-button-primary-fill:#0f1115;
    --dsw-alias-label-primary-foreground:#fff;
    --dsw-alias-state-success-primary:#22c55e;--dsw-alias-state-warn-primary:#f59e0b;
    --dsw-alias-state-error-primary:#ec1313;`
  const DARK = `--dsw-alias-bg-base:#151517;--dsw-alias-bg-layer-1:#232324;--dsw-alias-bg-layer-2:#2c2c2e;
    --dsw-alias-label-primary:#f9fafb;--dsw-alias-label-secondary:#a8adb5;
    --dsw-alias-border-l2:rgba(255,255,255,.12);--dsw-alias-border-l3:rgba(255,255,255,.16);
    --dsw-alias-brand-primary:#f9fafb;--dsw-alias-button-primary-fill:#f9fafb;
    --dsw-alias-label-primary-foreground:#151517;
    --dsw-alias-state-success-primary:#22c55e;--dsw-alias-state-warn-primary:#f59e0b;
    --dsw-alias-state-error-primary:#f25a5a;`

  const page = (label, body, scheme) => `<section class="preview"><h2>${label}</h2>
<div class="frame ${scheme}">${body}</div></section>`

  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>慢慢买 · 设置卡离线渲染预览（亮/暗双主题）</title>
<style>
  body{margin:0;background:#0f1012;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,"PingFang SC","Microsoft YaHei",sans-serif;
    padding:28px 20px 60px;color:#8b93a1}
  .preview{max-width:960px;margin:0 auto 28px}
  .preview h2{font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;margin:0 0 10px 4px;color:#7c8492}
  .frame{border:1px solid #2b2b31;border-radius:16px;padding:18px 20px;background:var(--dsw-alias-bg-base)}
  .frame.light{color-scheme:light;${LIGHT}}
  .frame.dark{color-scheme:dark;${DARK}}
</style></head><body>
${page('① 加载中（亮色）', htmlLoading, 'light')}
${page('② 未配置票（亮色）', htmlUnconfigured, 'light')}
${page('③ 票已失效 + 状态区（亮色）', htmlDead, 'light')}
${page('④ 票已失效 + 探测结论（暗色）', htmlProbeNote, 'dark')}
${page('⑤ 票有效 + 走代理（暗色）', htmlAlive, 'dark')}
${page('⑥ 尚未探测（亮色）', htmlUnknown, 'light')}
${page('⑦ 状态拉取失败（亮色）', htmlLoadError, 'light')}
</body></html>`
  mkdirSync(fileURLToPath(new URL('../preview', import.meta.url)), { recursive: true })
  const out = fileURLToPath(new URL('../preview/index.html', import.meta.url))
  writeFileSync(out, html, 'utf8')
  console.log('预览已写入', out)
}

// ── 汇总 ──
const failed = results.filter((r) => !r.ok)
console.log('')
console.log(`smoke:client ${results.length - failed.length}/${results.length} 通过`)
if (failed.length > 0) {
  console.log('失败项:', failed.map((r) => r.id).join(','))
  process.exitCode = 1
}
