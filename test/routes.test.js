import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SkillWriteError } from '../lib/frontmatter.js'
import { createProtectionStore, fingerprintPath } from '../lib/protection.js'
import { apply, createSkillService } from '../lib/index.js'
import {
  GITHUB_REPO_SLUG,
  GITHUB_STARS_TTL_MS,
  ROUTE_PATHS,
  createRoutes,
  fetchGithubStars,
  readGithubStarsCache,
  writeGithubStarsCache,
} from '../lib/routes.js'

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
    usage: '/api/skill-slim/usage',
    toggle: '/api/skill-slim/toggle',
    batchToggle: '/api/skill-slim/batch-toggle',
    undo: '/api/skill-slim/undo',
    protect: '/api/skill-slim/protect',
    protectReset: '/api/skill-slim/protect-reset',
    installSister: '/api/skill-slim/install-sister',
    githubStars: '/api/skill-slim/github-stars',
  })
})

test('routes declare the host identity policy: report, usage and github-stars optional, writes required', () => {
  const routes = createRoutes({ service: makeService([makeSkill()]), store: makeStore() })
  assert.equal(routes.length, 9)
  assert.equal(routeOf(routes, ROUTE_PATHS.report).hostIdentity, 'optional')
  assert.equal(routeOf(routes, ROUTE_PATHS.usage).hostIdentity, 'optional')
  assert.equal(routeOf(routes, ROUTE_PATHS.githubStars).hostIdentity, 'optional')
  assert.equal(routeOf(routes, ROUTE_PATHS.githubStars).method, 'GET')
  for (const path of [
    ROUTE_PATHS.toggle,
    ROUTE_PATHS.batchToggle,
    ROUTE_PATHS.undo,
    ROUTE_PATHS.protect,
    ROUTE_PATHS.protectReset,
    ROUTE_PATHS.installSister,
  ]) {
    assert.equal(routeOf(routes, path).hostIdentity, 'required', path + ' must keep required host identity')
  }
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
  assert.equal(registrations.length, 9)
  const byPath = new Map(registrations.map((r) => [r.path, r]))
  assert.equal(byPath.get(ROUTE_PATHS.report).auth, undefined)
  assert.equal(byPath.get(ROUTE_PATHS.githubStars).auth, undefined)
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
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(json.version, pkg.version)
  assert.equal(acquired, 1)
  assert.equal(disposedLease, 1)
  assert.equal(receivedScope, scopeSym)
  assert.ok(json.skills.some((s) => s.name === 'live-injected'))

  // After dispose hook fires, live reference is released
  disposers.skills()
  disposers.agentPresets()
})

function makeProtectionStub(overrides = {}) {
  return {
    readStatus: async () => ({ available: true, corrupted: false, count: 0, error: null }),
    isProtectedPath: async () => false,
    listStatus: async () => {
      const status = typeof overrides.readStatus === 'function'
        ? await overrides.readStatus()
        : { available: true, corrupted: false, count: 0, error: null }
      return {
        ok: status.available !== false && status.corrupted !== true,
        status,
        fingerprints: Array.isArray(overrides.fingerprints) ? overrides.fingerprints : [],
      }
    },
    setProtected: async () => ({ ok: true }),
    resetCorrupted: async () => ({ ok: true }),
    ...overrides,
  }
}

function usagePayload(tag) {
  return {
    generatedAt: '2026-12-24T00:00:00.000Z',
    windowDays: 30,
    coverage: { status: 'complete', tag },
    bySkillName: {},
    unknownNameCalls: [],
    tag,
  }
}

test('GET usage serves 60s cache hits, refresh=1 cooldown, TTL expiry and never runs from report', async () => {
  let usageCalls = 0
  let reportCalls = 0
  let clock = Date.parse('2026-12-24T00:00:00.000Z')
  const routes = createRoutes({
    service: {
      buildReport: async () => {
        reportCalls += 1
        return { skills: [], roots: [] }
      },
      buildUsage: async () => {
        usageCalls += 1
        return usagePayload('scan-' + usageCalls)
      },
    },
    now: () => new Date(clock),
  })
  const usage = routeOf(routes, ROUTE_PATHS.usage).handler
  const report = routeOf(routes, ROUTE_PATHS.report).handler

  const first = await usage({})
  assert.equal(first.status, 200)
  assert.equal(first.json.ok, true)
  assert.equal(first.json.cached, false)
  assert.equal(first.json.tag, 'scan-1')
  assert.equal(usageCalls, 1)

  const hit = await usage({})
  assert.equal(hit.status, 200)
  assert.equal(hit.json.cached, true)
  assert.equal(hit.json.tag, 'scan-1')
  assert.equal(usageCalls, 1)

  const cooledDown = await usage({ refresh: '1' })
  assert.equal(cooledDown.status, 200)
  assert.equal(cooledDown.json.cached, true)
  assert.equal(cooledDown.json.tag, 'scan-1')
  assert.equal(usageCalls, 1)

  clock += 4999
  const stillCooling = await usage({ refresh: '1' })
  assert.equal(stillCooling.json.cached, true)
  assert.equal(usageCalls, 1)

  clock += 1
  const refreshed = await usage({ refresh: '1' })
  assert.equal(refreshed.status, 200)
  assert.equal(refreshed.json.cached, false)
  assert.equal(refreshed.json.tag, 'scan-2')
  assert.equal(usageCalls, 2)

  clock += 59999
  const nearExpiry = await usage({})
  assert.equal(nearExpiry.json.cached, true)
  assert.equal(usageCalls, 2)

  clock += 2
  const expired = await usage({})
  assert.equal(expired.json.cached, false)
  assert.equal(expired.json.tag, 'scan-3')
  assert.equal(usageCalls, 3)

  const rep1 = await report({})
  const rep2 = await report({ refresh: '1' })
  assert.equal(rep1.status, 200)
  assert.equal(rep2.status, 200)
  assert.equal(reportCalls, 2)
  assert.equal(usageCalls, 3, 'GET report must never trigger buildUsage')
})

test('GET usage shares concurrent scans including refresh=1 via single-flight and honors cooldown', async () => {
  let usageCalls = 0
  const resolvers = []
  const routes = createRoutes({
    service: {
      buildReport: async () => ({ skills: [], roots: [] }),
      buildUsage: () => {
        usageCalls += 1
        const tag = 'scan-' + usageCalls
        return new Promise((resolvePromise) => {
          resolvers.push(() => resolvePromise(usagePayload(tag)))
        })
      },
    },
  })
  const usage = routeOf(routes, ROUTE_PATHS.usage).handler
  const p1 = usage({})
  const p2 = usage({})
  await new Promise((resolveNow) => setImmediate(resolveNow))
  assert.equal(usageCalls, 1)
  const p3 = usage({ refresh: '1' })
  await new Promise((resolveNow) => setImmediate(resolveNow))
  assert.equal(usageCalls, 1)
  for (const done of resolvers) done()
  const [r1, r2, r3] = await Promise.all([p1, p2, p3])
  assert.equal(r1.status, 200)
  assert.equal(r2.status, 200)
  assert.equal(r3.status, 200)
  assert.equal(r1.json.tag, 'scan-1')
  assert.equal(r2.json.tag, 'scan-1')
  assert.equal(r3.json.tag, 'scan-1')
  assert.equal(r3.json.cached, false)
  const after = await usage({})
  assert.equal(after.json.cached, true)
  assert.equal(usageCalls, 1)
  const afterRefresh = await usage({ refresh: '1' })
  assert.equal(afterRefresh.json.cached, true)
  assert.equal(afterRefresh.json.tag, 'scan-1')
  assert.equal(usageCalls, 1)
})

test('GET usage degrades a throwing buildUsage to honest unknown coverage', async () => {
  const routes = createRoutes({
    service: {
      buildReport: async () => ({ skills: [], roots: [] }),
      buildUsage: async () => {
        throw new Error('boom')
      },
    },
  })
  const result = await routeOf(routes, ROUTE_PATHS.usage).handler({})
  assert.equal(result.status, 200)
  assert.equal(result.json.coverage.status, 'unknown')
  assert.equal(result.json.coverage.unknown, true)
})

async function makeProtectionFixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'slim-routes-prot-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const alphaDir = join(root, 'skills', 'alpha')
  await mkdir(alphaDir, { recursive: true })
  const alphaPath = join(alphaDir, 'SKILL.md')
  await writeFile(alphaPath, '---\nname: alpha\ndescription: A.\n---\n', 'utf8')
  const dataRoot = join(root, 'data')
  await mkdir(dataRoot, { recursive: true })
  const protection = createProtectionStore({ dataRoot })
  return { root, dataRoot, alphaPath, protection }
}

test('POST protect adds and removes protection with a refreshed report; readonly and missing rejected', async (t) => {
  const fixture = await makeProtectionFixture(t)
  const service = {
    buildReport: async () => ({
      roots: [{ source: 'user-dsh', path: join(fixture.root, 'skills'), writable: true }],
      skills: [
        makeSkill({
          path: fixture.alphaPath,
          protected: await fixture.protection.isProtectedPath(fixture.alphaPath),
        }),
        makeSkill({
          id: 'plugin::ro',
          name: 'ro',
          path: join(fixture.root, 'ro.md'),
          canToggle: false,
          readOnlyReason: 'plugin-provided',
          readOnlyMessage: '插件附带只读',
        }),
      ],
    }),
  }
  const routes = createRoutes({ service, protection: fixture.protection })
  const protect = routeOf(routes, ROUTE_PATHS.protect).handler

  const added = await protect({ id: 'user-dsh::alpha', protected: true })
  assert.equal(added.status, 200)
  assert.equal(added.json.ok, true)
  assert.equal(added.json.protected, true)
  assert.equal(added.json.report.skills.find((row) => row.id === 'user-dsh::alpha').protected, true)
  assert.equal((await fixture.protection.readStatus()).count, 1)
  assert.equal(await fixture.protection.isProtectedPath(fixture.alphaPath), true)

  const removed = await protect({ id: 'user-dsh::alpha', protected: false })
  assert.equal(removed.status, 200)
  assert.equal(removed.json.protected, false)
  assert.equal(added.json.report.skills.length, 2)
  assert.equal(removed.json.report.skills.find((row) => row.id === 'user-dsh::alpha').protected, false)
  assert.equal(await fixture.protection.isProtectedPath(fixture.alphaPath), false)

  const ro = await protect({ id: 'plugin::ro', protected: true })
  assert.equal(ro.status, 403)
  assert.equal(ro.json.code, 'READONLY_SKILL')

  const missing = await protect({ id: 'missing', protected: true })
  assert.equal(missing.status, 404)
  assert.equal(missing.json.code, 'SKILL_NOT_FOUND')
})

test('POST protect fails closed with 503 on a corrupt list and protect-reset requires confirm: true', async (t) => {
  const fixture = await makeProtectionFixture(t)
  const filePath = join(fixture.dataRoot, 'protected.json')
  await writeFile(filePath, '{ broken json', 'utf8')
  const routes = createRoutes({
    service: makeService([makeSkill({ path: fixture.alphaPath })]),
    protection: fixture.protection,
  })
  const protect = routeOf(routes, ROUTE_PATHS.protect).handler
  const protectReset = routeOf(routes, ROUTE_PATHS.protectReset).handler

  for (const flag of [true, false]) {
    const refused = await protect({ id: 'user-dsh::alpha', protected: flag })
    assert.equal(refused.status, 503)
    assert.equal(refused.json.code, 'PROTECTION_UNAVAILABLE')
  }
  assert.equal(await readFile(filePath, 'utf8'), '{ broken json')

  for (const body of [{}, { confirm: false }, { confirm: 'true' }]) {
    const bad = await protectReset(body)
    assert.equal(bad.status, 400)
    assert.equal(bad.json.code, 'INVALID_INPUT')
  }

  const reset = await protectReset({ confirm: true })
  assert.equal(reset.status, 200)
  assert.equal(reset.json.ok, true)
  assert.equal(reset.json.reset, true)
  assert.deepEqual(await fixture.protection.readStatus(), {
    available: true,
    corrupted: false,
    count: 0,
    error: null,
  })

  const afterAdd = await protect({ id: 'user-dsh::alpha', protected: true })
  assert.equal(afterAdd.status, 200)
  assert.equal(await fixture.protection.isProtectedPath(fixture.alphaPath), true)
})

test('toggle and batch-toggle block protected hibernation with 409 and corrupt protection with 503', async () => {
  const protectedSkill = makeSkill({ protected: true })
  const store = makeStore()
  const routesProtected = createRoutes({
    service: makeService([protectedSkill]),
    store,
    protection: makeProtectionStub({ isProtectedPath: async () => true }),
  })
  const toggleProtected = await routeOf(routesProtected, ROUTE_PATHS.toggle).handler({
    id: protectedSkill.id,
    hibernated: true,
  })
  assert.equal(toggleProtected.status, 409)
  assert.equal(toggleProtected.json.code, 'PROTECTED_SKILL')

  const batchProtected = await routeOf(routesProtected, ROUTE_PATHS.batchToggle).handler({
    ids: [protectedSkill.id],
    hibernated: true,
  })
  assert.equal(batchProtected.status, 409)
  assert.equal(batchProtected.json.code, 'PROTECTED_SKILL')
  assert.ok(batchProtected.json.failures.some((item) => item.code === 'PROTECTED_SKILL'))
  assert.equal(store.calls.length, 0)

  const storeCorrupt = makeStore()
  const corruptProtection = makeProtectionStub({
    readStatus: async () => ({ available: false, corrupted: true, count: 0, error: 'JSON broken' }),
  })
  const routesCorrupt = createRoutes({
    service: makeService([protectedSkill]),
    store: storeCorrupt,
    protection: corruptProtection,
  })
  const toggleCorrupt = await routeOf(routesCorrupt, ROUTE_PATHS.toggle).handler({
    id: protectedSkill.id,
    hibernated: true,
  })
  assert.equal(toggleCorrupt.status, 503)
  assert.equal(toggleCorrupt.json.code, 'PROTECTION_UNAVAILABLE')
  const batchCorrupt = await routeOf(routesCorrupt, ROUTE_PATHS.batchToggle).handler({
    ids: [protectedSkill.id],
    hibernated: true,
  })
  assert.equal(batchCorrupt.status, 503)
  assert.equal(batchCorrupt.json.code, 'PROTECTION_UNAVAILABLE')
  assert.equal(storeCorrupt.calls.length, 0)
})

test('toggle and batch-toggle allow restoring resident even for protected skills or a corrupt list', async () => {
  const sleepingProtected = makeSkill({ modelInvocable: false, status: 'hibernated', protected: true })
  const store = makeStore()
  const routes = createRoutes({
    service: makeService([sleepingProtected]),
    store,
    protection: makeProtectionStub({
      readStatus: async () => ({ available: false, corrupted: true, count: 0, error: 'broken' }),
      isProtectedPath: async () => true,
    }),
  })
  const toggled = await routeOf(routes, ROUTE_PATHS.toggle).handler({ id: sleepingProtected.id, hibernated: false })
  assert.equal(toggled.status, 200)
  assert.equal(toggled.json.changed, true)
  assert.equal(store.calls.length, 1)

  const batched = await routeOf(routes, ROUTE_PATHS.batchToggle).handler({
    ids: [sleepingProtected.id],
    hibernated: false,
  })
  assert.equal(batched.status, 200)
  assert.equal(store.calls.length, 2)
})

test('undo blocks restoring hibernation on a protected skill (409), corrupt list (503) and allows safe undo', async () => {
  const skill = makeSkill({ modelInvocable: false, status: 'hibernated' })
  const fp = await fingerprintPath(skill.path)
  const rawBase64 = Buffer.from('---\nname: alpha\ndescription: A.\n"disable-model-invocation": yes\n---\n', 'utf8').toString('base64')
  const afterBase64 = Buffer.from('---\nname: alpha\ndescription: A.\n---\nBody mentions disable-model-invocation: true\n', 'utf8').toString('base64')
  let undoCalls = 0
  const store = makeStore({
    readSnapshot: async () => ({ id: 'snap-1', entries: [{ path: skill.path, rawBase64, afterBase64 }] }),
    undo: async (snapshotId) => {
      undoCalls += 1
      return { snapshot: { id: snapshotId ?? 'snap-1' }, restoredCount: 1, changed: true, alreadyRestored: false }
    },
  })
  const protectedRoutes = createRoutes({
    service: makeService([skill]),
    store,
    protection: makeProtectionStub({ fingerprints: [fp] }),
  })
  const blocked = await routeOf(protectedRoutes, ROUTE_PATHS.undo).handler({ snapshotId: 'snap-1' })
  assert.equal(blocked.status, 409)
  assert.equal(blocked.json.code, 'PROTECTED_SKILL')
  assert.equal(undoCalls, 0)

  const corruptRoutes = createRoutes({
    service: makeService([skill]),
    store,
    protection: makeProtectionStub({
      readStatus: async () => ({ available: false, corrupted: true, count: 0, error: 'broken' }),
    }),
  })
  const blockedCorrupt = await routeOf(corruptRoutes, ROUTE_PATHS.undo).handler({ snapshotId: 'snap-1' })
  assert.equal(blockedCorrupt.status, 503)
  assert.equal(blockedCorrupt.json.code, 'PROTECTION_UNAVAILABLE')
  assert.equal(undoCalls, 0)

  const safeRoutes = createRoutes({
    service: makeService([skill]),
    store,
    protection: makeProtectionStub(),
  })
  const allowed = await routeOf(safeRoutes, ROUTE_PATHS.undo).handler({ snapshotId: 'snap-1' })
  assert.equal(allowed.status, 200)
  assert.equal(allowed.json.restoredCount, 1)
  assert.equal(undoCalls, 1)
})

test('batch-toggle validates expectedHashes format and passes hashes through to conflict checks', async () => {
  const currentHash = 'a'.repeat(64)
  const store = makeStore()
  const guardedStore = {
    calls: store.calls,
    applyBatch: async (mutations, options) => {
      for (const mutation of mutations) {
        if (mutation.expectedSha256 !== currentHash) {
          throw new SkillWriteError('SKILL_CONFLICT', '文件已被外部修改，请刷新后重试', { status: 409 })
        }
      }
      return store.applyBatch(mutations, options)
    },
  }
  const routes = createRoutes({ service: makeService([makeSkill({ fileSha256: currentHash })]), store: guardedStore })
  const batch = routeOf(routes, ROUTE_PATHS.batchToggle).handler

  for (const expectedHashes of [
    { 'user-dsh::alpha': 'not-a-sha' },
    { 'user-dsh::alpha': 'g'.repeat(64) },
    { '': currentHash },
    ['x'],
  ]) {
    const bad = await batch({ ids: ['user-dsh::alpha'], hibernated: true, expectedHashes })
    assert.equal(bad.status, 400)
    assert.equal(bad.json.code, 'INVALID_INPUT')
  }
  assert.equal(store.calls.length, 0)

  const stale = await batch({
    ids: ['user-dsh::alpha'],
    hibernated: true,
    expectedHashes: { 'user-dsh::alpha': 'b'.repeat(64) },
  })
  assert.equal(stale.status, 409)
  assert.equal(stale.json.code, 'SKILL_CONFLICT')
  assert.equal(store.calls.length, 0)

  const fresh = await batch({
    ids: ['user-dsh::alpha'],
    hibernated: true,
    expectedHashes: { 'user-dsh::alpha': 'A'.repeat(64) },
  })
  assert.equal(fresh.status, 200)
  assert.equal(fresh.json.changedCount, 1)
  assert.equal(store.calls.length, 1)
  assert.equal(store.calls[0].mutations[0].expectedSha256, currentHash)
})

test('toggle and batch-toggle give honest hibernation hints when userInvocable is false', async () => {
  const manualBlocked = makeSkill({ userInvocable: false })
  const toggleStore = makeStore()
  const toggleRoutes = createRoutes({ service: makeService([manualBlocked]), store: toggleStore })
  const toggled = await routeOf(toggleRoutes, ROUTE_PATHS.toggle).handler({
    id: manualBlocked.id,
    hibernated: true,
  })
  assert.equal(toggled.status, 200)
  assert.equal(toggled.json.hotReloadHint.includes('仍可输入'), false)
  assert.equal(toggled.json.hotReloadHint.includes('仍可随时输入'), false)
  assert.ok(toggled.json.hotReloadHint.includes('禁用 /alpha 手动唤起'))
  assert.ok(toggled.json.hotReloadHint.includes('无法通过模型或斜杠命令触发'))

  const normalToggle = await routeOf(
    createRoutes({ service: makeService([makeSkill({ userInvocable: true })]), store: makeStore() }),
    ROUTE_PATHS.toggle,
  ).handler({ id: 'user-dsh::alpha', hibernated: true })
  assert.ok(normalToggle.json.hotReloadHint.includes('仍可随时输入 /alpha 手动唤起'))

  const batchRoutes = createRoutes({
    service: makeService([
      makeSkill({ userInvocable: false }),
      makeSkill({ id: 'user-dsh::beta', name: 'beta', path: '/skills/beta/SKILL.md', userInvocable: true }),
    ]),
    store: makeStore(),
  })
  const batched = await routeOf(batchRoutes, ROUTE_PATHS.batchToggle).handler({
    ids: ['user-dsh::alpha', 'user-dsh::beta'],
    hibernated: true,
  })
  assert.equal(batched.status, 200)
  assert.ok(batched.json.hotReloadHint.includes('1 个技能不支持 /技能名 手动唤起'))
  assert.ok(batched.json.hotReloadHint.includes('无法触发'))
})

test('POST install-sister ignores malicious body package names and returns application & sisterPlugin on success', async () => {
  const receivedArgs = []
  const routes = createRoutes({
    service: {
      buildReport: async () => ({ skills: [], roots: [] }),
      probeDirectSisterInstall: () => ({ supported: true, canDirectInstall: true, reason: 'ok' }),
      installSister: (...args) => {
        receivedArgs.push(args)
        return Promise.resolve({
          ok: true,
          packageName: 'dsh-plugin-slim',
          application: 'applied',
          installedVersion: '0.4.0',
          sisterPlugin: { packageName: 'dsh-plugin-slim', installed: true },
          hotReloadHint: 'installed',
        })
      },
    },
  })
  const install = routeOf(routes, ROUTE_PATHS.installSister).handler
  const response = await install({
    packageName: 'evil-package',
    name: '../../evil',
    installCommand: 'rm -rf /',
  })
  assert.equal(response.status, 200)
  assert.equal(response.json.ok, true)
  assert.equal(response.json.packageName, 'dsh-plugin-slim')
  assert.equal(response.json.application, 'applied')
  assert.deepEqual(response.json.sisterPlugin, { packageName: 'dsh-plugin-slim', installed: true })
  assert.deepEqual(receivedArgs, [[]])
})

test('POST install-sister rejects concurrent calls with 409 INSTALL_BUSY and releases the lock', async () => {
  let releaseInstall
  let calls = 0
  const routes = createRoutes({
    service: {
      buildReport: async () => ({ skills: [], roots: [] }),
      probeDirectSisterInstall: () => ({ supported: true, canDirectInstall: true, reason: 'ok' }),
      installSister: () => {
        calls += 1
        return new Promise((resolvePromise) => {
          releaseInstall = () =>
            resolvePromise({
              ok: true,
              packageName: 'dsh-plugin-slim',
              application: 'restart-required',
              sisterPlugin: { packageName: 'dsh-plugin-slim', installed: false },
            })
        })
      },
    },
  })
  const install = routeOf(routes, ROUTE_PATHS.installSister).handler
  const firstPromise = install({})
  await new Promise((resolveNow) => setImmediate(resolveNow))
  const busy = await install({})
  assert.equal(busy.status, 409)
  assert.equal(busy.json.code, 'INSTALL_BUSY')
  releaseInstall()
  const first = await firstPromise
  assert.equal(first.status, 200)
  assert.equal(first.json.application, 'restart-required')
  assert.equal(calls, 1)

  const after = install({})
  assert.equal(calls, 2)
  releaseInstall()
  assert.equal((await after).status, 200)
})

test('POST install-sister maps unsupported (501), already installed (409) and exceptions (502)', async () => {
  const unsupportedProbe = createRoutes({
    service: {
      buildReport: async () => ({ skills: [], roots: [] }),
      probeDirectSisterInstall: () => ({ supported: false, canDirectInstall: false, reason: 'no-plugin-manager' }),
      installSister: async () => ({ ok: true }),
    },
  })
  const unsupported1 = await routeOf(unsupportedProbe, ROUTE_PATHS.installSister).handler({})
  assert.equal(unsupported1.status, 501)
  assert.equal(unsupported1.json.code, 'INSTALL_UNSUPPORTED')
  assert.ok(unsupported1.json.installCommand.includes('dsh-plugin-slim'))

  const unsupportedResult = createRoutes({
    service: {
      buildReport: async () => ({ skills: [], roots: [] }),
      probeDirectSisterInstall: () => ({ supported: true, canDirectInstall: true, reason: 'ok' }),
      installSister: async () => ({ ok: false, code: 'INSTALL_UNSUPPORTED', reason: 'no-install-method' }),
    },
  })
  const unsupported2 = await routeOf(unsupportedResult, ROUTE_PATHS.installSister).handler({})
  assert.equal(unsupported2.status, 501)
  assert.equal(unsupported2.json.code, 'INSTALL_UNSUPPORTED')

  const alreadyRoutes = createRoutes({
    service: {
      buildReport: async () => ({ skills: [], roots: [] }),
      probeDirectSisterInstall: () => ({ supported: true, canDirectInstall: true, reason: 'ok' }),
      installSister: async () => ({ ok: false, code: 'ALREADY_INSTALLED' }),
      sisterPlugin: async () => ({
        packageName: 'dsh-plugin-slim',
        installed: true,
        installCommand: 'dsh plugin --profile desktop add dsh-plugin-slim',
      }),
    },
  })
  const already = await routeOf(alreadyRoutes, ROUTE_PATHS.installSister).handler({})
  assert.equal(already.status, 409)
  assert.equal(already.json.code, 'ALREADY_INSTALLED')
  assert.equal(already.json.sisterPlugin.installed, true)

  const throwingRoutes = createRoutes({
    service: {
      buildReport: async () => ({ skills: [], roots: [] }),
      probeDirectSisterInstall: () => ({ supported: true, canDirectInstall: true, reason: 'ok' }),
      installSister: async () => {
        throw new Error('boom at C:\\Users\\secret\\plugin.js:1:2\n    at install (C:\\Users\\secret\\pm.js:10:5)')
      },
    },
  })
  const installThrow = routeOf(throwingRoutes, ROUTE_PATHS.installSister).handler
  const failed = await installThrow({})
  assert.equal(failed.status, 502)
  assert.equal(failed.json.code, 'INSTALL_RESULT_UNKNOWN')
  assert.equal(String(failed.json.detail ?? '').includes('C:\\'), false)
  assert.equal(String(failed.json.detail ?? '').includes('at install'), false)
  assert.ok(failed.json.installCommand.includes('dsh-plugin-slim'))
})

test('write routes share one FIFO queue; a failed write never stalls later writes', async () => {
  const events = []
  const skills = [
    makeSkill({ id: 'user-dsh::a', name: 'a', path: '/skills/a/SKILL.md' }),
    makeSkill({ id: 'user-dsh::b', name: 'b', path: '/skills/b/SKILL.md' }),
  ]
  const report = () => ({
    generatedAt: '2026-12-08T15:00:00.000Z',
    host: {},
    summary: {},
    roots: [{ source: 'user-dsh', path: '/skills', exists: true, writable: true, skillCount: 2 }],
    skills,
    latestSnapshot: null,
    warnings: [],
  })
  const routes = createRoutes({
    service: {
      buildReport: async () => {
        events.push('report')
        return report()
      },
    },
    store: {
      applyBatch: async (mutations) => {
        const id = mutations[0].id
        events.push('write-start:' + id)
        await new Promise((resolveNow) => setTimeout(resolveNow, 15))
        events.push('write-end:' + id)
        return { snapshotId: 'snap-' + id, changed: true, applied: mutations.map((m) => ({ ...m, changed: true })) }
      },
    },
  })
  const toggle = routeOf(routes, ROUTE_PATHS.toggle).handler
  const first = toggle({ id: 'user-dsh::a', hibernated: true })
  const second = toggle({ id: 'user-dsh::b', hibernated: true })
  const [ra, rb] = await Promise.all([first, second])
  assert.equal(ra.status, 200)
  assert.equal(rb.status, 200)
  const aEnd = events.indexOf('write-end:user-dsh::a')
  const bStart = events.indexOf('write-start:user-dsh::b')
  assert.ok(aEnd >= 0 && bStart > aEnd, 'second write must wait for first completion: ' + events.join(','))
  assert.ok(events.lastIndexOf('report', bStart) > aEnd, 'post-write report stays inside the queued task')

  const failingRoutes = createRoutes({
    service: { buildReport: async () => report() },
    store: {
      applyBatch: async (mutations) => {
        if (mutations[0].id === 'user-dsh::a') throw new Error('disk boom')
        return { snapshotId: 'snap-ok', changed: true, applied: mutations.map((m) => ({ ...m, changed: true })) }
      },
    },
  })
  const toggleFail = routeOf(failingRoutes, ROUTE_PATHS.toggle).handler
  const [failRes, okRes] = await Promise.all([
    toggleFail({ id: 'user-dsh::a', hibernated: true }),
    toggleFail({ id: 'user-dsh::b', hibernated: true }),
  ])
  assert.equal(failRes.status, 500)
  assert.equal(okRes.status, 200)
  assert.equal(okRes.json.snapshotId, 'snap-ok')
})

test('toggle protection re-check runs inside the write queue after a concurrent protect', async () => {
  const skill = makeSkill({ id: 'user-dsh::alpha', path: '/skills/alpha/SKILL.md' })
  const fp = await fingerprintPath(skill.path)
  const protectedFps = new Set()
  let storeCalls = 0
  const protection = {
    readStatus: async () => ({ available: true, corrupted: false, count: protectedFps.size, error: null }),
    listStatus: async () => ({
      ok: true,
      status: { available: true, corrupted: false, count: protectedFps.size, error: null },
      fingerprints: [...protectedFps],
    }),
    setProtected: async (operation) => {
      await new Promise((resolveNow) => setTimeout(resolveNow, 20))
      if (operation.protected === true) protectedFps.add(fp)
      else protectedFps.delete(fp)
      return { ok: true, status: { available: true, corrupted: false, count: protectedFps.size, error: null } }
    },
    resetCorrupted: async () => ({ ok: true }),
  }
  const service = {
    buildReport: async () => ({
      generatedAt: '2026-12-08T15:00:00.000Z',
      host: {},
      summary: {},
      roots: [{ source: 'user-dsh', path: '/skills', exists: true, writable: true }],
      skills: [{ ...skill, protected: protectedFps.has(fp) }],
      latestSnapshot: null,
      warnings: [],
    }),
  }
  const store = {
    applyBatch: async () => {
      storeCalls += 1
      return { snapshotId: 's', changed: true, applied: [] }
    },
  }
  const routes = createRoutes({ service, store, protection })
  const protect = routeOf(routes, ROUTE_PATHS.protect).handler
  const toggle = routeOf(routes, ROUTE_PATHS.toggle).handler
  const protectPromise = protect({ id: skill.id, protected: true })
  const togglePromise = toggle({ id: skill.id, hibernated: true })
  const [protectRes, toggleRes] = await Promise.all([protectPromise, togglePromise])
  assert.equal(protectRes.status, 200)
  assert.equal(toggleRes.status, 409)
  assert.equal(toggleRes.json.code, 'PROTECTED_SKILL')
  assert.equal(storeCalls, 0)
})

test('GET usage option usageMinRefreshMs overrides the 5s cooldown', async () => {
  let usageCalls = 0
  const routes = createRoutes({
    service: {
      buildReport: async () => ({ skills: [], roots: [] }),
      buildUsage: async () => {
        usageCalls += 1
        return usagePayload('scan-' + usageCalls)
      },
    },
    usageMinRefreshMs: 0,
  })
  const usage = routeOf(routes, ROUTE_PATHS.usage).handler
  const first = await usage({})
  const second = await usage({ refresh: '1' })
  assert.equal(first.json.tag, 'scan-1')
  assert.equal(second.json.tag, 'scan-2')
  assert.equal(second.json.cached, false)
  assert.equal(usageCalls, 2)
})

test('POST install-sister timeout returns 504 INSTALL_RESULT_UNKNOWN but keeps the lock until settle', async () => {
  const resolvers = []
  let calls = 0
  const routes = createRoutes({
    service: {
      buildReport: async () => ({ skills: [], roots: [] }),
      probeDirectSisterInstall: () => ({ supported: true, canDirectInstall: true, reason: 'ok' }),
      installSister: () => {
        calls += 1
        return new Promise((resolveNow) => {
          resolvers.push(resolveNow)
        })
      },
    },
    installSisterTimeoutMs: 10,
  })
  const install = routeOf(routes, ROUTE_PATHS.installSister).handler
  const timedOut = await install({})
  assert.equal(timedOut.status, 504)
  assert.equal(timedOut.json.code, 'INSTALL_RESULT_UNKNOWN')
  assert.equal(calls, 1)

  const busy = await install({})
  assert.equal(busy.status, 409)
  assert.equal(busy.json.code, 'INSTALL_BUSY')
  assert.equal(calls, 1)

  resolvers[0]({ ok: true, packageName: 'dsh-plugin-slim', application: 'applied', sisterPlugin: { packageName: 'dsh-plugin-slim', installed: true } })
  await new Promise((resolveNow) => setImmediate(resolveNow))
  await new Promise((resolveNow) => setImmediate(resolveNow))
  const after = install({})
  await new Promise((resolveNow) => setImmediate(resolveNow))
  assert.equal(calls, 2)
  resolvers[1]({ ok: true, packageName: 'dsh-plugin-slim', application: 'applied', sisterPlugin: { packageName: 'dsh-plugin-slim', installed: true } })
  const final = await after
  assert.equal(final.status, 200)
})

test('createSkillService single-flights buildReport, invalidates fresh, and reuses known names in buildUsage', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'slim-svc-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dshHome = join(root, '.dsh')
  await mkdir(dshHome, { recursive: true })
  let registryCalls = 0
  let releaseRegistry = null
  let gate = false
  const host = {
    workspaceRoot: () => join(root, 'ws'),
    projectRoot: () => join(root, 'ws'),
    dshHome: () => dshHome,
    agentsHome: () => join(root, '.agents'),
    customSkillDirs: async () => [],
    registrySkills: async () => {
      registryCalls += 1
      if (gate) await new Promise((resolveNow) => { releaseRegistry = resolveNow })
      return {
        available: true,
        complete: true,
        skills: [{ name: 'alpha', description: 'Alpha skill.', source: 'bundled' }],
        warning: null,
      }
    },
    warnings: [],
    takeWarnings: () => [],
    excludedSkills: async () => [],
    skillUsageEvents: async () => ({
      events: [
        {
          type: 'tool/call',
          time: Date.now() - 1000,
          sessionIndex: 0,
          data: { name: 'skill', arguments: { name: 'alpha' }, callId: 'c1' },
        },
      ],
      coverage: { status: 'complete', sessionsScanned: 1, eventsScanned: 1 },
    }),
    getHostInfo: async () => ({ profileName: null, dshHome, workspaceRoot: join(root, 'ws'), sisterPlugin: null }),
  }
  const store = { latestSnapshot: async () => null }
  const service = createSkillService(host, store, { roots: [] })
  gate = true
  const p1 = service.buildReport()
  const p2 = service.buildReport()
  while (releaseRegistry === null) await new Promise((resolveNow) => setImmediate(resolveNow))
  assert.equal(registryCalls, 1)
  gate = false
  releaseRegistry()
  const [r1, r2] = await Promise.all([p1, p2])
  assert.deepEqual(r1, r2)
  assert.ok(r1.skills.some((entry) => entry.name === 'alpha'))

  const usageResult = await service.buildUsage()
  assert.equal(registryCalls, 1, 'buildUsage must reuse knownSkillNames cached by buildReport')
  assert.equal(usageResult.bySkillName.alpha.modelAttempts, 1)

  service.invalidateReport()
  await service.buildReport()
  assert.equal(registryCalls, 2, 'invalidateReport forces a fresh scan')

  let coldCalls = 0
  const coldHost = {
    ...host,
    registrySkills: async () => {
      coldCalls += 1
      return {
        available: true,
        complete: true,
        skills: [{ name: 'alpha', description: 'Alpha skill.', source: 'bundled' }],
        warning: null,
      }
    },
  }
  const coldService = createSkillService(coldHost, store, { roots: [] })
  await coldService.buildUsage()
  await coldService.buildUsage()
  assert.equal(coldCalls, 1, 'only a cold buildUsage falls back to scanSkills once')
})

test('write routes request fresh reports inside the queue instead of reusing pre-lock single-flight', async () => {
  const seenOptions = []
  const baseService = makeService([makeSkill()])
  const routes = createRoutes({
    service: {
      buildReport: async (opts) => {
        seenOptions.push(opts)
        return baseService.buildReport()
      },
    },
    store: makeStore(),
  })
  await routes.find((r) => r.path === ROUTE_PATHS.report).handler()
  await routes.find((r) => r.path === ROUTE_PATHS.toggle).handler({ id: 'user-dsh::alpha', hibernated: true })
  assert.equal(seenOptions[0], undefined, 'GET /report uses default single-flight')
  assert.deepEqual(seenOptions[1], { fresh: true }, 'write lock pre-check must force fresh report')
  assert.deepEqual(seenOptions[2], { fresh: true }, 'post-write nextReport must force fresh report')
})

const GITHUB_STARS_URL = 'https://api.github.com/repos/' + GITHUB_REPO_SLUG
const GITHUB_STARS_FAILURE_COOLDOWN_MS = 10 * 60 * 1000

function githubStarsResponseFactory(options = {}) {
  const status = typeof options.status === 'number' ? options.status : 200
  const state = { canceled: 0 }
  const response = {
    status,
    headers: {
      get: (name) =>
        name.toLowerCase() === 'content-length' && options.contentLength !== undefined
          ? String(options.contentLength)
          : null,
    },
    body: {
      cancel: async () => {
        state.canceled += 1
      },
    },
    text: async () => {
      if (options.text !== undefined) return options.text
      if (options.body !== undefined) return JSON.stringify(options.body)
      return JSON.stringify({ stargazers_count: options.stars })
    },
    json: async () => (options.body !== undefined ? options.body : { stargazers_count: options.stars }),
  }
  return { response, state }
}

async function waitForCondition(predicate, timeoutMs = 2000) {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out waiting for condition')
    await new Promise((resolveNow) => setTimeout(resolveNow, 5))
  }
}

test('fetchGithubStars cold fetch writes disk cache and reuses it within the 6h TTL', async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'slim-routes-stars-'))
  t.after(() => rm(cacheDir, { recursive: true, force: true }))
  const base = Date.parse('2026-12-26T12:00:00.000Z')
  let calls = 0
  const requests = []
  const fetchImpl = async (url, init) => {
    calls += 1
    requests.push({ url, init })
    return githubStarsResponseFactory({ stars: 86 }).response
  }
  const cold = await fetchGithubStars({ cacheDir, fetchImpl, now: base })
  assert.equal(calls, 1)
  assert.equal(requests[0].url, GITHUB_STARS_URL)
  assert.equal(requests[0].init.headers.accept, 'application/vnd.github+json')
  assert.equal(requests[0].init.headers['user-agent'], 'dsh-skill-slim')
  assert.ok(requests[0].init.signal instanceof AbortSignal)
  const fetchedAt = new Date(base).toISOString()
  assert.deepEqual(cold, { repo: GITHUB_REPO_SLUG, stars: 86, fetchedAt, cached: false, stale: false })
  assert.deepEqual(await readGithubStarsCache(cacheDir), { repo: GITHUB_REPO_SLUG, stars: 86, fetchedAt })
  const cacheRaw = JSON.parse(await readFile(join(cacheDir, 'github-stars-cache.json'), 'utf8'))
  assert.equal(cacheRaw.repo, GITHUB_REPO_SLUG)
  assert.equal(cacheRaw.stars, 86)
  const entries = await readdir(cacheDir)
  assert.equal(entries.some((name) => name.endsWith('.tmp')), false, 'atomic write must not leave temp files')

  const hit = await fetchGithubStars({ cacheDir, fetchImpl, now: base + GITHUB_STARS_TTL_MS - 1 })
  assert.deepEqual(hit, { repo: GITHUB_REPO_SLUG, stars: 86, fetchedAt, cached: true, stale: false })
  assert.equal(calls, 1, 'a 6h cache hit must make zero network requests')
})

test('fetchGithubStars refetches on TTL expiry, force, and clock rollback while keeping an honest 0-star result', async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'slim-routes-stars-'))
  t.after(() => rm(cacheDir, { recursive: true, force: true }))
  const base = Date.parse('2026-12-26T12:00:00.000Z')
  let calls = 0
  let nextStars = 86
  const fetchImpl = async () => {
    calls += 1
    return githubStarsResponseFactory({ stars: nextStars }).response
  }
  const cold = await fetchGithubStars({ cacheDir, fetchImpl, now: base })
  assert.equal(cold.stars, 86)
  assert.equal(calls, 1)

  nextStars = 87
  const expired = await fetchGithubStars({ cacheDir, fetchImpl, now: base + GITHUB_STARS_TTL_MS })
  assert.equal(calls, 2)
  assert.deepEqual(expired, {
    repo: GITHUB_REPO_SLUG,
    stars: 87,
    fetchedAt: new Date(base + GITHUB_STARS_TTL_MS).toISOString(),
    cached: false,
    stale: false,
  })

  nextStars = 88
  const forced = await fetchGithubStars({
    cacheDir,
    fetchImpl,
    now: base + GITHUB_STARS_TTL_MS + 1000,
    force: true,
  })
  assert.equal(calls, 3)
  assert.equal(forced.stars, 88)
  assert.equal(forced.cached, false)
  assert.equal(forced.stale, false)

  nextStars = 0
  const rolledBack = await fetchGithubStars({ cacheDir, fetchImpl, now: base })
  assert.equal(calls, 4, 'clock rollback (fetchedAt > now) must refetch')
  assert.deepEqual(rolledBack, {
    repo: GITHUB_REPO_SLUG,
    stars: 0,
    fetchedAt: new Date(base).toISOString(),
    cached: false,
    stale: false,
  })
  assert.deepEqual(await readGithubStarsCache(cacheDir), {
    repo: GITHUB_REPO_SLUG,
    stars: 0,
    fetchedAt: new Date(base).toISOString(),
  })
  const zeroHit = await fetchGithubStars({ cacheDir, fetchImpl, now: base + 1000 })
  assert.equal(calls, 4)
  assert.equal(zeroHit.stars, 0)
  assert.equal(zeroHit.cached, true)
  assert.equal(zeroHit.stale, false)
})

test('fetchGithubStars degrades every failure mode to stale cache or null without throwing', async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'slim-routes-stars-'))
  t.after(() => rm(cacheDir, { recursive: true, force: true }))
  const base = Date.parse('2026-12-26T12:00:00.000Z')
  const cachedEntry = {
    repo: GITHUB_REPO_SLUG,
    stars: 86,
    fetchedAt: new Date(base - GITHUB_STARS_TTL_MS - 5000).toISOString(),
  }
  const staleExpected = {
    repo: GITHUB_REPO_SLUG,
    stars: 86,
    fetchedAt: cachedEntry.fetchedAt,
    cached: true,
    stale: true,
  }
  const nullExpected = { repo: GITHUB_REPO_SLUG, stars: null, fetchedAt: null, cached: false, stale: false }
  const cacheFile = join(cacheDir, 'github-stars-cache.json')
  const prepareCache = async (withCache) => {
    if (withCache) assert.equal(await writeGithubStarsCache(cacheDir, cachedEntry), true)
    else await rm(cacheFile, { force: true })
  }

  const responseCases = [
    { name: '403', options: { status: 403, body: { message: 'forbidden' } }, expectCancel: true },
    { name: '429', options: { status: 429, body: { message: 'too many requests' } }, expectCancel: true },
    { name: 'content-length > 256KB', options: { stars: 1, contentLength: 262145 }, expectCancel: true },
    { name: 'bad JSON', options: { text: '{not json' } },
    { name: 'unsafe integer', options: { stars: Number.MAX_SAFE_INTEGER + 1 } },
    { name: 'negative stars', options: { stars: -1 } },
    { name: 'fractional stars', options: { stars: 1.5 } },
    { name: 'string stars', options: { stars: '86' } },
    { name: 'missing stargazers_count', options: { body: {} } },
    { name: 'oversized body', options: { body: { stargazers_count: 1, pad: 'x'.repeat(262145) } } },
  ]
  for (const testCase of responseCases) {
    for (const withCache of [true, false]) {
      await prepareCache(withCache)
      const built = githubStarsResponseFactory(testCase.options)
      const result = await fetchGithubStars({
        cacheDir,
        fetchImpl: async () => built.response,
        now: base,
      })
      assert.deepEqual(
        result,
        withCache ? staleExpected : nullExpected,
        testCase.name + (withCache ? ' with cache' : ' without cache'),
      )
      if (testCase.expectCancel) {
        assert.equal(built.state.canceled, 1, testCase.name + ' must best-effort cancel the body')
      }
    }
  }

  for (const withCache of [true, false]) {
    await prepareCache(withCache)
    const expected = withCache ? staleExpected : nullExpected
    assert.deepEqual(
      await fetchGithubStars({ cacheDir, fetchImpl: () => { throw new Error('sync offline') }, now: base }),
      expected,
      'sync throw must degrade',
    )
    assert.deepEqual(
      await fetchGithubStars({ cacheDir, fetchImpl: async () => { throw new Error('async offline') }, now: base }),
      expected,
      'async rejection must degrade',
    )
    assert.deepEqual(
      await fetchGithubStars({ cacheDir, fetchImpl: null, now: base }),
      expected,
      'missing fetch must degrade',
    )
    const throwingText = githubStarsResponseFactory({ stars: 1 })
    throwingText.response.text = async () => {
      throw new Error('body read failed')
    }
    assert.deepEqual(
      await fetchGithubStars({ cacheDir, fetchImpl: async () => throwingText.response, now: base }),
      expected,
      'body read failure must degrade',
    )
    assert.deepEqual(
      await fetchGithubStars({ cacheDir, fetchImpl: async () => ({}), now: base }),
      expected,
      'malformed response object must degrade',
    )
  }
})

test('fetchGithubStars times out via AbortController and clamps timeoutMs into 1..60000', async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'slim-routes-stars-'))
  t.after(() => rm(cacheDir, { recursive: true, force: true }))
  const base = Date.parse('2026-12-26T12:00:00.000Z')
  const cachedEntry = {
    repo: GITHUB_REPO_SLUG,
    stars: 86,
    fetchedAt: new Date(base - GITHUB_STARS_TTL_MS - 5000).toISOString(),
  }
  assert.equal(await writeGithubStarsCache(cacheDir, cachedEntry), true)
  let aborted = false
  const hangingFetch = (url, init) =>
    new Promise((resolvePromise, rejectPromise) => {
      const fail = () => {
        aborted = true
        rejectPromise(new Error('aborted'))
      }
      if (init.signal.aborted) fail()
      else init.signal.addEventListener('abort', fail, { once: true })
    })
  const stale = await fetchGithubStars({ cacheDir, fetchImpl: hangingFetch, now: base, timeoutMs: 10 })
  assert.equal(aborted, true)
  assert.deepEqual(stale, {
    repo: GITHUB_REPO_SLUG,
    stars: 86,
    fetchedAt: cachedEntry.fetchedAt,
    cached: true,
    stale: true,
  })

  await rm(join(cacheDir, 'github-stars-cache.json'), { force: true })
  aborted = false
  const none = await fetchGithubStars({ cacheDir, fetchImpl: hangingFetch, now: base, timeoutMs: 0 })
  assert.equal(aborted, true, 'timeoutMs below 1 clamps to 1ms')
  assert.deepEqual(none, { repo: GITHUB_REPO_SLUG, stars: null, fetchedAt: null, cached: false, stale: false })
})

test('fetchGithubStars accepts Date, number and string now values and falls back to Date.now() for invalid input', async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'slim-routes-stars-'))
  t.after(() => rm(cacheDir, { recursive: true, force: true }))
  const base = Date.parse('2026-12-26T12:00:00.000Z')
  let calls = 0
  const fetchImpl = async () => {
    calls += 1
    return githubStarsResponseFactory({ stars: calls }).response
  }
  const fromString = await fetchGithubStars({ cacheDir, fetchImpl, now: new Date(base).toISOString(), force: true })
  assert.equal(fromString.fetchedAt, new Date(base).toISOString())
  const fromNumber = await fetchGithubStars({ cacheDir, fetchImpl, now: base + 1000, force: true })
  assert.equal(fromNumber.fetchedAt, new Date(base + 1000).toISOString())
  const fromDate = await fetchGithubStars({ cacheDir, fetchImpl, now: new Date(base + 2000), force: true })
  assert.equal(fromDate.fetchedAt, new Date(base + 2000).toISOString())
  const before = Date.now()
  const invalid = await fetchGithubStars({ cacheDir, fetchImpl, now: 'not-a-date', force: true })
  const after = Date.now()
  const parsed = Date.parse(invalid.fetchedAt)
  assert.ok(parsed >= before && parsed <= after)
})

test('github-stars cache helpers reject corrupt or hostile files and never throw on writes', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'slim-routes-stars-cache-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const iso = '2026-12-26T12:00:00.000Z'
  const cacheFile = join(dir, 'github-stars-cache.json')
  const hostileProto = '{"repo":"' + GITHUB_REPO_SLUG + '","stars":86,"fetchedAt":"' + iso + '","__proto__":{"polluted":true}}'
  const badFiles = [
    '{broken json',
    '[]',
    JSON.stringify({ repo: 'someone/else', stars: 86, fetchedAt: iso }),
    JSON.stringify({ repo: GITHUB_REPO_SLUG, stars: -1, fetchedAt: iso }),
    JSON.stringify({ repo: GITHUB_REPO_SLUG, stars: 1.5, fetchedAt: iso }),
    JSON.stringify({ repo: GITHUB_REPO_SLUG, stars: '86', fetchedAt: iso }),
    JSON.stringify({ repo: GITHUB_REPO_SLUG, stars: 86, fetchedAt: 'not-a-date' }),
    JSON.stringify({ repo: GITHUB_REPO_SLUG, stars: 86 }),
    JSON.stringify({ repo: GITHUB_REPO_SLUG, stars: Number.MAX_SAFE_INTEGER + 1, fetchedAt: iso }),
  ]
  for (const bad of badFiles) {
    await writeFile(cacheFile, bad, 'utf8')
    assert.equal(await readGithubStarsCache(dir), null, 'bad cache must be rejected: ' + bad)
  }
  await writeFile(cacheFile, hostileProto, 'utf8')
  const sanitized = await readGithubStarsCache(dir)
  assert.deepEqual(sanitized, { repo: GITHUB_REPO_SLUG, stars: 86, fetchedAt: iso })
  assert.deepEqual(Object.keys(sanitized).sort(), ['fetchedAt', 'repo', 'stars'])
  assert.equal({}.polluted, undefined)
  assert.equal(await readGithubStarsCache(join(dir, 'missing')), null)
  assert.equal(await readGithubStarsCache(''), null)

  await rm(cacheFile, { force: true })
  assert.equal(await writeGithubStarsCache(dir, { repo: GITHUB_REPO_SLUG, stars: -1, fetchedAt: iso }), false)
  assert.equal(await writeGithubStarsCache(dir, { repo: 'x/y', stars: 1, fetchedAt: iso }), false)
  assert.equal(await writeGithubStarsCache(dir, { repo: GITHUB_REPO_SLUG, stars: 1, fetchedAt: 'nope' }), false)
  assert.equal(await writeGithubStarsCache(dir, { repo: GITHUB_REPO_SLUG, stars: Number.MAX_SAFE_INTEGER + 1, fetchedAt: iso }), false)
  assert.equal(await writeGithubStarsCache(dir, null), false)
  assert.equal(await writeGithubStarsCache('', { repo: GITHUB_REPO_SLUG, stars: 1, fetchedAt: iso }), false)
  assert.equal(await writeGithubStarsCache(dir, { repo: GITHUB_REPO_SLUG, stars: 0, fetchedAt: iso }), true)
  assert.deepEqual(await readGithubStarsCache(dir), { repo: GITHUB_REPO_SLUG, stars: 0, fetchedAt: iso })
  const entriesAfterWrite = await readdir(dir)
  assert.equal(entriesAfterWrite.filter((name) => name.endsWith('.tmp')).length, 0)

  const notADir = join(dir, 'not-a-dir')
  await writeFile(notADir, 'x', 'utf8')
  assert.equal(
    await writeGithubStarsCache(notADir, { repo: GITHUB_REPO_SLUG, stars: 1, fetchedAt: iso }),
    false,
    'unwritable cacheDir must return false without throwing',
  )

  await writeFile(cacheFile, '{broken json', 'utf8')
  const fresh = await fetchGithubStars({
    cacheDir: dir,
    fetchImpl: async () => githubStarsResponseFactory({ stars: 86 }).response,
    now: Date.parse(iso),
  })
  assert.deepEqual(fresh, { repo: GITHUB_REPO_SLUG, stars: 86, fetchedAt: iso, cached: false, stale: false })
})

test('GET github-stars returns the contract envelope, persists disk cache and reuses it', async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'slim-routes-stars-route-'))
  t.after(() => rm(cacheDir, { recursive: true, force: true }))
  const base = Date.parse('2026-12-26T12:00:00.000Z')
  let clock = base
  let calls = 0
  const routes = createRoutes({
    service: makeService([]),
    store: makeStore(),
    host: { dataRoot: () => cacheDir },
    now: () => new Date(clock),
    fetchImpl: async (url) => {
      calls += 1
      assert.equal(url, GITHUB_STARS_URL)
      return githubStarsResponseFactory({ stars: 86 }).response
    },
  })
  const handler = routeOf(routes, ROUTE_PATHS.githubStars).handler
  const fetchedAt = new Date(base).toISOString()
  const first = await handler({})
  assert.equal(first.status, 200)
  assert.deepEqual(first.json, {
    ok: true,
    repo: GITHUB_REPO_SLUG,
    stars: 86,
    cached: false,
    stale: false,
    fetchedAt,
  })
  assert.equal(calls, 1)
  const persisted = JSON.parse(await readFile(join(cacheDir, 'github-stars-cache.json'), 'utf8'))
  assert.equal(persisted.repo, GITHUB_REPO_SLUG)
  assert.equal(persisted.stars, 86)
  assert.equal(persisted.fetchedAt, fetchedAt)

  clock += 60 * 60 * 1000
  const second = await handler({})
  assert.equal(second.status, 200)
  assert.deepEqual(second.json, {
    ok: true,
    repo: GITHUB_REPO_SLUG,
    stars: 86,
    cached: true,
    stale: false,
    fetchedAt,
  })
  assert.equal(calls, 1, 'disk cache hit must not call upstream')
})

test('GET github-stars single-flights concurrent requests and releases the lock across TTL expiry', async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'slim-routes-stars-route-'))
  t.after(() => rm(cacheDir, { recursive: true, force: true }))
  const base = Date.parse('2026-12-26T12:00:00.000Z')
  let clock = base
  let calls = 0
  const resolvers = []
  const routes = createRoutes({
    service: makeService([]),
    store: makeStore(),
    host: { dataRoot: () => cacheDir },
    now: () => new Date(clock),
    fetchImpl: () => {
      calls += 1
      const stars = calls === 1 ? 86 : 91
      return new Promise((resolvePromise) => {
        resolvers.push(() => resolvePromise(githubStarsResponseFactory({ stars }).response))
      })
    },
  })
  const handler = routeOf(routes, ROUTE_PATHS.githubStars).handler
  const p1 = handler({})
  const p2 = handler({})
  const p3 = handler({})
  await waitForCondition(() => calls === 1)
  assert.equal(calls, 1, 'concurrent requests must share one upstream call')
  resolvers[0]()
  const [r1, r2, r3] = await Promise.all([p1, p2, p3])
  for (const result of [r1, r2, r3]) {
    assert.equal(result.status, 200)
    assert.equal(result.json.ok, true)
    assert.equal(result.json.repo, GITHUB_REPO_SLUG)
    assert.equal(result.json.stars, 86)
    assert.equal(result.json.cached, false)
    assert.equal(result.json.stale, false)
    assert.equal(result.json.fetchedAt, new Date(base).toISOString())
  }
  assert.equal(calls, 1)
  const fresh = await handler({})
  assert.equal(fresh.json.cached, true)
  assert.equal(fresh.json.stars, 86)
  assert.equal(calls, 1)

  clock += GITHUB_STARS_TTL_MS
  const nextPromise = handler({})
  await waitForCondition(() => calls === 2)
  assert.equal(calls, 2, 'the single-flight lock must be released after settling')
  resolvers[1]()
  const refreshed = await nextPromise
  assert.equal(refreshed.status, 200)
  assert.equal(refreshed.json.stars, 91)
  assert.equal(refreshed.json.cached, false)
  assert.equal(refreshed.json.stale, false)
  assert.equal(refreshed.json.fetchedAt, new Date(clock).toISOString())
})

test('GET github-stars failure cooldown blocks repeated upstream calls and retries after expiry', async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'slim-routes-stars-route-'))
  t.after(() => rm(cacheDir, { recursive: true, force: true }))
  const base = Date.parse('2026-12-26T12:00:00.000Z')
  let clock = base
  let calls = 0
  let failing = true
  const routes = createRoutes({
    service: makeService([]),
    store: makeStore(),
    host: { dataRoot: () => cacheDir },
    now: () => new Date(clock),
    fetchImpl: async () => {
      calls += 1
      if (failing) return githubStarsResponseFactory({ status: 503, body: { message: 'down' } }).response
      return githubStarsResponseFactory({ stars: 99 }).response
    },
  })
  const handler = routeOf(routes, ROUTE_PATHS.githubStars).handler
  const failureEnvelope = {
    ok: true,
    repo: GITHUB_REPO_SLUG,
    stars: null,
    cached: false,
    stale: false,
    fetchedAt: null,
  }
  const first = await handler({})
  assert.equal(first.status, 200)
  assert.deepEqual(first.json, failureEnvelope)
  assert.equal(calls, 1)

  for (const offset of [1000, 5 * 60 * 1000, GITHUB_STARS_FAILURE_COOLDOWN_MS - 1]) {
    clock = base + offset
    const cooled = await handler({})
    assert.equal(cooled.status, 200)
    assert.deepEqual(cooled.json, failureEnvelope)
    assert.equal(calls, 1, 'cooldown must not hit upstream at offset ' + offset)
  }

  clock = base + GITHUB_STARS_FAILURE_COOLDOWN_MS
  failing = false
  const recovered = await handler({})
  assert.equal(calls, 2, 'cooldown expiry must allow a fresh upstream retry')
  assert.equal(recovered.status, 200)
  assert.equal(recovered.json.stars, 99)
  assert.equal(recovered.json.cached, false)
  assert.equal(recovered.json.stale, false)
  assert.equal(recovered.json.fetchedAt, new Date(clock).toISOString())
  const hit = await handler({})
  assert.equal(calls, 2)
  assert.equal(hit.json.cached, true)
  assert.equal(hit.json.stars, 99)
})

test('GET github-stars serves stale disk cache during failure cooldown and retries at the configured window', async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'slim-routes-stars-route-'))
  t.after(() => rm(cacheDir, { recursive: true, force: true }))
  const base = Date.parse('2026-12-26T12:00:00.000Z')
  const fetchedAt = new Date(base - GITHUB_STARS_TTL_MS - 1).toISOString()
  assert.equal(await writeGithubStarsCache(cacheDir, { repo: GITHUB_REPO_SLUG, stars: 86, fetchedAt }), true)
  let clock = base
  let calls = 0
  const routes = createRoutes({
    service: makeService([]),
    store: makeStore(),
    host: { dataRoot: () => cacheDir },
    now: () => new Date(clock),
    githubStarsFailureCooldownMs: 1000,
    githubStarsTtlMs: GITHUB_STARS_TTL_MS,
    githubStarsTimeoutMs: 4000,
    fetchImpl: async () => {
      calls += 1
      throw new Error('offline')
    },
  })
  const handler = routeOf(routes, ROUTE_PATHS.githubStars).handler
  const staleEnvelope = {
    ok: true,
    repo: GITHUB_REPO_SLUG,
    stars: 86,
    cached: true,
    stale: true,
    fetchedAt,
  }
  const stale = await handler({})
  assert.equal(stale.status, 200)
  assert.deepEqual(stale.json, staleEnvelope)
  assert.equal(calls, 1)
  clock = base + 999
  const cooled = await handler({})
  assert.deepEqual(cooled.json, staleEnvelope)
  assert.equal(calls, 1)
  clock = base + 1000
  const retried = await handler({})
  assert.deepEqual(retried.json, staleEnvelope)
  assert.equal(calls, 2)
})

test('GET github-stars validates ttl options and degrades host/fetch exceptions to HTTP 200 with stars null', async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'slim-routes-stars-route-'))
  t.after(() => rm(cacheDir, { recursive: true, force: true }))
  const base = Date.parse('2026-12-26T12:00:00.000Z')
  let clock = base
  let calls = 0
  const makeStarsRoutes = (extra = {}, hostOverride = undefined) =>
    createRoutes({
      service: makeService([]),
      store: makeStore(),
      host: hostOverride === undefined ? { dataRoot: () => cacheDir } : hostOverride,
      now: () => new Date(clock),
      fetchImpl: async () => {
        calls += 1
        return githubStarsResponseFactory({ stars: 80 + calls }).response
      },
      ...extra,
    })

  const zeroTtl = makeStarsRoutes({ githubStarsTtlMs: 0 })
  const zeroHandler = routeOf(zeroTtl, ROUTE_PATHS.githubStars).handler
  const z1 = await zeroHandler({})
  assert.equal(z1.json.cached, false)
  assert.equal(z1.json.stars, 81)
  const z2 = await zeroHandler({})
  assert.equal(z2.json.cached, false)
  assert.equal(z2.json.stars, 82)
  assert.equal(calls, 2)

  const fallbackTtl = makeStarsRoutes({ githubStarsTtlMs: -5 })
  clock = base + GITHUB_STARS_TTL_MS - 1
  const hit = await routeOf(fallbackTtl, ROUTE_PATHS.githubStars).handler({})
  assert.equal(hit.json.cached, true)
  assert.equal(hit.json.stars, 82)
  assert.equal(calls, 2)

  const shortTtl = makeStarsRoutes({ githubStarsTtlMs: 1000 })
  clock = base + 1000
  const expired = await routeOf(shortTtl, ROUTE_PATHS.githubStars).handler({})
  assert.equal(expired.json.cached, false)
  assert.equal(expired.json.stars, 83)
  assert.equal(calls, 3)

  const throwingHost = makeStarsRoutes(
    {
      fetchImpl: () => {
        throw new Error('offline')
      },
    },
    { dataRoot: () => { throw new Error('no data root') } },
  )
  const broken = await routeOf(throwingHost, ROUTE_PATHS.githubStars).handler({})
  assert.equal(broken.status, 200)
  assert.deepEqual(broken.json, {
    ok: true,
    repo: GITHUB_REPO_SLUG,
    stars: null,
    cached: false,
    stale: false,
    fetchedAt: null,
  })

  const syncThrowingFetch = createRoutes({
    service: makeService([]),
    store: makeStore(),
    host: { dataRoot: () => '' },
    now: () => new Date(base),
    fetchImpl: () => {
      throw new Error('offline')
    },
  })
  const degraded = await routeOf(syncThrowingFetch, ROUTE_PATHS.githubStars).handler({})
  assert.equal(degraded.status, 200)
  assert.deepEqual(degraded.json, {
    ok: true,
    repo: GITHUB_REPO_SLUG,
    stars: null,
    cached: false,
    stale: false,
    fetchedAt: null,
  })
})

test('fetchGithubStars aborts chunked >256KB stream mid-flight and cooldown breaks on clock rollback', async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'slim-routes-stars-stream-'))
  t.after(() => rm(cacheDir, { recursive: true, force: true }))
  let cancelled = false
  let chunksRead = 0
  const streamResult = await fetchGithubStars({
    cacheDir,
    now: new Date('2026-12-26T12:00:00.000Z'),
    fetchImpl: async () => ({
      status: 200,
      headers: { get: () => null },
      body: {
        getReader() {
          return {
            async read() {
              chunksRead += 1
              if (chunksRead <= 4) return { done: false, value: new Uint8Array(100000) }
              return { done: true, value: undefined }
            },
            async cancel() {
              cancelled = true
            },
            releaseLock() {},
          }
        },
      },
    }),
  })
  assert.equal(streamResult.stars, null)
  assert.equal(cancelled, true, 'oversized chunked stream must be cancelled mid-flight')
  assert.equal(chunksRead, 3, 'reader must stop as soon as accumulated bytes exceed 256KB')

  let clock = Date.parse('2026-12-26T12:00:00.000Z')
  let calls = 0
  const routes = createRoutes({
    service: makeService([]),
    store: makeStore(),
    host: { dataRoot: () => cacheDir },
    now: () => new Date(clock),
    githubStarsFailureCooldownMs: 600_000,
    fetchImpl: async () => {
      calls += 1
      if (calls === 1) throw new Error('offline')
      return githubStarsResponseFactory({ stars: 99 }).response
    },
  })
  const handler = routeOf(routes, ROUTE_PATHS.githubStars).handler
  const first = await handler({})
  assert.equal(first.json.stars, null)
  assert.equal(calls, 1)

  // Roll clock backwards: cooldownAge < 0 must break cooldown instead of freezing forever.
  clock -= 60_000
  const afterRollback = await handler({})
  assert.equal(calls, 2)
  assert.equal(afterRollback.json.stars, 99)

  // Explicit fetchImpl: null must disable network rather than falling back to globalThis.fetch.
  const disabledRoutes = createRoutes({
    service: makeService([]),
    store: makeStore(),
    host: { dataRoot: () => '' },
    fetchImpl: null,
  })
  const disabledResp = await routeOf(disabledRoutes, ROUTE_PATHS.githubStars).handler({})
  assert.equal(disabledResp.status, 200)
  assert.equal(disabledResp.json.stars, null)
})


