import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { matchRuleReferences, ruleTextMetaCacheSize, scanRuleReferences } from '../lib/rules.js'

test('rules: matches path, slash and weak name references without returning rule text', () => {
  const skill = { id: 'user-dsh::my-skill', name: 'my-skill', path: 'C:/ws/.dsh/skills/my-skill/SKILL.md' }
  const text = [
    'Use /my-skill to do things.',
    'Run C:/ws/.dsh/skills/my-skill/SKILL.md directly.',
    'See https://example.com/my-skill and ./my-skill for examples.',
    'This my-skill is mentioned in prose without trigger.',
    'The skill my-skill should be invoked.',
  ].join('\n')
  const refs = matchRuleReferences({ text, skill, scope: 'current-workspace', displayPath: 'AGENTS.md', ruleDir: 'C:/ws' })
  assert.ok(refs.some((r) => r.kind === 'slash' && r.confidence === 'high' && r.line === 1))
  assert.ok(refs.some((r) => r.kind === 'path' && r.confidence === 'high' && r.line === 2))
  assert.ok(refs.some((r) => r.kind === 'name' && r.confidence === 'weak' && r.line === 5))
  assert.ok(!refs.some((r) => r.kind === 'slash' && r.line === 3))
  const boundaryNoise = matchRuleReferences({
    text: 'C:/ws/.dsh/skills/my-skill/SKILL.md.bak\nC:/ws/.dsh/skills/my-skill-extra/SKILL.md\n[link](/my-skill)\n/my-skill_extra\n',
    skill,
    scope: 'current-workspace',
    displayPath: 'AGENTS.md',
    ruleDir: 'C:/ws',
  })
  assert.equal(boundaryNoise.some((r) => r.kind === 'path'), false)
  assert.equal(boundaryNoise.some((r) => r.kind === 'slash'), false)
  for (const ref of refs) {
    assert.deepEqual(Object.keys(ref).sort(), ['confidence', 'displayPath', 'kind', 'line', 'scope'])
  }
  const raw = JSON.stringify(refs)
  assert.equal(raw.includes('do things'), false)
  assert.equal(raw.includes('SKILL.md directly'), false)
})

test('rules: short words and unquoted non-trigger names do not match', () => {
  const skill = { id: 's1', name: 'fix', path: null }
  const refs = matchRuleReferences({ text: 'fix this /fix issue and path /C:/fix', skill, scope: 'global', displayPath: 'AGENTS.md' })
  assert.equal(refs.some((r) => r.kind === 'name'), false)
  const shortSlash = matchRuleReferences({ text: 'use /fix now', skill, scope: 'global', displayPath: 'AGENTS.md' })
  assert.equal(shortSlash.some((r) => r.kind === 'slash'), true)
  const prose = matchRuleReferences({ text: 'my-skill is nice', skill: { id: 's2', name: 'my-skill', path: null }, scope: 'global', displayPath: 'AGENTS.md' })
  assert.equal(prose.some((r) => r.kind === 'name'), false)
  const quoted = matchRuleReferences({ text: 'see "my-skill"', skill: { id: 's2', name: 'my-skill', path: null }, scope: 'global', displayPath: 'AGENTS.md' })
  assert.equal(quoted.some((r) => r.kind === 'name'), true)
})

test('rules: scans global and workspace chain, case/slash normalized, oversized skipped incomplete', async () => {
  const root = await mkdtemp(join(tmpdir(), 'slim-rules-'))
  try {
    const dshHome = join(root, 'dsh')
    const agentsHome = join(root, 'agents')
    const projectRoot = join(root, 'repo')
    const workspaceRoot = join(projectRoot, 'sub')
    await mkdir(dshHome, { recursive: true })
    await mkdir(agentsHome, { recursive: true })
    await mkdir(workspaceRoot, { recursive: true })
    await writeFile(join(dshHome, 'AGENTS.md'), 'Use /my-skill\n', 'utf8')
    await writeFile(join(agentsHome, 'CLAUDE.md'), 'See "my-skill" skill\n', 'utf8')
    await writeFile(join(projectRoot, 'AGENTS.md'), 'reference /my-skill\n', 'utf8')
    await writeFile(join(workspaceRoot, 'AGENTS.local.md'), 'path: ' + join(workspaceRoot, '.dsh', 'skills', 'my-skill', 'SKILL.md').replace(/\\/g, '/') + '\n', 'utf8')
    await writeFile(join(workspaceRoot, 'CLAUDE.local.md'), 'x'.repeat(1024 * 1024 + 10), 'utf8')
    const skill = { id: 'user-dsh::my-skill', name: 'my-skill', path: join(workspaceRoot, '.dsh', 'skills', 'my-skill', 'SKILL.md') }
    const { ruleScan, refsBySkillId } = await scanRuleReferences({ dshHome, agentsHome, projectRoot, workspaceRoot, skills: [skill] })
    assert.ok(ruleScan.scannedFiles.includes('~/.dsh/AGENTS.md'))
    assert.ok(ruleScan.scannedFiles.includes('~/.agents/CLAUDE.md'))
    assert.ok(ruleScan.scannedFiles.includes('AGENTS.md'))
    assert.ok(ruleScan.scannedFiles.includes('sub/AGENTS.local.md'))
    assert.equal(ruleScan.incomplete, true)
    assert.ok(ruleScan.skipped.some((s) => s.path === 'sub/CLAUDE.local.md'))
    const refs = refsBySkillId[skill.id]
    assert.ok(refs.some((r) => r.scope === 'global' && r.displayPath === '~/.dsh/AGENTS.md' && r.kind === 'slash'))
    assert.ok(refs.some((r) => r.scope === 'global' && r.displayPath === '~/.agents/CLAUDE.md' && r.kind === 'name'))
    assert.ok(refs.some((r) => r.scope === 'current-workspace' && r.displayPath === 'AGENTS.md' && r.kind === 'slash'))
    assert.ok(refs.some((r) => r.scope === 'current-workspace' && r.kind === 'path'))
    assert.equal(JSON.stringify(ruleScan).includes('reference /my-skill'), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('rules: text metadata cache is cleared after each scanRuleReferences call', async () => {
  matchRuleReferences({
    text: 'unique cache text /my-skill',
    skill: { id: 's1', name: 'my-skill', path: null },
    scope: 'global',
    displayPath: 'AGENTS.md',
  })
  assert.ok(ruleTextMetaCacheSize() >= 1)
  await scanRuleReferences({ skills: [] })
  assert.equal(ruleTextMetaCacheSize(), 0)
})
