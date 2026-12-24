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
  assert.equal(pkg.version, '0.2.0')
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
  const expectedDshRange = '>=0.1.5-alpha.1 <0.2.0 || >=0.2.0-0 <0.3.0 || >=0.3.0-rc.1 <0.4.0'
  assert.equal(pkg.peerDependencies['@deepseek-ai/dsh'], expectedDshRange)
  assert.equal(pkg.engines.dsh, expectedDshRange)
  assert.match(String(pkg.engines.node), />=\s*20\.0\.0/)
})

test('release hygiene: .npmrc and pnpm-lock.yaml keep the DSH peer tree out', () => {
  const npmrc = readFileSync(join(ROOT, '.npmrc'), 'utf8')
  assert.match(npmrc, /^auto-install-peers=false\r?$/m, '.npmrc must disable pnpm peer auto-install')
  const lock = readFileSync(join(ROOT, 'pnpm-lock.yaml'), 'utf8')
  assert.match(lock, /autoInstallPeers:\s*false/)
  assert.equal(lock.includes('@deepseek-ai'), false, 'pnpm-lock.yaml must not drag in @deepseek-ai peer packages')
})

test('manifest capabilities keep fs access and never request sessions:read', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  assert.ok(pkg.dsh.capabilities.includes('fs:read'))
  assert.ok(pkg.dsh.capabilities.includes('fs:write'))
  assert.ok(pkg.dsh.capabilities.includes('network:ingress'))
  assert.equal(pkg.dsh.capabilities.includes('sessions:read'), false)
  assert.equal(pkg.dependencies['@deepseek-ai/dsh-tools'], undefined)
  assert.equal(pkg.dependencies['@deepseek-ai/schemastery'], undefined)
  assert.equal(pkg.dependencies.zod, undefined)
  assert.equal(pkg.dependencies.typert, undefined)
})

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
    assert.equal(/ctx\.sessionQuery\b/.test(content), false, file + ' touches sessionQuery')
    assert.equal(/\b(listSessions|readSession)\s*\(/.test(content), false, file + ' reads session events')
    assert.equal(/\bchild_process\b/.test(content), false, file + ' executes an external command')
    assert.equal(/fetch\s*\(\s*['"`]https?:/.test(content), false, file + ' requests an external URL')
    assert.equal(
      /https:\/\/|http:\/\/(?!localhost(?=[:\/'"`\s]|$)|127\.0\.0\.1(?=[:\/'"`\s]|$)|\[::1\](?=[:\/'"`\s]|$))/.test(
        content,
      ),
      false,
      file + ' embeds an external URL',
    )
  }
})

test('the host module never calls a session or usage API', () => {
  const host = readLib('host.js')
  assert.equal(/tryGet\(ctx,\s*['"]sessionQuery['"]/.test(host), false, 'host.js must not resolve sessionQuery')
  assert.equal(/ctx\.sessionQuery/.test(host), false, 'host.js must not touch sessionQuery')
  assert.equal(/\b(listSessions|readSession)\s*\(/.test(host), false, 'host.js must not read session events')
})

test('route paths and report schema constants are present in the backend', () => {
  const routes = readLib('routes.js')
  for (const path of [
    '/api/skill-slim/report',
    '/api/skill-slim/toggle',
    '/api/skill-slim/batch-toggle',
    '/api/skill-slim/undo',
  ]) {
    assert.ok(routes.includes(path), 'missing route ' + path)
  }
  const checkup = readLib('checkup.js')
  for (const key of ['generatedAt', 'host', 'summary', 'roots', 'skills', 'latestSnapshot', 'warnings']) {
    assert.ok(checkup.includes(key), 'missing report key ' + key)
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
