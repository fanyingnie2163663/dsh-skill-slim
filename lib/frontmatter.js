/**
 * Surgical YAML frontmatter editing + snapshot/undo store for SKILL.md files.
 *
 * The only mutation this module ever performs is the top-level
 * `disable-model-invocation` key:
 * - sleep  (hibernated: true)  -> `disable-model-invocation: true`
 * - wake   (hibernated: false) -> remove the key (an explicit `false` too)
 *
 * Everything else - every other frontmatter key, every comment, the exact
 * Markdown body bytes, the UTF-8 BOM and the original CRLF/LF line endings -
 * is preserved byte for byte. A rewrite is always re-parsed before it can be
 * written: a YAML failure, a damaged name/description or a target boolean that
 * did not take effect rejects the write with INVALID_FRONTMATTER.
 *
 * Writes are guarded by:
 * 1. path whitelist: the realpath of the target must stay inside one of the
 *    allowed real skill roots, and the target itself must not be a symlink;
 * 2. optimistic lock: an optional expectedSha256 must match the current bytes;
 * 3. pre-write snapshot of the complete original file in
 *    `<backupDir>/snapshots/` (at most maxSnapshots records);
 * 4. atomic write (same-directory unique temp file -> rename) preserving the
 *    original permission bits;
 * 5. rollback of already-written files when a batch fails midway;
 * 6. idempotent undo: restored only while the current sha256 still equals the
 *    hash recorded after the write, otherwise 409 UNDO_CONFLICT.
 *
 * @module dsh-skill-slim/frontmatter
 */
import { randomBytes, createHash } from 'node:crypto'
import { constants as fsConstants } from 'node:fs'
import { access, chmod, lstat, mkdir, open, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { describeError, isAsarPath, isInsidePath, isNodeModulesPath, pathKey, renameWithRetry } from './host.js'

/** Contract error codes shared by the store and the routes. */
export const ERROR_CODES = Object.freeze({
  invalidInput: 'INVALID_INPUT',
  invalidFrontmatter: 'INVALID_FRONTMATTER',
  skillNotFound: 'SKILL_NOT_FOUND',
  readonly: 'READONLY_SKILL',
  symlink: 'SYMLINK_REJECTED',
  outsideRoot: 'OUTSIDE_WRITABLE_ROOT',
  conflict: 'SKILL_CONFLICT',
  snapshotNotFound: 'SNAPSHOT_NOT_FOUND',
  undoConflict: 'UNDO_CONFLICT',
  writeFailed: 'WRITE_FAILED',
})

/** Default number of retained snapshots. */
export const DEFAULT_MAX_SNAPSHOTS = 20

/** Snapshot ids double as file names: reject traversal before any read. */
const SNAPSHOT_ID_PATTERN = /^[A-Za-z0-9_-]+$/

/** The one key this module may add, replace or remove. */
const KEY = 'disable-model-invocation'
const KEY_LINE_PATTERN = /^([ \t]*)(?:disable-model-invocation|"disable-model-invocation"|'disable-model-invocation')[ \t]*:(.*)$/

/** A typed business failure carrying its HTTP status and an optional detail. */
export class SkillWriteError extends Error {
  /**
   * @param {string} code
   * @param {string} message user-facing Chinese sentence
   * @param {{ status?: number, detail?: string, failures?: object[], snapshotId?: string | null }} [options]
   */
  constructor(code, message, options = {}) {
    super(message)
    this.name = 'SkillWriteError'
    this.code = code
    this.status = typeof options.status === 'number' ? options.status : 500
    this.detail = typeof options.detail === 'string' ? options.detail : ''
    this.failures = Array.isArray(options.failures) ? options.failures : undefined
    this.snapshotId = options.snapshotId ?? null
  }
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** SHA-256 hex of a string's exact UTF-8 bytes. @param {unknown} text */
export function hashText(text) {
  return createHash('sha256').update(typeof text === 'string' ? text : String(text ?? ''), 'utf8').digest('hex')
}

/** @param {string} value @param {string} message @param {number} status @param {string} [detail] */
function invalid(value, message, status = 422, detail = '') {
  return { ok: false, code: value, error: message, status, detail }
}

/**
 * Normalize the official boolean spellings (true/false/yes/no/on/off/1/0).
 * @param {unknown} value
 * @returns {boolean | null}
 */
export function normalizeBoolean(value) {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (value === 1) return true
    if (value === 0) return false
    return null
  }
  if (typeof value === 'string') {
    const text = value.trim().toLowerCase()
    if (text === 'true' || text === 'yes' || text === 'on' || text === '1') return true
    if (text === 'false' || text === 'no' || text === 'off' || text === '0') return false
  }
  return null
}

/** Strip one trailing CR from a line. @param {string} line */
function stripCr(line) {
  return line.endsWith('\r') ? line.slice(0, -1) : line
}

/** First non-empty string among candidates, trimmed, or null. */
function firstText(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
  }
  return null
}

/**
 * Parse one SKILL.md / flat `.md` document.
 *
 * Accepts a leading UTF-8 BOM, CRLF or LF line endings and a frontmatter block
 * delimited by `---` lines (a closing `...` is tolerated). The body is returned
 * as the exact substring following the closing delimiter line.
 *
 * @param {unknown} raw
 * @returns {{
 *   ok: true,
 *   bom: boolean,
 *   lineEnding: string,
 *   frontmatterRaw: string,
 *   body: string,
 *   data: Record<string, unknown>,
 *   name: string,
 *   description: string,
 *   whenToUse: string | null,
 *   disableModelInvocation: boolean | null,
 *   hasDisableModelInvocation: boolean,
 *   userInvocable: boolean,
 *   openingLineEnd: number,
 *   closingStart: number,
 * } | { ok: false, code: string, error: string, status: number, detail: string }}
 */
export function parseSkillDocument(raw) {
  if (typeof raw !== 'string') return invalid(ERROR_CODES.invalidFrontmatter, '文件内容不是 UTF-8 文本')
  const bom = raw.charCodeAt(0) === 0xfeff
  const text = bom ? raw.slice(1) : raw
  const firstLineEnd = text.indexOf('\n')
  if (firstLineEnd < 0) {
    return invalid(ERROR_CODES.invalidFrontmatter, '文件缺少 YAML frontmatter，无法安全改写')
  }
  const firstLine = stripCr(text.slice(0, firstLineEnd))
  if (firstLine.trim() !== '---') {
    return invalid(ERROR_CODES.invalidFrontmatter, '文件缺少 YAML frontmatter 起始分隔线 `---`，拒绝写入')
  }
  const lineEnding = text.slice(0, firstLineEnd).endsWith('\r') ? '\r\n' : '\n'
  let cursor = firstLineEnd + 1
  let closingStart = -1
  let closingEnd = -1
  while (cursor <= text.length) {
    const newline = text.indexOf('\n', cursor)
    const hasNewline = newline >= 0
    const line = stripCr(text.slice(cursor, hasNewline ? newline : text.length))
    // A closing delimiter must start at column 0: an indented `---` inside a
    // YAML block scalar (description: |) must not end the frontmatter early.
    const trimmedEnd = line.trimEnd()
    if (line === line.trimStart() && (trimmedEnd === '---' || trimmedEnd === '...')) {
      closingStart = cursor
      closingEnd = hasNewline ? newline + 1 : text.length
      break
    }
    if (!hasNewline) break
    cursor = newline + 1
  }
  if (closingStart < 0) {
    return invalid(ERROR_CODES.invalidFrontmatter, 'frontmatter 缺少结束分隔线 `---`，拒绝写入')
  }
  const frontmatterRaw = text.slice(firstLineEnd + 1, closingStart)
  const body = text.slice(closingEnd)
  let data
  try {
    data = parseYaml(frontmatterRaw)
  } catch (error) {
    return invalid(ERROR_CODES.invalidFrontmatter, 'YAML frontmatter 解析失败：' + describeError(error))
  }
  if (data === null || data === undefined) data = {}
  if (!isRecord(data)) {
    return invalid(ERROR_CODES.invalidFrontmatter, 'YAML frontmatter 必须是键值映射')
  }
  const name = typeof data.name === 'string' ? data.name.trim() : ''
  if (name === '') {
    return invalid(ERROR_CODES.invalidFrontmatter, 'frontmatter 缺少合法的 `name` 字段，拒绝写入')
  }
  if (typeof data.description !== 'string') {
    return invalid(ERROR_CODES.invalidFrontmatter, 'frontmatter 缺少合法的 `description` 字段，拒绝写入')
  }
  const hasDisableModelInvocation = Object.hasOwn(data, KEY)
  const rawDisable = hasDisableModelInvocation ? data[KEY] : undefined
  const disableModelInvocation = hasDisableModelInvocation ? normalizeBoolean(rawDisable) : null
  if (hasDisableModelInvocation && disableModelInvocation === null) {
    return invalid(
      ERROR_CODES.invalidFrontmatter,
      '`disable-model-invocation` 不是合法布尔值（true/false/yes/no/on/off/1/0），拒绝写入',
    )
  }
  const userInvocableRaw = Object.hasOwn(data, 'user-invocable') ? data['user-invocable'] : data.userInvocable
  const userInvocable = userInvocableRaw === undefined ? true : normalizeBoolean(userInvocableRaw) !== false
  const whenToUse = firstText(data.whenToUse, data['when-to-use'], data.when_to_use)
  return {
    ok: true,
    bom,
    lineEnding,
    frontmatterRaw,
    body,
    data,
    name,
    description: data.description,
    whenToUse,
    disableModelInvocation,
    hasDisableModelInvocation,
    userInvocable,
    openingLineEnd: firstLineEnd,
    closingStart,
  }
}

/** Split text into line tokens that keep their own EOL. @param {string} text */
function splitLines(text) {
  if (text === '') return []
  const lines = []
  let start = 0
  while (start < text.length) {
    const newline = text.indexOf('\n', start)
    if (newline < 0) {
      lines.push(text.slice(start))
      break
    }
    lines.push(text.slice(start, newline + 1))
    start = newline + 1
  }
  return lines
}

/** Strip the EOL from one line token. @param {string} line */
function lineBody(line) {
  if (line.endsWith('\n')) return line.slice(0, -1).endsWith('\r') ? line.slice(0, -2) : line.slice(0, -1)
  return line
}

/** EOL of one line token ('' when it is the unterminated last line). @param {string} line */
function lineEndingOf(line) {
  if (!line.endsWith('\n')) return ''
  return lineBody(line).length === line.length - 1 ? '\n' : '\r\n'
}

/**
 * Surgically add, replace or remove the single `disable-model-invocation` key.
 * Never rewrites any other frontmatter byte or the Markdown body.
 *
 * @param {unknown} raw
 * @param {unknown} hibernated
 * @returns {{ ok: true, changed: boolean, content: string, parsed: object } | { ok: false, code: string, error: string, status: number, detail: string }}
 */
export function rewriteDisableModelInvocation(raw, hibernated) {
  const parsed = parseSkillDocument(raw)
  if (parsed.ok !== true) return parsed
  const target = hibernated === true
  const currentlySleeping = parsed.disableModelInvocation === true
  if (target === true && currentlySleeping) {
    return { ok: true, changed: false, content: raw, parsed }
  }
  if (target === false && !parsed.hasDisableModelInvocation) {
    return { ok: true, changed: false, content: raw, parsed }
  }

  const lines = splitLines(parsed.frontmatterRaw)
  // Top-level keys may share a uniform indentation (YAML allows it). Only a
  // `disable-model-invocation` line at the same indentation as `name:` is the
  // top-level switch; a coincidentally nested key is left untouched.
  let nameIndent = ''
  for (const line of lines) {
    const match = /^([ \t]*)(?:name|"name"|'name')[ \t]*:/.exec(lineBody(line))
    if (match !== null) {
      nameIndent = match[1]
      break
    }
  }
  let keyIndex = -1
  let indent = ''
  for (let index = 0; index < lines.length; index += 1) {
    const match = KEY_LINE_PATTERN.exec(lineBody(lines[index]))
    if (match !== null && match[1] === nameIndent) {
      keyIndex = index
      indent = match[1]
      break
    }
  }

  const defaultEol = parsed.lineEnding
  if (target === true) {
    if (keyIndex >= 0) {
      const line = lines[keyIndex]
      const body = lineBody(line)
      const valueMatch = /:[ \t]*(.*)$/.exec(body)
      const rawValue = valueMatch === null ? '' : valueMatch[1]
      const commentMatch = /[ \t]+#.*$/.exec(rawValue)
      const comment = commentMatch === null ? '' : commentMatch[0]
      const eol = lineEndingOf(line) || defaultEol
      lines[keyIndex] = indent + KEY + ': true' + comment + eol
    } else {
      const eol = parsed.lineEnding
      const last = lines.length > 0 ? lines[lines.length - 1] : ''
      const needsEol = last !== '' && lineEndingOf(last) === ''
      if (needsEol) lines[lines.length - 1] = last + eol
      // A uniformly indented top-level mapping must receive the key at the same
      // indentation, or the appended line would be invalid YAML.
      lines.push(nameIndent + KEY + ': true' + eol)
    }
  } else if (keyIndex >= 0) {
    lines.splice(keyIndex, 1)
  }

  const newFrontmatter = lines.join('')
  const bodyText = parsed.bom ? raw.slice(1) : raw
  const newText = bodyText.slice(0, parsed.openingLineEnd + 1) + newFrontmatter + bodyText.slice(parsed.closingStart)
  const content = (parsed.bom ? '\uFEFF' : '') + newText

  // Read-back validation: YAML must parse, name/description must be intact and
  // the target state must be exact. Never write a document that fails this.
  const reparsed = parseSkillDocument(content)
  if (reparsed.ok !== true) {
    return invalid(
      ERROR_CODES.invalidFrontmatter,
      '改写后的 frontmatter 校验失败，已拒绝写入：' + reparsed.error,
    )
  }
  if (reparsed.name !== parsed.name || reparsed.description !== parsed.description) {
    return invalid(ERROR_CODES.invalidFrontmatter, '改写会损坏 name / description，已拒绝写入')
  }
  if (target === true && reparsed.disableModelInvocation !== true) {
    return invalid(ERROR_CODES.invalidFrontmatter, '改写后 disable-model-invocation 未变为 true，已拒绝写入')
  }
  if (target === false && reparsed.hasDisableModelInvocation) {
    return invalid(ERROR_CODES.invalidFrontmatter, '改写后 disable-model-invocation 未被移除，已拒绝写入')
  }
  return { ok: true, changed: content !== raw, content, parsed: reparsed }
}

/**
 * Atomically write one file: a unique same-directory temp file, fsync, chmod
 * back to the original permission bits, then rename over the target.
 * @param {string} filePath
 * @param {string} content
 * @param {number | undefined} mode
 */
async function writeAtomic(filePath, content, mode) {
  const directory = dirname(filePath)
  const temp = join(
    directory,
    '.' + basename(filePath) + '.skill-slim-' + process.pid + '-' + randomBytes(6).toString('hex') + '.tmp',
  )
  let handle
  try {
    handle = await open(temp, 'wx', typeof mode === 'number' ? mode : 0o666)
    await handle.writeFile(content, 'utf8')
    try {
      await handle.sync()
    } catch {
      // fsync is best effort on filesystems that reject it; rename still provides
      // atomic replacement of the visible file.
    }
  } catch (error) {
    if (handle !== undefined) {
      try {
        await handle.close()
      } catch {
        // ignore
      }
      handle = undefined
    }
    try {
      await rm(temp, { force: true })
    } catch {
      // best effort
    }
    throw error
  }
  if (handle !== undefined) {
    try {
      await handle.close()
    } catch {
      // ignore
    }
  }
  if (typeof mode === 'number') {
    try {
      await chmod(temp, mode & 0o777)
    } catch {
      // Windows exposes a coarser permission model; keep the rename anyway.
    }
  }
  try {
    await renameWithRetry(temp, filePath)
  } catch (error) {
    try {
      await rm(temp, { force: true })
    } catch {
      // best effort
    }
    throw error
  }
}

/** Write one JSON record atomically (used for snapshot files). */
async function writeJsonAtomic(filePath, value) {
  const directory = dirname(filePath)
  const temp = join(
    directory,
    '.' + basename(filePath) + '.skill-slim-' + process.pid + '-' + randomBytes(6).toString('hex') + '.tmp',
  )
  try {
    await writeFile(temp, JSON.stringify(value, null, 2) + '\n', 'utf8')
    await renameWithRetry(temp, filePath)
  } catch (error) {
    try {
      await rm(temp, { force: true })
    } catch {
      // best effort
    }
    throw error
  }
}

/** Make one snapshot id: `snap-<iso>-<random>` with filesystem-safe chars. */
function createSnapshotId(now, random) {
  const iso = (now instanceof Date ? now : new Date()).toISOString().replace(/[:.]/g, '-')
  const suffix = (typeof random === 'string' && random !== '' ? random : randomBytes(3).toString('hex')).slice(0, 12)
  return 'snap-' + iso + '-' + suffix
}

/** Resolve allowed roots (array or function) to real absolute roots. */
async function resolveAllowedRoots(source) {
  let value
  try {
    value = typeof source === 'function' ? await source() : source
  } catch {
    value = []
  }
  const roots = []
  for (const candidate of Array.isArray(value) ? value : []) {
    if (typeof candidate !== 'string' || candidate.trim() === '') continue
    try {
      roots.push(await realpath(resolve(candidate)))
    } catch {
      // A missing root cannot authorize anything.
    }
  }
  return roots
}

/**
 * Create the snapshot + atomic write store used by toggle / batch-toggle / undo.
 *
 * @param {{
 *   backupDir: string,
 *   allowedRoots?: string[] | (() => string[] | Promise<string[]>),
 *   maxSnapshots?: number,
 *   now?: () => Date,
 * }} input
 * @returns {object}
 */
export function createSnapshotStore(input = {}) {
  const options = isRecord(input) ? input : {}
  const backupDir = typeof options.backupDir === 'string' ? options.backupDir : ''
  const snapshotsDir = backupDir === '' ? '' : join(backupDir, 'snapshots')
  const configuredAllowedRoots = options.allowedRoots
  const maxSnapshots =
    typeof options.maxSnapshots === 'number' && Number.isFinite(options.maxSnapshots) && options.maxSnapshots >= 1
      ? Math.min(1000, Math.floor(options.maxSnapshots))
      : DEFAULT_MAX_SNAPSHOTS
  const clock = typeof options.now === 'function' ? options.now : () => new Date()
  // Optional test seams; production always uses the atomic fs implementations.
  const writeAtomicImpl = typeof options.writeAtomic === 'function' ? options.writeAtomic : writeAtomic
  const writeJsonAtomicImpl = typeof options.writeJsonAtomic === 'function' ? options.writeJsonAtomic : writeJsonAtomic
  const removeFile = typeof options.removeFile === 'function' ? options.removeFile : (file) => rm(file, { force: true })

  const nowDate = () => {
    try {
      const value = clock()
      return value instanceof Date && Number.isFinite(value.getTime()) ? value : new Date()
    } catch {
      return new Date()
    }
  }

  /** Absolute snapshot file path for one id ('' when invalid). */
  const snapshotPath = (snapshotId) => {
    if (typeof snapshotId !== 'string' || !SNAPSHOT_ID_PATTERN.test(snapshotId)) return ''
    return join(snapshotsDir, snapshotId + '.json')
  }

  /** Read one snapshot record, or null when missing / malformed. */
  const readSnapshot = async (snapshotId) => {
    const file = snapshotPath(snapshotId)
    if (file === '' || snapshotsDir === '') return null
    try {
      const parsed = JSON.parse(await readFile(file, 'utf8'))
      return isRecord(parsed) && typeof parsed.id === 'string' ? parsed : null
    } catch {
      return null
    }
  }

  /** List snapshot records newest first (malformed files are ignored). */
  const listSnapshots = async () => {
    if (snapshotsDir === '') return []
    let names = []
    try {
      names = await readdir(snapshotsDir)
    } catch {
      return []
    }
    const records = []
    for (const name of names) {
      if (!name.endsWith('.json') || name.startsWith('.')) continue
      const id = name.slice(0, -'.json'.length)
      const record = await readSnapshot(id)
      if (record !== null) records.push(record)
    }
    records.sort((left, right) => String(right.id).localeCompare(String(left.id)))
    return records
  }

  /** Report-facing latest snapshot summary (restored ones are skipped). */
  const latestSnapshot = async () => {
    const records = await listSnapshots()
    const record = records.find((item) => item.restored !== true)
    if (record === undefined) return null
    return {
      id: record.id,
      createdAt: record.createdAt,
      count: Array.isArray(record.entries) ? record.entries.length : 0,
      summary: typeof record.summary === 'string' ? record.summary : '',
    }
  }

  /** Delete a snapshot after a clean rollback, or mark it invalid if delete fails. */
  const discardSnapshotAfterRollback = async (recordFile, record) => {
    let removed = false
    try {
      await removeFile(recordFile)
      removed = true
    } catch {
      removed = false
    }
    if (removed) return
    try {
      await writeJsonAtomicImpl(recordFile, { ...record, restored: true, rolledBack: true })
    } catch {
      // If both delete and mark fail, the snapshot stays on disk for manual recovery.
    }
  }

  /** Keep only the newest maxSnapshots records. */
  const pruneSnapshots = async () => {
    const records = await listSnapshots()
    for (const record of records.slice(maxSnapshots)) {
      const file = snapshotPath(record.id)
      if (file === '') continue
      try {
        await rm(file, { force: true })
      } catch {
        // A snapshot that cannot be deleted never blocks a successful write.
      }
    }
  }

  /** Validate one mutation against symlinks / allowed roots / write access. */
  const validateTarget = async (mutation, allowedRoots) => {
    if (!isRecord(mutation)) {
      throw new SkillWriteError(ERROR_CODES.invalidInput, '写入目标格式不正确', { status: 400 })
    }
    const filePath = typeof mutation.path === 'string' ? resolve(mutation.path) : ''
    if (filePath === '') {
      throw new SkillWriteError(ERROR_CODES.invalidInput, '写入目标缺少文件路径', { status: 400 })
    }
    let info
    try {
      info = await lstat(filePath)
    } catch (error) {
      throw new SkillWriteError(ERROR_CODES.skillNotFound, '未找到技能文件：' + filePath, {
        status: 404,
        detail: describeError(error),
      })
    }
    if (info.isSymbolicLink()) {
      throw new SkillWriteError(ERROR_CODES.symlink, '该技能文件是符号链接，出于安全考虑不可改写', {
        status: 403,
        detail: 'path: ' + filePath,
      })
    }
    if (!info.isFile()) {
      throw new SkillWriteError(ERROR_CODES.skillNotFound, '技能路径不是普通文件：' + filePath, { status: 404 })
    }
    let realFile
    try {
      realFile = await realpath(filePath)
    } catch (error) {
      throw new SkillWriteError(ERROR_CODES.skillNotFound, '无法解析技能文件真实路径', {
        status: 404,
        detail: describeError(error),
      })
    }
    const allowed = allowedRoots.some((root) => isInsidePath(root, realFile))
    if (!allowed) {
      throw new SkillWriteError(ERROR_CODES.outsideRoot, '目标路径不在当前可写技能根目录内，已拒绝写入以防越界', {
        status: 403,
        detail: 'path: ' + realFile,
      })
    }
    if (isNodeModulesPath(realFile) || isAsarPath(realFile)) {
      throw new SkillWriteError(ERROR_CODES.readonly, '插件附带或内置技能位于 node_modules / app.asar，轻装不直接改写', {
        status: 403,
        detail: 'path: ' + realFile,
      })
    }
    try {
      await access(filePath, fsConstants.W_OK)
    } catch (error) {
      throw new SkillWriteError(ERROR_CODES.readonly, '技能文件当前不可写（可能是只读权限）', {
        status: 403,
        detail: describeError(error),
      })
    }
    const fileStat = await stat(filePath)
    const rawBuffer = await readFile(filePath)
    const raw = rawBuffer.toString('utf8')
    return { filePath, raw, mode: fileStat.mode & 0o777, beforeSha256: hashText(raw) }
  }

  /**
   * Apply one or more sleep/wake mutations as a single snapshot.
   * Every target is validated and every rewrite is computed before the first
   * byte is written; a mid-batch failure restores the files already written.
   *
   * @param {Array<{ id?: string, name?: string, path: string, hibernated: boolean, expectedSha256?: string }>} mutations
   * @param {{ allowedRoots?: string[] | (() => string[] | Promise<string[]>), summary?: string }} [applyOptions]
   * @returns {Promise<{ snapshotId: string | null, changed: boolean, applied: object[] }>}
   */
  const applyBatch = async (mutations, applyOptions = {}) => {
    if (!Array.isArray(mutations) || mutations.length === 0) {
      throw new SkillWriteError(ERROR_CODES.invalidInput, '至少需要一个写入目标', { status: 400 })
    }
    if (mutations.length > 100) {
      throw new SkillWriteError(ERROR_CODES.invalidInput, '单次最多写入 100 个技能', { status: 400 })
    }
    const extraOptions = isRecord(applyOptions) ? applyOptions : {}
    const roots = await resolveAllowedRoots(
      extraOptions.allowedRoots !== undefined ? extraOptions.allowedRoots : configuredAllowedRoots,
    )
    if (roots.length === 0) {
      throw new SkillWriteError(ERROR_CODES.outsideRoot, '没有可用的技能根目录白名单，已拒绝写入', { status: 403 })
    }

    const pending = []
    const applied = []
    const seenPaths = new Set()
    for (const mutation of mutations) {
      const validated = await validateTarget(mutation, roots)
      const fileKey = pathKey(validated.filePath)
      if (seenPaths.has(fileKey)) {
        throw new SkillWriteError(ERROR_CODES.invalidInput, '同一个技能文件在本次批量写入中出现多次', { status: 400 })
      }
      seenPaths.add(fileKey)
      const hibernated = mutation.hibernated === true
      if (typeof mutation.expectedSha256 === 'string' && mutation.expectedSha256 !== '') {
        if (mutation.expectedSha256.toLowerCase() !== validated.beforeSha256) {
          throw new SkillWriteError(
            ERROR_CODES.conflict,
            '该技能文件刚被外部修改，为避免覆盖新改动，本次未写入任何文件。请重新体检后再试。',
            {
              status: 409,
              detail: 'path: ' + validated.filePath + '; expected: ' + mutation.expectedSha256 + '; current: ' + validated.beforeSha256,
            },
          )
        }
      }
      const rewritten = rewriteDisableModelInvocation(validated.raw, hibernated)
      if (rewritten.ok !== true) {
        throw new SkillWriteError(rewritten.code, rewritten.error, {
          status: rewritten.status,
          detail: 'path: ' + validated.filePath,
        })
      }
      const name =
        typeof mutation.name === 'string' && mutation.name !== ''
          ? mutation.name
          : rewritten.parsed.name
      applied.push({
        id: typeof mutation.id === 'string' ? mutation.id : '',
        name,
        hibernated,
        changed: rewritten.changed === true,
      })
      if (rewritten.changed === true) {
        pending.push({
          id: typeof mutation.id === 'string' ? mutation.id : '',
          name,
          hibernated,
          filePath: validated.filePath,
          raw: validated.raw,
          next: rewritten.content,
          mode: validated.mode,
          beforeSha256: validated.beforeSha256,
          afterSha256: hashText(rewritten.content),
        })
      }
    }

    if (pending.length === 0) return { snapshotId: null, changed: false, applied }
    if (snapshotsDir === '') {
      throw new SkillWriteError(ERROR_CODES.writeFailed, '快照目录不可用，本次未写入任何文件', { status: 500 })
    }
    await mkdir(snapshotsDir, { recursive: true })

    const created = nowDate()
    const record = {
      id: createSnapshotId(created),
      createdAt: created.toISOString(),
      count: pending.length,
      summary:
        typeof extraOptions.summary === 'string' && extraOptions.summary !== ''
          ? extraOptions.summary
          : pending.length === 1
            ? (pending[0].hibernated === true ? '常驻休眠 ' : '恢复常驻 ') + pending[0].name
            : '批量切换 ' + pending.length + ' 个技能',
      entries: pending.map((item) => ({
        id: item.id,
        name: item.name,
        path: item.filePath,
        rawBase64: Buffer.from(item.raw, 'utf8').toString('base64'),
        afterBase64: Buffer.from(item.next, 'utf8').toString('base64'),
        beforeSha256: item.beforeSha256,
        afterSha256: item.afterSha256,
        mode: item.mode,
      })),
      restored: false,
    }
    const recordFile = snapshotPath(record.id)
    try {
      await writeJsonAtomicImpl(recordFile, record)
    } catch (error) {
      throw new SkillWriteError(ERROR_CODES.writeFailed, '写入操作快照失败，本次未修改任何技能文件', {
        status: 500,
        detail: describeError(error),
      })
    }

    const written = []
    try {
      for (const item of pending) {
        // Re-check the on-disk hash right before the rename overwrite so an
        // external edit during the scan -> write window is never overwritten.
        let currentRaw
        try {
          currentRaw = (await readFile(item.filePath)).toString('utf8')
        } catch (error) {
          throw new SkillWriteError(
            ERROR_CODES.conflict,
            '该技能文件在写入前已无法读取（可能被外部修改或移动），本次未写入任何文件。请重新体检后再试。',
            {
              status: 409,
              detail: 'path: ' + item.filePath + '; ' + describeError(error),
              snapshotId: record.id,
            },
          )
        }
        const currentSha256 = hashText(currentRaw)
        if (currentSha256 !== item.beforeSha256) {
          throw new SkillWriteError(
            ERROR_CODES.conflict,
            '该技能文件在写入前刚被外部修改，为避免覆盖新改动，本次未写入任何文件。请重新体检后再试。',
            {
              status: 409,
              detail: 'path: ' + item.filePath + '; expected: ' + item.beforeSha256 + '; current: ' + currentSha256,
              snapshotId: record.id,
            },
          )
        }
        await writeAtomicImpl(item.filePath, item.next, item.mode)
        written.push(item)
      }
    } catch (error) {
      let allRolledBack = true
      const rollbackFailures = []
      for (const item of written.slice().reverse()) {
        try {
          const onDisk = (await readFile(item.filePath)).toString('utf8')
          if (hashText(onDisk) !== item.afterSha256) {
            allRolledBack = false
            rollbackFailures.push(item.filePath + ' (回滚前检测到外部编辑，未覆盖)')
            continue
          }
          await writeAtomicImpl(item.filePath, item.raw, item.mode)
        } catch (rollbackError) {
          allRolledBack = false
          rollbackFailures.push(item.filePath + ' (' + describeError(rollbackError) + ')')
        }
      }
      if (allRolledBack) await discardSnapshotAfterRollback(recordFile, record)
      if (allRolledBack && error instanceof SkillWriteError && error.code === ERROR_CODES.conflict) {
        throw new SkillWriteError(ERROR_CODES.conflict, error.message, {
          status: 409,
          detail: error.detail,
        })
      }
      if (allRolledBack) {
        throw new SkillWriteError(
          ERROR_CODES.writeFailed,
          '写入技能文件失败，已将本次写入全部回滚并清理临时快照，未留下损坏状态。',
          {
            status: 500,
            detail: describeError(error),
          },
        )
      }
      throw new SkillWriteError(
        ERROR_CODES.writeFailed,
        '写入技能文件失败，且部分已写入文件未能自动回滚；原始内容保留在快照中，请核对后手动恢复。',
        {
          status: 500,
          detail:
            describeError(error) +
            '; snapshotId: ' +
            record.id +
            (rollbackFailures.length > 0 ? '; rollbackFailures: ' + rollbackFailures.join(', ') : ''),
          snapshotId: record.id,
        },
      )
    }
    try {
      await pruneSnapshots()
    } catch {
      // Retention cleanup never turns a successful write into a failure.
    }
    return { snapshotId: record.id, changed: true, applied }
  }

  /**
   * Restore the latest (or one specific) snapshot' original bytes.
   * Every target's current sha256 must still equal the recorded post-write
   * hash; otherwise nothing is written and UNDO_CONFLICT is thrown.
   *
   * @param {string} [snapshotId]
   * @param {{ allowedRoots?: string[] | (() => string[] | Promise<string[]>) }} [undoOptions]
   * @returns {Promise<{ snapshot: object, restoredCount: number, changed: boolean, alreadyRestored: boolean }>}
   */
  const undo = async (snapshotId, undoOptions = {}) => {
    if (snapshotId !== undefined && snapshotId !== null) {
      if (typeof snapshotId !== 'string' || !SNAPSHOT_ID_PATTERN.test(snapshotId)) {
        throw new SkillWriteError(ERROR_CODES.invalidInput, '快照编号格式不正确（仅允许 A-Z a-z 0-9 _ -）', {
          status: 400,
        })
      }
    }
    const extraOptions = isRecord(undoOptions) ? undoOptions : {}
    let record
    if (typeof snapshotId === 'string') {
      record = await readSnapshot(snapshotId)
      if (record === null) {
        throw new SkillWriteError(ERROR_CODES.snapshotNotFound, '未找到该操作快照，本次未修改任何文件', {
          status: 404,
          detail: 'snapshotId: ' + snapshotId,
        })
      }
    } else {
      const records = await listSnapshots()
      record = records.find((item) => item.restored !== true)
      if (record === undefined) {
        throw new SkillWriteError(ERROR_CODES.snapshotNotFound, '当前没有可撤销的操作快照', { status: 404 })
      }
    }
    if (record.restored === true) {
      return { snapshot: record, restoredCount: 0, changed: false, alreadyRestored: true }
    }
    const entries = Array.isArray(record.entries) ? record.entries : []
    if (entries.length === 0) {
      throw new SkillWriteError(ERROR_CODES.snapshotNotFound, '该快照没有可还原的文件记录', { status: 404 })
    }
    const roots = await resolveAllowedRoots(
      extraOptions.allowedRoots !== undefined ? extraOptions.allowedRoots : configuredAllowedRoots,
    )
    if (roots.length === 0) {
      throw new SkillWriteError(ERROR_CODES.outsideRoot, '没有可用的技能根目录白名单，已拒绝还原', { status: 403 })
    }

    // Check the whole batch before touching any file.
    const plans = []
    for (const entry of entries) {
      if (!isRecord(entry) || typeof entry.path !== 'string') {
        throw new SkillWriteError(ERROR_CODES.undoConflict, '快照记录不完整，已拒绝整批回滚', {
          status: 409,
          detail: 'snapshotId: ' + record.id,
        })
      }
      const filePath = resolve(entry.path)
      // Same pre-write gate as applyBatch: a file replaced by a symlink after the
      // write must not be followed, even when its realpath stays inside an
      // allowed root. Reject the whole batch before touching any file.
      let info
      try {
        info = await lstat(filePath)
      } catch {
        throw new SkillWriteError(ERROR_CODES.undoConflict, '快照中的技能文件已不存在或被移动，已拒绝整批回滚', {
          status: 409,
          detail: 'path: ' + filePath,
          snapshotId: record.id,
        })
      }
      if (info.isSymbolicLink()) {
        throw new SkillWriteError(ERROR_CODES.symlink, '待还原的技能文件是符号链接，出于安全考虑不可回滚', {
          status: 403,
          detail: 'path: ' + filePath,
        })
      }
      if (!info.isFile()) {
        throw new SkillWriteError(ERROR_CODES.undoConflict, '待还原的技能路径不是普通文件，已拒绝整批回滚', {
          status: 409,
          detail: 'path: ' + filePath,
          snapshotId: record.id,
        })
      }
      let realFile
      try {
        realFile = await realpath(filePath)
      } catch {
        throw new SkillWriteError(ERROR_CODES.undoConflict, '快照中的技能文件已不存在或被移动，已拒绝整批回滚', {
          status: 409,
          detail: 'path: ' + filePath,
          snapshotId: record.id,
        })
      }
      if (!roots.some((root) => isInsidePath(root, realFile))) {
        throw new SkillWriteError(ERROR_CODES.outsideRoot, '快照记录的文件不在可写技能根目录内，已拒绝还原', {
          status: 403,
          detail: 'path: ' + realFile,
        })
      }
      let current
      try {
        current = await readFile(filePath)
      } catch (error) {
        throw new SkillWriteError(ERROR_CODES.undoConflict, '无法读取待还原的技能文件，已拒绝整批回滚', {
          status: 409,
          detail: describeError(error),
        })
      }
      const after = typeof entry.afterBase64 === 'string' ? Buffer.from(entry.afterBase64, 'base64').toString('utf8') : null
      const expectedAfterSha256 =
        typeof entry.afterSha256 === 'string' && entry.afterSha256 !== ''
          ? entry.afterSha256
          : after !== null
            ? hashText(after)
            : ''
      const currentHash = hashText(current.toString('utf8'))
      if (expectedAfterSha256 === '' || currentHash !== expectedAfterSha256) {
        throw new SkillWriteError(
          ERROR_CODES.undoConflict,
          expectedAfterSha256 === ''
            ? '该快照缺少写后校验哈希，无法安全核验外部改动，本次未修改任何文件。'
            : '自上次轻装写入后，技能文件又被外部编辑过。直接整文件回滚会覆盖外部改动，本次未修改任何文件。',
          {
            status: 409,
            detail:
              'path: ' + filePath + '; expected: ' + (expectedAfterSha256 || '-') + '; current: ' + currentHash,
            snapshotId: record.id,
          },
        )
      }
      const raw = typeof entry.rawBase64 === 'string' ? Buffer.from(entry.rawBase64, 'base64').toString('utf8') : ''
      const beforeSha256 =
        typeof entry.beforeSha256 === 'string' && entry.beforeSha256 !== '' ? entry.beforeSha256 : hashText(raw)
      plans.push({
        filePath,
        raw,
        after,
        mode: typeof entry.mode === 'number' ? entry.mode : undefined,
        beforeSha256,
        afterSha256: expectedAfterSha256,
      })
    }

    const restored = []
    try {
      for (const plan of plans) {
        // Re-check the post-write hash right before the restore rename so a
        // concurrent external edit is never overwritten.
        let currentRaw
        try {
          currentRaw = (await readFile(plan.filePath)).toString('utf8')
        } catch (error) {
          throw new SkillWriteError(ERROR_CODES.undoConflict, '无法读取待还原的技能文件，已拒绝整批回滚', {
            status: 409,
            detail: 'path: ' + plan.filePath + '; ' + describeError(error),
            snapshotId: record.id,
          })
        }
        const currentHash = hashText(currentRaw)
        if (typeof plan.afterSha256 !== 'string' || currentHash !== plan.afterSha256) {
          throw new SkillWriteError(
            ERROR_CODES.undoConflict,
            '自上次轻装写入后，技能文件又被外部编辑过。直接整文件回滚会覆盖外部改动，本次未修改任何文件。',
            {
              status: 409,
              detail:
                'path: ' + plan.filePath + '; expected: ' + String(plan.afterSha256 ?? '-') + '; current: ' + currentHash,
              snapshotId: record.id,
            },
          )
        }
        await writeAtomicImpl(plan.filePath, plan.raw, plan.mode)
        restored.push(plan)
      }
    } catch (error) {
      let allCompensated = true
      const compensationFailures = []
      for (const plan of restored.slice().reverse()) {
        if (plan.after === null) {
          allCompensated = false
          compensationFailures.push(plan.filePath + ' (快照缺少写后字节，无法补偿)')
          continue
        }
        try {
          const onDisk = (await readFile(plan.filePath)).toString('utf8')
          if (hashText(onDisk) !== plan.beforeSha256) {
            allCompensated = false
            compensationFailures.push(plan.filePath + ' (补偿前检测到外部编辑，未覆盖)')
            continue
          }
          await writeAtomicImpl(plan.filePath, plan.after, plan.mode)
        } catch (compError) {
          allCompensated = false
          compensationFailures.push(plan.filePath + ' (' + describeError(compError) + ')')
        }
      }
      if (allCompensated && error instanceof SkillWriteError && error.code === ERROR_CODES.undoConflict) throw error
      throw new SkillWriteError(
        ERROR_CODES.writeFailed,
        allCompensated
          ? '还原技能文件失败，已将本次已还原的文件全部补偿回退。'
          : '撤销中断且部分已还原文件未能自动补偿回退；原始快照仍保留，请核对文件状态。',
        {
          status: 500,
          detail:
            describeError(error) +
            '; snapshotId: ' +
            record.id +
            (compensationFailures.length > 0 ? '; compensationFailures: ' + compensationFailures.join(', ') : ''),
          snapshotId: record.id,
        },
      )
    }

    const updated = { ...record, restored: true, restoredAt: nowDate().toISOString() }
    try {
      await writeJsonAtomicImpl(snapshotPath(record.id), updated)
    } catch {
      // The file restore already succeeded; a stale flag only re-offers undo.
    }
    return { snapshot: updated, restoredCount: plans.length, changed: true, alreadyRestored: false }
  }

  return {
    backupDir,
    snapshotsDir,
    maxSnapshots,
    applyBatch,
    undo,
    readSnapshot,
    listSnapshots,
    latestSnapshot,
  }
}
