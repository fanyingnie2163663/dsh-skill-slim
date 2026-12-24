/**
 * Report assembler: converts raw scanner records into the exact
 * GET /api/skill-slim/report schema from handoff spec §4.1.
 *
 * The locked `lib/footprint.js` module is the single ruler for both volumes:
 * `estimateSkillFootprint` per skill and `sumSkillFootprints` for the summary.
 * This module only adds status, purpose/structure analysis, catalog rendering
 * and the stable ordering - it performs no I/O and no host calls.
 *
 * @module dsh-skill-slim/checkup
 */
import { analyzeSkill } from './analyzer.js'
import { buildDiagnostics } from './diagnostics.js'
import {
  CATALOG_DESCRIPTION_MAX_LENGTH,
  estimateSkillFootprint,
  formatCatalogDescription,
  sumSkillFootprints,
} from './footprint.js'

/** Status sort order used by the panel: resident -> readonly -> hibernated -> shadowed. */
const STATUS_ORDER = Object.freeze({ resident: 0, readonly: 1, hibernated: 2, shadowed: 3 })

/** Warning bound in one report. */
const MAX_REPORT_WARNINGS = 50

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** @param {unknown} value */
function textOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Contract status of one skill.
 * @param {Record<string, unknown>} skill
 * @returns {'resident' | 'readonly' | 'hibernated' | 'shadowed'}
 */
export function statusOf(skill) {
  const input = isRecord(skill) ? skill : {}
  if (input.shadowed === true) return 'shadowed'
  if (input.modelInvocable === false) return 'hibernated'
  if (input.canToggle === true) return 'resident'
  return 'readonly'
}

/**
 * Convert one raw scanner record into a full report row.
 * @param {Record<string, unknown>} skill
 * @returns {object}
 */
export function buildSkillRow(skill) {
  const input = isRecord(skill) ? skill : {}
  const name = textOf(input.name)
  const description = typeof input.description === 'string' ? input.description : ''
  const bodyMeasured = input.bodyMeasured !== false
  const footprint = estimateSkillFootprint({
    name,
    description,
    bodyText: bodyMeasured ? input.bodyText : '',
    bodyBytes: bodyMeasured ? input.bodyBytes : 0,
    extraBytes: input.extraBytes,
    extraFileCount: input.extraFileCount,
    // Resident cost is strictly 0 for a hibernated or shadowed skill; both
    // flags must reach the locked footprint ruler, not just the summary.
    modelInvocable: input.modelInvocable !== false,
    shadowed: input.shadowed === true,
  })
  const catalog = formatCatalogDescription(description, CATALOG_DESCRIPTION_MAX_LENGTH)
  const analysis = analyzeSkill({
    name,
    description,
    whenToUse: input.whenToUse,
    bodyText: bodyMeasured ? input.bodyText : '',
    bodyTokens: footprint.bodyTokens,
    layout: input.layout,
    extraFiles: input.extraFiles,
    modelInvocable: input.modelInvocable,
    userInvocable: input.userInvocable,
    shadowed: input.shadowed,
    isSymlink: input.isSymlink,
    readOnlyReason: input.readOnlyReason,
    descriptionTruncated: footprint.descriptionTruncated,
  })
  const status = statusOf(input)
  return {
    id: textOf(input.id),
    name,
    source: textOf(input.source),
    sourceLabel: textOf(input.sourceLabel),
    sourceGroup: textOf(input.sourceGroup) || 'user',
    provider: input.provider === null || input.provider === undefined ? 'filesystem' : String(input.provider),
    ownerPlugin: input.ownerPlugin === null || input.ownerPlugin === undefined ? null : String(input.ownerPlugin),
    rank: typeof input.rank === 'number' ? input.rank : 900,
    path: typeof input.path === 'string' && input.path !== '' ? input.path : null,
    fileSha256: typeof input.fileSha256 === 'string' && input.fileSha256 !== '' ? input.fileSha256 : null,
    status,
    modelInvocable: input.modelInvocable !== false,
    userInvocable: input.userInvocable !== false,
    shadowed: input.shadowed === true,
    shadowedBy: input.shadowed === true && typeof input.shadowedBy === 'string' ? input.shadowedBy : null,
    overlapGroupIds: [],
    triggerLostByTruncation: false,
    canToggle: input.canToggle === true,
    readOnlyReason: input.canToggle === true ? null : typeof input.readOnlyReason === 'string' ? input.readOnlyReason : null,
    readOnlyMessage: input.canToggle === true ? null : typeof input.readOnlyMessage === 'string' ? input.readOnlyMessage : null,
    isSymlink: input.isSymlink === true,
    description,
    catalogDescription: catalog.text,
    whenToUse: analysis.whenToUse,
    purpose: analysis.purpose,
    triggerHints: analysis.triggerHints,
    structure: analysis.structure,
    badges: analysis.badges,
    footprint: {
      residentChars: footprint.residentChars,
      residentTokens: footprint.residentTokens,
      potentialResidentChars: footprint.potentialResidentChars,
      potentialResidentTokens: footprint.potentialResidentTokens,
      descriptionOriginalChars: footprint.descriptionOriginalChars,
      descriptionRenderedChars: footprint.descriptionRenderedChars,
      descriptionTruncated: footprint.descriptionTruncated,
      bodyChars: footprint.bodyChars,
      bodyTokens: footprint.bodyTokens,
      bodyBytes: footprint.bodyBytes,
      extraBytes: footprint.extraBytes,
      extraFileCount: footprint.extraFileCount,
      totalOnDemandBytes: footprint.totalOnDemandBytes,
      bodyMeasured,
    },
  }
}

/**
 * Stable contract ordering:
 * resident (residentTokens desc, bodyTokens desc) -> readonly (residentTokens
 * desc) -> hibernated (potentialResidentTokens desc) -> shadowed, then name.
 * @param {object[]} rows
 * @returns {object[]}
 */
export function sortSkillRows(rows) {
  const list = Array.isArray(rows) ? [...rows] : []
  list.sort((left, right) => {
    const leftStatus = STATUS_ORDER[left?.status] ?? 9
    const rightStatus = STATUS_ORDER[right?.status] ?? 9
    if (leftStatus !== rightStatus) return leftStatus - rightStatus
    const leftFootprint = isRecord(left?.footprint) ? left.footprint : {}
    const rightFootprint = isRecord(right?.footprint) ? right.footprint : {}
    if (left?.status === 'resident') {
      const residentDiff = Number(rightFootprint.residentTokens ?? 0) - Number(leftFootprint.residentTokens ?? 0)
      if (residentDiff !== 0) return residentDiff
      const bodyDiff = Number(rightFootprint.bodyTokens ?? 0) - Number(leftFootprint.bodyTokens ?? 0)
      if (bodyDiff !== 0) return bodyDiff
    } else if (left?.status === 'readonly') {
      const residentDiff = Number(rightFootprint.residentTokens ?? 0) - Number(leftFootprint.residentTokens ?? 0)
      if (residentDiff !== 0) return residentDiff
    } else if (left?.status === 'hibernated') {
      const potentialDiff = Number(rightFootprint.potentialResidentTokens ?? 0) - Number(leftFootprint.potentialResidentTokens ?? 0)
      if (potentialDiff !== 0) return potentialDiff
    }
    return String(left?.name ?? '').localeCompare(String(right?.name ?? ''))
  })
  return list
}

/** Normalize one latest-snapshot summary from the store. */
function normalizeSnapshot(value) {
  if (!isRecord(value) || typeof value.id !== 'string' || value.id === '') return null
  return {
    id: value.id,
    createdAt: typeof value.createdAt === 'string' ? value.createdAt : null,
    count: typeof value.count === 'number' && Number.isFinite(value.count) ? value.count : 0,
    summary: typeof value.summary === 'string' ? value.summary : '',
  }
}

/** Normalize the host block; every field is honestly nullable. */
function normalizeHost(value, registryAvailable, registryComplete) {
  const host = isRecord(value) ? value : {}
  const sister = isRecord(host.sisterPlugin) ? host.sisterPlugin : {}
  return {
    profileName: typeof host.profileName === 'string' && host.profileName !== '' ? host.profileName : null,
    dshHome: typeof host.dshHome === 'string' ? host.dshHome : '',
    workspaceRoot: typeof host.workspaceRoot === 'string' ? host.workspaceRoot : '',
    registryAvailable: registryAvailable === true,
    registryComplete: registryComplete === true,
    sisterPlugin: {
      packageName: typeof sister.packageName === 'string' ? sister.packageName : 'dsh-plugin-slim',
      installed: sister.installed === true,
      installCommand:
        typeof sister.installCommand === 'string' && sister.installCommand !== ''
          ? sister.installCommand
          : 'dsh plugin --profile <你的profile名> add dsh-plugin-slim',
    },
  }
}

/** Deduplicate bounded report warnings. */
function normalizeWarnings(value) {
  const out = []
  for (const item of Array.isArray(value) ? value : []) {
    const text = typeof item === 'string' ? item.trim() : ''
    if (text === '' || out.includes(text)) continue
    out.push(text)
    if (out.length >= MAX_REPORT_WARNINGS) break
  }
  return out
}

/**
 * Assemble the complete report.
 *
 * @param {{
 *   skills?: object[],
 *   roots?: object[],
 *   warnings?: string[],
 *   host?: object,
 *   registryAvailable?: boolean,
 *   registryComplete?: boolean,
 *   latestSnapshot?: object | null,
 *   now?: Date | string | number | (() => unknown),
 * }} input
 * @returns {object}
 */
export function buildCheckupReport(input = {}) {
  const options = isRecord(input) ? input : {}
  const rows = sortSkillRows((Array.isArray(options.skills) ? options.skills : []).map((skill) => buildSkillRow(skill)))
  const summary = sumSkillFootprints(
    rows.map((row) => ({
      ...row.footprint,
      modelInvocable: row.modelInvocable,
      canToggle: row.canToggle,
      shadowed: row.shadowed,
    })),
  )
  const generatedAt = (() => {
    const value = typeof options.now === 'function' ? options.now() : options.now
    const date =
      value instanceof Date
        ? value
        : typeof value === 'string' || typeof value === 'number'
          ? new Date(value)
          : new Date()
    return Number.isFinite(date.getTime()) ? date.toISOString() : new Date().toISOString()
  })()
  const roots = (Array.isArray(options.roots) ? options.roots : []).map((root) => ({
    source: typeof root?.source === 'string' ? root.source : '',
    label: typeof root?.label === 'string' ? root.label : '',
    path: typeof root?.path === 'string' ? root.path : '',
    exists: root?.exists === true,
    writable: root?.writable === true,
    skillCount: typeof root?.skillCount === 'number' ? root.skillCount : 0,
  }))
  const diagnostics = buildDiagnostics(rows, summary)
  const groupIdsBySkill = new Map()
  for (const group of diagnostics.overlapGroups) {
    for (const member of group.members) {
      if (!groupIdsBySkill.has(member.id)) groupIdsBySkill.set(member.id, [])
      const ids = groupIdsBySkill.get(member.id)
      if (!ids.includes(group.id)) ids.push(group.id)
    }
  }
  const triggerLostIds = new Set(
    diagnostics.budget.truncationRisks.filter((risk) => risk.triggerLost === true).map((risk) => risk.id),
  )
  for (const row of rows) {
    row.overlapGroupIds = groupIdsBySkill.get(row.id) ?? []
    row.triggerLostByTruncation = triggerLostIds.has(row.id)
  }
  return {
    generatedAt,
    host: normalizeHost(options.host, options.registryAvailable, options.registryComplete),
    summary,
    roots,
    skills: rows,
    latestSnapshot: normalizeSnapshot(options.latestSnapshot),
    warnings: normalizeWarnings(options.warnings),
    diagnostics,
  }
}
