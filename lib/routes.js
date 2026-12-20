/**
 * The four /api/skill-slim/* payload handlers (handoff spec §4, the SSOT).
 *
 * Handlers never throw for an expected business failure: they resolve to
 * { status, json } and let lib/http.js serialize. Error codes and statuses are
 * exactly the contract:
 * - 400 INVALID_INPUT
 * - 403 READONLY_SKILL (bundled / plugin-provided / symlink / not writable)
 * - 404 SKILL_NOT_FOUND / SNAPSHOT_NOT_FOUND
 * - 409 SKILL_CONFLICT / UNDO_CONFLICT
 * - 422 INVALID_FRONTMATTER
 *
 * Security invariant: toggle and batch-toggle re-scan the live skill list
 * before writing and validate canToggle against that fresh scan; the browser's
 * view of a skill is never authoritative. batch-toggle validates every target
 * before the store touches any file, so one bad id rejects the whole batch with
 * a failure list and no partial write. One batch shares one snapshot, so one
 * undo restores every file.
 *
 * Absolute route paths are mounted on the host origin; the browser half calls
 * them document-relative (api/skill-slim/...) so a sub-path deployment works.
 *
 * @module dsh-skill-slim/routes
 */
import { describeError } from './host.js'
import { ERROR_CODES } from './frontmatter.js'

/** Route paths shared by the mount code, the tests and the client contract. */
export const ROUTE_PATHS = Object.freeze({
  report: '/api/skill-slim/report',
  toggle: '/api/skill-slim/toggle',
  batchToggle: '/api/skill-slim/batch-toggle',
  undo: '/api/skill-slim/undo',
})

/** Snapshot ids double as file names: reject traversal before any read. */
const SNAPSHOT_ID_PATTERN = /^[A-Za-z0-9_-]+$/

/** SHA-256 hex expected by the optimistic lock. */
const SHA256_PATTERN = /^[a-fA-F0-9]{64}$/

/** User-facing no-op hint. */
const HINT_NO_CHANGE = '技能文件已经是目标状态，本次没有写入任何文件。'

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A 200 success envelope. @param {unknown} json */
function ok(json) {
  return { status: 200, json }
}

/**
 * A contract error envelope. `error` is user-facing Chinese; `detail` is only
 * emitted when non-empty; extra contract fields (failures / canForceRevert) are
 * merged when supplied.
 * @param {number} status @param {string} code @param {string} message
 * @param {{ detail?: string, extra?: Record<string, unknown> }} [options]
 */
function fail(status, code, message, options = {}) {
  const settings = isRecord(options) ? options : {}
  const json = { ok: false, code, error: message }
  if (typeof settings.detail === 'string' && settings.detail !== '') json.detail = settings.detail
  if (isRecord(settings.extra)) Object.assign(json, settings.extra)
  return { status, json }
}

/** The exact no-op / write hints. */
function toggleHint(name, hibernated, changed) {
  if (changed !== true) return HINT_NO_CHANGE
  if (hibernated === true) {
    return (
      '已写入 SKILL.md 头部 disable-model-invocation；DSH 文件监听会自动热更新，无需重启。' +
      '聊天中仍可随时输入 /' + name + ' 手动唤起。'
    )
  }
  return '已从 SKILL.md 头部移除 disable-model-invocation；DSH 文件监听会自动热更新，无需重启，技能会重新计入每轮技能目录。'
}

/** Batch write hint. */
function batchHint(count, hibernated) {
  if (count === 0) return HINT_NO_CHANGE
  if (hibernated === true) {
    return (
      '已写入 ' + count + ' 个 SKILL.md 头部 disable-model-invocation；DSH 文件监听会自动热更新，无需重启。' +
      '聊天中仍可用 /技能名 手动唤起。'
    )
  }
  return '已从 ' + count + ' 个 SKILL.md 头部移除 disable-model-invocation；DSH 文件监听会自动热更新，无需重启。'
}

/** Undo hint. */
const UNDO_HINT = '已还原 SKILL.md 原始头部配置；DSH 会自动热更新，无需重启。'

/** Find one live report row by id. */
function findSkill(report, id) {
  const rows = Array.isArray(report?.skills) ? report.skills : []
  for (const row of rows) {
    if (isRecord(row) && row.id === id) return row
  }
  return null
}

/** Allowed write roots from one report (only roots the scanner marked writable). */
function allowedRootsOf(report) {
  const roots = Array.isArray(report?.roots) ? report.roots : []
  return roots
    .filter((root) => isRecord(root) && root.writable === true && typeof root.path === 'string' && root.path !== '')
    .map((root) => root.path)
}

/**
 * Map one thrown store error to the contract envelope. A SkillWriteError already
 * carries its status/code; anything else becomes a 500 INTERNAL_ERROR.
 * @param {unknown} error @param {Record<string, string>} [extra]
 */
function storeFailure(error, extra) {
  if (error instanceof Error && typeof error.code === 'string' && typeof error.status === 'number') {
    const details = { ...(typeof error.detail === 'string' && error.detail !== '' ? { detail: error.detail } : {}) }
    if (error.code === ERROR_CODES.undoConflict) {
      details.extra = { canForceRevert: false, ...(extra ?? {}) }
    }
    // The public contract only exposes READONLY_SKILL for a refused local
    // write; the store's more specific symlink / outside-root reasons stay in
    // `detail` but are presented with the contract code.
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

/**
 * Build the four panel routes.
 *
 * @param {{
 *   service?: { buildReport: () => Promise<object> } | (() => Promise<object>),
 *   store?: { applyBatch: Function, undo: Function },
 *   now?: Date | number | string | (() => unknown),
 * }} [input]
 * @returns {{ method: 'GET' | 'POST', path: string, hostIdentity: 'optional' | 'required', handler: (payload?: unknown) => Promise<object> }[]}
 */
export function createRoutes(input = {}) {
  const options = isRecord(input) ? input : {}
  const service = options.service
  const store = isRecord(options.store) ? options.store : null
  const buildReport =
    typeof service === 'function'
      ? service
      : isRecord(service) && typeof service.buildReport === 'function'
        ? () => service.buildReport()
        : null

  const report = async () => {
    if (buildReport === null) throw new Error('report service unavailable')
    return buildReport()
  }

  /** Rebuild the report after a write and normalize a missing result. */
  const nextReport = async () => {
    try {
      return await report()
    } catch {
      return null
    }
  }

  /** GET /api/skill-slim/report */
  async function handleReport() {
    try {
      return ok(await report())
    } catch (error) {
      return fail(500, 'INTERNAL_ERROR', '生成技能体检报告失败，请稍后重试', { detail: describeError(error) })
    }
  }

  /** POST /api/skill-slim/toggle */
  async function handleToggle(payload) {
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
      current = await report()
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
      // Optimistic lock: prefer the client's hash, otherwise use the hash from
      // the fresh scan so an external edit between scan and write is a 409.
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
      hotReloadHint: toggleHint(skill.name, payload.hibernated, result.changed === true),
      report: next,
    })
  }

  /** POST /api/skill-slim/batch-toggle */
  async function handleBatchToggle(payload) {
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
    if (store === null || typeof store.applyBatch !== 'function') {
      return fail(500, 'INTERNAL_ERROR', '写盘存储不可用，本次未修改任何技能文件')
    }

    let current
    try {
      current = await report()
    } catch (error) {
      return fail(500, 'INTERNAL_ERROR', '重新体检技能失败，本次未修改任何技能文件', { detail: describeError(error) })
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
      targets.push(skill)
    }
    if (failures.length > 0) {
      const status = failures.some((failure) => failure.code === ERROR_CODES.skillNotFound) ? 404 : 403
      const code = status === 404 ? ERROR_CODES.skillNotFound : ERROR_CODES.readonly
      return fail(status, code, '整批未写入：有 ' + failures.length + ' 个技能不可切换，请检查失败项。', {
        detail: failures.map((failure) => failure.id + ': ' + failure.error).join('; '),
        extra: { failures },
      })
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
        targets.map((skill) => ({
          id: skill.id,
          name: skill.name,
          path: skill.path,
          hibernated: payload.hibernated,
          ...(typeof skill.fileSha256 === 'string' && skill.fileSha256 !== ''
            ? { expectedSha256: skill.fileSha256 }
            : {}),
        })),
        {
          allowedRoots: allowedRootsOf(current),
          summary:
            (payload.hibernated === true ? '批量常驻休眠 ' : '批量恢复常驻 ') + targets.length + ' 个技能',
        },
      )
    } catch (error) {
      return storeFailure(error)
    }
    const changedCount =
      result.changed === true && Array.isArray(result.applied)
        ? result.applied.filter((item) => isRecord(item) && item.changed === true).length
        : 0
    const next = await nextReport()
    return ok({
      ok: true,
      snapshotId: result.snapshotId,
      applied: targets.map((skill) => ({ id: skill.id, name: skill.name, hibernated: payload.hibernated })),
      changedCount,
      hotReloadHint: batchHint(changedCount, payload.hibernated),
      report: next,
    })
  }

  /** POST /api/skill-slim/undo */
  async function handleUndo(payload) {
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
      before = await report()
    } catch {
      before = null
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

  return [
    { method: 'GET', path: ROUTE_PATHS.report, hostIdentity: 'optional', handler: handleReport },
    { method: 'POST', path: ROUTE_PATHS.toggle, hostIdentity: 'required', handler: handleToggle },
    { method: 'POST', path: ROUTE_PATHS.batchToggle, hostIdentity: 'required', handler: handleBatchToggle },
    { method: 'POST', path: ROUTE_PATHS.undo, hostIdentity: 'required', handler: handleUndo },
  ]
}
