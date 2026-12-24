/**
 * Deep checkup diagnostics: resident budget & 500-char truncation risks,
 * same-name shadow chains, and aggregate summary (pure, zero I/O).
 *
 * @module dsh-skill-slim/diagnostics
 */

import { CATALOG_DESCRIPTION_MAX_LENGTH } from './footprint.js'
import { analyzeSkillOverlaps } from './overlap.js'

const NEAR_LIMIT_MIN_CHARS = 420
const TOP_RESIDENT_COUNT = 5
const MAX_LOST_CLAUSES = 3
const MAX_CLAUSE_CHARS = 90

const LOST_TRIGGER_PATTERN = /(?:用于|当|适用|適用|适合|触发|唤起|use when|trigger when|use this when|triggered when|invoke when|when the user)/i

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function footprintOf(row) {
  return isRecord(row?.footprint) ? row.footprint : {}
}

function isEffectiveResident(row) {
  if (!isRecord(row)) return false
  if (row.status === 'hibernated' || row.status === 'shadowed' || row.status === 'excluded') return false
  if (row.excludedByHost === true) return false
  return row.shadowed !== true && row.modelInvocable !== false
}

function nonNegativeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

function compareNames(left, right) {
  const diff = textOf(left?.name).localeCompare(textOf(right?.name))
  if (diff !== 0) return diff
  return textOf(left?.id).localeCompare(textOf(right?.id))
}

function compactSkillRef(row) {
  return {
    id: textOf(row.id),
    name: textOf(row.name),
    sourceLabel: textOf(row.sourceLabel),
    status: textOf(row.status),
    canToggle: row.canToggle === true,
  }
}

/**
 * Resident heavy hitters, 500-char truncation risks and near-limit skills.
 * @param {object[]} rows report skill rows
 * @param {object} [_summary] report summary (kept for signature symmetry)
 */
export function buildBudgetDiagnostics(rows, _summary = {}) {
  const list = Array.isArray(rows) ? rows : []
  const residents = list.filter(isEffectiveResident)

  let totalResidentLineTokens = 0
  for (const row of residents) totalResidentLineTokens += nonNegativeNumber(footprintOf(row).residentTokens)

  const topRows = residents
    .filter((row) => nonNegativeNumber(footprintOf(row).residentTokens) > 0)
    .sort((left, right) => {
      const diff = nonNegativeNumber(footprintOf(right).residentTokens) - nonNegativeNumber(footprintOf(left).residentTokens)
      return diff !== 0 ? diff : compareNames(left, right)
    })
    .slice(0, TOP_RESIDENT_COUNT)

  const topResident = topRows.map((row) => {
    const residentTokens = nonNegativeNumber(footprintOf(row).residentTokens)
    const sharePercent =
      totalResidentLineTokens > 0 ? Math.min(100, Math.round((residentTokens / totalResidentLineTokens) * 1000) / 10) : 0
    return { ...compactSkillRef(row), residentTokens, sharePercent }
  })

  const topSumTokens = topRows.reduce((sum, row) => sum + nonNegativeNumber(footprintOf(row).residentTokens), 0)
  const topResidentSharePercent =
    totalResidentLineTokens > 0 ? Math.min(100, Math.round((topSumTokens / totalResidentLineTokens) * 1000) / 10) : 0

  const truncationRisks = residents
    .filter((row) => footprintOf(row).descriptionTruncated === true)
    .map((row) => {
      const normalized = textOf(row.description).replace(/\s+/g, ' ').trim()
      const lostSegment = normalized.slice(CATALOG_DESCRIPTION_MAX_LENGTH)
      const originalChars = normalized.length
      const lostChars = Math.max(0, originalChars - CATALOG_DESCRIPTION_MAX_LENGTH)
      const lostTriggerClauses = []
      for (const part of lostSegment.split(/[。；;\n!?！？]+/)) {
        const clause = part.trim()
        if (clause === '' || !LOST_TRIGGER_PATTERN.test(clause)) continue
        const clipped = clause.slice(0, MAX_CLAUSE_CHARS)
        if (clipped !== '' && !lostTriggerClauses.includes(clipped)) lostTriggerClauses.push(clipped)
        if (lostTriggerClauses.length >= MAX_LOST_CLAUSES) break
      }
      const triggerLost = lostTriggerClauses.length > 0
      return {
        ...compactSkillRef(row),
        originalChars,
        lostChars,
        lostTriggerClauses,
        triggerLost,
        severity: triggerLost ? 'high' : 'medium',
      }
    })
    .sort((left, right) => {
      if (left.triggerLost !== right.triggerLost) return left.triggerLost ? -1 : 1
      if (left.lostChars !== right.lostChars) return right.lostChars - left.lostChars
      return textOf(left.name).localeCompare(textOf(right.name)) || textOf(left.id).localeCompare(textOf(right.id))
    })

  const nearLimitSkills = residents
    .filter((row) => {
      const footprint = footprintOf(row)
      const originalChars =
        typeof footprint.descriptionOriginalChars === 'number'
          ? footprint.descriptionOriginalChars
          : textOf(row.description).replace(/\s+/g, ' ').trim().length
      return footprint.descriptionTruncated !== true && originalChars >= NEAR_LIMIT_MIN_CHARS
    })
    .map((row) => {
      const footprint = footprintOf(row)
      const originalChars =
        typeof footprint.descriptionOriginalChars === 'number'
          ? footprint.descriptionOriginalChars
          : textOf(row.description).replace(/\s+/g, ' ').trim().length
      return {
        ...compactSkillRef(row),
        originalChars,
        remainingChars: Math.max(0, CATALOG_DESCRIPTION_MAX_LENGTH - originalChars),
      }
    })
    .sort((left, right) => left.remainingChars - right.remainingChars || compareNames(left, right))

  return {
    totalResidentLineTokens,
    topResident,
    topResidentSharePercent,
    truncationRisks,
    nearLimitSkills,
  }
}

function sameContentOf(winner, loser) {
  const left = winner.fileSha256
  const right = loser.fileSha256
  if (typeof left !== 'string' || left === '' || typeof right !== 'string' || right === '') return null
  return left === right
}

function buildChainExplanation(winner, losers, allSameContent) {
  const winnerLabel = textOf(winner.sourceLabel) || textOf(winner.source) || textOf(winner.name)
  const loserParts = [...new Map(losers.map((loser) => [loser.id, `${textOf(loser.sourceLabel) || textOf(loser.source)}（rank ${loser.rank}）`])).values()]
  const priorityText = `${winnerLabel}（rank ${winner.rank}）优先级高于${loserParts.join('、')}`
  if (allSameContent === true) {
    return `${priorityText}，后者已被遮蔽（文件内容完全一致，可安心清理冗余副本）。`
  }
  if (allSameContent === false) {
    return `${priorityText}，后者已被遮蔽（内容不同，低优先级版本当前不会生效）。`
  }
  return `${priorityText}，后者已被遮蔽（含虚拟或无哈希来源，无法比对文件内容）。`
}

/**
 * Same-name shadow chains: one non-shadowed winner plus shadowed losers.
 * @param {object[]} rows report skill rows
 */
export function buildShadowChains(rows) {
  const byName = new Map()
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!isRecord(row)) continue
    const name = textOf(row.name)
    if (name === '') continue
    if (!byName.has(name)) byName.set(name, [])
    byName.get(name).push(row)
  }

  const chains = []
  for (const [name, group] of byName) {
    if (group.length < 2) continue
    if (!group.some((row) => row.shadowed === true)) continue

    const winners = group
      .filter((row) => row.shadowed !== true)
      .sort((left, right) => {
        const rankDiff = (typeof left.rank === 'number' ? left.rank : 900) - (typeof right.rank === 'number' ? right.rank : 900)
        return rankDiff !== 0 ? rankDiff : textOf(left.id).localeCompare(textOf(right.id))
      })
    const winner = winners[0]
    if (!winner) continue

    const loserRows = group
      .filter((row) => row.shadowed === true)
      .sort((left, right) => {
        const rankDiff = (typeof left.rank === 'number' ? left.rank : 900) - (typeof right.rank === 'number' ? right.rank : 900)
        return rankDiff !== 0 ? rankDiff : textOf(left.id).localeCompare(textOf(right.id))
      })

    const losers = loserRows.map((loser) => ({
      id: textOf(loser.id),
      source: textOf(loser.source),
      sourceLabel: textOf(loser.sourceLabel),
      rank: typeof loser.rank === 'number' ? loser.rank : 900,
      status: textOf(loser.status),
      path: typeof loser.path === 'string' && loser.path !== '' ? loser.path : null,
      potentialResidentTokens: nonNegativeNumber(footprintOf(loser).potentialResidentTokens),
      canToggle: loser.canToggle === true,
      sameContentAsWinner: sameContentOf(winner, loser),
    }))

    const allSameContent = losers.every((loser) => loser.sameContentAsWinner === true)
      ? true
      : losers.some((loser) => loser.sameContentAsWinner === false)
        ? false
        : null

    const normalizedWinner = {
      id: textOf(winner.id),
      source: textOf(winner.source),
      sourceLabel: textOf(winner.sourceLabel),
      rank: typeof winner.rank === 'number' ? winner.rank : 900,
      status: textOf(winner.status),
      path: typeof winner.path === 'string' && winner.path !== '' ? winner.path : null,
      residentTokens: nonNegativeNumber(footprintOf(winner).residentTokens),
      canToggle: winner.canToggle === true,
    }

    chains.push({
      name,
      winner: normalizedWinner,
      losers,
      allSameContent,
      explanation: buildChainExplanation(normalizedWinner, losers, allSameContent),
    })
  }

  chains.sort((left, right) => right.losers.length - left.losers.length || left.name.localeCompare(right.name))
  return chains
}

/**
 * Aggregate overlap, budget and shadow-chain diagnostics.
 * @param {object[]} rows report skill rows
 * @param {object} [summary] report summary from sumSkillFootprints
 */
export function buildDiagnostics(rows, summary = {}) {
  const list = Array.isArray(rows) ? rows : []
  const reportSummary = isRecord(summary) ? summary : {}
  const overlap = analyzeSkillOverlaps(list, {
    writableResidentTokens: reportSummary.writableResidentTokens,
  })
  const budget = buildBudgetDiagnostics(list, reportSummary)
  const shadowChains = buildShadowChains(list)

  const overlapGroupCount = overlap.overlapGroups.length
  const overlapSkillCount = overlap.overlapSkillIds.length
  const overlapSavableTokens = overlap.overlapSavableTokens
  const truncationRiskCount = budget.truncationRisks.length
  const triggerLostCount = budget.truncationRisks.filter((risk) => risk.triggerLost).length
  const nearLimitCount = budget.nearLimitSkills.length
  const shadowChainCount = shadowChains.length

  return {
    overlapGroups: overlap.overlapGroups,
    overlapTruncated: overlap.overlapTruncated,
    overlapSkillIds: overlap.overlapSkillIds,
    budget,
    shadowChains,
    summary: {
      overlapGroupCount,
      overlapSkillCount,
      overlapSavableTokens,
      truncationRiskCount,
      triggerLostCount,
      nearLimitCount,
      shadowChainCount,
      totalDiagnosticCount: overlapGroupCount + truncationRiskCount + shadowChainCount,
    },
  }
}
