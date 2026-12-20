/**
 * Host adapter: the defensive, read-only seam between 轻装 · 技能 (Skill Slim)
 * and the DeepSeek Harness services.
 *
 * No service here is mandatory. Every capability probe tries the host contract,
 * and a missing service, a missing method or a throwing call degrades to an
 * empty value plus one warning; nothing in this module throws into the plugin
 * load or a route handler (handoff spec §2.3: DSH 0.1.5+ / 0.2.x / 0.3.x wide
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
 * - registry rows: ctx.skills.snapshot({ cwd }) -> ctx.skills.list({ cwd }),
 *   with an optional ctx.skills.get(name, { cwd }) body read.
 *
 * This module NEVER touches sessionQuery, session events or message bodies:
 * 轻装 reports static skill footprint only, never fabricated usage counts.
 *
 * @module dsh-skill-slim/host
 */
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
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
    const key = process.platform === 'win32' ? text.toLowerCase() : text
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
  const source = sourceValue === 'bundled' || sourceValue === 'runtime' ? sourceValue : 'plugin'
  const provider = optionalText(row.provider) ?? optionalText(row.ownerPlugin) ?? optionalText(row.plugin)
  const path =
    optionalText(row.path) ??
    optionalText(row.filePath) ??
    optionalText(row.skillPath) ??
    optionalText(row.location) ??
    optionalText(row.dir)
  const disable = row.disableModelInvocation ?? row['disable-model-invocation']
  const modelInvocable = typeof row.modelInvocable === 'boolean' ? row.modelInvocable : disable !== true
  const userInvocable = typeof row.userInvocable === 'boolean' ? row.userInvocable : row['user-invocable'] !== false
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
    path: path === undefined ? null : resolve(path),
    source,
    provider: provider ?? null,
    ownerPlugin: optionalText(row.ownerPlugin) ?? provider ?? null,
    modelInvocable,
    userInvocable,
    readOnlyReason: source === 'bundled' ? 'bundled' : source === 'runtime' ? 'runtime' : 'plugin-provided',
  }
}

/**
 * Read the host skill registry without ever throwing.
 * Snapshot first, list second; an explicit rejection degrades to a warning.
 * @param {*} ctx
 * @param {{ cwd?: string, maxBodyBytes?: number }} [options]
 * @returns {Promise<{ available: boolean, complete: boolean, skills: object[], warning: string | null }>}
 */
export async function readRegistrySkills(ctx, options = {}) {
  const settings = isRecord(options) ? options : {}
  const cwd = typeof settings.cwd === 'string' && settings.cwd !== '' ? settings.cwd : undefined
  const maxBodyBytes =
    typeof settings.maxBodyBytes === 'number' && settings.maxBodyBytes > 0 ? Math.floor(settings.maxBodyBytes) : MAX_BODY_BYTES
  const service = tryGet(ctx, 'skills')
  if (!isRecord(service) || (typeof service.snapshot !== 'function' && typeof service.list !== 'function')) {
    return {
      available: false,
      complete: false,
      skills: [],
      warning: '宿主 skills 服务不可用：仅使用磁盘扫描结果',
    }
  }
  const callOptions = cwd === undefined ? {} : { cwd }
  let raw
  let warning = null
  let used = ''
  if (typeof service.snapshot === 'function') {
    try {
      raw = await service.snapshot(callOptions)
      used = 'snapshot'
    } catch (error) {
      warning = '读取 skills.snapshot() 失败：' + describeError(error)
    }
  }
  if (used === '' && typeof service.list === 'function') {
    try {
      raw = await service.list(callOptions)
      used = 'list'
    } catch (error) {
      warning = '读取 skills.list() 失败：' + describeError(error)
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
        const content = typeof body === 'string' ? body : isRecord(body) && typeof body.content === 'string' ? body.content : undefined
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

  const registrySkills = async (registryOptions = {}) => {
    // The working directory is the official snapshot cwd when the caller did not
    // pass one; it is what scopes project-level providers on the host.
    const defaultCwd = typeof settings.cwd === 'string' && settings.cwd !== '' ? settings.cwd : workspaceRoot()
    const result = await readRegistrySkills(ctx, {
      ...(defaultCwd !== '' ? { cwd: defaultCwd } : {}),
      ...(isRecord(registryOptions) ? registryOptions : {}),
    })
    if (result.warning !== null) warn(result.warning)
    return result
  }

  const getHostInfo = async () => {
    const sibling = await sisterPlugin()
    return {
      profileName: profileName() || null,
      dshHome: dshHome(),
      workspaceRoot: workspaceRoot(),
      sisterPlugin: {
        packageName: sibling.packageName,
        installed: sibling.installed === true,
        installCommand: sibling.installCommand,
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
