import test from 'node:test'
import assert from 'node:assert/strict'
import {
  analyzeSkill,
  buildStructure,
  buildTriggerScenario,
  extractHeadings,
  extractTriggerHints,
  normalizeWhitespace,
  summarizePurpose,
} from '../lib/analyzer.js'

test('normalizeWhitespace collapses every whitespace run', () => {
  assert.equal(normalizeWhitespace('  a\n\tb   c  '), 'a b c')
  assert.equal(normalizeWhitespace(null), '')
})

test('summarizePurpose keeps the first sentence or caps at 140 chars', () => {
  assert.equal(summarizePurpose('用于创建 Web UI。还会做更多。'), '用于创建 Web UI')
  assert.equal(summarizePurpose('A short purpose'), 'A short purpose')
  const long = summarizePurpose('x'.repeat(200))
  assert.equal(long.length, 140)
  assert.ok(long.endsWith('…'))
  assert.equal(summarizePurpose(''), '')
})

test('extractTriggerHints uses whenToUse first and caps at three', () => {
  const hints = extractTriggerHints({
    name: 'ui-ux-pro-max',
    description: 'Use when building a design system. Also for charts.',
    whenToUse: '当需要改版页面时；需要设计系统时；需要图表规范时',
    userInvocable: true,
  })
  assert.equal(hints.length, 3)
  assert.equal(hints[0], '当需要改版页面时')
  assert.equal(hints[1], '需要设计系统时')
  assert.ok(hints.some((hint) => hint.includes('ui-ux-pro-max') || hint.includes('design system') || hint.includes('图表')))
})

test('extractTriggerHints adds the manual slash hint when room remains', () => {
  const hints = extractTriggerHints({ name: 'demo-skill', description: 'Plain description.', userInvocable: true })
  assert.deepEqual(hints, ['手动输入 /demo-skill'])
  const noSlash = extractTriggerHints({ name: 'demo-skill', description: 'Plain.', userInvocable: false })
  assert.deepEqual(noSlash, [])
})

test('extractHeadings skips fenced code and keeps the first four unique headings', () => {
  const body = [
    '# Title',
    '## One',
    '```md',
    '## Not a heading',
    '```',
    '### Two',
    '## One',
    '## Three',
    '### Four',
    '## Five',
  ].join('\n')
  assert.deepEqual(extractHeadings(body), ['One', 'Two', 'Three', 'Four'])
  assert.deepEqual(extractHeadings(''), [])
})

test('buildStructure classifies scripts, references and assets', () => {
  const structure = buildStructure({
    layout: 'directory',
    bodyText: '## Intro\n### Detail',
    extraFiles: ['scripts/run.js', 'references/guide.md', 'assets/logo.png', 'notes.txt'],
  })
  assert.equal(structure.layout, 'directory')
  assert.equal(structure.hasScripts, true)
  assert.equal(structure.hasReferences, true)
  assert.equal(structure.hasAssets, true)
  assert.deepEqual(structure.headings, ['Intro', 'Detail'])

  const empty = buildStructure({ layout: 'flat-file' })
  assert.equal(empty.layout, 'flat-file')
  assert.equal(empty.hasScripts, false)
  assert.equal(empty.hasReferences, false)
  assert.equal(empty.hasAssets, false)
})

test('buildStructure never counts SKILL.md itself as a reference', () => {
  const structure = buildStructure({ layout: 'directory', extraFiles: ['SKILL.md'] })
  assert.equal(structure.hasReferences, false)
})

test('analyzeSkill produces the full static card and dedupes whenToUse', () => {
  const analyzed = analyzeSkill({
    name: 'demo-skill',
    description: '当需要演示时使用。',
    whenToUse: '当需要演示时使用。',
    bodyText: '## Usage\nStep one',
    layout: 'directory',
    extraFiles: ['scripts/a.js'],
    modelInvocable: true,
    userInvocable: true,
  })
  assert.equal(analyzed.purpose, '当需要演示时使用')
  assert.equal(analyzed.whenToUse, null)
  assert.ok(analyzed.triggerHints.length >= 1)
  assert.equal(analyzed.structure.hasScripts, true)
  assert.ok(analyzed.badges.includes('带脚本'))
})

test('buildTriggerScenario covers shadowed, excluded and official builtin branches', () => {
  const shadowed = buildTriggerScenario({ name: 'demo', shadowed: true, shadowedBy: 'user-dsh', ruleRefs: [{}] })
  assert.ok(shadowed.includes('遮蔽'))
  assert.ok(shadowed.includes('user-dsh'))
  assert.ok(shadowed.includes('不进入每轮目录'))
  assert.ok(shadowed.includes('不会被'))
  assert.equal(shadowed.includes('已被官方规则文件引用'), false)

  const excluded = buildTriggerScenario({ name: 'demo', excludedByHost: true, ruleRefs: [{}] })
  assert.ok(excluded.includes('excludedSkills'))
  assert.ok(excluded.includes('不进入每轮目录'))
  assert.ok(excluded.includes('常驻 0'))
  assert.equal(excluded.includes('已被官方规则文件引用'), false)

  const builtinBoth = buildTriggerScenario({
    name: 'demo',
    officialKind: 'builtin',
    source: 'bundled',
    modelInvocable: true,
    userInvocable: true,
  })
  assert.ok(builtinBoth.includes('DSH 官方内置技能'))
  assert.ok(builtinBoth.includes('模型可自动触发'))
  assert.ok(builtinBoth.includes('/demo'))

  const builtinModel = buildTriggerScenario({ name: 'demo', officialKind: 'builtin', modelInvocable: true, userInvocable: false })
  assert.ok(builtinModel.includes('仅模型自动触发'))
  assert.ok(builtinModel.includes('不提供 /demo'))

  const builtinUser = buildTriggerScenario({ name: 'demo', officialKind: 'builtin', modelInvocable: false, userInvocable: true })
  assert.ok(builtinUser.includes('仅支持 /demo 手动触发'))

  const builtinInternal = buildTriggerScenario({
    name: 'demo',
    officialKind: 'builtin',
    modelInvocable: false,
    userInvocable: false,
  })
  assert.ok(builtinInternal.includes('仅宿主内部调用'))
})

test('buildTriggerScenario covers runtime, virtual, plugin and local branches', () => {
  const runtime = buildTriggerScenario({ name: 'demo', source: 'runtime' })
  assert.ok(runtime.includes('宿主运行时技能'))
  assert.ok(runtime.includes('随当前模式注入'))
  assert.ok(runtime.includes('无本地可写文件'))
  assert.ok(runtime.includes('模型可自动触发'))

  const virtual = buildTriggerScenario({ name: 'demo', source: 'virtual', modelInvocable: true, userInvocable: false })
  assert.ok(virtual.includes('宿主虚拟技能'))
  assert.ok(virtual.includes('仅模型自动触发'))

  const officialPlugin = buildTriggerScenario({
    name: 'demo',
    source: 'plugin',
    readOnlyReason: 'plugin-provided',
    ownerPlugin: '@deepseek-ai/dsh-tools',
  })
  assert.ok(officialPlugin.includes('官方插件（@deepseek-ai/dsh-tools）附带技能'))
  assert.ok(officialPlugin.includes('停用对应插件可一并移除'))

  const thirdPlugin = buildTriggerScenario({
    name: 'demo',
    source: 'plugin',
    readOnlyReason: 'plugin-provided',
    ownerPlugin: 'superpowers-dsh',
    modelInvocable: false,
    userInvocable: true,
  })
  assert.ok(thirdPlugin.includes('插件（superpowers-dsh）附带技能'))
  assert.ok(thirdPlugin.includes('仅支持 /demo 手动触发'))

  const localBoth = buildTriggerScenario({ name: 'demo', source: 'user-dsh' })
  assert.ok(localBoth.includes('本地常驻'))
  assert.ok(localBoth.includes('模型可自动触发'))
  assert.ok(localBoth.includes('/demo'))

  const localModel = buildTriggerScenario({ name: 'demo', source: 'project-dsh', userInvocable: false })
  assert.ok(localModel.includes('本地常驻'))
  assert.ok(localModel.includes('不支持 /demo'))

  const localSleep = buildTriggerScenario({ name: 'demo', source: 'user-dsh', modelInvocable: false, userInvocable: true })
  assert.ok(localSleep.includes('已休眠'))
  assert.ok(localSleep.includes('/demo 手动唤起'))

  const localDead = buildTriggerScenario({ name: 'demo', source: 'custom', modelInvocable: false, userInvocable: false })
  assert.ok(localDead.includes('已休眠且不支持 /demo'))
  assert.ok(localDead.includes('恢复常驻前无法触发'))
})

test('buildTriggerScenario appends the official rule reference addendum', () => {
  const withRefs = buildTriggerScenario({
    name: 'demo',
    source: 'user-dsh',
    ruleRefs: [{}, {}],
  })
  assert.ok(
    withRefs.endsWith(' 已被官方规则文件引用（2 处），在对应范围内可能被规则显式引导触发。'),
  )
  const analyzed = analyzeSkill({ name: 'demo', description: 'Demo.', source: 'user-dsh', ruleRefs: [{}] })
  assert.equal(typeof analyzed.triggerScenario, 'string')
  assert.ok(analyzed.triggerScenario.includes('/demo'))
})

test('badges are capped at four and put read-only facts first', () => {
  const analyzed = analyzeSkill({
    name: 'plugin-skill',
    description: 'x'.repeat(600),
    bodyText: 'body',
    layout: 'directory',
    extraFiles: ['scripts/a.js', 'references/a.md', 'assets/a.png'],
    bodyTokens: 9000,
    modelInvocable: true,
    userInvocable: false,
    readOnlyReason: 'plugin-provided',
    descriptionTruncated: true,
  })
  assert.ok(analyzed.badges.length <= 4)
  assert.deepEqual(analyzed.badges.slice(0, 3), ['插件附带', '简介超 500 字会被截断', '正文偏大 (>4k tokens)'])
})
