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

test('readRegistrySkills prefers nested SkillSummary.invocation and classifies sources honestly', async () => {
  const rows = [
    {
      name: 'nested-skill',
      description: 'Nested flags win.',
      source: 'bundled',
      invocation: { modelInvocable: false, userInvocable: false },
      modelInvocable: true,
      userInvocable: true,
    },
    { name: 'flat-skill', description: 'Flat flags.', source: 'runtime', modelInvocable: false, userInvocable: false },
    { name: 'disable-skill', description: 'Legacy disable.', source: 'runtime', disableModelInvocation: true },
    {
      name: 'kebab-skill',
      description: 'Legacy kebab keys.',
      source: 'runtime',
      'disable-model-invocation': true,
      'user-invocable': false,
    },
    { name: 'default-skill', description: 'Defaults true.', source: 'bundled', invocation: {} },
    {
      name: 'custom-asar',
      description: 'Preset skill inside an asar.',
      source: 'custom',
      path: 'C:/resources/app.asar/node_modules/pkg/SKILL.md',
      invocation: { modelInvocable: true, userInvocable: true },
    },
    {
      name: 'custom-internal',
      description: 'Preset skill inside a host directory.',
      source: 'custom',
      path: 'C:/host/preset/skills/custom-internal/SKILL.md',
    },
    { name: 'unknown-skill', description: 'Unknown source without path.', source: 'mystery' },
  ]
  const ctx = {
    get(name) {
      if (name !== 'skills') return undefined
      return {
        snapshot: async () => ({ complete: true, skills: rows }),
      }
    },
  }

  const result = await readRegistrySkills(ctx)
  assert.equal(result.available, true)
  assert.equal(result.complete, true)
  const byName = new Map(result.skills.map((skill) => [skill.name, skill]))

  assert.equal(byName.get('nested-skill').modelInvocable, false)
  assert.equal(byName.get('nested-skill').userInvocable, false)
  assert.equal(byName.get('nested-skill').source, 'bundled')
  assert.equal(byName.get('nested-skill').readOnlyReason, 'bundled')

  assert.equal(byName.get('flat-skill').modelInvocable, false)
  assert.equal(byName.get('flat-skill').userInvocable, false)
  assert.equal(byName.get('flat-skill').source, 'runtime')
  assert.equal(byName.get('flat-skill').readOnlyReason, 'runtime')

  assert.equal(byName.get('disable-skill').modelInvocable, false)
  assert.equal(byName.get('disable-skill').userInvocable, true)
  assert.equal(byName.get('kebab-skill').modelInvocable, false)
  assert.equal(byName.get('kebab-skill').userInvocable, false)
  assert.equal(byName.get('default-skill').modelInvocable, true)
  assert.equal(byName.get('default-skill').userInvocable, true)

  assert.equal(byName.get('custom-asar').source, 'custom')
  assert.equal(byName.get('custom-asar').rawSource, 'custom')
  assert.equal(byName.get('custom-asar').readOnlyReason, 'bundled')
  assert.equal(byName.get('custom-internal').source, 'custom')
  assert.equal(byName.get('custom-internal').readOnlyReason, 'outside-writable-root')

  assert.equal(byName.get('unknown-skill').source, 'virtual')
  assert.equal(byName.get('unknown-skill').readOnlyReason, 'virtual')
})

test('readRegistrySkills acquires agentPresets scope and releases the lease in finally', async () => {
  const calls = []
  let disposeCount = 0
  const lease = {
    key: 'preset-scope-1',
    dispose: async () => {
      disposeCount += 1
    },
  }
  if (typeof Symbol.asyncDispose === 'symbol') {
    lease[Symbol.asyncDispose] = async () => {
      disposeCount += 1
    }
  }
  const ctx = {
    get(name) {
      if (name === 'skills') {
        return {
          snapshot: async (options) => {
            calls.push({ type: 'snapshot', options })
            return {
              complete: true,
              skills: [{ name: 'scope-skill', description: 'Scoped skill.', source: 'user', path: 'relative/SKILL.md' }],
            }
          },
          get: async (skillName, options) => {
            calls.push({ type: 'get', skillName, options })
            return '---\nname: scope-skill\ndescription: Scoped skill.\n---\n## Body\n'
          },
        }
      }
      if (name === 'agentPresets') {
        return {
          acquireScope: async (id) => {
            calls.push({ type: 'acquire', id })
            return lease
          },
        }
      }
      return undefined
    },
  }

  const result = await readRegistrySkills(ctx, { cwd: process.cwd(), maxBodyBytes: 4096 })
  assert.equal(result.available, true)
  assert.equal(result.complete, true)
  assert.equal(result.warning, null)
  assert.equal(result.skills.length, 1)
  assert.ok(result.skills[0].content.includes('## Body'))
  assert.equal(disposeCount, 1)

  const acquireCall = calls.find((call) => call.type === 'acquire')
  assert.ok(acquireCall)
  assert.equal(acquireCall.id, undefined)
  const snapshotCall = calls.find((call) => call.type === 'snapshot')
  assert.deepEqual(snapshotCall.options, { cwd: process.cwd(), scope: 'preset-scope-1' })
  const getCall = calls.find((call) => call.type === 'get')
  assert.equal(getCall.skillName, 'scope-skill')
  assert.deepEqual(getCall.options, { cwd: process.cwd(), scope: 'preset-scope-1' })
})

test('readRegistrySkills degrades unscoped with a warning when acquireScope fails', async () => {
  const snapshotCalls = []
  const ctx = {
    get(name) {
      if (name === 'skills') {
        return {
          snapshot: async (options) => {
            snapshotCalls.push(options)
            return { complete: true, skills: [] }
          },
        }
      }
      if (name === 'agentPresets') {
        return {
          acquireScope: async () => {
            throw new Error('no preset')
          },
        }
      }
      return undefined
    },
  }

  const result = await readRegistrySkills(ctx, { cwd: process.cwd() })
  assert.equal(result.available, true)
  assert.equal(result.complete, true)
  assert.ok(typeof result.warning === 'string' && result.warning.includes('agentPresets'))
  assert.ok(result.warning.includes('无 scope'))
  assert.deepEqual(snapshotCalls, [{ cwd: process.cwd() }])
})

test('readRegistrySkills retries complete:false snapshots and reports incomplete honestly', async () => {
  let recoveringCalls = 0
  const recoveringCtx = {
    get(name) {
      if (name !== 'skills') return undefined
      return {
        snapshot: async () => {
          recoveringCalls += 1
          if (recoveringCalls < 3) {
            return { complete: false, skills: [{ name: 'partial-' + recoveringCalls, source: 'bundled' }] }
          }
          return { complete: true, skills: [{ name: 'final-skill', source: 'bundled' }] }
        },
      }
    },
  }
  const recovered = await readRegistrySkills(recoveringCtx, { completeRetries: 3, retryDelayMs: 0 })
  assert.equal(recoveringCalls, 3)
  assert.equal(recovered.available, true)
  assert.equal(recovered.complete, true)
  assert.equal(recovered.warning, null)
  assert.equal(recovered.skills.length, 1)
  assert.equal(recovered.skills[0].name, 'final-skill')

  let exhaustedCalls = 0
  const incompleteCtx = {
    get(name) {
      if (name !== 'skills') return undefined
      return {
        snapshot: async () => {
          exhaustedCalls += 1
          return { complete: false, skills: [{ name: 'partial-skill', source: 'bundled' }] }
        },
      }
    },
  }
  const incomplete = await readRegistrySkills(incompleteCtx, { completeRetries: 2, retryDelayMs: 0 })
  assert.equal(exhaustedCalls, 3)
  assert.equal(incomplete.available, true)
  assert.equal(incomplete.complete, false)
  assert.equal(incomplete.skills.length, 1)
  assert.ok(incomplete.warning.includes('complete: false'))
  assert.ok(incomplete.warning.includes('已重试 2 次'))
})

test('createHostAdapter prefers inject-captured live services over tryGet', async () => {
  const snapshotCalls = []
  const live = {
    skills: {
      snapshot: async (options) => {
        snapshotCalls.push(options)
        return { complete: true, skills: [{ name: 'live-skill', description: 'Live.', source: 'bundled' }] }
      },
    },
    agentPresets: {
      acquireScope: async () => ({ key: 'live-scope' }),
    },
  }
  const ctx = {
    get(name) {
      if (name !== 'skills') return undefined
      return {
        snapshot: async () => ({ complete: true, skills: [{ name: 'stale-skill', description: 'Stale.', source: 'bundled' }] }),
      }
    },
  }
  const adapter = createHostAdapter(ctx, { live, cwd: 'C:/workspace' })
  const result = await adapter.registrySkills()
  assert.equal(result.available, true)
  assert.equal(result.complete, true)
  assert.equal(result.skills[0].name, 'live-skill')
  assert.deepEqual(snapshotCalls[0], { cwd: 'C:/workspace', scope: 'live-scope' })
})

test('readRegistrySkills accepts Symbol and object scope keys verbatim and releases lease on error or missing key', async () => {
  const scopeSymbol = Symbol('preset-generation')
  let symDisposed = 0
  let receivedScope
  const symbolCtx = {
    get(name) {
      if (name === 'skills') {
        return {
          snapshot: async (opts) => {
            receivedScope = opts.scope
            return { complete: true, skills: [] }
          },
        }
      }
      if (name === 'agentPresets') {
        return {
          acquireScope: async () => ({
            key: scopeSymbol,
            [Symbol.asyncDispose]: async () => {
              symDisposed += 1
            },
          }),
        }
      }
      return undefined
    },
  }
  const symRes = await readRegistrySkills(symbolCtx)
  assert.equal(symRes.warning, null)
  assert.equal(receivedScope, scopeSymbol)
  assert.equal(symDisposed, 1)

  // snapshot throws -> lease still disposed in finally (via fallback dispose())
  let errDisposed = 0
  const throwingCtx = {
    get(name) {
      if (name === 'skills') {
        return {
          snapshot: async () => {
            throw new Error('snapshot boom')
          },
        }
      }
      if (name === 'agentPresets') {
        return {
          acquireScope: async () => ({
            key: { id: 'preset-obj' },
            dispose: async () => {
              errDisposed += 1
            },
          }),
        }
      }
      return undefined
    },
  }
  const errRes = await readRegistrySkills(throwingCtx)
  assert.equal(errRes.available, false)
  assert.equal(errDisposed, 1)

  // missing lease.key -> lease immediately disposed and degrades unscoped
  let missingDisposed = 0
  const missingKeyCtx = {
    get(name) {
      if (name === 'skills') {
        return { snapshot: async () => ({ complete: true, skills: [] }) }
      }
      if (name === 'agentPresets') {
        return {
          acquireScope: async () => ({
            key: undefined,
            [Symbol.asyncDispose]: async () => {
              missingDisposed += 1
            },
          }),
        }
      }
      return undefined
    },
  }
  const missingRes = await readRegistrySkills(missingKeyCtx)
  assert.equal(missingRes.available, true)
  assert.equal(missingDisposed, 1)
  assert.ok(missingRes.warning.includes('缺少有效 key'))
})
