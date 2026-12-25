import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createSnapshotStore,
  hashText,
  normalizeBoolean,
  parseSkillDocument,
  rewriteDisableModelInvocation,
} from '../lib/frontmatter.js'

const SAMPLE = '---\r\nname: demo-skill\r\ndescription: Demo skill\r\n---\r\n# Body\r\nline\r\n'

/** Make a temporary root with one writable skill file. */
async function makeFixture() {
  const root = await mkdtemp(join(tmpdir(), 'skill-slim-fm-'))
  const skills = join(root, 'skills')
  const dir = join(skills, 'demo-skill')
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'SKILL.md')
  await writeFile(file, SAMPLE, 'utf8')
  return { root, skills, dir, file, backup: join(root, 'data') }
}

/** A deterministic clock: snapshot ids must sort chronologically in tests. */
function makeClock() {
  let tick = 0
  return () => new Date(Date.UTC(2026, 11, 8, 15, 0, tick++))
}

test('parseSkillDocument does not close on an indented --- inside a block scalar', () => {
  const raw = [
    '---',
    'name: demo-skill',
    'description: |',
    '  line one',
    '  ---',
    '  line two',
    '---',
    'body line',
    '',
  ].join('\n')
  const parsed = parseSkillDocument(raw)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.description, 'line one\n---\nline two\n')
  assert.equal(parsed.body, 'body line\n')
})

test('rewriteDisableModelInvocation respects a uniformly indented top-level map', () => {
  const raw = '---\n  name: demo\n  description: Demo\n---\nbody\n'
  const rewritten = rewriteDisableModelInvocation(raw, true)
  assert.equal(rewritten.ok, true)
  assert.ok(rewritten.content.includes('  disable-model-invocation: true'))
  assert.equal(parseSkillDocument(rewritten.content).disableModelInvocation, true)
})

test('parseSkillDocument tolerates BOM + CRLF and keeps the exact body', () => {
  const raw = '\uFEFF' + SAMPLE
  const parsed = parseSkillDocument(raw)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.bom, true)
  assert.equal(parsed.lineEnding, '\r\n')
  assert.equal(parsed.name, 'demo-skill')
  assert.equal(parsed.description, 'Demo skill')
  assert.equal(parsed.body, '# Body\r\nline\r\n')
  assert.equal(parsed.disableModelInvocation, null)
  assert.equal(parsed.hasDisableModelInvocation, false)
  assert.equal(parsed.userInvocable, true)
})

test('parseSkillDocument normalizes official boolean spellings', () => {
  for (const value of ['true', 'yes', 'on', '1']) {
    const parsed = parseSkillDocument('---\nname: demo\ndescription: Demo\ndisable-model-invocation: ' + value + '\n---\n')
    assert.equal(parsed.ok, true, value)
    assert.equal(parsed.disableModelInvocation, true, value)
  }
  for (const value of ['false', 'no', 'off', '0']) {
    const parsed = parseSkillDocument('---\nname: demo\ndescription: Demo\ndisable-model-invocation: ' + value + '\n---\n')
    assert.equal(parsed.ok, true, value)
    assert.equal(parsed.disableModelInvocation, false, value)
  }
  assert.equal(normalizeBoolean('maybe'), null)
})

test('parseSkillDocument rejects missing frontmatter, invalid YAML and missing fields', () => {
  assert.equal(parseSkillDocument('# just markdown').ok, false)
  assert.equal(parseSkillDocument('---\nname: [unclosed\n---\n').ok, false)
  assert.equal(parseSkillDocument('---\ndescription: no name\n---\n').ok, false)
  assert.equal(parseSkillDocument('---\nname: demo\n---\n').ok, false)
  assert.equal(parseSkillDocument('---\nname: demo\ndescription: Demo\ndisable-model-invocation: maybe\n---\n').ok, false)
})

test('rewriteDisableModelInvocation adds the key while preserving BOM, CRLF, comments and body', () => {
  const raw =
    '\uFEFF---\r\nname: demo\r\ndescription: Demo\r\n# keep this comment\r\nmetadata:\r\n  author: me\r\n---\r\nBody line\r\n'
  const rewritten = rewriteDisableModelInvocation(raw, true)
  assert.equal(rewritten.ok, true)
  assert.equal(rewritten.changed, true)
  assert.ok(rewritten.content.includes('# keep this comment'))
  assert.ok(rewritten.content.includes('metadata:\r\n  author: me'))
  assert.ok(rewritten.content.includes('disable-model-invocation: true'))
  assert.ok(rewritten.content.startsWith('\uFEFF---\r\n'))
  assert.equal(/[^\r]\n/.test(rewritten.content), false)
  const parsed = parseSkillDocument(rewritten.content)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.disableModelInvocation, true)
  assert.equal(parsed.body, 'Body line\r\n')
})

test('rewriteDisableModelInvocation replaces an explicit false and preserves its inline comment', () => {
  const raw =
    '---\nname: demo\ndescription: Demo\ndisable-model-invocation: false # keep note\n---\nbody\n'
  const rewritten = rewriteDisableModelInvocation(raw, true)
  assert.equal(rewritten.ok, true)
  assert.ok(rewritten.content.includes('disable-model-invocation: true # keep note'))
  assert.equal(parseSkillDocument(rewritten.content).disableModelInvocation, true)
})

test('rewriteDisableModelInvocation removes the key cleanly and is idempotent', () => {
  const raw =
    '---\nname: demo\ndescription: Demo\ndisable-model-invocation: true\nwhenToUse: Use when testing\n---\nbody\n'
  const rewritten = rewriteDisableModelInvocation(raw, false)
  assert.equal(rewritten.ok, true)
  assert.equal(rewritten.changed, true)
  assert.equal(rewritten.content.includes('disable-model-invocation'), false)
  assert.ok(rewritten.content.includes('whenToUse: Use when testing'))
  assert.equal(parseSkillDocument(rewritten.content).body, 'body\n')

  const alreadyAwake = rewriteDisableModelInvocation(SAMPLE, false)
  assert.equal(alreadyAwake.ok, true)
  assert.equal(alreadyAwake.changed, false)
  assert.equal(alreadyAwake.content, SAMPLE)

  const alreadyAsleep = rewriteDisableModelInvocation('---\nname: demo\ndescription: Demo\ndisable-model-invocation: true\n---\n', true)
  assert.equal(alreadyAsleep.ok, true)
  assert.equal(alreadyAsleep.changed, false)
})

test('rewriteDisableModelInvocation rejects documents without a valid name/description', () => {
  const rewritten = rewriteDisableModelInvocation('# no frontmatter', true)
  assert.equal(rewritten.ok, false)
  assert.equal(rewritten.code, 'INVALID_FRONTMATTER')
})

test('createSnapshotStore applies a sleep, snapshots the original and undoes byte-for-byte', async () => {
  const fixture = await makeFixture()
  try {
    const raw = '\uFEFF' + SAMPLE
    await writeFile(fixture.file, raw, 'utf8')
    const store = createSnapshotStore({
      backupDir: fixture.backup,
      allowedRoots: [fixture.skills],
      now: makeClock(),
    })
    const result = await store.applyBatch(
      [{ id: 'user-dsh::demo-skill', name: 'demo-skill', path: fixture.file, hibernated: true }],
      { allowedRoots: [fixture.skills] },
    )
    assert.equal(result.changed, true)
    assert.equal(typeof result.snapshotId, 'string')
    const after = parseSkillDocument(await readFile(fixture.file, 'utf8'))
    assert.equal(after.disableModelInvocation, true)
    assert.equal(after.body, '# Body\r\nline\r\n')

    const latest = await store.latestSnapshot()
    assert.equal(latest.count, 1)
    assert.ok(latest.summary.includes('常驻休眠'))

    const undo = await store.undo(result.snapshotId, { allowedRoots: [fixture.skills] })
    assert.equal(undo.restoredCount, 1)
    assert.equal(await readFile(fixture.file, 'utf8'), raw)
    assert.equal(await store.latestSnapshot(), null)
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('applyBatch rejects a stale expectedSha256 without writing', async () => {
  const fixture = await makeFixture()
  try {
    const store = createSnapshotStore({ backupDir: fixture.backup, allowedRoots: [fixture.skills], now: makeClock() })
    await assert.rejects(
      () =>
        store.applyBatch(
          [
            {
              id: 'user-dsh::demo-skill',
              name: 'demo-skill',
              path: fixture.file,
              hibernated: true,
              expectedSha256: 'a'.repeat(64),
            },
          ],
          { allowedRoots: [fixture.skills] },
        ),
      (error) => {
        assert.equal(error.code, 'SKILL_CONFLICT')
        assert.equal(error.status, 409)
        return true
      },
    )
    assert.equal(await readFile(fixture.file, 'utf8'), SAMPLE)
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('undo refuses to overwrite an external edit (UNDO_CONFLICT)', async () => {
  const fixture = await makeFixture()
  try {
    const store = createSnapshotStore({ backupDir: fixture.backup, allowedRoots: [fixture.skills], now: makeClock() })
    const result = await store.applyBatch(
      [{ id: 'user-dsh::demo-skill', name: 'demo-skill', path: fixture.file, hibernated: true }],
      { allowedRoots: [fixture.skills] },
    )
    const external = (await readFile(fixture.file, 'utf8')) + '\nexternal edit\n'
    await writeFile(fixture.file, external, 'utf8')
    await assert.rejects(
      () => store.undo(result.snapshotId, { allowedRoots: [fixture.skills] }),
      (error) => {
        assert.equal(error.code, 'UNDO_CONFLICT')
        assert.equal(error.status, 409)
        assert.equal(error.detail.includes('external'), false)
        return true
      },
    )
    assert.equal(await readFile(fixture.file, 'utf8'), external)
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('applyBatch rejects a target outside the allowed roots', async () => {
  const fixture = await makeFixture()
  try {
    const outside = join(fixture.root, 'outside', 'SKILL.md')
    await mkdir(join(fixture.root, 'outside'), { recursive: true })
    await writeFile(outside, SAMPLE, 'utf8')
    const store = createSnapshotStore({ backupDir: fixture.backup, allowedRoots: [fixture.skills], now: makeClock() })
    await assert.rejects(
      () => store.applyBatch([{ path: outside, hibernated: true }], { allowedRoots: [fixture.skills] }),
      (error) => {
        assert.equal(error.code, 'OUTSIDE_WRITABLE_ROOT')
        return true
      },
    )
    assert.equal(await readFile(outside, 'utf8'), SAMPLE)
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('applyBatch rejects a symlinked skill file', async (t) => {
  const fixture = await makeFixture()
  const link = join(fixture.skills, 'linked-skill.md')
  try {
    try {
      await symlink(fixture.file, link, 'file')
    } catch {
      t.skip('当前环境不允许创建符号链接')
      return
    }
    const store = createSnapshotStore({ backupDir: fixture.backup, allowedRoots: [fixture.skills], now: makeClock() })
    await assert.rejects(
      () => store.applyBatch([{ path: link, hibernated: true }], { allowedRoots: [fixture.skills] }),
      (error) => {
        assert.equal(error.code, 'SYMLINK_REJECTED')
        assert.equal(error.status, 403)
        return true
      },
    )
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('undo rejects a skill file replaced by a symlink after the write', async (t) => {
  const fixture = await makeFixture()
  try {
    const store = createSnapshotStore({ backupDir: fixture.backup, allowedRoots: [fixture.skills], now: makeClock() })
    const result = await store.applyBatch(
      [{ id: 'user-dsh::demo-skill', name: 'demo-skill', path: fixture.file, hibernated: true }],
      { allowedRoots: [fixture.skills] },
    )
    // The symlink target lives inside the allowed root and holds the exact
    // post-write bytes, so only the lstat gate can reject the undo.
    const after = await readFile(fixture.file, 'utf8')
    const decoyDir = join(fixture.skills, 'decoy-skill')
    await mkdir(decoyDir, { recursive: true })
    const decoy = join(decoyDir, 'SKILL.md')
    await writeFile(decoy, after, 'utf8')
    await rm(fixture.file, { force: true })
    try {
      await symlink(decoy, fixture.file, 'file')
    } catch {
      t.skip('当前环境不允许创建符号链接')
      return
    }
    await assert.rejects(
      () => store.undo(result.snapshotId, { allowedRoots: [fixture.skills] }),
      (error) => {
        assert.equal(error.code, 'SYMLINK_REJECTED')
        assert.equal(error.status, 403)
        return true
      },
    )
    assert.equal(await readFile(decoy, 'utf8'), after, 'symlink target must stay untouched')
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('a batch with one bad target writes nothing', async () => {
  const fixture = await makeFixture()
  try {
    const secondDir = join(fixture.skills, 'second-skill')
    await mkdir(secondDir, { recursive: true })
    const second = join(secondDir, 'SKILL.md')
    await writeFile(second, SAMPLE.replaceAll('demo-skill', 'second-skill'), 'utf8')
    const outside = join(fixture.root, 'outside.md')
    await writeFile(outside, SAMPLE, 'utf8')
    const store = createSnapshotStore({ backupDir: fixture.backup, allowedRoots: [fixture.skills], now: makeClock() })
    await assert.rejects(() =>
      store.applyBatch(
        [
          { path: second, hibernated: true },
          { path: outside, hibernated: true },
        ],
        { allowedRoots: [fixture.skills] },
      ),
    )
    assert.equal(await readFile(second, 'utf8'), SAMPLE.replaceAll('demo-skill', 'second-skill'))
    assert.equal(await store.latestSnapshot(), null)
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('snapshots are capped at maxSnapshots', async () => {
  const fixture = await makeFixture()
  try {
    const store = createSnapshotStore({
      backupDir: fixture.backup,
      allowedRoots: [fixture.skills],
      maxSnapshots: 2,
      now: makeClock(),
    })
    for (const hibernated of [true, false, true]) {
      await store.applyBatch([{ path: fixture.file, hibernated }], { allowedRoots: [fixture.skills] })
    }
    const records = await store.listSnapshots()
    assert.equal(records.length, 2)
    assert.equal(await readFile(fixture.file, 'utf8').then((text) => parseSkillDocument(text).disableModelInvocation), true)
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('hashText is a stable 64-char SHA-256', () => {
  assert.equal(hashText('x').length, 64)
  assert.equal(hashText('x'), hashText('x'))
  assert.notEqual(hashText('x'), hashText('y'))
})

test('applyBatch re-checks the on-disk hash before rename and cleans the snapshot on conflict', async () => {
  const fixture = await makeFixture()
  try {
    const external = SAMPLE + '\nexternal edit\n'
    const store = createSnapshotStore({
      backupDir: fixture.backup,
      allowedRoots: [fixture.skills],
      now: makeClock(),
      writeJsonAtomic: async (filePath, value) => {
        await writeFile(filePath, JSON.stringify(value, null, 2) + '\n', 'utf8')
        // Simulate an external editor replacing the file after validation.
        await writeFile(fixture.file, external, 'utf8')
      },
    })
    await assert.rejects(
      () =>
        store.applyBatch(
          [{ id: 'user-dsh::demo-skill', name: 'demo-skill', path: fixture.file, hibernated: true }],
          { allowedRoots: [fixture.skills] },
        ),
      (error) => {
        assert.equal(error.code, 'SKILL_CONFLICT')
        assert.equal(error.status, 409)
        assert.equal(error.snapshotId ?? null, null, 'cleaned rollback snapshot id must not be leaked')
        return true
      },
    )
    assert.equal(await readFile(fixture.file, 'utf8'), external)
    assert.deepEqual(await store.listSnapshots(), [])
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('undo re-checks every hash before restore rename and rolls back on UNDO_CONFLICT', async () => {
  const fixture = await makeFixture()
  try {
    const secondDir = join(fixture.skills, 'second-skill')
    await mkdir(secondDir, { recursive: true })
    const secondFile = join(secondDir, 'SKILL.md')
    const secondSample = SAMPLE.replaceAll('demo-skill', 'second-skill')
    await writeFile(secondFile, secondSample, 'utf8')
    const loader = createSnapshotStore({ backupDir: fixture.backup, allowedRoots: [fixture.skills], now: makeClock() })
    const applied = await loader.applyBatch(
      [
        { id: 'user-dsh::demo-skill', name: 'demo-skill', path: fixture.file, hibernated: true },
        { id: 'user-dsh::second-skill', name: 'second-skill', path: secondFile, hibernated: true },
      ],
      { allowedRoots: [fixture.skills] },
    )
    const afterFirst = await readFile(fixture.file, 'utf8')
    const externalSecond = (await readFile(secondFile, 'utf8')) + '\nexternal edit\n'
    let edited = false
    const undoStore = createSnapshotStore({
      backupDir: fixture.backup,
      allowedRoots: [fixture.skills],
      now: makeClock(),
      writeAtomic: async (filePath, content) => {
        if (!edited && filePath === fixture.file) {
          edited = true
          await writeFile(secondFile, externalSecond, 'utf8')
        }
        await writeFile(filePath, content, 'utf8')
      },
    })
    await assert.rejects(
      () => undoStore.undo(applied.snapshotId, { allowedRoots: [fixture.skills] }),
      (error) => {
        assert.equal(error.code, 'UNDO_CONFLICT')
        assert.equal(error.status, 409)
        assert.ok(error.snapshotId)
        return true
      },
    )
    assert.equal(await readFile(fixture.file, 'utf8'), afterFirst, 'already-restored first file must be rolled back')
    assert.equal(await readFile(secondFile, 'utf8'), externalSecond)
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('applyBatch deletes the snapshot after a clean rollback (including first-file failure)', async () => {
  const fixture = await makeFixture()
  try {
    const secondDir = join(fixture.skills, 'second-skill')
    await mkdir(secondDir, { recursive: true })
    const secondFile = join(secondDir, 'SKILL.md')
    const secondSample = SAMPLE.replaceAll('demo-skill', 'second-skill')
    await writeFile(secondFile, secondSample, 'utf8')
    const store = createSnapshotStore({
      backupDir: fixture.backup,
      allowedRoots: [fixture.skills],
      now: makeClock(),
      writeAtomic: async (filePath, content) => {
        if (filePath === secondFile && content.includes('disable-model-invocation')) throw new Error('disk full')
        await writeFile(filePath, content, 'utf8')
      },
    })
    await assert.rejects(
      () =>
        store.applyBatch(
          [
            { id: 'user-dsh::demo-skill', name: 'demo-skill', path: fixture.file, hibernated: true },
            { id: 'user-dsh::second-skill', name: 'second-skill', path: secondFile, hibernated: true },
          ],
          { allowedRoots: [fixture.skills] },
        ),
      (error) => {
        assert.equal(error.code, 'WRITE_FAILED')
        assert.equal(error.snapshotId ?? null, null, 'clean rollback must not expose discarded snapshotId')
        return true
      },
    )
    assert.equal(await readFile(fixture.file, 'utf8'), SAMPLE)
    assert.equal(await readFile(secondFile, 'utf8'), secondSample)
    assert.deepEqual(await store.listSnapshots(), [])
    assert.equal(await store.latestSnapshot(), null)

    const firstFailStore = createSnapshotStore({
      backupDir: fixture.backup,
      allowedRoots: [fixture.skills],
      now: makeClock(),
      writeAtomic: async () => {
        throw new Error('first write failed')
      },
    })
    await assert.rejects(() =>
      firstFailStore.applyBatch(
        [{ id: 'user-dsh::demo-skill', name: 'demo-skill', path: fixture.file, hibernated: true }],
        { allowedRoots: [fixture.skills] },
      ),
    )
    assert.deepEqual(await firstFailStore.listSnapshots(), [])
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('applyBatch never overwrites an external edit during rollback and surfaces WRITE_FAILED with snapshotId', async () => {
  const fixture = await makeFixture()
  try {
    const secondDir = join(fixture.skills, 'second-skill')
    await mkdir(secondDir, { recursive: true })
    const secondFile = join(secondDir, 'SKILL.md')
    const secondSample = SAMPLE.replaceAll('demo-skill', 'second-skill')
    await writeFile(secondFile, secondSample, 'utf8')
    const externalFirst = SAMPLE + '\nuser saved during batch\n'
    const externalSecond = secondSample + '\nsecond changed externally\n'
    const store = createSnapshotStore({
      backupDir: fixture.backup,
      allowedRoots: [fixture.skills],
      now: makeClock(),
      writeAtomic: async (filePath, content) => {
        await writeFile(filePath, content, 'utf8')
        if (filePath === fixture.file && content.includes('disable-model-invocation')) {
          await writeFile(fixture.file, externalFirst, 'utf8')
          await writeFile(secondFile, externalSecond, 'utf8')
        }
      },
    })
    await assert.rejects(
      () =>
        store.applyBatch(
          [
            { id: 'user-dsh::demo-skill', name: 'demo-skill', path: fixture.file, hibernated: true },
            { id: 'user-dsh::second-skill', name: 'second-skill', path: secondFile, hibernated: true },
          ],
          { allowedRoots: [fixture.skills] },
        ),
      (error) => {
        assert.equal(error.code, 'WRITE_FAILED', 'partial rollback failure must not masquerade as SKILL_CONFLICT')
        assert.equal(error.status, 500)
        assert.ok(error.snapshotId, 'retained snapshot id must be reported on partial rollback failure')
        return true
      },
    )
    assert.equal(await readFile(fixture.file, 'utf8'), externalFirst, 'external edit during rollback must be preserved')
    assert.equal((await store.listSnapshots()).length, 1, 'snapshot must be retained when rollback could not restore cleanly')
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('applyBatch keeps the snapshot when any rollback fails and marks it when delete fails', async () => {
  const fixture = await makeFixture()
  try {
    const secondDir = join(fixture.skills, 'second-skill')
    await mkdir(secondDir, { recursive: true })
    const secondFile = join(secondDir, 'SKILL.md')
    await writeFile(secondFile, SAMPLE.replaceAll('demo-skill', 'second-skill'), 'utf8')
    const keepStore = createSnapshotStore({
      backupDir: fixture.backup,
      allowedRoots: [fixture.skills],
      now: makeClock(),
      writeAtomic: async (filePath, content) => {
        if (filePath === secondFile && content.includes('disable-model-invocation')) throw new Error('second write failed')
        if (filePath === fixture.file && !content.includes('disable-model-invocation')) throw new Error('rollback failed')
        await writeFile(filePath, content, 'utf8')
      },
    })
    await assert.rejects(
      () =>
        keepStore.applyBatch(
          [
            { id: 'user-dsh::demo-skill', name: 'demo-skill', path: fixture.file, hibernated: true },
            { id: 'user-dsh::second-skill', name: 'second-skill', path: secondFile, hibernated: true },
          ],
          { allowedRoots: [fixture.skills] },
        ),
      (error) => {
        assert.equal(error.code, 'WRITE_FAILED')
        assert.ok(error.snapshotId, 'retained snapshot must keep snapshotId on partial rollback failure')
        assert.ok(String(error.detail).includes('snapshotId'))
        return true
      },
    )
    const kept = await keepStore.listSnapshots()
    assert.equal(kept.length, 1)
    assert.equal(kept[0].restored, false)

    const markStore = createSnapshotStore({
      backupDir: join(fixture.root, 'data-mark'),
      allowedRoots: [fixture.skills],
      now: makeClock(),
      removeFile: async () => {
        throw new Error('delete denied')
      },
      writeAtomic: async () => {
        throw new Error('first write failed')
      },
    })
    await assert.rejects(() =>
      markStore.applyBatch(
        [{ id: 'user-dsh::demo-skill', name: 'demo-skill', path: fixture.file, hibernated: false }],
        { allowedRoots: [fixture.skills] },
      ),
    )
    const markedRecords = await markStore.listSnapshots()
    assert.equal(markedRecords.length, 1)
    assert.equal(markedRecords[0].restored, true)
    assert.equal(markedRecords[0].rolledBack, true)
    assert.equal(await markStore.latestSnapshot(), null)
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})
