import test from 'node:test'
import assert from 'node:assert/strict'
import { buildBudgetDiagnostics, buildDiagnostics, buildShadowChains } from '../lib/diagnostics.js'

function makeRow(overrides = {}) {
  const description = overrides.description ?? '普通描述'
  const originalChars = overrides.originalChars ?? description.replace(/\s+/g, ' ').trim().length
  return {
    id: overrides.id ?? 'user-dsh::demo',
    name: overrides.name ?? 'demo',
    source: overrides.source ?? 'user-dsh',
    sourceLabel: overrides.sourceLabel ?? '全局技能 (~/.dsh/skills)',
    status: overrides.status ?? 'resident',
    rank: overrides.rank ?? 400,
    path: overrides.path === undefined ? '/skills/demo/SKILL.md' : overrides.path,
    fileSha256: overrides.fileSha256 === undefined ? 'a'.repeat(64) : overrides.fileSha256,
    shadowed: overrides.shadowed ?? false,
    modelInvocable: overrides.modelInvocable ?? true,
    canToggle: overrides.canToggle ?? true,
    description,
    ...overrides,
    footprint: {
      residentTokens: 20,
      potentialResidentTokens: 20,
      descriptionOriginalChars: originalChars,
      descriptionTruncated: originalChars > 500,
      ...(overrides.footprint ?? {}),
    },
  }
}

test('buildBudgetDiagnostics computes resident totals and top 5 shares without wrapper', () => {
  const rows = [
    makeRow({ id: 'r1', name: 'a', footprint: { residentTokens: 100 } }),
    makeRow({ id: 'r2', name: 'b', footprint: { residentTokens: 50 } }),
    makeRow({ id: 'r3', name: 'c', footprint: { residentTokens: 20 } }),
    makeRow({ id: 'r4', name: 'd', footprint: { residentTokens: 10 } }),
    makeRow({ id: 'r5', name: 'e', footprint: { residentTokens: 5 } }),
    makeRow({ id: 'r6', name: 'f', footprint: { residentTokens: 5 } }),
    makeRow({ id: 'r0', name: 'zero', footprint: { residentTokens: 0 } }),
    makeRow({ id: 'sleep', name: 'sleep', modelInvocable: false, status: 'hibernated', footprint: { residentTokens: 999 } }),
    makeRow({ id: 'shadow', name: 'shadow', shadowed: true, status: 'shadowed', footprint: { residentTokens: 999 } }),
  ]
  const budget = buildBudgetDiagnostics(rows, {})
  assert.equal(budget.totalResidentLineTokens, 190)
  assert.deepEqual(budget.topResident.map((item) => item.id), ['r1', 'r2', 'r3', 'r4', 'r5'])
  assert.equal(budget.topResident[0].sharePercent, 52.6)
  // Tie on 5 tokens -> name asc ('e' before 'f').
  assert.equal(budget.topResident[4].name, 'e')
  assert.equal(budget.topResidentSharePercent, 97.4)

  const empty = buildBudgetDiagnostics([], {})
  assert.equal(empty.totalResidentLineTokens, 0)
  assert.deepEqual(empty.topResident, [])
  assert.equal(empty.topResidentSharePercent, 0)

  const smallTotal = buildBudgetDiagnostics([makeRow({ footprint: { residentTokens: 30 } })], {})
  assert.equal(smallTotal.topResidentSharePercent, 100)
})

test('buildBudgetDiagnostics extracts lost trigger clauses after char 497 with caps and sorting', () => {
  const prefix = '功能说明'.repeat(125) // 500 chars exactly (last 3 replaced by '...')
  const lostWithTriggers = prefix + '。Use when creating a page。用于生成月度报表。当用户需要导出时。触发词第四条不应保留'
  const rows = [
    makeRow({ id: 'user-dsh::high-loss', name: 'high-loss', description: lostWithTriggers }),
    makeRow({ id: 'user-dsh::high-small', name: 'high-small', description: prefix + '。用于小尾巴' }),
    makeRow({ id: 'user-dsh::medium', name: 'medium', description: prefix + '。普通补充说明记录更多背景细节。'.repeat(3) }),
    makeRow({ id: 'user-dsh::ok', name: 'ok', description: '短描述'.repeat(10) }),
    makeRow({ id: 'user-dsh::shadow-trunc', name: 'shadow-trunc', shadowed: true, status: 'shadowed', description: lostWithTriggers }),
    makeRow({ id: 'user-dsh::sleep-trunc', name: 'sleep-trunc', modelInvocable: false, status: 'hibernated', description: lostWithTriggers }),
  ]
  const budget = buildBudgetDiagnostics(rows, {})
  assert.equal(budget.truncationRisks.length, 3)
  assert.deepEqual(budget.truncationRisks.map((item) => item.id), [
    'user-dsh::high-loss',
    'user-dsh::high-small',
    'user-dsh::medium',
  ])

  const top = budget.truncationRisks[0]
  assert.equal(top.triggerLost, true)
  assert.equal(top.severity, 'high')
  assert.equal(top.originalChars, lostWithTriggers.length)
  assert.equal(top.lostChars, lostWithTriggers.length - 497)
  assert.equal(top.lostTriggerClauses.length, 3)
  for (const clause of top.lostTriggerClauses) assert.ok(clause.length <= 90)
  assert.ok(top.lostTriggerClauses.some((clause) => clause.includes('Use when creating a page')))

  const medium = budget.truncationRisks.find((item) => item.id === 'user-dsh::medium')
  assert.equal(medium.triggerLost, false)
  assert.equal(medium.severity, 'medium')
  assert.deepEqual(medium.lostTriggerClauses, [])
})

test('buildBudgetDiagnostics nearLimitSkills filters >=420 chars, non-truncated and sorts by remainingChars asc', () => {
  const rows = [
    makeRow({ id: 'near-25', name: 'b', description: '甲'.repeat(475) }),
    makeRow({ id: 'near-80', name: 'a', description: '甲'.repeat(420) }),
    makeRow({ id: 'near-30', name: 'z', description: '甲'.repeat(470) }),
    makeRow({ id: 'too-small', name: 'c', description: '甲'.repeat(419) }),
    makeRow({ id: 'truncated', name: 'd', description: '甲'.repeat(520) }),
    makeRow({ id: 'sleep-near', name: 'e', modelInvocable: false, status: 'hibernated', description: '甲'.repeat(490) }),
  ]
  const budget = buildBudgetDiagnostics(rows, {})
  assert.deepEqual(budget.nearLimitSkills.map((item) => item.id), ['near-25', 'near-30', 'near-80'])
  assert.deepEqual(budget.nearLimitSkills.map((item) => item.remainingChars), [25, 30, 80])
  assert.equal(budget.nearLimitSkills[0].originalChars, 475)
})

test('buildShadowChains builds winner/losers, strict null hash comparison and allSameContent tri-state', () => {
  const rows = [
    makeRow({ id: 'project-dsh::code-review', name: 'code-review', source: 'project-dsh', sourceLabel: '项目技能 (.dsh/skills)', rank: 100, shadowed: false, footprint: { residentTokens: 86 } }),
    makeRow({ id: 'user-agents::code-review', name: 'code-review', source: 'user-agents', sourceLabel: '全局技能 (~/.agents/skills)', rank: 500, shadowed: true, fileSha256: null, footprint: { potentialResidentTokens: 86 } }),
    makeRow({ id: 'user-dsh::code-review', name: 'code-review', source: 'user-dsh', sourceLabel: '全局技能 (~/.dsh/skills)', rank: 400, shadowed: true, fileSha256: 'a'.repeat(64), footprint: { potentialResidentTokens: 86 } }),
    // Mixed null + true -> allSameContent null.
    makeRow({ id: 'project-dsh::same-mix', name: 'same-mix', rank: 100, shadowed: false, fileSha256: 'b'.repeat(64) }),
    makeRow({ id: 'user-dsh::same-mix', name: 'same-mix', rank: 400, shadowed: true, fileSha256: 'b'.repeat(64) }),
    makeRow({ id: 'user-agents::same-mix', name: 'same-mix', rank: 500, shadowed: true, fileSha256: null }),
    // One false -> allSameContent false.
    makeRow({ id: 'project-dsh::diff', name: 'diff', rank: 100, shadowed: false, fileSha256: 'c'.repeat(64) }),
    makeRow({ id: 'user-dsh::diff', name: 'diff', rank: 400, shadowed: true, fileSha256: 'd'.repeat(64) }),
    // No shadowed member -> not a chain.
    makeRow({ id: 'a::solo', name: 'solo', shadowed: false }),
    makeRow({ id: 'b::solo', name: 'solo', shadowed: false }),
    // All shadowed (rare missing winner) -> skipped.
    makeRow({ id: 'a::orphan', name: 'orphan', shadowed: true }),
    makeRow({ id: 'b::orphan', name: 'orphan', shadowed: true }),
  ]
  const chains = buildShadowChains(rows)
  assert.deepEqual(chains.map((chain) => chain.name), ['code-review', 'same-mix', 'diff'])

  const codeReview = chains[0]
  assert.equal(codeReview.winner.id, 'project-dsh::code-review')
  assert.equal(codeReview.winner.residentTokens, 86)
  assert.equal(codeReview.winner.canToggle, true)
  assert.deepEqual(codeReview.losers.map((loser) => loser.id), ['user-dsh::code-review', 'user-agents::code-review'])
  assert.equal(codeReview.losers[0].sameContentAsWinner, true)
  assert.equal(codeReview.losers[1].sameContentAsWinner, null)
  assert.equal(codeReview.losers[0].potentialResidentTokens, 86)
  assert.equal(codeReview.allSameContent, null)
  assert.ok(codeReview.explanation.includes('无法比对'))
  assert.ok(codeReview.explanation.includes('rank 100'))
  assert.ok(codeReview.explanation.includes('rank 400'))

  assert.equal(chains[1].allSameContent, null)
  assert.equal(chains[2].allSameContent, false)
  assert.equal(chains[2].losers[0].sameContentAsWinner, false)
  assert.ok(chains[2].explanation.includes('内容不同'))

  // Winner hash missing -> strict null even when loser has hash.
  const missingWinnerHash = buildShadowChains([
    makeRow({ id: 'p::x', name: 'x', rank: 100, shadowed: false, fileSha256: null }),
    makeRow({ id: 'u::x', name: 'x', rank: 400, shadowed: true, fileSha256: 'a'.repeat(64) }),
  ])
  assert.equal(missingWinnerHash[0].losers[0].sameContentAsWinner, null)
  assert.equal(missingWinnerHash[0].allSameContent, null)

  // Chain sort: more losers first, then name asc.
  const sorted = buildShadowChains(rows)
  assert.ok(sorted[0].losers.length >= sorted[sorted.length - 1].losers.length)
})

test('buildDiagnostics aggregates summary counts and empty inputs cleanly', () => {
  const empty = buildDiagnostics([], {})
  assert.deepEqual(empty.summary, {
    overlapGroupCount: 0,
    overlapSkillCount: 0,
    overlapSavableTokens: 0,
    truncationRiskCount: 0,
    triggerLostCount: 0,
    nearLimitCount: 0,
    shadowChainCount: 0,
    totalDiagnosticCount: 0,
  })
  assert.deepEqual(empty.overlapGroups, [])
  assert.equal(empty.overlapTruncated, false)
  assert.deepEqual(empty.overlapSkillIds, [])

  const rows = [
    makeRow({ id: 'p::ui', name: 'ui-plugin', canToggle: false, status: 'readonly', description: '前端界面设计与组件库页面布局规范。用于网页界面设计。' }),
    makeRow({ id: 'u::ui', name: 'ui-local', canToggle: true, residentTokens: 200, description: '前端界面设计与组件库页面布局。', footprint: { residentTokens: 200, descriptionOriginalChars: 450 } }),
    makeRow({ id: 'u::trunc', name: 'trunc', description: '甲'.repeat(500) + '。用于导出报告' }),
    makeRow({ id: 'p::cr', name: 'cr', rank: 100, shadowed: false }),
    makeRow({ id: 'u::cr', name: 'cr', rank: 400, shadowed: true, status: 'shadowed' }),
  ]
  const diag = buildDiagnostics(rows, { writableResidentTokens: 400 })
  assert.equal(diag.summary.overlapGroupCount, diag.overlapGroups.length)
  assert.equal(diag.summary.overlapSkillCount, diag.overlapSkillIds.length)
  assert.ok(diag.summary.overlapSavableTokens <= 400)
  assert.equal(diag.summary.truncationRiskCount, 1)
  assert.equal(diag.summary.triggerLostCount, 1)
  assert.equal(diag.summary.nearLimitCount, 1)
  assert.equal(diag.summary.shadowChainCount, 1)
  assert.equal(
    diag.summary.totalDiagnosticCount,
    diag.summary.overlapGroupCount + diag.summary.truncationRiskCount + diag.summary.shadowChainCount,
  )
})

test('P1-j aligns cutPos=497 and rolls back to include a trigger sentence spanning chars 485-520', () => {
  const prefix = '基础说明文本'.repeat(81).slice(0, 484) + '。' // 485 chars, sentence delimiter at index 484
  const triggerSentence = '当用户需要导出季度财务报表时自动生成汇总附件并发送邮件通知'
  const description = prefix + triggerSentence + '后续补充内容'
  const row = makeRow({ id: 'user-dsh::cut-485', name: 'cut-485', description })

  const budget = buildBudgetDiagnostics([row], {})
  assert.equal(budget.truncationRisks.length, 1)
  const risk = budget.truncationRisks[0]
  assert.equal(risk.triggerLost, true)
  assert.equal(risk.severity, 'high')
  assert.equal(risk.lostChars, description.length - 497)
  assert.ok(risk.lostTriggerClauses[0].startsWith('当用户需要导出季度财务报表时'))

  // English trigger starting at char 488: old slice(500) would miss 'Use when', 497 rollback keeps it.
  const enPrefix = 'background details without keywords '.repeat(14).slice(0, 487) + '。'
  const enRow = makeRow({
    id: 'user-dsh::cut-488-en',
    name: 'cut-488-en',
    description: enPrefix + 'Use when exporting quarterly finance statements to archive. More notes.',
  })
  const enRisk = buildBudgetDiagnostics([enRow], {}).truncationRisks[0]
  assert.equal(enRisk.triggerLost, true)
  assert.ok(enRisk.lostTriggerClauses[0].startsWith('Use when exporting'))
})

test('P1-j excludes trigger sentences fully retained before char 497 and honors delimiters and 60-char cap', () => {
  // Complete trigger sentence before 497, non-trigger tail crossing 497.
  const earlyTrigger = '前缀说明。用于生成月报。'
  const tail = '普通补充背景说明文字继续记录日常事务信息。'.repeat(30)
  const fullyRetained = makeRow({
    id: 'user-dsh::fully-retained',
    name: 'fully-retained',
    description: earlyTrigger + tail,
  })
  const retainedRisk = buildBudgetDiagnostics([fullyRetained], {}).truncationRisks[0]
  assert.equal(retainedRisk.triggerLost, false)
  assert.deepEqual(retainedRisk.lostTriggerClauses, [])

  // Trigger sentence content ends exactly at exclusive index 497 (only its '。' is replaced by '...') -> kept.
  const endsAtCut = makeRow({
    id: 'user-dsh::ends-at-cut',
    name: 'ends-at-cut',
    description: '说明。'.padEnd(493, '字') + '用于导出。' + '后续普通补充文字继续延伸内容',
  })
  assert.equal(endsAtCut.description.slice(0, 497).endsWith('用于导出'), true)
  assert.equal(buildBudgetDiagnostics([endsAtCut], {}).truncationRisks[0].triggerLost, false)

  // English period before whitespace is a rollback delimiter: earlier English trigger sentence is excluded.
  const englishBoundary = makeRow({
    id: 'user-dsh::en-boundary',
    name: 'en-boundary',
    description: 'plain notes '.repeat(38) + 'Use when testing. ' + 'extra filler words '.repeat(4),
  })
  const enRisk = buildBudgetDiagnostics([englishBoundary], {}).truncationRisks[0]
  assert.equal(enRisk.triggerLost, false)
  assert.deepEqual(enRisk.lostTriggerClauses, [])

  // Same English boundary, but a later trigger sentence crosses 497 -> reported without the retained sentence.
  const enCrossing = makeRow({
    id: 'user-dsh::en-crossing',
    name: 'en-crossing',
    description: 'plain notes '.repeat(38) + 'Use when testing. ' + 'filler words. ' + 'Use when archiving invoices.',
  })
  const crossingRisk = buildBudgetDiagnostics([enCrossing], {}).truncationRisks[0]
  assert.equal(crossingRisk.triggerLost, true)
  assert.equal(crossingRisk.lostTriggerClauses.length, 1)
  assert.ok(crossingRisk.lostTriggerClauses[0].startsWith('Use when archiving'))

  // No delimiter within 60 chars: bounded rollback (<=60 chars) never scans the entire 497-char prefix.
  const noDelimiter = makeRow({
    id: 'user-dsh::no-delim',
    name: 'no-delim',
    description: '用于生成报表' + '长'.repeat(480) + '普通收尾说明文字继续向后延伸的内容',
  })
  const ndRisk = buildBudgetDiagnostics([noDelimiter], {}).truncationRisks[0]
  assert.equal(ndRisk.triggerLost, false)

  // Newline-delimited multi-line description: trigger sentence fully retained before 497 is NOT flagged.
  const newlineRetained = makeRow({
    id: 'user-dsh::nl-retained',
    name: 'nl-retained',
    description: '甲'.repeat(440) + '\n当用户需要排查错误时使用\n' + '乙'.repeat(120),
  })
  const nlRisk = buildBudgetDiagnostics([newlineRetained], {}).truncationRisks[0]
  assert.equal(nlRisk.triggerLost, false)
  assert.deepEqual(nlRisk.lostTriggerClauses, [])
})
