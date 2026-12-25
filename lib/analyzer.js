/**
 * Static purpose / structure extraction for one skill (pure, zero I/O).
 *
 * No LLM, no network, no host calls: every field is derived from the skill's
 * own frontmatter description, whenToUse and Markdown body plus the relative
 * paths of its bundled files. The output is what the panel shows on a card:
 * a one-line purpose, up to three trigger hints, a structure summary and up to
 * four short badges.
 *
 * @module dsh-skill-slim/analyzer
 */

import { isOfficialPackageName } from './host.js'

/** Script-like extensions counted by `hasScripts`. */
const SCRIPT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.py', '.sh', '.ps1', '.bat', '.cmd'])

/** Document-like extensions counted by `hasReferences`. */
const DOCUMENT_EXTENSIONS = new Set(['.md', '.mdx', '.txt', '.rst'])

/** Asset-like extensions counted by `hasAssets`. */
const ASSET_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.ico',
  '.json',
  '.yaml',
  '.yml',
  '.csv',
  '.tsv',
  '.zip',
  '.woff',
  '.woff2',
  '.ttf',
])

/** Purpose text cap, matching the spec's "first sentence or first 140 chars". */
const PURPOSE_MAX_CHARS = 140

/** Trigger hint cap. */
const MAX_TRIGGER_HINTS = 3

/** Badge cap. */
const MAX_BADGES = 4

const TRIGGER_CORE_SOURCE =
  '(?:用于|適用|适用|适合' +
  '|(?<![应适担充恰妥正])当(?![前然天月日下地代中初局场面务时])(?:[^。；;!?\\n]{1,24}?(?:的时候|之时|之际|前后|时(?![钟间候期]))|(?=[你您要需遇]))' +
  '|use when|trigger when|use this when|triggered when)'

/** Shared non-global trigger-clause regex (no bare 当; safe for repeated .test()). */
export const TRIGGER_CLAUSE_PATTERN = new RegExp(TRIGGER_CORE_SOURCE, 'i')

/** Extended shared regex for lost-trigger checks after catalog truncation. */
export const TRIGGER_LOST_PATTERN = new RegExp(
  '(?:' + TRIGGER_CORE_SOURCE + '|触发|唤起|invoke when|when the user)',
  'i',
)

/** Body-token threshold for the "large body" badge (>4k tokens). */
const LARGE_BODY_TOKENS = 4000

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Collapse every whitespace run to one space and trim.
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeWhitespace(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
}

/**
 * One-line purpose: the first sentence of the description, or its first 140
 * normalized characters when no sentence terminator exists.
 * @param {unknown} description
 * @returns {string}
 */
export function summarizePurpose(description) {
  const text = normalizeWhitespace(description)
  if (text === '') return ''
  const sentence = /^(.{1,140}?)(?:[。！？!?]|\.(?=\s|$))/.exec(text)
  if (sentence !== null) {
    const first = sentence[1].trim()
    if (first !== '') return first
  }
  if (text.length <= PURPOSE_MAX_CHARS) return text
  return text.slice(0, PURPOSE_MAX_CHARS - 1).trimEnd() + '…'
}

/**
 * Split prose into short trigger-ish clauses (sentences / semicolon / newline /
 * English period before whitespace or EOS), never commas and never splitting
 * version numbers or filenames like v0.3.0 / SKILL.md / foo.bar.
 * @param {unknown} value
 * @returns {string[]}
 */
function clausesOf(value) {
  const text = typeof value === 'string' ? value : ''
  if (text.trim() === '') return []
  return text
    .split(/(?:[。；;\n]+|(?<!(?:^|\s)\d{1,2})\.(?=\s|$))/)
    .map((item) => normalizeWhitespace(item))
    .filter((item) => item !== '')
}

/**
 * Up to three trigger hints from whenToUse, the description and the manual
 * slash command. whenToUse clauses are preferred, then clauses that look like a
 * trigger ("用于…", "当…", "Use when…"), then the `/name` hint.
 * @param {{ name?: unknown, description?: unknown, whenToUse?: unknown, userInvocable?: unknown }} skill
 * @returns {string[]}
 */
export function extractTriggerHints(skill) {
  const input = isRecord(skill) ? skill : {}
  const hints = []
  const seen = new Set()
  const push = (value) => {
    const text = normalizeWhitespace(value)
    if (text === '' || hints.length >= MAX_TRIGGER_HINTS) return
    if (text.length > 90) {
      const clipped = text.slice(0, 89).trimEnd() + '…'
      if (seen.has(clipped)) return
      seen.add(clipped)
      hints.push(clipped)
      return
    }
    if (seen.has(text)) return
    seen.add(text)
    hints.push(text)
  }

  const whenClauses = clausesOf(input.whenToUse)
  for (const clause of whenClauses) push(clause)

  for (const clause of clausesOf(input.description)) {
    if (hints.length >= MAX_TRIGGER_HINTS) break
    if (TRIGGER_CLAUSE_PATTERN.test(clause)) push(clause)
  }

  const name = normalizeWhitespace(input.name)
  if (hints.length < MAX_TRIGGER_HINTS && name !== '' && input.userInvocable !== false) {
    push('手动输入 /' + name)
  }
  return hints.slice(0, MAX_TRIGGER_HINTS)
}

/**
 * First four `##` / `###` headings of the Markdown body, fence-aware.
 * @param {unknown} bodyText
 * @returns {string[]}
 */
export function extractHeadings(bodyText) {
  if (typeof bodyText !== 'string' || bodyText === '') return []
  const headings = []
  let inFence = false
  let fenceMarker = ''
  for (const rawLine of bodyText.split(/\r?\n/)) {
    const line = rawLine.trim()
    const fence = /^(`{3,}|~{3,})/.exec(line)
    if (fence !== null) {
      if (!inFence) {
        inFence = true
        fenceMarker = fence[1][0]
      } else if (fence[1][0] === fenceMarker) {
        inFence = false
        fenceMarker = ''
      }
      continue
    }
    if (inFence) continue
    const match = /^#{2,3}\s+(.+?)\s*#*\s*$/.exec(line)
    if (match === null) continue
    const title = normalizeWhitespace(match[1])
    if (title === '' || headings.includes(title)) continue
    headings.push(title)
    if (headings.length >= 4) break
  }
  return headings
}

/** Last path segment after either slash. @param {string} value */
function baseNameOf(value) {
  const parts = value.split(/[\\/]+/)
  return parts.length === 0 ? value : parts[parts.length - 1]
}

/** Lower-case extension with the dot, or ''. @param {string} value */
function extensionOf(value) {
  const base = baseNameOf(value)
  const index = base.lastIndexOf('.')
  return index <= 0 ? '' : base.slice(index).toLowerCase()
}

/**
 * Structure facts from the layout plus the bundled relative file list.
 * @param {{ layout?: unknown, extraFiles?: unknown }} skill
 * @returns {{ layout: 'directory' | 'flat-file' | 'virtual', hasScripts: boolean, hasReferences: boolean, hasAssets: boolean, headings: string[] }}
 */
export function buildStructure(skill) {
  const input = isRecord(skill) ? skill : {}
  const layout = input.layout === 'directory' || input.layout === 'flat-file' ? input.layout : 'virtual'
  const files = Array.isArray(input.extraFiles)
    ? input.extraFiles.filter((value) => typeof value === 'string' && value !== '')
    : []
  let hasScripts = false
  let hasReferences = false
  let hasAssets = false
  for (const file of files) {
    const normalized = file.replaceAll('\\', '/').replace(/^\.\//, '')
    const base = baseNameOf(normalized)
    if (base === 'SKILL.md' && !normalized.includes('/')) continue
    const lower = normalized.toLowerCase()
    if (lower.startsWith('scripts/')) hasScripts = true
    if (lower.startsWith('references/') || lower.startsWith('docs/')) hasReferences = true
    if (lower.startsWith('assets/') || lower.startsWith('templates/') || lower.startsWith('examples/')) hasAssets = true
    const extension = extensionOf(normalized)
    if (SCRIPT_EXTENSIONS.has(extension)) hasScripts = true
    if (DOCUMENT_EXTENSIONS.has(extension) && base.toLowerCase() !== 'skill.md') hasReferences = true
    if (ASSET_EXTENSIONS.has(extension)) hasAssets = true
  }
  return {
    layout,
    hasScripts,
    hasReferences,
    hasAssets,
    headings: extractHeadings(input.bodyText),
  }
}

/**
 * Up to four high-signal Chinese badges, most important first.
 * @param {Record<string, unknown>} skill
 * @param {{ hasScripts: boolean, hasReferences: boolean, hasAssets: boolean }} structure
 * @returns {string[]}
 */
export function buildBadges(skill, structure) {
  const input = isRecord(skill) ? skill : {}
  const facts = isRecord(structure) ? structure : {}
  const badges = []
  const push = (value) => {
    if (badges.length >= MAX_BADGES || badges.includes(value)) return
    badges.push(value)
  }
  if (input.shadowed === true) push('同名已被遮蔽')
  if (input.excludedByHost === true) push('已被宿主配置排除')
  if (input.isSymlink === true) push('符号链接只读')
  if (input.readOnlyReason === 'plugin-provided') push('插件附带')
  if (input.readOnlyReason === 'bundled' || input.readOnlyReason === 'runtime' || input.readOnlyReason === 'virtual') {
    push('内置核心')
  }
  if (input.descriptionTruncated === true) push('简介超 500 字会被截断')
  if (input.modelInvocable === false) push('仅支持手动 /技能名')
  if (typeof input.bodyTokens === 'number' && input.bodyTokens > LARGE_BODY_TOKENS) push('正文偏大 (>4k tokens)')
  if (facts.hasScripts === true) push('带脚本')
  if (facts.hasReferences === true) push('含参考文档')
  if (facts.hasAssets === true) push('含资源模板')
  if (input.userInvocable === false) push('不显示为斜杠命令')
  if (input.layout === 'flat-file') push('单文件技能')
  return badges.slice(0, MAX_BADGES)
}

/**
 * Build the human-readable trigger scenario for one skill (pure, no I/O).
 * Covers shadowing, host exclusion, official builtin, runtime / virtual,
 * plugin-provided (official and third-party), local resident / hibernated
 * skills, plus the official rule-reference addendum.
 *
 * @param {{
 *   name?: unknown,
 *   modelInvocable?: unknown,
 *   userInvocable?: unknown,
 *   source?: unknown,
 *   readOnlyReason?: unknown,
 *   ownerPlugin?: unknown,
 *   isOfficial?: unknown,
 *   officialKind?: unknown,
 *   shadowed?: unknown,
 *   shadowedBy?: unknown,
 *   excludedByHost?: unknown,
 *   ruleRefs?: unknown,
 * }} skill
 * @returns {string}
 */
export function buildTriggerScenario(skill) {
  const input = isRecord(skill) ? skill : {}
  const name = normalizeWhitespace(input.name) || '技能名'
  const slash = '/' + name
  const modelInvocable = input.modelInvocable !== false
  const userInvocable = input.userInvocable !== false
  const source = typeof input.source === 'string' ? input.source.trim() : ''
  const readOnlyReason = typeof input.readOnlyReason === 'string' ? input.readOnlyReason.trim() : ''
  const officialKind = input.officialKind === 'builtin' || input.officialKind === 'plugin' ? input.officialKind : null
  const owner = normalizeWhitespace(input.ownerPlugin)
  const shadowedBy = normalizeWhitespace(input.shadowedBy)
  const refs = Array.isArray(input.ruleRefs) ? input.ruleRefs.length : 0
  let scenario
  if (input.shadowed === true) {
    const byText = shadowedBy !== '' ? '被更高优先级来源 ' + shadowedBy + ' 遮蔽' : '被更高优先级来源遮蔽'
    scenario = '同名技能' + byText + '：当前不进入每轮目录，也不会被自动或手动触发。'
  } else if (input.excludedByHost === true) {
    scenario = '已被宿主 excludedSkills 配置排除：不进入每轮目录（常驻 0），当前不会被触发。'
  } else if (officialKind === 'builtin') {
    const prefix = 'DSH 官方内置技能（只读）：'
    if (modelInvocable && userInvocable) {
      scenario = prefix + '常驻每轮目录，模型可自动触发，也可用 ' + slash + ' 手动唤起。'
    } else if (modelInvocable) {
      scenario = prefix + '常驻每轮目录，仅模型自动触发，不提供 ' + slash + ' 斜杠手动唤起。'
    } else if (userInvocable) {
      scenario = prefix + '不常驻每轮目录，仅支持 ' + slash + ' 手动触发。'
    } else {
      scenario = prefix + '仅宿主内部调用，既不进入每轮目录，也不支持模型自动或 ' + slash + ' 手动触发。'
    }
  } else if (source === 'runtime' || source === 'virtual') {
    const prefix =
      (source === 'runtime' ? '宿主运行时技能' : '宿主虚拟技能') + '：随当前模式注入，无本地可写文件；'
    if (modelInvocable && userInvocable) {
      scenario = prefix + '常驻当前模式目录，模型可自动触发，也可用 ' + slash + ' 手动唤起。'
    } else if (modelInvocable) {
      scenario = prefix + '仅模型自动触发，不提供 ' + slash + ' 斜杠手动唤起。'
    } else if (userInvocable) {
      scenario = prefix + '不常驻每轮目录，仅支持 ' + slash + ' 手动触发。'
    } else {
      scenario = prefix + '仅宿主内部调用，不支持模型自动或 ' + slash + ' 手动触发。'
    }
  } else if (source === 'plugin' || readOnlyReason === 'plugin-provided') {
    const ownerText = owner !== '' ? owner : '未知来源'
    const official = isOfficialPackageName(owner) || (input.isOfficial === true && officialKind === 'plugin')
    const subject = (official ? '官方插件（' : '插件（') + ownerText + '）附带技能（只读）：'
    let way
    if (modelInvocable && userInvocable) {
      way = '模型可自动触发，也可用 ' + slash + ' 手动唤起；'
    } else if (modelInvocable) {
      way = '仅模型自动触发，不提供 ' + slash + ' 斜杠手动唤起；'
    } else if (userInvocable) {
      way = '仅支持 ' + slash + ' 手动触发；'
    } else {
      way = '仅宿主内部调用，不支持模型自动或 ' + slash + ' 手动触发；'
    }
    scenario = subject + way + '停用对应插件可一并移除。'
  } else if (modelInvocable && userInvocable) {
    scenario = '本地技能：本地常驻，常驻每轮目录，模型可自动触发，也可用 ' + slash + ' 手动唤起。'
  } else if (modelInvocable) {
    scenario = '本地技能：本地常驻，常驻每轮目录，仅模型自动触发，不支持 ' + slash + ' 手动唤起。'
  } else if (userInvocable) {
    scenario = '本地技能：已休眠（不进入每轮目录），可通过 ' + slash + ' 手动唤起。'
  } else {
    scenario = '本地技能：已休眠且不支持 ' + slash + ' 手动唤起，恢复常驻前无法触发。'
  }
  if (input.shadowed !== true && input.excludedByHost !== true && refs > 0) {
    scenario += ' 已被官方规则文件引用（' + refs + ' 处），在对应范围内可能被规则显式引导触发。'
  }
  return scenario
}

/**
 * Full static analysis of one skill record. Pure: the caller supplies bodyText,
 * layout and extraFiles; this function performs no I/O.
 *
 * @param {{
 *   name?: unknown,
 *   description?: unknown,
 *   whenToUse?: unknown,
 *   bodyText?: unknown,
 *   bodyTokens?: unknown,
 *   layout?: unknown,
 *   extraFiles?: unknown,
 *   modelInvocable?: unknown,
 *   userInvocable?: unknown,
 *   shadowed?: unknown,
 *   shadowedBy?: unknown,
 *   excludedByHost?: unknown,
 *   ruleRefs?: unknown,
 *   source?: unknown,
 *   ownerPlugin?: unknown,
 *   isOfficial?: unknown,
 *   officialKind?: unknown,
 *   isSymlink?: unknown,
 *   readOnlyReason?: unknown,
 *   descriptionTruncated?: unknown,
 * }} skill
 * @returns {{ purpose: string, whenToUse: string | null, triggerHints: string[], structure: object, badges: string[], triggerScenario: string }}
 */
export function analyzeSkill(skill) {
  const input = isRecord(skill) ? skill : {}
  const description = normalizeWhitespace(input.description)
  const whenToUse = normalizeWhitespace(input.whenToUse)
  const structure = buildStructure(input)
  return {
    purpose: summarizePurpose(description),
    whenToUse: whenToUse === '' || whenToUse === description ? null : whenToUse,
    triggerHints: extractTriggerHints({
      name: input.name,
      description: input.description,
      whenToUse: input.whenToUse,
      userInvocable: input.userInvocable,
    }),
    structure,
    badges: buildBadges(input, structure),
    triggerScenario: buildTriggerScenario(input),
  }
}
