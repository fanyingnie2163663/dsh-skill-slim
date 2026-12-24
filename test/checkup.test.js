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

test('excludedByHost rows have status excluded, zero resident tokens and summary.excludedSkills count', () => {
  const resident = makeSkill({ id: 'user-dsh::resident', name: 'resident', description: 'Resident description.' })
  const excluded1 = makeSkill({
    id: 'user-dsh::ex-1',
    name: 'ex-1',
    excludedByHost: true,
    modelInvocable: true,
    description: 'Excluded description one.',
  })
  const excluded2 = makeSkill({
    id: 'user-dsh::ex-2',
    name: 'ex-2',
    excludedByHost: true,
    modelInvocable: false,
    description: 'Excluded description two.',
  })

  const baseline = buildCheckupReport({ skills: [resident], now: '2026-12-24T00:00:00.000Z' })
  const report = buildCheckupReport({
    skills: [resident, excluded1, excluded2],
    now: '2026-12-24T00:00:00.000Z',
  })

  assert.equal(report.summary.excludedSkills, 2)
  assert.equal(baseline.summary.excludedSkills, 0)
  assert.equal(report.summary.totalSkills, 3)
  assert.equal(report.summary.totalResidentTokens, baseline.summary.totalResidentTokens)
  assert.equal(report.summary.totalResidentChars, baseline.summary.totalResidentChars)

  for (const id of ['user-dsh::ex-1', 'user-dsh::ex-2']) {
    const row = report.skills.find((item) => item.id === id)
    assert.equal(row.status, 'excluded')
    assert.equal(row.excludedByHost, true)
    assert.equal(row.footprint.residentTokens, 0)
    assert.equal(row.footprint.residentChars, 0)
    assert.ok(row.footprint.potentialResidentTokens > 0)
  }
  const residentRow = report.skills.find((item) => item.id === 'user-dsh::resident')
  assert.equal(residentRow.status, 'resident')
  assert.ok(residentRow.footprint.residentTokens > 0)
})

test('buildCheckupReport exposes normalized top-level protection and ruleScan blocks', () => {
  const defaulted = buildCheckupReport({ skills: [], now: '2026-12-24T00:00:00.000Z' })
  assert.deepEqual(defaulted.protection, { available: false, corrupted: false, count: 0, error: null })
  assert.deepEqual(defaulted.ruleScan.scannedFiles, [])
  assert.deepEqual(defaulted.ruleScan.skipped, [])
  assert.equal(defaulted.ruleScan.incomplete, false)
  assert.equal(typeof defaulted.ruleScan.scopeLabel, 'string')

  const report = buildCheckupReport({
    skills: [],
    protection: { available: true, corrupted: false, count: 3.9, error: '' },
    ruleScan: {
      scannedFiles: ['AGENTS.md', ' AGENTS.md ', '', '~/.dsh/AGENTS.md', 42],
      skipped: [
        { path: 'sub/CLAUDE.md', reason: '超过 1 MiB 大小上限' },
        { path: '', reason: 'x' },
        { path: 'bad.md' },
      ],
      incomplete: true,
      scopeLabel: '',
    },
    now: '2026-12-24T00:00:00.000Z',
  })
  assert.deepEqual(report.protection, { available: true, corrupted: false, count: 3, error: null })
  assert.deepEqual(report.ruleScan.scannedFiles, ['AGENTS.md', '~/.dsh/AGENTS.md'])
  assert.deepEqual(report.ruleScan.skipped, [{ path: 'sub/CLAUDE.md', reason: '超过 1 MiB 大小上限' }])
  assert.equal(report.ruleScan.incomplete, true)
  assert.equal(report.ruleScan.scopeLabel, defaulted.ruleScan.scopeLabel)

  const corrupt = buildCheckupReport({
    skills: [],
    protection: { available: false, corrupted: true, count: -5, error: 'JSON 解析失败' },
    now: '2026-12-24T00:00:00.000Z',
  })
  assert.deepEqual(corrupt.protection, {
    available: false,
    corrupted: true,
    count: 0,
    error: 'JSON 解析失败',
  })
})

test('buildCheckupReport passes version through and defaults to null', () => {
  const report = buildCheckupReport({ skills: [], version: ' 0.3.0 ', now: '2026-12-24T00:00:00.000Z' })
  assert.equal(report.version, '0.3.0')
  assert.equal(buildCheckupReport({ skills: [], now: '2026-12-24T00:00:00.000Z' }).version, null)
  assert.equal(buildCheckupReport({ skills: [], version: '   ' }).version, null)
  assert.equal(buildCheckupReport({ skills: [], version: 42 }).version, null)
})

test('buildSkillRow marks official builtin and plugin skills and emits triggerScenario', () => {
  const builtin = buildSkillRow(
    makeSkill({
      id: 'bundled::office',
      name: 'office',
      source: 'bundled',
      sourceLabel: '官方内置技能',
      sourceGroup: 'builtin',
      canToggle: false,
      readOnlyReason: 'bundled',
      path: 'C:/resources/app.asar/skills/office/SKILL.md',
    }),
  )
  assert.equal(builtin.isOfficial, true)
  assert.equal(builtin.officialKind, 'builtin')
  assert.ok(builtin.triggerScenario.includes('DSH 官方内置技能'))
  assert.ok(builtin.triggerScenario.includes('/office'))

  const asarOnly = buildSkillRow(
    makeSkill({ name: 'preset', path: '/bundled/app.asar/skills/preset/SKILL.md', canToggle: false, readOnlyReason: null }),
  )
  assert.equal(asarOnly.isOfficial, true)
  assert.equal(asarOnly.officialKind, 'builtin')

  const officialPlugin = buildSkillRow(
    makeSkill({
      id: 'plugin::doc',
      name: 'doc',
      source: 'plugin',
      sourceLabel: '官方插件技能（@deepseek-ai/dsh-doc）',
      sourceGroup: 'plugin',
      provider: '@deepseek-ai/dsh-doc',
      ownerPlugin: '@deepseek-ai/dsh-doc',
      path: '/node_modules/@deepseek-ai/dsh-doc/SKILL.md',
      canToggle: false,
      readOnlyReason: 'plugin-provided',
    }),
  )
  assert.equal(officialPlugin.isOfficial, true)
  assert.equal(officialPlugin.officialKind, 'plugin')
  assert.ok(officialPlugin.triggerScenario.includes('官方插件（@deepseek-ai/dsh-doc）附带技能'))

  const providerOfficial = buildSkillRow(
    makeSkill({
      name: 'provider-official',
      source: 'plugin',
      provider: ' @DeepSeek-AI/dsh-extra ',
      ownerPlugin: null,
      canToggle: false,
      readOnlyReason: 'plugin-provided',
    }),
  )
  assert.equal(providerOfficial.isOfficial, true)
  assert.equal(providerOfficial.officialKind, 'plugin')
  assert.ok(providerOfficial.triggerScenario.includes('@DeepSeek-AI/dsh-extra'))

  const thirdPlugin = buildSkillRow(
    makeSkill({
      id: 'plugin::third',
      name: 'third',
      source: 'plugin',
      sourceLabel: '插件附带技能（superpowers-dsh）',
      sourceGroup: 'plugin',
      provider: 'superpowers-dsh',
      ownerPlugin: 'superpowers-dsh',
      canToggle: false,
      readOnlyReason: 'plugin-provided',
    }),
  )
  assert.equal(thirdPlugin.isOfficial, false)
  assert.equal(thirdPlugin.officialKind, null)
  assert.ok(thirdPlugin.triggerScenario.includes('插件（superpowers-dsh）附带技能'))

  const local = buildSkillRow(
    makeSkill({
      ruleRefs: [{ kind: 'slash', confidence: 'high', scope: 'global', displayPath: '~/.dsh/AGENTS.md', line: 4 }],
    }),
  )
  assert.equal(local.isOfficial, false)
  assert.equal(local.officialKind, null)
  assert.ok(local.triggerScenario.includes('本地常驻'))
  assert.ok(local.triggerScenario.includes('已被官方规则文件引用（1 处）'))
})

test('buildSkillRow exposes normalized ruleRefs, ageDays and protected fields', () => {
  const refs = [
    { kind: 'slash', confidence: 'high', scope: 'global', displayPath: '~/.dsh/AGENTS.md', line: 4 },
    { kind: 'path', confidence: 'high', scope: 'current-workspace', displayPath: 'AGENTS.md', line: '9' },
    { kind: 'weird', confidence: 'high', scope: 'global', displayPath: 'a.md', line: 1 },
    { kind: 'name', confidence: 'low', scope: 'global', displayPath: 'a.md', line: 1 },
    { kind: 'name', confidence: 'weak', scope: 'other', displayPath: 'a.md', line: 1 },
    { kind: 'name', confidence: 'weak', scope: 'global', displayPath: '', line: 1 },
    { kind: 'name', confidence: 'weak', scope: 'global', displayPath: 'a.md', line: 0 },
    null,
    ...Array.from({ length: 25 }, (_, i) => ({
      kind: 'name',
      confidence: 'weak',
      scope: 'global',
      displayPath: 'AGENTS.md',
      line: i + 10,
    })),
  ]
  const row = buildSkillRow(makeSkill({ ruleRefs: refs, ageDays: 12.8, protected: true }))
  assert.deepEqual(row.ruleRefs[0], {
    kind: 'slash',
    confidence: 'high',
    scope: 'global',
    displayPath: '~/.dsh/AGENTS.md',
    line: 4,
  })
  assert.equal(row.ruleRefs.some((ref) => ref.displayPath === 'AGENTS.md' && ref.line === 9), false)
  assert.equal(row.ruleRefs.length, 20)
  for (const ref of row.ruleRefs) {
    assert.deepEqual(Object.keys(ref).sort(), ['confidence', 'displayPath', 'kind', 'line', 'scope'])
  }
  assert.equal(row.ageDays, 12)
  assert.equal(row.protected, true)

  const defaults = buildSkillRow(makeSkill({ ageDays: -1, ruleRefs: 'bad', protected: false }))
  assert.equal(defaults.ageDays, null)
  assert.deepEqual(defaults.ruleRefs, [])
  assert.equal(defaults.protected, false)
  assert.equal(buildSkillRow(makeSkill({})).protected, false)
  assert.equal(buildSkillRow(makeSkill({ ageDays: Number.NaN })).ageDays, null)
})
