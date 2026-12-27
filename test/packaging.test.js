import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { apply, inject, name } from '../lib/index.js'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))

/** Every shipped backend source file. */
function libFiles() {
  return readdirSync(join(ROOT, 'lib'))
    .filter((file) => file.endsWith('.js'))
    .sort()
}

function readLib(file) {
  return readFileSync(join(ROOT, 'lib', file), 'utf8')
}

test('package.json keeps the locked identity and package exports', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'dsh-skill-slim')
  assert.equal(pkg.version, '0.3.3')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.main, './lib/index.js')
  assert.equal(pkg.exports['.'], './lib/index.js')
  assert.equal(pkg.exports['./client'], './client.js')
  assert.equal(pkg.exports['./icon'], './icon.svg')
  assert.equal(pkg.exports['./package.json'], './package.json')
  assert.deepEqual(pkg.files, ['lib', 'client.js', 'icon.svg', 'cordis.patch.yml', 'README.md', 'LICENSE'])
  assert.deepEqual(Object.keys(pkg.dependencies), ['yaml'])
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.ok(Array.isArray(pkg.dsh.client.inject))
  assert.equal(pkg.packageManager, 'pnpm@9.15.9')
  const expectedDshRange = '>=0.1.5-alpha.1 <0.2.0 || >=0.2.0-0 <0.3.0 || >=0.3.0-rc.1 <0.4.0 || >=0.4.0-rc.1 <0.5.0'
  assert.equal(pkg.peerDependencies['@deepseek-ai/dsh'], expectedDshRange)
  assert.equal(pkg.engines.dsh, expectedDshRange)
  assert.ok(pkg.engines.dsh.includes('>=0.4.0-rc.1 <0.5.0'), 'engines.dsh must include the DSH 0.4.x range branch')
  assert.equal(pkg.engines.dsh, pkg.peerDependencies['@deepseek-ai/dsh'], 'engines.dsh must equal peerDependencies @deepseek-ai/dsh')
  assert.match(String(pkg.engines.node), />=\s*20\.0\.0/)
})

test('release hygiene: .npmrc and pnpm-lock.yaml keep the DSH peer tree out', () => {
  const npmrc = readFileSync(join(ROOT, '.npmrc'), 'utf8')
  assert.match(npmrc, /^auto-install-peers=false\r?$/m, '.npmrc must disable pnpm peer auto-install')
  const lock = readFileSync(join(ROOT, 'pnpm-lock.yaml'), 'utf8')
  assert.match(lock, /autoInstallPeers:\s*false/)
  assert.equal(lock.includes('@deepseek-ai'), false, 'pnpm-lock.yaml must not drag in @deepseek-ai peer packages')
})

test('manifest capabilities match the strict allowlist and exclude Agent tool SDK', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  const allowed = ['fs:read', 'fs:write', 'network:ingress', 'sessions:read']
  assert.ok(Array.isArray(pkg.dsh.capabilities))
  assert.deepEqual([...pkg.dsh.capabilities].sort(), [...allowed].sort())
  assert.equal(new Set(pkg.dsh.capabilities).size, pkg.dsh.capabilities.length)
  assert.equal(JSON.stringify(pkg.description).includes('不读会话'), false)
  assert.equal(JSON.stringify(pkg.description).includes('不读聊天正文'), false)
  assert.equal(JSON.stringify(pkg.description).includes('不读取会话事件流'), false)
  assert.equal(JSON.stringify(pkg.description).includes('不会替你执行安装'), false)
  assert.equal(pkg.description.includes('白名单裁剪'), true)
  assert.equal(pkg.dependencies['@deepseek-ai/dsh-tools'], undefined)
  assert.equal(pkg.dependencies['@deepseek-ai/schemastery'], undefined)
  assert.equal(pkg.dependencies.zod, undefined)
  assert.equal(pkg.dependencies.typert, undefined)
})

/**
 * Precise anchored external-URL whitelist matching scripts/verify.cjs:
 * - lib/routes.js: only the exact single-repo GitHub API constant declaration line;
 * - client.js: only the exact repository homepage link declaration line.
 * Each file may match at most once, and external fetch('http...') is never whitelisted.
 */
const WHITELISTED_ROUTES_API_LINE = "const GITHUB_STARS_API_URL = 'https://api.github.com/repos/' + GITHUB_REPO_SLUG"
const WHITELISTED_ROUTES_SLUG_LINE = "export const GITHUB_REPO_SLUG = 'fanyingnie2163663/dsh-skill-slim'"
const WHITELISTED_CLIENT_REPO_LINES = new Set([
  "var REPO_URL = 'https://github.com/fanyingnie2163663/dsh-skill-slim'",
  'var REPO_URL = "https://github.com/fanyingnie2163663/dsh-skill-slim"',
])

function isWhitelistedGithubUrlLine(file, line) {
  const trimmed = typeof line === 'string' ? line.trim() : ''
  if (file === 'routes.js') return trimmed === WHITELISTED_ROUTES_API_LINE
  if (file === 'client.js') return WHITELISTED_CLIENT_REPO_LINES.has(trimmed)
  return false
}

function isLoopbackHttpUrlAt(line, index) {
  const rest = line.slice(index + 'http://'.length)
  for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    if (!rest.startsWith(host)) continue
    const next = rest.charAt(host.length)
    if (next === '') return true
    if (next === ':' || next === '/' || next === "'" || next === '"' || next === String.fromCharCode(96)) return true
    if (next === ' ' || next === '\t') return true
  }
  return false
}

function hasDisallowedExternalUrl(file, content) {
  const lines = String(content).split(/\r?\n/)
  let whitelistedCount = 0
  for (const line of lines) {
    if (isWhitelistedGithubUrlLine(file, line)) {
      whitelistedCount += 1
      if (whitelistedCount <= 1) continue
      return true
    }
    let index = line.indexOf('http://')
    while (index !== -1) {
      if (!isLoopbackHttpUrlAt(line, index)) return true
      index = line.indexOf('http://', index + 1)
    }
    if (line.includes('https://')) return true
    if (/['"]https?:['"]\s*\+/.test(line)) return true
  }
  return false
}

test('the plugin registers 0 Agent tools and exposes the cordis entry contract', () => {
  assert.equal(name, 'dsh-skill-slim')
  assert.deepEqual(inject, [])
  assert.equal(typeof apply, 'function')
  assert.ok(existsSync(join(ROOT, 'lib', 'index.js')))
  for (const file of libFiles()) {
    const content = readLib(file)
    assert.equal(/@deepseek-ai\/dsh-tools/.test(content), false, file + ' imports the Agent tool SDK')
    assert.equal(/@deepseek-ai\/schemastery/.test(content), false, file + ' imports schemastery')
    assert.equal(/from\s+['"]zod['"]/.test(content), false, file + ' imports zod')
    assert.equal(/\btypert\b/.test(content), false, file + ' imports typert')
    assert.equal(/ctx\.tools\b/.test(content), false, file + ' touches the tools service')
    assert.equal(/\bregisterTool\s*\(/.test(content), false, file + ' registers a tool')
    if (file !== 'host.js' && file !== 'index.js') {
      assert.equal(/sessionQuery/.test(content), false, file + ' must not mention sessionQuery outside host.js')
      assert.equal(/\b(listSessions|readSession)\b/.test(content), false, file + ' must not read sessions outside host.js')
    }
    if (file === 'index.js') {
      assert.ok(
        content.includes("captureLiveService(ctx, 'sessionQuery', live)"),
        'index.js must capture sessionQuery via captureLiveService',
      )
      const withoutCapture = content.split("captureLiveService(ctx, 'sessionQuery', live)").join('')
      assert.equal(/sessionQuery/.test(withoutCapture), false, 'index.js may only mention sessionQuery in captureLiveService')
      assert.equal(/\b(listSessions|readSession)\b/.test(content), false, 'index.js must never call session read APIs')
    }
    assert.equal(/\bchild_process\b/.test(content), false, file + ' executes an external command')
    assert.equal(/fetch\s*\(\s*['"`]https?:/.test(content), false, file + ' requests an external URL')
    assert.equal(hasDisallowedExternalUrl(file, content), false, file + ' embeds an external URL')
  }
})

test('lib/host.js is the sole owner of sessionQuery / listSessions / readSession reads', () => {
  const host = readLib('host.js')
  assert.match(host, /export async function readSkillUsageEvents\(/)
  assert.match(host, /listSessions/)
  assert.match(host, /readSession/)
  assert.equal(/ctx\.sessionQuery/.test(host), false, 'host.js reads sessionQuery through live/tryGet resolution only')
})

test('route paths and report schema constants are present in the backend', () => {
  const routes = readLib('routes.js')
  for (const path of [
    '/api/skill-slim/report',
    '/api/skill-slim/toggle',
    '/api/skill-slim/batch-toggle',
    '/api/skill-slim/undo',
    '/api/skill-slim/usage',
    '/api/skill-slim/protect',
    '/api/skill-slim/protect-reset',
    '/api/skill-slim/install-sister',
    '/api/skill-slim/github-stars',
  ]) {
    assert.ok(routes.includes(path), 'missing route ' + path)
  }
  const checkup = readLib('checkup.js')
  for (const key of ['generatedAt', 'host', 'summary', 'roots', 'skills', 'latestSnapshot', 'warnings']) {
    assert.ok(checkup.includes(key), 'missing report key ' + key)
  }
})

test('external URL whitelist stays scoped to the single-repo GitHub API constant and repo link', () => {
  const routes = readLib('routes.js')
  assert.ok(routes.split(/\r?\n/).some((line) => line.trim() === WHITELISTED_ROUTES_API_LINE), 'routes.js must keep the exact single-repo API constant line')
  assert.ok(routes.split(/\r?\n/).some((line) => line.trim() === WHITELISTED_ROUTES_SLUG_LINE), 'routes.js must keep the exact GITHUB_REPO_SLUG constant declaration')
  assert.equal(hasDisallowedExternalUrl('routes.js', routes), false)
  assert.equal(
    isWhitelistedGithubUrlLine('routes.js', WHITELISTED_ROUTES_API_LINE),
    true,
  )
  assert.equal(
    isWhitelistedGithubUrlLine('routes.js', "const x = 'https://api.github.com/repos/' + 'evil/repo' // GITHUB_REPO_SLUG"),
    false,
    'comment or concat bypass must be rejected by exact-line whitelist',
  )
  assert.equal(
    isWhitelistedGithubUrlLine('routes.js', "const x = 'https://api.github.com/repos/' + GITHUB_REPO_SLUG + ' https://evil.example'"),
    false,
    'a whitelisted line may not smuggle a second external URL',
  )
  assert.equal(isWhitelistedGithubUrlLine('host.js', WHITELISTED_ROUTES_API_LINE), false)
  assert.equal(hasDisallowedExternalUrl('host.js', "const x = 'https://example.com'"), true)
  assert.equal(hasDisallowedExternalUrl('client.js', "var REPO_URL = 'https://github.com/fanyingnie2163663/dsh-skill-slim'"), false)
  assert.equal(hasDisallowedExternalUrl('client.js', "var REPO_URL = 'https://github.com/fanyingnie2163663/dsh-skill-slim' + '/issues'"), true)
  assert.equal(hasDisallowedExternalUrl('client.js', "var u = 'https:' + '//evil.example'"), true)
  assert.equal(hasDisallowedExternalUrl('client.js', "const x = 'https://evil.example'"), true)
  assert.equal(hasDisallowedExternalUrl('http.js', "new URL(raw, 'http://localhost')"), false, 'loopback URLs stay allowed')
  if (existsSync(join(ROOT, 'client.js'))) {
    const client = readFileSync(join(ROOT, 'client.js'), 'utf8')
    assert.equal(hasDisallowedExternalUrl('client.js', client), false, 'client.js must only embed the repository homepage link')
    assert.equal(/fetch\s*\(\s*['"`]https?:/.test(client), false, 'client.js must never call fetch on an external URL')
  }
})

test('frontmatter mutations only ever target disable-model-invocation', () => {
  const frontmatter = readLib('frontmatter.js')
  assert.ok(frontmatter.includes("const KEY = 'disable-model-invocation'"))
  assert.ok(frontmatter.includes('realpath'))
  assert.ok(frontmatter.includes('expectedSha256'))
  assert.ok(frontmatter.includes('UNDO_CONFLICT'))
  assert.ok(frontmatter.includes('snapshots'))
})
