import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { buildCheckupReport } from '../lib/checkup.js'
import { MAX_SKILL_PARSE_CACHE, collectExtraFiles, readSkillFile, registryRowToSkill, scanSkills } from '../lib/scanner.js'

/** Write a directory-type skill with optional bundled files. */
async function writeSkill(root, name, description, options = {}) {
  const dir = join(root, name)
  await mkdir(dir, { recursive: true })
  const frontmatter = [
    '---',
    'name: ' + name,
    'description: ' + description,
    '---',
    options.body ?? '## Usage',
    '',
  ].join('\n')
  await writeFile(join(dir, 'SKILL.md'), frontmatter, 'utf8')
  for (const [relative, content] of Object.entries(options.extras ?? {})) {
    const target = join(dir, relative)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, content, 'utf8')
  }
  return dir
}

function makeHost(roots) {
  return {
    workspaceRoot: () => roots.project,
    projectRoot: () => roots.project,
    dshHome: () => roots.dshHome,
    agentsHome: () => roots.agentsHome,
    customSkillDirs: async () => [roots.custom],
    registrySkills: async () => ({
      available: true,
      complete: true,
      skills: [
        {
          name: 'superpowers',
          description: 'Plugin-provided brainstorming skill',
          source: 'plugin',
          provider: 'superpowers-dsh',
          path: join(roots.project, 'node_modules', 'superpowers-dsh', 'SKILL.md'),
        },
        {
          name: 'office',
          description: 'Bundled office helper',
          source: 'bundled',
          path: join(roots.root, 'app.asar', 'skills', 'office', 'SKILL.md'),
        },
      ],
      warning: null,
    }),
    warnings: [],
    takeWarnings: () => [],
  }
}

test('scanSkills merges dual channels with rank priority, shadowing and read-only honesty', async () => {
  const root = await mkdtemp(join(tmpdir(), 'skill-slim-scan-'))
  const project = join(root, 'project')
  const dshHome = join(root, '.dsh')
  const agentsHome = join(root, '.agents')
  const custom = join(root, 'custom-skills')
  await mkdir(join(project, '.git'), { recursive: true })
  const projectSkills = join(project, '.dsh', 'skills')
  const projectAgentSkills = join(project, '.agents', 'skills')
  const userSkills = join(dshHome, 'skills')
  const agentSkills = join(agentsHome, 'skills')
  await mkdir(projectSkills, { recursive: true })
  await mkdir(projectAgentSkills, { recursive: true })
  await mkdir(userSkills, { recursive: true })
  await mkdir(agentSkills, { recursive: true })
  await mkdir(custom, { recursive: true })

  try {
    await writeSkill(projectSkills, 'alpha', 'Project alpha wins.', {
      extras: {
        'scripts/run.js': 'console.log(1)',
        'references/guide.md': '# Guide',
        'assets/logo.png': 'png',
        'a/b/c/d/deep.md': 'deep',
        'a/b/c/d/e/too-deep.md': 'too deep',
        '.hidden.md': 'hidden',
        '.git/config': 'git',
      },
    })
    await writeSkill(projectAgentSkills, 'beta', 'Project beta.')
    await writeSkill(userSkills, 'gamma', 'User gamma.')
    await writeSkill(userSkills, 'alpha', 'User alpha is shadowed.')
    await writeSkill(userSkills, '.system', 'Hidden system skill.')
    await writeSkill(userSkills, '.hidden-skill', 'Hidden dot skill.')
    await writeSkill(userSkills, 'Bad_Name', 'Invalid kebab-case name.')
    await writeSkill(custom, 'echo', 'Custom echo skill.')
    await mkdir(join(agentSkills), { recursive: true })
    await writeFile(
      join(agentSkills, 'delta.md'),
      '---\nname: delta\ndescription: Flat file skill.\n---\n## Flat body\n',
      'utf8',
    )

    // >1 MiB SKILL.md must be skipped with a warning, never read into memory.
    const big = join(userSkills, 'big-skill')
    await mkdir(big, { recursive: true })
    await writeFile(
      join(big, 'SKILL.md'),
      '---\nname: big-skill\ndescription: Too big.\n---\n' + 'x'.repeat(1024 * 1024 + 16),
      'utf8',
    )

    let linkedReady = false
    const linkTarget = join(root, 'linked-target')
    const linkedSkillDir = await writeSkill(linkTarget, 'linked-skill', 'Linked skill.')
    try {
      await symlink(linkedSkillDir, join(userSkills, 'linked-skill'), 'dir')
      linkedReady = true
    } catch {
      linkedReady = false
    }

    const scan = await scanSkills(makeHost({ root, project, dshHome, agentsHome, custom }))
    const byName = new Map(scan.skills.map((skill) => [skill.name, skill]))

    const alpha = scan.skills.find((skill) => skill.name === 'alpha' && skill.source === 'project-dsh')
    assert.ok(alpha, 'project alpha missing')
    assert.equal(alpha.source, 'project-dsh')
    assert.equal(alpha.rank, 100)
    assert.equal(alpha.shadowed, false)
    assert.equal(alpha.canToggle, true)
    assert.equal(alpha.layout, 'directory')
    assert.deepEqual(alpha.extraFiles.sort(), [
      'a/b/c/d/deep.md',
      'assets/logo.png',
      'references/guide.md',
      'scripts/run.js',
    ])
    assert.equal(alpha.extraFileCount, 4)
    assert.equal(typeof alpha.fileSha256, 'string')

    const shadowed = scan.skills.find((skill) => skill.name === 'alpha' && skill.source === 'user-dsh')
    assert.equal(shadowed.shadowed, true)
    assert.equal(shadowed.shadowedBy, 'project-dsh')

    assert.equal(byName.get('beta').source, 'project-agents')
    assert.equal(byName.get('gamma').source, 'user-dsh')
    assert.equal(byName.get('gamma').canToggle, true)
    assert.equal(byName.get('echo').source, 'custom')
    assert.equal(byName.get('delta').source, 'user-agents')
    assert.equal(byName.get('delta').layout, 'flat-file')

    assert.equal(byName.has('.system'), false)
    assert.equal(byName.has('.hidden-skill'), false)
    assert.equal(byName.has('Bad_Name'), false)
    assert.equal(byName.has('big-skill'), false)
    assert.ok(scan.warnings.some((warning) => warning.includes('big-skill')))
    assert.ok(scan.warnings.some((warning) => warning.includes('Bad_Name')))

    const plugin = byName.get('superpowers')
    assert.equal(plugin.source, 'plugin')
    assert.equal(plugin.sourceGroup, 'plugin')
    assert.equal(plugin.canToggle, false)
    assert.equal(plugin.readOnlyReason, 'plugin-provided')
    assert.equal(plugin.rank, 650)

    const bundled = byName.get('office')
    assert.equal(bundled.source, 'bundled')
    assert.equal(bundled.sourceGroup, 'builtin')
    assert.equal(bundled.readOnlyReason, 'bundled')

    if (linkedReady) {
      const linked = byName.get('linked-skill')
      assert.equal(linked.isSymlink, true)
      assert.equal(linked.canToggle, false)
      assert.equal(linked.readOnlyReason, 'symlink')
      assert.ok(linked.readOnlyMessage.includes('符号链接'))
    }

    const projectRoot = scan.roots.find((item) => item.source === 'project-dsh')
    assert.equal(projectRoot.exists, true)
    assert.equal(projectRoot.skillCount, 1)
    assert.equal(scan.registryAvailable, true)
    assert.equal(scan.registryComplete, true)
    assert.ok(scan.skills.every((skill) => typeof skill.id === 'string' && skill.id.includes('::')))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('scanSkills does not fabricate a plugin:: copy for a disk-provided local skill', async () => {
  const root = await mkdtemp(join(tmpdir(), 'skill-slim-dedupe-'))
  const project = join(root, 'project')
  const projectSkills = join(project, '.dsh', 'skills')
  await mkdir(join(project, '.git'), { recursive: true })
  await mkdir(projectSkills, { recursive: true })

  try {
    await writeSkill(projectSkills, 'alpha', 'Disk alpha.')
    await writeSkill(projectSkills, 'beta', 'Disk beta.')
    const alphaPath = join(projectSkills, 'alpha', 'SKILL.md')
    // Windows path comparison is case-insensitive: the host row must still be
    // recognized as the same disk file through a differently-cased path.
    const hostAlphaPath = process.platform === 'win32' ? alphaPath.toUpperCase() : alphaPath

    const host = {
      workspaceRoot: () => project,
      projectRoot: () => project,
      dshHome: () => join(root, '.dsh'),
      agentsHome: () => join(root, '.agents'),
      customSkillDirs: async () => [],
      registrySkills: async () => ({
        available: true,
        complete: true,
        warning: null,
        skills: [
          // The local filesystem provider re-reports the very skill the disk
          // channel already scanned. It must not become a synthetic plugin row.
          { name: 'alpha', description: 'Same disk alpha.', source: 'user', path: hostAlphaPath },
          // Path-identity alone must drop a row even when its source is spelled
          // `plugin`: otherwise this would be a ghost shadow copy.
          { name: 'alpha', description: 'Same disk alpha via path.', source: 'plugin', path: hostAlphaPath },
          // Same local source + same name but a differently normalized path:
          // still the same local skill channel and therefore skipped.
          {
            name: 'alpha',
            description: 'Same disk alpha, other spelling.',
            source: 'project',
            path: join(root, 'elsewhere', 'alpha', 'SKILL.md'),
          },
          // A real third-party plugin row is retained.
          {
            name: 'superpowers',
            description: 'Plugin-provided brainstorming skill',
            source: 'plugin',
            provider: 'superpowers-dsh',
            path: join(project, 'node_modules', 'superpowers-dsh', 'skills', 'superpowers', 'SKILL.md'),
          },
          // A real different-path same-name row must still shadow normally.
          {
            name: 'beta',
            description: 'Plugin-provided beta',
            source: 'plugin',
            provider: 'other-plugin',
            path: join(project, 'node_modules', 'other-plugin', 'skills', 'beta', 'SKILL.md'),
          },
        ],
      }),
      warnings: [],
      takeWarnings: () => [],
    }

    const scan = await scanSkills(host)

    const alphas = scan.skills.filter((skill) => skill.name === 'alpha')
    assert.equal(alphas.length, 1, 'local alpha must appear exactly once')
    assert.equal(alphas[0].source, 'project-dsh')
    assert.equal(alphas[0].canToggle, true)
    assert.equal(alphas[0].shadowed, false)
    assert.equal(
      scan.skills.some((skill) => skill.name === 'alpha' && (skill.source === 'plugin' || skill.rawSource === 'user')),
      false,
      'no ghost plugin::alpha shadow copy',
    )

    const plugin = scan.skills.find((skill) => skill.name === 'superpowers')
    assert.ok(plugin)
    assert.equal(plugin.source, 'plugin')
    assert.equal(plugin.canToggle, false)
    assert.equal(plugin.readOnlyReason, 'plugin-provided')

    const betas = scan.skills.filter((skill) => skill.name === 'beta')
    assert.equal(betas.length, 2)
    const betaWinner = betas.find((skill) => skill.source === 'project-dsh')
    const betaLoser = betas.find((skill) => skill.source === 'plugin')
    assert.equal(betaWinner.shadowed, false)
    assert.equal(betaLoser.shadowed, true)
    assert.equal(betaLoser.shadowedBy, 'project-dsh')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('collectExtraFiles ignores SKILL.md, hidden files and directory symlinks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'skill-slim-extra-'))
  try {
    await mkdir(join(root, 'real'), { recursive: true })
    await mkdir(join(root, '.git'), { recursive: true })
    await writeFile(join(root, 'SKILL.md'), 'skill', 'utf8')
    await writeFile(join(root, 'notes.txt'), 'notes', 'utf8')
    await writeFile(join(root, '.secret'), 'secret', 'utf8')
    await writeFile(join(root, '.git', 'config'), 'git', 'utf8')
    try {
      await symlink(root, join(root, 'loop'), 'dir')
    } catch {
      // A Windows host without symlink privilege simply has no loop to skip.
    }
    const result = await collectExtraFiles(root)
    assert.equal(result.extraFileCount, 1)
    assert.equal(result.files[0].relativePath, 'notes.txt')
    assert.equal(result.extraBytes, 5)
    assert.equal(result.truncated, false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('bundled and runtime registry skills are honest read-only resident items', async () => {
  const root = await mkdtemp(join(tmpdir(), 'skill-slim-registry-'))
  const project = join(root, 'project')
  try {
    const host = {
      workspaceRoot: () => project,
      projectRoot: () => project,
      dshHome: () => join(root, '.dsh'),
      agentsHome: () => join(root, '.agents'),
      customSkillDirs: async () => [],
      registrySkills: async () => ({
        available: true,
        complete: true,
        warning: null,
        skills: [
          {
            name: 'computer-use',
            description: 'Runtime computer use.',
            source: 'runtime',
            path: null,
            modelInvocable: true,
            userInvocable: true,
          },
          {
            name: 'office',
            description: 'Bundled office helper.',
            source: 'bundled',
            path: null,
            modelInvocable: true,
            userInvocable: true,
          },
          {
            name: 'unknown-skill',
            description: 'Unknown source without a path.',
            source: 'mystery',
            path: null,
            modelInvocable: true,
            userInvocable: true,
          },
          {
            name: 'disabled-office',
            description: 'Disabled bundled helper.',
            source: 'bundled',
            path: null,
            modelInvocable: false,
            userInvocable: true,
          },
        ],
      }),
      warnings: [],
      takeWarnings: () => [],
    }

    const scan = await scanSkills(host)
    const byName = new Map(scan.skills.map((skill) => [skill.name, skill]))

    const computer = byName.get('computer-use')
    assert.equal(computer.source, 'runtime')
    assert.equal(computer.sourceGroup, 'builtin')
    assert.equal(computer.canToggle, false)
    assert.equal(computer.readOnlyReason, 'runtime')
    assert.equal(computer.modelInvocable, true)

    const office = byName.get('office')
    assert.equal(office.source, 'bundled')
    assert.equal(office.sourceGroup, 'builtin')
    assert.equal(office.canToggle, false)
    assert.equal(office.readOnlyReason, 'bundled')

    const unknown = byName.get('unknown-skill')
    assert.equal(unknown.source, 'virtual')
    assert.equal(unknown.canToggle, false)
    assert.equal(unknown.readOnlyReason, 'virtual')

    const disabled = byName.get('disabled-office')
    assert.equal(disabled.source, 'bundled')
    assert.equal(disabled.modelInvocable, false)

    const report = buildCheckupReport({
      skills: scan.skills,
      roots: scan.roots,
      warnings: scan.warnings,
      registryAvailable: scan.registryAvailable,
      registryComplete: scan.registryComplete,
      now: '2026-12-20T00:00:00.000Z',
    })
    const rows = new Map(report.skills.map((row) => [row.name, row]))
    assert.equal(rows.get('computer-use').status, 'readonly')
    assert.ok(rows.get('computer-use').footprint.residentTokens > 0)
    assert.equal(rows.get('office').status, 'readonly')
    assert.ok(rows.get('office').footprint.residentTokens > 0)
    assert.equal(rows.get('unknown-skill').status, 'readonly')
    assert.ok(rows.get('unknown-skill').footprint.residentTokens > 0)
    assert.equal(rows.get('disabled-office').status, 'hibernated')
    assert.equal(rows.get('disabled-office').footprint.residentTokens, 0)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('custom preset registry rows stay complete and read-only unless the disk scanned the same file', async () => {
  const root = await mkdtemp(join(tmpdir(), 'skill-slim-custom-'))
  const project = join(root, 'project')
  const dshHome = join(root, '.dsh')
  const userSkills = join(dshHome, 'skills')
  await mkdir(join(project, '.git'), { recursive: true })
  await mkdir(userSkills, { recursive: true })
  try {
    const alphaDir = await writeSkill(userSkills, 'alpha', 'Disk alpha.')
    const alphaPath = join(alphaDir, 'SKILL.md')
    const nodeModulesPath = join(root, 'app', 'node_modules', 'dsh-doc', 'SKILL.md')
    const asarPath = join(root, 'resources', 'app.asar', 'presets', 'dsh-upgrade-plugin', 'SKILL.md')
    const internalPath = join(root, 'host-preset', 'host-custom', 'SKILL.md')
    const host = {
      workspaceRoot: () => project,
      projectRoot: () => project,
      dshHome: () => dshHome,
      agentsHome: () => join(root, '.agents'),
      customSkillDirs: async () => [],
      registrySkills: async () => ({
        available: true,
        complete: true,
        warning: null,
        skills: [
          {
            name: 'alpha',
            description: 'Disk alpha re-reported by the host registry.',
            source: 'custom',
            rawSource: 'custom',
            path: alphaPath,
            modelInvocable: true,
            userInvocable: true,
          },
          {
            name: 'dsh-doc',
            description: 'Preset doc skill inside node_modules.',
            source: 'custom',
            rawSource: 'custom',
            path: nodeModulesPath,
            modelInvocable: true,
            userInvocable: true,
          },
          {
            name: 'dsh-upgrade-plugin',
            description: 'Preset upgrade skill inside app.asar.',
            source: 'custom',
            rawSource: 'custom',
            path: asarPath,
            modelInvocable: true,
            userInvocable: true,
          },
          {
            name: 'host-custom',
            description: 'Host internal custom skill.',
            source: 'custom',
            rawSource: 'custom',
            path: internalPath,
            modelInvocable: true,
            userInvocable: true,
          },
        ],
      }),
      warnings: [],
      takeWarnings: () => [],
    }

    const scan = await scanSkills(host)

    // Same path as the disk channel: the disk row wins, no duplicate copy.
    const alphas = scan.skills.filter((skill) => skill.name === 'alpha')
    assert.equal(alphas.length, 1)
    assert.equal(alphas[0].source, 'user-dsh')
    assert.equal(alphas[0].canToggle, true)

    // Paths the disk channel did not scan are preserved for a complete bill,
    // and are honestly read-only according to their real path / rawSource.
    for (const name of ['dsh-doc', 'dsh-upgrade-plugin', 'host-custom']) {
      const row = scan.skills.find((skill) => skill.name === name)
      assert.ok(row, 'missing custom preset row ' + name)
      assert.equal(row.source, 'custom')
      assert.equal(row.rawSource, 'custom')
      assert.equal(row.canToggle, false)
    }
    assert.equal(scan.skills.find((skill) => skill.name === 'dsh-doc').readOnlyReason, 'plugin-provided')
    assert.equal(scan.skills.find((skill) => skill.name === 'dsh-upgrade-plugin').readOnlyReason, 'bundled')
    assert.equal(scan.skills.find((skill) => skill.name === 'host-custom').readOnlyReason, 'outside-writable-root')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('registryRowToSkill classifies unknown asar rows as bundled and labels official plugins', () => {
  const asarUnknown = registryRowToSkill({
    name: 'asar-unknown',
    source: 'mystery',
    path: 'C:/resources/app.asar/skills/asar-unknown/SKILL.md',
  })
  assert.equal(asarUnknown.source, 'bundled')
  assert.equal(asarUnknown.sourceGroup, 'builtin')
  assert.equal(asarUnknown.readOnlyReason, 'bundled')
  assert.equal(asarUnknown.sourceLabel, '官方内置技能')

  const asarPlugin = registryRowToSkill({
    name: 'asar-plugin',
    source: 'plugin',
    readOnlyReason: 'plugin-provided',
    ownerPlugin: 'superpowers-dsh',
    path: 'C:/resources/app.asar/skills/asar-plugin/SKILL.md',
  })
  assert.equal(asarPlugin.source, 'bundled')
  assert.equal(asarPlugin.readOnlyReason, 'bundled')
  assert.equal(asarPlugin.sourceLabel, '官方内置技能')

  const asarRuntime = registryRowToSkill({
    name: 'runtime-skill',
    source: 'runtime',
    path: 'C:/resources/app.asar/skills/runtime-skill/SKILL.md',
  })
  assert.equal(asarRuntime.source, 'runtime')
  assert.equal(asarRuntime.readOnlyReason, 'runtime')

  const official = registryRowToSkill({
    name: 'official-plugin-skill',
    source: 'plugin',
    ownerPlugin: '@deepseek-ai/dsh-tools',
    path: '/home/user/node_modules/@deepseek-ai/dsh-tools/SKILL.md',
  })
  assert.equal(official.source, 'plugin')
  assert.equal(official.sourceGroup, 'plugin')
  assert.equal(official.sourceLabel, '官方插件技能（@deepseek-ai/dsh-tools）')
  assert.equal(official.canToggle, false)
  assert.equal(official.readOnlyReason, 'plugin-provided')

  const thirdParty = registryRowToSkill({
    name: 'third-plugin-skill',
    source: 'plugin',
    ownerPlugin: 'superpowers-dsh',
    path: '/home/user/node_modules/superpowers-dsh/SKILL.md',
  })
  assert.equal(thirdParty.sourceLabel, '插件附带技能（superpowers-dsh）')
})

test('readSkillFile parse cache invalidates on size and mtime changes', async () => {
  assert.equal(MAX_SKILL_PARSE_CACHE, 500)
  const root = await mkdtemp(join(tmpdir(), 'skill-slim-cache-'))
  try {
    const dir = join(root, 'alpha')
    await mkdir(dir, { recursive: true })
    const file = join(dir, 'SKILL.md')
    const input = { filePath: file, rootPath: root, source: 'custom', rank: 300, layout: 'directory', directory: dir }
    await writeFile(file, '---\nname: alpha\ndescription: First description.\n---\nbody\n', 'utf8')
    assert.equal((await readSkillFile(input, [])).description, 'First description.')
    assert.equal((await readSkillFile(input, [])).description, 'First description.')
    await writeFile(file, '---\nname: alpha\ndescription: Second description is longer.\n---\nbody\n', 'utf8')
    assert.equal((await readSkillFile(input, [])).description, 'Second description is longer.')
    await writeFile(file, '---\nname: alpha\ndescription: Thirdx description is longer.\n---\nbody\n', 'utf8')
    const future = new Date(Date.now() + 5000)
    await utimes(file, future, future)
    assert.equal((await readSkillFile(input, [])).description, 'Thirdx description is longer.')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
