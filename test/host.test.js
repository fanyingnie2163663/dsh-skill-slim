import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createHostAdapter, readRegistrySkills } from '../lib/host.js'

test('readRegistrySkills keeps the original host source for disk dedupe', async () => {
  const ctx = {
    get(name) {
      if (name !== 'skills') return undefined
      return {
        snapshot: async () => ({
          complete: true,
          skills: [
            {
              name: 'alpha',
              description: 'Local alpha from the host registry.',
              source: 'user',
              path: 'relative/alpha/SKILL.md',
            },
          ],
        }),
      }
    },
  }

  const result = await readRegistrySkills(ctx)
  assert.equal(result.available, true)
  assert.equal(result.complete, true)
  assert.equal(result.skills.length, 1)
  // The scanner needs the untouched source spelling, not just `plugin`.
  assert.equal(result.skills[0].rawSource, 'user')
  assert.equal(result.skills[0].source, 'plugin')
  assert.equal(result.skills[0].path, resolve('relative/alpha/SKILL.md'))
})

test('createHostAdapter re-probes custom dirs and the sister plugin on every call', async () => {
  const root = await mkdtemp(join(tmpdir(), 'skill-slim-host-'))
  const first = join(root, 'custom-a')
  const second = join(root, 'custom-b')
  await mkdir(first, { recursive: true })
  await mkdir(second, { recursive: true })

  /** @type {object[]} */
  let rows = []
  const loader = {
    entries: async () => rows,
  }
  const ctx = {
    get(name) {
      return name === 'loader' ? loader : undefined
    },
  }

  try {
    const adapter = createHostAdapter(ctx, {
      home: join(root, '.dsh'),
      agentsHome: join(root, '.agents'),
      cwd: join(root, 'project'),
      env: {},
      argv: [],
    })

    rows = [{ id: 'skill-filesystem', options: { config: { customSkillDirs: [first] } } }]
    assert.deepEqual(await adapter.customSkillDirs(), [resolve(first)])
    assert.equal((await adapter.sisterPlugin()).installed, false)

    // Simulate installing dsh-plugin-slim and adding a directory while the
    // plugin stays loaded; a second "重新体检" must see both changes.
    rows = [
      { id: 'skill-filesystem', options: { config: { customSkillDirs: [first, second] } } },
      { id: 'dsh-plugin-slim' },
    ]
    assert.deepEqual(await adapter.customSkillDirs(), [resolve(first), resolve(second)])
    assert.equal((await adapter.sisterPlugin()).installed, true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
