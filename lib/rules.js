/**
 * Static rule-reference scan (AGENTS.md / CLAUDE.md family), pure matching.
 * Never returns rule line text: only displayPath:line references.
 *
 * @module dsh-skill-slim/rules
 */
import { readFile, stat } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { pathKey } from './host.js'

export const RULE_FILENAMES = Object.freeze(['AGENTS.md', 'CLAUDE.md', 'AGENTS.local.md', 'CLAUDE.local.md'])
export const MAX_RULE_FILE_BYTES = 1024 * 1024
export const MAX_REFS_PER_SKILL = 20

const TRIGGER_KEYWORDS = /(?<![A-Za-z-])skills?(?![A-Za-z-])|技能|规则|触发|调用|(?<![A-Za-z])invoke(?![A-Za-z])|阅读|使用/i
const QUOTE_CHARS = new Set(['`', '"', "'", '“', '”', '‘', '’'])

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function normText(value) {
  return String(value ?? '').replace(/\\/g, '/').toLowerCase()
}

function isInsideDir(parent, child) {
  if (!parent || !child) return false
  const rel = relative(resolve(parent), resolve(child))
  return rel === '' || (!rel.startsWith('..') && !rel.startsWith('/') && !/^[A-Za-z]:/.test(rel))
}

function buildLineOffsets(text) {
  const offsets = [0]
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) offsets.push(i + 1)
  }
  return offsets
}

function lineAtOffset(lineOffsets, index) {
  let low = 0
  let high = lineOffsets.length - 1
  while (low < high) {
    const mid = (low + high + 1) >>> 1
    if (lineOffsets[mid] <= index) low = mid
    else high = mid - 1
  }
  return low + 1
}

const PATH_BOUNDARY_CHAR = /[a-z0-9_./\\-]/
const textMetaCache = new Map()

function textMetaOf(text) {
  const cached = textMetaCache.get(text)
  if (cached !== undefined) return cached
  const meta = { lowerText: normText(text), lineOffsets: buildLineOffsets(text) }
  if (textMetaCache.size >= 4) textMetaCache.clear()
  textMetaCache.set(text, meta)
  return meta
}

/** Diagnostic size of the transient rule text metadata cache. */
export function ruleTextMetaCacheSize() {
  return textMetaCache.size
}

function lineBounds(text, index, lineOffsets) {
  const line = lineAtOffset(lineOffsets, index)
  const start = lineOffsets[line - 1]
  let end = text.indexOf('\n', index)
  if (end === -1) end = text.length
  return { start, end, line }
}

/**
 * Match one skill against one rule file's text. Pure, never returns line text.
 * @returns {Array<{kind:'path'|'slash'|'name',confidence:'high'|'weak',line:number}>}
 */
export function matchRuleReferences({ text, skill, scope, displayPath, ruleDir }) {
  const out = []
  if (typeof text !== 'string' || text === '' || !skill || typeof skill.name !== 'string' || skill.name === '') return out
  const name = skill.name
  const { lowerText, lineOffsets } = textMetaOf(text)
  const seen = new Set()
  const push = (kind, confidence, index) => {
    const line = lineAtOffset(lineOffsets, index)
    const key = kind + ':' + line
    if (seen.has(key)) return
    seen.add(key)
    out.push({ kind, confidence, scope, displayPath, line })
  }
  if (typeof skill.path === 'string' && skill.path !== '') {
    const skillNorm = normText(skill.path)
    const candidates = new Set([skillNorm])
    if (skillNorm.endsWith('/skill.md')) {
      const dir = skillNorm.slice(0, -'/skill.md'.length)
      candidates.add(dir)
      candidates.add(dir + '/skill.md')
    }
    if (ruleDir) {
      const rel = relative(ruleDir, skill.path)
      if (rel !== '' && !rel.startsWith('..') && !/^[A-Za-z]:/.test(rel)) {
        candidates.add(normText(rel))
      }
    }
    for (const candidate of candidates) {
      if (candidate.length < 4 || candidate === 'skill.md') continue
      let from = 0
      while (from < lowerText.length) {
        const at = lowerText.indexOf(candidate, from)
        if (at === -1) break
        const before = at > 0 ? lowerText[at - 1] : ''
        const afterIndex = at + candidate.length
        const after = afterIndex < lowerText.length ? lowerText[afterIndex] : ''
        if (!PATH_BOUNDARY_CHAR.test(before) && !PATH_BOUNDARY_CHAR.test(after)) {
          push('path', 'high', at)
        }
        from = at + candidate.length
      }
    }
  }
  if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
    const slashPattern = new RegExp('(?<![A-Za-z0-9_/:.\\\\(\\[])\\/' + escapeRegExp(name) + '(?![A-Za-z0-9_-])', 'gi')
    let match
    while ((match = slashPattern.exec(text)) !== null) {
      const lead = match[0].length - match[0].replace(/^[^/]*/, '').length
      push('slash', 'high', match.index + lead)
      if (match.index === slashPattern.lastIndex) slashPattern.lastIndex += 1
    }
  }
  if (name.length >= 5 && name.includes('-') && /^[a-z0-9-]+$/.test(name)) {
    const namePattern = new RegExp('(?<![A-Za-z0-9_-])' + escapeRegExp(name) + '(?![A-Za-z0-9_-])', 'gi')
    let match
    while ((match = namePattern.exec(text)) !== null) {
      const { start, end } = lineBounds(text, match.index, lineOffsets)
      const before = match.index > start ? text[match.index - 1] : ''
      const afterIndex = match.index + match[0].length
      const after = afterIndex < end ? text[afterIndex] : ''
      const wrapped = QUOTE_CHARS.has(before) && QUOTE_CHARS.has(after)
      const lineText = text.slice(start, end)
      if (wrapped || TRIGGER_KEYWORDS.test(lineText)) push('name', 'weak', match.index)
    }
  }
  return out
}

function displayForGlobal(prefix, filename) {
  return prefix + '/' + filename
}

function workspaceChain(projectRoot, workspaceRoot) {
  const dirs = []
  if (!workspaceRoot) return dirs
  if (projectRoot && isInsideDir(projectRoot, workspaceRoot)) {
    const rel = relative(resolve(projectRoot), resolve(workspaceRoot))
    const parts = rel === '' ? [] : rel.split(/[\\/]+/).filter(Boolean)
    let current = resolve(projectRoot)
    dirs.push({ dir: current, displayDir: '' })
    for (let i = 0; i < parts.length; i += 1) {
      current = join(current, parts[i])
      dirs.push({ dir: current, displayDir: parts.slice(0, i + 1).join('/') })
    }
    return dirs
  }
  return [{ dir: resolve(workspaceRoot), displayDir: '' }]
}

/**
 * Scan official rule discovery paths and match skills.
 * @param {{ dshHome?: string, agentsHome?: string, projectRoot?: string, workspaceRoot?: string, skills?: object[] }} input
 * @returns {Promise<{ ruleScan: object, refsBySkillId: Record<string, object[]> }>}
 */
export async function scanRuleReferences(input = {}) {
  try {
    return await scanRuleReferencesInner(input)
  } finally {
    textMetaCache.clear()
  }
}

async function scanRuleReferencesInner(input = {}) {
  const options = input && typeof input === 'object' ? input : {}
  const skills = Array.isArray(options.skills) ? options.skills.filter((s) => s && typeof s.id === 'string') : []
  const refsBySkillId = {}
  const collectedBySkillId = new Map()
  for (const skill of skills) {
    refsBySkillId[skill.id] = []
    if (!collectedBySkillId.has(skill.id)) collectedBySkillId.set(skill.id, { refs: [], keys: new Set() })
  }
  const scannedFiles = []
  const skipped = []
  let incomplete = false
  const candidates = []
  const globalSources = [
    { dir: options.dshHome, prefix: '~/.dsh' },
    { dir: options.agentsHome, prefix: '~/.agents' },
  ]
  for (const source of globalSources) {
    if (typeof source.dir !== 'string' || source.dir.trim() === '') continue
    for (const filename of RULE_FILENAMES) {
      candidates.push({
        filePath: join(source.dir, filename),
        displayPath: displayForGlobal(source.prefix, filename),
        scope: 'global',
        ruleDir: source.dir,
      })
    }
  }
  for (const item of workspaceChain(options.projectRoot, options.workspaceRoot)) {
    for (const filename of RULE_FILENAMES) {
      candidates.push({
        filePath: join(item.dir, filename),
        displayPath: item.displayDir === '' ? filename : item.displayDir + '/' + filename,
        scope: 'current-workspace',
        ruleDir: item.dir,
      })
    }
  }
  const seenFiles = new Set()
  const uniqueCandidates = candidates.filter((candidate) => {
    const resolved = resolve(candidate.filePath)
    const key = pathKey(resolved)
    if (seenFiles.has(key)) return false
    seenFiles.add(key)
    return true
  })
  for (const candidate of uniqueCandidates) {
    let info
    try {
      info = await stat(candidate.filePath)
    } catch {
      continue
    }
    if (!info.isFile()) continue
    if (info.size > MAX_RULE_FILE_BYTES) {
      skipped.push({ path: candidate.displayPath, reason: '超过 1 MiB 大小上限' })
      incomplete = true
      continue
    }
    let text
    try {
      text = (await readFile(candidate.filePath)).toString('utf8')
    } catch {
      skipped.push({ path: candidate.displayPath, reason: '读取失败' })
      incomplete = true
      continue
    }
    if (!scannedFiles.includes(candidate.displayPath)) scannedFiles.push(candidate.displayPath)
    for (const skill of skills) {
      const refs = matchRuleReferences({
        text,
        skill,
        scope: candidate.scope,
        displayPath: candidate.displayPath,
        ruleDir: candidate.ruleDir,
      })
      if (refs.length === 0) continue
      const bucket = collectedBySkillId.get(skill.id)
      for (const ref of refs) {
        const key = ref.kind + ':' + ref.line + ':' + ref.displayPath
        if (bucket.keys.has(key)) continue
        bucket.keys.add(key)
        bucket.refs.push(ref)
      }
    }
  }
  for (const skill of skills) {
    const bucket = collectedBySkillId.get(skill.id)
    if (bucket === undefined) continue
    const workspaceRefs = []
    const otherRefs = []
    for (const ref of bucket.refs) {
      if (ref.scope === 'current-workspace') {
        if (workspaceRefs.length < 12) workspaceRefs.push(ref)
      } else {
        otherRefs.push(ref)
      }
    }
    refsBySkillId[skill.id] = [...workspaceRefs, ...otherRefs].slice(0, MAX_REFS_PER_SKILL)
  }
  return {
    ruleScan: {
      scannedFiles,
      skipped,
      incomplete,
      scopeLabel: '全局规则（~/.dsh、~/.agents）与当前工作区',
    },
    refsBySkillId,
  }
}
