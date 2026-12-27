/**
 * 轻装 · 技能 (Skill Slim) · host half.
 *
 * The plugin row inserted by cordis.patch.yml loads this module. It exports
 * `inject = []`: no hard service dependency, so a host without webServer (a CLI
 * session) or on any DSH 0.1.5+ / 0.2.x / 0.3.x / 0.4.x still loads the plugin with a
 * warning instead of failing the profile boot.
 *
 * What it mounts: the nine exact /api/skill-slim/* routes through
 * webServer.register inside a scope.effect, with the node http adapter
 * (loopback / connection fence, CSRF checks, JSON body cap) in lib/http.js.
 *
 * What it never does: register an Agent tool or make a network request outside
 * the explicit sister-plugin install call and the read-only GitHub star count
 * lookup (single hard-coded repository, 6h local cache). 宿主会话日志加载后立即按白名单裁剪，
 * 不检查、不回传聊天正文。0 Agent tools is asserted by test/packaging.test.js.
 *
 * Data root: dshHomePath('skill-slim') -> profileContext.home -> $DSH_HOME ->
 * ~/.dsh, resolved by lib/host.js. Snapshots are written under
 * <dataRoot>/snapshots by lib/frontmatter.js.
 *
 * Degradation policy: a missing service, a failed route registration or an
 * unbuildable report layer is announced with a warning and skipped - never
 * silently and never by throwing into the profile boot.
 *
 * @module dsh-skill-slim
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildCheckupReport } from './checkup.js'
import { createSnapshotStore } from './frontmatter.js'
import { createHostAdapter, describeError, tryGet } from './host.js'
import { createHttpHandler } from './http.js'
import { createProtectionStore, fingerprintPath } from './protection.js'
import { createRoutes } from './routes.js'
import { scanRuleReferences } from './rules.js'
import { clearSkillParseCache, scanSkills } from './scanner.js'
import { summarizeSkillUsage } from './usage.js'

/** Read this plugin's own version from package.json; degrade to null on failure. */
function readSelfVersion() {
  try {
    const parsed = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    return typeof parsed?.version === 'string' && parsed.version.trim() !== '' ? parsed.version.trim() : null
  } catch {
    return null
  }
}

/** Own package version, never hard-coded. */
const SELF_VERSION = readSelfVersion()

/** Cordis plugin name (the package specifier lives in cordis.patch.yml). */
export const name = 'dsh-skill-slim'

/**
 * No mandatory dependency: webServer is mounted through the optional
 * ctx.inject([...], cb) form. inject stays empty so the cordis row needs no
 * inject list and the client panel (dsh.client) is loaded by the host itself.
 */
export const inject = []

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Warn through the host logger, falling back to console: a degraded capability
 * is always announced, never silently dropped.
 * @param {*} ctx @param {string} message
 */
function warn(ctx, message) {
  const text = '[skill-slim] ' + message
  try {
    if (ctx && typeof ctx.logger?.warn === 'function') ctx.logger.warn(text)
    else if (typeof console !== 'undefined' && typeof console.warn === 'function') console.warn(text)
  } catch {
    // Logging must never break plugin load.
  }
}

/**
 * Capture one optional host service through the optional ctx.inject form.
 *
 * DSH 0.3: `ctx.get('skills') !== ctx.skills`, and the real service reference
 * only arrives inside `ctx.inject(['skills'], (scope) => ...)`. The captured
 * reference is stored in the shared `live` holder passed to the host adapter
 * and cleared on dispose. Hosts (or test stubs) without ctx.inject simply skip
 * this and lib/host.js falls back to tryGet(ctx, name) at call time.
 *
 * @param {*} ctx @param {string} serviceName @param {Record<string, unknown>} live
 */
function captureLiveService(ctx, serviceName, live) {
  if (typeof ctx?.inject !== 'function') return
  try {
    ctx.inject([serviceName], (scope) => {
      try {
        const value = scope?.[serviceName]
        if (!isObject(value)) return
        live[serviceName] = value
        const release = () => {
          if (live[serviceName] === value) live[serviceName] = undefined
        }
        if (typeof scope?.effect === 'function') {
          try {
            scope.effect(() => release, 'skill-slim: ' + serviceName)
            return
          } catch (error) {
            warn(ctx, '注册 ' + serviceName + ' 回收钩子失败：' + describeError(error))
          }
        }
        if (typeof scope?.on === 'function') {
          try {
            scope.on('dispose', release)
            return
          } catch (error) {
            warn(ctx, 'scope.on(dispose) 注册 ' + serviceName + ' 回收失败：' + describeError(error))
          }
        }
        if (typeof ctx?.on === 'function') {
          try {
            ctx.on('dispose', release)
          } catch (error) {
            warn(ctx, 'ctx.on(dispose) 注册 ' + serviceName + ' 回收失败：' + describeError(error))
          }
        }
      } catch (error) {
        warn(ctx, '捕获 ' + serviceName + ' 服务失败：' + describeError(error))
      }
    })
  } catch (error) {
    warn(ctx, 'ctx.inject([' + serviceName + ']) 注册失败：' + describeError(error))
  }
}

/**
 * Build the live scan -> report service shared by all four routes.
 * Every request rescans the filesystem so the panel can never act on a stale
 * view of a skill, and the writable-root list is refreshed for the store.
 *
 * @param {object} host host adapter
 * @param {object} store snapshot store
 * @param {{ roots: string[] }} state shared writable-root whitelist
 * @returns {{ buildReport: () => Promise<object> }}
 */
export function createSkillService(host, store, state = { roots: [] }, extras = {}) {
  const protection = extras && typeof extras.protection === 'object' && extras.protection !== null ? extras.protection : null
  let reportInflight = null
  let reportEpoch = 0
  let knownSkillNamesCache = null
  const KNOWN_NAMES_TTL_MS = 5 * 60 * 1000
  const runReport = async (epoch) => {
    const scan = await scanSkills(host)
    if (epoch === reportEpoch) {
      state.roots = scan.roots.filter((root) => root.writable === true).map((root) => root.path)
    }
    const hostWarnings = typeof host.takeWarnings === 'function' ? host.takeWarnings() : []
    let hostInfo = { profileName: null, dshHome: '', workspaceRoot: '', sisterPlugin: null }
    try {
      if (typeof host.getHostInfo === 'function') hostInfo = await host.getHostInfo()
    } catch {
      // The host block degrades to empty fields; scanning already succeeded.
    }
    let latestSnapshot = null
    try {
      if (typeof store.latestSnapshot === 'function') latestSnapshot = await store.latestSnapshot()
    } catch {
      latestSnapshot = null
    }
    // Protection status: corrupt/missing store is reported honestly, never as empty.
    let protectionStatus = { available: false, corrupted: false, count: 0, error: null }
    let protectedFingerprints = []
    if (protection !== null && typeof protection.listStatus === 'function') {
      try {
        const raw = await protection.listStatus()
        protectionStatus = raw.status
        protectedFingerprints = Array.isArray(raw.fingerprints) ? raw.fingerprints : []
      } catch (error) {
        protectionStatus = { available: false, corrupted: true, count: 0, error: describeError(error) }
        protectedFingerprints = []
      }
    }
    const protectedSet = new Set(protectedFingerprints)
    for (const skill of scan.skills) {
      skill.protected = false
      if (protectedSet.size === 0 || typeof skill.path !== 'string' || skill.path === '') continue
      try {
        const fingerprint = await fingerprintPath(skill.path)
        skill.protected = protectedSet.has(fingerprint)
      } catch {
        skill.protected = false
      }
    }
    // Static rule references: never returns rule line text.
    let ruleScan = { scannedFiles: [], skipped: [], incomplete: true, scopeLabel: '全局规则（~/.dsh、~/.agents）与当前工作区' }
    try {
      const scanned = await scanRuleReferences({
        dshHome: typeof host.dshHome === 'function' ? host.dshHome() : '',
        agentsHome: typeof host.agentsHome === 'function' ? host.agentsHome() : '',
        projectRoot: typeof host.projectRoot === 'function' ? host.projectRoot() : '',
        workspaceRoot: typeof host.workspaceRoot === 'function' ? host.workspaceRoot() : '',
        skills: scan.skills,
      })
      ruleScan = scanned.ruleScan
      for (const skill of scan.skills) {
        skill.ruleRefs = scanned.refsBySkillId[skill.id] ?? []
      }
    } catch (error) {
      for (const skill of scan.skills) skill.ruleRefs = []
      ruleScan = { scannedFiles: [], skipped: [], incomplete: true, scopeLabel: '全局规则（~/.dsh、~/.agents）与当前工作区' }
    }
    const report = buildCheckupReport({
      version: SELF_VERSION,
      skills: scan.skills,
      roots: scan.roots,
      warnings: [...scan.warnings, ...hostWarnings],
      host: hostInfo,
      registryAvailable: scan.registryAvailable,
      registryComplete: scan.registryComplete,
      latestSnapshot,
      protection: protectionStatus,
      ruleScan,
      now: new Date(),
    })
    if (epoch === reportEpoch) {
      knownSkillNamesCache = { names: scan.skills.map((skill) => skill.name), at: Date.now() }
    }
    return report
  }
  const buildReport = async (reportOptions = {}) => {
    const fresh = isObject(reportOptions) && reportOptions.fresh === true
    if (fresh !== true && reportInflight !== null) return reportInflight
    if (fresh === true) clearSkillParseCache()
    const epoch = ++reportEpoch
    const promise = runReport(epoch)
    reportInflight = promise
    try {
      return await promise
    } finally {
      if (reportInflight === promise) reportInflight = null
    }
  }
  const invalidateReport = () => {
    reportEpoch += 1
    reportInflight = null
    knownSkillNamesCache = null
    clearSkillParseCache()
  }
  const buildUsage = async () => {
    const now = new Date()
    let knownSkillNames = []
    if (
      knownSkillNamesCache !== null &&
      Array.isArray(knownSkillNamesCache.names) &&
      now.getTime() - knownSkillNamesCache.at >= 0 &&
      now.getTime() - knownSkillNamesCache.at < KNOWN_NAMES_TTL_MS
    ) {
      knownSkillNames = knownSkillNamesCache.names
    } else {
      const scanEpoch = reportEpoch
      try {
        const scan = await scanSkills(host)
        knownSkillNames = scan.skills.map((skill) => skill.name)
        if (scanEpoch === reportEpoch && knownSkillNamesCache === null) {
          knownSkillNamesCache = { names: knownSkillNames, at: now.getTime() }
        }
      } catch {
        knownSkillNames = []
      }
    }
    let result = null
    try {
      if (typeof host.skillUsageEvents === 'function') result = await host.skillUsageEvents({ now })
    } catch (error) {
      result = null
    }
    const events = result !== null && Array.isArray(result.events) ? result.events : null
    const coverage =
      result !== null && result.coverage && typeof result.coverage === 'object'
        ? result.coverage
        : { status: 'unknown', unknown: true, reason: '会话查询服务不可用' }
    return summarizeSkillUsage({
      events,
      knownSkillNames,
      now,
      windowDays: 30,
      coverage,
    })
  }
  const installSister = () =>
    typeof host.installSisterPlugin === 'function'
      ? host.installSisterPlugin()
      : Promise.resolve({ ok: false, code: 'INSTALL_UNSUPPORTED', reason: 'no-plugin-manager' })
  const probeDirectSisterInstall = () =>
    typeof host.probeDirectSisterInstall === 'function'
      ? host.probeDirectSisterInstall()
      : { supported: false, canDirectInstall: false, reason: 'no-plugin-manager' }
  return { buildReport, buildUsage, invalidateReport, installSister, probeDirectSisterInstall }
}

/**
 * Route release functions of the last mount per host webServer. A host without
 * scope.effect (or a hot reload that re-runs apply on the same service) would
 * otherwise register the four exact routes a second time while the old handlers
 * stay alive; this registry releases the previous mount first.
 * @type {WeakMap<object, Function[]>}
 */
const mountedRouteReleases = new WeakMap()

/** Release every route recorded for one webServer, if any. @param {*} ctx @param {object} webServer */
function releaseMountedRoutes(ctx, webServer) {
  const releases = mountedRouteReleases.get(webServer)
  if (!Array.isArray(releases)) return
  mountedRouteReleases.delete(webServer)
  for (const release of releases.splice(0)) {
    try {
      release()
    } catch (error) {
      warn(ctx, '回收旧面板路由失败：' + describeError(error))
    }
  }
}

/**
 * Register one route cleanup hook without requiring scope.effect: ctx.effect
 * first, then scope.on('dispose'), then ctx.on('dispose') (older cordis).
 * @param {*} ctx @param {*} scope @param {Function} cleanup
 * @returns {boolean} whether a host cleanup channel accepted the hook
 */
function registerCleanup(ctx, scope, cleanup) {
  if (typeof ctx?.effect === 'function') {
    try {
      ctx.effect(() => cleanup, 'skill-slim: panel routes')
      return true
    } catch (error) {
      warn(ctx, 'ctx.effect 注册面板路由回收失败：' + describeError(error))
    }
  }
  if (typeof scope?.on === 'function') {
    try {
      scope.on('dispose', cleanup)
      return true
    } catch (error) {
      warn(ctx, 'scope.on(dispose) 注册面板路由回收失败：' + describeError(error))
    }
  }
  if (typeof ctx?.on === 'function') {
    try {
      ctx.on('dispose', cleanup)
      return true
    } catch (error) {
      warn(ctx, 'ctx.on(dispose) 注册面板路由回收失败：' + describeError(error))
    }
  }
  return false
}

/**
 * Register the four panel routes on the host web server. A partial mount
 * releases everything this attempt already registered before it warns.
 * @param {*} ctx @param {{ method: string, path: string, handler: Function }[]} routes
 */
function mountRoutes(ctx, routes) {
  if (typeof ctx?.inject !== 'function') {
    warn(ctx, 'ctx.inject 不可用：面板 HTTP 路由未注册（宿主不提供 webServer 注入）')
    return
  }
  // Probe first so a host that never provides webServer still leaves a warning
  // instead of silently mounting nothing (inject callbacks wait for services).
  if (tryGet(ctx, 'webServer') === undefined) {
    warn(ctx, 'webServer 服务暂未提供：等待宿主注入面板路由（缺失时仅影响面板，不阻断启动）')
  }
  try {
    ctx.inject(['webServer'], (scope) => {
      try {
        if (!isObject(scope?.webServer) || typeof scope.webServer.register !== 'function') {
          warn(ctx, 'webServer 服务不可用：面板 HTTP 路由未注册')
          return
        }
        const mount = () => {
          const webServer = scope.webServer
          // A host without effect (or a hot reload) may mount twice on the same
          // webServer: release the previous registration before adding new rows.
          releaseMountedRoutes(ctx, webServer)
          const releases = []
          try {
            for (const route of routes) {
              const registration = { kind: 'exact', path: route.path, handler: createHttpHandler(ctx, route) }
              // DSH 0.3+ WebServer: state-changing routes explicitly require
              // host admission; an older host ignores the extra field.
              if (route.hostIdentity === 'required') registration.auth = 'required'
              releases.push(webServer.register(registration))
            }
          } catch (error) {
            for (const release of releases.splice(0)) {
              try {
                release()
              } catch (inner) {
                warn(ctx, '回滚部分面板路由失败：' + describeError(inner))
              }
            }
            throw error
          }
          mountedRouteReleases.set(webServer, releases)
          return () => {
            if (mountedRouteReleases.get(webServer) === releases) mountedRouteReleases.delete(webServer)
            for (const release of releases.splice(0)) {
              try {
                release()
              } catch (error) {
                warn(ctx, '注销面板路由失败：' + describeError(error))
              }
            }
          }
        }
        if (typeof scope.effect === 'function') {
          scope.effect(mount, 'skill-slim: panel routes')
        } else {
          const cleanup = mount()
          if (typeof cleanup === 'function' && registerCleanup(ctx, scope, cleanup)) return
          warn(ctx, 'scope.effect 不可用且没有可用的 dispose 钩子：面板路由已挂载，热重载时按 webServer 引用回收旧路由')
        }
      } catch (error) {
        warn(ctx, '注册面板路由失败：' + describeError(error))
      }
    })
  } catch (error) {
    warn(ctx, 'webServer 注入失败：' + describeError(error))
  }
}

/**
 * Mount the 轻装 host half on one plugin load.
 * @param {*} ctx cordis plugin context
 * @param {{ home?: string, agentsHome?: string, profilePath?: string, profileName?: string, cwd?: string }} [config]
 * @returns {void}
 */
export function apply(ctx, config = {}) {
  const options = isObject(config) ? config : {}
  const passthrough = {}
  for (const key of ['home', 'agentsHome', 'profilePath', 'profileName', 'cwd']) {
    if (typeof options[key] === 'string' && options[key] !== '') passthrough[key] = options[key]
  }
  let routes
  try {
    // DSH 0.3: capture the real skills / agentPresets service references via
    // optional ctx.inject; lib/host.js falls back to tryGet when inject is absent.
    const live = { skills: undefined, agentPresets: undefined, pluginManager: undefined }
    captureLiveService(ctx, 'skills', live)
    captureLiveService(ctx, 'agentPresets', live)
    captureLiveService(ctx, 'pluginManager', live)
    captureLiveService(ctx, 'sessionQuery', live)
    const host = createHostAdapter(ctx, { ...passthrough, live })
    let dataRoot = ''
    try {
      dataRoot = host.dataRoot()
    } catch {
      dataRoot = ''
    }
    if (typeof dataRoot !== 'string' || dataRoot === '') {
      const home = host.dshHome()
      dataRoot = home === '' ? '' : join(home, 'skill-slim')
    }
    if (dataRoot === '') {
      warn(ctx, '无法解析技能快照数据目录：面板路由降级为不注册')
      return
    }
    const state = { roots: [] }
    const store = createSnapshotStore({ backupDir: dataRoot, allowedRoots: () => state.roots })
    const protection = createProtectionStore({ dataRoot, now: () => new Date() })
    const service = createSkillService(host, store, state, { protection })
    routes = createRoutes({ service, store, protection, host, now: () => new Date() })
  } catch (error) {
    warn(ctx, '轻装初始化失败，面板路由降级为不注册：' + describeError(error))
    return
  }
  // 0 Agent tools: this plugin registers nothing in the host tools service.
  mountRoutes(ctx, routes)
}
