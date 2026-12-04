/** 一次性只读导入（契约 §8.3–§8.6）。
 *
 *  **全仓唯一允许出现旧凭证路径的源码文件**（I-8.6a/c）：tools / routes / probe / endpoints / client
 *  都不得出现那个字面量，也不得 import 本文件；启动期只有 `index.ts` 按条件调一次。
 *
 *  对来源文件只做 `readFile` + `stat`：不写、不改权限、不 rename、不建链接、不删除（I-8.6d）。
 *  只取 `session` 与 `dev_id` 两个字段，不整文件拷贝（来源文件将来可能多出别的键）。
 *  mtime 继承：来源文件的 mtime 近似「上一次换票时间」，状态卡的票龄才不会一律显示 0 小时。
 */
import { readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DEV_ID_RE, SESSION_RE, errText } from './shared.js'
import { atomicWrite, atomicWriteExclusive, devIdPath, lexists, loadState, logLine, patchState, tokenPath } from './store.js'

/** 旧凭证文件的内置默认值（这个字面量只允许出现在本文件）。 */
export const LEGACY_SOURCE_DEFAULT = join(homedir(), '.hermes', 'secrets', 'manmanbuy.json')

export interface ImportCfg {
  dataDir?: string
  importFromHermes?: boolean
  importSourcePath?: string
}

export type ImportResult =
  | 'ok'
  | 'disabled'
  | 'already_attempted'
  | 'token_exists'
  | 'source_missing'
  | 'source_unreadable'
  | 'parse_error'
  | 'field_missing'
  | 'field_invalid'
  | 'skipped_token_exists'

export interface ImportOutcome {
  evaluated: boolean
  result: ImportResult
}

function sourcePathOf(cfg: ImportCfg): string {
  const custom = typeof cfg.importSourcePath === 'string' ? cfg.importSourcePath.trim() : ''
  return custom !== '' ? custom : LEGACY_SOURCE_DEFAULT
}

/** 写导入记录：评估过（无论成败）就写 attempted_at，之后永不再评估（I-8.4a）。 */
function record(cfg: ImportCfg, result: ImportResult): void {
  const at = new Date().toISOString()
  patchState(cfg, (st) => {
    st.import = { attempted_at: at, result, ...(result === 'ok' ? { from: 'legacy-credential' } : {}) }
  })
}

/**
 * 评估并（最多一次）执行导入。不抛错、不阻断插件启动：失败只落 state.import.result。
 *
 * 触发条件四条全部成立才评估：importFromHermes !== false、从未评估过、token.txt 不存在、
 * 来源路径存在。
 */
export function ensureLegacyImport(cfg: ImportCfg): ImportOutcome {
  if (cfg.importFromHermes === false) return { evaluated: false, result: 'disabled' }
  const st = loadState(cfg)
  if (st.import !== undefined && typeof st.import.attempted_at === 'string' && st.import.attempted_at !== '') {
    return { evaluated: false, result: 'already_attempted' }
  }
  // 「存在但内容为空」不算缺失：那是用户或上一次写入留下的明确状态。
  if (lexists(tokenPath(cfg))) return { evaluated: false, result: 'token_exists' }

  const src = sourcePathOf(cfg)
  let raw = ''
  let mtimeMs: number | undefined
  try {
    const stt = statSync(src)
    mtimeMs = stt.mtimeMs
  } catch {
    record(cfg, 'source_missing')
    logLine(cfg, '旧凭证文件不存在，跳过一次性导入')
    return { evaluated: true, result: 'source_missing' }
  }
  try {
    raw = readFileSync(src, 'utf-8')
  } catch (e) {
    record(cfg, 'source_unreadable')
    logLine(cfg, `旧凭证文件不可读，跳过一次性导入：${errText(e)}`)
    return { evaluated: true, result: 'source_unreadable' }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    record(cfg, 'parse_error')
    logLine(cfg, '旧凭证文件不是合法 JSON，跳过一次性导入')
    return { evaluated: true, result: 'parse_error' }
  }
  const obj = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  const session = typeof obj.session === 'string' ? obj.session.trim() : ''
  const devId = typeof obj.dev_id === 'string' ? obj.dev_id.trim() : ''
  if (session === '' || devId === '') {
    record(cfg, 'field_missing')
    logLine(cfg, '旧凭证文件缺 session 或 dev_id，跳过一次性导入')
    return { evaluated: true, result: 'field_missing' }
  }
  if (!SESSION_RE.test(session) || !DEV_ID_RE.test(devId)) {
    record(cfg, 'field_invalid')
    logLine(cfg, '旧凭证文件的 session 或 dev_id 格式不合规，跳过一次性导入')
    return { evaluated: true, result: 'field_invalid' }
  }

  // 并发保护（§8.5）：写临时文件之后、rename 之前目标出现了就丢弃，记 skipped_token_exists。
  const wrote = atomicWriteExclusive(tokenPath(cfg), session + '\n', 0o600, mtimeMs)
  if (!wrote) {
    record(cfg, 'skipped_token_exists')
    logLine(cfg, '导入时 token.txt 已出现，本次导入跳过')
    return { evaluated: true, result: 'skipped_token_exists' }
  }
  atomicWrite(devIdPath(cfg), devId + '\n', 0o600, mtimeMs)
  record(cfg, 'ok')
  // P-8.7e：日志只写长度，不写值。
  logLine(cfg, `已从旧凭证一次性导入 session(len=${session.length}) dev_id(len=${devId.length})`)
  return { evaluated: true, result: 'ok' }
}
