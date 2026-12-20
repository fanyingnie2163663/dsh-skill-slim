import test from 'node:test'
import assert from 'node:assert/strict'
import {
  analyzeSkill,
  buildStructure,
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
