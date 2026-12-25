/**
 * Bounded, privacy-preserving skill usage aggregation (pure, zero I/O).
 *
 * Only whitelisted structured metadata is ever read from an event:
 * - tool/call (tool name === 'skill') kebab-case skill name (<= 4096 bytes);
 * - tool/ptc-dispatch (deduped by subCallId, linked by subCallId and callId);
 * - tool/result / tool/error callId/subCallId association (per sessionIndex);
 * - user/message source.kind === 'skill-invocation' / source.name (kebab-case).
 * Message content / data.content is NEVER read (test/usage.test.js proves this
 * with a throwing content getter).
 *
 * @module dsh-skill-slim/usage
 */

export const DEFAULT_WINDOW_DAYS = 30
export const MAX_ARG_BYTES = 4096
export const MAX_UNKNOWN_NAMES = 20

export const COVERAGE_NOTE =
  '仅统计宿主可枚举会话中的 skill 工具调用与 /技能名 手动唤起，不读取消息正文，不含文件直读。'

const KEBAB_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const MS_PER_DAY = 86400000

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** @param {unknown} value */
function textOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/** @param {unknown} value @returns {number | null} epoch ms */
function timeMsOf(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.getTime()
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Date.parse(value)
    return Number.isNaN(parsed) ? null : parsed
  }
  return null
}

/** @param {number | null} ms @returns {string | null} */
function isoOf(ms) {
  return typeof ms === 'number' && Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

/** @param {unknown} value @returns {string} */
function firstText(...values) {
  for (const value of values) {
    const text = textOf(value)
    if (text !== '') return text
  }
  return ''
}

/** Read only whitelisted source fields (never .content). */
function validKebabName(value) {
  const name = textOf(value)
  return name !== '' && name.length <= 128 && KEBAB_NAME.test(name) ? name : ''
}

function readSkillInvocationName(data) {
  const source = isRecord(data.source) ? data.source : null
  if (source === null || textOf(source.kind) !== 'skill-invocation') return ''
  return validKebabName(source.name)
}

/** Extract a kebab-case skill name from tool arguments (<= 4096 bytes). */
function skillNameFromArguments(raw) {
  if (typeof raw === 'string') {
    if (Buffer.byteLength(raw, 'utf8') > MAX_ARG_BYTES) return ''
    try {
      const parsed = JSON.parse(raw)
      if (!isRecord(parsed)) return ''
      return validKebabName(parsed.name)
    } catch {
      return ''
    }
  }
  if (isRecord(raw)) {
    const name = validKebabName(raw.name)
    if (name === '') return ''
    let serialized
    try {
      serialized = JSON.stringify(raw)
    } catch {
      return ''
    }
    if (typeof serialized !== 'string' || Buffer.byteLength(serialized, 'utf8') > MAX_ARG_BYTES) return ''
    return name
  }
  return ''
}

/** Read error flags from structured result metadata without touching content. */
function readErrorInfo(data) {
  const errorValue = data.error
  const structuredCode =
    isRecord(errorValue) && typeof errorValue.code === 'string' ? errorValue.code : textOf(data.code)
  let messageIsError = false
  let messageCallId = ''
  const message = isRecord(data.message) ? data.message : null
  if (message !== null) {
    if (message.isError === true) messageIsError = true
    if (typeof message.toolCallId === 'string') messageCallId = message.toolCallId
  }
  const status = firstText(data.status)
  const isError =
    messageIsError === true ||
    data.isError === true ||
    data.ok === false ||
    (errorValue !== undefined && errorValue !== null && errorValue !== false && errorValue !== '') ||
    status === 'error' ||
    status === 'failed' ||
    status === 'failure'
  return { isError, structuredCode, messageCallId }
}

/**
 * Aggregate bounded structured skill usage events.
 *
 * @param {{
 *   events?: unknown,
 *   knownSkillNames?: unknown,
 *   now?: unknown,
 *   windowDays?: unknown,
 *   coverage?: unknown,
 * }} input
 * @returns {object}
 */
export function summarizeSkillUsage(input = {}) {
  const options = isRecord(input) ? input : {}
  const nowMs = timeMsOf(options.now) ?? Date.now()
  const generatedAt = isoOf(nowMs)
  const windowDays =
    typeof options.windowDays === 'number' && Number.isFinite(options.windowDays) && options.windowDays > 0
      ? Math.floor(options.windowDays)
      : DEFAULT_WINDOW_DAYS
  const known = new Set()
  for (const raw of Array.isArray(options.knownSkillNames) ? options.knownSkillNames : []) {
    const name = textOf(raw)
    if (name !== '') known.add(name)
  }
  const rawCoverage = isRecord(options.coverage) ? options.coverage : {}
  const maxSessions = typeof rawCoverage.maxSessions === 'number' ? rawCoverage.maxSessions : 300
  const maxTotalEvents = typeof rawCoverage.maxTotalEvents === 'number' ? rawCoverage.maxTotalEvents : 300000
  const coverageUnknown = () => {
    const rawEvents = options.events
    const iterable =
      rawEvents !== null &&
      rawEvents !== undefined &&
      typeof rawEvents !== 'string' &&
      typeof rawEvents?.[Symbol.iterator] === 'function'
    return (
      rawCoverage.status === 'unknown' ||
      rawCoverage.unknown === true ||
      iterable === false
    )
  }
  const buildCoverage = (status, reason, extra = {}) => ({
    status,
    unknown: status === 'unknown',
    truncated: status === 'unknown' ? false : Boolean(rawCoverage.truncated === true || status === 'partial'),
    sessionsScanned: typeof rawCoverage.sessionsScanned === 'number' && Number.isFinite(rawCoverage.sessionsScanned) ? rawCoverage.sessionsScanned : 0,
    maxSessions,
    eventsScanned: typeof rawCoverage.eventsScanned === 'number' && Number.isFinite(rawCoverage.eventsScanned) ? rawCoverage.eventsScanned : 0,
    maxTotalEvents,
    oldestSessionAt: typeof rawCoverage.oldestSessionAt === 'string' ? rawCoverage.oldestSessionAt : null,
    windowCoveredDays:
      typeof rawCoverage.windowCoveredDays === 'number' && Number.isFinite(rawCoverage.windowCoveredDays)
        ? rawCoverage.windowCoveredDays
        : 0,
    reason: reason === undefined ? (typeof rawCoverage.reason === 'string' ? rawCoverage.reason : null) : reason,
    note: typeof rawCoverage.note === 'string' && rawCoverage.note !== '' ? rawCoverage.note : COVERAGE_NOTE,
    ...extra,
  })
  if (coverageUnknown()) {
    return {
      generatedAt,
      windowDays,
      coverage: buildCoverage('unknown', typeof rawCoverage.reason === 'string' && rawCoverage.reason !== '' ? rawCoverage.reason : '会话查询服务不可用或会话事件读取异常'),
      bySkillName: {},
      unknownNameCalls: [],
    }
  }
  const cutoffMs = nowMs - windowDays * MS_PER_DAY
  const bySkillName = {}
  const entryOf = (name) => {
    if (!Object.hasOwn(bySkillName, name)) {
      bySkillName[name] = {
        name,
        modelAttempts: 0,
        modelSucceeded: 0,
        modelFailed: 0,
        modelNotInvocableFailed: 0,
        modelOutcomeUnknown: 0,
        manualInvocations: 0,
        lastAttemptAt: null,
        lastSuccessAt: null,
        lastManualAt: null,
        lastUsedAt: null,
        attribution: 'name-level',
      }
    }
    return bySkillName[name]
  }
  const bumpTime = (entry, key, ms) => {
    if (typeof ms !== 'number' || !Number.isFinite(ms)) return
    if (entry[key] === null || Date.parse(entry[key]) < ms) entry[key] = isoOf(ms)
    if (entry.lastUsedAt === null || Date.parse(entry.lastUsedAt) < ms) entry.lastUsedAt = isoOf(ms)
  }
  const unknownMap = new Map()
  const bumpUnknown = (name, eventMs) => {
    const row = unknownMap.get(name) ?? { name, attempts: 0, lastAttemptAt: null }
    row.attempts += 1
    if (row.lastAttemptAt === null || Date.parse(row.lastAttemptAt) < eventMs) {
      row.lastAttemptAt = isoOf(eventMs)
    }
    unknownMap.set(name, row)
  }
  const pending = new Map()
  const seenCallKeys = new Set()
  const seenPtcIds = new Set()
  const scopedKey = (event, id) => (event.sessionIndex ?? 0) + ':' + id
  for (const event of options.events) {
    if (!isRecord(event)) continue
    const type = firstText(event.type, event.kind)
    if (type === '') continue
    const data = isRecord(event.data) ? event.data : {}
    const eventMs = timeMsOf(event.time ?? event.at ?? event.timestamp ?? data.time)
    if (typeof eventMs !== 'number' || !Number.isFinite(eventMs) || eventMs < cutoffMs) continue
    if (type === 'tool/call' || type === 'tool_call' || type === 'toolCall') {
      const tool = firstText(data.name, data.tool, data.toolName, event.tool)
      if (tool !== 'skill') continue
      const skillName = validKebabName(data.skillName) || skillNameFromArguments(data.arguments ?? data.args ?? data.input)
      if (skillName === '') continue
      const callId = firstText(data.callId, data.toolCallId, event.callId, event.toolCallId)
      const dedupeKey = callId === '' ? '' : scopedKey(event, callId)
      if (dedupeKey !== '' && seenCallKeys.has(dedupeKey)) continue
      if (dedupeKey !== '') seenCallKeys.add(dedupeKey)
      if (!known.has(skillName)) {
        bumpUnknown(skillName, eventMs)
        continue
      }
      const entry = entryOf(skillName)
      entry.modelAttempts += 1
      bumpTime(entry, 'lastAttemptAt', eventMs)
      if (callId === '') entry.modelOutcomeUnknown += 1
      else {
        const pendingKey = scopedKey(event, callId)
        if (!pending.has(pendingKey)) pending.set(pendingKey, { kind: 'model', name: skillName, resolved: false })
      }
      continue
    }
    if (type === 'tool/ptc-dispatch') {
      const tool = firstText(data.name, data.tool, data.toolName, event.tool)
      if (tool !== 'skill') continue
      const skillName =
        validKebabName(data.skillName) || skillNameFromArguments(data.arguments ?? data.args ?? data.input)
      if (skillName === '') continue
      const callId = firstText(data.callId, data.toolCallId, event.callId)
      const subCallId = firstText(data.subCallId, event.subCallId)
      const dedupeId = subCallId !== '' ? subCallId : callId
      const dedupeKey = dedupeId === '' ? '' : scopedKey(event, dedupeId)
      if (dedupeKey !== '' && seenPtcIds.has(dedupeKey)) continue
      if (dedupeKey !== '') seenPtcIds.add(dedupeKey)
      if (!known.has(skillName)) {
        bumpUnknown(skillName, eventMs)
        continue
      }
      const entry = entryOf(skillName)
      entry.modelAttempts += 1
      bumpTime(entry, 'lastAttemptAt', eventMs)
      if (subCallId === '' && callId === '') {
        entry.modelOutcomeUnknown += 1
      } else {
        const record = { kind: 'ptc', name: skillName, resolved: false }
        if (subCallId !== '') pending.set(scopedKey(event, subCallId), record)
        if (callId !== '') pending.set(scopedKey(event, callId), record)
      }
      continue
    }
    if (
      type === 'tool/result' ||
      type === 'tool_result' ||
      type === 'toolResult' ||
      type === 'tool/error' ||
      type === 'tool_error' ||
      type === 'toolError'
    ) {
      const info = readErrorInfo(data)
      const subCallId = firstText(data.subCallId, event.subCallId)
      const callId = firstText(data.callId, data.toolCallId, event.callId, event.toolCallId, info.messageCallId)
      let record
      for (const id of [subCallId, callId]) {
        if (id === '') continue
        const candidate = pending.get(scopedKey(event, id))
        if (candidate !== undefined && candidate.resolved !== true) {
          record = candidate
          break
        }
      }
      if (record === undefined) continue
      record.resolved = true
      const entry = entryOf(record.name)
      const isError = info.isError || type === 'tool/error' || type === 'tool_error' || type === 'toolError'
      if (isError) {
        entry.modelFailed += 1
        if (info.structuredCode === 'SKILL_NOT_MODEL_INVOCABLE') entry.modelNotInvocableFailed += 1
        bumpTime(entry, 'lastAttemptAt', eventMs)
      } else {
        entry.modelSucceeded += 1
        bumpTime(entry, 'lastSuccessAt', eventMs)
      }
      continue
    }
    if (type === 'user/message' || type === 'user_message' || type === 'userMessage') {
      const name = readSkillInvocationName(data)
      if (name === '') continue
      if (!known.has(name)) {
        bumpUnknown(name, eventMs)
        continue
      }
      const entry = entryOf(name)
      entry.manualInvocations += 1
      bumpTime(entry, 'lastManualAt', eventMs)
      continue
    }
  }
  for (const record of new Set(pending.values())) {
    if (record.resolved === true) continue
    const entry = entryOf(record.name)
    entry.modelOutcomeUnknown += 1
  }
  const unknownNameCalls = [...unknownMap.values()]
    .sort((left, right) => right.attempts - left.attempts || left.name.localeCompare(right.name))
    .slice(0, MAX_UNKNOWN_NAMES)
  const partial = rawCoverage.truncated === true || rawCoverage.status === 'partial'
  const status = partial ? 'partial' : 'complete'
  return {
    generatedAt,
    windowDays,
    coverage: buildCoverage(status, partial ? (typeof rawCoverage.reason === 'string' && rawCoverage.reason !== '' ? rawCoverage.reason : '命中会话或事件上限，统计不完整') : null),
    bySkillName,
    unknownNameCalls,
  }
}
