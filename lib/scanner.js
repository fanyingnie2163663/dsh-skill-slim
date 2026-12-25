/**
 * Dual-channel skill discovery: disk roots first, host `ctx.skills` registry
 * second, merged with the official `skill-filesystem` priority ranks.
 *
 * Disk roots (handoff spec §3.1):
 *   project-dsh   100  <projectRoot>/.dsh/skills
 *   project-agents200  <projectRoot>/.agents/skills
 *   runtime       250  host registry only
 *   custom        300  live loader skill-filesystem customSkillDirs
 *   user-dsh      400  <dshHome>/skills (`.system` skipped, hidden entries skipped)
 *   user-agents   500  <agentsHome>/skills
 *   bundled       600  host registry only
 *   plugin        650  third-party provider rows (files under node_modules)
 *   virtual       700  registry-only rows without a path / unknown source
 *
 * Each directory root is scanned as `<root>/<dir>/SKILL.md` plus `<root>/<file>.md`.
 * A single SKILL.md is never read beyond 1 MiB; bundled files are walked only to
 * depth 4 / 200 files, without following directory symlinks.
 *
 * Honest writeability: only a non-symlink regular file inside one of the five
 * writable local roots (and outside node_modules / app.asar) can be toggled.
 * Everything else stays read-only with an explicit reason; this module never
 * pretends a plugin-provided or bundled skill has a local switch.
 *
 * @module dsh-skill-slim/scanner
 */
import { createHash } from 'node:crypto'
import { constants as fsConstants } from 'node:fs'
import { access, lstat, readFile, readdir, realpath, stat } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { parseSkillDocument } from './frontmatter.js'
import { describeError, isAsarPath, isInsidePath, isNodeModulesPath, isOfficialPackageName, pathKey } from './host.js'

/** Hard cap for reading one SKILL.md / flat `.md`. */
export const MAX_SKILL_FILE_BYTES = 1024 * 1024

/** Maximum bundled files counted per skill. */
export const MAX_EXTRA_FILES = 200

/** Maximum directory depth walked under one skill directory. */
export const MAX_EXTRA_DEPTH = 4

/** Warning bound. */
export const MAX_WARNINGS = 50

/** Official priority ranks. */
export const SOURCE_RANKS = Object.freeze({
  'project-dsh': 100,
  'project-agents': 200,
  runtime: 250,
  custom: 300,
  'user-dsh': 400,
  'user-agents': 500,
  bundled: 600,
  plugin: 650,
  virtual: 700,
})

/** Human labels used by the report and the panel. */
export const SOURCE_LABELS = Object.freeze({
  'project-dsh': '项目技能 (.dsh/skills)',
  'project-agents': '项目技能 (.agents/skills)',
  runtime: '运行时技能',
  custom: '自定义技能目录',
  'user-dsh': '全局技能 (~/.dsh/skills)',
  'user-agents': '全局技能 (~/.agents/skills)',
  bundled: '官方内置技能',
  plugin: '插件附带技能',
  virtual: '虚拟技能',
})

/** Source group used by the panel's source filter. */
export const SOURCE_GROUPS = Object.freeze({
  'project-dsh': 'workspace',
  'project-agents': 'workspace',
  runtime: 'builtin',
  custom: 'user',
  'user-dsh': 'user',
  'user-agents': 'user',
  bundled: 'builtin',
  plugin: 'plugin',
  virtual: 'builtin',
})

/** The only sources whose files 轻装 may rewrite. */
const WRITABLE_SOURCES = new Set(['project-dsh', 'project-agents', 'custom', 'user-dsh', 'user-agents'])

/** Official skill name shape (kebab-case). */
const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Host registry rows whose original source is a local filesystem provider. The
 * disk channel already scans those same files, so a same-name row must not be
 * re-added as a synthetic `plugin::` copy.
 */
const LOCAL_FILESYSTEM_SOURCES = new Set([
  'user',
  'project',
  'filesystem',
  'custom',
  'project-dsh',
  'project-agents',
  'user-dsh',
  'user-agents',
])

/** Hard cap for the per-file parse cache (path + stat identity + short TTL). */
export const MAX_SKILL_PARSE_CACHE = 500
export const SKILL_PARSE_CACHE_TTL_MS = 15000

const skillParseCache = new Map()

/** Clear all cached parsed skill files (called on write/invalidate). */
export function clearSkillParseCache() {
  skillParseCache.clear()
}

function parseCacheKey(filePath, size, modifiedMs, ctimeMs, ino, dev) {
  if (!Number.isFinite(size) || !Number.isFinite(modifiedMs)) return ''
  return (
    pathKey(resolve(filePath)) +
    '|' +
    String(size) +
    '|' +
    String(modifiedMs) +
    '|' +
    String(Number.isFinite(ctimeMs) ? ctimeMs : 0) +
    '|' +
    String(Number.isFinite(ino) ? ino : 0) +
    '|' +
    String(Number.isFinite(dev) ? dev : 0)
  )
}

function readParseCache(key) {
  if (key === '') return undefined
  const cached = skillParseCache.get(key)
  if (cached === undefined) return undefined
  if (Date.now() - cached.at > SKILL_PARSE_CACHE_TTL_MS) {
    skillParseCache.delete(key)
    return undefined
  }
  skillParseCache.delete(key)
  skillParseCache.set(key, cached)
  return cached.value
}

function writeParseCache(key, value) {
  if (key === '') return
  if (skillParseCache.has(key)) skillParseCache.delete(key)
  while (skillParseCache.size >= MAX_SKILL_PARSE_CACHE) {
    const oldest = skillParseCache.keys().next().value
    if (oldest === undefined) break
    skillParseCache.delete(oldest)
  }
  skillParseCache.set(key, { at: Date.now(), value })
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** @param {unknown} value */
function textOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/** @param {unknown} source */
export function sourceGroupOf(source) {
  return SOURCE_GROUPS[source] ?? 'user'
}

/** @param {unknown} source */
export function sourceLabelOf(source) {
  return SOURCE_LABELS[source] ?? '技能来源'
}

/** @param {unknown} source */
export function sourceRankOf(source) {
  return typeof SOURCE_RANKS[source] === 'number' ? SOURCE_RANKS[source] : 900
}

/** @param {unknown} source */
export function isWritableSource(source) {
  return WRITABLE_SOURCES.has(source)
}

/** @param {unknown} name */
export function isValidSkillName(name) {
  return typeof name === 'string' && SKILL_NAME_PATTERN.test(name)
}

/** Chinese explanation of one read-only reason. */
export function readOnlyMessageOf(reason) {
  switch (reason) {
    case 'plugin-provided':
      return '插件附带技能：文件由插件安装。请在 dsh-plugin-slim（或 DSH 插件页）停用对应插件，轻装不直接改写。'
    case 'bundled':
      return 'DSH 官方内置技能：随宿主发布，轻装不直接改写。'
    case 'runtime':
      return '运行时注册技能：没有可写的本地文件，轻装不直接改写。'
    case 'virtual':
      return '虚拟技能：没有本地文件路径，轻装不直接改写。'
    case 'symlink':
      return '符号链接技能：为防止越界写盘，轻装只读展示。'
    case 'not-writable':
      return '当前账户没有该技能文件的写权限，轻装只读展示。'
    case 'outside-writable-root':
      return '该技能不在轻装的可写根目录白名单内，轻装只读展示。'
    default:
      return '该技能当前只读，轻装不直接改写。'
  }
}

/** SHA-256 of one UTF-8 string. */
function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/** Deterministic short hash for an id disambiguator. */
function shortHash(text) {
  return createHash('sha1').update(String(text), 'utf8').digest('hex').slice(0, 8)
}

/** Normalize a relative path to forward slashes. */
function toPosix(value) {
  return value.replaceAll('\\', '/')
}

/**
 * Collect the bundled files of one skill directory.
 * Hidden entries and `.git` are skipped; directory symlinks are never followed;
 * depth is capped at 4 and the file count at 200.
 *
 * @param {string} directory
 * @returns {Promise<{ files: { relativePath: string, bytes: number }[], extraBytes: number, extraFileCount: number, truncated: boolean }>}
 */
export async function collectExtraFiles(directory) {
  const files = []
  let extraBytes = 0
  let truncated = false
  if (typeof directory !== 'string' || directory === '') {
    return { files, extraBytes, extraFileCount: 0, truncated }
  }

  const walk = async (current, relativePrefix, depth) => {
    if (truncated) return
    let entries
    try {
      entries = await readdir(current, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      if (truncated) return
      if (entry.name.startsWith('.') || entry.name === '.git') continue
      const absolute = join(current, entry.name)
      const relative = relativePrefix === '' ? entry.name : relativePrefix + '/' + entry.name
      let info
      try {
        info = await lstat(absolute)
      } catch {
        continue
      }
      if (info.isSymbolicLink()) continue
      if (info.isDirectory()) {
        if (depth + 1 > MAX_EXTRA_DEPTH) continue
        await walk(absolute, relative, depth + 1)
        continue
      }
      if (!info.isFile()) continue
      if (depth === 0 && entry.name === 'SKILL.md') continue
      if (files.length >= MAX_EXTRA_FILES) {
        truncated = true
        return
      }
      files.push({ relativePath: toPosix(relative), bytes: info.size })
      extraBytes += info.size
    }
  }

  await walk(directory, '', 0)
  return { files, extraBytes, extraFileCount: files.length, truncated }
}

/**
 * Decide whether one disk-backed skill file may be toggled. Never throws.
 * @param {{ filePath: string, rootPath: string, source: string, isSymlink: boolean, dirIsSymlink: boolean }} input
 * @returns {Promise<{ canToggle: boolean, readOnlyReason: string | null, isSymlink: boolean }>}
 */
export async function resolveWriteability(input) {
  const settings = isRecord(input) ? input : {}
  const filePath = typeof settings.filePath === 'string' ? settings.filePath : ''
  const rootPath = typeof settings.rootPath === 'string' ? settings.rootPath : ''
  const source = textOf(settings.source)
  const isSymlink = settings.isSymlink === true || settings.dirIsSymlink === true
  if (isSymlink) return { canToggle: false, readOnlyReason: 'symlink', isSymlink: true }
  if (!isWritableSource(source)) {
    return { canToggle: false, readOnlyReason: source === 'bundled' ? 'bundled' : 'outside-writable-root', isSymlink: false }
  }
  if (isAsarPath(filePath) || isAsarPath(rootPath)) {
    return { canToggle: false, readOnlyReason: 'bundled', isSymlink: false }
  }
  if (isNodeModulesPath(filePath) || isNodeModulesPath(rootPath)) {
    return { canToggle: false, readOnlyReason: 'plugin-provided', isSymlink: false }
  }
  try {
    const realRoot = await realpath(rootPath)
    const realFile = await realpath(filePath)
    if (!isInsidePath(realRoot, realFile)) {
      return { canToggle: false, readOnlyReason: 'outside-writable-root', isSymlink: false }
    }
  } catch {
    return { canToggle: false, readOnlyReason: 'outside-writable-root', isSymlink: false }
  }
  try {
    await access(rootPath, fsConstants.W_OK)
    await access(filePath, fsConstants.W_OK)
  } catch {
    return { canToggle: false, readOnlyReason: 'not-writable', isSymlink: false }
  }
  return { canToggle: true, readOnlyReason: null, isSymlink: false }
}

/**
 * Read and parse one skill file (SKILL.md or flat `.md`).
 * Returns null when the file is unreadable, too large or lacks valid
 * frontmatter; the reason is appended to `warnings`.
 *
 * @param {{
 *   filePath: string,
 *   rootPath: string,
 *   source: string,
 *   rank: number,
 *   layout: 'directory' | 'flat-file',
 *   directory: string | null,
 *   dirIsSymlink?: boolean,
 * }} input
 * @param {string[]} warnings
 * @returns {Promise<object | null>}
 */
export async function readSkillFile(input, warnings) {
  const settings = isRecord(input) ? input : {}
  const filePath = typeof settings.filePath === 'string' ? settings.filePath : ''
  const rootPath = typeof settings.rootPath === 'string' ? settings.rootPath : ''
  const source = textOf(settings.source)
  const rank = typeof settings.rank === 'number' ? settings.rank : sourceRankOf(source)
  const layout = settings.layout === 'flat-file' ? 'flat-file' : 'directory'
  const batch = Array.isArray(warnings) ? warnings : []
  let info
  try {
    info = await lstat(filePath)
  } catch {
    return null
  }
  const fileIsSymlink = info.isSymbolicLink()
  let size = 0
  let birthMs = null
  let modifiedMs = null
  let ctimeMs = 0
  let ino = 0
  let dev = 0
  try {
    const followed = await stat(filePath)
    if (!followed.isFile()) return null
    size = followed.size
    ctimeMs = typeof followed.ctimeMs === 'number' && Number.isFinite(followed.ctimeMs) ? followed.ctimeMs : 0
    ino = typeof followed.ino === 'number' && Number.isFinite(followed.ino) ? followed.ino : 0
    dev = typeof followed.dev === 'number' && Number.isFinite(followed.dev) ? followed.dev : 0
    const nowMs = Date.now()
    if (typeof followed.birthtimeMs === 'number' && Number.isFinite(followed.birthtimeMs) && followed.birthtimeMs > 0 && followed.birthtimeMs <= nowMs + 60000) {
      birthMs = followed.birthtimeMs
    }
    if (typeof followed.mtimeMs === 'number' && Number.isFinite(followed.mtimeMs) && followed.mtimeMs > 0) {
      modifiedMs = followed.mtimeMs
    }
  } catch {
    return null
  }
  const lifeMs = birthMs ?? modifiedMs
  const ageDays = typeof lifeMs === 'number' ? Math.max(0, Math.floor((Date.now() - lifeMs) / 86400000)) : null
  const createdAt = typeof birthMs === 'number' ? new Date(birthMs).toISOString() : null
  const modifiedAt = typeof modifiedMs === 'number' ? new Date(modifiedMs).toISOString() : null
  if (size > MAX_SKILL_FILE_BYTES) {
    batch.push('跳过超限技能文件（超过 1 MiB）：' + filePath)
    return null
  }
  const cacheKey = parseCacheKey(filePath, size, modifiedMs, ctimeMs, ino, dev)
  let loaded = readParseCache(cacheKey)
  if (loaded === undefined) {
    let raw
    try {
      raw = (await readFile(filePath)).toString('utf8')
    } catch (error) {
      batch.push('读取技能文件失败：' + filePath + '（' + describeError(error) + '）')
      return null
    }
    loaded = { raw, parsed: parseSkillDocument(raw) }
    writeParseCache(cacheKey, loaded)
  }
  const raw = loaded.raw
  const parsed = loaded.parsed
  if (parsed.ok !== true) {
    batch.push('跳过 frontmatter 无效的技能：' + filePath + '（' + parsed.error + '）')
    return null
  }
  if (!isValidSkillName(parsed.name)) {
    batch.push('跳过名称为非 kebab-case 的技能：' + filePath + '（name: ' + parsed.name + '）')
    return null
  }
  const writeability = await resolveWriteability({
    filePath,
    rootPath,
    source,
    isSymlink: fileIsSymlink,
    dirIsSymlink: settings.dirIsSymlink === true,
  })
  let extra = { files: [], extraBytes: 0, extraFileCount: 0, truncated: false }
  if (layout === 'directory' && typeof settings.directory === 'string' && settings.directory !== '') {
    extra = await collectExtraFiles(settings.directory)
    if (extra.truncated && batch.length < MAX_WARNINGS) {
      batch.push('附带文件超过 ' + MAX_EXTRA_FILES + ' 个，已截断统计：' + settings.directory)
    }
  }
  return {
    name: parsed.name,
    description: parsed.description,
    whenToUse: parsed.whenToUse,
    bodyText: parsed.body,
    bodyBytes: Buffer.byteLength(parsed.body, 'utf8'),
    bodyMeasured: true,
    fileSha256: sha256(raw),
    source,
    sourceLabel: sourceLabelOf(source),
    sourceGroup: sourceGroupOf(source),
    rank,
    provider: 'filesystem',
    ownerPlugin: null,
    path: filePath,
    layout,
    isSymlink: writeability.isSymlink,
    canToggle: writeability.canToggle,
    readOnlyReason: writeability.readOnlyReason,
    readOnlyMessage: writeability.readOnlyReason === null ? null : readOnlyMessageOf(writeability.readOnlyReason),
    modelInvocable: parsed.disableModelInvocation !== true,
    userInvocable: parsed.userInvocable,
    extraFiles: extra.files.map((file) => file.relativePath),
    extraBytes: extra.extraBytes,
    extraFileCount: extra.extraFileCount,
    shadowed: false,
    shadowedBy: null,
    excludedByHost: false,
    ageDays,
    createdAt,
    modifiedAt,
    fileSize: size,
  }
}

/**
 * Scan one physical directory root.
 * @param {{ source: string, path: string, rank?: number }} root
 * @param {{ warnings?: string[], maxSkills?: number }} [options]
 * @returns {Promise<{ skills: object[], skillCount: number }>}
 */
export async function scanSkillRoot(root, options = {}) {
  const settings = isRecord(options) ? options : {}
  const warnings = Array.isArray(settings.warnings) ? settings.warnings : []
  const source = textOf(isRecord(root) ? root.source : '')
  const rootPath = typeof isRecord(root) && typeof root.path === 'string' ? root.path : ''
  const rank = isRecord(root) && typeof root.rank === 'number' ? root.rank : sourceRankOf(source)
  const maxSkills =
    typeof settings.maxSkills === 'number' && settings.maxSkills > 0 ? Math.floor(settings.maxSkills) : 2000
  const skills = []
  if (rootPath === '' || source === '') return { skills, skillCount: 0 }
  let entries
  try {
    entries = await readdir(rootPath, { withFileTypes: true })
  } catch {
    return { skills, skillCount: 0 }
  }
  entries.sort((left, right) => left.name.localeCompare(right.name))
  for (const entry of entries) {
    if (skills.length >= maxSkills) break
    if (entry.name.startsWith('.')) continue
    const absolute = join(rootPath, entry.name)
    let info
    try {
      info = await lstat(absolute)
    } catch {
      continue
    }
    if (info.isDirectory() || info.isSymbolicLink()) {
      let targetIsDirectory = info.isDirectory()
      if (info.isSymbolicLink()) {
        // A symlink may point at a directory package or a flat `.md`: resolve the
        // target only to choose the scan shape; the entry stays marked as a
        // symlink and therefore read-only.
        try {
          targetIsDirectory = (await stat(absolute)).isDirectory()
        } catch {
          continue
        }
      }
      if (targetIsDirectory) {
        const skillPath = join(absolute, 'SKILL.md')
        let skillInfo
        try {
          skillInfo = await stat(skillPath)
        } catch {
          continue
        }
        if (!skillInfo.isFile()) continue
        const skill = await readSkillFile(
          {
            filePath: skillPath,
            rootPath,
            source,
            rank,
            layout: 'directory',
            directory: absolute,
            dirIsSymlink: info.isSymbolicLink(),
          },
          warnings,
        )
        if (skill !== null) skills.push(skill)
        continue
      }
    }
    if (!info.isFile() && !info.isSymbolicLink()) continue
    if (!entry.name.toLowerCase().endsWith('.md')) continue
    if (entry.name.toLowerCase() === 'skill.md') continue
    const skill = await readSkillFile(
      {
        filePath: absolute,
        rootPath,
        source,
        rank,
        layout: 'flat-file',
        directory: null,
        dirIsSymlink: false,
      },
      warnings,
    )
    if (skill !== null) skills.push(skill)
  }
  return { skills, skillCount: skills.length }
}

/**
 * Discover the configured physical roots, deduplicated by path (first, i.e.
 * highest-priority, occurrence wins).
 * @param {object} host host adapter
 * @returns {Promise<object[]>}
 */
export async function discoverRoots(host) {
  const adapter = isRecord(host) ? host : {}
  const roots = []
  const seen = new Set()
  const push = (source, path) => {
    const text = typeof path === 'string' ? textOf(path) : ''
    if (text === '' || !Object.hasOwn(SOURCE_RANKS, source)) return
    const absolute = resolve(text)
    const key = pathKey(absolute)
    if (seen.has(key)) return
    seen.add(key)
    roots.push({ source, label: sourceLabelOf(source), path: absolute, rank: sourceRankOf(source) })
  }
  const safeCall = (method) => {
    if (typeof adapter[method] !== 'function') return ''
    try {
      const value = adapter[method]()
      return typeof value === 'string' ? value : ''
    } catch {
      return ''
    }
  }
  const workspaceRoot = safeCall('workspaceRoot')
  const projectRoot = safeCall('projectRoot') || workspaceRoot
  if (projectRoot !== '') {
    push('project-dsh', join(projectRoot, '.dsh', 'skills'))
    push('project-agents', join(projectRoot, '.agents', 'skills'))
  }
  let customDirs = []
  if (typeof adapter.customSkillDirs === 'function') {
    try {
      const value = await adapter.customSkillDirs()
      if (Array.isArray(value)) customDirs = value
    } catch {
      customDirs = []
    }
  }
  for (const dir of customDirs) push('custom', dir)
  const dshHome = safeCall('dshHome')
  if (dshHome !== '') push('user-dsh', join(dshHome, 'skills'))
  const agentsHome = safeCall('agentsHome')
  if (agentsHome !== '') push('user-agents', join(agentsHome, 'skills'))

  const out = []
  for (const root of roots) {
    let exists = false
    let writable = false
    try {
      const info = await stat(root.path)
      exists = info.isDirectory()
    } catch {
      exists = false
    }
    if (exists && isWritableSource(root.source) && !isNodeModulesPath(root.path) && !isAsarPath(root.path)) {
      try {
        await access(root.path, fsConstants.W_OK)
        writable = true
      } catch {
        writable = false
      }
    }
    out.push({ ...root, exists, writable, skillCount: 0 })
  }
  return out
}

/**
 * Convert one normalized host registry row into a scanner item.
 * @param {object} row
 * @param {number} order
 * @returns {object}
 */
export function registryRowToSkill(row, order = 0) {
  const input = isRecord(row) ? row : {}
  const declared = textOf(input.source)
  const path = typeof input.path === 'string' && input.path !== '' ? input.path : null
  let source
  if (
    declared === 'bundled' ||
    declared === 'runtime' ||
    declared === 'custom' ||
    declared === 'virtual'
  ) {
    source = declared
  } else if (path !== null && isAsarPath(path)) {
    // A path inside an asar archive is a bundled asset, not a plugin row.
    source = 'bundled'
  } else if (declared === 'plugin') {
    source = 'plugin'
  } else if (path === null) {
    source = 'virtual'
  } else {
    source = 'plugin'
  }
  const owner = textOf(input.ownerPlugin) || textOf(input.provider)
  let layout = 'virtual'
  if (path !== null) layout = basename(path).toLowerCase() === 'skill.md' ? 'directory' : 'flat-file'
  let bodyText = ''
  let description = typeof input.description === 'string' ? input.description : ''
  let whenToUse = typeof input.whenToUse === 'string' && input.whenToUse !== '' ? input.whenToUse : null
  let name = textOf(input.name)
  let hasBody = false
  if (typeof input.content === 'string' && Buffer.byteLength(input.content, 'utf8') <= MAX_SKILL_FILE_BYTES) {
    const parsed = parseSkillDocument(input.content)
    if (parsed.ok === true) {
      bodyText = parsed.body
      if (description === '') description = parsed.description
      if (whenToUse === null) whenToUse = parsed.whenToUse
      if (name === '') name = parsed.name
      hasBody = true
    } else {
      bodyText = input.content
      hasBody = true
    }
  }
  let readOnlyReason = textOf(input.readOnlyReason)
  if (source === 'bundled') {
    readOnlyReason = 'bundled'
  } else if (readOnlyReason === '') {
    if (source === 'runtime') readOnlyReason = 'runtime'
    else if (path === null) readOnlyReason = 'virtual'
    else if (isAsarPath(path)) readOnlyReason = 'bundled'
    else if (isNodeModulesPath(path)) readOnlyReason = 'plugin-provided'
    else if (source === 'custom') readOnlyReason = 'outside-writable-root'
    else if (source === 'virtual') readOnlyReason = 'virtual'
    else readOnlyReason = 'plugin-provided'
  }
  const label =
    source === 'plugin' && owner !== ''
      ? (isOfficialPackageName(owner) ? '官方插件技能（' : '插件附带技能（') + owner + '）'
      : sourceLabelOf(source)
  return {
    name,
    description,
    whenToUse,
    bodyText,
    bodyBytes: Buffer.byteLength(bodyText, 'utf8'),
    bodyMeasured: hasBody,
    fileSha256: typeof input.content === 'string' ? sha256(input.content) : null,
    source,
    rawSource:
      typeof input.rawSource === 'string' && input.rawSource !== ''
        ? input.rawSource
        : declared !== ''
          ? declared
          : null,
    sourceLabel: label,
    sourceGroup: sourceGroupOf(source),
    rank: sourceRankOf(source),
    provider: owner === '' ? 'registry' : owner,
    ownerPlugin: owner === '' ? null : owner,
    path,
    layout,
    isSymlink: false,
    canToggle: false,
    readOnlyReason,
    readOnlyMessage: readOnlyMessageOf(readOnlyReason),
    modelInvocable: input.modelInvocable !== false,
    userInvocable: input.userInvocable !== false,
    extraFiles: [],
    extraBytes: 0,
    extraFileCount: 0,
    shadowed: false,
    shadowedBy: null,
    excludedByHost: false,
    ageDays: null,
    createdAt: null,
    modifiedAt: null,
    fileSize: typeof input.content === 'string' ? Buffer.byteLength(input.content, 'utf8') : 0,
    registryOrder: order,
  }
}

/** Append one bounded, deduplicated warning. */
function pushWarning(warnings, message) {
  const text = String(message ?? '')
  if (text === '' || warnings.includes(text) || warnings.length >= MAX_WARNINGS) return
  warnings.push(text)
}

/**
 * Whether a host registry row duplicates a skill the disk channel already
 * scanned. Two independent signals:
 * 1. the row's normalized path or realpath is a scanned disk skill file;
 * 2. the row's original source is a local filesystem provider, its path is not
 *    plugin/bundled, and a scanned disk skill has the same name (some providers
 *    report a differently normalized path for the very same local skill).
 * A real third-party plugin (`node_modules`), bundled/runtime row, or a
 * different-path same-name provider row never matches and still shadows.
 *
 * @param {object} skill row already converted by registryRowToSkill
 * @param {Set<string>} diskPaths scanned disk file path keys
 * @param {Set<string>} diskNames scanned disk skill names
 * @returns {Promise<boolean>}
 */
async function isDiskDuplicateHostSkill(skill, diskPaths, diskNames) {
  const hostPath = typeof skill.path === 'string' && skill.path !== '' ? resolve(skill.path) : ''
  if (hostPath !== '') {
    if (diskPaths.has(pathKey(hostPath))) return true
    try {
      if (diskPaths.has(pathKey(await realpath(hostPath)))) return true
    } catch {
      // An unresolvable host path cannot prove duplication; fall through.
    }
  }
  const rawSource = textOf(skill.rawSource).toLowerCase()
  // A custom preset skill is only a duplicate when the disk channel scanned the
  // very same file path / realpath. If the disk channel did not see this path
  // (node_modules, app.asar or an internal preset directory), the row must be
  // kept so the resident bill stays complete; dropping it by name would lose a
  // real host-registered custom skill.
  if (rawSource === 'custom') return false
  if (!LOCAL_FILESYSTEM_SOURCES.has(rawSource)) return false
  if (hostPath !== '' && (isNodeModulesPath(hostPath) || isAsarPath(hostPath))) return false
  return diskNames.has(skill.name)
}

/**
 * Merge same-name skills: the lower rank wins; equal ranks keep the earlier
 * source order. Losers stay in the list as `shadowed: true` with a source name
 * in `shadowedBy` and (via checkup) zero resident footprint.
 * @param {object[]} skills
 * @returns {object[]}
 */
export function resolveShadowing(skills) {
  const ordered = skills.map((skill, index) => ({ skill, index }))
  ordered.sort((left, right) => {
    const rankDiff = sourceRankOf(left.skill.source) - sourceRankOf(right.skill.source)
    if (rankDiff !== 0) return rankDiff
    return left.index - right.index
  })
  const winners = new Map()
  for (const item of ordered) {
    const skill = item.skill
    const existing = winners.get(skill.name)
    if (existing === undefined) {
      winners.set(skill.name, skill)
      skill.shadowed = false
      skill.shadowedBy = null
    } else {
      skill.shadowed = true
      skill.shadowedBy = existing.source
    }
  }
  return skills
}

/** Assign stable unique ids, disambiguating rare same-source duplicates. */
export function assignSkillIds(skills) {
  const seen = new Set()
  for (const skill of skills) {
    const base = skill.source + '::' + skill.name
    let id = base
    if (seen.has(id)) {
      id = base + '::' + shortHash((skill.path ?? '') + '|' + (skill.registryOrder ?? skill.name))
    }
    let counter = 2
    while (seen.has(id)) {
      id = base + '::' + shortHash(String(counter) + '|' + (skill.path ?? ''))
      counter += 1
    }
    seen.add(id)
    skill.id = id
  }
  return skills
}

/**
 * Run full discovery: physical roots + host registry, then shadowing + ids.
 *
 * @param {object} host host adapter
 * @param {{ warnings?: string[], cwd?: string }} [options]
 * @returns {Promise<{ roots: object[], skills: object[], warnings: string[], registryAvailable: boolean, registryComplete: boolean }>}
 */
export async function scanSkills(host, options = {}) {
  const settings = isRecord(options) ? options : {}
  const adapter = isRecord(host) ? host : {}
  const warnings = Array.isArray(settings.warnings) ? [...settings.warnings] : []
  const roots = await discoverRoots(adapter)
  const skills = []
  for (const root of roots) {
    if (!root.exists) continue
    try {
      const result = await scanSkillRoot(root, { warnings })
      root.skillCount = result.skillCount
      for (const skill of result.skills) skills.push(skill)
    } catch (error) {
      pushWarning(warnings, '扫描技能目录失败：' + root.path + '（' + describeError(error) + '）')
    }
  }

  // Everything the disk channel already found, keyed both by normalized path
  // and by resolved realpath (Windows comparison is case-insensitive).
  const diskPaths = new Set()
  const diskNames = new Set()
  for (const skill of skills) {
    diskNames.add(skill.name)
    if (typeof skill.path !== 'string' || skill.path === '') continue
    const normalized = resolve(skill.path)
    diskPaths.add(pathKey(normalized))
    try {
      diskPaths.add(pathKey(await realpath(normalized)))
    } catch {
      // A path that cannot be resolved is still covered by its normalized form.
    }
  }

  let registryAvailable = false
  let registryComplete = false
  if (typeof adapter.registrySkills === 'function') {
    try {
      const registry = await adapter.registrySkills(
        typeof settings.cwd === 'string' && settings.cwd !== '' ? { cwd: settings.cwd } : {},
      )
      registryAvailable = isRecord(registry) && registry.available === true
      registryComplete = isRecord(registry) && registry.complete === true
      if (isRecord(registry) && typeof registry.warning === 'string' && registry.warning !== '') {
        pushWarning(warnings, registry.warning)
      }
      if (isRecord(registry) && Array.isArray(registry.skills)) {
        for (const [index, row] of registry.skills.entries()) {
          const skill = registryRowToSkill(row, index)
          if (skill.name === '') continue
          if (await isDiskDuplicateHostSkill(skill, diskPaths, diskNames)) continue
          if (!isValidSkillName(skill.name)) {
            pushWarning(warnings, '忽略名称非 kebab-case 的宿主技能：' + skill.name)
            continue
          }
          skills.push(skill)
        }
      }
    } catch (error) {
      pushWarning(warnings, '合并宿主技能注册表失败：' + describeError(error))
      registryAvailable = false
      registryComplete = false
    }
  }

  if (typeof adapter.warnings !== 'undefined' && Array.isArray(adapter.warnings)) {
    for (const warning of adapter.warnings) pushWarning(warnings, warning)
  }

  resolveShadowing(skills)
  assignSkillIds(skills)
  let excludedByName = new Set()
  if (typeof adapter.excludedSkills === 'function') {
    try {
      const excluded = await adapter.excludedSkills()
      if (Array.isArray(excluded)) {
        excludedByName = new Set(excluded.map((value) => textOf(value).toLowerCase()).filter((value) => value !== ''))
      }
    } catch (error) {
      pushWarning(warnings, '读取宿主 excludedSkills 失败：' + describeError(error))
    }
  }
  for (const skill of skills) {
    skill.excludedByHost = skill.shadowed !== true && excludedByName.has(skill.name.toLowerCase())
  }
  return {
    roots,
    skills,
    warnings: warnings.slice(0, MAX_WARNINGS),
    registryAvailable,
    registryComplete,
    excludedSkills: [...excludedByName],
  }
}
