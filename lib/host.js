/**
 * Host adapter: the defensive, read-only seam between 轻装 · 技能 (Skill Slim)
 * and the DeepSeek Harness services.
 *
 * No service here is mandatory. Every capability probe tries the host contract,
 * and a missing service, a missing method or a throwing call degrades to an
 * empty value plus one warning; nothing in this module throws into the plugin
 * load or a route handler (handoff spec §2.3: DSH 0.1.5+ / 0.2.x / 0.3.x / 0.4.x wide
 * compatibility).
 *
 * Cross-version degradation chains implemented here:
 * - DSH home: explicit override -> $DSH_HOME -> ~/.dsh;
 * - agents home: explicit override -> $DSH_AGENTS_HOME -> ~/.agents;
 * - profile: profileContext -> explicit override -> $DSH_PROFILE -> --profile;
 * - workspace: host workingDirectory -> options.cwd -> process.cwd(), then the
 *   nearest ancestor holding a `.git` entry (a directory or a gitdir file);
 * - custom skill dirs: live loader skill-filesystem rows, reading both
 *   entry.options.config.customSkillDirs and entry.fiber.config.customSkillDirs;
 * - registry rows: DSH 0.3 inject-captured skills -> ctx.skills.snapshot({ scope, cwd })
 *   -> ctx.skills.list({ scope, cwd }), with an optional
 *   ctx.skills.get(name, { scope, cwd }) body read, a bounded retry while the
 *   host reports complete: false, and an optional agentPresets.acquireScope()
 *   lease released in finally.
 *
 * 宿主会话日志加载后立即按白名单裁剪，不检查、不回传聊天正文：
 * sessionQuery 仅读取白名单内的结构化元数据用于可观测触发统计，绝不编造用量数据。
 *
 * @module dsh-skill-slim/host
 */
import { existsSync } from 'node:fs'
import { readFile, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

/** Profile patch file name (0.2.x+ layer). */
const PATCH_FILENAME = 'cordis.patch.yml'

/** Plugin data directory inside the DSH home. */
const DATA_DIR_NAME = 'skill-slim'

/** Sister plugin package name. */
export const SISTER_PLUGIN_NAME = 'dsh-plugin-slim'

/** Upper bound for one skill body read from the host registry. */
export const MAX_BODY_BYTES = 1024 * 1024

/** Warning bounds: one adapter instance never accumulates without limit. */
const MAX_WARNINGS = 30
const MAX_WARNING_CHARS = 500

/** Default retry count when the host snapshot reports complete: false. */
export const DEFAULT_COMPLETE_RETRIES = 3

/** Default delay between incomplete-snapshot retries (ms). */
export const DEFAULT_COMPLETE_RETRY_DELAY_MS = 900

/** Hard bounds so a broken host cannot stall a panel request forever. */
const MAX_COMPLETE_RETRIES = 10
const MAX_COMPLETE_RETRY_DELAY_MS = 5000

/** The `--profile` fallback used when no profile name can be resolved. */
export const PROFILE_PLACEHOLDER = '<你的profile名>'

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** @param {unknown} value @returns {string} trimmed string or '' */
function textOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/** @param {unknown} value @returns {string | undefined} */
function optionalText(value) {
  const text = textOf(value)
  return text === '' ? undefined : text
}

/**
 * Case-normalized path key: Windows comparisons are case-insensitive while
 * other platforms keep the original spelling.
 * @param {unknown} value
 * @returns {string}
 */
export function pathKey(value) {
  if (typeof value !== 'string' || value === '') return ''
  return process.platform === 'win32' ? value.toLowerCase() : value
}

/**
 * Describe an unknown error without a stack.
 * @param {unknown} error
 * @returns {string}
 */
export function describeError(error) {
  if (error instanceof Error && error.message !== '') return error.message
  const text = String(error)
  return text === '' ? 'unknown error' : text
}

/**
 * Read one optional host service without ever throwing. Property access on an
 * un-injected cordis service throws, so use ctx.get and try both the
 * non-strict and the strict form (mirrors the installed plugins).
 * @param {*} ctx
 * @param {string} name
 * @returns {unknown}
 */
export function tryGet(ctx, name) {
  if (!ctx || typeof ctx.get !== 'function') return undefined
  try {
    const viaNonStrict = ctx.get(name, false)
    if (viaNonStrict !== undefined) return viaNonStrict
  } catch {
    // Fall through to the strict form.
  }
  try {
    return ctx.get(name)
  } catch {
    return undefined
  }
}

/**
 * Case-aware containment test for two absolute paths: true when `child` is
 * `parent` itself or strictly inside it. A sibling sharing a prefix
 * (`skills-2` vs `skills`) is not contained.
 * @param {string} parent
 * @param {string} child
 * @returns {boolean}
 */
export function isInsidePath(parent, child) {
  if (typeof parent !== 'string' || parent === '' || typeof child !== 'string' || child === '') return false
  const caseInsensitive = process.platform === 'win32' || process.platform === 'darwin'
  const normalizedParent = caseInsensitive ? resolve(parent).toLowerCase() : resolve(parent)
  const normalizedChild = caseInsensitive ? resolve(child).toLowerCase() : resolve(child)
  if (normalizedParent === normalizedChild) return true
  const rel = relative(normalizedParent, normalizedChild)
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
}

/** Whether a path points at a node_modules tree (plugin-provided, read-only). */
export function isNodeModulesPath(value) {
  if (typeof value !== 'string' || value === '') return false
  return value.split(/[\\/]+/).includes('node_modules')
}

/** Whether a path points inside an asar archive (bundled, read-only). */
export function isAsarPath(value) {
  return typeof value === 'string' && value.toLowerCase().includes('.asar')
}

/**
 * Whether a package name belongs to the official DSH scope (`@deepseek-ai/*`).
 * Pure, trimmed, case-insensitive prefix check.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isOfficialPackageName(value) {
  return typeof value === 'string' && value.trim().toLowerCase().startsWith('@deepseek-ai/')
}

/** Promise-based delay helper for the bounded snapshot retry. */
function sleep(ms) {
  return new Promise((resolveSleep) => {
    const timer = setTimeout(resolveSleep, ms)
    if (timer && typeof timer.unref === 'function') timer.unref()
  })
}

/** Backoff delays (ms) for transient Windows rename lock conflicts. */
export const RENAME_RETRY_DELAYS = Object.freeze([25, 50, 100, 200])

const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES'])

/**
 * Rename with bounded exponential-ish backoff for transient Windows file lock
 * errors (EPERM / EBUSY / EACCES). Other errors fail immediately. On final
 * failure the source temp file is best-effort removed before rethrowing.
 *
 * @param {string} src
 * @param {string} dest
 * @param {{ renameFn?: Function, delays?: number[], sleepFn?: Function, removeFn?: Function }} [options]
 * @returns {Promise<void>}
 */
export async function renameWithRetry(src, dest, options = {}) {
  const settings = isRecord(options) ? options : {}
  const renameFn = typeof settings.renameFn === 'function' ? settings.renameFn : rename
  const sleepFn = typeof settings.sleepFn === 'function' ? settings.sleepFn : sleep
  const removeFn = typeof settings.removeFn === 'function' ? settings.removeFn : rm
  const delays = Array.isArray(settings.delays)
    ? settings.delays
        .filter((value) => typeof value === 'number' && Number.isFinite(value) && value >= 0)
        .map((value) => Math.floor(value))
    : [...RENAME_RETRY_DELAYS]
  let retries = 0
  for (;;) {
    try {
      await renameFn(src, dest)
      return
    } catch (error) {
      const code = error && typeof error === 'object' && typeof error.code === 'string' ? error.code : ''
      if (RETRYABLE_RENAME_CODES.has(code) && retries < delays.length) {
        const delay = delays[retries]
        retries += 1
        await sleepFn(delay)
        continue
      }
      if (typeof src === 'string' && src !== '') {
        try {
          await removeFn(src, { force: true })
        } catch {
          // best effort cleanup before surfacing the rename failure
        }
      }
      throw error
    }
  }
}

/** Clamp one optional non-negative integer option. */
function nonNegativeInt(value, fallback, max) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return fallback
  return Math.min(Math.floor(value), max)
}

/** Read the first defined option among aliases. */
function firstOption(settings, keys, fallback) {
  for (const key of keys) {
    if (Object.hasOwn(settings, key) && settings[key] !== undefined && settings[key] !== null) return settings[key]
  }
  return fallback
}

/** Join two warning strings without losing either fact. */
function joinWarnings(existing, next) {
  const first = typeof existing === 'string' && existing !== '' ? existing : ''
  const second = typeof next === 'string' && next !== '' ? next : ''
  if (first === '') return second === '' ? null : second
  if (second === '' || first.includes(second)) return first
  return first + '；' + second
}

/**
 * Resolve the harness home directory: explicit override -> $DSH_HOME ->
 * ~/.dsh (documented default).
 * @param {{ home?: string, env?: Record<string, string | undefined> }} [options]
 * @returns {string}
 */
export function resolveDshHome(options = {}) {
  const settings = isRecord(options) ? options : {}
  if (typeof settings.home === 'string' && settings.home.trim() !== '') return resolve(settings.home)
  const env = settings.env ?? process.env
  if (typeof env?.DSH_HOME === 'string' && env.DSH_HOME.trim() !== '') return resolve(env.DSH_HOME)
  return join(homedir(), '.dsh')
}

/**
 * Resolve the agents home directory: explicit override -> $DSH_AGENTS_HOME ->
 * ~/.agents (skills live under `<agentsHome>/skills`).
 * @param {{ agentsHome?: string, env?: Record<string, string | undefined> }} [options]
 * @returns {string}
 */
export function resolveAgentsHome(options = {}) {
  const settings = isRecord(options) ? options : {}
  if (typeof settings.agentsHome === 'string' && settings.agentsHome.trim() !== '') return resolve(settings.agentsHome)
  const env = settings.env ?? process.env
  if (typeof env?.DSH_AGENTS_HOME === 'string' && env.DSH_AGENTS_HOME.trim() !== '') return resolve(env.DSH_AGENTS_HOME)
  return join(homedir(), '.agents')
}

/** Read --profile <name> (or --profile=<name>) from a CLI argv. @param {unknown} argv */
function detectProfileName(argv) {
  const args = Array.isArray(argv) ? argv.map((value) => String(value)) : []
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === '--profile') {
      const next = args[index + 1]
      if (next !== undefined && next !== '' && !next.startsWith('-')) return next
    }
    if (arg.startsWith('--profile=')) {
      const value = arg.slice('--profile='.length)
      if (value !== '') return value
    }
  }
  return ''
}

/**
 * Resolve the active profile name: explicit override -> profileContext.name ->
 * $DSH_PROFILE -> --profile. A profileContext.dir under `<dshHome>/profiles/`
 * also names the profile (`.../profiles/desktop` -> `desktop`).
 * @param {*} ctx
 * @param {{ profileName?: string, env?: Record<string, string | undefined>, argv?: string[], home?: string }} [options]
 * @returns {string}
 */
export function resolveProfileName(ctx, options = {}) {
  const settings = isRecord(options) ? options : {}
  const explicit = optionalText(settings.profileName)
  if (explicit !== undefined) return explicit
  const profileContext = tryGet(ctx, 'profileContext')
  if (isRecord(profileContext)) {
    const fromName = optionalText(profileContext.name) ?? optionalText(profileContext.profileName)
    if (fromName !== undefined) return fromName
    const dir = textOf(profileContext.dir)
    if (dir !== '') {
      const parent = basename(dirname(resolve(dir)))
      if (parent === 'profiles') return basename(resolve(dir))
    }
  }
  const env = settings.env ?? process.env
  const fromEnv = optionalText(env?.DSH_PROFILE)
  if (fromEnv !== undefined) return fromEnv
  return detectProfileName(settings.argv ?? process.argv)
}

/**
 * Resolve the profile directory in use. profileContext is authoritative when
 * present; the explicit override and env/argv fallbacks keep the adapter
 * testable off a live host. '' means not resolvable.
 * @param {*} ctx
 * @param {{ profilePath?: string, profileName?: string, env?: Record<string, string | undefined>, argv?: string[], home?: string }} [options]
 * @returns {string}
 */
export function resolveProfilePath(ctx, options = {}) {
  const settings = isRecord(options) ? options : {}
  if (typeof settings.profilePath === 'string' && settings.profilePath !== '') return resolve(settings.profilePath)
  const profileContext = tryGet(ctx, 'profileContext')
  if (isRecord(profileContext) && textOf(profileContext.dir) !== '') return resolve(textOf(profileContext.dir))
  const name = resolveProfileName(ctx, settings)
  if (name === '') return ''
  return join(resolveDshHome(settings), 'profiles', name)
}

/**
 * Resolve the plugin data root: dshHomePath('skill-slim') ->
 * profileContext.home/skill-slim -> $DSH_HOME/skill-slim -> ~/.dsh/skill-slim.
 * @param {*} ctx
 * @param {{ home?: string, env?: Record<string, string | undefined> }} [options]
 * @returns {string}
 */
export function resolveDataRoot(ctx, options = {}) {
  const settings = isRecord(options) ? options : {}
  const homePath = tryGet(ctx, 'dshHomePath')
  if (typeof homePath === 'function') {
    try {
      const value = homePath(DATA_DIR_NAME)
      if (typeof value === 'string' && value.trim() !== '') return value
    } catch {
      // A throwing host helper degrades to the next source.
    }
  }
  const profileContext = tryGet(ctx, 'profileContext')
  if (isRecord(profileContext) && textOf(profileContext.home) !== '') {
    return join(profileContext.home, DATA_DIR_NAME)
  }
  return join(resolveDshHome(settings), DATA_DIR_NAME)
}

/** Normalize one candidate directory value to an absolute path or ''. */
function normalizeDir(value) {
  const text = textOf(value)
  if (text === '') return ''
  try {
    return resolve(text)
  } catch {
    return ''
  }
}

/** Recursively collect directory strings from arrays / nested option objects. */
function collectDirValues(value, out, depth = 0) {
  if (depth > 4 || out.length >= 200) return
  if (typeof value === 'string') {
    const dir = normalizeDir(value)
    if (dir !== '') out.push(dir)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectDirValues(item, out, depth + 1)
    return
  }
  if (isRecord(value)) {
    const known = ['dirs', 'customSkillDirs', 'directories', 'paths'].filter((key) => Object.hasOwn(value, key))
    if (known.length > 0) {
      for (const key of known) collectDirValues(value[key], out, depth + 1)
    } else {
      for (const nested of Object.values(value)) collectDirValues(nested, out, depth + 1)
    }
  }
}

/**
 * Deduplicate normalized directory paths. Windows comparison is
 * case-insensitive; the first spelling is preserved.
 * @param {string[]} dirs
 * @returns {string[]}
 */
export function dedupeDirs(dirs) {
  const seen = new Set()
  const out = []
  for (const dir of Array.isArray(dirs) ? dirs : []) {
    const text = normalizeDir(dir)
    if (text === '') continue
    const key = pathKey(text)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(text)
  }
  return out
}

/** Iterate loader entries across the known shapes (array / Map / iterable). */
async function readLoaderEntries(ctx) {
  const loader = tryGet(ctx, 'loader')
  if (!isRecord(loader)) return []
  if (Array.isArray(loader.entries)) return loader.entries
  const read = typeof loader.entries === 'function' ? loader.entries : typeof loader.list === 'function' ? loader.list : null
  if (read === null) return []
  try {
    const rows = await read.call(loader)
    if (Array.isArray(rows)) return rows
    if (rows instanceof Map) return [...rows.values()]
    if (rows && typeof rows !== 'string' && typeof rows[Symbol.iterator] === 'function') return [...rows]
    return []
  } catch {
    return []
  }
}

/**
 * Extract `skill-filesystem` customSkillDirs from live loader rows.
 * Compatibility: the same list may live in entry.options.config, entry.config
 * or entry.fiber.config; a row is matched by id, module name or package name.
 * @param {*} ctx
 * @param {{ env?: Record<string, string | undefined> }} [options]
 * @returns {Promise<{ dirs: string[], warning: string | null }>}
 */
export async function readCustomSkillDirs(ctx, options = {}) {
  const settings = isRecord(options) ? options : {}
  const rows = await readLoaderEntries(ctx)
  const dirs = []
  for (const row of rows) {
    if (!isRecord(row)) continue
    const rowOptions = isRecord(row.options) ? row.options : {}
    const rowConfig = isRecord(row.config) ? row.config : {}
    const fiber = isRecord(row.fiber) ? row.fiber : {}
    const fiberConfig = isRecord(fiber.config) ? fiber.config : {}
    const names = [
      optionalText(row.id),
      optionalText(row.entryId),
      optionalText(row.name),
      optionalText(rowOptions.name),
      optionalText(rowOptions.id),
      optionalText(fiber.name),
    ].filter((value) => value !== undefined)
    const matched = names.some((name) => name.toLowerCase().includes('skill-filesystem'))
    if (!matched) continue
    for (const config of [rowOptions.config, rowConfig, fiberConfig]) {
      if (!isRecord(config) || !Object.hasOwn(config, 'customSkillDirs')) continue
      collectDirValues(config.customSkillDirs, dirs)
    }
  }
  // customSkillDirs are optional: an absent list is a normal configuration,
  // never a warning. The shape mirrors readRegistrySkills for callers.
  return { dirs: dedupeDirs(dirs), warning: null }
}

/**
 * Read the host tool-skill excludedSkills list from live loader rows.
 * Compatibility: options.config.excludedSkills and fiber.config.excludedSkills
 * are both honored; a row is matched by id, module name or package name.
 * @param {*} ctx
 * @returns {Promise<string[]>}
 */
export async function readExcludedSkills(ctx) {
  const rows = await readLoaderEntries(ctx)
  const out = []
  const seen = new Set()
  for (const row of rows) {
    if (!isRecord(row)) continue
    const rowOptions = isRecord(row.options) ? row.options : {}
    const rowConfig = isRecord(row.config) ? row.config : {}
    const fiber = isRecord(row.fiber) ? row.fiber : {}
    const fiberConfig = isRecord(fiber.config) ? fiber.config : {}
    const names = [
      optionalText(row.id),
      optionalText(row.entryId),
      optionalText(row.name),
      optionalText(rowOptions.name),
      optionalText(rowOptions.id),
      optionalText(fiber.name),
    ].filter((value) => value !== undefined)
    const matched = names.some((name) => name.toLowerCase().includes('tool-skill'))
    if (!matched) continue
    for (const config of [rowOptions.config, rowConfig, fiberConfig]) {
      if (!isRecord(config) || !Array.isArray(config.excludedSkills)) continue
      for (const value of config.excludedSkills) {
        const name = textOf(value)
        if (name === '' || seen.has(name)) continue
        seen.add(name)
        out.push(name)
        if (out.length >= 2000) return out
      }
    }
  }
  return out
}

/**
 * Resolve the current workspace root without requiring a host service:
 * workingDirectory -> options.cwd -> process.cwd().
 * @param {*} ctx
 * @param {{ cwd?: string }} [options]
 * @returns {string}
 */
export function resolveWorkspaceRoot(ctx, options = {}) {
  const settings = isRecord(options) ? options : {}
  const explicit = normalizeDir(settings.cwd)
  if (explicit !== '') return explicit
  const working = tryGet(ctx, 'workingDirectory')
  if (typeof working === 'string' && working.trim() !== '') return resolve(working)
  if (isRecord(working)) {
    const nested = optionalText(working.path) ?? optionalText(working.dir) ?? optionalText(working.cwd)
    if (nested !== undefined) return resolve(nested)
  }
  const workspace = tryGet(ctx, 'workspace')
  if (isRecord(workspace)) {
    const nested = optionalText(workspace.root) ?? optionalText(workspace.path) ?? optionalText(workspace.dir)
    if (nested !== undefined) return resolve(nested)
  }
  try {
    return process.cwd()
  } catch {
    return ''
  }
}

/**
 * Walk upward from `startDir` to the nearest directory containing a `.git`
 * entry. Falls back to `startDir` itself when no marker exists.
 * @param {string} startDir
 * @param {{ exists?: (path: string) => boolean }} [options]
 * @returns {string}
 */
export function findProjectRoot(startDir, options = {}) {
  const settings = isRecord(options) ? options : {}
  const exists = typeof settings.exists === 'function' ? settings.exists : existsSync
  const start = normalizeDir(startDir)
  if (start === '') return ''
  let current = start
  for (let depth = 0; depth < 64; depth += 1) {
    try {
      if (exists(join(current, '.git'))) return current
    } catch {
      // A throwing existence probe degrades to the parent walk.
    }
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  return start
}

/**
 * Build the install command for the sister plugin, bound to the active profile
 * when one is resolvable. Never executed by this plugin.
 * @param {string} profileName
 * @returns {string}
 */
export function buildInstallCommand(profileName) {
  const name = typeof profileName === 'string' && profileName.trim() !== '' ? profileName.trim() : PROFILE_PLACEHOLDER
  return 'dsh plugin --profile ' + name + ' add ' + SISTER_PLUGIN_NAME
}

/**
 * Detect whether the sister plugin `dsh-plugin-slim` is installed in the active
 * profile. Read-only and defensive: profile package.json, node_modules and the
 * live loader are each optional evidence sources.
 * @param {*} ctx
 * @param {{ profilePath?: string, profileName?: string, home?: string, env?: Record<string, string | undefined>, argv?: string[] }} [options]
 * @returns {Promise<{ packageName: string, installed: boolean, installCommand: string, evidence: string[] }>}
 */
export async function detectSisterPlugin(ctx, options = {}) {
  const settings = isRecord(options) ? options : {}
  const profileName = (() => {
    try {
      return resolveProfileName(ctx, settings)
    } catch {
      return ''
    }
  })()
  const profileDir = (() => {
    try {
      return resolveProfilePath(ctx, settings)
    } catch {
      return ''
    }
  })()
  const evidence = []
  if (profileDir !== '' && existsSync(join(profileDir, 'node_modules', SISTER_PLUGIN_NAME, 'package.json'))) {
    evidence.push('node_modules')
  }
  if (profileDir !== '') {
    try {
      const parsed = JSON.parse(await readFile(join(profileDir, 'package.json'), 'utf8'))
      if (isRecord(parsed)) {
        for (const group of ['dependencies', 'devDependencies', 'peerDependencies']) {
          const value = parsed[group]
          if (isRecord(value) && Object.hasOwn(value, SISTER_PLUGIN_NAME)) evidence.push(group)
        }
      }
    } catch {
      // A missing or malformed profile package.json is not an error.
    }
  }
  const rows = await readLoaderEntries(ctx)
  for (const row of rows) {
    if (!isRecord(row)) continue
    const rowOptions = isRecord(row.options) ? row.options : {}
    const names = [row.name, row.id, row.entryId, rowOptions.name, rowOptions.id]
      .map((value) => textOf(value).toLowerCase())
      .filter((value) => value !== '')
    if (names.some((name) => name === SISTER_PLUGIN_NAME || name.includes(SISTER_PLUGIN_NAME))) {
      evidence.push('loader')
      break
    }
  }
  return {
    packageName: SISTER_PLUGIN_NAME,
    installed: evidence.length > 0,
    installCommand: buildInstallCommand(profileName),
    evidence: [...new Set(evidence)],
  }
}

/** Flatten a Map / Array / plain object / { skills } snapshot into rows. */
function registryRowsOf(value) {
  if (value === undefined || value === null) return []
  if (Array.isArray(value)) return value
  if (value instanceof Map) return [...value.values()]
  if (isRecord(value)) {
    for (const key of ['skills', 'items', 'entries', 'list']) {
      if (Array.isArray(value[key])) return value[key]
      if (value[key] instanceof Map) return [...value[key].values()]
    }
    if (typeof value.name === 'string') return [value]
    return Object.values(value)
  }
  if (typeof value === 'object' && typeof value[Symbol.iterator] === 'function') return [...value]
  return []
}

/** Normalize one registry row into the scanner's raw skill shape. */
function normalizeRegistryRow(row) {
  if (typeof row === 'string') {
    const name = row.trim()
    return name === '' ? null : { name, description: '' }
  }
  if (!isRecord(row)) return null
  const name = optionalText(row.name) ?? optionalText(row.id) ?? optionalText(row.skillName)
  if (name === undefined) return null
  const sourceValue = textOf(row.source)
  const provider = optionalText(row.provider) ?? optionalText(row.ownerPlugin) ?? optionalText(row.plugin)
  const path =
    optionalText(row.path) ??
    optionalText(row.filePath) ??
    optionalText(row.skillPath) ??
    optionalText(row.location) ??
    optionalText(row.dir)
  const normalizedPath = path === undefined ? null : resolve(path)
  // DSH 0.3 SkillSummary carries source values; bundled / runtime / custom /
  // virtual are kept honestly, while an unknown source without a path is
  // reported as `virtual`. Local filesystem provider spellings such as `user`
  // or `project` remain `plugin` here and retain rawSource for disk dedupe.
  let source
  if (
    sourceValue === 'bundled' ||
    sourceValue === 'runtime' ||
    sourceValue === 'custom' ||
    sourceValue === 'virtual'
  ) {
    source = sourceValue
  } else if (normalizedPath !== null && isAsarPath(normalizedPath)) {
    // A path inside an asar archive is a bundled asset, not a plugin row.
    source = 'bundled'
  } else if (sourceValue === 'plugin') {
    source = 'plugin'
  } else if (normalizedPath === null) {
    source = 'virtual'
  } else {
    source = 'plugin'
  }
  // DSH 0.3 nests invocation flags under SkillSummary.invocation. Read that
  // first, then fall back to the legacy flat spellings.
  const invocation = isRecord(row.invocation) ? row.invocation : null
  let modelInvocable
  if (invocation !== null && typeof invocation.modelInvocable === 'boolean') {
    modelInvocable = invocation.modelInvocable
  } else if (typeof row.modelInvocable === 'boolean') {
    modelInvocable = row.modelInvocable
  } else {
    const disable = row.disableModelInvocation ?? row['disable-model-invocation']
    modelInvocable = disable !== true
  }
  let userInvocable
  if (invocation !== null && typeof invocation.userInvocable === 'boolean') {
    userInvocable = invocation.userInvocable
  } else if (typeof row.userInvocable === 'boolean') {
    userInvocable = row.userInvocable
  } else {
    userInvocable = row['user-invocable'] !== false
  }
  // A registry row is never writable through this plugin; classify the exact
  // read-only reason from the real path first, then from the source.
  let readOnlyReason
  if (source === 'bundled') readOnlyReason = 'bundled'
  else if (source === 'runtime') readOnlyReason = 'runtime'
  else if (normalizedPath === null) readOnlyReason = 'virtual'
  else if (isAsarPath(normalizedPath)) readOnlyReason = 'bundled'
  else if (isNodeModulesPath(normalizedPath)) readOnlyReason = 'plugin-provided'
  else if (source === 'custom') readOnlyReason = 'outside-writable-root'
  else if (source === 'virtual') readOnlyReason = 'virtual'
  else readOnlyReason = 'plugin-provided'
  return {
    name,
    description: typeof row.description === 'string' ? row.description : '',
    // Keep the host's original source spelling: the scanner needs it to tell a
    // filesystem-provider duplicate (user/project/custom/...) apart from a real
    // third-party plugin row before it fabricates a ghost `plugin::` copy.
    rawSource: sourceValue || null,
    whenToUse:
      optionalText(row.whenToUse) ??
      optionalText(row['when-to-use']) ??
      optionalText(row.when_to_use) ??
      null,
    content: typeof row.content === 'string' ? row.content : typeof row.bodyText === 'string' ? row.bodyText : undefined,
    path: normalizedPath,
    source,
    provider: provider ?? null,
    ownerPlugin: optionalText(row.ownerPlugin) ?? provider ?? null,
    modelInvocable,
    userInvocable,
    readOnlyReason,
  }
}

/**
 * Release one agentPresets acquireScope lease: prefer Symbol.asyncDispose,
 * then lease.dispose(), then Symbol.dispose(). Never throws.
 * @param {unknown} lease
 */
async function releaseScopeLease(lease) {
  if (lease === null || lease === undefined) return
  try {
    const asyncDispose = typeof Symbol.asyncDispose === 'symbol' ? Symbol.asyncDispose : null
    if (asyncDispose !== null && typeof lease[asyncDispose] === 'function') {
      await lease[asyncDispose]()
      return
    }
    if (typeof lease.dispose === 'function') {
      await lease.dispose()
      return
    }
    const syncDispose = typeof Symbol.dispose === 'symbol' ? Symbol.dispose : null
    if (syncDispose !== null && typeof lease[syncDispose] === 'function') {
      await lease[syncDispose]()
    }
  } catch {
    // Lease release must never turn a successful scan into a failure.
  }
}

/**
 * Acquire an optional agent preset scope lease. Any failure degrades to an
 * unscoped read with a clear warning instead of blocking the report.
 * DSH 0.3 `lease.key` may be a Symbol, object or string scope token; pass it
 * through verbatim without coercing or trimming.
 * @param {unknown} agentPresets
 * @returns {Promise<{ scope: unknown, lease: unknown, warning: string | null }>}
 */
async function acquireAgentPresetScope(agentPresets) {
  if (!isRecord(agentPresets) || typeof agentPresets.acquireScope !== 'function') {
    return { scope: undefined, lease: null, warning: null }
  }
  try {
    const lease = await agentPresets.acquireScope(undefined)
    const rawKey = isRecord(lease) ? lease.key : undefined
    const validKey =
      rawKey !== undefined && rawKey !== null && (typeof rawKey !== 'string' || rawKey.trim() !== '')
    if (!validKey) {
      await releaseScopeLease(lease)
      return {
        scope: undefined,
        lease: null,
        warning: '获取 agentPresets 作用域失败：返回值缺少有效 key，已降级为无 scope 读取',
      }
    }
    return { scope: rawKey, lease, warning: null }
  } catch (error) {
    return {
      scope: undefined,
      lease: null,
      warning: '获取 agentPresets 作用域失败：' + describeError(error) + '；已降级为无 scope 读取',
    }
  }
}

/**
 * Read the host skill registry without ever throwing.
 * DSH 0.3: acquire the optional agentPresets scope lease, pass { scope, cwd }
 * to snapshot / list / get, retry a bounded number of times while the host
 * reports complete: false, and always release the lease in finally.
 * Snapshot first, list second; an explicit rejection degrades to a warning.
 * @param {*} ctx
 * @param {{
 *   cwd?: string,
 *   maxBodyBytes?: number,
 *   skills?: object,
 *   agentPresets?: object,
 *   completeRetries?: number,
 *   retryDelayMs?: number,
 *   maxCompleteRetries?: number,
 *   retries?: number,
 *   completeRetryDelayMs?: number,
 *   completeRetryDelay?: number,
 *   retryDelay?: number,
 * }} [options]
 * @returns {Promise<{ available: boolean, complete: boolean, skills: object[], warning: string | null }>}
 */
export async function readRegistrySkills(ctx, options = {}) {
  const settings = isRecord(options) ? options : {}
  const cwd = typeof settings.cwd === 'string' && settings.cwd !== '' ? settings.cwd : undefined
  const maxBodyBytes =
    typeof settings.maxBodyBytes === 'number' && settings.maxBodyBytes > 0 ? Math.floor(settings.maxBodyBytes) : MAX_BODY_BYTES
  const service = isRecord(settings.skills) ? settings.skills : tryGet(ctx, 'skills')
  if (!isRecord(service) || (typeof service.snapshot !== 'function' && typeof service.list !== 'function')) {
    return {
      available: false,
      complete: false,
      skills: [],
      warning: '宿主 skills 服务不可用：仅使用磁盘扫描结果',
    }
  }
  const agentPresets = isRecord(settings.agentPresets) ? settings.agentPresets : tryGet(ctx, 'agentPresets')
  const retriesOption = firstOption(
    settings,
    ['completeRetries', 'maxCompleteRetries', 'maxRetries', 'retries', 'retryCount', 'completeRetryCount'],
    DEFAULT_COMPLETE_RETRIES,
  )
  const delayOption = firstOption(
    settings,
    ['retryDelayMs', 'completeRetryDelayMs', 'completeRetryDelay', 'retryDelay', 'delayMs'],
    DEFAULT_COMPLETE_RETRY_DELAY_MS,
  )
  const maxCompleteRetries = nonNegativeInt(retriesOption, DEFAULT_COMPLETE_RETRIES, MAX_COMPLETE_RETRIES)
  const retryDelayMs = nonNegativeInt(delayOption, DEFAULT_COMPLETE_RETRY_DELAY_MS, MAX_COMPLETE_RETRY_DELAY_MS)
  const scopeResult = await acquireAgentPresetScope(agentPresets)
  let warning = scopeResult.warning
  const lease = scopeResult.lease
  try {
    const callOptions = {
      ...(cwd === undefined ? {} : { cwd }),
      ...(scopeResult.scope === undefined ? {} : { scope: scopeResult.scope }),
    }
    const invokeWithRetry = async (method) => {
      let attempts = 0
      for (;;) {
        let value
        try {
          value = await method()
        } catch (error) {
          return { ok: false, error, attempts }
        }
        const complete = !(isRecord(value) && value.complete === false)
        if (complete || attempts >= maxCompleteRetries) {
          return { ok: true, value, attempts, complete }
        }
        attempts += 1
        if (retryDelayMs > 0) await sleep(retryDelayMs)
      }
    }
    let raw
    let used = ''
    if (typeof service.snapshot === 'function') {
      const result = await invokeWithRetry(() => service.snapshot(callOptions))
      if (result.ok) {
        raw = result.value
        used = 'snapshot'
        if (!result.complete) {
          warning = joinWarnings(
            warning,
            '宿主 skills 快照未完整就绪（complete: false，已重试 ' +
              result.attempts +
              ' 次）：技能清单可能缺少部分条目，请稍后重新体检',
          )
        }
      } else {
        warning = joinWarnings(warning, '读取 skills.snapshot() 失败：' + describeError(result.error))
      }
    }
    if (used === '' && typeof service.list === 'function') {
      const result = await invokeWithRetry(() => service.list(callOptions))
      if (result.ok) {
        raw = result.value
        used = 'list'
        if (!result.complete) {
          warning = joinWarnings(
            warning,
            '宿主 skills 列表未完整就绪（complete: false，已重试 ' +
              result.attempts +
              ' 次）：技能清单可能缺少部分条目，请稍后重新体检',
          )
        }
      } else {
        warning = joinWarnings(warning, '读取 skills.list() 失败：' + describeError(result.error))
      }
    }
    if (used === '') {
      return {
        available: false,
        complete: false,
        skills: [],
        warning: warning ?? '宿主 skills 服务不可用：仅使用磁盘扫描结果',
      }
    }
    const rows = registryRowsOf(raw)
    const skills = []
    for (const row of rows) {
      const normalized = normalizeRegistryRow(row)
      if (normalized !== null) skills.push(normalized)
    }
    // Optional defensive body read: bounded in count and size, never fatal.
    if (typeof service.get === 'function') {
      let reads = 0
      for (const skill of skills) {
        if (skill.content !== undefined || reads >= 100) continue
        reads += 1
        try {
          const body = await service.get(skill.name, callOptions)
          const content =
            typeof body === 'string' ? body : isRecord(body) && typeof body.content === 'string' ? body.content : undefined
          if (typeof content === 'string' && Buffer.byteLength(content, 'utf8') <= maxBodyBytes) {
            skill.content = content
          }
        } catch {
          // A throwing get degrades to bodyMeasured:false for this row.
        }
      }
    }
    return {
      available: true,
      complete: !(isRecord(raw) && raw.complete === false),
      skills,
      warning,
    }
  } finally {
    await releaseScopeLease(lease)
  }
}

const USAGE_WINDOW_DAYS = 30
const USAGE_MAX_SESSIONS = 300
const USAGE_MAX_EVENTS_PER_SESSION = 20000
const USAGE_MAX_TOTAL_EVENTS = 300000
const USAGE_MAX_ARG_CHARS = 4096
const USAGE_SESSION_GRACE_MS = 2 * 86400000
const KEBAB_SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function kebabSkillNameOf(raw) {
  if (typeof raw === 'string') {
    if (Buffer.byteLength(raw, 'utf8') > USAGE_MAX_ARG_CHARS) return ''
    try {
      const parsed = JSON.parse(raw)
      if (!isRecord(parsed)) return ''
      const name = textOf(parsed.name)
      return name.length <= 128 && KEBAB_SKILL_NAME.test(name) ? name : ''
    } catch {
      return ''
    }
  }
  if (isRecord(raw)) {
    const name = textOf(raw.name)
    return name.length <= 128 && KEBAB_SKILL_NAME.test(name) ? name : ''
  }
  return ''
}

/** Parse one timestamp-ish value to epoch ms or null. */
function usageTimeMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.getTime()
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Date.parse(value)
    return Number.isNaN(parsed) ? null : parsed
  }
  return null
}

function sessionHeader(session) {
  return isRecord(session) && isRecord(session.header) ? session.header : {}
}

function sessionActivityMs(session) {
  const header = sessionHeader(session)
  const row = isRecord(session) ? session : {}
  return (
    usageTimeMs(header.updatedAt) ??
    usageTimeMs(header.lastEventAt) ??
    usageTimeMs(row.updatedAt) ??
    usageTimeMs(row.lastEventAt)
  )
}

function sessionCreatedMs(session) {
  const header = sessionHeader(session)
  const row = isRecord(session) ? session : {}
  return usageTimeMs(header.createdAt) ?? usageTimeMs(row.createdAt)
}

function sessionIdValue(session) {
  if (typeof session === 'string') return session === '' ? '' : session
  if (!isRecord(session)) return ''
  const header = sessionHeader(session)
  const fromHeader = textOf(header.id)
  if (fromHeader !== '') return fromHeader
  return textOf(session.id) || textOf(session.sessionId)
}

/**
 * Copy only whitelisted structured metadata from one raw session event.
 * Never reads data.content / message.content.
 * @param {unknown} event
 * @returns {object | null}
 */
const SAFE_USAGE_TOKEN = /^[A-Za-z0-9._:@/-]{1,128}$/

function safeUsageMeta(value) {
  const text = textOf(value)
  return text !== '' && SAFE_USAGE_TOKEN.test(text) ? text : ''
}

export function sanitizeUsageEvent(event) {
  if (!isRecord(event)) return null
  const type = textOf(event.type) || textOf(event.kind)
  if (type === '') return null
  const time = usageTimeMs(event.time ?? event.at ?? event.timestamp)
  const rawData = isRecord(event.data) ? event.data : {}
  const base = time === null ? { type } : { type, time }
  const copyCall = (data, eventTool = '') => {
    const out = {}
    const tool = safeUsageMeta(data.name) || safeUsageMeta(data.tool) || safeUsageMeta(data.toolName) || safeUsageMeta(eventTool)
    if (tool !== '') out.name = tool
    if (tool === 'skill') {
      const fromField = kebabSkillNameOf({ name: data.skillName })
      const skillName = fromField || kebabSkillNameOf(data.arguments ?? data.args ?? data.input)
      if (skillName !== '') {
        out.arguments = { name: skillName }
        if (fromField !== '') out.skillName = fromField
      }
    }
    for (const key of ['callId', 'toolCallId', 'subCallId']) {
      const id = safeUsageMeta(data[key])
      if (id !== '') out[key] = id
    }
    return out
  }
  if (type === 'tool/call' || type === 'tool_call' || type === 'toolCall') {
    const data = copyCall(rawData, event.tool)
    const eventCallId = safeUsageMeta(event.callId)
    const eventSubCallId = safeUsageMeta(event.subCallId)
    if (eventCallId !== '') data.callId = eventCallId
    if (eventSubCallId !== '') data.subCallId = eventSubCallId
    return { ...base, data }
  }
  if (type === 'tool/ptc-dispatch') {
    const data = copyCall(rawData, event.tool)
    const eventSubCallId = safeUsageMeta(event.subCallId)
    const eventCallId = safeUsageMeta(event.callId)
    if (data.subCallId === undefined && eventSubCallId !== '') data.subCallId = eventSubCallId
    if (data.callId === undefined && eventCallId !== '') data.callId = eventCallId
    return { ...base, data }
  }
  if (
    type === 'tool/result' ||
    type === 'tool_result' ||
    type === 'toolResult' ||
    type === 'tool/error' ||
    type === 'tool_error' ||
    type === 'toolError'
  ) {
    const data = {}
    const message = isRecord(rawData.message) ? rawData.message : null
    const callId =
      safeUsageMeta(rawData.callId) ||
      safeUsageMeta(rawData.toolCallId) ||
      safeUsageMeta(event.callId) ||
      safeUsageMeta(event.toolCallId) ||
      (message !== null ? safeUsageMeta(message.toolCallId) : '')
    if (callId !== '') data.callId = callId
    const subCallId =
      safeUsageMeta(rawData.subCallId) ||
      safeUsageMeta(event.subCallId) ||
      (message !== null ? safeUsageMeta(message.subCallId) : '')
    if (subCallId !== '') data.subCallId = subCallId
    const isError =
      type === 'tool/error' ||
      type === 'tool_error' ||
      type === 'toolError' ||
      rawData.isError === true ||
      rawData.ok === false ||
      (rawData.error !== undefined && rawData.error !== null && rawData.error !== false && rawData.error !== '') ||
      textOf(rawData.status) === 'error' ||
      textOf(rawData.status) === 'failed' ||
      (message !== null && message.isError === true)
    data.isError = isError
    const structuredCode =
      isRecord(rawData.error) && typeof rawData.error.code === 'string'
        ? safeUsageMeta(rawData.error.code)
        : typeof rawData.code === 'string'
          ? safeUsageMeta(rawData.code)
          : ''
    if (structuredCode !== '') data.error = { code: structuredCode }
    return { ...base, data }
  }
  if (type === 'user/message' || type === 'user_message' || type === 'userMessage') {
    const source = isRecord(rawData.source) ? rawData.source : null
    if (source === null || textOf(source.kind) !== 'skill-invocation') return null
    const name = kebabSkillNameOf({ name: source.name })
    if (name === '') return null
    return { ...base, data: { source: { kind: 'skill-invocation', name } } }
  }
  return null
}

/**
 * Bounded read of recent skills usage events via sessionQuery.
 * Any missing service or read failure degrades to an unknown coverage object.
 * @param {unknown} service
 * @param {{ now?: Date | number, windowDays?: number, maxSessions?: number, maxEventsPerSession?: number, maxTotalEvents?: number }} [options]
 * @returns {Promise<{ available: boolean, events: object[], coverage: object }>}
 */
export async function readSkillUsageEvents(service, options = {}) {
  const settings = isRecord(options) ? options : {}
  const nowMs = usageTimeMs(settings.now) ?? Date.now()
  const windowDays =
    typeof settings.windowDays === 'number' && settings.windowDays > 0 ? Math.floor(settings.windowDays) : USAGE_WINDOW_DAYS
  const maxSessions =
    typeof settings.maxSessions === 'number' && settings.maxSessions > 0 ? Math.floor(settings.maxSessions) : USAGE_MAX_SESSIONS
  const maxEventsPerSession =
    typeof settings.maxEventsPerSession === 'number' && settings.maxEventsPerSession > 0
      ? Math.floor(settings.maxEventsPerSession)
      : USAGE_MAX_EVENTS_PER_SESSION
  const maxTotalEvents =
    typeof settings.maxTotalEvents === 'number' && settings.maxTotalEvents > 0
      ? Math.floor(settings.maxTotalEvents)
      : USAGE_MAX_TOTAL_EVENTS
  const coverage = {
    status: 'complete',
    unknown: false,
    truncated: false,
    sessionsScanned: 0,
    maxSessions,
    eventsScanned: 0,
    maxTotalEvents,
    oldestSessionAt: null,
    windowCoveredDays: 0,
    reason: null,
  }
  const unknownResult = (reason) => ({
    available: false,
    events: [],
    coverage: { ...coverage, status: 'unknown', unknown: true, reason },
  })
  if (!isRecord(service)) return unknownResult('sessionQuery 服务不可用')
  const list = typeof service.listSessions === 'function' ? service.listSessions : typeof service.list === 'function' ? service.list : null
  const read = typeof service.readSession === 'function' ? service.readSession : null
  if (list === null || read === null) return unknownResult('sessionQuery 缺少 listSessions/readSession')
  let rawSessions
  try {
    rawSessions = await list.call(service)
  } catch {
    return unknownResult('读取会话列表失败（宿主会话服务读取异常）')
  }
  const rows = Array.isArray(rawSessions)
    ? rawSessions
    : isRecord(rawSessions) && Array.isArray(rawSessions.sessions)
      ? rawSessions.sessions
      : null
  if (rows === null) return unknownResult('会话列表结构无法识别')
  const cutoff = nowMs - windowDays * 86400000 - USAGE_SESSION_GRACE_MS
  const eventCutoff = nowMs - windowDays * 86400000
  const ordered = []
  for (let index = 0; index < rows.length; index += 1) {
    const session = rows[index]
    const activity = sessionActivityMs(session) ?? sessionCreatedMs(session)
    if (activity !== null && activity < cutoff) continue
    ordered.push({ session, index, sortTime: sessionActivityMs(session) ?? sessionCreatedMs(session) })
  }
  ordered.sort((left, right) => {
    const a = left.sortTime === null ? Number.NEGATIVE_INFINITY : left.sortTime
    const b = right.sortTime === null ? Number.NEGATIVE_INFINITY : right.sortTime
    return a !== b ? b - a : left.index - right.index
  })
  if (ordered.length > maxSessions) {
    coverage.truncated = true
    coverage.status = 'partial'
    coverage.reason = '会话数量超过 ' + maxSessions + ' 个，仅统计最近的 ' + maxSessions + ' 个'
  }
  const limited = ordered.slice(0, maxSessions)
  const events = []
  let oldestMs = null
  let nextSessionIndex = 0
  const noteOldest = (ms) => {
    if (typeof ms !== 'number' || !Number.isFinite(ms)) return
    if (oldestMs === null || ms < oldestMs) oldestMs = ms
  }
  for (const item of limited) {
    if (coverage.eventsScanned >= maxTotalEvents) {
      coverage.truncated = true
      coverage.status = 'partial'
      coverage.reason = '事件总数达到上限 ' + maxTotalEvents
      break
    }
    const id = sessionIdValue(item.session)
    if (id === '') continue
    noteOldest(sessionActivityMs(item.session) ?? sessionCreatedMs(item.session))
    let log
    try {
      log = await read.call(service, id)
      coverage.sessionsScanned += 1
    } catch {
      return unknownResult('读取会话事件失败（宿主会话服务读取异常）')
    }
    const rawEvents = Array.isArray(log)
      ? log
      : isRecord(log) && Array.isArray(log.events)
        ? log.events
        : null
    if (rawEvents === null) {
      coverage.truncated = true
      coverage.status = 'partial'
      coverage.reason = '会话事件结构无法识别'
      continue
    }
    if (rawEvents.length > maxEventsPerSession) {
      coverage.truncated = true
      coverage.status = 'partial'
      coverage.reason = '单个会话事件数超过 ' + maxEventsPerSession
    }
    const capped = rawEvents.slice(-maxEventsPerSession)
    const sessionIndex = nextSessionIndex++
    for (const rawEvent of capped) {
      if (coverage.eventsScanned >= maxTotalEvents) {
        coverage.truncated = true
        coverage.status = 'partial'
        coverage.reason = '事件总数达到上限 ' + maxTotalEvents
        break
      }
      const rawTime = isRecord(rawEvent) ? usageTimeMs(rawEvent.time ?? rawEvent.at ?? rawEvent.timestamp) : null
      if (isRecord(rawEvent)) noteOldest(rawTime)
      if (rawTime !== null && rawTime < eventCutoff) continue
      coverage.eventsScanned += 1
      const sanitized = sanitizeUsageEvent(rawEvent)
      if (sanitized !== null) events.push({ ...sanitized, sessionIndex })
    }
  }
  if (oldestMs !== null) {
    coverage.oldestSessionAt = new Date(oldestMs).toISOString()
    coverage.windowCoveredDays = Math.max(0, Math.min(windowDays, Math.floor((nowMs - oldestMs) / 86400000)))
  }
  return { available: true, events, coverage }
}

/** Marker check for an "already installed" install failure. */
function isAlreadyInstalledMarker(value) {
  if (typeof value === 'string') return /already[-_\s]?installed/i.test(value)
  if (!isRecord(value)) return false
  if (textOf(value.problem) === 'already-installed' || textOf(value.code) === 'already-installed') return true
  if (isRecord(value.error) && isAlreadyInstalledMarker(value.error)) return true
  if (typeof value.error === 'string' && /already[-_\s]?installed/i.test(value.error)) return true
  return typeof value.message === 'string' && /already[-_\s]?installed/i.test(value.message)
}

/** Redact stack frames, local paths and npm logs from a host failure reason. */
export function sanitizeInstallReason(raw) {
  if (typeof raw !== 'string') return ''
  let text = raw.trim()
  if (text === '') return ''
  text = text.replace(/^[ \t]*npm ERR![^\r\n]*(?:\r?\n|$)/gim, ' ')
  text = text.replace(/npm ERR![^\r\n]*/gi, ' ')
  text = text.replace(/\r?\n[ \t]*at\s+[^\r\n]*/g, ' ')
  text = text.replace(/^[ \t]*at\s+[^\r\n]*$/gm, ' ')
  text = text.replace(/\bat\s+[^\r\n]*\([^)]*:\d+:\d+\)/g, ' ')
  text = text.replace(/["']?logPath["']?\s*[:=]\s*["']?[^"',\s}]+["']?/gi, ' ')
  text = text.replace(/["'][A-Za-z]:[\\/][^"'\r\n]*["']/g, ' <path> ')
  text = text.replace(/\\\\[^\s'"<>)\]}]+/g, ' <path>')
  text = text.replace(/[A-Za-z]:[\\/][^\s'"<>)\]}]*/g, ' <path>')
  text = text.replace(/~\/[^\s'"<>)\]}]*/g, ' <path>')
  text = text.replace(/(?:^|[\s"'(=:])\/[^\s"'<>\)}]*/g, ' <path>')
  text = text.replace(/\s+/g, ' ').trim()
  if (text === '' || text === '<path>') return ''
  return text.length > 200 ? text.slice(0, 200) + '…' : text
}

function installFailureReasonOf(outcome, result) {
  const candidates = []
  const resError = isRecord(result) ? result.error : undefined
  const outcomeError = isRecord(outcome) ? outcome.error : undefined
  if (isRecord(resError)) candidates.push(resError.diagnostic, resError.message, resError.reason)
  else if (typeof resError === 'string') candidates.push(resError)
  if (isRecord(result)) candidates.push(result.message, result.reason)
  if (isRecord(outcomeError)) candidates.push(outcomeError.diagnostic, outcomeError.message, outcomeError.reason)
  else if (typeof outcomeError === 'string') candidates.push(outcomeError)
  if (isRecord(outcome)) candidates.push(outcome.message, outcome.reason)
  for (const candidate of candidates) {
    const safe = sanitizeInstallReason(candidate)
    if (safe !== '') return safe
  }
  return ''
}

/**
 * Build the host adapter for one plugin load.
 *
 * Returned adapter (all methods defensive, none throwing):
 * - dshHome(), agentsHome(), dataRoot(), profileName(), profilePath();
 * - workspaceRoot(), projectRoot();
 * - customSkillDirs() -> Promise<string[]>;
 * - registrySkills(options) -> Promise<{ available, complete, skills, warning }>;
 * - sisterPlugin() -> Promise<{ packageName, installed, installCommand }>;
 * - getHostInfo() -> Promise<report host block>;
 * - warnings getter / takeWarnings().
 *
 * @param {*} ctx
 * @param {{ profilePath?: string, profileName?: string, home?: string, agentsHome?: string, cwd?: string, env?: Record<string, string | undefined>, argv?: string[] }} [options]
 * @returns {object}
 */
export function createHostAdapter(ctx, options = {}) {
  const settings = isRecord(options) ? options : {}
  /** @type {string[]} */
  const warnings = []

  const warn = (message) => {
    const text = String(message ?? '')
    const bounded = text.length <= MAX_WARNING_CHARS ? text : text.slice(0, MAX_WARNING_CHARS - 1) + '…'
    if (bounded === '' || warnings.includes(bounded) || warnings.length >= MAX_WARNINGS) return
    warnings.push(bounded)
  }

  const dshHome = () => {
    try {
      return resolveDshHome(settings)
    } catch {
      return ''
    }
  }
  const agentsHome = () => {
    try {
      return resolveAgentsHome(settings)
    } catch {
      return ''
    }
  }
  const profileName = () => {
    try {
      return resolveProfileName(ctx, settings)
    } catch {
      return ''
    }
  }
  const profilePath = () => {
    try {
      return resolveProfilePath(ctx, settings)
    } catch {
      return ''
    }
  }
  const workspaceRoot = () => resolveWorkspaceRoot(ctx, settings)
  const projectRoot = () => {
    const root = workspaceRoot()
    return root === '' ? '' : findProjectRoot(root)
  }

  // No permanent Promise cache: "重新体检" must observe a plugin installed or a
  // custom skill directory added while this plugin stayed loaded.
  const customSkillDirs = () =>
    readCustomSkillDirs(ctx, settings)
      .then((result) => {
        if (result.warning !== null) warn(result.warning)
        return result.dirs
      })
      .catch((error) => {
        warn('读取自定义技能目录失败：' + describeError(error))
        return []
      })

  const sisterPlugin = () =>
    detectSisterPlugin(ctx, settings).catch((error) => {
      warn('探测姊妹插件失败：' + describeError(error))
      return { packageName: SISTER_PLUGIN_NAME, installed: false, installCommand: buildInstallCommand(''), evidence: [] }
    })

  const resolveLiveService = (serviceName) => {
    const live = isRecord(settings.live) ? settings.live : null
    if (live !== null && Object.hasOwn(live, serviceName) && live[serviceName] !== undefined) {
      return live[serviceName]
    }
    return tryGet(ctx, serviceName)
  }

  const registrySkills = async (registryOptions = {}) => {
    // The working directory is the official snapshot cwd when the caller did not
    // pass one; it is what scopes project-level providers on the host.
    const defaultCwd = typeof settings.cwd === 'string' && settings.cwd !== '' ? settings.cwd : workspaceRoot()
    const liveServices = {}
    const skillsService = resolveLiveService('skills')
    if (skillsService !== undefined) liveServices.skills = skillsService
    const agentPresetsService = resolveLiveService('agentPresets')
    if (agentPresetsService !== undefined) liveServices.agentPresets = agentPresetsService
    const result = await readRegistrySkills(ctx, {
      ...(defaultCwd !== '' ? { cwd: defaultCwd } : {}),
      ...liveServices,
      ...(isRecord(registryOptions) ? registryOptions : {}),
    })
    if (result.warning !== null) warn(result.warning)
    return result
  }

  const excludedSkills = () =>
    readExcludedSkills(ctx).catch((error) => {
      warn('读取宿主 excludedSkills 失败：' + describeError(error))
      return []
    })

  const skillUsageEvents = (usageOptions = {}) => {
    const service = resolveLiveService('sessionQuery')
    return readSkillUsageEvents(service, {
      now: new Date(),
      ...(isRecord(usageOptions) ? usageOptions : {}),
    }).catch(() => {
      warn('读取技能触发记录失败（宿主会话服务异常）')
      return {
        available: false,
        events: [],
        coverage: {
          status: 'unknown',
          unknown: true,
          truncated: false,
          sessionsScanned: 0,
          maxSessions: USAGE_MAX_SESSIONS,
          eventsScanned: 0,
          maxTotalEvents: USAGE_MAX_TOTAL_EVENTS,
          oldestSessionAt: null,
          windowCoveredDays: 0,
          reason: '读取技能触发记录失败（宿主会话服务异常）',
        },
      }
    })
  }

  const probeDirectSisterInstall = () => {
    const pm = resolveLiveService('pluginManager')
    if (!isRecord(pm)) return { supported: false, canDirectInstall: false, reason: 'no-plugin-manager' }
    if (typeof pm.installBundle !== 'function') return { supported: false, canDirectInstall: false, reason: 'no-install-method' }
    return { supported: true, canDirectInstall: true, reason: 'ok' }
  }

  const installSisterPlugin = async () => {
    // Any caller argument is ignored: the package name is hard-coded.
    const probe = probeDirectSisterInstall()
    if (probe.supported !== true) {
      return {
        ok: false,
        code: 'INSTALL_UNSUPPORTED',
        reason: probe.reason,
        installCommand: buildInstallCommand(profileName()),
      }
    }
    const pm = resolveLiveService('pluginManager')
    let outcome
    try {
      outcome = await pm.installBundle(SISTER_PLUGIN_NAME)
    } catch (error) {
      if (isAlreadyInstalledMarker(error)) return { ok: false, code: 'ALREADY_INSTALLED' }
      const reason = sanitizeInstallReason(describeError(error))
      return {
        ok: false,
        code: 'INSTALL_RESULT_UNKNOWN',
        reason: reason === '' ? '调用宿主安装时发生异常，结果待确认' : reason,
        installCommand: buildInstallCommand(profileName()),
      }
    }
    const res = isRecord(outcome?.result) ? outcome.result : isRecord(outcome) ? outcome : {}
    if (isAlreadyInstalledMarker(outcome) || isAlreadyInstalledMarker(res)) {
      return { ok: false, code: 'ALREADY_INSTALLED' }
    }
    const application = textOf(res.application)
    if (application === 'failed' || (isRecord(outcome) && outcome.ok === false)) {
      const reason = installFailureReasonOf(outcome, res)
      return {
        ok: false,
        code: 'INSTALL_FAILED',
        reason: reason === '' ? '宿主安装未完成' : reason,
        installCommand: buildInstallCommand(profileName()),
      }
    }
    const installedVersion = optionalText(res.version) ?? null
    const detected = await sisterPlugin()
    const sibling = {
      packageName: detected.packageName,
      installed: detected.installed === true,
      installCommand: detected.installCommand,
      canDirectInstall: probe.canDirectInstall === true,
      directInstallReason: probe.reason,
    }
    const detectedReady = detected.installed === true
    const normalized = !detectedReady
      ? 'unknown'
      : application === 'applied' || application === 'restart-required'
        ? application
        : 'unknown'
    const hotReloadHint =
      !detectedReady
        ? '宿主已响应安装，但当前尚未检测到插件就绪；请刷新页面或重启 DSH 核对'
        : normalized === 'applied'
          ? '「轻装 · 插件」已安装并启用，正在自动合并到顶栏…'
          : normalized === 'restart-required'
            ? '「轻装 · 插件」已安装，重启 DSH 后将自动合并到顶栏。'
            : '宿主返回了未知安装结果，请刷新页面或复制命令核对。'
    return {
      ok: true,
      packageName: SISTER_PLUGIN_NAME,
      application: normalized,
      installedVersion,
      sisterPlugin: sibling,
      hotReloadHint,
    }
  }

  const getHostInfo = async () => {
    const sibling = await sisterPlugin()
    const probe = probeDirectSisterInstall()
    return {
      profileName: profileName() || null,
      dshHome: dshHome(),
      workspaceRoot: workspaceRoot(),
      sisterPlugin: {
        packageName: sibling.packageName,
        installed: sibling.installed === true,
        installCommand: sibling.installCommand,
        canDirectInstall: probe.canDirectInstall === true,
        directInstallReason: probe.reason,
      },
    }
  }

  return {
    dshHome,
    agentsHome,
    dataRoot: () => {
      try {
        return resolveDataRoot(ctx, settings)
      } catch {
        return ''
      }
    },
    profileName,
    profilePath,
    workspaceRoot,
    projectRoot,
    patchPath: () => {
      const dir = profilePath()
      if (dir !== '') return join(dir, PATCH_FILENAME)
      const home = dshHome()
      return home === '' ? '' : join(home, PATCH_FILENAME)
    },
    customSkillDirs,
    excludedSkills,
    skillUsageEvents,
    probeDirectSisterInstall,
    installSisterPlugin,
    registrySkills,
    sisterPlugin,
    getHostInfo,
    get warnings() {
      return [...warnings]
    },
    takeWarnings: () => {
      const out = [...warnings]
      warnings.length = 0
      return out
    },
    warn,
  }
}
