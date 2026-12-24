import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createProtectionStore, fingerprintPath } from '../lib/protection.js'

test('protection: path fingerprint add/remove and status', async () => {
  const root = await mkdtemp(join(tmpdir(), 'slim-prot-'))
  try {
    const skillFile = join(root, 'skills', 'demo', 'SKILL.md')
    await mkdir(join(root, 'skills', 'demo'), { recursive: true })
    await writeFile(skillFile, '---\nname: demo\n---\n', 'utf8')
    const store = createProtectionStore({ dataRoot: join(root, 'data') })
    assert.deepEqual(await store.readStatus(), { available: true, corrupted: false, count: 0, error: null })
    const added = await store.setProtected({ path: skillFile, name: 'demo', source: 'user-dsh', protected: true })
    assert.equal(added.ok, true)
    assert.equal((await store.readStatus()).count, 1)
    assert.equal(await store.isProtectedPath(skillFile), true)
    const fp = await fingerprintPath(skillFile)
    assert.equal(/^[a-f0-9]{64}$/.test(fp), true)
    const removed = await store.setProtected({ path: skillFile, name: 'demo', source: 'user-dsh', protected: false })
    assert.equal(removed.ok, true)
    assert.equal(await store.isProtectedPath(skillFile), false)
    const saved = JSON.parse(await readFile(join(root, 'data', 'protected.json'), 'utf8'))
    assert.equal(saved.version, 1)
    assert.equal(Array.isArray(saved.items), true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('protection: concurrent writes are serialized without losing items', async () => {
  const root = await mkdtemp(join(tmpdir(), 'slim-prot-conc-'))
  try {
    const files = []
    for (let i = 0; i < 6; i += 1) {
      const dir = join(root, 'skills', 's' + i)
      await mkdir(dir, { recursive: true })
      const file = join(dir, 'SKILL.md')
      await writeFile(file, '---\nname: s' + i + '\n---\n', 'utf8')
      files.push(file)
    }
    const store = createProtectionStore({ dataRoot: join(root, 'data') })
    const results = await Promise.all(files.map((file, i) => store.setProtected({ path: file, name: 's' + i, source: 'user-dsh', protected: true })))
    assert.equal(results.every((r) => r.ok === true), true)
    const status = await store.readStatus()
    assert.equal(status.count, 6)
    for (const file of files) assert.equal(await store.isProtectedPath(file), true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('protection: corrupted file fails closed and resetCorrupted backs it up', async () => {
  const root = await mkdtemp(join(tmpdir(), 'slim-prot-bad-'))
  try {
    const dataRoot = join(root, 'data')
    await mkdir(dataRoot, { recursive: true })
    const badPath = join(dataRoot, 'protected.json')
    await writeFile(badPath, '{ not json', 'utf8')
    const store = createProtectionStore({ dataRoot })
    const status = await store.readStatus()
    assert.equal(status.available, false)
    assert.equal(status.corrupted, true)
    assert.equal(typeof status.error, 'string')
    const target = join(root, 'skills', 'x', 'SKILL.md')
    await mkdir(join(root, 'skills', 'x'), { recursive: true })
    await writeFile(target, 'x', 'utf8')
    const refused = await store.setProtected({ path: target, name: 'x', source: 'user-dsh', protected: true })
    assert.equal(refused.ok, false)
    assert.equal((await readFile(badPath, 'utf8')), '{ not json')
    const reset = await store.resetCorrupted()
    assert.equal(reset.ok, true)
    const after = await store.readStatus()
    assert.deepEqual(after, { available: true, corrupted: false, count: 0, error: null })
    const entries = await readdir(dataRoot)
    assert.ok(entries.some((name) => name.startsWith('protected.corrupt.') && name.endsWith('.json')))
    const saved = JSON.parse(await readFile(badPath, 'utf8'))
    assert.deepEqual(saved, { version: 1, items: [] })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
