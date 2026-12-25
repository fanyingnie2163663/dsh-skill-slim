/**
 * The eight /api/skill-slim/* payload handlers (v0.3.0 contract).
 *
 * - GET  report (optional host identity, pure static, never reads usage)
 * - GET  usage  (optional host identity, 60s TTL + single-flight)
 * - POST toggle / batch-toggle / undo (protection lock fail-closed)
 * - POST protect / protect-reset / install-sister (fixed package name)
 *
 * Handlers resolve to { status, json }; lib/http.js serializes.
 *
 * @module dsh-skill-slim/routes
 */
import { SISTER_PLUGIN_NAME, describeError, sanitizeInstallReason } from './host.js'
import { ERROR_CODES, parseSkillDocument } from './frontmatter.js'
import { fingerprintPath } from './protection.js'
import { summarizeSkillUsage } from './usage.js'

/** Route paths shared by the mount code, the tests and the client contract. */
export const ROUTE_PATHS = Object.freeze({
  report: '/api/skill-slim/report',
  usage: '/api/skill-slim/usage',
  toggle: '/api/skill-slim/toggle',
  batchToggle: '/api/skill-slim/batch-toggle',
  undo: '/api/skill-slim/undo',
  protect: '/api/skill-slim/protect',
  protectReset: '/api/skill-slim/protect-reset',
  installSister: '/api/skill-slim/install-sister',
})

const SNAPSHOT_ID_PATTERN = /^[A-Za-z0-9_-]+$/
const SHA256_PATTERN = /^[a-fA-F0-9]{64}$/
const HINT_NO_CHANGE = '技能文件已经是目标状态，本次没有写入任何文件。'
const UNDO_HINT = '已还原 SKILL.md 原始头部配置；DSH 会自动热更新，无需重启。'
const USAGE_TTL_MS = 60000
export const USAGE_MIN_REFRESH_MS = 5000
const SISTER_INSTALL_TIMEOUT_MS = 120000
const PROTECTION_UNAVAILABLE_MESSAGE = '保护名单不可用或已损坏，已拒绝本次操作；请先修复或重置保护名单。'

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function ok(json) {
  return { status: 200, json }
}

function fail(status, code, message, options = {}) {
  const settings = isRecord(options) ? options : {}
  const json = { ok: false, code, error: message }
  if (typeof settings.detail === 'string' && settings.detail !== '') json.detail = settings.detail
  if (isRecord(settings.extra)) Object.assign(json, settings.extra)
  return { status, json }
}

function toggleHint(name, hibernated, changed, userInvocable) {
  if (changed !== true) return HINT_NO_CHANGE
  if (hibernated === true) {
    if (userInvocable === false) {
      return (
        '已写入 SKILL.md 头部 disable-model-invocation；注意该技能已禁用 /' +
        name +
        ' 手动唤起，在恢复常驻前将无法通过模型或斜杠命令触发。'
      )
    }
    return (
      '已写入 SKILL.md 头部 disable-model-invocation；DSH 文件监听会自动热更新，无需重启。' +
      '聊天中仍可随时输入 /' + name + ' 手动唤起。'
    )
  }
  return '已从 SKILL.md 头部移除 disable-model-invocation；DSH 文件监听会自动热更新，无需重启，技能会重新计入每轮技能目录。'
}

function batchHint(count, hibernated, notInvocableCount = 0) {
  if (count === 0) return HINT_NO_CHANGE
  if (hibernated === true) {
    let text =
      '已写入 ' + count + ' 个 SKILL.md 头部 disable-model-invocation；DSH 文件监听会自动热更新，无需重启。' +
      '聊天中仍可用 /技能名 手动唤起。'
    if (notInvocableCount > 0) {
      text +=
        ' 注意：其中有 ' +
        notInvocableCount +
        ' 个技能不支持 /技能名 手动唤起，休眠后在恢复常驻前将无法触发。'
    }
    return text
  }
  return '已从 ' + count + ' 个 SKILL.md 头部移除 disable-model-invocation；DSH 文件监听会自动热更新，无需重启。'
}

function findSkill(report, id) {
  const rows = Array.isArray(report?.skills) ? report.skills : []
  for (const row of rows) {
    if (isRecord(row) && row.id === id) return row
  }
  return null
}

function allowedRootsOf(report) {
  const roots = Array.isArray(report?.roots) ? report.roots : []
  return roots
    .filter((root) => isRecord(root) && root.writable === true && typeof root.path === 'string' && root.path !== '')
    .map((root) => root.path)
}

function storeFailure(error, extra) {
  if (error instanceof Error && typeof error.code === 'string' && typeof error.status === 'number') {
    const details = { ...(typeof error.detail === 'string' && error.detail !== '' ? { detail: error.detail } : {}) }
    if (error.code === ERROR_CODES.undoConflict) {
      details.extra = { canForceRevert: false, ...(extra ?? {}) }
    }
    const code =
      error.code === ERROR_CODES.symlink || error.code === ERROR_CODES.outsideRoot
        ? ERROR_CODES.readonly
        : error.code
    return fail(error.status, code, error.message, details)
  }
  return fail(500, 'INTERNAL_ERROR', '操作失败，本次未修改任何技能文件', {
    detail: describeError(error),
  })
}

function createNoProtectionShim() {
  const status = { available: true, corrupted: false, count: 0, error: null }
  return {
    readStatus: async () => ({ ...status }),
    listStatus: async () => ({ status: { ...status }, fingerprints: [] }),
    isProtectedPath: async () => false,
    setProtected: async () => ({ ok: false, error: '保护名单服务未接入', status: { ...status } }),
    resetCorrupted: async () => ({ ok: false, error: '保护名单服务未接入', status: { ...status } }),
  }
}

function snapshotEntryStates(entry) {
  if (!isRecord(entry)) return null
  const raw =
    typeof entry.raw === 'string'
      ? entry.raw
      : typeof entry.rawBase64 === 'string'
        ? Buffer.from(entry.rawBase64, 'base64').toString('utf8')
        : null
  const after =
    typeof entry.after === 'string'
      ? entry.after
      : typeof entry.afterBase64 === 'string'
        ? Buffer.from(entry.afterBase64, 'base64').toString('utf8')
        : null
  if (raw === null || after === null) return null
  const rawDoc = parseSkillDocument(raw)
  const afterDoc = parseSkillDocument(after)
  if (rawDoc.ok !== true || afterDoc.ok !== true) return null
  return { rawDisabled: rawDoc.disableModelInvocation === true, afterDisabled: afterDoc.disableModelInvocation === true }
}

function snapshotRestoresHibernated(entry) {
  const states = snapshotEntryStates(entry)
  return states !== null && states.rawDisabled && !states.afterDisabled
}

/**
 * Build the eight panel routes.
 * @param {object} input
 */
export function createRoutes(input = {}) {
  const options = isRecord(input) ? input : {}
  const service = options.service
  const store = isRecord(options.store) ? options.store : null
  const hasProtection = isRecord(options.protection)
  const protection = hasProtection ? options.protection : createNoProtectionShim()
  let sisterInstallInFlight = null
  const host = isRecord(options.host) ? options.host : null
  const nowFn =
    typeof options.now === 'function'
      ? options.now
      : () => (options.now instanceof Date ? options.now : new Date())
  const nowDate = () => {
    const value = nowFn()
    const date = value instanceof Date ? value : new Date(value)
    return Number.isFinite(date.getTime()) ? date : new Date()
  }
  const nonNegativeOption = (...values) => {
    for (const value of values) {
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return Math.floor(value)
    }
    return null
  }
  const positiveOption = (...values) => {
    for (const value of values) {
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) return Math.floor(value)
    }
    return null
  }
  const usageMinRefreshMs =
    nonNegativeOption(options.usageMinRefreshMs, options.minUsageRefreshMs, options.usageRefreshMinMs) ?? USAGE_MIN_REFRESH_MS
  const installSisterTimeoutMs =
    positiveOption(options.installSisterTimeoutMs, options.sisterInstallTimeoutMs, options.installTimeoutMs) ??
    SISTER_INSTALL_TIMEOUT_MS
  // Single in-process FIFO write queue shared by every disk-mutating route.
  let writeQueue = Promise.resolve()
  const enqueueWrite = (task) => {
    const next = writeQueue.then(task, task)
    writeQueue = next.then(() => undefined, () => undefined)
    return next
  }
  const buildReport =
    typeof service === 'function'
      ? (reportOptions) => service(reportOptions)
      : isRecord(service) && typeof service.buildReport === 'function'
        ? (reportOptions) => service.buildReport(reportOptions)
        : null
  const buildUsage =
    isRecord(service) && typeof service.buildUsage === 'function'
      ? () => service.buildUsage()
      : typeof options.buildUsage === 'function'
        ? () => options.buildUsage()
        : null
  const installSister =
    typeof options.installSister === 'function'
      ? () => options.installSister()
      : isRecord(service) && typeof service.installSister === 'function'
        ? () => service.installSister()
        : host !== null && typeof host.installSisterPlugin === 'function'
          ? () => host.installSisterPlugin()
          : null
  const probeInstall =
    typeof options.probeInstall === 'function'
      ? () => options.probeInstall()
      : isRecord(service) && typeof service.probeDirectSisterInstall === 'function'
        ? () => service.probeDirectSisterInstall()
        : host !== null && typeof host.probeDirectSisterInstall === 'function'
          ? () => host.probeDirectSisterInstall()
          : () => ({ supported: installSister !== null, canDirectInstall: installSister !== null, reason: installSister !== null ? 'ok' : 'no-plugin-manager' })
  const sisterPlugin =
    typeof options.sisterPlugin === 'function'
      ? () => options.sisterPlugin()
      : isRecord(service) && typeof service.sisterPlugin === 'function'
        ? () => service.sisterPlugin()
        : host !== null && typeof host.sisterPlugin === 'function'
          ? () => host.sisterPlugin()
          : async () => ({ packageName: SISTER_PLUGIN_NAME, installed: false, installCommand: 'dsh plugin --profile <你的profile名> add ' + SISTER_PLUGIN_NAME })

  const report = async (reportOptions) => {
    if (buildReport === null) throw new Error('report service unavailable')
    return buildReport(reportOptions)
  }
  const freshReport = () => report({ fresh: true })
  const nextReport = async () => {
    try {
      if (isRecord(service) && typeof service.invalidateReport === 'function') {
        try {
          service.invalidateReport()
        } catch {
          // Best effort: buildReport still runs a fresh scan below.
        }
      }
      return await freshReport()
    } catch {
      return null
    }
  }
  const protectionReady = async () => {
    let status
    try {
      status = await protection.readStatus()
    } catch (error) {
      return { ready: false, status: { available: false, corrupted: true, count: 0, error: describeError(error) } }
    }
    const ready = isRecord(status) && status.available === true && status.corrupted !== true
    return { ready, status: isRecord(status) ? status : { available: false, corrupted: true, count: 0, error: null } }
  }
  const protectionUnavailable = (detail) =>
    fail(503, 'PROTECTION_UNAVAILABLE', PROTECTION_UNAVAILABLE_MESSAGE, {
      detail: typeof detail === 'string' && detail !== '' ? detail : undefined,
    })
  const loadProtectionGuard = async (current) => {
    if (!hasProtection) {
      if (current?.protection?.corrupted === true) return { response: protectionUnavailable() }
      return { fingerprints: null }
    }
    let listed
    try {
      listed = await protection.listStatus()
    } catch (error) {
      return { response: protectionUnavailable(describeError(error)) }
    }
    const status = isRecord(listed) && isRecord(listed.status) ? listed.status : null
    if (!isRecord(listed) || listed.ok !== true || status === null || status.corrupted === true || status.available === false) {
      return { response: protectionUnavailable(status?.error) }
    }
    return { fingerprints: new Set(Array.isArray(listed.fingerprints) ? listed.fingerprints : []) }
  }
  const pathInFingerprints = async (filePath, fingerprints) => {
    if (fingerprints === null) return false
    if (typeof filePath !== 'string' || filePath === '') return false
    try {
      const fp = await fingerprintPath(filePath)
      return fp !== '' && fingerprints.has(fp)
    } catch {
      return true
    }
  }

  async function handleReport() {
    try {
      return ok(await report())
    } catch (error) {
      return fail(500, 'INTERNAL_ERROR', '生成技能体检报告失败，请稍后重试', { detail: describeError(error) })
    }
  }

  let usageCache = null
  let usageInflight = null

  async function handleUsage(payload) {
    const params = isRecord(payload) ? payload : {}
    const refresh = params.refresh === '1' || params.refresh === 'true' || params.refresh === true || params.refresh === 'yes'
    // Any in-flight scan is shared, even when refresh=1: never start a duplicate.
    if (usageInflight !== null) {
      try {
        const shared = await usageInflight
        return ok({ ok: true, ...shared, cached: false })
      } catch {
        const fallback = summarizeSkillUsage({
          events: null,
          knownSkillNames: [],
          now: nowDate(),
          windowDays: 30,
          coverage: { status: 'unknown', unknown: true, reason: '读取技能触发记录失败（宿主服务异常），请稍后重试' },
        })
        return ok({ ok: true, ...fallback, cached: false })
      }
    }
    if (usageCache !== null) {
      const ageMs = nowDate().getTime() - usageCache.at
      const withinWindow =
        ageMs >= 0 && (refresh === true ? ageMs < usageMinRefreshMs : ageMs < USAGE_TTL_MS)
      if (withinWindow) return ok({ ok: true, ...usageCache.data, cached: true })
    }
    const compute = async () => {
      if (buildUsage === null) {
        return summarizeSkillUsage({
          events: null,
          knownSkillNames: [],
          now: nowDate(),
          windowDays: 30,
          coverage: { status: 'unknown', unknown: true, reason: '用量统计服务未接入' },
        })
      }
      try {
        return await buildUsage()
      } catch {
        return summarizeSkillUsage({
          events: null,
          knownSkillNames: [],
          now: nowDate(),
          windowDays: 30,
          coverage: { status: 'unknown', unknown: true, reason: '读取技能触发记录失败（宿主服务异常），请稍后重试' },
        })
      }
    }
    const promise = compute()
    usageInflight = promise
    try {
      const data = await promise
      if (data?.coverage?.unknown !== true) {
        usageCache = { at: nowDate().getTime(), data }
      }
      return ok({ ok: true, ...data, cached: false })
    } finally {
      if (usageInflight === promise) usageInflight = null
    }
  }

  const handleToggle = (payload) => enqueueWrite(() => handleToggleLocked(payload))

  async function handleToggleLocked(payload) {
    if (!isRecord(payload)) return fail(400, ERROR_CODES.invalidInput, '请求体必须是 JSON 对象')
    const id = typeof payload.id === 'string' ? payload.id.trim() : ''
    if (id === '') return fail(400, ERROR_CODES.invalidInput, '缺少非空字符串 id')
    if (typeof payload.hibernated !== 'boolean') {
      return fail(400, ERROR_CODES.invalidInput, 'hibernated 必须是布尔值')
    }
    let expectedSha256
    if (payload.expectedSha256 !== undefined && payload.expectedSha256 !== null && payload.expectedSha256 !== '') {
      if (typeof payload.expectedSha256 !== 'string' || !SHA256_PATTERN.test(payload.expectedSha256)) {
        return fail(400, ERROR_CODES.invalidInput, 'expectedSha256 必须是 64 位十六进制 SHA-256')
      }
      expectedSha256 = payload.expectedSha256.toLowerCase()
    }
    if (store === null || typeof store.applyBatch !== 'function') {
      return fail(500, 'INTERNAL_ERROR', '写盘存储不可用，本次未修改任何技能文件')
    }
    let current
    try {
      current = await freshReport()
    } catch (error) {
      return fail(500, 'INTERNAL_ERROR', '重新体检技能失败，本次未修改任何技能文件', { detail: describeError(error) })
    }
    const skill = findSkill(current, id)
    if (skill === null) return fail(404, ERROR_CODES.skillNotFound, '未找到技能：' + id)
    if (skill.shadowed === true) {
      return fail(403, ERROR_CODES.readonly, '该技能已被同名的高优先级技能遮蔽，切换它不会改变常驻目录，本次未写入。')
    }
    if (skill.canToggle !== true) {
      return fail(
        403,
        ERROR_CODES.readonly,
        typeof skill.readOnlyMessage === 'string' && skill.readOnlyMessage !== ''
          ? skill.readOnlyMessage
          : '该技能只读，轻装不直接改写。',
        { detail: 'readOnlyReason: ' + String(skill.readOnlyReason ?? 'unknown') },
      )
    }
    if (payload.hibernated === true) {
      const guard = await loadProtectionGuard(current)
      if (guard.response) return guard.response
      if (skill.protected === true || (await pathInFingerprints(skill.path, guard.fingerprints))) {
        return fail(409, 'PROTECTED_SKILL', '该技能已受保护，请先解除保护后再休眠。')
      }
    }
    const currentlyHibernated = skill.modelInvocable === false
    if (currentlyHibernated === payload.hibernated) {
      return ok({
        ok: true,
        snapshotId: null,
        applied: { id, name: skill.name, hibernated: payload.hibernated },
        changed: false,
        hotReloadHint: HINT_NO_CHANGE,
        report: current,
      })
    }
    let result
    try {
      const lockHash =
        expectedSha256 ?? (typeof skill.fileSha256 === 'string' && skill.fileSha256 !== '' ? skill.fileSha256 : undefined)
      result = await store.applyBatch(
        [
          {
            id,
            name: skill.name,
            path: skill.path,
            hibernated: payload.hibernated,
            ...(lockHash === undefined ? {} : { expectedSha256: lockHash }),
          },
        ],
        { allowedRoots: allowedRootsOf(current) },
      )
    } catch (error) {
      return storeFailure(error)
    }
    const next = await nextReport()
    return ok({
      ok: true,
      snapshotId: result.snapshotId,
      applied: { id, name: skill.name, hibernated: payload.hibernated },
      changed: result.changed === true,
      hotReloadHint: toggleHint(skill.name, payload.hibernated, result.changed === true, skill.userInvocable),
      report: next,
    })
  }

  const handleBatchToggle = (payload) => enqueueWrite(() => handleBatchToggleLocked(payload))

  async function handleBatchToggleLocked(payload) {
    if (!isRecord(payload)) return fail(400, ERROR_CODES.invalidInput, '请求体必须是 JSON 对象')
    if (!Array.isArray(payload.ids) || payload.ids.length < 1 || payload.ids.length > 100) {
      return fail(400, ERROR_CODES.invalidInput, 'ids 必须是 1..100 个技能 id 的数组')
    }
    if (typeof payload.hibernated !== 'boolean') {
      return fail(400, ERROR_CODES.invalidInput, 'hibernated 必须是布尔值')
    }
    const ids = []
    const seen = new Set()
    for (const value of payload.ids) {
      if (typeof value !== 'string' || value.trim() === '') {
        return fail(400, ERROR_CODES.invalidInput, 'ids 必须全部是非空字符串')
      }
      const id = value.trim()
      if (seen.has(id)) return fail(400, ERROR_CODES.invalidInput, 'ids 不能包含重复项：' + id)
      seen.add(id)
      ids.push(id)
    }
    let expectedHashes = null
    if (payload.expectedHashes !== undefined && payload.expectedHashes !== null) {
      if (!isRecord(payload.expectedHashes)) {
        return fail(400, ERROR_CODES.invalidInput, 'expectedHashes 必须是 { 技能 id: 64 位 SHA-256 } 对象')
      }
      expectedHashes = {}
      for (const [rawKey, rawValue] of Object.entries(payload.expectedHashes)) {
        const key = rawKey.trim()
        if (key === '' || typeof rawValue !== 'string' || !SHA256_PATTERN.test(rawValue)) {
          return fail(400, ERROR_CODES.invalidInput, 'expectedHashes 的键值必须是合法的技能 id 与 64 位 SHA-256')
        }
        expectedHashes[key] = rawValue.toLowerCase()
      }
      const hashKeys = Object.keys(expectedHashes)
      if (hashKeys.length !== ids.length || ids.some((id) => !Object.hasOwn(expectedHashes, id))) {
        return fail(400, ERROR_CODES.invalidInput, 'expectedHashes 的键必须与 ids 精确一一对应（不能缺项或多余）')
      }
    }
    if (store === null || typeof store.applyBatch !== 'function') {
      return fail(500, 'INTERNAL_ERROR', '写盘存储不可用，本次未修改任何技能文件')
    }
    let current
    try {
      current = await freshReport()
    } catch (error) {
      return fail(500, 'INTERNAL_ERROR', '重新体检技能失败，本次未修改任何技能文件', { detail: describeError(error) })
    }
    let guard = null
    if (payload.hibernated === true) {
      guard = await loadProtectionGuard(current)
      if (guard.response) return guard.response
    }
    const targets = []
    const failures = []
    for (const id of ids) {
      const skill = findSkill(current, id)
      if (skill === null) {
        failures.push({ id, code: ERROR_CODES.skillNotFound, error: '未找到技能：' + id })
        continue
      }
      if (skill.shadowed === true) {
        failures.push({
          id,
          name: skill.name,
          code: ERROR_CODES.readonly,
          error: '该技能已被同名的高优先级技能遮蔽，切换它不会改变常驻目录。',
        })
        continue
      }
      if (skill.canToggle !== true) {
        failures.push({
          id,
          name: skill.name,
          code: ERROR_CODES.readonly,
          error: typeof skill.readOnlyMessage === 'string' && skill.readOnlyMessage !== '' ? skill.readOnlyMessage : '该技能只读。',
        })
        continue
      }
      if (
        payload.hibernated === true &&
        (skill.protected === true || (await pathInFingerprints(skill.path, guard.fingerprints)))
      ) {
        failures.push({
          id,
          name: skill.name,
          code: 'PROTECTED_SKILL',
          error: '该技能已受保护，请先解除保护后再休眠。',
        })
        continue
      }
      targets.push(skill)
    }
    if (failures.length > 0) {
      const hasProtected = failures.some((failure) => failure.code === 'PROTECTED_SKILL')
      const hasNotFound = failures.some((failure) => failure.code === ERROR_CODES.skillNotFound)
      const status = hasProtected ? 409 : hasNotFound ? 404 : 403
      const code = hasProtected ? 'PROTECTED_SKILL' : hasNotFound ? ERROR_CODES.skillNotFound : ERROR_CODES.readonly
      return fail(
        status,
        code,
        hasProtected
          ? '整批未写入：其中有受保护技能，请先解除保护后再休眠。'
          : '整批未写入：有 ' + failures.length + ' 个技能不可切换，请检查失败项。',
        {
          detail: failures.map((failure) => failure.id + ': ' + failure.error).join('; '),
          extra: { failures },
        },
      )
    }
    const changedTargets = targets.filter((skill) => (skill.modelInvocable === false) !== payload.hibernated)
    if (changedTargets.length === 0) {
      return ok({
        ok: true,
        snapshotId: null,
        applied: targets.map((skill) => ({ id: skill.id, name: skill.name, hibernated: payload.hibernated })),
        changedCount: 0,
        hotReloadHint: HINT_NO_CHANGE,
        report: current,
      })
    }
    let result
    try {
      result = await store.applyBatch(
        targets.map((skill) => {
          const explicit =
            expectedHashes !== null && Object.hasOwn(expectedHashes, skill.id) ? expectedHashes[skill.id] : undefined
          const lockHash =
            explicit ?? (typeof skill.fileSha256 === 'string' && skill.fileSha256 !== '' ? skill.fileSha256 : undefined)
          return {
            id: skill.id,
            name: skill.name,
            path: skill.path,
            hibernated: payload.hibernated,
            ...(lockHash === undefined ? {} : { expectedSha256: lockHash }),
          }
        }),
        {
          allowedRoots: allowedRootsOf(current),
          summary: (payload.hibernated === true ? '批量常驻休眠 ' : '批量恢复常驻 ') + targets.length + ' 个技能',
        },
      )
    } catch (error) {
      return storeFailure(error)
    }
    const changedCount =
      result.changed === true
        ? Array.isArray(result.applied)
          ? result.applied.filter((item) => isRecord(item) && item.changed === true).length
          : changedTargets.length
        : 0
    const notInvocableCount =
      payload.hibernated === true ? changedTargets.filter((skill) => skill.userInvocable === false).length : 0
    const next = await nextReport()
    return ok({
      ok: true,
      snapshotId: result.snapshotId,
      applied: targets.map((skill) => ({ id: skill.id, name: skill.name, hibernated: payload.hibernated })),
      changedCount,
      hotReloadHint: batchHint(changedCount, payload.hibernated, notInvocableCount),
      report: next,
    })
  }

  const handleUndo = (payload) => enqueueWrite(() => handleUndoLocked(payload))

  async function handleUndoLocked(payload) {
    const body = isRecord(payload) ? payload : {}
    let snapshotId
    if (body.snapshotId !== undefined && body.snapshotId !== null && body.snapshotId !== '') {
      if (typeof body.snapshotId !== 'string' || !SNAPSHOT_ID_PATTERN.test(body.snapshotId)) {
        return fail(400, ERROR_CODES.invalidInput, '快照编号格式不正确（仅允许 A-Z a-z 0-9 _ -）')
      }
      snapshotId = body.snapshotId
    }
    if (store === null || typeof store.undo !== 'function') {
      return fail(500, 'INTERNAL_ERROR', '写盘存储不可用，本次未修改任何技能文件')
    }
    let before = null
    try {
      before = await freshReport()
    } catch {
      before = null
    }
    // Protection guard: refuse an undo that restores a protected skill to hibernated.
    if (!hasProtection) {
      if (before?.protection?.corrupted === true) return protectionUnavailable()
    } else {
      if (typeof store.readSnapshot !== 'function') return protectionUnavailable('快照预读接口不可用')
      let record = null
      try {
        if (snapshotId !== undefined) {
          record = await store.readSnapshot(snapshotId)
        } else if (typeof store.latestSnapshot === 'function') {
          const latest = await store.latestSnapshot()
          if (isRecord(latest) && typeof latest.id === 'string') record = await store.readSnapshot(latest.id)
        }
      } catch (error) {
        return protectionUnavailable(describeError(error))
      }
      if (!isRecord(record) || !Array.isArray(record.entries) || record.entries.length === 0) {
        return protectionUnavailable('快照记录不存在或不可读取，无法完成保护检查')
      }
      const statesList = record.entries.map((entry) => snapshotEntryStates(entry))
      if (statesList.some((states) => states === null)) {
        return protectionUnavailable('快照前后配置无法解析，已拒绝执行撤销')
      }
      const hibernatingPaths = record.entries
        .filter(
          (entry) =>
            snapshotRestoresHibernated(entry) && typeof entry.path === 'string' && entry.path !== '',
        )
        .map((entry) => entry.path)
      if (hibernatingPaths.length > 0) {
        const guard = await loadProtectionGuard(before)
        if (guard.response) return guard.response
        for (const path of hibernatingPaths) {
          if (await pathInFingerprints(path, guard.fingerprints)) {
            return fail(409, 'PROTECTED_SKILL', '撤销会把受保护技能恢复为休眠态，请先解除对应技能的保护后再撤销。', {
              detail: 'path: ' + path,
            })
          }
        }
      }
    }
    let result
    try {
      result = await store.undo(snapshotId, before === null ? {} : { allowedRoots: allowedRootsOf(before) })
    } catch (error) {
      return storeFailure(error)
    }
    const next = await nextReport()
    const restoredId =
      isRecord(result) && isRecord(result.snapshot) && typeof result.snapshot.id === 'string' ? result.snapshot.id : null
    return ok({
      ok: true,
      restoredSnapshotId: restoredId,
      restoredCount: isRecord(result) && typeof result.restoredCount === 'number' ? result.restoredCount : 0,
      hotReloadHint:
        isRecord(result) && result.alreadyRestored === true ? '这份快照已经撤销过，本次没有再次写入文件。' : UNDO_HINT,
      report: next,
    })
  }

  const handleProtect = (payload) => enqueueWrite(() => handleProtectLocked(payload))

  async function handleProtectLocked(payload) {
    if (!isRecord(payload)) return fail(400, ERROR_CODES.invalidInput, '请求体必须是 JSON 对象')
    const id = typeof payload.id === 'string' ? payload.id.trim() : ''
    if (id === '') return fail(400, ERROR_CODES.invalidInput, '缺少非空字符串 id')
    if (typeof payload.protected !== 'boolean') {
      return fail(400, ERROR_CODES.invalidInput, 'protected 必须是布尔值')
    }
    let current
    try {
      current = await freshReport()
    } catch (error) {
      return fail(500, 'INTERNAL_ERROR', '重新体检技能失败，保护名单未修改', { detail: describeError(error) })
    }
    const skill = findSkill(current, id)
    if (skill === null) return fail(404, ERROR_CODES.skillNotFound, '未找到技能：' + id)
    if (skill.canToggle !== true || typeof skill.path !== 'string' || skill.path === '') {
      return fail(
        403,
        ERROR_CODES.readonly,
        typeof skill.readOnlyMessage === 'string' && skill.readOnlyMessage !== ''
          ? skill.readOnlyMessage
          : '只有本地可写技能可以加入保护名单。',
      )
    }
    const guard = await protectionReady()
    if (guard.ready !== true) {
      return fail(503, 'PROTECTION_UNAVAILABLE', PROTECTION_UNAVAILABLE_MESSAGE, {
        detail: guard.status?.error ?? undefined,
      })
    }
    let result
    try {
      result = await protection.setProtected({
        path: skill.path,
        name: skill.name,
        source: skill.source,
        protected: payload.protected,
      })
    } catch (error) {
      return fail(503, 'PROTECTION_UNAVAILABLE', PROTECTION_UNAVAILABLE_MESSAGE, { detail: describeError(error) })
    }
    if (!isRecord(result) || result.ok !== true) {
      return fail(503, 'PROTECTION_UNAVAILABLE', PROTECTION_UNAVAILABLE_MESSAGE, {
        detail: isRecord(result) && typeof result.error === 'string' ? result.error : undefined,
      })
    }
    const next = await nextReport()
    return ok({ ok: true, id, protected: payload.protected, report: next })
  }

  const handleProtectReset = (payload) => enqueueWrite(() => handleProtectResetLocked(payload))

  async function handleProtectResetLocked(payload) {
    if (!isRecord(payload) || payload.confirm !== true) {
      return fail(400, ERROR_CODES.invalidInput, '需要 confirm: true 才可重置保护名单')
    }
    let result
    try {
      result = await protection.resetCorrupted()
    } catch (error) {
      return fail(503, 'PROTECTION_UNAVAILABLE', '重置保护名单失败，请稍后重试', { detail: describeError(error) })
    }
    if (!isRecord(result) || result.ok !== true) {
      return fail(503, 'PROTECTION_UNAVAILABLE', '重置保护名单失败，请稍后重试', {
        detail: isRecord(result) && typeof result.error === 'string' ? result.error : undefined,
      })
    }
    const next = await nextReport()
    return ok({ ok: true, reset: true, report: next })
  }

  async function handleInstallSister() {
    // The request body is completely ignored: the package name is hard-coded.
    if (sisterInstallInFlight !== null) {
      return fail(409, 'INSTALL_BUSY', '已有安装任务正在进行中，请稍候再试。')
    }
    const installCommand = 'dsh plugin --profile <你的profile名> add ' + SISTER_PLUGIN_NAME
    let probe
    try {
      probe = installSister === null ? { supported: false, reason: 'no-plugin-manager' } : probeInstall()
    } catch {
      probe = { supported: false, reason: 'no-plugin-manager' }
    }
    if (!isRecord(probe) || probe.supported !== true || installSister === null) {
      let command = installCommand
      try {
        const sibling = await sisterPlugin()
        if (isRecord(sibling) && typeof sibling.installCommand === 'string' && sibling.installCommand !== '') {
          command = sibling.installCommand
        }
      } catch {
        // keep default command
      }
      return fail(501, 'INSTALL_UNSUPPORTED', '当前 DSH 版本暂不支持面板内一键安装，请复制命令到终端安装。', {
        extra: { installCommand: command, reason: isRecord(probe) && typeof probe.reason === 'string' ? probe.reason : 'no-plugin-manager' },
      })
    }
    // The lock is the original install Promise itself: it is only cleared after
    // that Promise truly settles, never by the HTTP timeout race.
    let installPromise
    try {
      installPromise = Promise.resolve(installSister())
    } catch (error) {
      installPromise = Promise.reject(error)
    }
    sisterInstallInFlight = installPromise
    const releaseLock = () => {
      if (sisterInstallInFlight === installPromise) sisterInstallInFlight = null
    }
    installPromise.then(releaseLock, releaseLock)
    let timer = null
    const timeoutPromise = new Promise((resolveTimeout) => {
      timer = setTimeout(() => resolveTimeout({ timedOut: true }), installSisterTimeoutMs)
      if (timer !== null && typeof timer.unref === 'function') timer.unref()
    })
    const settled = await Promise.race([
      installPromise.then(
        (value) => ({ timedOut: false, ok: true, value }),
        (error) => ({ timedOut: false, ok: false, error }),
      ),
      timeoutPromise,
    ])
    if (timer !== null) clearTimeout(timer)
    if (settled.timedOut === true) {
      return fail(504, 'INSTALL_RESULT_UNKNOWN', '宿主安装耗时较长，结果待确认，请刷新页面或用终端命令核对。', {
        extra: { installCommand },
      })
    }
    if (settled.ok === false) {
      const reason = sanitizeInstallReason(describeError(settled.error))
      return fail(502, 'INSTALL_RESULT_UNKNOWN', '调用宿主安装时发生异常，结果待确认，请刷新页面或用终端命令核对。', {
        detail: reason === '' ? undefined : reason,
        extra: { installCommand },
      })
    }
    const result = settled.value
    if (!isRecord(result)) {
      return fail(502, 'INSTALL_RESULT_UNKNOWN', '宿主返回了未知安装结果，请刷新页面或用终端命令核对。', {
        extra: { installCommand },
      })
    }
    if (result.ok === true) {
      if (isRecord(service) && typeof service.invalidateReport === 'function') {
        try {
          service.invalidateReport()
        } catch {
          // Best effort.
        }
      }
      return ok({
        ok: true,
        packageName: typeof result.packageName === 'string' ? result.packageName : SISTER_PLUGIN_NAME,
        application: result.application === 'applied' || result.application === 'restart-required' ? result.application : 'unknown',
        installedVersion: typeof result.installedVersion === 'string' ? result.installedVersion : null,
        sisterPlugin: isRecord(result.sisterPlugin) ? result.sisterPlugin : null,
        hotReloadHint: typeof result.hotReloadHint === 'string' ? result.hotReloadHint : '',
      })
    }
    const code = typeof result.code === 'string' ? result.code : 'INSTALL_RESULT_UNKNOWN'
    const resolvedInstallCommand =
      typeof result.installCommand === 'string' && result.installCommand !== '' ? result.installCommand : installCommand
    if (code === 'ALREADY_INSTALLED') {
      let sibling = null
      try {
        const detected = await sisterPlugin()
        sibling = isRecord(detected) ? detected : null
      } catch {
        sibling = null
      }
      return fail(409, 'ALREADY_INSTALLED', '本机已安装「轻装 · 插件（' + SISTER_PLUGIN_NAME + '）」，请刷新页面或重启 DSH 使合体生效。', {
        extra: { sisterPlugin: sibling },
      })
    }
    if (code === 'INSTALL_UNSUPPORTED') {
      return fail(501, 'INSTALL_UNSUPPORTED', '当前 DSH 版本暂不支持面板内一键安装，请复制命令到终端安装。', {
        extra: {
          installCommand: resolvedInstallCommand,
          reason: typeof result.reason === 'string' ? result.reason : undefined,
        },
      })
    }
    if (code === 'INSTALL_FAILED') {
      const reason = sanitizeInstallReason(typeof result.reason === 'string' ? result.reason : '')
      return fail(502, 'INSTALL_FAILED', '宿主安装未完成，请稍后重试或复制命令到终端安装。', {
        detail: reason === '' ? undefined : reason,
        extra: { installCommand: resolvedInstallCommand },
      })
    }
    const reason = sanitizeInstallReason(typeof result.reason === 'string' ? result.reason : '')
    return fail(502, 'INSTALL_RESULT_UNKNOWN', '调用宿主安装时发生异常，结果待确认，请刷新页面或用终端命令核对。', {
      detail: reason === '' ? undefined : reason,
      extra: { installCommand: resolvedInstallCommand },
    })
  }

  return [
    { method: 'GET', path: ROUTE_PATHS.report, hostIdentity: 'optional', handler: handleReport },
    { method: 'GET', path: ROUTE_PATHS.usage, hostIdentity: 'optional', handler: handleUsage },
    { method: 'POST', path: ROUTE_PATHS.toggle, hostIdentity: 'required', handler: handleToggle },
    { method: 'POST', path: ROUTE_PATHS.batchToggle, hostIdentity: 'required', handler: handleBatchToggle },
    { method: 'POST', path: ROUTE_PATHS.undo, hostIdentity: 'required', handler: handleUndo },
    { method: 'POST', path: ROUTE_PATHS.protect, hostIdentity: 'required', handler: handleProtect },
    { method: 'POST', path: ROUTE_PATHS.protectReset, hostIdentity: 'required', handler: handleProtectReset },
    { method: 'POST', path: ROUTE_PATHS.installSister, hostIdentity: 'required', handler: handleInstallSister },
  ]
}
