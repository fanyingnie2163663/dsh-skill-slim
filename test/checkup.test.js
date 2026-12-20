import test from 'node:test'
import assert from 'node:assert/strict'
import { buildCheckupReport, buildSkillRow, sortSkillRows, statusOf } from '../lib/checkup.js'

function makeSkill(overrides = {}) {
  return {
    name: 'demo',
    description: 'A demo skill.',
    whenToUse: null,
    bodyText: '## Usage\nDo the thing.',
    bodyBytes: 24,
    bodyMeasured: true,
    source: 'user-dsh',
    sourceLabel: '全局技能 (~/.dsh/skills)',
    sourceGroup: 'user',
    rank: 400,
    provider: 'filesystem',
    ownerPlugin: null,
    path: '/skills/demo/SKILL.md',
    fileSha256: 'a'.repeat(64),
    layout: 'directory',
    modelInvocable: true,
    userInvocable: true,
    canToggle: true,
    readOnlyReason: null,
    readOnlyMessage: null,
    isSymlink: false,
    shadowed: false,
    shadowedBy: null,
    extraFiles: [],
    extraBytes: 0,
    extraFileCount: 0,
    id: 'user-dsh::demo',
    ...overrides,
  }
}

test('statusOf implements the four contract statuses', () => {
  assert.equal(statusOf({ shadowed: true, modelInvocable: true, canToggle: true }), 'shadowed')
  assert.equal(statusOf({ shadowed: false, modelInvocable: false, canToggle: true }), 'hibernated')
  assert.equal(statusOf({ shadowed: false, modelInvocable: true, canToggle: true }), 'resident')
  assert.equal(statusOf({ shadowed: false, modelInvocable: true, canToggle: false }), 'readonly')
})

test('buildSkillRow fills the report schema and footprint', () => {
  const row = buildSkillRow(makeSkill({ description: 'x'.repeat(600) }))
  assert.equal(row.status, 'resident')
  assert.equal(row.catalogDescription.length, 500)
  assert.equal(row.footprint.descriptionTruncated, true)
  assert.equal(row.footprint.bodyMeasured, true)
  assert.ok(row.footprint.residentTokens > 0)
  assert.ok(row.purpose.startsWith('xxx'))
  assert.equal(row.whenToUse, null)
  assert.ok(Array.isArray(row.badges))
  assert.ok(row.structure.headings.includes('Usage'))
  assert.equal(row.readOnlyReason, null)
})

test('buildSkillRow keeps an unmeasured plugin body honest', () => {
  const row = buildSkillRow(
    makeSkill({
      source: 'plugin',
      sourceLabel: '插件附带技能',
      sourceGroup: 'plugin',
      canToggle: false,
      readOnlyReason: 'plugin-provided',
      readOnlyMessage: '插件只读',
      bodyText: '',
      bodyBytes: 0,
      bodyMeasured: false,
      layout: 'virtual',
      path: null,
    }),
  )
  assert.equal(row.status, 'readonly')
  assert.equal(row.footprint.bodyChars, 0)
  assert.equal(row.footprint.bodyTokens, 0)
  assert.equal(row.footprint.bodyMeasured, false)
  assert.equal(row.readOnlyMessage, '插件只读')
})

test('sortSkillRows follows resident -> readonly -> hibernated -> shadowed', () => {
  const rows = [
    { name: 'shadow', status: 'shadowed', footprint: {} },
    { name: 'sleep', status: 'hibernated', footprint: { potentialResidentTokens: 50 } },
    { name: 'small', status: 'resident', footprint: { residentTokens: 10, bodyTokens: 100 } },
    { name: 'big', status: 'resident', footprint: { residentTokens: 30, bodyTokens: 50 } },
    { name: 'readonly', status: 'readonly', footprint: { residentTokens: 20 } },
  ]
  assert.deepEqual(
    sortSkillRows(rows).map((row) => row.name),
    ['big', 'small', 'readonly', 'sleep', 'shadow'],
  )
})

test('buildCheckupReport aggregates dual volumes, roots and host facts', () => {
  const report = buildCheckupReport({
    skills: [
      makeSkill({ id: 'user-dsh::resident', name: 'resident', description: 'Resident skill.' }),
      makeSkill({
        id: 'plugin::plugin',
        name: 'plugin',
        source: 'plugin',
        sourceLabel: '插件附带技能',
        sourceGroup: 'plugin',
        canToggle: false,
        readOnlyReason: 'plugin-provided',
        readOnlyMessage: '插件只读',
        modelInvocable: true,
      }),
      makeSkill({
        id: 'user-dsh::sleeping',
        name: 'sleeping',
        modelInvocable: false,
        description: 'Sleeping skill.',
      }),
      makeSkill({
        id: 'user-dsh::shadowed',
        name: 'shadowed',
        shadowed: true,
        shadowedBy: 'project-dsh',
        description: 'Shadowed skill.',
      }),
    ],
    roots: [{ source: 'user-dsh', label: '全局', path: '/skills', exists: true, writable: true, skillCount: 3 }],
    warnings: ['w1', 'w1', 'w2'],
    host: {
      profileName: 'desktop',
      dshHome: '/home/.dsh',
      workspaceRoot: '/work',
      sisterPlugin: { packageName: 'dsh-plugin-slim', installed: true, installCommand: 'dsh plugin --profile desktop add dsh-plugin-slim' },
    },
    registryAvailable: true,
    registryComplete: false,
    latestSnapshot: { id: 'snap-1', createdAt: '2026-12-08T15:00:00.000Z', count: 1, summary: '常驻休眠 resident' },
    now: new Date('2026-12-08T15:00:00.000Z'),
  })

  assert.equal(report.generatedAt, '2026-12-08T15:00:00.000Z')
  assert.equal(report.host.profileName, 'desktop')
  assert.equal(report.host.registryAvailable, true)
  assert.equal(report.host.registryComplete, false)
  assert.equal(report.host.sisterPlugin.installed, true)
  assert.equal(report.summary.totalSkills, 4)
  assert.equal(report.summary.activeResidentSkills, 2)
  assert.equal(report.summary.hibernatedSkills, 1)
  assert.equal(report.summary.shadowedSkills, 1)
  assert.equal(report.summary.writableSkills, 3)
  assert.ok(report.summary.savedResidentTokens > 0)
  assert.equal(report.latestSnapshot.summary, '常驻休眠 resident')
  assert.deepEqual(report.warnings, ['w1', 'w2'])
  assert.deepEqual(report.roots[0], {
    source: 'user-dsh',
    label: '全局',
    path: '/skills',
    exists: true,
    writable: true,
    skillCount: 3,
  })
  const statuses = report.skills.map((row) => row.status)
  assert.deepEqual(statuses, ['resident', 'readonly', 'hibernated', 'shadowed'])
  for (const row of report.skills) {
    assert.ok(row.footprint)
    assert.ok(Array.isArray(row.triggerHints))
    assert.ok(Array.isArray(row.badges))
  }
  const hibernatedRow = report.skills.find((row) => row.status === 'hibernated')
  const shadowedRow = report.skills.find((row) => row.status === 'shadowed')
  assert.equal(hibernatedRow.footprint.residentTokens, 0)
  assert.equal(hibernatedRow.footprint.residentChars, 0)
  assert.equal(shadowedRow.footprint.residentTokens, 0)
  assert.equal(shadowedRow.footprint.residentChars, 0)
  assert.ok(hibernatedRow.footprint.potentialResidentTokens > 0)
})
