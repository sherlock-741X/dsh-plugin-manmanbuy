#!/usr/bin/env node
/** 装机 / 回滚（契约 §15）。web profile 由 **pnpm** 管理（有 pnpm-lock.yaml、无 package-lock.json）。
 *
 *  装机要做对三件事：
 *    1. 两处都写包名：`dependencies` 与 `dsh.profile.bundles`（缺一处宿主不加载——F-6）；
 *    2. 先带时间戳备份 `package.json` 与 `pnpm-lock.yaml`，写完逐键核对「其余键值与备份完全相同」，
 *       任何不符立刻用备份覆盖回去；
 *    3. 用 `pnpm install`（**不用 npm install**，也不用 pnpm add——后者会重排整个文件）。
 *
 *  用法：
 *    node scripts/install-profile.mjs [--dry-run] [--profile web] [--repo <path>]
 *    node scripts/install-profile.mjs --rollback <stamp> [--dry-run]
 *
 *  退出码：0 成功/已安装；2 前置条件不满足（不写任何东西）；3 备份失败；
 *          4 写完核对不符（已回滚）；5 pnpm install 失败（已回滚）；6 链接解析不符（已回滚）。
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const PKG = 'dsh-plugin-manmanbuy'
const argv = process.argv.slice(2)

if (argv.includes('--help') || argv.includes('-h')) {
  console.log('用法: node scripts/install-profile.mjs [--dry-run] [--profile web] [--repo <path>]')
  console.log('      node scripts/install-profile.mjs --rollback <stamp> [--dry-run]')
  process.exit(0)
}

function argOf(name, fallback) {
  const i = argv.indexOf(name)
  if (i === -1) return fallback
  const v = argv[i + 1]
  return typeof v === 'string' && !v.startsWith('--') ? v : fallback
}
const DRY = argv.includes('--dry-run')
const PROFILE = argOf('--profile', 'web')
const ROLLBACK = argOf('--rollback', '')
const REPO_PATH = resolve(argOf('--repo', REPO))
const DSH_HOME = process.env.DSH_HOME && process.env.DSH_HOME.length > 0 ? process.env.DSH_HOME : join(homedir(), '.dsh')
const PROFILE_DIR = join(DSH_HOME, 'profiles', PROFILE)
const PROFILE_PKG = join(PROFILE_DIR, 'package.json')
const PROFILE_LOCK = join(PROFILE_DIR, 'pnpm-lock.yaml')

const SUFFIX = '-manmanbuy'
function stampNow() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}
function bakPath(file, stamp) {
  return `${file}.bak-${stamp}${SUFFIX}`
}

function log(msg = '') {
  console.log(msg)
}
function fail(code, msg) {
  console.error(`[install-profile] ${msg}`)
  process.exit(code)
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}
function detectIndent(text) {
  const m = /^\{\r?\n([ \t]+)"/.exec(text)
  return m === null ? '  ' : m[1]
}
function atomicWriteJson(path, value, indent, trailingNewline) {
  const text = JSON.stringify(value, null, indent) + (trailingNewline ? '\n' : '')
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`
  writeFileSync(tmp, text, 'utf8')
  renameSync(tmp, path)
}

function pnpm(args, cwd) {
  const r = spawnSync('pnpm', args, { cwd, stdio: 'inherit', env: { ...process.env, CI: process.env.CI ?? '' }, timeout: 15 * 60_000 })
  if (r.error) {
    log(`[install-profile] pnpm ${args.join(' ')} 无法执行：${String(r.error.message)}`)
    return 127
  }
  return r.status ?? 1
}

function pnpmVersion() {
  const r = spawnSync('pnpm', ['--version'], { encoding: 'utf8', timeout: 60_000 })
  return r.status === 0 ? String(r.stdout).trim() : null
}

// ------------------------------------------------------------------ 回滚
function rollback(stamp, { dry }) {
  const pkgBak = bakPath(PROFILE_PKG, stamp)
  const lockBak = bakPath(PROFILE_LOCK, stamp)
  if (!existsSync(pkgBak)) fail(2, `找不到备份 ${pkgBak}；不做任何事（N-15g）`)
  const backupJson = readJson(pkgBak)
  const currentJson = existsSync(PROFILE_PKG) ? readJson(PROFILE_PKG) : null
  const devDepOf = (j) => (j && j.dependencies ? j.dependencies[PKG] ?? null : null)
  const hasBundle = (j) => Boolean(j && j.dsh && j.dsh.profile && Array.isArray(j.dsh.profile.bundles) && j.dsh.profile.bundles.includes(PKG))

  log(`== 回滚 ${PKG}（profile=${PROFILE}，stamp=${stamp}）==`)
  log(`profile:     ${PROFILE_DIR}`)
  log(`备份:        ${pkgBak}${existsSync(lockBak) ? `\n             ${lockBak}` : '（无 lock 备份）'}`)
  log(`当前状态:    dependencies[${PKG}]=${String(devDepOf(currentJson))} / bundles 含包名=${hasBundle(currentJson)}`)
  log('')
  const cmds = [
    `cd ${PROFILE_DIR}`,
    `cp ${pkgBak} package.json`,
    existsSync(lockBak) ? `cp ${lockBak} pnpm-lock.yaml` : null,
    'pnpm install',
    '# 重启 dsh web 后生效；数据目录不删（token / dev_id 是机器资产，N-15f）',
  ].filter(Boolean)
  log('将执行：')
  for (const c of cmds) log(`  ${c}`)
  if (dry) {
    log('\n[dry-run] 零写入：以上命令没有执行。')
    return 0
  }
  copyFileSync(pkgBak, PROFILE_PKG)
  if (existsSync(lockBak)) copyFileSync(lockBak, PROFILE_LOCK)
  const code = pnpm(['install'], PROFILE_DIR)
  if (code !== 0) fail(5, `pnpm install 失败（退出码 ${code}）；package.json 已用备份覆盖，node_modules 可能残留 ${PKG}`)
  const restored = readFileSync(PROFILE_PKG, 'utf8')
  const wantBytes = readFileSync(pkgBak, 'utf8')
  if (restored !== wantBytes) fail(4, '回滚后 package.json 与备份不是逐字节相同')
  log(`\n已回滚：package.json 与备份逐字节相同；lock=${
    existsSync(lockBak) ? '已覆盖' : '未备份（未改动）'
  }`)
  log('重启 dsh web 后生效（脚本不会自动重启宿主，N-15a）。')
  return 0
}

// ------------------------------------------------------------------ 正常装机
function main() {
  const pnpmV = pnpmVersion()
  if (pnpmV === null) fail(2, '找不到 pnpm：web profile 由 pnpm 管理（F-5），装/回滚都必须用它')

  // 1) profile 定位与结构校验
  if (!existsSync(PROFILE_PKG)) fail(2, `找不到 profile package.json：${PROFILE_PKG}`)
  const originalText = readFileSync(PROFILE_PKG, 'utf8')
  let original
  try {
    original = JSON.parse(originalText)
  } catch (e) {
    fail(2, `profile package.json 不是合法 JSON：${String(e && e.message)}`)
  }
  if (!original || typeof original !== 'object') fail(2, 'profile package.json 顶层不是对象')
  if (!original.dsh || !original.dsh.profile || !Array.isArray(original.dsh.profile.bundles)) {
    fail(2, 'profile package.json 里 dsh.profile.bundles 不是数组：不写任何东西')
  }
  if (!original.dependencies || typeof original.dependencies !== 'object') fail(2, 'profile package.json 里 dependencies 不是对象')

  // 2) 仓库已构建
  const libIndex = join(REPO_PATH, 'lib', 'index.js')
  const libClient = join(REPO_PATH, 'lib', 'client.js')
  if (!existsSync(libIndex) || !existsSync(libClient)) {
    fail(2, `仓库还没构建（缺 ${existsSync(libIndex) ? '' : 'lib/index.js '}${existsSync(libClient) ? '' : 'lib/client.js'}）：先 cd ${REPO_PATH} && npm run build`)
  }

  const depSpec = `link:${REPO_PATH}`
  const hasDep = original.dependencies[PKG] === depSpec
  const hasBundle = original.dsh.profile.bundles.includes(PKG)

  log(`== 装机 ${PKG} → profile ${PROFILE} ==`)
  log(`profile:   ${PROFILE_DIR}`)
  log(`仓库:      ${REPO_PATH}`)
  log(`pnpm:      ${pnpmV}`)
  log(`现状:      dependencies[${PKG}]=${String(original.dependencies[PKG] ?? '(无)')} / bundles 含包名=${hasBundle}`)

  // 3) 幂等
  if (hasDep && hasBundle) {
    log('\n已安装（dependencies 与 dsh.profile.bundles 两处都有包名）：不做任何改动。')
    const linkPath = join(PROFILE_DIR, 'node_modules', PKG)
    if (existsSync(linkPath)) log(`解析:      ${linkPath} → ${safeRealpath(linkPath)}`)
    log('如需回滚：node scripts/install-profile.mjs --rollback <stamp>（stamp 见装机时的输出）')
    return 0
  }

  const stamp = stampNow()
  const pkgBak = bakPath(PROFILE_PKG, stamp)
  const lockBak = bakPath(PROFILE_LOCK, stamp)
  const hasLock = existsSync(PROFILE_LOCK)

  // 4) dry-run：只打印计划，零写入
  if (DRY) {
    log('')
    log('[dry-run] 将要做的改动（零写入）：')
    log(`  1) 备份: cp ${PROFILE_PKG} ${pkgBak}`)
    log(`  2) 备份: ${hasLock ? `cp ${PROFILE_LOCK} ${lockBak}` : `(无 ${PROFILE_LOCK}，跳过 lock 备份)`}`)
    log(`  3) 写 package.json: dependencies["${PKG}"] = "${depSpec}"${hasDep ? '（已存在，跳过）' : ''}`)
    log(`  4) 写 package.json: dsh.profile.bundles 追加 "${PKG}"${hasBundle ? '（已存在，跳过）' : ''}`)
    log(`  5) 安装: cd ${PROFILE_DIR} && pnpm install`)
    log(`  6) 校验: node_modules/${PKG} 解析到 ${REPO_PATH}`)
    log('')
    log('回滚命令（装完后照抄即可）：')
    log(`  cd ${PROFILE_DIR}`)
    log(`  cp ${pkgBak} package.json`)
    if (hasLock) log(`  cp ${lockBak} pnpm-lock.yaml`)
    log('  pnpm install')
    log(`  # 或一条命令：node ${join(REPO_PATH, 'scripts', 'install-profile.mjs')} --rollback ${stamp}`)
    log('\n[dry-run] 结束：没有写任何文件。')
    return 0
  }

  // 5) 备份
  try {
    copyFileSync(PROFILE_PKG, pkgBak)
    if (hasLock) copyFileSync(PROFILE_LOCK, lockBak)
  } catch (e) {
    fail(3, `备份失败：${String(e && e.message)}；不继续`)
  }
  log(`\n已备份：${pkgBak}${hasLock ? `\n         ${lockBak}` : ''}`)

  // 6) 写 package.json（原子写、保持缩进），写完逐键核对
  const indent = detectIndent(originalText)
  const trailingNewline = originalText.endsWith('\n')
  const expected = JSON.parse(originalText)
  expected.dependencies = { ...expected.dependencies, [PKG]: depSpec }
  // 依赖键按字母序排，与 profile 现有习惯一致
  expected.dependencies = Object.fromEntries(Object.entries(expected.dependencies).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  if (!expected.dsh.profile.bundles.includes(PKG)) expected.dsh.profile.bundles.push(PKG)

  function restoreFromBackup() {
    try {
      copyFileSync(pkgBak, PROFILE_PKG)
      if (hasLock) copyFileSync(lockBak, PROFILE_LOCK)
      log(`[install-profile] 已用备份恢复到装机前状态：${pkgBak}`)
    } catch (e) {
      console.error(`[install-profile] 恢复备份失败，请手工执行：cp ${pkgBak} ${PROFILE_PKG}（${String(e && e.message)}）`)
    }
  }

  try {
    atomicWriteJson(PROFILE_PKG, expected, indent, trailingNewline)
  } catch (e) {
    restoreFromBackup()
    fail(4, `写 package.json 失败：${String(e && e.message)}`)
  }
  const written = JSON.parse(readFileSync(PROFILE_PKG, 'utf8'))
  if (JSON.stringify(written) !== JSON.stringify(expected)) {
    restoreFromBackup()
    fail(4, '写完核对不符（除新增的两处外还有别的键变了）：已回滚')
  }
  const writtenText = readFileSync(PROFILE_PKG, 'utf8')
  if (!writtenText.trimEnd().endsWith('}') || (trailingNewline && !writtenText.endsWith('\n'))) {
    restoreFromBackup()
    fail(4, '写出的 package.json 尾行不合预期：已回滚')
  }
  log(`已写入：dependencies["${PKG}"] = "${depSpec}"`)
  log(`已写入：dsh.profile.bundles += "${PKG}"`)

  // 7) pnpm install
  log(`\n$ cd ${PROFILE_DIR} && pnpm install`)
  const code = pnpm(['install'], PROFILE_DIR)
  if (code !== 0) {
    log('[install-profile] pnpm install 失败：开始回滚…')
    restoreFromBackup()
    const undo = pnpm(['install'], PROFILE_DIR)
    fail(5, `pnpm install 退出码 ${code}（回滚后 pnpm install 退出码 ${undo}）`)
  }

  // 8) 解析校验
  const linkPath = join(PROFILE_DIR, 'node_modules', PKG)
  if (!existsSync(linkPath)) {
    log(`[install-profile] node_modules/${PKG} 不存在：开始回滚…`)
    restoreFromBackup()
    pnpm(['install'], PROFILE_DIR)
    fail(6, `安装后 node_modules/${PKG} 不存在（已回滚）`)
  }
  const resolved = safeRealpath(linkPath)
  if (resolved !== REPO_PATH) {
    log(`[install-profile] 解析不符：${resolved} ≠ ${REPO_PATH}：开始回滚…`)
    restoreFromBackup()
    pnpm(['install'], PROFILE_DIR)
    fail(6, `node_modules/${PKG} 解析到 ${resolved}，期望 ${REPO_PATH}（已回滚）`)
  }
  log(`\n校验通过：node_modules/${PKG} → ${resolved}`)

  // 9) 打印回滚命令（不自动重启宿主）
  log('')
  log(`已安装 ${PKG}。回滚命令（照抄即可）：`)
  log(`  cd ${PROFILE_DIR}`)
  log(`  cp ${pkgBak} package.json`)
  if (hasLock) log(`  cp ${lockBak} pnpm-lock.yaml`)
  log('  pnpm install')
  log(`  # 或一条命令：node ${join(REPO_PATH, 'scripts', 'install-profile.mjs')} --rollback ${stamp}`)
  log('')
  log('注意：需重启 `dsh web` 生效（脚本不自动重启，N-15a）；回滚不删数据目录（N-15f）。')
  log(`stamp=${stamp}`)
  return 0
}

function safeRealpath(p) {
  try {
    return realpathSync(p)
  } catch {
    return '(无法解析)'
  }
}

if (ROLLBACK !== '') process.exit(rollback(ROLLBACK, { dry: DRY }))
process.exit(main())
