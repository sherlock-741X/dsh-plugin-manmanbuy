/** 数据目录与持久化（契约 §8.1 / §13）。
 *
 *  $DSH_HOME/data/dsh-plugin-manmanbuy/
 *  ├── token.txt     0600 普通文件，原子写（3rd_session）
 *  ├── dev_id.txt    0600 普通文件，原子写（unionId）—— 与 session 分开存，换票时不动它
 *  ├── state.json    导入记录 / 会话结论 / 探针 / 上次成功 / 最近错误（不含密钥）
 *  ├── settings.json 页签写入的 proxy、probeIntervalMin 覆盖（不含密钥）
 *  └── engine.log    探针与导入日志（不含密钥）
 *
 *  纪律：任何写入都是「临时文件 → chmod → rename」；token / dev_id 任何时刻落盘都是 0600。
 *  读取一律 trim()，空串视为未配置。只写不打印：本文件不返回任何票值。
 */
import {
  appendFileSync,
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  statSync,
  truncateSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export interface ConfigLike {
  dataDir?: string
}

/** 契约 §4：dataDir 空 = $DSH_HOME/data/dsh-plugin-manmanbuy；DSH_HOME 未设 = ~/.dsh。 */
export function dataDir(configured?: string): string {
  const c = typeof configured === 'string' ? configured.trim() : ''
  if (c !== '') return c
  const home = process.env.DSH_HOME && process.env.DSH_HOME.length > 0 ? process.env.DSH_HOME : join(homedir(), '.dsh')
  return join(home, 'data', 'dsh-plugin-manmanbuy')
}

export function tokenPath(cfg: ConfigLike): string {
  return join(dataDir(cfg.dataDir), 'token.txt')
}

export function devIdPath(cfg: ConfigLike): string {
  return join(dataDir(cfg.dataDir), 'dev_id.txt')
}

export function statePath(cfg: ConfigLike): string {
  return join(dataDir(cfg.dataDir), 'state.json')
}

export function settingsPath(cfg: ConfigLike): string {
  return join(dataDir(cfg.dataDir), 'settings.json')
}

export function logPath(cfg: ConfigLike): string {
  return join(dataDir(cfg.dataDir), 'engine.log')
}

/**
 * 原子写（K-8.2）：写 `.tmp` → 设权限（与可选 mtime）→ rename 覆盖。
 * 权限在临时文件上设好再改名，任何时刻落盘的都是最终权限。
 */
export function atomicWrite(path: string, text: string, mode?: number, mtimeMs?: number): void {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = path + '.tmp'
  writeFileSync(tmp, text, 'utf-8')
  if (mode !== undefined) {
    try {
      chmodSync(tmp, mode)
    } catch {
      /* 尽力而为（Windows 无 0600 语义） */
    }
  }
  if (mtimeMs !== undefined && Number.isFinite(mtimeMs)) {
    try {
      utimesSync(tmp, mtimeMs / 1000, mtimeMs / 1000)
    } catch {
      /* mtime 继承是近似值，失败不影响内容 */
    }
  }
  renameSync(tmp, path)
}

/**
 * 同上，但 rename 前再 lstat 一次目标（契约 §8.5 并发保护）：
 * 这期间目标出现了就丢弃临时文件、返回 false。
 */
export function atomicWriteExclusive(path: string, text: string, mode: number, mtimeMs?: number): boolean {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = path + '.tmp'
  writeFileSync(tmp, text, 'utf-8')
  try {
    chmodSync(tmp, mode)
  } catch {
    /* 尽力而为 */
  }
  if (mtimeMs !== undefined && Number.isFinite(mtimeMs)) {
    try {
      utimesSync(tmp, mtimeMs / 1000, mtimeMs / 1000)
    } catch {
      /* 同上 */
    }
  }
  if (lexists(path)) {
    try {
      unlinkSync(tmp)
    } catch {
      /* ignore */
    }
    return false
  }
  renameSync(tmp, path)
  return true
}

/** lstat 存在的判断：连断链软链也算「存在」。 */
export function lexists(path: string): boolean {
  try {
    lstatSync(path)
    return true
  } catch {
    return false
  }
}

export function readJson<T>(path: string): T | null {
  try {
    if (!existsSync(path)) return null
    const raw = JSON.parse(readFileSync(path, 'utf-8')) as T
    return raw !== null && typeof raw === 'object' ? raw : null
  } catch {
    return null
  }
}

/**
 * 运行期读取票 / dev_id 的唯一入口（K-8.3 / t8 R-7）：只认数据目录自己的**普通文件**。
 * 软链、目录、FIFO 一律视为未配置——不跟随链接读，避免运行期把外部工具目录变成隐式依赖。
 * 启动期的 hardenFile 会把软链收敛成普通文件；运行期被换成软链则拒绝读取，
 * 状态卡仍会通过 tokenMeta.symlink=true 如实告警。
 */
function readSecret(path: string): string {
  try {
    if (!lstatSync(path).isFile()) return ''
    return readFileSync(path, 'utf-8').trim()
  } catch {
    return ''
  }
}

export function loadToken(cfg: ConfigLike): string {
  return readSecret(tokenPath(cfg))
}

export function loadDevId(cfg: ConfigLike): string {
  return readSecret(devIdPath(cfg))
}

export function saveToken(cfg: ConfigLike, token: string): void {
  atomicWrite(tokenPath(cfg), token.trim() + '\n', 0o600)
}

export function saveDevId(cfg: ConfigLike, devId: string): void {
  atomicWrite(devIdPath(cfg), devId.trim() + '\n', 0o600)
}

export interface HardenedFile {
  migrated: boolean
  source?: string
}

/**
 * 软链自愈（K-8.4）：`token.txt` / `dev_id.txt` 若是软链（旧布局指向外部工具目录），
 * 把目标内容读出来落成数据目录自己的普通文件（0600），删除软链，返回是否迁移。
 * 链接目标读不出内容时保持原状，由状态卡报未配置。
 */
export function hardenFile(path: string): HardenedFile {
  try {
    if (!lstatSync(path).isSymbolicLink()) return { migrated: false }
  } catch {
    return { migrated: false }
  }
  let content = ''
  try {
    content = readFileSync(path, 'utf-8').trim()
  } catch {
    content = ''
  }
  if (content === '') return { migrated: false }
  let target: string | undefined
  try {
    target = readlinkSync(path)
  } catch {
    target = undefined
  }
  try {
    unlinkSync(path)
  } catch {
    return { migrated: false }
  }
  atomicWrite(path, content + '\n', 0o600)
  return { migrated: true, source: target }
}

export interface TokenMeta {
  configured: boolean
  length: number
  updated_at: string | null
  age_hours: number | null
  mode: string | null
  symlink: boolean
}

function octalMode(mode: number): string {
  return '0' + (mode & 0o777).toString(8).padStart(3, '0')
}

/** 只给元数据（P-8.7b）：configured / length / updated_at / age_hours / mode / symlink。 */
export function tokenMeta(cfg: ConfigLike): TokenMeta {
  const p = tokenPath(cfg)
  if (!lexists(p)) return { configured: false, length: 0, updated_at: null, age_hours: null, mode: null, symlink: false }
  let symlink = false
  try {
    symlink = lstatSync(p).isSymbolicLink()
  } catch {
    symlink = false
  }
  // 软链 → readSecret 返回 ''（拒绝跟随），configured=false；symlink 仍如实报 true 供状态卡告警。
  const content = readSecret(p)
  let updatedAt: string | null = null
  let ageHours: number | null = null
  let mode: string | null = null
  try {
    const st = symlink ? lstatSync(p) : statSync(p)
    updatedAt = st.mtime.toISOString()
    ageHours = Math.round(((Date.now() - st.mtimeMs) / 3_600_000) * 10) / 10
    mode = octalMode(st.mode)
  } catch {
    /* 元数据尽力而为 */
  }
  return { configured: content.length > 0, length: content.length, updated_at: updatedAt, age_hours: ageHours, mode, symlink }
}

/** dev_id 的元数据（不回显值）。 */
export function devIdMeta(cfg: ConfigLike): { configured: boolean; length: number; updated_at: string | null; symlink: boolean } {
  const p = devIdPath(cfg)
  if (!lexists(p)) return { configured: false, length: 0, updated_at: null, symlink: false }
  let symlink = false
  try {
    symlink = lstatSync(p).isSymbolicLink()
  } catch {
    symlink = false
  }
  const content = readSecret(p)
  let updatedAt: string | null = null
  try {
    updatedAt = (symlink ? lstatSync(p) : statSync(p)).mtime.toISOString()
  } catch {
    /* ignore */
  }
  return { configured: content.length > 0, length: content.length, updated_at: updatedAt, symlink }
}

// ---------------- state.json ----------------

export type SessionResult = 'alive' | 'dead' | 'unknown'

export interface SessionState {
  result: SessionResult
  error_code?: string | null
  code?: number | null
  restrict_action?: string | null
  where?: string[]
  form?: string | null
  checked_at?: string
  checked_by?: string
  endpoint?: string
}

export interface ImportRecord {
  attempted_at?: string | null
  result?: string
  from?: string
}

export interface LastError {
  at: string
  stage: string
  text: string
  endpoint?: string
}

export interface ProbeState {
  last_check_at?: string
  elapsed_ms?: number
  result?: string
}

export interface StateFile {
  import?: ImportRecord
  session?: SessionState
  last_ok_at?: string | null
  last_error?: LastError | null
  probe?: ProbeState
}

export const DEFAULT_SESSION: SessionState = { result: 'unknown' }

export function loadState(cfg: ConfigLike): StateFile {
  const st = readJson<StateFile>(statePath(cfg)) ?? {}
  const session = st.session !== undefined && st.session !== null && typeof st.session === 'object' ? st.session : { ...DEFAULT_SESSION }
  if (session.result !== 'alive' && session.result !== 'dead' && session.result !== 'unknown') session.result = 'unknown'
  return { ...st, session }
}

export function saveState(cfg: ConfigLike, st: StateFile): void {
  atomicWrite(statePath(cfg), JSON.stringify(st, null, 1) + '\n')
}

/** 读改写一步到位（单进程内的读改写，够用：状态是诊断信息，不承担事务语义）。 */
export function patchState(cfg: ConfigLike, patch: (st: StateFile) => void): StateFile {
  const st = loadState(cfg)
  patch(st)
  saveState(cfg, st)
  return st
}

export interface Conclusion {
  result: SessionResult
  endpoint?: string
  checkedBy?: string
  errorCode?: string | null
  code?: number | null
  restrictAction?: string | null
  where?: string[]
  form?: string | null
  text?: string
  stage?: string
}

/**
 * 落一条会话结论（契约 §9.4：业务调用也是证据）。
 * `alive` / `dead` 是确定结论，覆盖 session；网络类不确定结论只更新 last_error。
 */
export function recordConclusion(cfg: ConfigLike, c: Conclusion): void {
  const now = new Date().toISOString()
  patchState(cfg, (st) => {
    if (c.result !== 'unknown') {
      st.session = {
        result: c.result,
        ...(c.errorCode !== undefined ? { error_code: c.errorCode } : {}),
        ...(c.code !== undefined ? { code: c.code } : {}),
        ...(c.restrictAction !== undefined ? { restrict_action: c.restrictAction } : {}),
        ...(c.where !== undefined ? { where: c.where } : {}),
        ...(c.form !== undefined ? { form: c.form } : {}),
        checked_at: now,
        ...(c.checkedBy !== undefined ? { checked_by: c.checkedBy } : {}),
        ...(c.endpoint !== undefined ? { endpoint: c.endpoint } : {}),
      }
      if (c.result === 'alive') st.last_ok_at = now
    }
    if (c.stage !== undefined && c.stage !== '') {
      st.last_error = {
        at: now,
        stage: c.stage,
        text: c.text ?? '',
        ...(c.endpoint !== undefined ? { endpoint: c.endpoint } : {}),
      }
    }
  })
}

/**
 * 契约 I-8.4c：用户通过 `mmb_token set`（或设置页）自己写票时，同样写 attempted_at，
 * result 记 `skipped_user_set` —— 用户已经自持，不需要再导入。
 * 这里只写 state，不碰旧凭证路径（所以可以放在 store，tools 可 import）。
 */
export function markImportUserSet(cfg: ConfigLike): void {
  const at = new Date().toISOString()
  patchState(cfg, (st) => {
    st.import = { attempted_at: at, result: 'skipped_user_set' }
  })
}

// ---------------- settings.json（页签的两项覆盖） ----------------

export interface SettingsFile {
  proxy?: string | null
  probeIntervalMin?: number | null
}

export function loadSettings(cfg: ConfigLike): SettingsFile {
  return readJson<SettingsFile>(settingsPath(cfg)) ?? {}
}

export function saveSettings(cfg: ConfigLike, patch: SettingsFile): SettingsFile {
  const cur = loadSettings(cfg)
  const next: SettingsFile = { ...cur }
  if (Object.prototype.hasOwnProperty.call(patch, 'proxy')) next.proxy = patch.proxy ?? null
  if (Object.prototype.hasOwnProperty.call(patch, 'probeIntervalMin')) next.probeIntervalMin = patch.probeIntervalMin ?? null
  atomicWrite(settingsPath(cfg), JSON.stringify(next, null, 1) + '\n')
  return next
}

/** 生效值 = settings.json 覆盖 → cordis 配置（契约 §12.4）。 */
export function effectiveProxy(cfg: ConfigLike & { proxy?: string }): string {
  const s = loadSettings(cfg)
  if (Object.prototype.hasOwnProperty.call(s, 'proxy') && s.proxy !== null && s.proxy !== undefined) return String(s.proxy).trim()
  return String(cfg.proxy ?? '').trim()
}

export function effectiveProbeIntervalMin(cfg: ConfigLike & { probeIntervalMin?: number }): number {
  const s = loadSettings(cfg)
  if (Object.prototype.hasOwnProperty.call(s, 'probeIntervalMin') && s.probeIntervalMin !== null && s.probeIntervalMin !== undefined) {
    const n = Number(s.probeIntervalMin)
    if (Number.isFinite(n) && n >= 0) return Math.floor(n)
  }
  const n = Number(cfg.probeIntervalMin)
  if (!Number.isFinite(n) || n < 0) return 360
  return Math.floor(n)
}

// ---------------- engine.log ----------------

/** 追加写；超过 1MB 截到末尾 200KB。日志失败永不阻断主流程。 */
export function logLine(cfg: ConfigLike, msg: string, event = false): void {
  const line = `${new Date().toISOString().replace('T', ' ').slice(0, 19)} ${event ? '★ ' : ''}${msg}\n`
  try {
    const p = logPath(cfg)
    mkdirSync(dirname(p), { recursive: true })
    appendFileSync(p, line, 'utf-8')
    const st = statSync(p)
    if (st.size > 1024 * 1024) {
      const tail = readFileSync(p, 'utf-8').slice(-200 * 1024)
      truncateSync(p, 0)
      appendFileSync(p, tail, 'utf-8')
    }
  } catch {
    /* 日志失败不阻断 */
  }
}
