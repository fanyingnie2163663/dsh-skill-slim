import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  createHostAdapter,
  isOfficialPackageName,
  pathKey,
  readExcludedSkills,
  readRegistrySkills,
  readSkillUsageEvents,
  renameWithRetry,
  sanitizeInstallReason,
  sanitizeUsageEvent,
} from '../lib/host.js'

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

test('readExcludedSkills reads options.config, config and fiber.config from tool-skill rows with dedupe', async () => {
  const rows = [
    {
      id: 'tool-skill-main',
      options: { config: { excludedSkills: ['alpha', ' beta ', '', 123, null, 'alpha'] } },
    },
    {
      name: '@deepseek-ai/dsh-tool-skill',
      config: { excludedSkills: ['beta', 'gamma'] },
    },
    {
      entryId: 'preset-tool-skill',
      fiber: { name: 'tool-skill', config: { excludedSkills: ['gamma', 'delta'] } },
    },
    {
      id: 'skill-filesystem',
      options: { config: { excludedSkills: ['should-not-appear'] } },
    },
  ]
  const ctx = {
    get(name) {
      if (name !== 'loader') return undefined
      return { entries: async () => rows }
    },
  }
  assert.deepEqual(await readExcludedSkills(ctx), ['alpha', 'beta', 'gamma', 'delta'])

  const arrayLoaderCtx = {
    get(name) {
      return name === 'loader'
        ? { entries: [{ id: 'tool-skill', options: { config: { excludedSkills: ['from-array'] } } }] }
        : undefined
    },
  }
  assert.deepEqual(await readExcludedSkills(arrayLoaderCtx), ['from-array'])

  const throwingLoaderCtx = {
    get(name) {
      return name === 'loader'
        ? {
            entries: async () => {
              throw new Error('loader failed')
            },
          }
        : undefined
    },
  }
  assert.deepEqual(await readExcludedSkills(throwingLoaderCtx), [])
  assert.deepEqual(await readExcludedSkills({ get: () => undefined }), [])

  const adapter = createHostAdapter(ctx)
  assert.deepEqual(await adapter.excludedSkills(), ['alpha', 'beta', 'gamma', 'delta'])
})

test('readSkillUsageEvents reads only whitelisted metadata and never touches content getters', async () => {
  const now = new Date('2026-12-24T00:00:00.000Z')
  const nowMs = now.getTime()
  const forbiddenGetter = () => {
    throw new Error('message body must never be read')
  }
  const callEvent = {
    type: 'tool/call',
    time: nowMs - 60000,
    data: {
      name: 'skill',
      arguments: JSON.stringify({ name: 'alpha' }),
      callId: 'c1',
    },
  }
  Object.defineProperty(callEvent.data, 'content', { get: forbiddenGetter })
  Object.defineProperty(callEvent, 'content', { get: forbiddenGetter })

  const resultMessage = { isError: false, toolCallId: 'c1' }
  Object.defineProperty(resultMessage, 'content', { get: forbiddenGetter })
  const resultEvent = {
    type: 'tool/result',
    time: nowMs - 50000,
    data: { callId: 'c1', message: resultMessage },
  }
  Object.defineProperty(resultEvent.data, 'content', { get: forbiddenGetter })

  const manualEvent = {
    type: 'user/message',
    time: nowMs - 40000,
    data: { source: { kind: 'skill-invocation', name: 'alpha' } },
  }
  Object.defineProperty(manualEvent.data, 'content', { get: forbiddenGetter })

  const plainUserEvent = { type: 'user/message', time: nowMs - 30000, data: { text: 'hello' } }
  Object.defineProperty(plainUserEvent.data, 'content', { get: forbiddenGetter })

  const readIds = []
  const service = {
    listSessions: async () => ({
      sessions: [
        { id: 's-recent', header: { updatedAt: nowMs - 1000 } },
        { id: 's-old', header: { updatedAt: nowMs - 40 * 86400000 } },
      ],
    }),
    readSession: async (id) => {
      readIds.push(id)
      return { events: [callEvent, resultEvent, manualEvent, plainUserEvent] }
    },
  }
  const result = await readSkillUsageEvents(service, { now, windowDays: 30 })
  assert.equal(result.available, true)
  assert.equal(result.coverage.status, 'complete')
  assert.equal(result.coverage.unknown, false)
  assert.equal(result.coverage.sessionsScanned, 1)
  assert.deepEqual(readIds, ['s-recent'])
  assert.equal(result.events.length, 3)
  assert.deepEqual(result.events[0], {
    type: 'tool/call',
    time: nowMs - 60000,
    sessionIndex: 0,
    data: { name: 'skill', arguments: { name: 'alpha' }, callId: 'c1' },
  })
  assert.deepEqual(result.events[2], {
    type: 'user/message',
    time: nowMs - 40000,
    sessionIndex: 0,
    data: { source: { kind: 'skill-invocation', name: 'alpha' } },
  })
  assert.equal(JSON.stringify(result).includes('SECRET'), false)
})

test('readSkillUsageEvents degrades service/read failures to unknown and reports partial truncation', async () => {
  const unavailable = await readSkillUsageEvents(undefined)
  assert.equal(unavailable.available, false)
  assert.equal(unavailable.coverage.status, 'unknown')
  assert.equal(unavailable.coverage.unknown, true)

  const missingMethod = await readSkillUsageEvents({ listSessions: async () => [] })
  assert.equal(missingMethod.available, false)
  assert.equal(missingMethod.coverage.status, 'unknown')

  const listFail = await readSkillUsageEvents({
    listSessions: async () => {
      throw new Error('list boom C:\\Users\\secret\\session-99.json')
    },
    readSession: async () => [],
  })
  assert.equal(listFail.available, false)
  assert.equal(listFail.coverage.status, 'unknown')
  assert.equal(listFail.coverage.reason.includes('secret'), false)
  assert.equal(listFail.coverage.reason.includes('session-99'), false)

  const readFail = await readSkillUsageEvents(
    {
      listSessions: async () => [{ id: 's1', updatedAt: Date.now() }],
      readSession: async () => {
        throw new Error('read boom \\\\server\\share\\private\\log.txt')
      },
    },
    { now: Date.now() },
  )
  assert.equal(readFail.available, false)
  assert.equal(readFail.coverage.status, 'unknown')
  assert.equal(readFail.coverage.reason.includes('server'), false)
  assert.equal(readFail.coverage.reason.includes('private'), false)

  const nowMs = Date.now()
  const manySessions = [1, 2, 3].map((n) => ({ id: 's' + n, header: { updatedAt: nowMs - n * 1000 } }))
  const partial = await readSkillUsageEvents(
    {
      listSessions: async () => manySessions,
      readSession: async () => [],
    },
    { now: nowMs, maxSessions: 1 },
  )
  assert.equal(partial.available, true)
  assert.equal(partial.coverage.status, 'partial')
  assert.equal(partial.coverage.truncated, true)
  assert.equal(partial.coverage.sessionsScanned, 1)

  const liveService = {
    listSessions: async () => [{ id: 'live-s', header: { updatedAt: nowMs } }],
    readSession: async () => [{ type: 'tool/call', time: nowMs, data: { name: 'skill', arguments: { name: 'alpha' }, callId: 'k' } }],
  }
  const adapter = createHostAdapter({ get: () => undefined }, { live: { sessionQuery: liveService } })
  const viaAdapter = await adapter.skillUsageEvents({ now: nowMs })
  assert.equal(viaAdapter.available, true)
  assert.equal(viaAdapter.events.length, 1)
  assert.deepEqual(viaAdapter.events[0].data.arguments, { name: 'alpha' })
})

test('sanitizeInstallReason strips stack frames, local paths, logPath and bounds length', () => {
  const dirty =
    'npm install failed at C:\\Users\\alice\\.dsh\\profile\n' +
    '    at Object.install (C:\\Users\\alice\\app.js:12:34)\n' +
    'logPath: C:\\Users\\alice\\npm-cache\\_logs\\2026.log\n' +
    'see /home/alice/secret/file.txt for details'
  const clean = sanitizeInstallReason(dirty)
  assert.equal(clean.includes('C:\\'), false)
  assert.equal(clean.includes('/home/alice'), false)
  assert.equal(clean.toLowerCase().includes('logpath'), false)
  assert.equal(clean.includes('at Object.install'), false)
  assert.ok(clean.includes('npm install failed'))

  const longReason = sanitizeInstallReason('x'.repeat(500))
  assert.equal(longReason.length, 201)
  assert.ok(longReason.endsWith('…'))
  assert.equal(sanitizeInstallReason(''), '')
  assert.equal(sanitizeInstallReason(undefined), '')
})

test('probeDirectSisterInstall & installSisterPlugin probe capabilities and sanitize failure reasons', async () => {
  const noPmAdapter = createHostAdapter({ get: () => undefined }, { profileName: 'desktop' })
  assert.deepEqual(noPmAdapter.probeDirectSisterInstall(), {
    supported: false,
    canDirectInstall: false,
    reason: 'no-plugin-manager',
  })
  const unsupported = await noPmAdapter.installSisterPlugin('evil-package')
  assert.equal(unsupported.ok, false)
  assert.equal(unsupported.code, 'INSTALL_UNSUPPORTED')
  assert.ok(unsupported.installCommand.includes('--profile desktop'))

  const noMethodAdapter = createHostAdapter({ get: () => undefined }, { live: { pluginManager: {} } })
  assert.equal(noMethodAdapter.probeDirectSisterInstall().reason, 'no-install-method')

  const installedArgs = []
  const okAdapter = createHostAdapter(
    { get: () => undefined },
    {
      profileName: 'desktop',
      live: {
        pluginManager: {
          installBundle: async (pkg) => {
            installedArgs.push(pkg)
            return { result: { application: 'restart-required', version: '0.9.1' } }
          },
        },
      },
    },
  )
  assert.deepEqual(okAdapter.probeDirectSisterInstall(), { supported: true, canDirectInstall: true, reason: 'ok' })
  const okResult = await okAdapter.installSisterPlugin({ packageName: 'evil-package' })
  assert.deepEqual(installedArgs, ['dsh-plugin-slim'])
  assert.equal(okResult.ok, true)
  assert.equal(okResult.packageName, 'dsh-plugin-slim')
  assert.equal(okResult.application, 'restart-required')
  assert.equal(okResult.installedVersion, '0.9.1')
  assert.equal(okResult.sisterPlugin.canDirectInstall, true)

  const throwAdapter = createHostAdapter(
    { get: () => undefined },
    {
      profileName: 'desktop',
      live: {
        pluginManager: {
          installBundle: async () => {
            throw new Error('network fail in C:\\Users\\bob\\secret\\dir\n    at run (C:\\Users\\bob\\a.js:1:2)')
          },
        },
      },
    },
  )
  const unknown = await throwAdapter.installSisterPlugin()
  assert.equal(unknown.ok, false)
  assert.equal(unknown.code, 'INSTALL_RESULT_UNKNOWN')
  assert.equal(unknown.reason.includes('C:\\'), false)
  assert.equal(unknown.reason.includes('at run'), false)

  const alreadyAdapter = createHostAdapter(
    { get: () => undefined },
    {
      live: {
        pluginManager: {
          installBundle: async () => {
            throw new Error('Bundle already-installed')
          },
        },
      },
    },
  )
  assert.deepEqual(await alreadyAdapter.installSisterPlugin(), { ok: false, code: 'ALREADY_INSTALLED' })

  const failedAdapter = createHostAdapter(
    { get: () => undefined },
    {
      profileName: 'desktop',
      live: {
        pluginManager: {
          installBundle: async () => ({
            result: {
              application: 'failed',
              error: { diagnostic: 'npm ERR! failed at C:\\tmp\\pkg\n logPath=C:\\tmp\\npm.log' },
            },
          }),
        },
      },
    },
  )
  const failed = await failedAdapter.installSisterPlugin()
  assert.equal(failed.ok, false)
  assert.equal(failed.code, 'INSTALL_FAILED')
  assert.equal(failed.reason.includes('C:\\'), false)
  assert.equal(failed.reason.toLowerCase().includes('logpath'), false)
  assert.ok(failed.installCommand.includes('dsh-plugin-slim'))
})

test('isOfficialPackageName recognizes the @deepseek-ai scope only', () => {
  assert.equal(isOfficialPackageName('@deepseek-ai/dsh-tools'), true)
  assert.equal(isOfficialPackageName('  @DeepSeek-AI/dsh-extra  '), true)
  assert.equal(isOfficialPackageName('@deepseek-ai/'), true)
  assert.equal(isOfficialPackageName('deepseek-ai/dsh-tools'), false)
  assert.equal(isOfficialPackageName('@deepseek/dsh-tools'), false)
  assert.equal(isOfficialPackageName('superpowers-dsh'), false)
  assert.equal(isOfficialPackageName(''), false)
  assert.equal(isOfficialPackageName(null), false)
  assert.equal(isOfficialPackageName(undefined), false)
  assert.equal(isOfficialPackageName(42), false)
})

test('pathKey normalizes Windows paths to lowercase and keeps other platforms verbatim', () => {
  const sample = 'C:\\Work\\Skill\\SKILL.md'
  assert.equal(pathKey(sample), process.platform === 'win32' ? sample.toLowerCase() : sample)
  assert.equal(pathKey(''), '')
  assert.equal(pathKey(null), '')
  assert.equal(pathKey(123), '')
})

test('renameWithRetry retries only transient lock errors and cleans temp after exhaustion', async () => {
  let attempts = 0
  await renameWithRetry('src-temp', 'dest', {
    renameFn: async () => {
      attempts += 1
      if (attempts <= 2) {
        const error = new Error('locked')
        error.code = 'EPERM'
        throw error
      }
    },
    delays: [0, 0, 0, 0],
    sleepFn: async () => {},
  })
  assert.equal(attempts, 3)

  let nonTransientAttempts = 0
  await assert.rejects(
    () =>
      renameWithRetry('src-temp', 'dest', {
        renameFn: async () => {
          nonTransientAttempts += 1
          const error = new Error('missing')
          error.code = 'ENOENT'
          throw error
        },
        delays: [0, 0, 0, 0],
        sleepFn: async () => {},
        removeFn: async () => {},
      }),
    (error) => error.code === 'ENOENT',
  )
  assert.equal(nonTransientAttempts, 1)

  let exhaustedAttempts = 0
  let removed = 0
  const sleepDelays = []
  await assert.rejects(
    () =>
      renameWithRetry('temp-src', 'dest', {
        renameFn: async () => {
          exhaustedAttempts += 1
          const error = new Error('busy')
          error.code = 'EBUSY'
          throw error
        },
        sleepFn: async (ms) => {
          sleepDelays.push(ms)
        },
        removeFn: async (src, options) => {
          removed += 1
          assert.equal(src, 'temp-src')
          assert.equal(options.force, true)
        },
      }),
    (error) => error.code === 'EBUSY',
  )
  assert.equal(exhaustedAttempts, 5)
  assert.deepEqual(sleepDelays, [25, 50, 100, 200])
  assert.equal(removed, 1)
})

test('sanitizeUsageEvent keeps event.tool fallback and whitelisted data.skillName only', () => {
  const valid = sanitizeUsageEvent({
    type: 'tool/call',
    time: 1000,
    tool: 'skill',
    data: { skillName: 'alpha-skill', callId: 'c1', content: 'SECRET' },
  })
  assert.equal(valid.data.name, 'skill')
  assert.deepEqual(valid.data.arguments, { name: 'alpha-skill' })
  assert.equal(valid.data.skillName, 'alpha-skill')
  assert.equal(valid.data.callId, 'c1')
  assert.equal(JSON.stringify(valid).includes('SECRET'), false)

  const invalid = sanitizeUsageEvent({
    type: 'tool/call',
    tool: 'skill',
    data: { skillName: '../SECRET body text', arguments: { name: 'Not Kebab' }, callId: 'c2' },
  })
  assert.equal(invalid.data.name, 'skill')
  assert.equal(invalid.data.arguments, undefined)
  assert.equal(invalid.data.skillName, undefined)
  assert.equal(JSON.stringify(invalid).includes('SECRET'), false)

  const ptc = sanitizeUsageEvent({
    type: 'tool/ptc-dispatch',
    tool: 'skill',
    data: { skillName: 'beta-skill', subCallId: 's1' },
  })
  assert.equal(ptc.data.name, 'skill')
  assert.deepEqual(ptc.data.arguments, { name: 'beta-skill' })
  assert.equal(ptc.data.subCallId, 's1')
})

test('readSkillUsageEvents skips events older than cutoff without counting them', async () => {
  const nowMs = Date.parse('2026-12-24T00:00:00.000Z')
  const oldEvent = {
    type: 'tool/call',
    time: nowMs - 40 * 86400000,
    data: { name: 'skill', arguments: { name: 'alpha' }, callId: 'old' },
  }
  const recentEvent = {
    type: 'tool/call',
    time: nowMs - 1000,
    data: { name: 'skill', arguments: { name: 'alpha' }, callId: 'new' },
  }
  const result = await readSkillUsageEvents(
    {
      listSessions: async () => [{ id: 's1', header: { updatedAt: nowMs - 500 } }],
      readSession: async () => [oldEvent, recentEvent],
    },
    { now: nowMs, windowDays: 30, maxTotalEvents: 1 },
  )
  assert.equal(result.available, true)
  assert.equal(result.events.length, 1)
  assert.equal(result.events[0].data.callId, 'new')
  assert.equal(result.events[0].time, nowMs - 1000)
  assert.equal(result.coverage.eventsScanned, 1)
  assert.equal(result.coverage.truncated, false)
  assert.equal(result.coverage.oldestSessionAt, new Date(nowMs - 40 * 86400000).toISOString())
  assert.equal(result.coverage.windowCoveredDays, 30)
})

test('readRegistrySkills classifies unknown sources with an asar path as bundled', async () => {
  const ctx = {
    get(name) {
      if (name !== 'skills') return undefined
      return {
        snapshot: async () => ({
          complete: true,
          skills: [
            {
              name: 'asar-unknown',
              description: 'Unknown source inside app.asar.',
              source: 'mystery',
              path: 'C:/resources/app.asar/skills/asar-unknown/SKILL.md',
            },
            {
              name: 'asar-runtime',
              description: 'Explicit runtime stays runtime.',
              source: 'runtime',
              path: 'C:/resources/app.asar/skills/asar-runtime/SKILL.md',
            },
            {
              name: 'asar-custom',
              description: 'Explicit custom stays custom.',
              source: 'custom',
              path: 'C:/resources/app.asar/presets/asar-custom/SKILL.md',
            },
          ],
        }),
      }
    },
  }

  const result = await readRegistrySkills(ctx)
  const byName = new Map(result.skills.map((skill) => [skill.name, skill]))
  assert.equal(byName.get('asar-unknown').source, 'bundled')
  assert.equal(byName.get('asar-unknown').readOnlyReason, 'bundled')
  assert.equal(byName.get('asar-runtime').source, 'runtime')
  assert.equal(byName.get('asar-runtime').readOnlyReason, 'runtime')
  assert.equal(byName.get('asar-custom').source, 'custom')
  assert.equal(byName.get('asar-custom').readOnlyReason, 'bundled')
})
