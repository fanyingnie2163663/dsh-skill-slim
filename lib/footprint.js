/**
 * Skill dual-footprint estimation (pure, zero I/O).
 *
 * Aligns 1:1 with the official `@deepseek-ai/dsh-tool-skill` catalog framing
 * (500-char normalized description cap, `- \`name\`: description` entry line)
 * and uses the same deterministic CJK/Latin token estimator as `dsh-plugin-slim`
 * so both sister plugins report comparable numbers.
 *
 * @module dsh-skill-slim/footprint
 */

/** Official `@deepseek-ai/dsh-tool-skill` default cap for one catalog description. */
export const CATALOG_DESCRIPTION_MAX_LENGTH = 500

/** Matches CJK Unified Ideographs, CJK punctuation, fullwidth forms and Kana/Hangul. */
const CJK_OR_FULLWIDTH = /[\u1100-\u11FF\u3000-\u303F\u3040-\u30FF\u3130-\u318F\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/g

/**
 * Fixed framing emitted once per session by `@deepseek-ai/dsh-tool-skill`
 * around `<available_skills>...</available_skills>` when at least one
 * model-invocable skill is present.
 */
const CATALOG_WRAPPER_TEMPLATE = [
  '<system-reminder>',
  'A skill is a reusable set of task-specific instructions. The following skills are available in this session:',
  '',
  '<available_skills>',
  '</available_skills>',
  '',
  "If the user names a skill, or the task clearly matches a skill's description, call the `skill` tool with the exact skill name before taking task actions. Load all applicable skills, then follow their full instructions. This catalog contains summaries only; do not infer or follow a skill's instructions until it has been loaded.",
  'A user may also invoke a skill directly; its <skill_content> block then appears in this conversation. Follow it, and do not call the `skill` tool again for that skill.',
  '</system-reminder>',
].join('\n')

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** @param {unknown} value @returns {number} */
function nonNegativeInt(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

/**
 * Deterministic token estimate for mixed Chinese/English prose/Markdown.
 * Identical to `dsh-plugin-slim/footprint` so both sister panels share one ruler.
 * @param {unknown} text
 * @returns {number}
 */
export function estimateTokensFromText(text) {
  if (typeof text !== 'string' || text === '') return 0
  const cjkMatches = text.match(CJK_OR_FULLWIDTH)
  const cjkCount = cjkMatches === null ? 0 : cjkMatches.length
  const otherCount = Math.max(0, text.length - cjkCount)
  return Math.ceil(cjkCount * 0.7 + otherCount * 0.28)
}

/** Fixed wrapper chars & tokens for one non-empty `<available_skills>` block. */
export const CATALOG_WRAPPER_OVERHEAD_CHARS = CATALOG_WRAPPER_TEMPLATE.length
export const CATALOG_WRAPPER_OVERHEAD_TOKENS = estimateTokensFromText(CATALOG_WRAPPER_TEMPLATE)

/**
 * Escape text exactly as `@deepseek-ai/dsh-skill` `escapeText` does before
 * embedding inside `<available_skills>`.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeCatalogText(value) {
  if (typeof value !== 'string' || value === '') return ''
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

/**
 * Normalize whitespace and apply the official 500-character catalog cap.
 * @param {unknown} description
 * @param {number} [maxLength]
 * @returns {{ text: string, originalChars: number, renderedChars: number, truncated: boolean }}
 */
export function formatCatalogDescription(description, maxLength = CATALOG_DESCRIPTION_MAX_LENGTH) {
  const cap = Number.isInteger(maxLength) && maxLength >= 3 ? maxLength : CATALOG_DESCRIPTION_MAX_LENGTH
  const normalized = typeof description === 'string' ? description.replace(/\s+/g, ' ').trim() : ''
  const originalChars = normalized.length
  if (originalChars <= cap) {
    return { text: normalized, originalChars, renderedChars: originalChars, truncated: false }
  }
  const text = normalized.slice(0, cap - 3) + '...'
  return { text, originalChars, renderedChars: text.length, truncated: true }
}

/**
 * Render one exact `<available_skills>` bullet line as DSH injects it.
 * @param {unknown} name
 * @param {unknown} description
 * @param {number} [maxLength]
 * @returns {{ line: string, originalChars: number, renderedChars: number, truncated: boolean }}
 */
export function renderCatalogLine(name, description, maxLength = CATALOG_DESCRIPTION_MAX_LENGTH) {
  const skillName = typeof name === 'string' ? name.trim() : ''
  const formatted = formatCatalogDescription(description, maxLength)
  const line = `- \`${skillName}\`: ${escapeCatalogText(formatted.text)}`
  return {
    line,
    originalChars: formatted.originalChars,
    renderedChars: formatted.renderedChars,
    truncated: formatted.truncated,
  }
}

/**
 * Estimate the dual footprint of one skill:
 * 1. Resident context cost (the `<available_skills>` line kept in session prefix;
 *    strictly 0 when `modelInvocable === false` or `shadowed === true`).
 * 2. On-demand body & resource volume (loaded only when invoked).
 *
 * @param {{
 *   name?: unknown,
 *   description?: unknown,
 *   bodyText?: unknown,
 *   bodyBytes?: unknown,
 *   extraBytes?: unknown,
 *   extraFileCount?: unknown,
 *   modelInvocable?: unknown,
 *   shadowed?: unknown,
 *   maxDescriptionLength?: number,
 * }} skill
 * @returns {{
 *   residentChars: number,
 *   residentTokens: number,
 *   potentialResidentChars: number,
 *   potentialResidentTokens: number,
 *   descriptionOriginalChars: number,
 *   descriptionRenderedChars: number,
 *   descriptionTruncated: boolean,
 *   bodyChars: number,
 *   bodyTokens: number,
 *   bodyBytes: number,
 *   extraBytes: number,
 *   extraFileCount: number,
 *   totalOnDemandBytes: number,
 * }}
 */
export function estimateSkillFootprint(skill) {
  if (!isRecord(skill)) {
    return {
      residentChars: 0,
      residentTokens: 0,
      potentialResidentChars: 0,
      potentialResidentTokens: 0,
      descriptionOriginalChars: 0,
      descriptionRenderedChars: 0,
      descriptionTruncated: false,
      bodyChars: 0,
      bodyTokens: 0,
      bodyBytes: 0,
      extraBytes: 0,
      extraFileCount: 0,
      totalOnDemandBytes: 0,
    }
  }

  const catalog = renderCatalogLine(skill.name, skill.description, skill.maxDescriptionLength)
  const potentialResidentChars = catalog.line.length + 1 // +1 for trailing newline in <available_skills>
  const potentialResidentTokens = estimateTokensFromText(catalog.line)
  const isResident = skill.modelInvocable !== false && skill.shadowed !== true

  const bodyText = typeof skill.bodyText === 'string' ? skill.bodyText : ''
  const bodyChars = bodyText.length
  const bodyTokens = estimateTokensFromText(bodyText)
  const bodyBytes =
    typeof skill.bodyBytes === 'number' && Number.isFinite(skill.bodyBytes) && skill.bodyBytes >= 0
      ? Math.floor(skill.bodyBytes)
      : Buffer.byteLength(bodyText, 'utf8')
  const extraBytes = nonNegativeInt(skill.extraBytes)
  const extraFileCount = nonNegativeInt(skill.extraFileCount)

  return {
    residentChars: isResident ? potentialResidentChars : 0,
    residentTokens: isResident ? potentialResidentTokens : 0,
    potentialResidentChars,
    potentialResidentTokens,
    descriptionOriginalChars: catalog.originalChars,
    descriptionRenderedChars: catalog.renderedChars,
    descriptionTruncated: catalog.truncated,
    bodyChars,
    bodyTokens,
    bodyBytes,
    extraBytes,
    extraFileCount,
    totalOnDemandBytes: bodyBytes + extraBytes,
  }
}

/**
 * Aggregate dual footprints across all discovered skills.
 * @param {Array<{
 *   residentChars?: number,
 *   residentTokens?: number,
 *   potentialResidentTokens?: number,
 *   descriptionTruncated?: boolean,
 *   bodyChars?: number,
 *   bodyTokens?: number,
 *   totalOnDemandBytes?: number,
 *   modelInvocable?: boolean,
 *   canToggle?: boolean,
 *   shadowed?: boolean,
 * }>} items
 */
export function sumSkillFootprints(items) {
  let totalSkills = 0
  let activeResidentSkills = 0
  let hibernatedSkills = 0
  let shadowedSkills = 0
  let writableSkills = 0
  let readOnlySkills = 0
  let truncatedDescriptions = 0
  let totalResidentChars = 0
  let totalResidentTokens = 0
  let writableResidentTokens = 0
  let savedResidentTokens = 0
  let totalBodyChars = 0
  let totalBodyTokens = 0
  let totalOnDemandBytes = 0

  if (Array.isArray(items)) {
    for (const item of items) {
      if (!isRecord(item)) continue
      totalSkills += 1
      const shadowed = item.shadowed === true
      const modelInvocable = item.modelInvocable !== false
      const canToggle = item.canToggle === true

      if (shadowed) {
        shadowedSkills += 1
      } else if (modelInvocable) {
        activeResidentSkills += 1
      } else {
        hibernatedSkills += 1
        savedResidentTokens += nonNegativeInt(item.potentialResidentTokens)
      }

      if (canToggle) writableSkills += 1
      else readOnlySkills += 1

      if (item.descriptionTruncated === true && !shadowed) truncatedDescriptions += 1

      const resChars = nonNegativeInt(item.residentChars)
      const resTokens = nonNegativeInt(item.residentTokens)
      totalResidentChars += resChars
      totalResidentTokens += resTokens
      if (!shadowed && modelInvocable && canToggle) {
        writableResidentTokens += resTokens
      }
      totalBodyChars += nonNegativeInt(item.bodyChars)
      totalBodyTokens += nonNegativeInt(item.bodyTokens)
      totalOnDemandBytes += nonNegativeInt(item.totalOnDemandBytes)
    }
  }

  const catalogWrapperChars = activeResidentSkills > 0 ? CATALOG_WRAPPER_OVERHEAD_CHARS : 0
  const catalogWrapperTokens = activeResidentSkills > 0 ? CATALOG_WRAPPER_OVERHEAD_TOKENS : 0

  return {
    totalSkills,
    activeResidentSkills,
    hibernatedSkills,
    shadowedSkills,
    writableSkills,
    readOnlySkills,
    truncatedDescriptions,
    totalResidentChars,
    totalResidentTokens,
    catalogWrapperChars,
    catalogWrapperTokens,
    totalCatalogTokens: totalResidentTokens + catalogWrapperTokens,
    writableResidentTokens,
    savedResidentTokens,
    totalBodyChars,
    totalBodyTokens,
    totalOnDemandBytes,
  }
}
