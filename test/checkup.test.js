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

test('buildCheckupReport keeps legacy fields and backfills overlapGroupIds, triggerLostByTruncation and diagnostics', () => {
  const uiCatalog = '前端界面设计与组件库页面布局规范，涵盖设计系统与视觉设计。用于网页界面设计。'
  const triggerAfter500 = 'Use when creating or redesigning a web page for the user.'
  const report = buildCheckupReport({
    skills: [
      makeSkill({
        id: 'plugin::ui-anchor',
        name: 'ui-anchor',
        source: 'plugin',
        sourceLabel: '插件附带技能',
        sourceGroup: 'plugin',
        canToggle: false,
        readOnlyReason: 'plugin-provided',
        readOnlyMessage: '插件只读',
        description: uiCatalog,
      }),
      makeSkill({
        id: 'user-dsh::ui-local',
        name: 'ui-local',
        description: uiCatalog,
      }),
      makeSkill({
        id: 'user-dsh::trunc-lost',
        name: 'trunc-lost',
        description: '说明'.repeat(250) + '。' + triggerAfter500,
      }),
      makeSkill({
        id: 'user-dsh::trunc-safe',
        name: 'trunc-safe',
        description: 'Use when doing something early. ' + '甲'.repeat(490) + '。普通后续说明',
      }),
      makeSkill({
        id: 'user-dsh::shadow-trunc',
        name: 'shadow-trunc',
        shadowed: true,
        shadowedBy: 'project-dsh',
        description: '说明'.repeat(250) + '。' + triggerAfter500,
      }),
      makeSkill({
        id: 'project-dsh::code-review',
        name: 'code-review',
        source: 'project-dsh',
        sourceLabel: '项目技能 (.dsh/skills)',
        rank: 100,
        fileSha256: 'a'.repeat(64),
      }),
      makeSkill({
        id: 'user-dsh::code-review',
        name: 'code-review',
        source: 'user-dsh',
        rank: 400,
        shadowed: true,
        shadowedBy: 'project-dsh',
        fileSha256: 'b'.repeat(64),
      }),
    ],
    now: '2026-12-24T00:00:00.000Z',
  })

  for (const key of ['generatedAt', 'host', 'summary', 'roots', 'skills', 'latestSnapshot', 'warnings']) {
    assert.ok(key in report, `missing legacy key ${key}`)
  }
  assert.ok(report.diagnostics && typeof report.diagnostics === 'object')

  const anchorRow = report.skills.find((row) => row.id === 'plugin::ui-anchor')
  const localRow = report.skills.find((row) => row.id === 'user-dsh::ui-local')
  assert.ok(Array.isArray(anchorRow.overlapGroupIds))
  assert.ok(anchorRow.overlapGroupIds.length > 0)
  assert.deepEqual(localRow.overlapGroupIds, anchorRow.overlapGroupIds)
  assert.equal(anchorRow.triggerLostByTruncation, false)
  for (const groupId of anchorRow.overlapGroupIds) {
    const group = report.diagnostics.overlapGroups.find((item) => item.id === groupId)
    assert.ok(group)
    assert.equal(group.members.some((member) => member.id === anchorRow.id), true)
  }
  assert.ok(!groupIdsIncludeNonMember(report))

  const lostRow = report.skills.find((row) => row.id === 'user-dsh::trunc-lost')
  const safeRow = report.skills.find((row) => row.id === 'user-dsh::trunc-safe')
  const shadowTruncRow = report.skills.find((row) => row.id === 'user-dsh::shadow-trunc')
  assert.equal(lostRow.triggerLostByTruncation, true)
  assert.equal(safeRow.triggerLostByTruncation, false)
  assert.equal(shadowTruncRow.triggerLostByTruncation, false)
  assert.deepEqual(lostRow.overlapGroupIds, [])
  assert.equal(report.diagnostics.summary.triggerLostCount, 1)

  assert.equal(report.diagnostics.shadowChains.length, 1)
  const chain = report.diagnostics.shadowChains[0]
  assert.equal(chain.winner.id, 'project-dsh::code-review')
  assert.equal(chain.losers[0].sameContentAsWinner, false)
  assert.equal(chain.allSameContent, false)
  assert.ok(report.diagnostics.summary.overlapSavableTokens <= report.summary.writableResidentTokens)
})

function groupIdsIncludeNonMember(report) {
  for (const row of report.skills) {
    for (const groupId of row.overlapGroupIds) {
      const group = report.diagnostics.overlapGroups.find((item) => item.id === groupId)
      if (!group || !group.members.some((member) => member.id === row.id)) return true
    }
  }
  return false
}

test('buildCheckupReport clean workspace has zero diagnostics and empty row markers', () => {
  const report = buildCheckupReport({
    skills: [
      makeSkill({ id: 'a', name: 'alpha', description: '记录咖啡豆烘焙曲线。' }),
      makeSkill({ id: 'b', name: 'beta', description: '整理天文观测日志。' }),
    ],
    now: '2026-12-24T00:00:00.000Z',
  })
  assert.equal(report.diagnostics.summary.totalDiagnosticCount, 0)
  assert.equal(report.diagnostics.summary.overlapSavableTokens, 0)
  for (const row of report.skills) {
    assert.deepEqual(row.overlapGroupIds, [])
    assert.equal(row.triggerLostByTruncation, false)
  }
})
