/**
 * Local protected-skill store (<dataRoot>/protected.json).
 * Fingerprints are SHA-256 of the normalized realpath (lowercased on Windows).
 * Writes are atomic (same-dir temp + rename) and serialized in-process.
 * A corrupt/unparseable file is never silently treated as an empty list.
 *
 * @module dsh-skill-slim/protection
 */
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { renameWithRetry } from './host.js'

export const PROTECTED_FILE_NAME = 'protected.json'
export const MAX_PROTECTED_ITEMS = 500

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function normalizeFingerprintPath(filePath) {
  const resolved = resolve(String(filePath))
  const normalized = process.platform === 'win32' ? resolved.toLowerCase() : resolved
  return normalized.replace(/\\/g, '/')
}

export function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

export async function fingerprintPath(filePath) {
  if (typeof filePath !== 'string' || filePath.trim() === '') return ''
  let canonical
  try {
    canonical = await realpath(filePath)
  } catch {
    canonical = resolve(filePath)
  }
  return sha256Hex(normalizeFingerprintPath(canonical))
}

async function writeAtomic(filePath, text) {
  const directory = dirname(filePath)
  await mkdir(directory, { recursive: true })
  const temp = join(directory, '.' + basename(filePath) + '.skill-slim-' + process.pid + '-' + randomBytes(6).toString('hex') + '.tmp')
  try {
    await writeFile(temp, text, 'utf8')
    await renameWithRetry(temp, filePath)
  } catch (error) {
    try {
      await rm(temp, { force: true })
    } catch {
      // best effort cleanup
    }
    throw error
  }
}

export function createProtectionStore(input = {}) {
  const dataRoot = typeof input.dataRoot === 'string' && input.dataRoot !== '' ? input.dataRoot : ''
  const filePath = dataRoot === '' ? '' : join(dataRoot, PROTECTED_FILE_NAME)
  const now = typeof input.now === 'function' ? input.now : () => new Date()
  let queue = Promise.resolve()

  const nowIso = () => {
    const value = now()
    const date = value instanceof Date ? value : new Date(value)
    return Number.isFinite(date.getTime()) ? date.toISOString() : new Date().toISOString()
  }

  const validateItems = (items) => {
    if (!Array.isArray(items)) return 'items 不是数组'
    for (const item of items) {
      if (!isRecord(item)) return 'items 含非对象条目'
      if (typeof item.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(item.fingerprint)) return '条目指纹格式非法'
    }
    return null
  }

  const readRaw = async () => {
    if (filePath === '') return { ok: false, items: [], corrupted: true, error: '数据目录不可用', exists: false }
    let text
    try {
      text = await readFile(filePath, 'utf8')
    } catch (error) {
      if (error && error.code === 'ENOENT') return { ok: true, items: [], corrupted: false, error: null, exists: false }
      return {
        ok: false,
        items: [],
        corrupted: true,
        error: '读取保护名单失败：' + String(error?.message || error),
        code: error && typeof error.code === 'string' ? error.code : null,
        exists: true,
      }
    }
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch (error) {
      return { ok: false, items: [], corrupted: true, error: '保护名单 JSON 解析失败：' + String(error?.message || error), exists: true }
    }
    if (!isRecord(parsed) || parsed.version !== 1) {
      return { ok: false, items: [], corrupted: true, error: '保护名单结构非法：缺少 version: 1', exists: true }
    }
    const invalid = validateItems(parsed.items)
    if (invalid !== null) {
      return { ok: false, items: [], corrupted: true, error: '保护名单结构非法：' + invalid, exists: true }
    }
    return { ok: true, items: parsed.items.map((item) => ({ ...item })), corrupted: false, error: null, exists: true }
  }

  const statusOf = (raw) => ({
    available: raw.ok === true,
    corrupted: raw.corrupted === true,
    count: raw.ok === true ? raw.items.length : 0,
    error: raw.error ?? null,
  })

  const enqueue = (task) => {
    const next = queue.then(task, task)
    queue = next.then(() => undefined, () => undefined)
    return next
  }

  const readStatus = async () => statusOf(await readRaw())

  const listStatus = async () => {
    const raw = await readRaw()
    return { ok: raw.ok, status: statusOf(raw), fingerprints: raw.ok ? raw.items.map((item) => item.fingerprint) : [] }
  }

  const isProtectedPath = async (targetPath) => {
    const fingerprint = await fingerprintPath(targetPath)
    if (fingerprint === '') return false
    const raw = await readRaw()
    if (!raw.ok) return false
    return raw.items.some((item) => item.fingerprint === fingerprint)
  }

  const isProtectedFingerprint = async (fingerprint) => {
    if (typeof fingerprint !== 'string' || fingerprint === '') return false
    const raw = await readRaw()
    if (!raw.ok) return false
    return raw.items.some((item) => item.fingerprint === fingerprint)
  }

  const setProtected = async (operation = {}) => {
    const targetPath = typeof operation.path === 'string' ? operation.path : ''
    const shouldProtect = operation.protected === true
    if (targetPath.trim() === '') return { ok: false, error: '缺少技能路径', status: await readStatus() }
    const fingerprint = await fingerprintPath(targetPath)
    if (fingerprint === '') return { ok: false, error: '无法解析技能路径指纹', status: await readStatus() }
    return enqueue(async () => {
      const raw = await readRaw()
      if (!raw.ok) return { ok: false, error: raw.error ?? '保护名单损坏', status: statusOf(raw) }
      const items = raw.items.filter((item) => item.fingerprint !== fingerprint)
      if (shouldProtect) {
        if (items.length >= MAX_PROTECTED_ITEMS) {
          return { ok: false, error: '保护名单已达 ' + MAX_PROTECTED_ITEMS + ' 条上限', status: statusOf(raw) }
        }
        items.push({
          fingerprint,
          name: typeof operation.name === 'string' ? operation.name : '',
          source: typeof operation.source === 'string' ? operation.source : '',
          updatedAt: nowIso(),
        })
      }
      try {
        await writeAtomic(filePath, JSON.stringify({ version: 1, items }, null, 2) + '\n')
      } catch (error) {
        return { ok: false, error: '写入保护名单失败：' + String(error?.message || error), status: statusOf(raw) }
      }
      return { ok: true, status: { available: true, corrupted: false, count: items.length, error: null } }
    })
  }

  const resetCorrupted = async () => {
    return enqueue(async () => {
      if (filePath === '') {
        return { ok: false, error: '数据目录不可用', status: { available: false, corrupted: true, count: 0, error: '数据目录不可用' } }
      }
      const raw = await readRaw()
      if (raw.ok !== true && (raw.code === 'EACCES' || raw.code === 'EPERM')) {
        return { ok: false, error: raw.error ?? '无权限访问保护名单，拒绝重置', status: statusOf(raw) }
      }
      if (raw.exists === true) {
        let original
        try {
          original = await readFile(filePath, 'utf8')
        } catch (error) {
          return { ok: false, error: '读取原保护名单失败，已中止重置：' + String(error?.message || error), status: statusOf(raw) }
        }
        const stamp = nowIso().replace(/[^0-9A-Za-z]/g, '-')
        const rand = randomBytes(3).toString('hex')
        const backupPath = join(dataRoot, 'protected.corrupt.' + stamp + '-' + rand + '.json')
        try {
          await writeAtomic(backupPath, original)
        } catch (error) {
          return { ok: false, error: '备份损坏的保护名单失败：' + String(error?.message || error), status: statusOf(raw) }
        }
      }
      try {
        await writeAtomic(filePath, JSON.stringify({ version: 1, items: [] }, null, 2) + '\n')
      } catch (error) {
        return { ok: false, error: '重置保护名单失败：' + String(error?.message || error), status: statusOf(raw) }
      }
      return { ok: true, status: { available: true, corrupted: false, count: 0, error: null } }
    })
  }

  return {
    dataRoot,
    filePath,
    readRaw,
    readStatus,
    listStatus,
    isProtectedPath,
    isProtectedFingerprint,
    setProtected,
    resetCorrupted,
  }
}
