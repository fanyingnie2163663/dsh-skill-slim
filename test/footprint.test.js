import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CATALOG_DESCRIPTION_MAX_LENGTH,
  CATALOG_WRAPPER_OVERHEAD_CHARS,
  estimateSkillFootprint,
  estimateTokensFromText,
  formatCatalogDescription,
  renderCatalogLine,
  sumSkillFootprints,
} from '../lib/footprint.js'

test('estimateTokensFromText uses the shared CJK/Latin ruler', () => {
  assert.equal(estimateTokensFromText(''), 0)
  assert.equal(estimateTokensFromText(undefined), 0)
  assert.equal(estimateTokensFromText('abc'), Math.ceil(3 * 0.28))
  assert.equal(estimateTokensFromText('你好'), Math.ceil(2 * 0.7))
  assert.equal(estimateTokensFromText('a你'), Math.ceil(1 * 0.28 + 1 * 0.7))
})

test('formatCatalogDescription collapses whitespace and truncates at 500 chars', () => {
  const short = formatCatalogDescription('  Hello\n\n  world  ')
  assert.deepEqual(short, { text: 'Hello world', originalChars: 11, renderedChars: 11, truncated: false })
  const long = formatCatalogDescription('x'.repeat(600))
  assert.equal(long.originalChars, 600)
  assert.equal(long.renderedChars, CATALOG_DESCRIPTION_MAX_LENGTH)
  assert.equal(long.truncated, true)
  assert.ok(long.text.endsWith('...'))
  assert.equal(long.text.length, 500)
})

test('renderCatalogLine escapes catalog markup and keeps the exact bullet shape', () => {
  const rendered = renderCatalogLine('demo-skill', 'a < b & c > d')
  assert.equal(rendered.line, '- `demo-skill`: a &lt; b &amp; c &gt; d')
  assert.equal(rendered.truncated, false)
})

test('estimateSkillFootprint charges resident cost only when model-invocable and not shadowed', () => {
  const resident = estimateSkillFootprint({
    name: 'demo',
    description: 'Demo skill',
    bodyText: 'Body text',
    bodyBytes: 9,
    extraBytes: 100,
    extraFileCount: 2,
  })
  assert.ok(resident.residentTokens > 0)
  assert.equal(resident.bodyChars, 9)
  assert.equal(resident.bodyTokens, estimateTokensFromText('Body text'))
  assert.equal(resident.totalOnDemandBytes, 109)

  const sleeping = estimateSkillFootprint({ name: 'demo', description: 'Demo', modelInvocable: false })
  assert.equal(sleeping.residentTokens, 0)
  assert.equal(sleeping.residentChars, 0)
  assert.ok(sleeping.potentialResidentTokens > 0)

  const shadowed = estimateSkillFootprint({ name: 'demo', description: 'Demo', shadowed: true })
  assert.equal(shadowed.residentTokens, 0)
  assert.ok(shadowed.potentialResidentTokens > 0)
})

test('estimateSkillFootprint survives malformed input with zeros', () => {
  const footprint = estimateSkillFootprint(null)
  assert.equal(footprint.residentTokens, 0)
  assert.equal(footprint.bodyBytes, 0)
  assert.equal(footprint.totalOnDemandBytes, 0)
})

test('sumSkillFootprints adds the wrapper only when a resident catalog exists', () => {
  const empty = sumSkillFootprints([])
  assert.equal(empty.catalogWrapperTokens, 0)
  assert.equal(empty.totalCatalogTokens, 0)

  const summary = sumSkillFootprints([
    {
      residentChars: 30,
      residentTokens: 10,
      potentialResidentTokens: 10,
      descriptionTruncated: true,
      bodyChars: 40,
      bodyTokens: 12,
      totalOnDemandBytes: 500,
      modelInvocable: true,
      canToggle: true,
      shadowed: false,
    },
    {
      residentChars: 0,
      residentTokens: 0,
      potentialResidentTokens: 20,
      descriptionTruncated: false,
      bodyChars: 0,
      bodyTokens: 0,
      totalOnDemandBytes: 0,
      modelInvocable: false,
      canToggle: true,
      shadowed: false,
    },
    {
      residentChars: 0,
      residentTokens: 0,
      potentialResidentTokens: 30,
      descriptionTruncated: false,
      bodyChars: 0,
      bodyTokens: 0,
      totalOnDemandBytes: 0,
      modelInvocable: true,
      canToggle: false,
      shadowed: true,
    },
  ])
  assert.equal(summary.totalSkills, 3)
  assert.equal(summary.activeResidentSkills, 1)
  assert.equal(summary.hibernatedSkills, 1)
  assert.equal(summary.shadowedSkills, 1)
  assert.equal(summary.writableSkills, 2)
  assert.equal(summary.readOnlySkills, 1)
  assert.equal(summary.truncatedDescriptions, 1)
  assert.equal(summary.totalResidentTokens, 10)
  assert.equal(summary.savedResidentTokens, 20)
  assert.equal(summary.writableResidentTokens, 10)
  assert.equal(summary.catalogWrapperChars, CATALOG_WRAPPER_OVERHEAD_CHARS)
  assert.equal(summary.totalCatalogTokens, 10 + summary.catalogWrapperTokens)
})
