import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const CLIENT_SOURCE = readFileSync(resolve(ROOT, 'client.js'), 'utf8')

/**
 * Evaluate client.js in a clean VM sandbox with a fake window/ModuleLoader so we
 * can test both pure exports and SlotRegistry mounting without any DOM library.
 */
function loadClientSandbox(options) {
  const opts = options || {}
  let loadedDefinition = null
  const windowObj = {
    __ModuleLoader__: {
      load(definition) {
        loadedDefinition = definition
      },
    },
  }
  /* 测试钩子门控：沙箱默认显式打开 __SKILL_SLIM_TESTING__；opts.testing === false 时保持关闭以验证零暴露。 */
  if (opts.testing !== false) windowObj.__SKILL_SLIM_TESTING__ = true
  if (opts.window) Object.assign(windowObj, opts.window)
  const sandbox = {
    window: windowObj,
    console: { warn() {}, error() {}, log() {} },
    Intl,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Math,
    Error,
    Promise,
    JSON,
    isFinite,
    setTimeout,
    clearTimeout,
  }
  if (typeof opts.fetch === 'function') sandbox.fetch = opts.fetch
  if (opts.localStorage) sandbox.localStorage = opts.localStorage
  vm.runInNewContext(CLIENT_SOURCE, sandbox, { filename: 'client.js' })
  return {
    exports: windowObj.__skillSlimTestExports,
    definition: loadedDefinition,
    window: windowObj,
  }
}

function fakeReact() {
  return {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      return { type, props: props || {}, children }
    },
    useState(initial) {
      return [typeof initial === 'function' ? initial() : initial, () => {}]
    },
    useEffect() {},
    useMemo(factory) {
      return factory()
    },
    useRef(initial) {
      return { current: initial }
    },
  }
}

test('D1 Orchid Dusk theme tokens are isolated, frozen, and define --ss-hair', () => {
  const { exports } = loadClientSandbox()
  assert.ok(exports, 'window.__skillSlimTestExports must be exposed')
  assert.equal(exports.THEME_VARS.light.accent, '#9340ad')
  assert.equal(exports.THEME_VARS.dark.accent, '#dfa6ff')
  assert.ok(Object.isFrozen(exports))
  assert.ok(Object.isFrozen(exports.THEME_VARS))
  assert.ok(Object.isFrozen(exports.THEME_VARS.light))
  assert.ok(Object.isFrozen(exports.SORT_OPTIONS))
  assert.match(exports.STYLE_TEXT, /--ss-accent:var\(--ss-f-accent\)/)
  assert.match(exports.STYLE_TEXT, /--ss-hair:var\(--ss-f-hair\)/)
  assert.equal(/--dsw-alias-state-business-primary/.test(exports.STYLE_TEXT), false)
  assert.match(exports.STYLE_TEXT, /\.ss-root > \*\{flex-shrink:0\}/)
  assert.match(exports.STYLE_TEXT, /\.ss-shell-body\{flex:1 1 auto;min-height:0;overflow-y:auto/)
})

test('DSH 0.3 HTTP gate classification and error honesty never lie on unknown failures', () => {
  const { exports } = loadClientSandbox()
  assert.equal(exports.classifyHttpFailure(401), 'UNAUTHORIZED')
  assert.equal(exports.classifyHttpFailure(403), 'FORBIDDEN')
  assert.equal(exports.classifyHttpFailure(503), 'HOST_AUTH_UNAVAILABLE')
  assert.equal(exports.classifyHttpFailure(500), '')

  for (const code of [
    'HOST_IDENTITY_UNVERIFIED',
    'UNAUTHORIZED',
    'FORBIDDEN',
    'HOST_AUTH_UNAVAILABLE',
    'SKILL_CONFLICT',
    'UNDO_CONFLICT',
    'READONLY_SKILL',
    'INVALID_FRONTMATTER',
  ]) {
    assert.equal(exports.isSafeUnchangedWriteError(code), true, code + ' should be safe-unchanged')
    assert.notEqual(exports.errorTitle({ code }), '这次操作没有完成', code + ' must have specific title')
    assert.ok(exports.errorHint({ code }).length > 10)
  }

  assert.equal(exports.isSafeUnchangedWriteError(''), false)
  assert.equal(exports.isSafeUnchangedWriteError('INTERNAL_ERROR'), false)
  assert.match(exports.errorHint({ message: 'network drop' }), /结果待确认/)
})

test('on-demand anomaly filters, search, sorting, and live selection delta work accurately', () => {
  const { exports } = loadClientSandbox()
  const baseFilters = Array.from(exports.visibleFiltersForCounts({ truncated: 0, shadowed: 0 }, 'all'), (item) => item.id)
  assert.deepEqual(baseFilters, ['all', 'resident', 'hibernated', 'protected', 'readonly'])

  const withAnomalies = Array.from(exports.visibleFiltersForCounts({ truncated: 2, shadowed: 1 }, 'all'), (item) => item.id)
  assert.deepEqual(withAnomalies, ['all', 'resident', 'hibernated', 'protected', 'readonly', 'truncated', 'shadowed'])

  const keptActive = Array.from(exports.visibleFiltersForCounts({ truncated: 0, shadowed: 0 }, 'truncated'), (item) => item.id)
  assert.ok(keptActive.includes('truncated'))

  const sample = [
    {
      id: 'a',
      name: 'beta-skill',
      source: 'user-dsh',
      sourceLabel: '全局',
      sourceGroup: 'user',
      status: 'resident',
      shadowed: false,
      purpose: 'UI 审查',
      description: 'desc',
      badges: ['带脚本'],
      footprint: { residentTokens: 120, potentialResidentTokens: 120, bodyTokens: 3000, descriptionTruncated: true },
    },
    {
      id: 'b',
      name: 'alpha-skill',
      source: 'project-dsh',
      sourceLabel: '工作区',
      sourceGroup: 'workspace',
      status: 'hibernated',
      shadowed: false,
      purpose: '发布核对',
      description: 'desc',
      badges: [],
      footprint: { residentTokens: 0, potentialResidentTokens: 80, bodyTokens: 5000, descriptionTruncated: false },
    },
  ]

  assert.equal(exports.filterSkills(sample, { filter: 'truncated' }).length, 1)
  assert.equal(exports.filterSkills(sample, { source: 'workspace' })[0].id, 'b')
  assert.equal(exports.filterSkills(sample, { query: '带脚本' })[0].id, 'a')
  assert.equal(exports.normalizeSort('bogus'), 'resident')
  assert.deepEqual(
    Array.from(exports.sortSkills(sample, 'body'), (s) => s.id),
    ['b', 'a'],
  )
  assert.deepEqual(
    Array.from(exports.sortSkills(sample, 'name'), (s) => s.id),
    ['b', 'a'],
  )
  assert.deepEqual(Object.assign({}, exports.computeSelectionDelta(sample)), {
    count: 2,
    hibernateCount: 1,
    restoreCount: 1,
    savedTokens: 120,
    addedTokens: 80,
  })
})

test('SlotRegistry lifecycle supports size-aware icon, late merge without hijacking chat, and fallback on unload', () => {
  const { definition } = loadClientSandbox()
  assert.equal(definition.id, 'dsh-skill-slim')
  const plugin = definition.factory((mod) => {
    assert.equal(mod, 'react')
    return fakeReact()
  })

  const activeRegs = new Map()
  let declaredSlots = new Set(['sidebar.panellist', 'main'])
  const injectors = new Map()
  let activePanelId = 'conversation'
  const selectedPanels = []

  const ctx = {
    slots: {
      spec(name) {
        return declaredSlots.has(name) ? { kind: 'list', scope: 'root' } : undefined
      },
      inject(name, cb) {
        injectors.set(name, cb)
        let cleanup = null
        if (declaredSlots.has(name)) cleanup = cb()
        return () => {
          if (typeof cleanup === 'function') cleanup()
          injectors.delete(name)
        }
      },
      register(meta, Component) {
        const key = meta.name + ':' + (meta.id || meta.key || '')
        activeRegs.set(key, { meta, Component })
        return () => {
          activeRegs.delete(key)
        }
      },
    },
    get(serviceName) {
      if (serviceName === 'layout') {
        return {
          panelInfo: { getSnapshot: () => ({ activePanelId }) },
          selectPanel(id) {
            selectedPanels.push(id)
          },
        }
      }
      return null
    },
    effect() {},
  }

  plugin.apply(ctx)

  // Standalone mode initially when plugin-slim.tabs is absent.
  assert.ok(activeRegs.has('sidebar.panellist:skill-slim'))
  assert.ok(activeRegs.has('main:skill-slim'))
  const Icon = activeRegs.get('sidebar.panellist:skill-slim').Component
  assert.equal(Icon({ size: 16 }).props.width, 16)
  assert.equal(Icon({}).props.width, 20)

  // Late declaration of plugin-slim.tabs while user is in 'conversation':
  // must switch to merged tab, remove standalone entries, and NOT hijack activePanelId!
  declaredSlots.add('plugin-slim.tabs')
  const mergeCleanup = injectors.get('plugin-slim.tabs')()
  assert.equal(activeRegs.has('sidebar.panellist:skill-slim'), false)
  assert.equal(activeRegs.has('main:skill-slim'), false)
  assert.ok(activeRegs.has('plugin-slim.tabs:skills'))
  assert.deepEqual(selectedPanels, [])

  // Unload plugin-slim.tabs -> automatically restores standalone entries.
  mergeCleanup()
  assert.equal(activeRegs.has('plugin-slim.tabs:skills'), false)
  assert.ok(activeRegs.has('sidebar.panellist:skill-slim'))
  assert.ok(activeRegs.has('main:skill-slim'))

  // Late declaration while user IS viewing 'skill-slim' -> smoothly switches to 'plugin-slim'.
  activePanelId = 'skill-slim'
  injectors.get('plugin-slim.tabs')()
  assert.deepEqual(selectedPanels, ['plugin-slim'])
})

/* ------------------------------------------------------------------ *
 * M3-b helpers: synchronous React hook harness + fake fetch + DOM tree
 * ------------------------------------------------------------------ */

/**
 * Minimal synchronous React hook engine for client.js's Page component.
 * Supports useState / useEffect / useMemo / useRef, rerender(nextProps),
 * unmount(), and enforces Rules of Hooks ordering and hook-count stability.
 */
function createHookHarness() {
  let root = null
  let current = null

  const memoCache = new Map()
  let memoRenderCount = 0
  let memoSkipCount = 0
  function shallowEqualProps(prev, next) {
    if (Object.is(prev, next)) return true
    if (!prev || !next) return false
    const prevKeys = Object.keys(prev)
    const nextKeys = Object.keys(next)
    if (prevKeys.length !== nextKeys.length) return false
    for (const key of prevKeys) {
      if (!Object.prototype.hasOwnProperty.call(next, key) || !Object.is(prev[key], next[key])) return false
    }
    return true
  }

  function hook(kind) {
    if (!current) throw new Error('Hook ' + kind + ' called outside of component render')
    const index = current.hookIndex++
    let entry = current.hooks[index]
    if (!entry) {
      entry = { kind }
      current.hooks[index] = entry
    } else if (entry.kind !== kind) {
      throw new Error('Rules of Hooks violation at slot ' + index + ': expected ' + entry.kind + ' but got ' + kind)
    }
    return entry
  }

  function depsChanged(previous, next) {
    if (!previous || !next) return true
    if (previous.length !== next.length) return true
    for (let index = 0; index < next.length; index += 1) {
      if (!Object.is(previous[index], next[index])) return true
    }
    return false
  }

  function cloneDeps(deps) {
    return Array.isArray(deps) ? deps.slice() : undefined
  }

  const ReactImpl = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      return { type, props: props || {}, children }
    },
    useState(initial) {
      const entry = hook('state')
      if (!entry.initialized) {
        entry.initialized = true
        entry.value = typeof initial === 'function' ? initial() : initial
      }
      const setter = (next) => {
        if (!root || !root.mounted) return
        const value = typeof next === 'function' ? next(entry.value) : next
        if (Object.is(value, entry.value)) return
        entry.value = value
        root.dirty = true
      }
      return [entry.value, setter]
    },
    useEffect(fn, deps) {
      const entry = hook('effect')
      entry.pendingFn = fn
      entry.pendingDeps = deps
    },
    useMemo(factory, deps) {
      const entry = hook('memo')
      if (!entry.initialized || !deps || depsChanged(entry.deps, deps)) {
        entry.value = factory()
        entry.deps = cloneDeps(deps)
        entry.initialized = true
      }
      return entry.value
    },
    useRef(initial) {
      const entry = hook('ref')
      if (!entry.initialized) {
        entry.initialized = true
        entry.value = { current: initial }
      }
      return entry.value
    },
    memo(component) {
      return { $$typeof: Symbol.for('react.memo'), type: component }
    },
  }
  const componentPropsLog = []

  function expandChildren(children, out) {
    for (const child of children) {
      if (child === null || child === undefined || typeof child === 'boolean') continue
      if (Array.isArray(child)) {
        expandChildren(child, out)
        continue
      }
      if (typeof child === 'string' || typeof child === 'number') {
        out.push(String(child))
        continue
      }
      if (child.type === ReactImpl.Fragment) {
        expandChildren(child.children, out)
        continue
      }
      if (typeof child.type === 'string') {
        const node = { type: child.type, props: child.props || {}, children: [], __focusCalls: [], __scrollCalls: [] }
        node.focus = (options) => { node.__focusCalls.push(options) }
        node.scrollIntoView = (options) => { node.__scrollCalls.push(options) }
        expandChildren(child.children, node.children)
        if (child.props && child.props.ref && typeof child.props.ref === 'object') {
          child.props.ref.current = node
        }
        out.push(node)
        continue
      }
      const isMemo = Boolean(child.type && typeof child.type === 'object' && typeof child.type.type === 'function')
      const componentType = typeof child.type === 'function' ? child.type : isMemo ? child.type.type : null
      if (componentType) {
        const nextProps = child.props || {}
        componentPropsLog.push({ name: componentType.name, memo: isMemo, props: nextProps })
        if (isMemo && nextProps.key !== undefined) {
          const memoKey = componentType.name + ':' + String(nextProps.key)
          const cached = memoCache.get(memoKey)
          if (cached && shallowEqualProps(cached.props, nextProps)) {
            memoSkipCount += 1
            expandChildren([cached.output], out)
            continue
          }
          memoRenderCount += 1
          const rendered = componentType(nextProps)
          memoCache.set(memoKey, { props: nextProps, output: rendered })
          expandChildren([rendered], out)
          continue
        }
        expandChildren([componentType(nextProps)], out)
        continue
      }
      throw new Error('Hook harness cannot render element type: ' + String(child.type))
    }
  }

  function runEffects(instance) {
    for (const entry of instance.hooks) {
      if (!entry || entry.kind !== 'effect') continue
      if (entry.initialized && !depsChanged(entry.deps, entry.pendingDeps)) continue
      if (typeof entry.cleanup === 'function') {
        const cleanup = entry.cleanup
        entry.cleanup = null
        cleanup()
      }
      entry.deps = cloneDeps(entry.pendingDeps)
      entry.initialized = true
      const cleanup = entry.pendingFn()
      entry.cleanup = typeof cleanup === 'function' ? cleanup : null
    }
  }

  function renderOnce(instance) {
    const previousKinds = instance.hookKinds
    instance.hookIndex = 0
    current = instance
    let output
    try {
      output = instance.Component(instance.props)
    } finally {
      current = null
    }
    const count = instance.hookIndex
    if (previousKinds) {
      if (count !== previousKinds.length) {
        throw new Error(
          'Rules of Hooks violation: render #' + (instance.renderCount + 1) +
          ' called ' + count + ' hooks, previous render called ' + previousKinds.length,
        )
      }
      for (let index = 0; index < count; index += 1) {
        if (instance.hooks[index].kind !== previousKinds[index]) {
          throw new Error('Rules of Hooks violation at slot ' + index + ': hook kind order changed')
        }
      }
    }
    const kinds = []
    for (let index = 0; index < count; index += 1) kinds.push(instance.hooks[index].kind)
    instance.hookKinds = kinds
    instance.renderCount += 1
    instance.tree = { type: '#root', props: {}, children: [] }
    expandChildren([output], instance.tree.children)
    runEffects(instance)
  }

  function flushInstance(instance) {
    let guard = 0
    while (instance.mounted && instance.dirty) {
      guard += 1
      if (guard > 100) throw new Error('Hook harness detected a possible infinite re-render loop')
      instance.dirty = false
      renderOnce(instance)
    }
  }

  function mount(Component, props) {
    const instance = {
      Component,
      props: props || {},
      hooks: [],
      hookKinds: null,
      hookIndex: 0,
      renderCount: 0,
      tree: null,
      dirty: true,
      mounted: true,
    }
    root = instance
    flushInstance(instance)
    return {
      get tree() { return instance.tree },
      get renderCount() { return instance.renderCount },
      rerender(nextProps) {
        if (!instance.mounted) throw new Error('Cannot rerender an unmounted component')
        instance.props = nextProps || {}
        instance.dirty = true
        flushInstance(instance)
      },
      flush() {
        flushInstance(instance)
      },
      unmount() {
        if (!instance.mounted) return
        instance.mounted = false
        const hooks = instance.hooks
        for (let index = 0; index < hooks.length; index += 1) {
          const entry = hooks[index]
          if (entry && entry.kind === 'effect' && typeof entry.cleanup === 'function') {
            const cleanup = entry.cleanup
            entry.cleanup = null
            cleanup()
          }
        }
        instance.dirty = false
        if (root === instance) root = null
      },
    }
  }

  return { React: ReactImpl, mount, componentPropsLog, getMemoStats: () => ({ renders: memoRenderCount, skips: memoSkipCount }) }
}

function walkTree(node, visit) {
  if (!node || typeof node === 'string') return
  visit(node)
  for (const child of node.children) {
    if (typeof child !== 'string') walkTree(child, visit)
  }
}

function collectNodes(root, predicate) {
  const out = []
  walkTree(root, (node) => {
    if (predicate(node)) out.push(node)
  })
  return out
}

function nodeClasses(node) {
  const value = node && node.props && node.props.className
  return typeof value === 'string' ? value.split(/\s+/).filter(Boolean) : []
}

function hasNodeClass(node, cls) {
  return nodeClasses(node).includes(cls)
}

function findNodesByClass(root, cls) {
  return collectNodes(root, (node) => hasNodeClass(node, cls))
}

function textContent(node) {
  if (typeof node === 'string') return node
  if (!node) return ''
  return node.children.map(textContent).join('')
}

function findButton(root, matcher) {
  const buttons = collectNodes(root, (node) => node.type === 'button')
  return buttons.find((node) => {
    const text = textContent(node).trim()
    const aria = node.props && node.props['aria-label']
    if (typeof matcher === 'string') return text === matcher || text.includes(matcher) || aria === matcher
    return matcher(node, text, aria)
  })
}

function clickNode(node) {
  if (!node || !node.props || typeof node.props.onClick !== 'function') {
    throw new Error('Test tried to click a node without onClick')
  }
  node.props.onClick({ preventDefault() {}, stopPropagation() {}, target: node, currentTarget: node })
}

function jsonResponse(data, status) {
  const code = typeof status === 'number' ? status : 200
  return {
    ok: code >= 200 && code < 300,
    status: code,
    text() {
      return Promise.resolve(JSON.stringify(data))
    },
  }
}

function createFetchMock(options) {
  const opts = options || {}
  const calls = []
  const fetchMock = (url, init) => {
    const call = {
      url: String(url),
      method: (init && init.method) || 'GET',
      init: init || {},
      body: init && init.body,
    }
    calls.push(call)
    return Promise.resolve().then(() => {
      if (typeof opts.responder === 'function') {
        const custom = opts.responder(call, calls.length)
        if (custom !== undefined) return custom
      }
      if (call.method === 'GET' && call.url === 'api/skill-slim/report') {
        const report = typeof opts.report === 'function' ? opts.report(call, calls.length) : (opts.report || makeReport())
        return jsonResponse(report)
      }
      throw new Error('Unexpected fetch in test: ' + call.method + ' ' + call.url)
    })
  }
  fetchMock.calls = calls
  fetchMock.reportCalls = () => calls.filter((call) => call.method === 'GET' && call.url === 'api/skill-slim/report')
  fetchMock.postCalls = (suffix) => calls.filter((call) =>
    call.method === 'POST' && call.url === 'api/skill-slim/' + suffix)
  return fetchMock
}

function makeSkill(overrides) {
  return Object.assign({
    id: 'skill-a',
    name: 'alpha-skill',
    source: 'user-dsh',
    sourceLabel: '全局',
    sourceGroup: 'user',
    status: 'resident',
    canToggle: true,
    purpose: 'UI 审查',
    description: 'alpha skill description',
    fileSha256: 'sha-alpha',
    rank: 1,
    badges: [],
    triggerHints: ['审查界面'],
    structure: { layout: 'flat', headings: ['用法'] },
    path: 'C:/skills/alpha/SKILL.md',
    footprint: {
      residentTokens: 120,
      potentialResidentTokens: 120,
      residentChars: 480,
      bodyTokens: 3000,
      bodyChars: 3000,
      bodyBytes: 4096,
      bodyMeasured: true,
      descriptionTruncated: false,
      extraFileCount: 1,
      extraBytes: 1024,
      totalOnDemandBytes: 5120,
    },
  }, overrides || {})
}

function makeReport(overrides) {
  const base = {
    ok: true,
    host: { registryAvailable: true, registryComplete: true, sisterPlugin: { installed: false } },
    summary: {
      activeResidentSkills: 1,
      hibernatedSkills: 1,
      totalSkills: 2,
      totalCatalogTokens: 1200,
      savedResidentTokens: 300,
      catalogWrapperTokens: 150,
      totalResidentChars: 800,
      totalBodyTokens: 4500,
      totalOnDemandBytes: 3072,
      truncatedDescriptions: 0,
      shadowedSkills: 0,
      writableResidentTokens: 7,
    },
    latestSnapshot: { summary: '最近一次修改' },
    skills: [
      makeSkill(),
      makeSkill({
        id: 'skill-b',
        name: 'beta-skill',
        source: 'project-dsh',
        sourceLabel: '工作区',
        sourceGroup: 'workspace',
        status: 'hibernated',
        purpose: '发布核对',
        description: 'beta skill description',
        fileSha256: 'sha-beta',
        rank: 2,
        footprint: {
          residentTokens: 0,
          potentialResidentTokens: 80,
          residentChars: 0,
          bodyTokens: 4500,
          bodyChars: 4500,
          bodyBytes: 8192,
          bodyMeasured: true,
          descriptionTruncated: false,
          extraFileCount: 0,
          extraBytes: 0,
          totalOnDemandBytes: 8192,
        },
      }),
    ],
    warnings: [],
  }
  const merged = Object.assign({}, base, overrides || {})
  if (overrides && overrides.summary) merged.summary = Object.assign({}, base.summary, overrides.summary)
  if (overrides && overrides.host) merged.host = Object.assign({}, base.host, overrides.host)
  if (overrides && overrides.skills) merged.skills = overrides.skills
  if (overrides && 'latestSnapshot' in overrides) merged.latestSnapshot = overrides.latestSnapshot
  return merged
}

function mountPage(options) {
  const opts = options || {}
  const harness = createHookHarness()
  const loaded = loadClientSandbox({ fetch: opts.fetch, localStorage: opts.localStorage })
  const plugin = loaded.definition.factory((name) => {
    assert.equal(name, 'react')
    return harness.React
  })
  const mode = opts.mode === 'standalone' ? 'standalone' : 'embedded'
  const activeRegs = new Map()
  const declaredSlots = new Set(mode === 'standalone' ? ['sidebar.panellist', 'main'] : ['plugin-slim.tabs'])
  const injectors = new Map()
  const ctx = {
    slots: {
      spec(name) {
        return declaredSlots.has(name) ? { kind: 'list', scope: 'root' } : undefined
      },
      inject(name, cb) {
        injectors.set(name, cb)
        let cleanup = null
        if (declaredSlots.has(name)) cleanup = cb()
        return () => {
          if (typeof cleanup === 'function') cleanup()
          injectors.delete(name)
        }
      },
      register(meta, Component) {
        const key = meta.name + ':' + (meta.id || meta.key || '')
        activeRegs.set(key, { meta, Component })
        return () => {
          activeRegs.delete(key)
        }
      },
    },
    get(serviceName) {
      return (opts.services && opts.services[serviceName]) || null
    },
    effect() {},
  }
  plugin.apply(ctx)
  const key = mode === 'standalone' ? 'main:skill-slim' : 'plugin-slim.tabs:skills'
  const entry = activeRegs.get(key)
  assert.ok(entry, 'expected slot registration ' + key)
  const page = harness.mount(entry.Component, opts.props || {})
  return { harness, page, activeRegs, ctx, fetchMock: opts.fetch }
}

async function settle(page) {
  await new Promise((resolve) => setTimeout(resolve, 0))
  page.flush()
  await Promise.resolve()
  page.flush()
}

async function mountScanCase(initialProps) {
  const fetchMock = createFetchMock()
  const descriptors = []
  const contract = { hostRefresh: 0 }
  const props = Object.assign({
    slimSetTopActions: (descriptor) => {
      if (descriptor) descriptors.push(descriptor)
    },
    slimRequestHostRefresh: () => {
      contract.hostRefresh += 1
    },
    slimScanMode: 'both',
    slimHostRevision: 0,
    slimSyncScanToken: 0,
  }, initialProps || {})
  const mounted = mountPage({ fetch: fetchMock, props })
  await settle(mounted.page)
  assert.equal(fetchMock.reportCalls().length, 1)
  const latestDescriptor = () => descriptors[descriptors.length - 1]
  return { fetchMock, mounted, descriptors, contract, props, latestDescriptor }
}

/* ------------------------------------------------------------------ *
 * M3-b tests: protocol v1.1, scan dedup, host revisions, busy guard
 * ------------------------------------------------------------------ */

test('M3b-1 pure exports stay frozen, normalizeScanMode only accepts both, and top actions descriptor is complete', () => {
  const { exports } = loadClientSandbox()
  assert.ok(exports)
  assert.ok(Object.isFrozen(exports))
  assert.equal(typeof exports.normalizeScanMode, 'function')
  assert.equal(typeof exports.buildEmbeddedTopActionsDescriptor, 'function')

  assert.equal(exports.normalizeScanMode('both'), 'both')
  for (const value of ['current', '', null, undefined, 'bogus']) {
    assert.equal(exports.normalizeScanMode(value), 'current', 'normalizeScanMode(' + String(value) + ')')
  }

  const actionKeys = (descriptor) => Array.from(descriptor.actions, (action) => action.key)
  const summary = {
    activeResidentSkills: 1,
    hibernatedSkills: 1,
    totalSkills: 2,
    totalCatalogTokens: 1200,
    savedResidentTokens: 300,
    catalogWrapperTokens: 150,
  }

  let refreshCalls = 0
  let undoCalls = 0
  const refresh = () => { refreshCalls += 1 }
  const undo = () => { undoCalls += 1 }

  const loadingDescriptor = exports.buildEmbeddedTopActionsDescriptor({ loading: true, hasReport: false, refresh, undo })
  assert.equal(loadingDescriptor.summary, '加载中…')
  assert.equal(loadingDescriptor.summaryTitle, '正在静态读取技能目录…')
  assert.equal(loadingDescriptor.loading, true)
  assert.deepEqual(actionKeys(loadingDescriptor), ['undo', 'refresh'])
  assert.equal(loadingDescriptor.refresh, refresh)
  assert.equal(loadingDescriptor.actions[0].onClick, undo)
  assert.equal(loadingDescriptor.actions[1].onClick, refresh)
  assert.equal(loadingDescriptor.actions[0].disabled, true)
  assert.equal(loadingDescriptor.actions[0].label, '撤销')
  assert.equal(loadingDescriptor.actions[0].title, '当前没有可撤销的快照')
  assert.equal(loadingDescriptor.actions[1].disabled, true)
  assert.equal(loadingDescriptor.actions[1].label, '体检中…')
  loadingDescriptor.refresh()
  loadingDescriptor.actions[1].onClick()
  loadingDescriptor.actions[0].onClick()
  assert.equal(refreshCalls, 2)
  assert.equal(undoCalls, 1)

  const pendingDescriptor = exports.buildEmbeddedTopActionsDescriptor({
    loading: false,
    hasReport: true,
    registryPending: true,
    summary,
    snapshot: null,
  })
  assert.equal(pendingDescriptor.summary, '注册表初始化中…')
  assert.ok(pendingDescriptor.summaryTitle.includes('技能注册表仍在初始化，清单可能不完整'))
  assert.equal(pendingDescriptor.actions[0].disabled, true)
  assert.equal(pendingDescriptor.actions[1].disabled, false)

  let liveRefreshCalls = 0
  let liveUndoCalls = 0
  const normalDescriptor = exports.buildEmbeddedTopActionsDescriptor({
    loading: false,
    busy: '',
    hasReport: true,
    loadError: false,
    registryPending: false,
    summary,
    snapshot: { summary: '休眠 alpha-skill' },
    refresh: () => { liveRefreshCalls += 1 },
    undo: () => { liveUndoCalls += 1 },
  })
  assert.equal(normalDescriptor.summary, '常驻 ~1,200 tokens · 已省 ~300 tokens')
  assert.equal(
    normalDescriptor.summaryTitle,
    '常驻 1 个技能 · 已休眠 1 个 · 共 2 个 · 每轮技能目录约 ~1,200 tokens（含框架提示 ~150 tokens）',
  )
  assert.deepEqual(actionKeys(normalDescriptor), ['undo', 'refresh'])
  assert.equal(normalDescriptor.actions[0].disabled, false)
  assert.equal(normalDescriptor.actions[0].title, '撤销：休眠 alpha-skill')
  assert.equal(normalDescriptor.actions[1].disabled, false)
  assert.equal(normalDescriptor.actions[1].label, '重新体检')
  normalDescriptor.refresh()
  normalDescriptor.actions[1].onClick()
  normalDescriptor.actions[0].onClick()
  assert.equal(liveRefreshCalls, 2)
  assert.equal(liveUndoCalls, 1)

  const noSnapshotDescriptor = exports.buildEmbeddedTopActionsDescriptor({
    hasReport: true,
    summary,
    snapshot: null,
  })
  assert.equal(noSnapshotDescriptor.actions[0].disabled, true)
  assert.equal(noSnapshotDescriptor.actions[0].title, '当前没有可撤销的快照')

  const busyUndoDescriptor = exports.buildEmbeddedTopActionsDescriptor({
    hasReport: true,
    busy: 'undo',
    summary,
    snapshot: { summary: '最近一次修改' },
  })
  assert.equal(busyUndoDescriptor.busy, 'undo')
  assert.equal(busyUndoDescriptor.actions[0].label, '撤销中…')
  assert.equal(busyUndoDescriptor.actions[0].disabled, true)
  assert.equal(busyUndoDescriptor.actions[1].disabled, true)

  const failedDescriptor = exports.buildEmbeddedTopActionsDescriptor({
    loading: false,
    hasReport: false,
    loadError: true,
  })
  assert.equal(failedDescriptor.summary, '体检失败 · 可重新体检')
  assert.equal(failedDescriptor.summaryTitle, '没有拿到技能报告，也未修改任何文件；可点击重新体检重试')
  assert.equal(failedDescriptor.actions[0].disabled, true)
  assert.equal(failedDescriptor.actions[1].disabled, false)
  assert.equal(failedDescriptor.actions[1].label, '重新体检')

  const emptyDescriptor = exports.buildEmbeddedTopActionsDescriptor({})
  assert.equal(emptyDescriptor.summary, '暂无技能报告')
  assert.equal(emptyDescriptor.summaryTitle, '尚未取得技能报告')
})

test('M3b-2 embedded v1.1 relays top actions, hides .ss-shell-top, dedupes inline setters, and clears with latest setter on unmount', async () => {
  let reportVariant = makeReport()
  const fetchMock = createFetchMock({ report: () => reportVariant })
  const setterEvents = []
  const makeSetter = (id) => (descriptor) => {
    setterEvents.push({ id, descriptor })
  }
  const props = {
    slimSetTopActions: makeSetter(1),
    slimRequestHostRefresh: () => {},
    slimScanMode: 'both',
    slimHostRevision: 0,
    slimSyncScanToken: 0,
  }
  const mounted = mountPage({ fetch: fetchMock, props })
  await settle(mounted.page)
  assert.equal(findNodesByClass(mounted.page.tree, 'ss-shell-top').length, 0)

  const latestDescriptor = () => {
    for (let index = setterEvents.length - 1; index >= 0; index -= 1) {
      if (setterEvents[index].descriptor) return setterEvents[index].descriptor
    }
    return null
  }
  const firstDescriptor = latestDescriptor()
  assert.ok(firstDescriptor, 'setter must receive a descriptor after mount + report')
  assert.equal(firstDescriptor.summary, '常驻 ~1,200 tokens · 已省 ~300 tokens')
  assert.equal(
    firstDescriptor.summaryTitle,
    '常驻 1 个技能 · 已休眠 1 个 · 共 2 个 · 每轮技能目录约 ~1,200 tokens（含框架提示 ~150 tokens）',
  )
  assert.equal(typeof firstDescriptor.refresh, 'function')
  assert.deepEqual(Array.from(firstDescriptor.actions, (action) => action.key), ['undo', 'refresh'])
  assert.equal(firstDescriptor.actions[0].disabled, false)
  assert.equal(firstDescriptor.actions[1].disabled, false)
  assert.equal(firstDescriptor.actions[1].onClick, firstDescriptor.refresh)
  assert.equal(typeof firstDescriptor.actions[0].onClick, 'function')

  // Latest snapshot toggles undo disabled state and summary is refreshed.
  reportVariant = makeReport({
    latestSnapshot: null,
    summary: { totalCatalogTokens: 900, savedResidentTokens: 450 },
  })
  firstDescriptor.refresh()
  await settle(mounted.page)
  const refreshedDescriptor = latestDescriptor()
  assert.notEqual(refreshedDescriptor, firstDescriptor)
  assert.equal(refreshedDescriptor.summary, '常驻 ~900 tokens · 已省 ~450 tokens')
  assert.equal(refreshedDescriptor.actions[0].disabled, true)
  assert.equal(refreshedDescriptor.actions[0].title, '当前没有可撤销的快照')

  // New inline setter references with unchanged report fields must not loop or re-report.
  const setterCallsBefore = setterEvents.length
  const rendersBefore = mounted.page.renderCount
  let currentProps = props
  for (let id = 2; id <= 4; id += 1) {
    currentProps = Object.assign({}, currentProps, { slimSetTopActions: makeSetter(id) })
    mounted.page.rerender(currentProps)
  }
  assert.equal(setterEvents.length, setterCallsBefore)
  assert.equal(mounted.page.renderCount, rendersBefore + 3)
  assert.equal(findNodesByClass(mounted.page.tree, 'ss-shell-top').length, 0)

  mounted.page.unmount()
  const nullEvents = setterEvents.filter((event) => event.descriptor === null)
  assert.equal(nullEvents.length, 1)
  assert.equal(nullEvents[0].id, 4)
})

test('M3b-2b embedded legacy host without slimSetTopActions keeps compact .ss-shell-top', async () => {
  const mounted = mountPage({ fetch: createFetchMock(), props: {} })
  await settle(mounted.page)
  const tree = mounted.page.tree
  const rootNode = findNodesByClass(tree, 'ss-root')[0]
  assert.ok(nodeClasses(rootNode).includes('ss-embedded'))
  const topNodes = findNodesByClass(tree, 'ss-shell-top')
  assert.equal(topNodes.length, 1)
  const topText = textContent(topNodes[0])
  assert.ok(topText.includes('技能 · 常驻 ~1,200 tokens'))
  assert.ok(topText.includes('已休眠省下 ~300 tokens'))
  assert.ok(findButton(topNodes[0], '撤销'))
  assert.ok(findButton(topNodes[0], '重新体检'))
  assert.equal(findNodesByClass(tree, 'ss-banner-error').length, 0)
  mounted.page.unmount()
})

test('M3b-2c standalone mode renders full header and never calls slimSetTopActions', async () => {
  let setterCalls = 0
  const mounted = mountPage({
    mode: 'standalone',
    fetch: createFetchMock(),
    props: { slimSetTopActions: () => { setterCalls += 1 } },
  })
  await settle(mounted.page)
  const tree = mounted.page.tree
  assert.equal(setterCalls, 0)
  const rootNode = findNodesByClass(tree, 'ss-root')[0]
  assert.equal(nodeClasses(rootNode).includes('ss-embedded'), false)
  const topNodes = findNodesByClass(tree, 'ss-shell-top')
  assert.equal(topNodes.length, 1)
  assert.equal(findNodesByClass(topNodes[0], 'ss-brand').length, 1)
  const topText = textContent(topNodes[0])
  assert.ok(topText.includes('轻装 · 技能'))
  assert.ok(topText.includes('0 Agent 工具 · 不读聊天正文'))
  assert.ok(findButton(topNodes[0], '撤销'))
  assert.ok(findButton(topNodes[0], '重新体检'))
  mounted.page.unmount()
  assert.equal(setterCalls, 0)
})

test('M3b-3 slimHostRevision initial value does not double fetch and later increment silently keeps query, selection, and drawer', async () => {
  const fetchMock = createFetchMock()
  const mounted = mountPage({ fetch: fetchMock, props: { slimHostRevision: 2 } })
  await settle(mounted.page)
  assert.equal(fetchMock.reportCalls().length, 1)

  let checkbox = collectNodes(mounted.page.tree, (node) => node.type === 'input' && node.props.type === 'checkbox')[0]
  assert.ok(checkbox)
  checkbox.props.onChange({ target: {} })
  mounted.page.flush()
  checkbox = collectNodes(mounted.page.tree, (node) => node.type === 'input' && node.props.type === 'checkbox')[0]
  assert.equal(checkbox.props.checked, true)

  let search = collectNodes(mounted.page.tree, (node) => node.type === 'input' && node.props.type === 'search')[0]
  assert.ok(search)
  search.props.onChange({ target: { value: 'alpha' } })
  mounted.page.flush()
  search = collectNodes(mounted.page.tree, (node) => node.type === 'input' && node.props.type === 'search')[0]
  assert.equal(search.props.value, 'alpha')

  const nameButton = collectNodes(
    mounted.page.tree,
    (node) => node.type === 'button' && hasNodeClass(node, 'ss-name') && textContent(node).trim() === 'alpha-skill',
  )[0]
  assert.ok(nameButton)
  clickNode(nameButton)
  mounted.page.flush()
  assert.equal(findNodesByClass(mounted.page.tree, 'ss-drawer').length, 1)

  mounted.page.rerender({ slimHostRevision: 3 })
  assert.equal(fetchMock.reportCalls().length, 2)
  await settle(mounted.page)
  assert.equal(fetchMock.reportCalls().length, 2)

  const tree = mounted.page.tree
  search = collectNodes(tree, (node) => node.type === 'input' && node.props.type === 'search')[0]
  checkbox = collectNodes(tree, (node) => node.type === 'input' && node.props.type === 'checkbox')[0]
  assert.equal(search.props.value, 'alpha')
  assert.equal(checkbox.props.checked, true)
  const drawer = findNodesByClass(tree, 'ss-drawer')[0]
  assert.ok(drawer)
  assert.ok(textContent(drawer).includes('alpha-skill'))
  mounted.page.unmount()
})

test('M3b-4 descriptor.refresh and slimSyncScanToken dedupe only across sources in both orders and refetch after 120ms', async () => {
  // Order A: descriptor.refresh() first, then rerender token 0 -> 1.
  const orderA = await mountScanCase({ slimSyncScanToken: 0 })
  orderA.latestDescriptor().refresh()
  assert.equal(orderA.fetchMock.reportCalls().length, 2)
  orderA.mounted.page.rerender(Object.assign({}, orderA.props, { slimSyncScanToken: 1 }))
  assert.equal(orderA.fetchMock.reportCalls().length, 2)
  assert.equal(orderA.contract.hostRefresh, 0)
  await settle(orderA.mounted.page)
  assert.equal(orderA.fetchMock.reportCalls().length, 2)
  assert.equal(orderA.contract.hostRefresh, 0)
  orderA.mounted.page.unmount()

  // Order B: rerender token 1 -> 2 first, then descriptor.refresh().
  const orderB = await mountScanCase({ slimSyncScanToken: 1 })
  assert.equal(orderB.fetchMock.reportCalls().length, 1)
  const descriptorB = orderB.latestDescriptor()
  orderB.mounted.page.rerender(Object.assign({}, orderB.props, { slimSyncScanToken: 2 }))
  assert.equal(orderB.fetchMock.reportCalls().length, 2)
  descriptorB.refresh()
  assert.equal(orderB.fetchMock.reportCalls().length, 2)
  assert.equal(orderB.contract.hostRefresh, 0)
  await settle(orderB.mounted.page)
  assert.equal(orderB.fetchMock.reportCalls().length, 2)
  assert.equal(orderB.contract.hostRefresh, 0)

  // After the 120ms cross-source window passes, a fresh trigger fetches normally.
  await new Promise((resolve) => setTimeout(resolve, 150))
  descriptorB.refresh()
  assert.equal(orderB.fetchMock.reportCalls().length, 3)
  await settle(orderB.mounted.page)
  assert.equal(orderB.fetchMock.reportCalls().length, 3)
  assert.equal(orderB.contract.hostRefresh, 0)
  orderB.mounted.page.unmount()

  // Single descriptor.refresh() triggers exactly one GET.
  const single = await mountScanCase({})
  single.latestDescriptor().refresh()
  assert.equal(single.fetchMock.reportCalls().length, 2)
  await settle(single.mounted.page)
  assert.equal(single.fetchMock.reportCalls().length, 2)
  assert.equal(single.contract.hostRefresh, 0)
  single.mounted.page.unmount()

  // Two consecutive descriptor.refresh() calls are not falsely deduped.
  const doubleRefresh = await mountScanCase({})
  doubleRefresh.latestDescriptor().refresh()
  doubleRefresh.latestDescriptor().refresh()
  assert.equal(doubleRefresh.fetchMock.reportCalls().length, 3)
  await settle(doubleRefresh.mounted.page)
  assert.equal(doubleRefresh.fetchMock.reportCalls().length, 3)
  assert.equal(doubleRefresh.contract.hostRefresh, 0)
  doubleRefresh.mounted.page.unmount()

  // Two consecutive token increments are not falsely deduped.
  const doubleToken = await mountScanCase({ slimSyncScanToken: 0 })
  doubleToken.mounted.page.rerender(Object.assign({}, doubleToken.props, { slimSyncScanToken: 1 }))
  assert.equal(doubleToken.fetchMock.reportCalls().length, 2)
  doubleToken.mounted.page.rerender(Object.assign({}, doubleToken.props, { slimSyncScanToken: 2 }))
  assert.equal(doubleToken.fetchMock.reportCalls().length, 3)
  await settle(doubleToken.mounted.page)
  assert.equal(doubleToken.fetchMock.reportCalls().length, 3)
  assert.equal(doubleToken.contract.hostRefresh, 0)
  doubleToken.mounted.page.unmount()
})

test('M3b-5 internal refresh notifies host only when embedded and slimScanMode is both', async () => {
  const bothFetch = createFetchMock({ report: () => makeReport({ host: { registryComplete: false } }) })
  let bothNotify = 0
  const bothMounted = mountPage({
    fetch: bothFetch,
    props: {
      slimScanMode: 'both',
      slimRequestHostRefresh: () => { bothNotify += 1 },
    },
  })
  await settle(bothMounted.page)
  assert.equal(bothFetch.reportCalls().length, 1)
  const bothButton = findButton(bothMounted.page.tree, '立即重新体检')
  assert.ok(bothButton)
  clickNode(bothButton)
  bothMounted.page.flush()
  assert.equal(bothFetch.reportCalls().length, 2)
  assert.equal(bothNotify, 1)
  await settle(bothMounted.page)
  assert.equal(bothFetch.reportCalls().length, 2)
  assert.equal(bothNotify, 1)
  bothMounted.page.unmount()

  const currentFetch = createFetchMock({ report: () => makeReport({ host: { registryComplete: false } }) })
  let currentNotify = 0
  const currentMounted = mountPage({
    fetch: currentFetch,
    props: {
      slimScanMode: 'current',
      slimRequestHostRefresh: () => { currentNotify += 1 },
    },
  })
  await settle(currentMounted.page)
  assert.equal(currentFetch.reportCalls().length, 1)
  const currentButton = findButton(currentMounted.page.tree, '立即重新体检')
  assert.ok(currentButton)
  clickNode(currentButton)
  currentMounted.page.flush()
  assert.equal(currentFetch.reportCalls().length, 2)
  assert.equal(currentNotify, 0)
  await settle(currentMounted.page)
  assert.equal(currentFetch.reportCalls().length, 2)
  assert.equal(currentNotify, 0)
  currentMounted.page.unmount()
})

test('M3b-6 busy write op blocks descriptor.refresh, revision, token, and retry button, then keeps actionError', async () => {
  let mode = 'ok'
  let resolveToggle = null
  const pendingToggle = new Promise((resolve) => { resolveToggle = resolve })
  const fetchMock = createFetchMock({
    responder(call) {
      if (call.method === 'GET' && call.url === 'api/skill-slim/report') {
        if (mode === 'fail') {
          return jsonResponse({ ok: false, code: 'INTERNAL_ERROR', error: '模拟重新体检失败' }, 500)
        }
        return jsonResponse(makeReport())
      }
      if (call.method === 'POST' && call.url === 'api/skill-slim/toggle') {
        return pendingToggle
      }
      return undefined
    },
  })
  const descriptors = []
  const baseProps = {
    slimSetTopActions: (descriptor) => {
      if (descriptor) descriptors.push(descriptor)
    },
    slimRequestHostRefresh: () => {},
    slimScanMode: 'current',
    slimHostRevision: 1,
    slimSyncScanToken: 1,
  }
  const mounted = mountPage({ fetch: fetchMock, props: baseProps })
  await settle(mounted.page)
  assert.equal(fetchMock.reportCalls().length, 1)

  // First create a persistent loadError banner while a report already exists.
  mode = 'fail'
  mounted.page.rerender(Object.assign({}, baseProps, { slimHostRevision: 2 }))
  await settle(mounted.page)
  assert.equal(fetchMock.reportCalls().length, 2)
  const retryBefore = findButton(mounted.page.tree, '重试')
  assert.ok(retryBefore)
  assert.equal(Boolean(retryBefore.props.disabled), false)

  // Start a toggle write; its POST stays pending to simulate in-flight busy.
  const toggleButton = collectNodes(
    mounted.page.tree,
    (node) => node.type === 'button' && node.props['aria-label'] === '常驻休眠 alpha-skill',
  )[0]
  assert.ok(toggleButton)
  clickNode(toggleButton)
  mounted.page.flush()
  assert.equal(fetchMock.postCalls('toggle').length, 1)
  assert.equal(fetchMock.reportCalls().length, 2)
  const busyDescriptor = descriptors[descriptors.length - 1]
  assert.equal(busyDescriptor.busy, 'toggle:skill-a')

  // All host-triggered refreshes must be skipped while busy.
  busyDescriptor.refresh()
  assert.equal(fetchMock.reportCalls().length, 2)
  mounted.page.rerender(Object.assign({}, baseProps, { slimHostRevision: 3, slimSyncScanToken: 1 }))
  assert.equal(fetchMock.reportCalls().length, 2)
  mounted.page.rerender(Object.assign({}, baseProps, { slimHostRevision: 3, slimSyncScanToken: 2 }))
  assert.equal(fetchMock.reportCalls().length, 2)

  const retryBusy = findButton(mounted.page.tree, '重试')
  assert.ok(retryBusy)
  assert.equal(retryBusy.props.disabled, true)

  // Fail the POST; actionError must surface and stay visible.
  resolveToggle(jsonResponse({ ok: false, code: 'SKILL_CONFLICT', error: '技能文件刚被外部修改' }, 409))
  await settle(mounted.page)
  assert.equal(fetchMock.reportCalls().length, 2)
  assert.equal(fetchMock.postCalls('toggle').length, 1)
  const actionBanner = collectNodes(
    mounted.page.tree,
    (node) => hasNodeClass(node, 'ss-banner-error') &&
      textContent(node).includes('技能文件刚被外部修改，本次未写入'),
  )
  assert.equal(actionBanner.length, 1)
  assert.ok(textContent(actionBanner[0]).includes('确定未改动任何技能文件'))
  await settle(mounted.page)
  assert.ok(textContent(mounted.page.tree).includes('技能文件刚被外部修改，本次未写入'))
  mounted.page.unmount()
})

test('M3b-7 ownerPlugin tab switch works via slimSwitchTab and legacy embedded/switchTab props', async () => {
  const pluginSkill = makeSkill({
    id: 'plugin-superpowers',
    name: 'superpowers',
    source: 'plugin-dsh',
    sourceLabel: '插件附带',
    sourceGroup: 'plugin',
    status: 'readonly',
    canToggle: false,
    ownerPlugin: 'superpowers-dsh',
    readOnlyReason: 'plugin-provided',
    purpose: '插件附带技能',
    description: 'plugin skill description',
    path: '',
  })
  const report = makeReport({ skills: [makeSkill(), pluginSkill] })

  const switchCalls = []
  const fetchMock = createFetchMock({ report })
  const mounted = mountPage({
    fetch: fetchMock,
    props: {
      slimSwitchTab: (tab, options) => {
        switchCalls.push({ tab, ownerPlugin: options && options.ownerPlugin })
      },
    },
  })
  await settle(mounted.page)
  const manageButton = findButton(mounted.page.tree, '去插件管理停用')
  assert.ok(manageButton)
  clickNode(manageButton)
  assert.equal(switchCalls.length, 1)
  assert.equal(switchCalls[0].tab, 'plugins')
  assert.equal(switchCalls[0].ownerPlugin, 'superpowers-dsh')
  mounted.page.unmount()

  const legacyCalls = []
  const legacyFetch = createFetchMock({ report })
  const legacy = mountPage({
    mode: 'standalone',
    fetch: legacyFetch,
    props: {
      embedded: true,
      switchTab: (tab, options) => {
        legacyCalls.push({ tab, ownerPlugin: options && options.ownerPlugin })
      },
    },
  })
  await settle(legacy.page)
  const legacyRoot = findNodesByClass(legacy.page.tree, 'ss-root')[0]
  assert.ok(nodeClasses(legacyRoot).includes('ss-embedded'))
  const legacyManage = findButton(legacy.page.tree, '去插件管理停用')
  assert.ok(legacyManage)
  clickNode(legacyManage)
  assert.equal(legacyCalls.length, 1)
  assert.equal(legacyCalls[0].tab, 'plugins')
  assert.equal(legacyCalls[0].ownerPlugin, 'superpowers-dsh')
  legacy.page.unmount()
})

/* ------------------------------------------------------------------ *
 * M4 tests: Scheme A plugin promo card, standalone header, degrade
 * ------------------------------------------------------------------ */

const HIDE_SISTER_KEY = 'dsh-skill-slim:hide-sister-tab'

function createLocalStorage(initial) {
  const store = new Map(Object.entries(initial || {}))
  return {
    getItem(key) { return store.has(key) ? store.get(key) : null },
    setItem(key, value) { store.set(key, String(value)) },
    removeItem(key) { store.delete(key) },
    has(key) { return store.has(key) },
  }
}

function makePluginSkill(overrides) {
  return makeSkill(Object.assign({
    id: 'plugin-superpowers',
    name: 'superpowers',
    source: 'plugin-dsh',
    sourceLabel: '插件附带',
    sourceGroup: 'plugin',
    status: 'readonly',
    canToggle: false,
    ownerPlugin: 'superpowers-dsh',
    readOnlyReason: 'plugin-provided',
    purpose: '插件附带技能',
    description: 'plugin skill description',
    path: '',
  }, overrides || {}))
}

test('M4-1 单装顶栏清爽化：无 .ss-sistertabs、无「姊妹版」文案，client.js 仅含本仓白名单 https:// 外链且旧键名不变', async () => {
  assert.equal(CLIENT_SOURCE.includes('姊妹版'), false)
  assert.equal(CLIENT_SOURCE.includes('姊妹标签'), false)
  assert.equal(
    CLIENT_SOURCE.split("'https://github.com/fanyingnie2163663/dsh-skill-slim'").join('').includes('https://'),
    false,
    'client.js 除本仓主页白名单链接外不得包含任何 https:// 外链',
  )
  assert.ok(CLIENT_SOURCE.includes(HIDE_SISTER_KEY))

  const mounted = mountPage({ mode: 'standalone', fetch: createFetchMock(), props: {} })
  await settle(mounted.page)
  const tree = mounted.page.tree
  const topNodes = findNodesByClass(tree, 'ss-shell-top')
  assert.equal(topNodes.length, 1)
  assert.equal(findNodesByClass(tree, 'ss-sistertabs').length, 0)
  assert.equal(findNodesByClass(topNodes[0], 'ss-sistertabs').length, 0)
  const allText = textContent(tree)
  assert.equal(allText.includes('姊妹版'), false)
  assert.equal(allText.includes('姊妹标签'), false)
  assert.ok(textContent(topNodes[0]).includes('轻装 · 技能'))
  mounted.page.unmount()
})

test('M4-2a 未安装插件版推荐卡：Hero 下方渲染、兜底命令与按钮、无 openList 时不显示插件页按钮', async () => {
  const mounted = mountPage({
    mode: 'standalone',
    fetch: createFetchMock({ report: makeReport({ host: { sisterPlugin: { installed: false } } }) }),
    props: {},
  })
  await settle(mounted.page)
  const tree = mounted.page.tree
  const promos = findNodesByClass(tree, 'ss-pluginpromo')
  assert.equal(promos.length, 1)
  const inner = findNodesByClass(tree, 'ss-shell-body-inner')[0]
  assert.ok(inner)
  const heroIndex = inner.children.findIndex((node) => typeof node !== 'string' && hasNodeClass(node, 'ss-hero'))
  const promoIndex = inner.children.findIndex((node) => typeof node !== 'string' && hasNodeClass(node, 'ss-pluginpromo'))
  assert.ok(heroIndex >= 0, 'Hero must render')
  assert.ok(promoIndex > heroIndex, 'promo card must render below Hero')
  const promoText = textContent(promos[0])
  assert.ok(promoText.includes('dsh plugin --profile <你的profile名> add dsh-plugin-slim'))
  assert.ok(findButton(promos[0], '复制命令'))
  assert.ok(findButton(promos[0], '不再提示'))
  assert.equal(findButton(promos[0], '打开 DSH 插件页'), undefined)
  mounted.page.unmount()
})

test('M4-2b 未安装插件版推荐卡：展示宿主 installCommand，有 openList 时点击打开 DSH 插件页', async () => {
  let openListCalls = 0
  const mounted = mountPage({
    mode: 'standalone',
    fetch: createFetchMock({
      report: makeReport({
        host: { sisterPlugin: { installed: false, installCommand: 'dsh plugin add custom-slim' } },
      }),
    }),
    props: {},
    services: {
      pluginNavigation: {
        openList() { openListCalls += 1 },
      },
    },
  })
  await settle(mounted.page)
  const promo = findNodesByClass(mounted.page.tree, 'ss-pluginpromo')[0]
  assert.ok(promo)
  assert.ok(textContent(promo).includes('dsh plugin add custom-slim'))
  const openButton = findButton(promo, '打开 DSH 插件页')
  assert.ok(openButton)
  clickNode(openButton)
  assert.equal(openListCalls, 1)
  mounted.page.unmount()
})

test('M4-2c initialFailure 无 report 时不渲染推荐卡', async () => {
  const fetchMock = createFetchMock({
    responder(call) {
      if (call.method === 'GET' && call.url === 'api/skill-slim/report') {
        return jsonResponse({ ok: false, code: 'INTERNAL_ERROR', error: '模拟首屏体检失败' }, 500)
      }
      return undefined
    },
  })
  const mounted = mountPage({ mode: 'standalone', fetch: fetchMock, props: {} })
  await settle(mounted.page)
  const tree = mounted.page.tree
  assert.equal(findNodesByClass(tree, 'ss-pluginpromo').length, 0)
  assert.ok(textContent(tree).includes('暂时无法完成体检'))
  mounted.page.unmount()
})

test('M4-3 已安装旧版插件推荐卡：旧版升级文案、按 layout 能力显示「打开轻装 · 插件」并调用 selectPanel', async () => {
  const report = makeReport({ host: { sisterPlugin: { installed: true } } })
  const withoutLayout = mountPage({ mode: 'standalone', fetch: createFetchMock({ report }), props: {} })
  await settle(withoutLayout.page)
  let promo = findNodesByClass(withoutLayout.page.tree, 'ss-pluginpromo')[0]
  assert.ok(promo)
  const promoText = textContent(promo)
  assert.ok(promoText.includes('已检测到旧版「轻装 · 插件（dsh-plugin-slim）」'))
  assert.ok(promoText.includes('合并进同一个「轻装」顶栏'))
  assert.equal(findNodesByClass(promo, 'ss-promocommand').length, 0)
  assert.equal(findButton(promo, '打开轻装 · 插件'), undefined)
  assert.ok(findButton(promo, '不再提示'))
  withoutLayout.page.unmount()

  const selected = []
  const withLayout = mountPage({
    mode: 'standalone',
    fetch: createFetchMock({ report }),
    props: {},
    services: {
      layout: {
        selectPanel(id) { selected.push(id) },
      },
    },
  })
  await settle(withLayout.page)
  promo = findNodesByClass(withLayout.page.tree, 'ss-pluginpromo')[0]
  assert.ok(promo)
  const selectButton = findButton(promo, '打开轻装 · 插件')
  assert.ok(selectButton)
  clickNode(selectButton)
  assert.deepEqual(selected, ['plugin-slim'])
  withLayout.page.unmount()
})

test('M4-4 旧 localStorage 键兼容：不再提示写旧键、预置旧键冷启动隐藏、页脚恢复并移除旧键', async () => {
  const storage = createLocalStorage()
  const mounted = mountPage({ mode: 'standalone', fetch: createFetchMock(), props: {}, localStorage: storage })
  await settle(mounted.page)
  assert.equal(findNodesByClass(mounted.page.tree, 'ss-pluginpromo').length, 1)

  const promo = findNodesByClass(mounted.page.tree, 'ss-pluginpromo')[0]
  clickNode(findButton(promo, '不再提示'))
  mounted.page.flush()
  assert.equal(storage.getItem(HIDE_SISTER_KEY), '1')
  assert.equal(findNodesByClass(mounted.page.tree, 'ss-pluginpromo').length, 0)
  let restoreButton = findButton(mounted.page.tree, '显示插件管理推荐')
  assert.ok(restoreButton)

  clickNode(restoreButton)
  mounted.page.flush()
  assert.equal(storage.has(HIDE_SISTER_KEY), false)
  assert.equal(storage.getItem(HIDE_SISTER_KEY), null)
  assert.equal(findNodesByClass(mounted.page.tree, 'ss-pluginpromo').length, 1)
  assert.equal(findButton(mounted.page.tree, '显示插件管理推荐'), undefined)
  mounted.page.unmount()

  const preset = createLocalStorage({ [HIDE_SISTER_KEY]: '1' })
  const cold = mountPage({ mode: 'standalone', fetch: createFetchMock(), props: {}, localStorage: preset })
  await settle(cold.page)
  assert.equal(findNodesByClass(cold.page.tree, 'ss-pluginpromo').length, 0)
  restoreButton = findButton(cold.page.tree, '显示插件管理推荐')
  assert.ok(restoreButton)
  clickNode(restoreButton)
  cold.page.flush()
  assert.equal(preset.has(HIDE_SISTER_KEY), false)
  assert.equal(findNodesByClass(cold.page.tree, 'ss-pluginpromo').length, 1)
  assert.equal(findButton(cold.page.tree, '显示插件管理推荐'), undefined)
  cold.page.unmount()
})

test('M4-5 合体态零渲染：v1.1 slimEmbedded 与旧 v1 embedded 在任意 installed/隐藏状态下都不渲染推荐卡与页脚恢复入口', async () => {
  const variants = [
    { label: 'v1.1 slimEmbedded', mode: 'embedded', props: {} },
    { label: 'legacy v1 embedded', mode: 'standalone', props: { embedded: true } },
  ]
  for (const variant of variants) {
    for (const installed of [false, true]) {
      for (const hidden of [false, true]) {
        const storage = hidden ? createLocalStorage({ [HIDE_SISTER_KEY]: '1' }) : createLocalStorage()
        const mounted = mountPage({
          mode: variant.mode,
          fetch: createFetchMock({ report: makeReport({ host: { sisterPlugin: { installed } } }) }),
          props: variant.props,
          localStorage: storage,
        })
        await settle(mounted.page)
        const tree = mounted.page.tree
        const rootNode = findNodesByClass(tree, 'ss-root')[0]
        const label = variant.label + ' installed=' + installed + ' hidden=' + hidden
        assert.ok(nodeClasses(rootNode).includes('ss-embedded'), label)
        assert.equal(findNodesByClass(tree, 'ss-pluginpromo').length, 0, label)
        assert.equal(findButton(tree, '显示插件管理推荐'), undefined, label)
        mounted.page.unmount()
      }
    }
  }
})

test('M4-6 去插件管理停用单装降级：已装旧版选插件面板、未装优先 openBundle、无 openBundle 恢复并聚焦推荐卡', async () => {
  const pluginSkill = makePluginSkill()
  const uninstalledReport = makeReport({
    host: { sisterPlugin: { installed: false } },
    skills: [makeSkill(), pluginSkill],
  })

  // a) 单装 + installed true + layout.selectPanel
  const selected = []
  const installedReport = makeReport({
    host: { sisterPlugin: { installed: true } },
    skills: [makeSkill(), pluginSkill],
  })
  const installedMounted = mountPage({
    mode: 'standalone',
    fetch: createFetchMock({ report: installedReport }),
    props: {},
    services: {
      layout: {
        selectPanel(id) { selected.push(id) },
      },
    },
  })
  await settle(installedMounted.page)
  const installedManage = findButton(installedMounted.page.tree, '去插件管理停用')
  assert.ok(installedManage)
  clickNode(installedManage)
  assert.deepEqual(selected, ['plugin-slim'])
  installedMounted.page.unmount()

  // b) 单装 + 未装插件 + ownerPlugin + pluginNavigation.openBundle
  const openedBundles = []
  const bundleMounted = mountPage({
    mode: 'standalone',
    fetch: createFetchMock({ report: uninstalledReport }),
    props: {},
    services: {
      pluginNavigation: {
        openBundle(owner) { openedBundles.push(owner) },
      },
    },
  })
  await settle(bundleMounted.page)
  const bundleManage = findButton(bundleMounted.page.tree, '去插件管理停用')
  assert.ok(bundleManage)
  clickNode(bundleManage)
  assert.deepEqual(openedBundles, ['superpowers-dsh'])
  bundleMounted.page.unmount()

  // c) 单装 + 未装插件 + 无 openBundle + 此前已隐藏 → 恢复推荐卡并尝试聚焦/滚动，不抛错
  const storage = createLocalStorage({ [HIDE_SISTER_KEY]: '1' })
  const fallbackMounted = mountPage({
    mode: 'standalone',
    fetch: createFetchMock({ report: uninstalledReport }),
    props: {},
    localStorage: storage,
    services: { pluginNavigation: {} },
  })
  await settle(fallbackMounted.page)
  assert.equal(findNodesByClass(fallbackMounted.page.tree, 'ss-pluginpromo').length, 0)
  assert.ok(findButton(fallbackMounted.page.tree, '显示插件管理推荐'))
  const fallbackManage = findButton(fallbackMounted.page.tree, '去插件管理停用')
  assert.ok(fallbackManage)
  assert.doesNotThrow(() => { clickNode(fallbackManage) })
  fallbackMounted.page.flush()
  assert.equal(storage.has(HIDE_SISTER_KEY), false)
  const restoredPromo = findNodesByClass(fallbackMounted.page.tree, 'ss-pluginpromo')
  assert.equal(restoredPromo.length, 1)
  assert.equal(findButton(fallbackMounted.page.tree, '显示插件管理推荐'), undefined)
  await new Promise((resolve) => setTimeout(resolve, 90))
  fallbackMounted.page.flush()
  assert.ok(restoredPromo[0].__scrollCalls.length >= 1, 'restored promo should receive scrollIntoView')
  assert.equal(restoredPromo[0].__scrollCalls[0].block, 'nearest')
  assert.ok(restoredPromo[0].__focusCalls.length >= 1, 'restored promo should receive focus')
  fallbackMounted.page.unmount()
})

/* ------------------------------------------------------------------ *
 * M5 深度体检（Track B 前端）：按需浮现、防误杀、旧报告兼容
 * ------------------------------------------------------------------ */

function makeDiagnostics(overrides) {
  const base = {
    overlapGroups: [
      {
        id: 'overlap-domain-frontend-design',
        kind: 'domain-overlap',
        severity: 'high',
        domainId: 'frontend-design',
        title: '多个常驻技能覆盖相似的前端界面设计触发面',
        reason: '这些常驻技能命中了相同的界面设计特征，模型可能同时纠结调用哪一个。',
        keepWhen: '若一个侧重规范审查、另一个侧重页面出稿，可保留多个。',
        matchedFeatures: ['前端界面设计', '组件与页面布局'],
        similarity: 0.46,
        members: [
          { id: 'plugin::frontend-design', name: 'frontend-design', source: 'plugin', sourceLabel: '插件附带技能（dsh-frontend-design）', sourceGroup: 'plugin', status: 'readonly', canToggle: false, residentTokens: 128, role: 'readonly-anchor' },
          { id: 'skill-a', name: 'alpha-skill', source: 'user-dsh', sourceLabel: '全局', sourceGroup: 'user', status: 'resident', canToggle: true, residentTokens: 120, role: 'local-candidate' },
        ],
        writableMemberCount: 1,
        readonlyMemberCount: 1,
        potentialSavableTokens: 120,
      },
    ],
    overlapTruncated: false,
    overlapSkillIds: ['plugin::frontend-design', 'skill-a'],
    budget: {
      totalResidentLineTokens: 400,
      topResident: [{ id: 'skill-a', name: 'alpha-skill', sourceLabel: '全局', status: 'resident', canToggle: true, residentTokens: 120, sharePercent: 30 }],
      topResidentSharePercent: 30,
      truncationRisks: [{ id: 'skill-a', name: 'alpha-skill', sourceLabel: '全局', status: 'resident', canToggle: true, originalChars: 642, lostChars: 142, lostTriggerClauses: ['Use when creating or redesigning a web page'], triggerLost: true, severity: 'high' }],
      nearLimitSkills: [{ id: 'skill-b', name: 'beta-skill', sourceLabel: '工作区', status: 'resident', canToggle: true, originalChars: 468, remainingChars: 32 }],
    },
    shadowChains: [
      {
        name: 'code-review',
        winner: { id: 'skill-b', source: 'project-dsh', sourceLabel: '工作区', rank: 100, status: 'resident', canToggle: true, residentTokens: 86 },
        losers: [{ id: 'skill-c', source: 'user-dsh', sourceLabel: '全局', rank: 400, status: 'shadowed', canToggle: true, potentialResidentTokens: 86, sameContentAsWinner: true }],
        allSameContent: true,
        explanation: '工作区（rank 100）优先级高于全局（rank 400），后者已被遮蔽（文件内容完全一致）。',
      },
    ],
    summary: { overlapGroupCount: 1, overlapSkillCount: 2, overlapSavableTokens: 120, truncationRiskCount: 1, triggerLostCount: 1, nearLimitCount: 1, shadowChainCount: 1, totalDiagnosticCount: 3 },
  }
  return Object.assign(base, overrides || {})
}

function emptyDiagnostics() {
  return {
    overlapGroups: [],
    overlapTruncated: false,
    overlapSkillIds: [],
    budget: { totalResidentLineTokens: 0, topResident: [], topResidentSharePercent: 0, truncationRisks: [], nearLimitSkills: [] },
    shadowChains: [],
    summary: { overlapGroupCount: 0, overlapSkillCount: 0, overlapSavableTokens: 0, truncationRiskCount: 0, triggerLostCount: 0, nearLimitCount: 0, shadowChainCount: 0, totalDiagnosticCount: 0 },
  }
}

function makeDiagReport() {
  return makeReport({
    summary: { truncatedDescriptions: 1, shadowedSkills: 1 },
    skills: [
      makeSkill({ id: 'skill-a', overlapGroupIds: ['overlap-domain-frontend-design'], triggerLostByTruncation: true }),
      makeSkill({ id: 'plugin::frontend-design', name: 'frontend-design', source: 'plugin', sourceLabel: '插件附带技能（dsh-frontend-design）', sourceGroup: 'plugin', status: 'readonly', canToggle: false, overlapGroupIds: ['overlap-domain-frontend-design'], triggerLostByTruncation: false }),
      makeSkill({ id: 'skill-b', name: 'beta-skill', source: 'project-dsh', sourceLabel: '工作区', sourceGroup: 'workspace', status: 'resident', overlapGroupIds: [], triggerLostByTruncation: false }),
      makeSkill({ id: 'skill-c', name: 'code-review', source: 'user-dsh', sourceLabel: '全局', status: 'shadowed', overlapGroupIds: [], triggerLostByTruncation: false }),
    ],
    diagnostics: makeDiagnostics(),
  })
}

test('M5-1 诊断纯函数：旧报告安全降级、0 异常零占位、按技能查组/链/截断与 overlap 筛选', () => {
  const { exports } = loadClientSandbox()
  const legacy = exports.normalizeDiagnostics({ summary: {}, skills: [] })
  assert.equal(legacy.overlapGroups.length, 0)
  assert.equal(legacy.shadowChains.length, 0)
  assert.equal(legacy.summary.totalDiagnosticCount, 0)
  assert.equal(exports.hasDiagnostics(legacy), false)
  assert.equal(exports.hasDiagnosticAnomalies(legacy), false)

  const diag = exports.normalizeDiagnostics(makeDiagReport())
  assert.equal(exports.hasDiagnostics(diag), true)
  assert.equal(diag.summary.overlapGroupCount, 1)
  assert.equal(diag.summary.triggerLostCount, 1)
  assert.equal(exports.overlapGroupsForSkill(diag, 'skill-a').length, 1)
  assert.equal(exports.overlapGroupsForSkill(diag, 'skill-b').length, 0)
  assert.equal(exports.shadowChainsForSkill(diag, 'skill-c').length, 1)
  assert.equal(exports.shadowChainsForSkill(diag, 'skill-b').length, 1)
  assert.equal(exports.truncationRiskForSkill(diag, 'skill-a').triggerLost, true)
  assert.equal(exports.truncationRiskForSkill(diag, 'skill-b'), null)
  const group = exports.overlapGroupById(diag, 'overlap-domain-frontend-design')
  assert.deepEqual(Array.from(exports.focusSkillIdsForGroup(group)), ['plugin::frontend-design', 'skill-a'])

  const withOverlap = Array.from(exports.visibleFiltersForCounts({ truncated: 0, shadowed: 0, overlap: 2 }, 'all'), (item) => item.id)
  assert.ok(withOverlap.includes('overlap'))
  const withoutOverlap = Array.from(exports.visibleFiltersForCounts({ truncated: 0, shadowed: 0 }, 'all'), (item) => item.id)
  assert.equal(withoutOverlap.includes('overlap'), false)

  const skills = makeDiagReport().skills
  assert.equal(exports.filterSkills(skills, { filter: 'overlap' }).length, 2)
  assert.equal(exports.filterSkills(skills, { focusIds: ['skill-b'] }).length, 1)
})

test('M5-2 0 异常零占位：旧报告、空诊断及「含正常常驻 topResident 但 0 异常」均不渲染诊断区', async () => {
  const cleanWithTopResident = emptyDiagnostics()
  cleanWithTopResident.budget.totalResidentLineTokens = 136
  cleanWithTopResident.budget.topResident = [
    { id: 'skill-a', name: 'alpha-skill', sourceLabel: '全局', status: 'resident', canToggle: true, residentTokens: 72, sharePercent: 52.9 },
    { id: 'skill-b', name: 'beta-skill', sourceLabel: '工作区', status: 'resident', canToggle: true, residentTokens: 64, sharePercent: 47.1 },
  ]
  cleanWithTopResident.budget.topResidentSharePercent = 100
  const reports = [makeReport(), makeReport({ diagnostics: emptyDiagnostics() }), makeReport({ diagnostics: cleanWithTopResident })]
  for (const report of reports) {
    const mounted = mountPage({ mode: 'standalone', fetch: createFetchMock({ report }), props: {} })
    await settle(mounted.page)
    assert.equal(findNodesByClass(mounted.page.tree, 'ss-diag').length, 0)
    assert.equal(findButton(mounted.page.tree, '展开深度诊断'), undefined)
    mounted.page.unmount()
  }
})

test('M5-3 默认折叠、胶囊展开对应子 Tab、绝不自动勾选、只看本组聚焦筛选', async () => {
  const mounted = mountPage({ mode: 'standalone', fetch: createFetchMock({ report: makeDiagReport() }), props: {} })
  await settle(mounted.page)
  const tree = () => mounted.page.tree
  assert.equal(findNodesByClass(tree(), 'ss-diag').length, 1)
  assert.equal(findNodesByClass(tree(), 'ss-diagtabs').length, 0, '默认折叠，不渲染子 Tab，不挤占技能清单首屏')
  assert.ok(findButton(tree(), '展开深度诊断'))

  const hero = findNodesByClass(tree(), 'ss-hero')[0]
  clickNode(findButton(hero, '组描述重合'))
  mounted.page.flush()
  assert.equal(findNodesByClass(tree(), 'ss-diagtabs').length, 1)
  const text = textContent(tree())
  assert.ok(text.includes('多个常驻技能覆盖相似的前端界面设计触发面'))
  assert.ok(text.includes('何时建议都保留'))
  assert.ok(text.includes('共享特征：前端界面设计'))
  assert.ok(text.includes('只读锚点'))

  assert.equal(collectNodes(tree(), (node) => node.type === 'input' && node.props.checked === true).length, 0, '诊断区绝不自动勾选任何技能')

  clickNode(findButton(tree(), '在下方只看本组技能'))
  mounted.page.flush()
  assert.ok(textContent(tree()).includes('正在查看重合组'))
  assert.equal(findNodesByClass(tree(), 'ss-skill').length, 2)
  assert.equal(collectNodes(tree(), (node) => node.type === 'input' && node.props.checked === true).length, 0, '聚焦筛选后依然不自动勾选')

  clickNode(findButton(tree(), '× 清除'))
  mounted.page.flush()
  assert.equal(findNodesByClass(tree(), 'ss-skill').length, 4)
  assert.equal(textContent(tree()).includes('正在查看重合组'), false)
  mounted.page.unmount()
})

test('M5-4 常驻大头与截断：高亮丢失触发词，Hero 胶囊直达 budget 子 Tab', async () => {
  const mounted = mountPage({ mode: 'standalone', fetch: createFetchMock({ report: makeDiagReport() }), props: {} })
  await settle(mounted.page)
  const hero = findNodesByClass(mounted.page.tree, 'ss-hero')[0]
  clickNode(findButton(hero, '丢失触发词'))
  mounted.page.flush()
  const text = textContent(mounted.page.tree)
  assert.ok(text.includes('被截断的 500 字之后包含触发条件'))
  assert.ok(text.includes('Use when creating or redesigning a web page'))
  assert.ok(text.includes('常驻大头 Top 1'))
  assert.ok(text.includes('接近 500 字截断线'))
  mounted.page.unmount()
})

test('M5-5 遮蔽链展示与抽屉跨技能切换对比', async () => {
  const mounted = mountPage({ mode: 'standalone', fetch: createFetchMock({ report: makeDiagReport() }), props: {} })
  await settle(mounted.page)
  clickNode(findButton(mounted.page.tree, '展开深度诊断'))
  mounted.page.flush()
  clickNode(findButton(mounted.page.tree, '同名遮蔽链'))
  mounted.page.flush()
  const chainText = textContent(mounted.page.tree)
  assert.ok(chainText.includes('内容完全一致'))
  assert.ok(chainText.includes('▸ 覆盖 ▸'))

  const card = findNodesByClass(mounted.page.tree, 'ss-skill')[0]
  clickNode(findButton(card, '查看 alpha-skill 详情'))
  mounted.page.flush()
  const drawer = findNodesByClass(mounted.page.tree, 'ss-drawer')[0]
  assert.ok(drawer, '抽屉应打开')
  const drawerText = textContent(drawer)
  assert.ok(drawerText.includes('描述重合'))
  assert.ok(drawerText.includes('被截断的 500 字之后包含触发条件'))

  clickNode(findButton(mounted.page.tree, '对比：frontend-design'))
  mounted.page.flush()
  const switched = findNodesByClass(mounted.page.tree, 'ss-drawer')[0]
  assert.ok(switched)
  assert.equal(switched.props['aria-label'], 'frontend-design 详情')
  mounted.page.unmount()
})

test('M5-6 卡片警示微标与 overlap 状态筛选 Tab 按需出现', async () => {
  const mounted = mountPage({ mode: 'standalone', fetch: createFetchMock({ report: makeDiagReport() }), props: {} })
  await settle(mounted.page)
  const tree = () => mounted.page.tree
  assert.equal(findNodesByClass(tree(), 'ss-warnbadge-overlap').length, 2)
  assert.equal(findNodesByClass(tree(), 'ss-warnbadge-trigger').length, 1)
  const overlapTab = collectNodes(tree(), (node) => node.type === 'button' && node.props.id === 'ss-tab-overlap')[0]
  assert.ok(overlapTab, '存在异常时工具条按需出现「描述重合」状态筛选 Tab')
  clickNode(overlapTab)
  mounted.page.flush()
  assert.equal(findNodesByClass(tree(), 'ss-skill').length, 2)
  mounted.page.unmount()
})

test('M5-7 审计回归：截断胶囊同步筛选 truncated、focusGroupId 失效自动清理、overlapTruncated 0 组可达', async () => {
  // P2-1: Hero 丢触发词胶囊展开 budget 子 Tab 的同时保留 truncated 快捷筛选
  const mounted = mountPage({ mode: 'standalone', fetch: createFetchMock({ report: makeDiagReport() }), props: {} })
  await settle(mounted.page)
  const hero = findNodesByClass(mounted.page.tree, 'ss-hero')[0]
  clickNode(findButton(hero, '丢失触发词'))
  mounted.page.flush()
  const truncatedTab = collectNodes(mounted.page.tree, (node) => node.type === 'button' && node.props.id === 'ss-tab-truncated')[0]
  assert.equal(truncatedTab && truncatedTab.props['aria-selected'], 'true', '点击截断胶囊应同时选中 truncated 快捷筛选')
  mounted.page.unmount()

  // P2-2: 聚焦重合组在 report 更新后消失，再次恢复时绝不静默复活聚焦
  let currentReport = makeDiagReport()
  const fetchMock = async (url) => ({
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    text: async () => JSON.stringify(url.includes('report') ? currentReport : { ok: true, report: currentReport }),
  })
  const m2 = mountPage({ mode: 'standalone', fetch: fetchMock, props: {} })
  await settle(m2.page)
  clickNode(findButton(m2.page.tree, '展开深度诊断'))
  m2.page.flush()
  clickNode(findButton(m2.page.tree, '在下方只看本组技能'))
  m2.page.flush()
  assert.equal(findNodesByClass(m2.page.tree, 'ss-skill').length, 2)

  currentReport = makeReport({ diagnostics: emptyDiagnostics() })
  clickNode(findButton(m2.page.tree, '重新体检'))
  await settle(m2.page)
  assert.equal(textContent(m2.page.tree).includes('正在查看重合组'), false)

  currentReport = makeDiagReport()
  clickNode(findButton(m2.page.tree, '重新体检'))
  await settle(m2.page)
  assert.equal(textContent(m2.page.tree).includes('正在查看重合组'), false, '失效聚焦清理后组重现不得静默复活')
  assert.equal(findNodesByClass(m2.page.tree, 'ss-skill').length, 4)
  m2.page.unmount()

  // P2-3: overlapTruncated=true 且 0 组时，诊断区仍渲染并展示截断说明
  const truncatedOnly = emptyDiagnostics()
  truncatedOnly.overlapTruncated = true
  const m3 = mountPage({ mode: 'standalone', fetch: createFetchMock({ report: makeReport({ diagnostics: truncatedOnly }) }), props: {} })
  await settle(m3.page)
  assert.equal(findNodesByClass(m3.page.tree, 'ss-diag').length, 1)
  clickNode(findButton(m3.page.tree, '展开深度诊断'))
  m3.page.flush()
  assert.ok(textContent(m3.page.tree).includes('已按常驻开销优先分析前 400 个'))
  m3.page.unmount()
})

/* ------------------------------------------------------------------ *
 * v0.3.0 回归 + 任务单 10：翻牌加载 / 版本号 / 官方标注 / 触发情景
 * ------------------------------------------------------------------ */

test('T10-1 旧口号防回归：client.js 不含 v0.2 旧文案', () => {
  assert.equal(CLIENT_SOURCE.includes('0 Agent 工具 · 不读会话'), false)
  assert.equal(CLIENT_SOURCE.includes('不读取会话事件流'), false)
  assert.equal(CLIENT_SOURCE.includes('不会替你执行安装'), false)
  assert.ok(CLIENT_SOURCE.includes('0 Agent 工具 · 不读聊天正文'))
})

test('T10-2 buildFlapCells：首次全位错拍、变更仅翻变化位、无变化全静态', () => {
  const { exports } = loadClientSandbox()
  const first = exports.buildFlapCells('', '1200', { first: true })
  assert.equal(first.length, 4)
  assert.ok(first.every((cell) => cell.changed === true))
  assert.equal(JSON.stringify(first.map((cell) => cell.delay)), '[0,36,72,108]')
  const partial = exports.buildFlapCells('1200', '1300')
  assert.equal(JSON.stringify(partial.map((cell) => cell.changed)), '[false,true,false,false]')
  assert.equal(partial[1].prev, '2')
  assert.equal(partial[1].next, '3')
  const same = exports.buildFlapCells('1200', '1200')
  assert.ok(same.every((cell) => cell.changed === false))
  const grown = exports.buildFlapCells('12', '1200')
  assert.equal(grown.length, 4)
  assert.equal(grown[2].prev, ' ')
  assert.equal(grown[2].next, '0')
})

test('T10-3 officialBadgeLabel 与 fallbackTriggerScenario 口径', () => {
  const { exports } = loadClientSandbox()
  assert.equal(exports.officialBadgeLabel({ source: 'bundled', sourceGroup: 'builtin', isOfficial: true, officialKind: 'builtin' }), '官方内置')
  assert.equal(exports.officialBadgeLabel({ source: 'plugin', sourceGroup: 'plugin', isOfficial: true, officialKind: 'plugin' }), '官方插件')
  assert.equal(exports.officialBadgeLabel({ source: 'plugin', sourceGroup: 'plugin', isOfficial: false }), '')
  assert.equal(exports.officialBadgeLabel({ source: 'user-dsh', sourceGroup: 'user' }), '')
  const builtin = exports.fallbackTriggerScenario({ name: 'dsh-help', source: 'bundled', sourceGroup: 'builtin', isOfficial: true, officialKind: 'builtin' })
  assert.match(builtin, /官方内置/)
  assert.match(builtin, /\/dsh-help/)
  const plugin = exports.fallbackTriggerScenario({ name: 'auto-review', source: 'plugin', sourceGroup: 'plugin', ownerPlugin: '@deepseek-ai/dsh-experimental-auto-review', readOnlyReason: 'plugin-provided', isOfficial: true, officialKind: 'plugin' })
  assert.match(plugin, /@deepseek-ai\/dsh-experimental-auto-review/)
  assert.match(exports.fallbackTriggerScenario({ name: 'x', source: 'user-dsh', modelInvocable: false, userInvocable: true }), /已常驻休眠.*\/x/)
  assert.match(exports.fallbackTriggerScenario({ name: 'y', shadowed: true, shadowedBy: '全局' }), /遮蔽/)
})

test('T10-4 v0.3.0 纯函数：用量归一、按技能取用、状态条、哈希与保护判定', () => {
  const { exports } = loadClientSandbox()
  const usage = exports.normalizeUsage({
    windowDays: 30,
    coverage: { status: 'complete', sessionsScanned: 12, windowCoveredDays: 30 },
    bySkillName: { 'alpha-skill': { modelAttempts: 3, modelSucceeded: 2, modelFailed: 1, modelNotInvocableFailed: 1, manualInvocations: 4 } },
    unknownNameCalls: [{ name: 'ghost', attempts: 2 }, { name: '', attempts: 9 }],
  })
  assert.equal(usage.loaded, true)
  assert.equal(usage.windowDays, 30)
  assert.equal(usage.coverage.unknown, false)
  assert.equal(usage.unknownNameCalls.length, 1)
  const row = exports.usageForSkill(usage, { name: 'alpha-skill' })
  assert.equal(row.modelSucceeded, 2)
  assert.equal(row.manualInvocations, 4)
  assert.equal(row.attribution, 'name-level')
  assert.equal(exports.usageForSkill(usage, { name: 'nope' }), null)
  assert.equal(exports.usageForSkill(null, { name: 'alpha-skill' }), null)
  const bar = exports.usageBarState({ status: 'ready', usage })
  assert.equal(bar.status, 'ready')
  assert.equal(bar.actionLabel, '重新统计')
  assert.equal(bar.canRefresh, true)
  assert.equal(bar.unknownCalls, 1)
  assert.equal(exports.usageBarState({ status: 'idle', usage: null }).actionLabel, '分析近 30 天触发')
  const unknown = exports.normalizeUsage({ coverage: { unknown: true } })
  assert.equal(unknown.coverage.unknown, true)
  assert.equal(exports.usageBarState({ status: 'ready', usage: unknown }).status, 'ready')
  assert.match(exports.usageCoverageNote(null), /不读取聊天消息正文/)
  assert.match(exports.usageCoverageNote(usage), /覆盖 30 天/)
  const hashes = exports.buildExpectedHashes([
    { id: 'a', fileSha256: 'a'.repeat(64) },
    { id: 'b', fileSha256: 'sha-beta' },
    { id: '', fileSha256: 'c'.repeat(64) },
  ])
  assert.deepEqual(Object.keys(hashes), ['a'])
  assert.equal(exports.isProtectable({ canToggle: true, status: 'resident' }), true)
  assert.equal(exports.isProtectable({ canToggle: true, status: 'shadowed' }), false)
  assert.equal(exports.isProtectable({ canToggle: false, status: 'resident' }), false)
  assert.equal(exports.isHibernatedFailed({ status: 'hibernated', name: 'alpha-skill' }, usage), true)
  assert.equal(exports.isHibernatedFailed({ status: 'resident', name: 'alpha-skill' }, usage), false)
  assert.equal(exports.userInvocableHint({ name: 'x', userInvocable: false }), '不支持 /x 手动唤起，休眠后在恢复前将彻底无法触发')
  assert.equal(exports.userInvocableHint({ name: 'x' }), '')
  assert.equal(exports.ruleKindText('slash'), '斜杠命令引用：休眠后模型调用 skill 工具会失败')
  assert.equal(exports.ruleKindText('path'), '路径直引：规则可能走文件直读，触发计数会偏低')
  assert.equal(exports.ruleKindText('mention'), '按名提及：弱证据，未必是真实触发')
  const items = exports.evidenceItems({ name: 'alpha-skill', ruleRefs: [{ confidence: 'high' }], ageDays: 3 }, usage)
  assert.ok(items.some((item) => item.kind === 'trigger'))
  assert.ok(items.some((item) => item.kind === 'rules'))
  assert.ok(items.some((item) => item.kind === 'age'))
  const applied = exports.installResultMessage({ application: 'applied' })
  assert.equal(applied.state, 'done')
  assert.equal(applied.text, '已安装 dsh-plugin-slim，正在等待热合体；稍后刷新即可看到合体顶栏。')
  assert.equal(exports.installResultMessage({ application: 'restart-required' }).state, 'done')
  assert.equal(exports.installResultMessage({}).state, 'unknown')
})

test('T10-5 体检与静默刷新不触发 usage 请求，且零 window.confirm', async () => {
  const fetchMock = createFetchMock({ report: makeReport({ version: '0.3.0' }) })
  const mounted = mountPage({ mode: 'standalone', fetch: fetchMock, props: {} })
  await settle(mounted.page)
  assert.equal(fetchMock.calls.some((call) => String(call.url).includes('usage')), false)
  clickNode(findButton(mounted.page.tree, '重新体检'))
  await settle(mounted.page)
  assert.equal(fetchMock.calls.some((call) => String(call.url).includes('usage')), false)
  assert.equal(CLIENT_SOURCE.includes('window.confirm'), false)
  mounted.page.unmount()
})

test('T10-6 方案 B 延迟加载板：120ms 内静默防闪，超过 120ms 显示翻牌加载板', async () => {
  const fetchMock = () => new Promise(() => {})
  const mounted = mountPage({ mode: 'standalone', fetch: fetchMock, props: {} })
  const initialHold = findNodesByClass(mounted.page.tree, 'ss-loading-hold')
  assert.equal(initialHold.length, 1, '120ms 内应处于防闪静默占位，不立刻闪出骨架')
  assert.equal(initialHold[0].props['aria-busy'], 'true')
  assert.equal(findNodesByClass(mounted.page.tree, 'ss-loadinghero').length, 0)
  await new Promise((resolve) => setTimeout(resolve, 160))
  await settle(mounted.page)
  const tree = mounted.page.tree
  const loading = findNodesByClass(tree, 'ss-loadinghero')
  assert.equal(loading.length, 1, '超过 120ms 后显示翻牌加载板')
  assert.equal(loading[0].props['aria-busy'], 'true')
  const stage = findNodesByClass(tree, 'ss-flapstage')
  assert.equal(stage.length, 1)
  assert.match(String(stage[0].props['aria-label']), /正在加载：/)
  assert.ok(findNodesByClass(tree, 'ss-flapnumber').length >= 1)
  assert.ok(findNodesByClass(tree, 'ss-skeleton').length >= 3)
  assert.ok(findNodesByClass(tree, 'ss-loadinglist').length >= 2)
  mounted.page.unmount()
})

test('T10-7 无闪柔入场、版本号、官方徽章与触发情景（KPI 清晰直出不强行翻牌）', async () => {
  const report = makeReport({
    version: '0.3.0',
    skills: [
      makeSkill({ id: 'builtin-1', name: 'dsh-help', source: 'bundled', sourceGroup: 'builtin', sourceLabel: '官方内置技能', isOfficial: true, officialKind: 'builtin', canToggle: false, readOnlyReason: 'bundled', status: 'readonly', triggerScenario: 'DSH 官方内置技能（只读），常驻每轮目录：模型可自动触发，也可手动输入 /dsh-help 唤起。' }),
      makeSkill({ id: 'plugin-1', name: 'auto-review', source: 'plugin', sourceGroup: 'plugin', ownerPlugin: '@deepseek-ai/dsh-experimental-auto-review', sourceLabel: '官方插件技能（@deepseek-ai/dsh-experimental-auto-review）', isOfficial: true, officialKind: 'plugin', canToggle: false, readOnlyReason: 'plugin-provided', status: 'readonly', triggerScenario: '官方插件（@deepseek-ai/dsh-experimental-auto-review）附带技能，停用对应插件可一并移除：模型可自动触发，也可手动输入 /auto-review 唤起。' }),
    ],
  })
  const mounted = mountPage({ mode: 'standalone', fetch: createFetchMock({ report }), props: {} })
  await settle(mounted.page)
  const tree = mounted.page.tree
  const hero = findNodesByClass(tree, 'ss-hero')[0]
  assert.ok(hero, 'Hero 必须渲染')
  assert.ok(nodeClasses(hero).includes('ss-reveal-enter'), '首次加载完成首帧即同步挂载柔入场类，零硬弹')
  assert.equal(findNodesByClass(hero, 'ss-flapnumber').length, 0, 'KPI 数字直接清晰展示，不强行套翻牌')
  assert.equal(findNodesByClass(hero, 'ss-statvalue').length, 3)
  const versionNodes = findNodesByClass(tree, 'ss-selfversion')
  assert.equal(versionNodes.length, 1)
  assert.ok(textContent(versionNodes[0]).includes('v0.3.0'))
  assert.equal(findNodesByClass(tree, 'ss-officialbadge').length, 2)
  const allText = textContent(tree)
  assert.ok(allText.includes('官方内置'))
  assert.ok(allText.includes('官方插件'))
  assert.ok(allText.includes('DSH 官方内置技能（只读）'))
  assert.ok(allText.includes('@deepseek-ai/dsh-experimental-auto-review'))
  mounted.page.unmount()

  const noVersion = mountPage({ mode: 'standalone', fetch: createFetchMock({ report: makeReport() }), props: {} })
  await settle(noVersion.page)
  assert.equal(findNodesByClass(noVersion.page.tree, 'ss-selfversion').length, 0, '缺失 version 时绝不硬编码假版本')
  noVersion.page.unmount()
})

test('T10-8 审查回归：样式拼接无非法逗号、sr-only 无障碍、fallbackTriggerScenario 休眠口径', () => {
  assert.equal(CLIENT_SOURCE.includes('STYLE_TEXT.concat(EXTRA_STYLE)'), false, '禁止 String.concat(Array) 产生非法逗号')
  assert.ok(CLIENT_SOURCE.includes("EXTRA_STYLE.join('\\n')"), 'EXTRA_STYLE 必须用换行拼接')
  const { exports } = loadClientSandbox()
  const builtinNoModel = exports.fallbackTriggerScenario({ name: 'sys-x', source: 'bundled', modelInvocable: false, userInvocable: true })
  assert.match(builtinNoModel, /平时不占每轮目录/)
  assert.doesNotMatch(builtinNoModel, /常驻每轮目录/)
  const localNoStatusHibernated = exports.fallbackTriggerScenario({ name: 'local-x', source: 'user-dsh', modelInvocable: false, userInvocable: true })
  assert.match(localNoStatusHibernated, /已常驻休眠/)
  assert.doesNotMatch(localNoStatusHibernated, /常驻每轮目录/)
})

/* ------------------------------------------------------------------ *
 * T11：v0.3.1 Track B —— 测试钩子门控 + 搜索防抖 / 卡片 memo 化
 * ------------------------------------------------------------------ */

test('T11-1 测试钩子门控：未置 __SKILL_SLIM_TESTING__ 时零全局暴露，置位后正常挂载并冻结', () => {
  const off = loadClientSandbox({ testing: false })
  assert.equal(off.exports, undefined)
  assert.equal(off.window.__skillSlimTestExports, undefined)
  assert.equal('__skillSlimTestExports' in off.window, false, '默认宿主绝不能挂出测试钩子键')
  assert.ok(off.definition, '门控关闭时插件定义仍须正常注册')

  const on = loadClientSandbox()
  assert.equal(on.window.__SKILL_SLIM_TESTING__, true)
  assert.ok(on.exports, '显式置位后必须挂载')
  assert.ok(Object.isFrozen(on.exports))
  assert.equal(typeof on.exports.filterSkills, 'function')
  assert.equal(typeof on.exports.sortSkills, 'function')

  const truthy = loadClientSandbox({ window: { __SKILL_SLIM_TESTING__: 'yes' } })
  assert.equal(truthy.exports, undefined, '只有严格 === true 才允许挂载')
})

test('T11-2 搜索防抖：输入即时回显、筛选延迟生效、清空立即同步、卸载清理定时器', async () => {
  const mounted = mountPage({ mode: 'standalone', fetch: createFetchMock({ report: makeReport() }), props: {} })
  await settle(mounted.page)
  const searchInput = () => collectNodes(mounted.page.tree, (node) => node.type === 'input' && node.props.type === 'search')[0]
  const cards = () => findNodesByClass(mounted.page.tree, 'ss-skill')
  assert.equal(cards().length, 2)

  searchInput().props.onChange({ target: { value: 'beta' } })
  mounted.page.flush()
  assert.equal(searchInput().props.value, 'beta', '输入框必须受控即时回显，不丢字')
  assert.equal(cards().length, 2, '防抖窗口内列表不重算')

  await new Promise((resolve) => setTimeout(resolve, 220))
  mounted.page.flush()
  const filtered = cards()
  assert.equal(filtered.length, 1, '停顿后按防抖值筛选')
  assert.ok(textContent(filtered[0]).includes('beta-skill'))

  searchInput().props.onChange({ target: { value: '' } })
  mounted.page.flush()
  assert.equal(cards().length, 2, '清空搜索框必须立即同步恢复，无延迟')

  searchInput().props.onChange({ target: { value: 'alpha' } })
  mounted.page.flush()
  mounted.page.unmount()
  await new Promise((resolve) => setTimeout(resolve, 220))
})

test('T11-3 卡片 memo 化：调用处走 h(MemoSkillCard) 且回调引用跨渲染稳定', async () => {
  assert.equal(/return SkillCard\(/.test(CLIENT_SOURCE), false, '禁止直接调用 SkillCard(...) 导致 memo 失效')
  assert.match(CLIENT_SOURCE, /React\.memo\(SkillCard\)/)
  assert.match(CLIENT_SOURCE, /h\(MemoSkillCard, \{ key: skill\.id/)
  assert.match(CLIENT_SOURCE, /var SEARCH_DEBOUNCE_MS = 1[2-5]\d/)

  const mounted = mountPage({ mode: 'standalone', fetch: createFetchMock({ report: makeReport() }), props: {} })
  await settle(mounted.page)
  const cardLog = () => mounted.harness.componentPropsLog.filter((entry) => entry.name === 'SkillCard')
  assert.ok(cardLog().length >= 2)
  const before = cardLog()[0].props
  assert.equal(before.key, 'skill-a')
  assert.equal(cardLog()[0].memo, true, '宿主提供 React.memo 时必须真正包裹')

  const searchInput = collectNodes(mounted.page.tree, (node) => node.type === 'input' && node.props.type === 'search')[0]
  const rendersBeforeTyping = mounted.harness.getMemoStats().renders
  const skipsBeforeTyping = mounted.harness.getMemoStats().skips
  searchInput.props.onChange({ target: { value: 'beta' } })
  mounted.page.flush()
  const statsDuringDebounce = mounted.harness.getMemoStats()
  assert.equal(statsDuringDebounce.renders, rendersBeforeTyping, '打字防抖窗口内未变卡片必须真正跳过 SkillCard 重渲染')
  assert.ok(statsDuringDebounce.skips >= skipsBeforeTyping + 2, '两张未变卡片必须命中 React.memo 浅比较跳过')
  await new Promise((resolve) => setTimeout(resolve, 220))
  mounted.page.flush()

  const after = cardLog()[cardLog().length - 1].props
  assert.equal(after.onSelect, before.onSelect, 'onSelect 引用必须跨渲染稳定')
  assert.equal(after.onToggle, before.onToggle, 'onToggle 引用必须跨渲染稳定')
  assert.equal(after.onProtect, before.onProtect, 'onProtect 引用必须跨渲染稳定')
  assert.equal(after.onManagePlugin, before.onManagePlugin, 'onManagePlugin 引用必须跨渲染稳定')
  assert.equal(after.onOpenDetail, before.onOpenDetail, 'onOpenDetail 引用必须跨渲染稳定')
  mounted.page.unmount()
})

/* ------------------------------------------------------------------ *
 * T12：Track B —— 顶栏「求个 Star」胶囊（暮山兰紫 × 暖金）与内置实时 Star 数
 * ------------------------------------------------------------------ */

const REPO_HREF = 'https://github.com/fanyingnie2163663/dsh-skill-slim'
const STARS_KEY = 'dsh-skill-slim:gh-stars:v1'

function createStarsStorage(seed) {
  const map = new Map(seed ? Object.entries(seed) : [])
  return {
    map,
    getItem(key) { return map.has(key) ? map.get(key) : null },
    setItem(key, value) { map.set(key, String(value)) },
    removeItem(key) { map.delete(key) },
  }
}

function starsCalls(fetchMock) {
  return fetchMock.calls.filter((call) => call.url === 'api/skill-slim/github-stars')
}

function createStarsFetchMock(payload, options) {
  const opts = options || {}
  return createFetchMock({
    report: makeReport(),
    responder(call) {
      if (call.method !== 'GET' || call.url !== 'api/skill-slim/github-stars') return undefined
      return opts.status ? jsonResponse(payload, opts.status) : jsonResponse(payload)
    },
  })
}

function starButton(tree) {
  return findNodesByClass(tree, 'ss-starbtn')[0]
}

async function waitForStarsDelay(page) {
  await new Promise((resolve) => setTimeout(resolve, 1750))
  await settle(page)
}

test('T12-1 Star 数纯函数边界：isValidStarCount / formatStarCount / formatExactStarCount 与常量口径', () => {
  const { exports } = loadClientSandbox()
  assert.equal(exports.GITHUB_STARS_STORAGE_KEY, STARS_KEY)
  assert.equal(exports.GITHUB_STARS_TTL_MS, 6 * 60 * 60 * 1000)
  assert.equal(exports.GITHUB_STARS_DELAY_MS, 1600)
  assert.ok(CLIENT_SOURCE.includes("fetch(API_BASE + 'github-stars'"), '必须走文档相对路径')

  for (const good of [0, -0, 86, 999, 1000, 999949, 999950, 1500000]) {
    assert.equal(exports.isValidStarCount(good), true, 'valid: ' + String(good))
  }
  for (const bad of [null, undefined, -1, 1.5, NaN, 1e27, '86', {}, []]) {
    assert.equal(exports.isValidStarCount(bad), false, 'invalid: ' + String(bad))
    assert.equal(exports.formatStarCount(bad), '')
    assert.equal(exports.formatExactStarCount(bad), '')
  }

  assert.equal(exports.formatStarCount(0), '0')
  assert.equal(exports.formatStarCount(-0), '0')
  assert.equal(Object.is(exports.formatStarCount(-0), '0'), true, '-0 必须归一化为 0')
  assert.equal(exports.formatStarCount(86), '86')
  assert.equal(exports.formatStarCount(999), '999')
  assert.equal(exports.formatStarCount(1000), '1k')
  assert.equal(exports.formatStarCount(1234), '1.2k')
  assert.equal(exports.formatStarCount(999949), '999.9k')
  assert.equal(exports.formatStarCount(999950), '1M')
  assert.equal(exports.formatStarCount(1500000), '1.5M')

  assert.equal(exports.formatExactStarCount(0), '0')
  assert.equal(exports.formatExactStarCount(-0), '0')
  assert.equal(exports.formatExactStarCount(86), '86')
  assert.equal(exports.formatExactStarCount(1234), '1,234')
  assert.equal(exports.formatExactStarCount(1500000), '1,500,000')
})

test('T12-2 Star 缓存：fresh 命中、过期、时钟回拨、损坏 JSON 与 QuotaExceededError 静默容错', () => {
  const now = Date.now()
  const storage = createStarsStorage()
  const { exports } = loadClientSandbox({ window: { localStorage: storage } })
  assert.equal(exports.readGithubStarsCache(now), null, '无缓存返回 null')
  assert.equal(exports.writeGithubStarsCache(86, now - 1000), true)

  const fresh = exports.readGithubStarsCache(now)
  assert.equal(fresh.stars, 86)
  assert.equal(fresh.fresh, true)
  const expired = exports.readGithubStarsCache(now + exports.GITHUB_STARS_TTL_MS)
  assert.equal(expired.stars, 86, '过期缓存仍可读出用于首帧显示')
  assert.equal(expired.fresh, false, 'age >= TTL 必须判过期')
  const rollback = exports.readGithubStarsCache(now - 5000)
  assert.equal(rollback.stars, 86)
  assert.equal(rollback.fresh, false, '时钟回拨 age < 0 不得算 fresh')

  assert.equal(exports.writeGithubStarsCache(null, now), false)
  assert.equal(exports.writeGithubStarsCache(-1, now), false)
  assert.equal(exports.writeGithubStarsCache('86', now), false)

  storage.setItem(STARS_KEY, '{oops')
  assert.equal(exports.readGithubStarsCache(now), null, '损坏 JSON 静默忽略')
  storage.setItem(STARS_KEY, JSON.stringify({ stars: '86', fetchedAt: now }))
  assert.equal(exports.readGithubStarsCache(now), null, '非法 stars 静默忽略')

  const quota = createStarsStorage()
  quota.setItem = () => { const error = new Error('quota'); error.name = 'QuotaExceededError'; throw error }
  assert.equal(loadClientSandbox({ window: { localStorage: quota } }).exports.writeGithubStarsCache(86, now), false, '写盘失败必须静默忽略')

  const throwing = createStarsStorage()
  throwing.getItem = () => { throw new Error('SecurityError') }
  assert.equal(loadClientSandbox({ window: { localStorage: throwing } }).exports.readGithubStarsCache(now), null, '读取抛错必须静默忽略')

  const none = loadClientSandbox()
  assert.equal(none.exports.readGithubStarsCache(now), null)
  assert.equal(none.exports.writeGithubStarsCache(86, now), false)
})

test('T12-3 独立态渲染：fresh 缓存首帧直出计数胶囊，href / rel / title / aria 正确且零请求', async () => {
  const now = Date.now()
  const storage = createStarsStorage({ [STARS_KEY]: JSON.stringify({ stars: 86, fetchedAt: now }) })
  const fetchMock = createStarsFetchMock({ ok: true, repo: 'fanyingnie2163663/dsh-skill-slim', stars: 1234, cached: false, stale: false, fetchedAt: new Date(now).toISOString() })
  const mounted = mountPage({ mode: 'standalone', fetch: fetchMock, props: {}, localStorage: storage })
  await settle(mounted.page)
  const tree = mounted.page.tree
  const btn = starButton(tree)
  assert.ok(btn, '必须渲染 .ss-starbtn')
  assert.equal(btn.type, 'a')
  assert.equal(nodeClasses(btn).includes('has-count'), true)
  assert.equal(btn.props.href, REPO_HREF)
  assert.equal(btn.props.target, '_blank')
  assert.equal(btn.props.rel, 'noopener noreferrer')
  assert.equal(btn.props.title, '当前 86 Stars · 点击前往 GitHub 点亮')
  assert.equal(btn.props['aria-label'], '在 GitHub 给 dsh-skill-slim 点个 Star（当前 86 Stars，在新标签页打开）')
  const count = findNodesByClass(tree, 'ss-starbtn-count')
  assert.equal(count.length, 1)
  assert.equal(textContent(count[0]), '86')
  assert.equal(findNodesByClass(tree, 'ss-ghdivider').length, 1)
  assert.equal(textContent(btn).includes('求个 Star'), true)
  await waitForStarsDelay(mounted.page)
  assert.equal(starsCalls(fetchMock).length, 0, 'fresh 缓存必须零请求')
  mounted.page.unmount()
})

test('T12-4 无 Star 数回退：干净胶囊、无计数徽章、无 title，延迟窗口内不请求', async () => {
  const storage = createStarsStorage()
  const fetchMock = createStarsFetchMock({ ok: true, stars: 0, stale: false, fetchedAt: new Date().toISOString() })
  const mounted = mountPage({ mode: 'standalone', fetch: fetchMock, props: {}, localStorage: storage })
  await settle(mounted.page)
  const btn = starButton(mounted.page.tree)
  assert.ok(btn)
  assert.equal(nodeClasses(btn).includes('has-count'), false)
  assert.equal(findNodesByClass(mounted.page.tree, 'ss-starbtn-count').length, 0)
  assert.equal(btn.props.title, undefined)
  assert.equal(btn.props.href, REPO_HREF)
  assert.equal(btn.props['aria-label'], '在 GitHub 给 dsh-skill-slim 点个 Star（在新标签页打开）')
  assert.equal(starsCalls(fetchMock).length, 0, '延迟窗口内不得请求')
  mounted.page.unmount()
})

test('T12-5 延迟静默拉取：stale 后端 fetchedAt 原样落缓存，stars:null 与非 2xx 一律静默忽略', async () => {
  const serverIso = '2026-12-26T12:00:00.000Z'
  const storage = createStarsStorage()
  const fetchMock = createStarsFetchMock({ ok: true, repo: 'fanyingnie2163663/dsh-skill-slim', stars: 86, cached: false, stale: true, fetchedAt: serverIso })
  const mounted = mountPage({ mode: 'standalone', fetch: fetchMock, props: {}, localStorage: storage })
  await settle(mounted.page)
  assert.equal(starButton(mounted.page.tree).props.title, undefined)
  await waitForStarsDelay(mounted.page)
  const calls = starsCalls(fetchMock)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].method, 'GET')
  assert.equal(calls[0].init.credentials, 'same-origin')
  assert.equal(calls[0].init.headers.accept, 'application/json')
  const cached = JSON.parse(storage.getItem(STARS_KEY))
  assert.equal(cached.stars, 86)
  assert.equal(cached.fetchedAt, Date.parse(serverIso), 'stale:true 必须保留后端 fetchedAt，不得刷成 Date.now()')
  assert.equal(textContent(findNodesByClass(mounted.page.tree, 'ss-starbtn-count')[0]), '86')
  assert.equal(starButton(mounted.page.tree).props.title, '当前 86 Stars · 点击前往 GitHub 点亮')
  mounted.page.unmount()

  const nullStorage = createStarsStorage()
  const nullMock = createStarsFetchMock({ ok: true, stars: null, stale: false, fetchedAt: serverIso })
  const nullMounted = mountPage({ mode: 'standalone', fetch: nullMock, props: {}, localStorage: nullStorage })
  await settle(nullMounted.page)
  await waitForStarsDelay(nullMounted.page)
  assert.equal(starsCalls(nullMock).length, 1)
  assert.equal(nullStorage.getItem(STARS_KEY), null, 'stars 为 null 必须静默忽略，绝不写缓存')
  assert.equal(findNodesByClass(nullMounted.page.tree, 'ss-starbtn-count').length, 0)
  nullMounted.page.unmount()

  const failStorage = createStarsStorage()
  const failMock = createStarsFetchMock({ ok: false, stars: 86 }, { status: 500 })
  const failMounted = mountPage({ mode: 'standalone', fetch: failMock, props: {}, localStorage: failStorage })
  await settle(failMounted.page)
  await waitForStarsDelay(failMounted.page)
  assert.equal(starsCalls(failMock).length, 1)
  assert.equal(failStorage.getItem(STARS_KEY), null, '非 2xx 必须静默忽略')
  assert.equal(findNodesByClass(failMounted.page.tree, 'ss-starbtn-count').length, 0)
  failMounted.page.unmount()
})

test('T12-6 合体态零请求：slimEmbedded + slimSetTopActions 不渲染 .ss-shell-top 且不发 github-stars', async () => {
  const storage = createStarsStorage()
  const fetchMock = createStarsFetchMock({ ok: true, stars: 86, stale: false, fetchedAt: new Date().toISOString() })
  const setters = []
  const mounted = mountPage({
    mode: 'embedded',
    fetch: fetchMock,
    props: { slimSetTopActions: (descriptor) => { setters.push(descriptor) } },
    localStorage: storage,
  })
  await settle(mounted.page)
  assert.equal(findNodesByClass(mounted.page.tree, 'ss-shell-top').length, 0)
  assert.equal(findNodesByClass(mounted.page.tree, 'ss-starbtn').length, 0)
  await waitForStarsDelay(mounted.page)
  assert.equal(starsCalls(fetchMock).length, 0, '合体态必须零 github-stars 请求')
  assert.equal(storage.getItem(STARS_KEY), null)
  mounted.page.unmount()
})

test('T12-7 卸载清理：延迟到期前 unmount 绝不发出 github-stars 请求', async () => {
  const storage = createStarsStorage()
  const fetchMock = createStarsFetchMock({ ok: true, stars: 86, stale: false, fetchedAt: new Date().toISOString() })
  const mounted = mountPage({ mode: 'standalone', fetch: fetchMock, props: {}, localStorage: storage })
  await settle(mounted.page)
  assert.equal(starButton(mounted.page.tree).props.href, REPO_HREF)
  mounted.page.unmount()
  await new Promise((resolve) => setTimeout(resolve, 1750))
  assert.equal(starsCalls(fetchMock).length, 0, '卸载后必须 clearTimeout，绝不发出请求')
})




/* ------------------------------------------------------------------ *
 * T13：轻装旗舰标配顶栏 —— 5 层协调流光星标 / 配对反馈 / DSH 0.4 / 合体态红线
 * ------------------------------------------------------------------ */

test('T13-1 5 层协调流光星标：@property --ss-beam 单轮廓、零旋转矩形、零双边描边', () => {
  assert.ok(CLIENT_SOURCE.includes('@property --ss-beam{syntax:"<angle>"'), '必须用 @property 角度驱动绕沿流光')
  assert.ok(CLIENT_SOURCE.includes('conic-gradient(from var(--ss-beam,0deg)'))
  assert.equal(/transform:rotate\(360deg\)/.test(CLIENT_SOURCE), false, '禁止旋转矩形流光')
  assert.equal(/ss-ghspin/.test(CLIENT_SOURCE), false, '旧旋转关键帧必须移除')
  assert.ok(CLIENT_SOURCE.includes('.ss-starbtn-ring{position:absolute;inset:-1.5px;z-index:1'))
  assert.equal(/\.ss-starbtn\{[^}]*border:1px/.test(CLIENT_SOURCE), false, '外层胶囊禁止叠 border 造成双边重影')
  assert.equal(/\.ss-starbtn-core\{[^}]*border:1px/.test(CLIENT_SOURCE), false, '内芯禁止叠 border 造成双边重影')
  for (const cls of ['ss-starbtn-ring', 'ss-starbtn-core', 'ss-starbtn-sheen', 'ss-starbadge-outline', 'ss-starbadge-core', 'ss-spark-1', 'ss-spark-2', 'ss-spark-3']) {
    assert.ok(CLIENT_SOURCE.includes(cls), '缺少结构类 ' + cls)
  }
  assert.ok(CLIENT_SOURCE.includes('background-size:220% 100%'), '内芯必须是流动渐变')
  assert.ok(CLIENT_SOURCE.includes("viewBox: '0 0 32 32'"), '星标必须升级为 32 视框 20×20')
})

test('T13-2 已拍板收起策略：有计数永久隐藏 .ss-ghslide，无计数悬停丝滑展开文案', async () => {
  assert.ok(CLIENT_SOURCE.includes('.ss-starbtn.has-count .ss-ghslide,.ss-starbtn.has-count:hover .ss-ghslide,.ss-starbtn.has-count:focus-visible .ss-ghslide{display:none}'))
  assert.ok(CLIENT_SOURCE.includes('grid-template-columns:1fr'))
  assert.ok(CLIENT_SOURCE.includes('· 喜欢轻装技能？欢迎点亮'))

  const fetchMock = createStarsFetchMock({ ok: true, stars: 86, stale: false, fetchedAt: new Date().toISOString() })
  const mounted = mountPage({ mode: 'standalone', fetch: fetchMock, props: {}, localStorage: createStarsStorage() })
  await settle(mounted.page)
  const btn = starButton(mounted.page.tree)
  assert.ok(btn)
  assert.equal(nodeClasses(btn).includes('has-count'), false)
  assert.equal(findNodesByClass(btn, 'ss-ghslide').length, 1, '无计数必须保留可展开提示')
  assert.equal(textContent(btn).includes('喜欢轻装技能'), true)
  mounted.page.unmount()
})

test('T13-3 配对反馈按钮：.ss-feedbackbtn / ISSUES_URL / 提个 Issue 且外链白名单不破', async () => {
  assert.ok(CLIENT_SOURCE.includes("var ISSUES_URL = REPO_URL + '/issues'"))
  assert.ok(CLIENT_SOURCE.includes("className: 'ss-feedbackbtn', href: ISSUES_URL"))
  assert.ok(CLIENT_SOURCE.includes('· 提个 Issue'))
  assert.equal(
    CLIENT_SOURCE.split("'https://github.com/fanyingnie2163663/dsh-skill-slim'").join('').includes('https://'),
    false,
    'client.js 除本仓主页白名单链接外不得包含任何 https:// 外链',
  )

  const mounted = mountPage({ mode: 'standalone', fetch: createFetchMock(), props: {} })
  await settle(mounted.page)
  const tree = mounted.page.tree
  assert.equal(findNodesByClass(tree, 'ss-ghgroup').length, 1)
  assert.equal(findNodesByClass(tree, 'ss-feedbackbtn').length, 1)
  const fb = findNodesByClass(tree, 'ss-feedbackbtn')[0]
  assert.equal(fb.props.href, REPO_HREF + '/issues')
  assert.equal(fb.props.target, '_blank')
  assert.equal(fb.props.rel, 'noopener noreferrer')
  assert.equal(textContent(fb).includes('反馈'), true)
  mounted.page.unmount()
})

test('T13-4 DSH 0.4 深浅色覆盖与 prefers-reduced-motion 静态降级', () => {
  assert.ok(CLIENT_SOURCE.includes('body[data-ds-dark-theme] .ss-root'))
  assert.ok(CLIENT_SOURCE.includes('body[data-ds-dark-theme] .ss-drawerhost'))
  assert.ok(CLIENT_SOURCE.includes(':not([data-ds-theme-source="light"])'))
  assert.ok(CLIENT_SOURCE.includes('starDarkMediaStyle'))
  const reduced = CLIENT_SOURCE.slice(CLIENT_SOURCE.indexOf('@media(prefers-reduced-motion:reduce){.ss-starbtn,'))
  assert.ok(reduced.length > 0)
  assert.ok(reduced.includes('.ss-starbtn-ring{animation:none!important'))
  assert.ok(reduced.includes('.ss-starbtn-sheen{opacity:0!important'))
  assert.ok(reduced.includes('.ss-spark{opacity:.75!important'))
})

test('T13-5 合体态红线：v1.1 接力态与 v1 旧宿主回退态均零渲染、零 github-stars 请求', async () => {
  const cases = [
    { label: 'v1.1 slimEmbedded + slimSetTopActions', mode: 'embedded', props: { slimSetTopActions: () => {} } },
    { label: 'v1 slimEmbedded 无 setter 回退', mode: 'embedded', props: {} },
    { label: 'v1 旧宿主回退 embedded: true', mode: 'standalone', props: { embedded: true } },
  ]
  for (const item of cases) {
    const fetchMock = createStarsFetchMock({ ok: true, stars: 86, stale: false, fetchedAt: new Date().toISOString() })
    const mounted = mountPage({ mode: item.mode, fetch: fetchMock, props: item.props, localStorage: createStarsStorage() })
    await settle(mounted.page)
    const tree = mounted.page.tree
    assert.equal(findNodesByClass(tree, 'ss-starbtn').length, 0, item.label + ' 不得渲染 .ss-starbtn')
    assert.equal(findNodesByClass(tree, 'ss-feedbackbtn').length, 0, item.label + ' 不得渲染 .ss-feedbackbtn')
    assert.equal(findNodesByClass(tree, 'ss-ghgroup').length, 0, item.label + ' 不得渲染 .ss-ghgroup')
    assert.equal(findNodesByClass(tree, 'ss-ghdivider').length, 0, item.label + ' 不得渲染 .ss-ghdivider')
    await waitForStarsDelay(mounted.page)
    assert.equal(starsCalls(fetchMock).length, 0, item.label + ' 必须零 github-stars 请求')
    mounted.page.unmount()
  }
})

/* ------------------------------------------------------------------ *
 * T14：Loop 2 看图精修 —— 星标内芯呼吸 / 光晕归零 / 反馈气泡横线 / 预览台 Star 计数切换
 * ------------------------------------------------------------------ */

test('T14-1 星标内芯呼吸与描边细化：ss-starcore 关键帧 + 1.05 清脆轮廓', () => {
  assert.ok(CLIENT_SOURCE.includes('@keyframes ss-starcore{0%,100%{opacity:.55;transform:scale(.92)}50%{opacity:1;transform:scale(1.06)}}'), '必须补齐 .ss-starbadge-core 呼吸关键帧')
  assert.ok(CLIENT_SOURCE.includes('.ss-starbadge-core{fill:currentColor;fill-opacity:.42;transform-box:fill-box;transform-origin:center;animation:ss-starcore 3.6s ease-in-out infinite'), '内芯必须 transform-box:fill-box + transform-origin:center')
  assert.ok(CLIENT_SOURCE.includes('.ss-starbadge-outline{fill:currentColor;fill-opacity:.1;stroke:currentColor;stroke-width:1.05'), '描边必须细化到 1.05')
  assert.equal(/\.ss-starbadge-outline\{[^}]*stroke-width:1\.5/.test(CLIENT_SOURCE), false, '旧 1.5 粗描边必须移除')
})

test('T14-2 星标光晕：暖金中心微光渐进归零，深色态零紫边圆盘、零越界溢边', () => {
  assert.equal(/rgba\(223,166,255,\.2\) 64%/.test(CLIENT_SOURCE), false, '深色态 64% 处紫边硬边圆盘必须移除')
  assert.ok(CLIENT_SOURCE.includes('radial-gradient(circle,rgba(255,226,168,.5) 0%,rgba(239,190,106,.24) 38%,rgba(239,190,106,.06) 58%,rgba(239,190,106,0) 68%)'), '深色光晕必须在 68% 前彻底归零')
  assert.equal(/inset:-7px;border-radius:50%/.test(CLIENT_SOURCE), false, '光晕尺寸必须收敛，避免顶破 32px 胶囊上下边缘')
  assert.ok(CLIENT_SOURCE.includes('.ss-starbtn-star:before{content:"";position:absolute;inset:-3px'), '光晕必须收敛到 inset:-3px（26px ≤ 32px 胶囊）')
})

test('T14-3 反馈气泡内部横线 + 圆角线帽', () => {
  assert.ok(CLIENT_SOURCE.includes("d: 'M5.1 6.5h5.8M5.1 8.8h3.5'"), '必须补齐气泡内部两条横线')
  assert.ok(CLIENT_SOURCE.includes("className: 'ss-feedbackicon'") && CLIENT_SOURCE.includes("strokeLinecap: 'round'"), '反馈图标必须使用圆角线帽')
})

test('T14-4 折叠态 1px 右留白对称修正 + 深色计数小胶囊清透暖金', () => {
  assert.ok(CLIENT_SOURCE.includes('.ss-starbtn .ss-ghslide{margin-left:-7px}'), 'Star 按钮折叠态 margin-left 必须对齐 gap:7px')
  assert.ok(CLIENT_SOURCE.includes('.ss-ghslide{position:relative;z-index:3;display:grid;grid-template-columns:0fr;margin-left:-6px'), '反馈按钮折叠态必须保持 -6px（gap:6px）')
  assert.ok(CLIENT_SOURCE.includes('& .ss-starbtn-count{color:#f6d59e;border-color:rgba(246,213,158,.44)'), '深色计数胶囊必须使用明亮 #f6d59e 与细净暖金边')
})

test('T14-5 预览台：?stars= 透传 / 缓存清理 / file:// 离线 github-stars mock / 顶栏计数切换', () => {
  const html = readFileSync(resolve(ROOT, 'docs/ui-preview.html'), 'utf8')
  assert.ok(html.includes('api/skill-slim/github-stars'), '预览台必须处理 github-stars')
  assert.ok(html.includes("localStorage.removeItem('dsh-skill-slim:gh-stars:v1')"), '显式 ?stars= 必须清理 Star 缓存')
  assert.ok(html.includes("'stars=' + encodeURIComponent(explicitStars)"), 'http:// 模式必须透传 ?stars=')
  assert.ok(html.includes("window.location.protocol === 'file:'") && html.includes('offlineStars'), 'file:// 必须提供离线 Mock 响应')
  assert.ok(html.includes("window.__skillSlimPreviewScenario === 'incomplete'"), 'incomplete 场景离线必须返回 null')
  assert.ok(html.includes('id="stars-count"') && html.includes('id="stars-nocount"'), '预览顶栏必须提供 Star 计数状态切换')
  assert.ok(html.includes("localStorage.setItem('dsh-skill-slim:preview-stars', next)"), 'file:// 离线模式切换必须持久化 preview-stars')
  assert.ok(html.includes("localStorage.removeItem('dsh-skill-slim:preview-stars')"), '重置演示必须清理 preview-stars')
  for (const id of ['scenario-standard', 'theme-light', 'theme-dark', 'width-wide', 'width-narrow', 'demo-replay-load', 'demo-reset']) {
    assert.ok(html.includes('id="' + id + '"'), '既有按钮 ID 不得破坏：' + id)
  }
  assert.ok(html.includes("'viewport-toggle'") && html.includes('setViewport'), '定高视口切换逻辑不得破坏')
})
