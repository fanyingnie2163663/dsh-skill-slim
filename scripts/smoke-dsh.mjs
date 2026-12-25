#!/usr/bin/env node
/**
 * scripts/smoke-dsh.mjs - reproducible end-to-end smoke of dsh-skill-slim on a
 * real DSH CLI inside a throwaway DSH_HOME.
 *
 * Usage:
 *   node scripts/smoke-dsh.mjs [--dsh <cliPath>] [--require-dsh] [--keep-temp] [--verbose]
 *
 * CLI lookup order:
 *   1. --dsh <cliPath>
 *   2. DSH_CLI environment variable
 *   3. common DSH CLI locations and PATH entries (dsh.cmd / dsh.exe / dsh)
 *
 * Safety:
 *   - DSH_HOME is always a fresh mkdtemp directory; the real ~/.dsh is never touched.
 *   - The CLI child is spawned with shell:false. A Windows .cmd launcher is parsed
 *     into its underlying Electron node invocation, so no cmd.exe quoting is needed.
 *   - Every created process is killed and the temp tree removed in finally.
 *
 * Exit codes:
 *   0  smoke passed, or was cleanly skipped (missing CLI / unsupported environment)
 *   1  a real assertion or boot failure, or a skip while --require-dsh is set
 *
 * Zero third-party dependencies: node: builtins plus global fetch only.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PROFILE = 'skill-smoke'
const EXPECTED_PACK_FILES = 20
const SERVER_START_TIMEOUT_MS = 90000
const HMR_TIMEOUT_MS = 30000
const COMMAND_TIMEOUT_MS = 300000
const TOKEN_PATTERN = /https?:\/\/[^\s"'<>]+[?&]token=[A-Za-z0-9_-]+/
const SKILL_ALPHA_CONTENT = [
  '---',
  'name: smoke-alpha',
  'description: Smoke test skill alpha for dsh-skill-slim end-to-end verification.',
  '---',
  '',
  '# Smoke Alpha',
  '',
  'Isolated smoke test body.',
  '',
].join('\n')
const SKILL_SLEEPING_CONTENT = [
  '---',
  'name: smoke-sleeping',
  'description: Smoke test skill that starts hibernated.',
  'disable-model-invocation: true',
  '---',
  '',
  '# Smoke Sleeping',
  '',
  'Isolated smoke test body.',
  '',
].join('\n')

class SmokeSkip extends Error {
  constructor(message, detail) {
    super(message)
    this.detail = typeof detail === 'string' ? detail : ''
  }
}

class SmokeFailure extends Error {
  constructor(message, detail) {
    super(message)
    this.detail = typeof detail === 'string' ? detail : ''
  }
}

let options = { dsh: '', requireDsh: false, keepTemp: false, verbose: false, help: false }

const state = {
  results: [],
  serverChild: null,
  serverLog: '',
  tempRoot: '',
  dshHome: '',
  workspace: '',
}

function installSignalHandlers() {
  let handling = false
  const onSignal = (signal) => {
    if (handling) return
    handling = true
    log('')
    log('[smoke] 收到 ' + signal + '，正在清理子进程与临时目录...')
    killProcessTree(state.serverChild)
    state.serverChild = null
    if (state.tempRoot !== '' && !options.keepTemp) {
      try {
        rmSync(state.tempRoot, { recursive: true, force: true })
      } catch {
        // Best effort.
      }
    }
    process.exit(130)
  }
  process.once('SIGINT', () => onSignal('SIGINT'))
  process.once('SIGTERM', () => onSignal('SIGTERM'))
}

installSignalHandlers()
process.exitCode = await main()

async function main() {
  try {
    options = parseArgs(process.argv.slice(2))
    if (options.help) {
      printHelp()
      return 0
    }
    return await runSmoke()
  } catch (error) {
    if (error instanceof SmokeSkip) {
      log('')
      log('[smoke] SKIP: ' + error.message)
      if (typeof error.detail === 'string' && error.detail !== '') log('[smoke] detail: ' + error.detail)
      log('[smoke] 跳过原因已完整记录，未伪造任何通过结果。')
      return options.requireDsh ? 1 : 0
    }
    if (error instanceof SmokeFailure) {
      log('')
      log('[smoke] FAIL: ' + error.message)
      if (typeof error.detail === 'string' && error.detail !== '') log('[smoke] detail: ' + error.detail)
      return 1
    }
    throw error
  } finally {
    await cleanup()
  }
}

async function runSmoke() {
  const cliPath = options.dsh !== '' ? options.dsh : process.env.DSH_CLI || autodetectCli()
  if (!cliPath || cliPath === '') {
    const message = '未找到 DSH CLI（可用 --dsh <cliPath> 或 DSH_CLI 指定）'
    if (options.requireDsh) throw new SmokeSkip(message, '--require-dsh 已设置：缺少 CLI 视为失败')
    throw new SmokeSkip(message)
  }
  const descriptor = resolveCliDescriptor(cliPath)
  log('[smoke] DSH CLI: ' + (descriptor.label !== '' ? descriptor.label : cliPath))

  state.tempRoot = mkdtempSync(join(tmpdir(), 'dsh-skill-slim-smoke-'))
  state.dshHome = join(state.tempRoot, 'dsh-home')
  state.workspace = join(state.tempRoot, 'workspace')
  mkdirSync(state.dshHome, { recursive: true })
  mkdirSync(state.workspace, { recursive: true })
  const realDshHome = resolve(homedir(), '.dsh')
  const sameOrInsideReal =
    (process.platform === 'win32'
      ? resolve(state.dshHome).toLowerCase() === realDshHome.toLowerCase()
      : resolve(state.dshHome) === realDshHome) || isInsideDirectory(realDshHome, state.dshHome)
  if (sameOrInsideReal) {
    throw new SmokeFailure('拒绝运行：临时 DSH_HOME 解析为真实 ~/.dsh 或其子目录')
  }
  log('[smoke] temp root: ' + state.tempRoot)
  log('[smoke] DSH_HOME : ' + state.dshHome)

  step('1/9 生成一次性 skill-smoke profile（--from-default-profile web）')
  const init = await runCommand(descriptor, ['--profile', PROFILE, '--from-default-profile', 'web', '--dump-config'], {
    env: smokeEnv(),
    cwd: state.workspace,
    timeoutMs: 180000,
  })
  if (init.code !== 0) {
    throw new SmokeSkip(
      '初始化隔离 profile 失败（exit ' + init.code + '）',
      tail(init.stdout + init.stderr, 1200),
    )
  }
  record('一次性 skill-smoke profile 初始化成功', true)

  step('2/9 npm pack 当前工作区插件 tarball')
  const repoPack = await npmPack(REPO_ROOT, state.tempRoot, 'dsh-skill-slim')
  record('npm pack -> ' + repoPack.filename, true, repoPack.files + ' files')
  if (repoPack.files !== EXPECTED_PACK_FILES) {
    record('打包文件数=' + EXPECTED_PACK_FILES, false, '实际 ' + repoPack.files + '（与 npm 精确 15 文件白名单不一致）')
    throw new SmokeFailure('当前工作区 npm pack 不是精确 ' + EXPECTED_PACK_FILES + ' 个文件，先修复打包白名单再跑 smoke')
  }
  if (repoPack.paths.some((entry) => entry === 'scripts/smoke-dsh.mjs' || entry.endsWith('/smoke-dsh.mjs'))) {
    record('smoke-dsh.mjs 未打入 tarball', false)
    throw new SmokeFailure('smoke-dsh.mjs 不应被打入 npm tarball')
  }
  record('打包文件数=' + EXPECTED_PACK_FILES + ' 且 smoke-dsh.mjs 未打入', true)

  step('3/9 在隔离 DSH_HOME/skills 下创建测试本地技能')
  const userSkillsRoot = join(state.dshHome, 'skills')
  const alphaDir = join(userSkillsRoot, 'smoke-alpha')
  const sleepingDir = join(userSkillsRoot, 'smoke-sleeping')
  mkdirSync(alphaDir, { recursive: true })
  mkdirSync(sleepingDir, { recursive: true })
  const alphaPath = join(alphaDir, 'SKILL.md')
  const sleepingPath = join(sleepingDir, 'SKILL.md')
  writeFileSync(alphaPath, SKILL_ALPHA_CONTENT, 'utf8')
  writeFileSync(sleepingPath, SKILL_SLEEPING_CONTENT, 'utf8')
  record('创建隔离本地技能 smoke-alpha / smoke-sleeping', true, userSkillsRoot)

  step('4/9 安装 tarball 到隔离 profile（dsh plugin add）')
  const add = await runCommand(descriptor, ['plugin', '--profile', PROFILE, 'add', repoPack.tarball], {
    env: smokeEnv(),
    cwd: state.workspace,
    timeoutMs: COMMAND_TIMEOUT_MS,
  })
  if (add.code !== 0) {
    throw new SmokeSkip(
      'dsh plugin add 失败（exit ' + add.code + '）：可能是网络/registry 不可用或宿主不支持本地 tarball 安装',
      tail(add.stdout + add.stderr, 1600),
    )
  }
  record('本地 tarball 安装成功', true)

  step('5/9 无头启动 DSH web 宿主（127.0.0.1, port 0）')
  const tokenUrl = await startServer(descriptor)
  record('解析到 token URL', true, maskToken(tokenUrl))
  const origin = new URL(tokenUrl).origin

  step('6/9 建立本机会话并验证访问围栏')
  const session = await establishSession(tokenUrl)
  record('token URL 换取本机会话 Cookie', true)

  const unauth = await fetchText(origin + '/api/skill-slim/report', {})
  const unauthOk = (unauth.status === 401 || unauth.status === 403) && /\b(unauthorized|forbidden|HOST_IDENTITY_UNVERIFIED)\b/i.test(unauth.text)
  record('未授权 GET /api/skill-slim/report 被拒绝（401/403 + 拒绝语义）', unauthOk, 'status=' + unauth.status + ' body=' + short(unauth.text, 120))
  if (!unauthOk) {
    throw new SmokeFailure('未授权 GET /report 期望 401/403 拒绝语义，实际 ' + unauth.status + ' body=' + short(unauth.text, 200))
  }

  const alphaBeforeUnauthWrite = readFileSync(alphaPath, 'utf8')
  const unauthWrite = await fetchText(origin + '/api/skill-slim/toggle', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: origin, 'sec-fetch-site': 'same-origin' },
    body: JSON.stringify({ id: 'user-dsh::smoke-alpha', hibernated: true }),
  })
  const unauthWriteOk =
    (unauthWrite.status === 401 || unauthWrite.status === 403) &&
    /\b(unauthorized|forbidden|HOST_IDENTITY_UNVERIFIED)\b/i.test(unauthWrite.text)
  record('未授权 POST /api/skill-slim/toggle 被拒绝（401/403 + 拒绝语义）', unauthWriteOk, 'status=' + unauthWrite.status + ' body=' + short(unauthWrite.text, 120))
  if (!unauthWriteOk) {
    throw new SmokeFailure('未授权 POST /toggle 期望 401/403 拒绝语义，实际 ' + unauthWrite.status + ' body=' + short(unauthWrite.text, 200))
  }
  const alphaAfterUnauthWrite = readFileSync(alphaPath, 'utf8')
  const alphaUntouched = alphaAfterUnauthWrite === alphaBeforeUnauthWrite
  record('未授权 POST /toggle 未改写 smoke-alpha/SKILL.md', alphaUntouched)
  if (!alphaUntouched) throw new SmokeFailure('未授权写入被拒绝后 smoke-alpha/SKILL.md 仍被改写')

  step('7/9 校验鉴权体检报告（registry + scope + 本地技能 + preset custom + 只读内置技能）')
  const reportResponse = await requestJson(session, '/api/skill-slim/report')
  if (reportResponse.status !== 200 || !isObject(reportResponse.json)) {
    throw new SmokeFailure('鉴权 GET /report 期望 200 JSON，实际 ' + reportResponse.status + ' body=' + short(reportResponse.text, 300))
  }
  record(
    '鉴权 GET /api/skill-slim/report 返回 200 JSON',
    true,
    '首次 complete=' +
      String(reportResponse.json.host && reportResponse.json.host.registryComplete) +
      ' skills=' +
      String(Array.isArray(reportResponse.json.skills) ? reportResponse.json.skills.length : 0),
  )
  let report = reportResponse.json
  const ready = (next) => {
    const hostBlock = isObject(next.host) ? next.host : {}
    const rows = Array.isArray(next.skills) ? next.skills : []
    return (
      hostBlock.registryAvailable === true &&
      hostBlock.registryComplete === true &&
      rows.some((row) => isObject(row) && row.name === 'smoke-alpha') &&
      rows.some((row) => isObject(row) && row.name === 'smoke-sleeping')
    )
  }
  if (!ready(report)) {
    report = await pollReport(session, ready, HMR_TIMEOUT_MS, '鉴权 report 就绪（registryComplete + 本地技能）')
  }
  const hostBlock = isObject(report.host) ? report.host : {}
  const registryOk = hostBlock.registryAvailable === true && hostBlock.registryComplete === true
  record(
    'host.registryAvailable === true 且 host.registryComplete === true',
    registryOk,
    'available=' + String(hostBlock.registryAvailable) + ' complete=' + String(hostBlock.registryComplete),
  )
  if (!registryOk) throw new SmokeFailure('report.host 的 registryAvailable / registryComplete 不是 true')

  const warnings = Array.isArray(report.warnings) ? report.warnings.map((w) => String(w)) : []
  const degradeWarnings = warnings.filter((w) => /agentPresets|无 scope|complete:\s*false/i.test(w))
  record(
    'report.warnings 不含 agentPresets / 无 scope / complete: false 降级告警',
    degradeWarnings.length === 0,
    degradeWarnings.length === 0 ? 'warnings=' + warnings.length : degradeWarnings.join(' | '),
  )
  if (degradeWarnings.length > 0) {
    throw new SmokeFailure('报告存在作用域或快照降级告警（禁止假绿）：' + degradeWarnings.join(' | '))
  }

  const skills = Array.isArray(report.skills) ? report.skills : []
  if (options.verbose) {
    const summaryList = skills.map((s) => String(s.name) + '[' + String(s.source) + ',toggle=' + String(s.canToggle) + ']').join(', ')
    log('  [verbose] skills(' + skills.length + '): ' + summaryList)
  }
  const alphaRows = skills.filter((row) => isObject(row) && row.name === 'smoke-alpha')
  const sleepingRows = skills.filter((row) => isObject(row) && row.name === 'smoke-sleeping')
  const alpha = alphaRows[0]
  const sleeping = sleepingRows[0]
  const alphaOk = alphaRows.length === 1 && isObject(alpha) && alpha.status === 'resident' && alpha.canToggle === true
  record(
    '清单含用户技能 smoke-alpha（status=resident, canToggle=true, 仅 1 行）',
    alphaOk,
    isObject(alpha) ? 'status=' + String(alpha.status) + ' canToggle=' + String(alpha.canToggle) + ' rows=' + alphaRows.length : '缺失',
  )
  if (!alphaOk) throw new SmokeFailure('smoke-alpha 报告字段不符合契约')
  const sleepingOk =
    sleepingRows.length === 1 &&
    isObject(sleeping) &&
    sleeping.status === 'hibernated' &&
    sleeping.canToggle === true &&
    isObject(sleeping.footprint) &&
    sleeping.footprint.residentTokens === 0
  record(
    '清单含 smoke-sleeping（status=hibernated, canToggle=true, residentTokens=0）',
    sleepingOk,
    isObject(sleeping)
      ? 'status=' +
          String(sleeping.status) +
          ' canToggle=' +
          String(sleeping.canToggle) +
          ' residentTokens=' +
          String(isObject(sleeping.footprint) ? sleeping.footprint.residentTokens : 'n/a')
      : '缺失',
  )
  if (!sleepingOk) throw new SmokeFailure('smoke-sleeping 报告字段不符合契约')

  const dshHomeResolved = resolve(state.dshHome)
  const reportedAlphaPath = isObject(alpha) && typeof alpha.path === 'string' ? resolve(alpha.path) : ''
  const alphaPathInside = reportedAlphaPath !== '' && isInsideDirectory(dshHomeResolved, reportedAlphaPath)
  record('smoke-alpha.path 严格落在隔离 DSH_HOME 内', alphaPathInside, reportedAlphaPath)
  if (!alphaPathInside) throw new SmokeFailure('smoke-alpha.path 不在隔离 DSH_HOME 内：' + reportedAlphaPath)

  const presetCustomSkill = skills.find(
    (row) => isObject(row) && row.shadowed !== true && row.source === 'custom' && row.canToggle === false,
  )
  record(
    '带 scope 枚举生效：清单含至少 1 个 preset custom 只读技能（如 dsh-doc）',
    presetCustomSkill !== undefined,
    presetCustomSkill !== undefined
      ? 'name=' + String(presetCustomSkill.name) + ' readOnlyReason=' + String(presetCustomSkill.readOnlyReason)
      : '缺失（疑似未带 agentPresets scope）',
  )
  if (presetCustomSkill === undefined) {
    throw new SmokeFailure('报告缺少 preset custom 只读技能，疑似 agentPresets.acquireScope 未生效')
  }

  const readonlyBuiltin = skills.find(
    (row) =>
      isObject(row) &&
      row.shadowed !== true &&
      row.canToggle === false &&
      (row.source === 'bundled' ||
        row.source === 'runtime' ||
        row.readOnlyReason === 'bundled' ||
        row.readOnlyReason === 'runtime'),
  )
  record(
    '清单含至少 1 个宿主内置/运行时只读技能（canToggle=false）',
    readonlyBuiltin !== undefined,
    readonlyBuiltin !== undefined
      ? 'name=' +
          String(readonlyBuiltin.name) +
          ' source=' +
          String(readonlyBuiltin.source) +
          ' readOnlyReason=' +
          String(readonlyBuiltin.readOnlyReason)
      : '缺失',
  )
  if (readonlyBuiltin === undefined) throw new SmokeFailure('报告中找不到内置/运行时只读技能')

  step('8/9 校验只读保护（内置/运行时技能不可休眠）')
  const readonlyId = typeof readonlyBuiltin.id === 'string' ? readonlyBuiltin.id : ''
  const readonlyToggle = await requestJson(session, '/api/skill-slim/toggle', {
    method: 'POST',
    body: { id: readonlyId, hibernated: true },
  })
  const readonlyCode = isObject(readonlyToggle.json) && typeof readonlyToggle.json.code === 'string' ? readonlyToggle.json.code : ''
  const readonlyOk = readonlyToggle.status === 403 && readonlyCode === 'READONLY_SKILL'
  record(
    '对内置/运行时只读技能 POST /toggle 返回 403 READONLY_SKILL',
    readonlyOk,
    'name=' + String(readonlyBuiltin.name) + ' status=' + readonlyToggle.status + ' code=' + readonlyCode,
  )
  if (!readonlyOk) {
    throw new SmokeFailure('只读内置/运行时技能期望 403 READONLY_SKILL，实际 ' + readonlyToggle.status + ' ' + short(readonlyToggle.text, 300))
  }

  step('9/9 真机休眠 -> 热更新 -> 外部冲突 409 -> 撤销还原闭环')
  const alphaSha = isObject(alpha) && typeof alpha.fileSha256 === 'string' ? alpha.fileSha256 : ''
  if (alphaSha === '') throw new SmokeFailure('smoke-alpha 报告缺少 fileSha256，无法验证乐观锁')
  const toggle = await requestJson(session, '/api/skill-slim/toggle', {
    method: 'POST',
    body: { id: alpha.id, hibernated: true, expectedSha256: alphaSha },
  })
  const toggleJson = isObject(toggle.json) ? toggle.json : {}
  const toggleOk =
    toggle.status === 200 &&
    toggleJson.ok === true &&
    toggleJson.changed === true &&
    typeof toggleJson.snapshotId === 'string' &&
    toggleJson.snapshotId !== ''
  record(
    'POST /toggle 休眠 smoke-alpha 返回 200、changed=true 且带 snapshotId',
    toggleOk,
    'status=' + toggle.status + ' changed=' + String(toggleJson.changed) + ' snapshotId=' + String(toggleJson.snapshotId),
  )
  if (!toggleOk) throw new SmokeFailure('休眠 smoke-alpha 失败：' + short(toggle.text, 500))
  const snapshotId = toggleJson.snapshotId

  const alphaDiskAfterToggle = readFileSync(alphaPath, 'utf8')
  const hibernationWritten = /(?:^|\r?\n)disable-model-invocation\s*:\s*true(?:\s|$)/.test(alphaDiskAfterToggle)
  record('磁盘 smoke-alpha/SKILL.md 已写入 disable-model-invocation: true', hibernationWritten)
  if (!hibernationWritten) throw new SmokeFailure('smoke-alpha/SKILL.md 未写入 disable-model-invocation: true')

  const snapshotsDir = join(state.dshHome, 'skill-slim', 'snapshots')
  let snapshotFiles = 0
  try {
    snapshotFiles = readdirSync(snapshotsDir).length
  } catch {
    snapshotFiles = 0
  }
  record('快照落盘隔离 DSH_HOME/skill-slim/snapshots', snapshotFiles > 0, snapshotsDir + ' (' + snapshotFiles + ' files)')
  if (snapshotFiles <= 0) throw new SmokeFailure('快照目录为空：' + snapshotsDir)

  // 等待 DSH 0.3 文件监听热更新完成（实测 ~2.5s），再复核稳定态无重复幽灵行
  await sleep(3000)
  const hmrStart = Date.now()
  await pollReport(
    session,
    (next) => {
      const hostInfo = isObject(next.host) ? next.host : {}
      const rows = Array.isArray(next.skills) ? next.skills : []
      const matches = rows.filter((row) => isObject(row) && row.name === 'smoke-alpha')
      if (hostInfo.registryComplete !== true || matches.length !== 1) return false
      const row = matches[0]
      return (
        row.status === 'hibernated' &&
        row.modelInvocable === false &&
        isObject(row.footprint) &&
        row.footprint.residentTokens === 0
      )
    },
    HMR_TIMEOUT_MS,
    'smoke-alpha 热更新稳定态（hibernated / residentTokens=0 且无重复幽灵行）',
  )
  record(
    '等待 3s 宿主文件监听后复核：smoke-alpha 保持 hibernated / modelInvocable=false / residentTokens=0 且无重复幽灵行',
    true,
    '复核耗时约 ' + (Date.now() - hmrStart) + 'ms',
  )

  const conflict = await requestJson(session, '/api/skill-slim/toggle', {
    method: 'POST',
    body: { id: alpha.id, hibernated: false, expectedSha256: alphaSha },
  })
  const conflictCode = isObject(conflict.json) && typeof conflict.json.code === 'string' ? conflict.json.code : ''
  const conflictOk = conflict.status === 409 && conflictCode === 'SKILL_CONFLICT'
  record('带过期 expectedSha256 再次 toggle 返回 409 SKILL_CONFLICT', conflictOk, 'status=' + conflict.status + ' code=' + conflictCode)
  if (!conflictOk) {
    throw new SmokeFailure('过期 expectedSha256 期望 409 SKILL_CONFLICT，实际 ' + conflict.status + ' ' + short(conflict.text, 400))
  }

  const undo = await requestJson(session, '/api/skill-slim/undo', {
    method: 'POST',
    body: { snapshotId },
  })
  const undoJson = isObject(undo.json) ? undo.json : {}
  const undoOk = undo.status === 200 && undoJson.ok === true && undoJson.restoredCount === 1
  record(
    'POST /undo 返回 200 且 restoredCount=1',
    undoOk,
    'status=' + undo.status + ' restoredCount=' + String(undoJson.restoredCount) + ' snapshotId=' + String(undoJson.restoredSnapshotId),
  )
  if (!undoOk) throw new SmokeFailure('撤销 smoke-alpha 失败：' + short(undo.text, 500))
  const restoredBytes = readFileSync(alphaPath)
  const byteExact = restoredBytes.equals(Buffer.from(SKILL_ALPHA_CONTENT, 'utf8'))
  record('smoke-alpha/SKILL.md 逐字节还原至初始原文', byteExact)
  if (!byteExact) throw new SmokeFailure('undo 后 smoke-alpha/SKILL.md 与初始原文不一致')

  // 等待 3s 确认 DSH 0.3 文件监听热更新后恢复稳定态且无幽灵行
  await sleep(3000)
  const wakeStart = Date.now()
  await pollReport(
    session,
    (next) => {
      const hostInfo = isObject(next.host) ? next.host : {}
      const rows = Array.isArray(next.skills) ? next.skills : []
      const matches = rows.filter((row) => isObject(row) && row.name === 'smoke-alpha')
      if (hostInfo.registryComplete !== true || matches.length !== 1) return false
      return matches[0].status === 'resident' && matches[0].modelInvocable === true
    },
    HMR_TIMEOUT_MS,
    'smoke-alpha 恢复稳定态（resident / modelInvocable=true）',
  )
  record('等待 3s 宿主文件监听后复核：smoke-alpha 保持 resident / modelInvocable=true 且无幽灵行', true, '复核耗时约 ' + (Date.now() - wakeStart) + 'ms')

  await verifyOfficialCatalogTemplate(descriptor)

  const passed = state.results.filter((row) => row.ok === true && row.skipped !== true).length
  const skipped = state.results.filter((row) => row.skipped === true).length
  log('')
  log(
    '[smoke] PASS: 隔离 DSH_HOME 端到端链路全部通过（' +
      passed +
      ' passed' +
      (skipped > 0 ? ', ' + skipped + ' skipped' : '') +
      '）',
  )
  return 0
}

/**
 * Compare lib/footprint.js CATALOG_WRAPPER_TEMPLATE anchor lines (strict order
 * and overhead char count) against the installed DSH app.asar
 * `@deepseek-ai/dsh-tool-skill/lib/index.js`.
 */
async function verifyOfficialCatalogTemplate(descriptor) {
  const entryArg = Array.isArray(descriptor.args) ? descriptor.args.find((arg) => typeof arg === 'string' && arg.includes('app.asar')) : ''
  if (!entryArg) {
    recordSkip('官方 CATALOG_WRAPPER_TEMPLATE 比对（非 app.asar 形态）')
    return
  }
  const asarIndex = entryArg.toLowerCase().indexOf('app.asar')
  const asarRoot = entryArg.slice(0, asarIndex + 'app.asar'.length)
  const toolSkillPath = join(asarRoot, 'dsh', 'node_modules', '@deepseek-ai', 'dsh-tool-skill', 'lib', 'index.js')
  const footprintSrc = readFileSync(join(REPO_ROOT, 'lib', 'footprint.js'), 'utf8')
  const blockMatch = /const\s+CATALOG_WRAPPER_TEMPLATE\s*=\s*\[([\s\S]*?)\]\.join\('\\n'\)/.exec(footprintSrc)
  if (!blockMatch) {
    record('解析 lib/footprint.js CATALOG_WRAPPER_TEMPLATE', false)
    throw new SmokeFailure('无法从 lib/footprint.js 提取 CATALOG_WRAPPER_TEMPLATE')
  }
  const allLines = []
  const anchorLines = []
  for (const rawLine of blockMatch[1].split(/\r?\n/)) {
    const m = /^\s*(['"])(.*)\1\s*,?\s*$/.exec(rawLine)
    if (!m) continue
    allLines.push(m[2])
    if (m[2] !== '') anchorLines.push(m[2])
  }
  const expectedOverheadChars = allLines.join('\n').length
  const probeCode = [
    'const fs = require("node:fs");',
    'const p = process.env.SKILL_SLIM_TOOL_SKILL_PATH;',
    'if (!fs.existsSync(p)) { process.stdout.write(JSON.stringify({ found: false })); process.exit(0); }',
    'const txt = fs.readFileSync(p, "utf8");',
    'const lines = JSON.parse(process.env.SKILL_SLIM_ANCHOR_LINES);',
    'let cursor = 0; const missing = []; const positions = [];',
    'for (const line of lines) {',
    '  const at = txt.indexOf(line, cursor);',
    '  if (at === -1) { missing.push(line); } else { positions.push(at); cursor = at + line.length; }',
    '}',
    'const spanChars = positions.length >= 2 ? (positions[positions.length - 1] + lines[lines.length - 1].length - positions[0]) : 0;',
    'process.stdout.write(JSON.stringify({ found: true, missing, ordered: missing.length === 0, spanChars }));',
  ].join(' ')
  const probe = await runCommand(
    { label: 'electron-asar-probe', command: descriptor.command, args: ['-e', probeCode], env: descriptor.env },
    [],
    {
      env: { SKILL_SLIM_TOOL_SKILL_PATH: toolSkillPath, SKILL_SLIM_ANCHOR_LINES: JSON.stringify(anchorLines) },
      cwd: REPO_ROOT,
      timeoutMs: 30000,
    },
  )
  if (probe.code !== 0) {
    record('读取 app.asar 官方技能目录模板', false, tail(probe.stderr || probe.stdout, 200))
    throw new SmokeFailure('读取 app.asar 官方 dsh-tool-skill 失败')
  }
  let parsed
  try {
    parsed = JSON.parse(probe.stdout.trim())
  } catch {
    throw new SmokeFailure('解析 app.asar 模板比对结果失败：' + short(probe.stdout, 200))
  }
  if (!parsed || parsed.found !== true) {
    recordSkip('官方 CATALOG_WRAPPER_TEMPLATE 比对（未找到 dsh-tool-skill/lib/index.js）')
    return
  }
  // Sanity-check that the official template block in index.js didn't grow
  // massively with new prompt paragraphs between <system-reminder> and </system-reminder>.
  const spanReasonable = parsed.spanChars >= expectedOverheadChars && parsed.spanChars <= expectedOverheadChars + 600
  const matched = parsed.ordered === true && Array.isArray(parsed.missing) && parsed.missing.length === 0 && spanReasonable
  record(
    'CATALOG_WRAPPER_TEMPLATE 与本机 app.asar 官方模板有序对齐（锚点顺序 + 块体量）',
    matched,
    matched
      ? anchorLines.length + ' 锚点严格有序匹配, overhead=' + expectedOverheadChars + ' chars, sourceSpan=' + parsed.spanChars
      : 'missing=' + JSON.stringify(parsed.missing) + ' spanChars=' + parsed.spanChars + ' expected~' + expectedOverheadChars,
  )
  if (!matched) {
    throw new SmokeFailure('lib/footprint.js 的 CATALOG_WRAPPER_TEMPLATE 与本机 DSH app.asar 存在漂移')
  }
}

function parseArgs(argv) {
  const parsed = { dsh: '', requireDsh: false, keepTemp: false, verbose: false, help: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--dsh') {
      parsed.dsh = typeof argv[index + 1] === 'string' ? argv[index + 1] : ''
      index += 1
      if (parsed.dsh === '') throw new SmokeFailure('--dsh 需要一个 CLI 路径')
    } else if (arg.startsWith('--dsh=')) {
      parsed.dsh = arg.slice('--dsh='.length)
    } else if (arg === '--require-dsh') {
      parsed.requireDsh = true
    } else if (arg === '--keep-temp') {
      parsed.keepTemp = true
    } else if (arg === '--verbose') {
      parsed.verbose = true
    } else if (arg === '--help' || arg === '-h') {
      parsed.help = true
    } else {
      log('[smoke] 忽略未知参数：' + arg)
    }
  }
  return parsed
}

function printHelp() {
  log('用法：node scripts/smoke-dsh.mjs [--dsh <cliPath>] [--require-dsh] [--keep-temp] [--verbose]')
  log('')
  log('  --dsh <cliPath>  DSH CLI 路径（默认读 DSH_CLI，再自动探测 dsh.cmd/dsh.exe/dsh）')
  log('  --require-dsh    找不到 CLI 或环境不支持时以非零退出（默认干净跳过并退出 0）')
  log('  --keep-temp      保留临时 DSH_HOME 目录以便排查')
  log('  --verbose        打印每一步的更多输出')
  log('')
  log('绝不触碰真实 ~/.dsh；临时目录在结束时删除（--keep-temp 除外）。')
}

function log(message) {
  process.stdout.write(String(message) + '\n')
}

function step(title) {
  log('')
  log('[smoke] > ' + title)
}

function record(name, ok, detail) {
  state.results.push({ name, ok, skipped: false })
  log('  ' + (ok ? 'PASS' : 'FAIL') + ' ' + name + (typeof detail === 'string' && detail !== '' ? ' [' + detail + ']' : ''))
  return ok
}

function recordSkip(name, detail) {
  state.results.push({ name, ok: true, skipped: true })
  log('  SKIP ' + name + (typeof detail === 'string' && detail !== '' ? ' [' + detail + ']' : ''))
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function short(text, limit) {
  const value = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : String(text)
  return value.length > limit ? value.slice(0, limit) + '...' : value
}

function tail(text, limit) {
  const value = typeof text === 'string' ? text : String(text)
  return value.length > limit ? '...' + value.slice(value.length - limit) : value
}

function maskToken(tokenUrl) {
  return tokenUrl.replace(/(token=)[^&\s]+/i, '$1***')
}

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
}

function splitPath(value) {
  return typeof value === 'string' && value !== '' ? value.split(delimiter) : []
}

function isInsideDirectory(parent, child) {
  const parentResolved = resolve(parent)
  const childResolved = resolve(child)
  if (process.platform === 'win32') {
    const parentLower = parentResolved.toLowerCase()
    const childLower = childResolved.toLowerCase()
    return childLower !== parentLower && childLower.startsWith(parentLower + sep)
  }
  return childResolved !== parentResolved && childResolved.startsWith(parentResolved + sep)
}

function smokeEnv() {
  return {
    DSH_HOME: state.dshHome,
    DSH_AGENTS_HOME: join(state.tempRoot, 'agents-home'),
    DSH_PROFILE: PROFILE,
  }
}

function autodetectCli() {
  const candidates = []
  const names = process.platform === 'win32' ? ['dsh.cmd', 'dsh.exe', 'dsh.bat', 'dsh'] : ['dsh']
  for (const dir of splitPath(process.env.PATH)) {
    if (dir === '') continue
    for (const name of names) candidates.push(join(dir, name))
  }
  if (process.platform === 'win32') {
    const bases = [
      process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Programs') : '',
      process.env.ProgramFiles ? process.env.ProgramFiles : '',
      process.env['ProgramFiles(x86)'] ? process.env['ProgramFiles(x86)'] : '',
      'C:/Program Files',
      'C:/Program Files (x86)',
    ]
    for (const base of bases) {
      if (base === '') continue
      candidates.push(join(base, 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'))
      candidates.push(join(base, 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.exe'))
    }
  } else {
    candidates.push('/usr/local/bin/dsh', '/opt/deepseek-harness/resources/runtime/cli/bin/dsh', join(homedir(), '.local', 'bin', 'dsh'))
  }
  for (const candidate of candidates) {
    try {
      if (existsSync(candidate)) return candidate
    } catch {
      // Ignore unreadable candidates.
    }
  }
  return ''
}

function resolveCliDescriptor(cliPath) {
  const absolute = isAbsolute(cliPath) ? cliPath : resolve(process.cwd(), cliPath)
  if (!existsSync(absolute)) throw new SmokeSkip('找不到 DSH CLI：' + absolute)
  const lower = absolute.toLowerCase()
  if (process.platform === 'win32' && (lower.endsWith('.cmd') || lower.endsWith('.bat'))) {
    const parsed = parseBatchLauncher(absolute)
    if (parsed === undefined) {
      throw new SmokeSkip(
        '给定的 Windows 批处理启动器无法解析为 Electron node 调用（需要 shell:false 直接 spawn）',
        absolute,
      )
    }
    return parsed
  }
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    return { label: 'node ' + absolute, command: process.execPath, args: [absolute], env: {} }
  }
  return { label: absolute, command: absolute, args: [], env: {} }
}

function parseBatchLauncher(batchPath) {
  let text
  try {
    text = readFileSync(batchPath, 'utf8')
  } catch {
    return undefined
  }
  const dir = dirname(batchPath)
  const dirPrefix = dir.endsWith(sep) ? dir : dir + sep
  const expanded = text.replace(/%~dp0/gi, dirPrefix)
  const match = /"([^"\r\n]+\.exe)"\s+--expose-internals\s+"([^"\r\n]+\.js)"/i.exec(expanded)
  if (match === null) return undefined
  const command = resolve(match[1])
  const entry = resolve(match[2])
  if (!existsSync(command)) return undefined
  // The DSH desktop entry lives inside app.asar: plain Node existence checks
  // cannot see it, but Electron-as-node (ELECTRON_RUN_AS_NODE=1) can load it.
  const entryReadable = existsSync(entry) || entry.includes(sep + 'app.asar' + sep)
  if (!entryReadable) return undefined
  return {
    label: command + ' ' + entry,
    command,
    args: ['--expose-internals', entry],
    env: { ELECTRON_RUN_AS_NODE: '1' },
  }
}

function findNpmCli() {
  const candidates = []
  if (typeof process.env.npm_execpath === 'string' && /npm-cli\.js$/i.test(process.env.npm_execpath)) {
    candidates.push(process.env.npm_execpath)
  }
  const nodeDir = dirname(process.execPath)
  candidates.push(join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'))
  candidates.push(join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'))
  for (const dir of splitPath(process.env.PATH)) {
    if (dir === '') continue
    candidates.push(join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js'))
    if (process.platform === 'win32') {
      const shim = join(dir, 'npm.cmd')
      if (existsSync(shim)) {
        const resolvedShim = resolveNpmCmdShim(shim)
        if (resolvedShim !== undefined) candidates.push(resolvedShim)
      }
    }
  }
  for (const candidate of candidates) {
    try {
      if (typeof candidate === 'string' && candidate !== '' && existsSync(candidate)) return candidate
    } catch {
      // Ignore unreadable candidates.
    }
  }
  return undefined
}

function resolveNpmCmdShim(shimPath) {
  let text
  try {
    text = readFileSync(shimPath, 'utf8')
  } catch {
    return undefined
  }
  const dir = dirname(shimPath)
  const expanded = text.replace(/%~dp0/gi, dir.endsWith(sep) ? dir : dir + sep)
  const match = /"([^"\r\n]*npm-cli\.js)"/i.exec(expanded)
  if (match === null) return undefined
  const candidate = resolve(match[1])
  return existsSync(candidate) ? candidate : undefined
}

async function npmPack(cwd, destination, label) {
  const npmCli = findNpmCli()
  if (npmCli === undefined) {
    throw new SmokeSkip('找不到 npm-cli.js，无法生成/安装 tarball（smoke 需要 npm pack）')
  }
  const result = await runCommand(
    { label: 'node ' + npmCli, command: process.execPath, args: [npmCli], env: {} },
    ['pack', '--json', '--pack-destination', destination],
    { cwd, timeoutMs: 180000 },
  )
  const combined = result.stdout + '\n' + result.stderr
  if (result.code !== 0) {
    throw new SmokeSkip('npm pack(' + label + ') 失败（exit ' + result.code + '）', tail(combined, 1200))
  }
  const parsed = parsePackJson(result.stdout)
  if (parsed === undefined) throw new SmokeFailure('npm pack(' + label + ') 未返回可解析的 JSON', tail(result.stdout, 600))
  return { tarball: join(destination, parsed.filename), filename: parsed.filename, files: parsed.files, paths: parsed.paths }
}

function parsePackJson(stdout) {
  const text = typeof stdout === 'string' ? stdout.trim() : ''
  if (text === '') return undefined
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    const match = /\[[\s\S]*\]/.exec(text)
    if (match === null) return undefined
    try {
      parsed = JSON.parse(match[0])
    } catch {
      return undefined
    }
  }
  const entry = Array.isArray(parsed) ? parsed[0] : parsed
  if (!isObject(entry) || typeof entry.filename !== 'string') return undefined
  const fileList = Array.isArray(entry.files) ? entry.files : []
  const paths = fileList
    .map((file) => (isObject(file) && typeof file.path === 'string' ? file.path : ''))
    .filter((value) => value !== '')
  return { filename: entry.filename, files: fileList.length, paths }
}

function spawnChild(descriptor, extraArgs, spawnOptions) {
  const optionsValue = spawnOptions === undefined ? {} : spawnOptions
  const args = [...descriptor.args, ...extraArgs]
  const env = { ...process.env, ...descriptor.env, ...(optionsValue.env === undefined ? {} : optionsValue.env) }
  return spawn(descriptor.command, args, {
    cwd: optionsValue.cwd === undefined ? REPO_ROOT : optionsValue.cwd,
    env,
    stdio: optionsValue.stdio === undefined ? ['ignore', 'pipe', 'pipe'] : optionsValue.stdio,
    windowsHide: true,
    detached: process.platform !== 'win32',
  })
}

function runCommand(descriptor, args, commandOptions) {
  const optionsValue = commandOptions === undefined ? {} : commandOptions
  return new Promise((resolvePromise) => {
    let child
    try {
      child = spawnChild(descriptor, args, {
        env: optionsValue.env,
        cwd: optionsValue.cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      resolvePromise({ code: -1, stdout: '', stderr: String(error), timedOut: false })
      return
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    let timer
    const finish = (value) => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      if (options.verbose === true && value.code !== 0) {
        log('[smoke] command output (' + descriptor.label + '): ' + tail(value.stdout + value.stderr, 800))
      }
      resolvePromise(value)
    }
    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    child.on('error', (error) => finish({ code: -1, stdout, stderr: stderr + '\n' + String(error), timedOut: false }))
    child.on('close', (code) => finish({ code: code === null ? -1 : code, stdout, stderr, timedOut: false }))
    const timeoutMs = typeof optionsValue.timeoutMs === 'number' ? optionsValue.timeoutMs : COMMAND_TIMEOUT_MS
    timer = setTimeout(() => {
      killProcessTree(child)
      finish({ code: -1, stdout, stderr, timedOut: true })
    }, timeoutMs)
    timer.unref()
  })
}

function killProcessTree(child) {
  if (child === null || child === undefined || child.exitCode !== null) return
  if (process.platform === 'win32') {
    try {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    } catch {
      // Best effort.
    }
    return
  }
  try {
    process.kill(-child.pid, 'SIGTERM')
  } catch {
    try {
      child.kill('SIGTERM')
    } catch {
      // Best effort.
    }
  }
  const fallback = setTimeout(() => {
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      // Best effort.
    }
  }, 3000)
  fallback.unref()
}

async function startServer(descriptor) {
  const child = spawnChild(
    descriptor,
    ['--profile', PROFILE, '--no-open', '--host', '127.0.0.1', '--port', '0'],
    { env: smokeEnv(), cwd: state.workspace, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  state.serverChild = child
  let spawnError = null
  child.on('error', (error) => {
    spawnError = error
  })
  child.stdout.on('data', (chunk) => {
    state.serverLog += chunk
  })
  child.stderr.on('data', (chunk) => {
    state.serverLog += chunk
  })
  const deadline = Date.now() + SERVER_START_TIMEOUT_MS
  while (Date.now() < deadline) {
    if (spawnError !== null) {
      throw new SmokeFailure('DSH web 子进程启动失败：' + String(spawnError))
    }
    const match = TOKEN_PATTERN.exec(state.serverLog)
    if (match !== null) return match[0]
    if (child.exitCode !== null) {
      throw new SmokeFailure('DSH web 启动提前退出（exit ' + child.exitCode + '）：' + tail(state.serverLog, 1500))
    }
    await sleep(500)
  }
  throw new SmokeFailure('等待 token URL 超时（' + SERVER_START_TIMEOUT_MS + 'ms）：' + tail(state.serverLog, 1500))
}

async function establishSession(tokenUrl) {
  const response = await fetchWithTimeout(tokenUrl, { redirect: 'manual' })
  let cookies = getSetCookies(response.headers)
  const origin = new URL(tokenUrl).origin
  if (cookies.length === 0) {
    const root = await fetchWithTimeout(origin + '/', { redirect: 'manual' })
    cookies = getSetCookies(root.headers)
  }
  const cookie = cookies.map((value) => value.split(';')[0]).join('; ')
  if (cookie === '') throw new SmokeFailure('token URL 未返回本机会话 Cookie')
  return { origin, cookie }
}

function getSetCookies(headers) {
  if (typeof headers.getSetCookie === 'function') return headers.getSetCookie()
  const combined = headers.get('set-cookie')
  if (typeof combined !== 'string' || combined === '') return []
  return combined.split(/,(?=\s*[!#$%&'*+.^_\x60|~0-9A-Za-z-]+=)/)
}

async function fetchWithTimeout(url, optionsValue) {
  const timeoutSignal = AbortSignal.timeout(20000)
  return fetch(url, { signal: timeoutSignal, ...(optionsValue === undefined ? {} : optionsValue) })
}

async function fetchText(url, requestOptions) {
  try {
    const response = await fetchWithTimeout(url, requestOptions)
    const text = await response.text()
    return { status: response.status, text }
  } catch (error) {
    return { status: -1, text: String(error) }
  }
}

async function requestJson(session, path, requestOptions) {
  const optionsValue = requestOptions === undefined ? {} : requestOptions
  const method = optionsValue.method === undefined ? 'GET' : optionsValue.method
  const headers = { ...(optionsValue.headers === undefined ? {} : optionsValue.headers), cookie: session.cookie }
  let body
  if (method !== 'GET') {
    headers.origin = session.origin
    headers['sec-fetch-site'] = 'same-origin'
    headers['content-type'] = 'application/json'
    body = JSON.stringify(optionsValue.body === undefined ? {} : optionsValue.body)
  }
  try {
    const response = await fetchWithTimeout(session.origin + path, { method, headers, body, redirect: 'manual' })
    const text = await response.text()
    let json = null
    if (text !== '') {
      try {
        json = JSON.parse(text)
      } catch {
        json = null
      }
    }
    return { status: response.status, json, text }
  } catch (error) {
    return { status: -1, json: null, text: String(error) }
  }
}

async function pollReport(session, predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs
  let lastReport = null
  let lastStatus = -1
  while (Date.now() < deadline) {
    const response = await requestJson(session, '/api/skill-slim/report')
    lastStatus = response.status
    if (response.status === 200 && isObject(response.json)) {
      lastReport = response.json
      if (predicate(lastReport)) return lastReport
    }
    await sleep(500)
  }
  const rows = lastReport !== null && Array.isArray(lastReport.skills) ? lastReport.skills : []
  const alphaRows = rows.filter((row) => isObject(row) && row.name === 'smoke-alpha')
  const detail =
    'status=' +
    lastStatus +
    ' alphaRows=' +
    short(JSON.stringify(alphaRows), 400) +
    ' host=' +
    short(JSON.stringify(lastReport === null ? null : lastReport.host), 200)
  throw new SmokeFailure('等待 ' + label + ' 超时（' + timeoutMs + 'ms）：' + detail)
}

async function cleanup() {
  if (state.serverChild !== null) {
    log('')
    log('[smoke] 停止 DSH web 子进程树')
    killProcessTree(state.serverChild)
    await sleep(1200)
    if (process.platform === 'win32') {
      try {
        spawnSync('taskkill', ['/PID', String(state.serverChild.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
      } catch {
        // Already gone.
      }
    }
    state.serverChild = null
  }
  if (state.tempRoot !== '' && !options.keepTemp) {
    try {
      rmSync(state.tempRoot, { recursive: true, force: true })
      log('[smoke] 已清理临时目录：' + state.tempRoot)
    } catch (error) {
      log('[smoke] 警告：清理临时目录失败：' + String(error))
    }
  } else if (state.tempRoot !== '') {
    log('[smoke] --keep-temp 保留临时目录：' + state.tempRoot)
  }
}
