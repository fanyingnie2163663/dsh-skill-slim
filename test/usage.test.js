import test from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeUsageEvent } from '../lib/host.js'
import { summarizeSkillUsage } from '../lib/usage.js'

const NOW = '2026-12-24T12:00:00.000Z'
const known = ['my-skill', 'other-skill']
const baseCoverage = { status: 'complete', truncated: false, sessionsScanned: 2, maxSessions: 300, eventsScanned: 10, maxTotalEvents: 300000, oldestSessionAt: null, windowCoveredDays: 20, reason: null }

test('usage: aggregates calls, results, not-invocable failures and manual invocations', () => {
  const events = [
    { type: 'tool/call', time: Date.parse('2026-12-24T10:00:00Z'), data: { name: 'skill', callId: 'c1', arguments: JSON.stringify({ name: 'my-skill' }) } },
    { type: 'tool/result', time: Date.parse('2026-12-24T10:00:01Z'), data: { callId: 'c1', isError: false } },
    { type: 'tool/call', time: Date.parse('2026-12-23T10:00:00Z'), data: { name: 'skill', callId: 'c2', arguments: JSON.stringify({ name: 'my-skill' }) } },
    { type: 'tool/result', time: Date.parse('2026-12-23T10:00:01Z'), data: { callId: 'c2', isError: true, error: { code: 'SKILL_NOT_MODEL_INVOCABLE' } } },
    { type: 'tool/call', time: Date.parse('2026-12-22T10:00:00Z'), data: { name: 'skill', callId: 'c3', arguments: JSON.stringify({ name: 'my-skill' }) } },
    { type: 'tool/call', time: Date.parse('2026-12-21T10:00:00Z'), data: { name: 'skill', callId: 'c4', arguments: JSON.stringify({ name: 'ghost-skill' }) } },
    { type: 'user/message', time: Date.parse('2026-12-22T09:00:00Z'), data: { source: { kind: 'skill-invocation', name: 'my-skill' } } },
    { type: 'user/message', time: Date.parse('2026-12-22T09:05:00Z'), data: { content: 'ignore me' } },
  ]
  const out = summarizeSkillUsage({ events, knownSkillNames: known, now: NOW, windowDays: 30, coverage: baseCoverage })
  const row = out.bySkillName['my-skill']
  assert.equal(row.modelAttempts, 3)
  assert.equal(row.modelSucceeded, 1)
  assert.equal(row.modelFailed, 1)
  assert.equal(row.modelNotInvocableFailed, 1)
  assert.equal(row.modelOutcomeUnknown, 1)
  assert.equal(row.manualInvocations, 1)
  assert.equal(row.attribution, 'name-level')
  assert.equal(row.lastAttemptAt, '2026-12-24T10:00:00.000Z')
  assert.equal(row.lastSuccessAt, '2026-12-24T10:00:01.000Z')
  assert.equal(row.lastManualAt, '2026-12-22T09:00:00.000Z')
  assert.deepEqual(out.unknownNameCalls, [{ name: 'ghost-skill', attempts: 1, lastAttemptAt: '2026-12-21T10:00:00.000Z' }])
  assert.equal(out.coverage.status, 'complete')
  assert.equal(out.windowDays, 30)
})

test('usage: PTC dispatch dedupes by subCallId, correlates subCallId results, and isolates sessions', () => {
  const t1 = Date.parse('2026-12-24T10:00:00Z')
  const t2 = Date.parse('2026-12-24T10:01:00Z')
  const events = [
    { type: 'tool/ptc-dispatch', sessionIndex: 0, time: t1, data: { name: 'skill', subCallId: 's1', arguments: JSON.stringify({ name: 'other-skill' }) } },
    { type: 'tool/ptc-dispatch', sessionIndex: 0, time: t1 + 100, data: { name: 'skill', subCallId: 's1', arguments: JSON.stringify({ name: 'other-skill' }) } },
    { type: 'tool/result', sessionIndex: 0, time: t1 + 500, data: { subCallId: 's1', isError: false } },
    // Second session reuses identical callId/subCallId — must not collide
    { type: 'tool/call', sessionIndex: 0, time: t2, data: { name: 'skill', callId: '1', arguments: JSON.stringify({ name: 'my-skill' }) } },
    { type: 'tool/result', sessionIndex: 0, time: t2 + 100, data: { callId: '1', isError: false } },
    { type: 'tool/call', sessionIndex: 1, time: t2 + 200, data: { name: 'skill', callId: '1', arguments: JSON.stringify({ name: 'my-skill' }) } },
    { type: 'tool/result', sessionIndex: 1, time: t2 + 300, data: { callId: '1', isError: true, error: { code: 'SKILL_NOT_MODEL_INVOCABLE' } } },
    // Timeless event must be skipped
    { type: 'tool/call', sessionIndex: 1, data: { name: 'skill', callId: 'no-time', arguments: JSON.stringify({ name: 'my-skill' }) } },
  ]
  const out = summarizeSkillUsage({ events, knownSkillNames: known, now: NOW, coverage: baseCoverage })
  assert.equal(out.bySkillName['other-skill'].modelAttempts, 1)
  assert.equal(out.bySkillName['other-skill'].modelSucceeded, 1)
  assert.equal(out.bySkillName['my-skill'].modelAttempts, 2)
  assert.equal(out.bySkillName['my-skill'].modelSucceeded, 1)
  assert.equal(out.bySkillName['my-skill'].modelFailed, 1)
  assert.equal(out.bySkillName['my-skill'].modelNotInvocableFailed, 1)
})

test('usage: content getters are never read (throwing getter proof)', () => {
  const poison = (obj) => {
    const target = { ...obj }
    Object.defineProperty(target, 'content', { enumerable: true, get() { throw new Error('content read forbidden') } })
    return target
  }
  const events = [
    { type: 'tool/call', time: Date.parse('2026-12-24T10:00:00Z'), data: poison({ name: 'skill', callId: 'p1', arguments: JSON.stringify({ name: 'my-skill' }) }) },
    { type: 'tool/result', time: Date.parse('2026-12-24T10:00:01Z'), data: poison({ callId: 'p1', isError: false, message: poison({ toolCallId: 'p1', isError: false }) }) },
    { type: 'user/message', time: Date.parse('2026-12-24T09:00:00Z'), data: poison({ source: { kind: 'skill-invocation', name: 'my-skill' } }) },
  ]
  const out = summarizeSkillUsage({ events, knownSkillNames: known, now: NOW, coverage: baseCoverage })
  assert.equal(out.bySkillName['my-skill'].modelAttempts, 1)
  assert.equal(out.bySkillName['my-skill'].modelSucceeded, 1)
  assert.equal(out.bySkillName['my-skill'].manualInvocations, 1)
})

test('usage: missing source or partial coverage degrades honestly', () => {
  const unknown = summarizeSkillUsage({ events: null, knownSkillNames: known, now: NOW, coverage: { status: 'unknown', unknown: true } })
  assert.equal(unknown.coverage.status, 'unknown')
  assert.equal(unknown.coverage.unknown, true)
  assert.deepEqual(unknown.bySkillName, {})
  assert.deepEqual(unknown.unknownNameCalls, [])
  const partial = summarizeSkillUsage({ events: [], knownSkillNames: known, now: NOW, coverage: { ...baseCoverage, truncated: true } })
  assert.equal(partial.coverage.status, 'partial')
  assert.equal(partial.coverage.truncated, true)
})

test('usage: oversized or non-kebab arguments are skipped', () => {
  const big = JSON.stringify({ name: 'my-skill', pad: 'x'.repeat(5000) })
  const events = [
    { type: 'tool/call', data: { name: 'skill', callId: 'b1', arguments: big } },
    { type: 'tool/call', data: { name: 'skill', callId: 'b2', arguments: JSON.stringify({ name: 'Bad Name' }) } },
  ]
  const out = summarizeSkillUsage({ events, knownSkillNames: known, now: NOW, coverage: baseCoverage })
  assert.equal(Object.keys(out.bySkillName).length, 0)
})

test('usage: sanitized event.tool + data.skillName calls are counted without leaking junk', () => {
  const nowMs = Date.parse(NOW)
  const events = [
    sanitizeUsageEvent({ type: 'tool/call', tool: 'skill', time: nowMs - 1000, data: { skillName: 'my-skill', callId: 'sc1' } }),
    sanitizeUsageEvent({ type: 'tool/call', tool: 'skill', time: nowMs - 2000, data: { skillName: '../not-a-skill', callId: 'sc2' } }),
  ].filter((event) => event !== null)
  const out = summarizeSkillUsage({ events, knownSkillNames: known, now: NOW, coverage: baseCoverage })
  assert.equal(out.bySkillName['my-skill'].modelAttempts, 1)
  assert.equal(out.unknownNameCalls.length, 0)
})
