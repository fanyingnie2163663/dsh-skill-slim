import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { SkillWriteError } from '../lib/frontmatter.js'
import { apply } from '../lib/index.js'
import { ROUTE_PATHS, createRoutes } from '../lib/routes.js'

function makeSkill(overrides = {}) {
  return {
    id: 'user-dsh::alpha',
    name: 'alpha',
    path: '/skills/alpha/SKILL.md',
    source: 'user-dsh',
    status: 'resident',
    modelInvocable: true,
    userInvocable: true,
    shadowed: false,
    canToggle: true,
    readOnlyReason: null,
    readOnlyMessage: null,
    ...overrides,
  }
}

function makeService(skills) {
  return {
    buildReport: async () => ({
      generatedAt: '2026-12-08T15:00:00.000Z',
      host: { profileName: 'desktop' },
      summary: {},
      roots: [
        { source: 'user-dsh', path: '/skills', exists: true, writable: true, skillCount: skills.length },
        { source: 'bundled', path: '/bundled', exists: true, writable: false, skillCount: 0 },
      ],
      skills,
      latestSnapshot: null,
      warnings: [],
    }),
  }
}

function makeStore(overrides = {}) {
  const calls = []
  return {
    calls,
    applyBatch: async (mutations, options) => {
      calls.push({ mutations, options })
      return {
        snapshotId: 'snap-1',
        changed: true,
        applied: mutations.map((mutation) => ({ ...mutation, changed: true })),
      }
    },
    undo: async (snapshotId, options) => {
      calls.push({ snapshotId, options })
      return { snapshot: { id: snapshotId ?? 'snap-1' }, restoredCount: 1, changed: true, alreadyRestored: false }
    },
    ...overrides,
  }
}

function routeOf(routes, path) {
  const route = routes.find((item) => item.path === path)
  assert.ok(route, 'missing route ' + path)
  return route
}

test('ROUTE_PATHS matches the shared contract exactly', () => {
  assert.deepEqual(ROUTE_PATHS, {
    report: '/api/skill-slim/report',
    toggle: '/api/skill-slim/toggle',
    batchToggle: '/api/skill-slim/batch-toggle',
    undo: '/api/skill-slim/undo',
  })
})

test('routes declare the host identity policy: report optional, writes required', () => {
  const routes = createRoutes({ service: makeService([makeSkill()]), store: makeStore() })
  assert.equal(routes.length, 4)
  assert.equal(routeOf(routes, ROUTE_PATHS.report).hostIdentity, 'optional')
  assert.equal(routeOf(routes, ROUTE_PATHS.toggle).hostIdentity, 'required')
  assert.equal(routeOf(routes, ROUTE_PATHS.batchToggle).hostIdentity, 'required')
  assert.equal(routeOf(routes, ROUTE_PATHS.undo).hostIdentity, 'required')
})

test('GET report returns the service report', async () => {
  const routes = createRoutes({ service: makeService([makeSkill()]), store: makeStore() })
  const response = await routeOf(routes, ROUTE_PATHS.report).handler({})
  assert.equal(response.status, 200)
  assert.equal(response.json.skills[0].name, 'alpha')
})

test('GET report degrades to a 500 envelope when the scan throws', async () => {
  const routes = createRoutes({
    service: {
      buildReport: async () => {
        throw new Error('scan failed')
      },
    },
    store: makeStore(),
  })
  const response = await routeOf(routes, ROUTE_PATHS.report).handler({})
  assert.equal(response.status, 500)
  assert.equal(response.json.code, 'INTERNAL_ERROR')
  assert.equal(response.json.error.includes('scan failed'), false)
})

test('toggle validates id / hibernated / expectedSha256', async () => {
  const routes = createRoutes({ service: makeService([makeSkill()]), store: makeStore() })
  const toggle = routeOf(routes, ROUTE_PATHS.toggle)
  assert.equal((await toggle.handler({ hibernated: true })).json.code, 'INVALID_INPUT')
  assert.equal((await toggle.handler({ id: 'user-dsh::alpha' })).json.code, 'INVALID_INPUT')
  assert.equal((await toggle.handler({ id: 'user-dsh::alpha', hibernated: 'yes' })).json.code, 'INVALID_INPUT')
  assert.equal(
    (await toggle.handler({ id: 'user-dsh::alpha', hibernated: true, expectedSha256: 'not-a-hash' })).status,
    400,
  )
})

test('toggle distinguishes unknown, shadowed and read-only skills', async () => {
  const store = makeStore()
  const unknown = createRoutes({ service: makeService([makeSkill()]), store })
  const notFound = await routeOf(unknown, ROUTE_PATHS.toggle).handler({ id: 'user-dsh::missing', hibernated: true })
  assert.equal(notFound.status, 404)
  assert.equal(notFound.json.code, 'SKILL_NOT_FOUND')

  const readonlyService = makeService([
    makeSkill({ id: 'plugin::alpha', canToggle: false, readOnlyReason: 'plugin-provided', readOnlyMessage: '插件附带只读' }),
  ])
  const readonly = createRoutes({ service: readonlyService, store })
  const refused = await routeOf(readonly, ROUTE_PATHS.toggle).handler({ id: 'plugin::alpha', hibernated: true })
  assert.equal(refused.status, 403)
  assert.equal(refused.json.code, 'READONLY_SKILL')
  assert.equal(refused.json.error, '插件附带只读')

  const shadowedService = makeService([makeSkill({ shadowed: true })])
  const shadowed = createRoutes({ service: shadowedService, store })
  const shadowedResult = await routeOf(shadowed, ROUTE_PATHS.toggle).handler({ id: 'user-dsh::alpha', hibernated: true })
  assert.equal(shadowedResult.status, 403)
  assert.equal(store.calls.length, 0)
})

test('toggle writes once with the live path, expected hash and writable roots', async () => {
  const store = makeStore()
  const routes = createRoutes({ service: makeService([makeSkill()]), store })
  const response = await routeOf(routes, ROUTE_PATHS.toggle).handler({
    id: 'user-dsh::alpha',
    hibernated: true,
    expectedSha256: 'A'.repeat(64),
  })
  assert.equal(response.status, 200)
  assert.equal(response.json.ok, true)
  assert.equal(response.json.snapshotId, 'snap-1')
  assert.equal(response.json.changed, true)
  assert.equal(response.json.applied.hibernated, true)
  assert.ok(response.json.hotReloadHint.includes('/alpha'))
  assert.equal(store.calls.length, 1)
  assert.equal(store.calls[0].mutations.length, 1)
  assert.equal(store.calls[0].mutations[0].path, '/skills/alpha/SKILL.md')
  assert.deepEqual(store.calls[0].options.allowedRoots, ['/skills'])
  assert.equal(store.calls[0].mutations[0].expectedSha256, 'a'.repeat(64))
})

test('toggle is a no-op when the skill is already in the requested state', async () => {
  const store = makeStore()
  const routes = createRoutes({ service: makeService([makeSkill({ modelInvocable: false, status: 'hibernated' })]), store })
  const response = await routeOf(routes, ROUTE_PATHS.toggle).handler({ id: 'user-dsh::alpha', hibernated: true })
  assert.equal(response.status, 200)
  assert.equal(response.json.changed, false)
  assert.equal(response.json.snapshotId, null)
  assert.equal(store.calls.length, 0)
})

test('toggle maps a store conflict to 409 SKILL_CONFLICT', async () => {
  const store = makeStore({
    applyBatch: async () => {
      throw new SkillWriteError('SKILL_CONFLICT', '文件被外部修改', { status: 409 })
    },
  })
  const routes = createRoutes({ service: makeService([makeSkill()]), store })
  const response = await routeOf(routes, ROUTE_PATHS.toggle).handler({ id: 'user-dsh::alpha', hibernated: true })
  assert.equal(response.status, 409)
  assert.equal(response.json.code, 'SKILL_CONFLICT')
})

test('batch-toggle validates the 1..100 deduplicated id contract', async () => {
  const routes = createRoutes({ service: makeService([makeSkill()]), store: makeStore() })
  const batch = routeOf(routes, ROUTE_PATHS.batchToggle)
  assert.equal((await batch.handler({ ids: [], hibernated: true })).json.code, 'INVALID_INPUT')
  assert.equal((await batch.handler({ ids: ['a', 'a'], hibernated: true })).json.code, 'INVALID_INPUT')
  assert.equal((await batch.handler({ ids: ['a'], hibernated: 1 })).json.code, 'INVALID_INPUT')
  const tooMany = Array.from({ length: 101 }, (_, index) => 'id-' + index)
  assert.equal((await batch.handler({ ids: tooMany, hibernated: true })).json.code, 'INVALID_INPUT')
})

test('batch-toggle rejects the whole batch when one target is missing or read-only', async () => {
  const store = makeStore()
  const service = makeService([
    makeSkill(),
    makeSkill({ id: 'plugin::beta', name: 'beta', canToggle: false, readOnlyReason: 'bundled', readOnlyMessage: '内置只读' }),
  ])
  const routes = createRoutes({ service, store })
  const batch = routeOf(routes, ROUTE_PATHS.batchToggle)
  const readOnly = await batch.handler({ ids: ['user-dsh::alpha', 'plugin::beta'], hibernated: true })
  assert.equal(readOnly.status, 403)
  assert.equal(readOnly.json.code, 'READONLY_SKILL')
  assert.equal(readOnly.json.failures.length, 1)
  assert.equal(store.calls.length, 0)

  const missing = await batch.handler({ ids: ['user-dsh::alpha', 'user-dsh::nope'], hibernated: true })
  assert.equal(missing.status, 404)
  assert.equal(missing.json.code, 'SKILL_NOT_FOUND')
  assert.equal(store.calls.length, 0)
})

test('batch-toggle writes one snapshot covering every writable target', async () => {
  const store = makeStore()
  const service = makeService([
    makeSkill(),
    makeSkill({ id: 'user-dsh::beta', name: 'beta', path: '/skills/beta/SKILL.md' }),
  ])
  const routes = createRoutes({ service, store })
  const response = await routeOf(routes, ROUTE_PATHS.batchToggle).handler({
    ids: ['user-dsh::alpha', 'user-dsh::beta'],
    hibernated: true,
  })
  assert.equal(response.status, 200)
  assert.equal(response.json.changedCount, 2)
  assert.equal(response.json.snapshotId, 'snap-1')
  assert.equal(store.calls.length, 1)
  assert.equal(store.calls[0].mutations.length, 2)
  assert.ok(store.calls[0].options.summary.includes('批量常驻休眠'))
})

test('batch-toggle reports a zero-change no-op without writing', async () => {
  const store = makeStore()
  const service = makeService([
    makeSkill({ modelInvocable: false, status: 'hibernated' }),
    makeSkill({ id: 'user-dsh::beta', name: 'beta', modelInvocable: false, status: 'hibernated' }),
  ])
  const routes = createRoutes({ service, store })
  const response = await routeOf(routes, ROUTE_PATHS.batchToggle).handler({
    ids: ['user-dsh::alpha', 'user-dsh::beta'],
    hibernated: true,
  })
  assert.equal(response.status, 200)
  assert.equal(response.json.changedCount, 0)
  assert.equal(response.json.snapshotId, null)
  assert.equal(store.calls.length, 0)
})

test('undo validates the snapshot id and maps 404 / 409 contract errors', async () => {
  const invalidRoutes = createRoutes({ service: makeService([makeSkill()]), store: makeStore() })
  const invalid = await routeOf(invalidRoutes, ROUTE_PATHS.undo).handler({ snapshotId: '../escape' })
  assert.equal(invalid.status, 400)
  assert.equal(invalid.json.code, 'INVALID_INPUT')

  const missingStore = makeStore({
    undo: async () => {
      throw new SkillWriteError('SNAPSHOT_NOT_FOUND', '没有快照', { status: 404 })
    },
  })
  const missing = await routeOf(createRoutes({ service: makeService([]), store: missingStore }), ROUTE_PATHS.undo).handler({})
  assert.equal(missing.status, 404)
  assert.equal(missing.json.code, 'SNAPSHOT_NOT_FOUND')

  const conflictStore = makeStore({
    undo: async () => {
      throw new SkillWriteError('UNDO_CONFLICT', '文件被外部修改', { status: 409 })
    },
  })
  const conflict = await routeOf(
    createRoutes({ service: makeService([makeSkill()]), store: conflictStore }),
    ROUTE_PATHS.undo,
  ).handler({})
  assert.equal(conflict.status, 409)
  assert.equal(conflict.json.code, 'UNDO_CONFLICT')
  assert.equal(conflict.json.canForceRevert, false)
})

test('undo returns the restored snapshot, count and a fresh report', async () => {
  const store = makeStore()
  const routes = createRoutes({ service: makeService([makeSkill()]), store })
  const response = await routeOf(routes, ROUTE_PATHS.undo).handler({})
  assert.equal(response.status, 200)
  assert.equal(response.json.ok, true)
  assert.equal(response.json.restoredSnapshotId, 'snap-1')
  assert.equal(response.json.restoredCount, 1)
  assert.ok(response.json.hotReloadHint.includes('无需重启'))
  assert.ok(response.json.report)
  assert.equal(store.calls.length, 1)
})

test('apply mounts auth:required only on write routes and captures/disposes live skills & agentPresets', async () => {
  const registrations = []
  const disposers = {}
  const scopeSym = Symbol('preset-key')
  let acquired = 0
  let disposedLease = 0
  let receivedScope
  const liveSkills = {
    snapshot: async (opts) => {
      receivedScope = opts.scope
      return { complete: true, skills: [{ name: 'live-injected', description: 'Live.', source: 'bundled' }] }
    },
  }
  const livePresets = {
    acquireScope: async () => {
      acquired += 1
      return {
        key: scopeSym,
        [Symbol.asyncDispose]: async () => {
          disposedLease += 1
        },
      }
    },
  }
  const webServer = {
    register: (entry) => {
      registrations.push(entry)
      return () => {}
    },
  }
  const ctx = {
    logger: { warn: () => {} },
    get: () => undefined,
    inject: (deps, cb) => {
      const name = deps[0]
      if (name === 'webServer') cb({ webServer })
      if (name === 'skills') {
        cb({
          skills: liveSkills,
          effect: () => {
            throw new Error('effect unsupported')
          },
          on: (event, fn) => {
            if (event === 'dispose') disposers.skills = fn
          },
        })
      }
      if (name === 'agentPresets') {
        cb({
          agentPresets: livePresets,
          on: (event, fn) => {
            if (event === 'dispose') disposers.agentPresets = fn
          },
        })
      }
    },
  }
  apply(ctx, { home: process.cwd(), cwd: process.cwd() })
  assert.equal(registrations.length, 4)
  const byPath = new Map(registrations.map((r) => [r.path, r]))
  assert.equal(byPath.get(ROUTE_PATHS.report).auth, undefined)
  assert.equal(byPath.get(ROUTE_PATHS.toggle).auth, 'required')
  assert.equal(byPath.get(ROUTE_PATHS.batchToggle).auth, 'required')
  assert.equal(byPath.get(ROUTE_PATHS.undo).auth, 'required')
  assert.equal(typeof disposers.skills, 'function')
  assert.equal(typeof disposers.agentPresets, 'function')

  // Invoke GET /report handler to confirm live skills + agentPresets scope were wired
  const req = Object.assign(new EventEmitter(), {
    method: 'GET',
    url: ROUTE_PATHS.report,
    headers: { host: '127.0.0.1:4319' },
    socket: { remoteAddress: '127.0.0.1' },
  })
  let body = ''
  const res = {
    writableEnded: false,
    writeHead: () => {},
    end: (chunk = '') => {
      body = chunk
      res.writableEnded = true
    },
  }
  await byPath.get(ROUTE_PATHS.report).handler(req, res)
  const json = JSON.parse(body)
  assert.equal(acquired, 1)
  assert.equal(disposedLease, 1)
  assert.equal(receivedScope, scopeSym)
  assert.ok(json.skills.some((s) => s.name === 'live-injected'))

  // After dispose hook fires, live reference is released
  disposers.skills()
  disposers.agentPresets()
})
