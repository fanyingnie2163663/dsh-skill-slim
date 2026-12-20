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
function loadClientSandbox() {
  let loadedDefinition = null
  const windowObj = {
    __ModuleLoader__: {
      load(definition) {
        loadedDefinition = definition
      },
    },
  }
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
    setTimeout,
    clearTimeout,
  }
  vm.runInNewContext(CLIENT_SOURCE, sandbox, { filename: 'client.js' })
  return {
    exports: windowObj.__skillSlimTestExports,
    definition: loadedDefinition,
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
  assert.deepEqual(baseFilters, ['all', 'resident', 'hibernated', 'readonly'])

  const withAnomalies = Array.from(exports.visibleFiltersForCounts({ truncated: 2, shadowed: 1 }, 'all'), (item) => item.id)
  assert.deepEqual(withAnomalies, ['all', 'resident', 'hibernated', 'readonly', 'truncated', 'shadowed'])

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
