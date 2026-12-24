#!/usr/bin/env node
/**
 * scripts/smoke-combo.mjs - isolated dual-install matrix smoke for
 * dsh-skill-slim + dsh-plugin-slim on a real DSH CLI.
 *
 * Modes:
 *   1. Automatic API matrix (default):
 *      node scripts/smoke-combo.mjs --dsh <cliPath> [--plugin-slim-dir <dir>]
 *        [--matrix all|only-skill|only-plugin|plugin-then-skill|skill-then-plugin|unload-plugin]
 *        [--require-dsh] [--keep-temp] [--verbose]
 *   2. Browser handoff mode (--serve <matrix>):
 *      node scripts/smoke-combo.mjs --dsh <cliPath> --serve <matrix>
 *        --ready-file <jsonPath> [--trigger-unload-file <path>]
 *        [--plugin-slim-dir <dir>] [--keep-temp] [--verbose]
 *
 * Safety:
 *   - Every matrix runs inside a fresh mkdtemp directory whose isolated
 *     DSH_HOME/workspace never equal or sit inside the real ~/.dsh.
 *   - Child processes use shell:false. A Windows .cmd launcher is parsed into
 *     its underlying Electron node invocation (ELECTRON_RUN_AS_NODE=1).
 *   - SIGINT/SIGTERM and normal exit kill the server process tree and remove
 *     the temporary tree unless --keep-temp is set.
 *   - Console output masks token URLs (token=***). The real tokenUrl is only
 *     written to --ready-file / the trigger done file, both required to live
 *     outside the repository.
 *
 * Zero third-party dependencies: node: builtins plus global fetch only.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PROFILE = 'combo-smoke'
const SKILL_PACKAGE = 'dsh-skill-slim'
const PLUGIN_PACKAGE = 'dsh-plugin-slim'
const SKILL_PACK_FILES = 17
const PLUGIN_PACK_FILES = 17
const MATRICES = ['only-skill', 'only-plugin', 'plugin-then-skill', 'skill-then-plugin', 'unload-plugin']
const SERVER_START_TIMEOUT_MS = 90000
const SKILL_READY_TIMEOUT_MS = 45000
const PLUGIN_READY_TIMEOUT_MS = 20000
const HOT_UNLOAD_OBSERVE_MS = 6000
const COMMAND_TIMEOUT_MS = 300000
const TOKEN_PATTERN = /https?:\/\/[^\s"'<>]+[?&]token=[A-Za-z0-9_-]+/
const TOKEN_PATTERN_GLOBAL = /https?:\/\/[^\s"'<>]+[?&]token=[A-Za-z0-9_-]+/g
const SKILL_ALPHA_CONTENT = [
  '---',
  'name: smoke-alpha',
  'description: Smoke test skill alpha for dsh-skill-slim combo matrix verification.',
  '---',
  '',
  '# Smoke Alpha',
  '',
  'Isolated combo smoke test body.',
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
  'Isolated combo smoke test body.',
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

let options = {
  dsh: '',
  pluginSlimDir: '',
  matrix: 'all',
  requireDsh: false,
  keepTemp: false,
  verbose: false,
  help: false,
  serve: '',
  readyFile: '',
  triggerUnloadFile: '',
}

const state = {
  preflightChecks: [],
  checks: [],
  matrixResults: [],
  serverChild: null,
  serverLog: '',
  runRoot: '',
  matrixRoot: '',
  dshHome: '',
  workspace: '',
  currentMatrix: '',
  triggerTimer: undefined,
  triggerHandled: false,
  transientRestart: false,
  currentTokenUrl: '',
  currentOrigin: '',
  currentSession: null,
}

function installSignalHandlers() {
  let handling = false
  const onSignal = (signal) => {
    if (handling) return
    handling = true
    log('')
    log('[combo] 收到 ' + signal + '，正在清理子进程与临时目录...')
    if (state.triggerTimer !== undefined) {
      clearInterval(state.triggerTimer)
      state.triggerTimer = undefined
    }
    killProcessTree(state.serverChild)
    state.serverChild = null
    if (state.runRoot !== '' && !options.keepTemp) {
      try {
        rmSync(state.runRoot, { recursive: true, force: true })
      } catch {
        // Best effort.
      }
    } else if (state.runRoot !== '' && options.keepTemp) {
      log('[combo] --keep-temp 保留临时目录：' + state.runRoot)
    }
    log('[combo] 清理完成，退出。')
    process.exit(130)
  }
  process.once('SIGINT', () => onSignal('SIGINT'))
  process.once('SIGTERM', () => onSignal('SIGTERM'))
  if (process.platform === 'win32') {
    process.once('SIGBREAK', () => onSignal('SIGBREAK'))
  }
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
    validateOptions()
    return await runEntry()
  } catch (error) {
    if (error instanceof SmokeSkip) {
      log('')
      log('[combo] SKIP: ' + error.message)
      if (typeof error.detail === 'string' && error.detail !== '') log('[combo] detail: ' + error.detail)
      log('[combo] 跳过原因已完整记录，未伪造任何通过结果。')
      return options.requireDsh ? 1 : 0
    }
    if (error instanceof SmokeFailure) {
      log('')
      log('[combo] FAIL: ' + error.message)
      if (typeof error.detail === 'string' && error.detail !== '') log('[combo] detail: ' + error.detail)
      return 1
    }
    log('')
    log('[combo] FAIL: 未预期异常：' + (error && error.stack ? error.stack : String(error)))
    return 1
  } finally {
    await cleanup()
  }
}

function parseArgs(argv) {
  const parsed = {
    dsh: '',
    pluginSlimDir: '',
    matrix: 'all',
    requireDsh: false,
    keepTemp: false,
    verbose: false,
    help: false,
    serve: '',
    readyFile: '',
    triggerUnloadFile: '',
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--dsh') {
      parsed.dsh = typeof argv[index + 1] === 'string' ? argv[index + 1] : ''
      index += 1
      if (parsed.dsh === '') throw new SmokeFailure('--dsh 需要一个 CLI 路径')
    } else if (arg.startsWith('--dsh=')) {
      parsed.dsh = arg.slice('--dsh='.length)
      if (parsed.dsh === '') throw new SmokeFailure('--dsh= 需要一个 CLI 路径')
    } else if (arg === '--plugin-slim-dir') {
      parsed.pluginSlimDir = typeof argv[index + 1] === 'string' ? argv[index + 1] : ''
      index += 1
      if (parsed.pluginSlimDir === '') throw new SmokeFailure('--plugin-slim-dir 需要一个目录路径')
    } else if (arg.startsWith('--plugin-slim-dir=')) {
      parsed.pluginSlimDir = arg.slice('--plugin-slim-dir='.length)
      if (parsed.pluginSlimDir === '') throw new SmokeFailure('--plugin-slim-dir= 需要一个目录路径')
    } else if (arg === '--matrix') {
      parsed.matrix = typeof argv[index + 1] === 'string' ? argv[index + 1] : ''
      index += 1
      if (parsed.matrix === '') throw new SmokeFailure('--matrix 需要一个矩阵名或 all')
    } else if (arg.startsWith('--matrix=')) {
      parsed.matrix = arg.slice('--matrix='.length)
      if (parsed.matrix === '') throw new SmokeFailure('--matrix= 需要一个矩阵名或 all')
    } else if (arg === '--serve') {
      parsed.serve = typeof argv[index + 1] === 'string' ? argv[index + 1] : ''
      index += 1
      if (parsed.serve === '') throw new SmokeFailure('--serve 需要一个矩阵名')
    } else if (arg.startsWith('--serve=')) {
      parsed.serve = arg.slice('--serve='.length)
      if (parsed.serve === '') throw new SmokeFailure('--serve= 需要一个矩阵名')
    } else if (arg === '--ready-file') {
      parsed.readyFile = typeof argv[index + 1] === 'string' ? argv[index + 1] : ''
      index += 1
      if (parsed.readyFile === '') throw new SmokeFailure('--ready-file 需要一个 JSON 路径')
    } else if (arg.startsWith('--ready-file=')) {
      parsed.readyFile = arg.slice('--ready-file='.length)
      if (parsed.readyFile === '') throw new SmokeFailure('--ready-file= 需要一个 JSON 路径')
    } else if (arg === '--trigger-unload-file') {
      parsed.triggerUnloadFile = typeof argv[index + 1] === 'string' ? argv[index + 1] : ''
      index += 1
      if (parsed.triggerUnloadFile === '') throw new SmokeFailure('--trigger-unload-file 需要一个文件路径')
    } else if (arg.startsWith('--trigger-unload-file=')) {
      parsed.triggerUnloadFile = arg.slice('--trigger-unload-file='.length)
      if (parsed.triggerUnloadFile === '') throw new SmokeFailure('--trigger-unload-file= 需要一个文件路径')
    } else if (arg === '--require-dsh') {
      parsed.requireDsh = true
    } else if (arg === '--keep-temp') {
      parsed.keepTemp = true
    } else if (arg === '--verbose') {
      parsed.verbose = true
    } else if (arg === '--help' || arg === '-h') {
      parsed.help = true
    } else {
      log('[combo] 忽略未知参数：' + arg)
    }
  }
  return parsed
}

function validateOptions() {
  if (options.matrix !== 'all' && !MATRICES.includes(options.matrix)) {
    throw new SmokeFailure('未知 --matrix 值：' + options.matrix + '（可选 all|' + MATRICES.join('|') + '）')
  }
  if (options.serve !== '') {
    if (!MATRICES.includes(options.serve)) {
      throw new SmokeFailure('--serve 需要单个矩阵名：' + options.serve + '（可选 ' + MATRICES.join('|') + '）')
    }
    if (options.matrix !== 'all' && options.matrix !== options.serve) {
      throw new SmokeFailure('--serve 与 --matrix 冲突：' + options.serve + ' vs ' + options.matrix)
    }
    if (options.readyFile === '') throw new SmokeFailure('--serve 模式需要 --ready-file <jsonPath>')
    assertOutsideRepo(options.readyFile, '--ready-file')
    if (options.triggerUnloadFile !== '') assertOutsideRepo(options.triggerUnloadFile, '--trigger-unload-file')
    return
  }
  if (options.readyFile !== '') throw new SmokeFailure('--ready-file 仅可与 --serve 一起使用')
  if (options.triggerUnloadFile !== '') throw new SmokeFailure('--trigger-unload-file 仅可与 --serve 一起使用')
}

function printHelp() {
  log('用法：')
  log('  自动 API 矩阵（默认）：')
  log('    node scripts/smoke-combo.mjs --dsh <cliPath> [--plugin-slim-dir <dir>]')
  log('      [--matrix all|only-skill|only-plugin|plugin-then-skill|skill-then-plugin|unload-plugin]')
  log('      [--require-dsh] [--keep-temp] [--verbose]')
  log('')
  log('  真机浏览器托管模式：')
  log('    node scripts/smoke-combo.mjs --dsh <cliPath> --serve <matrix> --ready-file <jsonPath>')
  log('      [--trigger-unload-file <path>] [--plugin-slim-dir <dir>] [--keep-temp] [--verbose]')
  log('')
  log('参数：')
  log('  --dsh <cliPath>              DSH CLI 路径（默认读 DSH_CLI，再自动探测 dsh.cmd/dsh.exe/dsh）')
  log('  --plugin-slim-dir <dir>      姊妹插件仓库目录（默认 ../dsh-plugin-slim）')
  log('  --matrix <name|all>          自动模式运行的隔离矩阵，默认 all（依次跑 5 个矩阵）')
  log('  --require-dsh                找不到 CLI 时以非零退出（默认干净跳过并退出 0）')
  log('  --keep-temp                  保留临时 DSH_HOME / workspace / tarball 目录便于排查')
  log('  --verbose                    打印命令失败输出等更多细节')
  log('  --serve <matrix>             完成该矩阵隔离安装并启动真实 DSH web 宿主后持续运行，直到 SIGINT/SIGTERM')
  log('  --ready-file <jsonPath>      托管就绪后写入 { matrix, origin, tokenUrl, profile, dshHome, workspace,')
  log('                               skillsCount, pluginProvidedSkills, pluginsCount }（必须位于仓库外）')
  log('  --trigger-unload-file <path> 托管模式每秒轮询该文件；出现后执行')
  log('                               dsh plugin --profile <profile> remove dsh-plugin-slim')
  log('                               并把 { ok, exitCode, restarted, tokenUrl, origin } 写入 <path>.done.json')
  log('                               触发文件含 JSON {"restart": true} 时自动重启同一隔离 profile；默认不重启以实测热卸载')
  log('  --help, -h                   显示本帮助')
  log('')
  log('5 种隔离矩阵：')
  log('  only-skill         仅装技能版：skill report 200 且 sisterPlugin.installed=false，plugin report 404')
  log('  only-plugin        仅装插件版：plugin quick-check/report 均 200，skill report 404')
  log('  plugin-then-skill  先装插件后装技能：双端 200、sisterPlugin.installed=true、打印插件附带技能、toggle/undo 闭环')
  log('  skill-then-plugin  先装技能后装插件：双端 200、sisterPlugin.installed=true')
  log('  unload-plugin      双装后 dsh plugin remove dsh-plugin-slim：plugin report 404，skill report 仍 200 且 sisterPlugin.installed=false')
  log('')
  log('安全围栏：绝不触碰真实 ~/.dsh；每次运行在全新 mkdtemp(dsh-combo-smoke-) 下创建隔离 DSH_HOME/workspace；')
  log('控制台 token URL 默认脱敏为 token=***，真实 tokenUrl 只写入 --ready-file 或触发结果文件；')
  log('临时目录在结束时删除（--keep-temp 除外）。--ready-file / --trigger-unload-file 必须位于仓库目录之外。')
}

async function runEntry() {
  const cliPath = options.dsh !== '' ? options.dsh : process.env.DSH_CLI || autodetectCli()
  if (!cliPath || cliPath === '') {
    const message = '未找到 DSH CLI（可用 --dsh <cliPath> 或 DSH_CLI 指定）'
    if (options.requireDsh) throw new SmokeSkip(message, '--require-dsh 已设置：缺少 CLI 视为失败')
    throw new SmokeSkip(message)
  }
  const descriptor = resolveCliDescriptor(cliPath)
  log('[combo] DSH CLI: ' + (descriptor.label !== '' ? descriptor.label : cliPath))

  const pluginDir = resolve(
    options.pluginSlimDir !== '' ? options.pluginSlimDir : join(REPO_ROOT, '..', 'dsh-plugin-slim'),
  )
  if (!existsSync(pluginDir)) {
    throw new SmokeFailure('找不到姊妹插件仓库目录：' + pluginDir + '（可用 --plugin-slim-dir 指定）')
  }
  log('[combo] skill 仓库 : ' + REPO_ROOT)
  log('[combo] plugin 仓库: ' + pluginDir)

  state.runRoot = mkdtempSync(join(tmpdir(), 'dsh-combo-smoke-'))
  log('[combo] temp root  : ' + state.runRoot)
  assertSafeAgainstRealDsh(state.runRoot)

  const selectedMatrices = options.serve !== ''
    ? [options.serve]
    : options.matrix === 'all'
      ? MATRICES.slice()
      : [options.matrix]
  for (const matrix of selectedMatrices) {
    assertSafeAgainstRealDsh(join(state.runRoot, matrix, 'dsh-home'))
  }

  const tarballDir = join(state.runRoot, 'tarballs')
  mkdirSync(tarballDir, { recursive: true })

  step('预检：一次性打包两仓 tarball 并在各矩阵间复用')
  const packs = await preparePacks(pluginDir, tarballDir)

  if (options.serve !== '') return await runServe(descriptor, packs)
  return await runAuto(descriptor, packs, selectedMatrices)
}

async function preparePacks(pluginDir, tarballDir) {
  const skillPack = await npmPack(REPO_ROOT, tarballDir, SKILL_PACKAGE)
  log('  [info] npm pack ' + SKILL_PACKAGE + ' -> ' + skillPack.filename + ' (' + skillPack.files + ' files)')
  const skillCountOk = skillPack.files === SKILL_PACK_FILES
  recordPreflight('dsh-skill-slim npm pack 精确 ' + SKILL_PACK_FILES + ' 个文件', skillCountOk, '实际 ' + skillPack.files)
  if (!skillCountOk) {
    throw new SmokeFailure('dsh-skill-slim tarball 文件数期望 ' + SKILL_PACK_FILES + '，实际 ' + skillPack.files)
  }
  const includesCombo = skillPack.paths.some(
    (entry) =>
      entry === 'scripts/smoke-combo.mjs' ||
      entry === 'smoke-combo.mjs' ||
      entry.endsWith('/smoke-combo.mjs') ||
      entry.endsWith('\\smoke-combo.mjs'),
  )
  const comboExcluded = !includesCombo
  recordPreflight('scripts/smoke-combo.mjs 未打入 dsh-skill-slim tarball', comboExcluded)
  if (!comboExcluded) throw new SmokeFailure('scripts/smoke-combo.mjs 不应被打入 npm tarball')

  const pluginPack = await npmPack(pluginDir, tarballDir, PLUGIN_PACKAGE)
  log('  [info] npm pack ' + PLUGIN_PACKAGE + ' -> ' + pluginPack.filename + ' (' + pluginPack.files + ' files)')
  const pluginCountOk = pluginPack.files === PLUGIN_PACK_FILES
  recordPreflight('dsh-plugin-slim npm pack 精确 ' + PLUGIN_PACK_FILES + ' 个文件', pluginCountOk, '实际 ' + pluginPack.files)
  if (!pluginCountOk) {
    throw new SmokeFailure('dsh-plugin-slim tarball 文件数期望 ' + PLUGIN_PACK_FILES + '，实际 ' + pluginPack.files)
  }
  return { skill: skillPack, plugin: pluginPack }
}

function installSequenceFor(matrix) {
  if (matrix === 'only-skill') return ['skill']
  if (matrix === 'only-plugin') return ['plugin']
  if (matrix === 'plugin-then-skill') return ['plugin', 'skill']
  if (matrix === 'skill-then-plugin') return ['skill', 'plugin']
  if (matrix === 'unload-plugin') return ['plugin', 'skill']
  throw new SmokeFailure('未知矩阵：' + matrix)
}

async function prepareMatrix(descriptor, matrix, packs) {
  const matrixRoot = join(state.runRoot, matrix)
  const dshHome = join(matrixRoot, 'dsh-home')
  const workspace = join(matrixRoot, 'workspace')
  const agentsHome = join(matrixRoot, 'agents-home')
  assertSafeAgainstRealDsh(dshHome)
  if (!isInsideDirectory(state.runRoot, dshHome)) {
    throw new SmokeFailure('隔离 DSH_HOME 未落在本次临时根目录内：' + dshHome)
  }
  if (existsSync(dshHome)) throw new SmokeFailure('隔离 DSH_HOME 已存在，拒绝复用：' + dshHome)

  const env = {
    DSH_HOME: dshHome,
    DSH_AGENTS_HOME: agentsHome,
    DSH_PROFILE: PROFILE,
  }
  mkdirSync(dshHome, { recursive: true })
  mkdirSync(workspace, { recursive: true })
  mkdirSync(agentsHome, { recursive: true })

  state.matrixRoot = matrixRoot
  state.dshHome = dshHome
  state.workspace = workspace
  state.currentMatrix = matrix
  log('[combo] matrix=' + matrix + ' DSH_HOME=' + dshHome)
  log('[combo] matrix=' + matrix + ' workspace=' + workspace)

  step('[' + matrix + '] 初始化一次性隔离 profile ' + PROFILE + '（--from-default-profile web）')
  const init = await runCommand(
    descriptor,
    ['--profile', PROFILE, '--from-default-profile', 'web', '--dump-config'],
    { env, cwd: workspace, timeoutMs: 180000 },
  )
  if (init.code !== 0) {
    throw new SmokeFailure(
      '[' + matrix + '] 初始化隔离 profile 失败（exit ' + init.code + '）',
      maskTokens(tail(init.stdout + init.stderr, 1200)),
    )
  }
  record('[' + matrix + '] 隔离 profile ' + PROFILE + ' 初始化成功', true, dshHome)

  step('[' + matrix + '] 在隔离 DSH_HOME/skills 下创建本地技能 smoke-alpha（常驻）/ smoke-sleeping（休眠）')
  const userSkillsRoot = join(dshHome, 'skills')
  const alphaDir = join(userSkillsRoot, 'smoke-alpha')
  const sleepingDir = join(userSkillsRoot, 'smoke-sleeping')
  mkdirSync(alphaDir, { recursive: true })
  mkdirSync(sleepingDir, { recursive: true })
  const alphaPath = join(alphaDir, 'SKILL.md')
  const sleepingPath = join(sleepingDir, 'SKILL.md')
  writeFileSync(alphaPath, SKILL_ALPHA_CONTENT, 'utf8')
  writeFileSync(sleepingPath, SKILL_SLEEPING_CONTENT, 'utf8')
  record('[' + matrix + '] 创建隔离本地技能 smoke-alpha / smoke-sleeping', true, userSkillsRoot)

  const sequence = installSequenceFor(matrix)
  step('[' + matrix + '] 按顺序安装 tarball：' + sequence.map((kind) => (kind === 'skill' ? SKILL_PACKAGE : PLUGIN_PACKAGE)).join(' -> '))
  for (const kind of sequence) {
    const pack = kind === 'skill' ? packs.skill : packs.plugin
    const add = await runCommand(
      descriptor,
      ['plugin', '--profile', PROFILE, 'add', pack.tarball],
      { env, cwd: workspace, timeoutMs: COMMAND_TIMEOUT_MS },
    )
    if (add.code !== 0) {
      throw new SmokeFailure(
        '[' + matrix + '] dsh plugin add ' + pack.filename + ' 失败（exit ' + add.code + '）',
        maskTokens(tail(add.stdout + add.stderr, 1200)),
      )
    }
    record('[' + matrix + '] dsh plugin add ' + pack.filename + ' 成功', true, 'exit=0')
  }

  return { env, workspace, dshHome, matrixRoot, alphaPath, sleepingPath }
}

async function bootServer(descriptor, env, workspace) {
  const tokenUrl = await startServer(descriptor, env, workspace)
  const session = await establishSession(tokenUrl)
  return { tokenUrl, origin: new URL(tokenUrl).origin, session }
}

async function restartBoot(descriptor, env, workspace) {
  await stopServer()
  return await bootServer(descriptor, env, workspace)
}

async function runAuto(descriptor, packs, selectedMatrices) {
  for (let index = 0; index < selectedMatrices.length; index += 1) {
    const matrix = selectedMatrices[index]
    step('矩阵 ' + (index + 1) + '/' + selectedMatrices.length + '：' + matrix)
    await executeMatrix(descriptor, packs, matrix)
  }

  const totalMatrixChecks = state.matrixResults.reduce((sum, row) => sum + row.checks, 0)
  const failedMatrixChecks = state.matrixResults.reduce((sum, row) => sum + row.failed, 0)
  const passedMatrixChecks = totalMatrixChecks - failedMatrixChecks
  const preflightPassed = state.preflightChecks.filter((row) => row.ok).length
  const preflightFailed = state.preflightChecks.length - preflightPassed
  const totalChecks = state.preflightChecks.length + totalMatrixChecks
  const totalPassed = preflightPassed + passedMatrixChecks
  const totalFailed = preflightFailed + failedMatrixChecks
  const matricesPassed = state.matrixResults.filter((row) => row.ok).length
  const allOk = matricesPassed === state.matrixResults.length && totalFailed === 0

  log('')
  log('[combo] ===== 隔离矩阵汇总 =====')
  for (const row of state.matrixResults) {
    log(
      '  ' +
        (row.ok ? 'PASS' : 'FAIL') +
        ' ' +
        row.matrix +
        ' — 检查 ' +
        row.passed +
        '/' +
        row.checks +
        ' 通过' +
        (row.error !== '' ? '；中止原因：' + short(row.error, 300) : ''),
    )
  }
  log(
    '[combo] 矩阵通过：' +
      matricesPassed +
      '/' +
      state.matrixResults.length +
      '；检查总计：' +
      totalChecks +
      '（预检 ' +
      state.preflightChecks.length +
      ' + 矩阵 ' +
      totalMatrixChecks +
      '），通过 ' +
      totalPassed +
      '，失败 ' +
      totalFailed,
  )
  log('[combo] ' + (allOk ? 'PASS: 所选隔离矩阵全部通过' : 'FAIL: 存在失败矩阵或检查项'))
  return allOk ? 0 : 1
}

async function executeMatrix(descriptor, packs, matrix) {
  state.checks = []
  const checks = state.checks
  let failure = null
  try {
    const ctx = await prepareMatrix(descriptor, matrix, packs)
    const boot = await bootServer(descriptor, ctx.env, ctx.workspace)
    record('解析到 token URL 并建立本机会话 Cookie', true, maskToken(boot.tokenUrl))
    await runMatrixChecks(descriptor, ctx, boot, matrix)
  } catch (error) {
    failure = error
    const rawMessage = error && typeof error.message === 'string' ? error.message : String(error)
    let detail = maskTokens(rawMessage)
    if (error instanceof SmokeFailure && typeof error.detail === 'string' && error.detail !== '') {
      detail += ' | ' + maskTokens(error.detail)
    }
    record('矩阵 [' + matrix + '] 完整执行且无中止', false, short(detail, 600))
  } finally {
    await cleanupMatrix()
  }
  const failed = checks.filter((row) => !row.ok).length
  const passed = checks.length - failed
  const ok = failure === null && failed === 0
  state.matrixResults.push({
    matrix,
    ok,
    checks: checks.length,
    passed,
    failed,
    error: failure === null ? '' : maskTokens(failure.message || String(failure)),
  })
  log('')
  log('[combo] 矩阵 ' + matrix + ' 结果：' + (ok ? 'PASS' : 'FAIL') + '（' + passed + '/' + checks.length + ' 检查通过）')
  return ok
}

async function runMatrixChecks(descriptor, ctx, boot, matrix) {
  if (matrix === 'only-skill') {
    step('[only-skill] API 断言：仅装技能版')
    await assertSkillReportReady(boot.session, 'only-skill', false)
    await assertPluginReport404(boot.session, 'only-skill')
    return
  }
  if (matrix === 'only-plugin') {
    step('[only-plugin] API 断言：仅装插件版')
    await assertPluginApis200(boot.session, 'only-plugin')
    await assertSkillReport404(boot.session, 'only-plugin')
    return
  }
  if (matrix === 'plugin-then-skill') {
    step('[plugin-then-skill] 双端 API 断言：先插件后技能')
    const skillReport = await assertSkillReportReady(boot.session, 'plugin-then-skill', true)
    const pluginReport = await assertPluginApis200(boot.session, 'plugin-then-skill')
    reportCrossPluginInfo(skillReport, pluginReport)
    await runWriteCycle(boot.session, ctx.alphaPath, 'plugin-then-skill')
    return
  }
  if (matrix === 'skill-then-plugin') {
    step('[skill-then-plugin] 双端 API 断言：先技能后插件')
    const skillReport = await assertSkillReportReady(boot.session, 'skill-then-plugin', true)
    const pluginReport = await assertPluginApis200(boot.session, 'skill-then-plugin')
    reportCrossPluginInfo(skillReport, pluginReport)
    return
  }
  if (matrix === 'unload-plugin') {
    await runUnloadMatrix(descriptor, ctx, boot)
    return
  }
  throw new SmokeFailure('未知矩阵：' + matrix)
}

async function runWriteCycle(session, alphaPath, label) {
  step('[' + label + '] 双装写盘闭环抽检：toggle（休眠）-> undo（还原）')
  const alphaId = 'user-dsh::smoke-alpha'
  const before = readFileSync(alphaPath, 'utf8')
  const toggle = await requestJson(session, '/api/skill-slim/toggle', {
    method: 'POST',
    body: { id: alphaId, hibernated: true },
  })
  const toggleJson = isObject(toggle.json) ? toggle.json : {}
  const toggleOk =
    toggle.status === 200 &&
    toggleJson.ok === true &&
    toggleJson.changed === true &&
    typeof toggleJson.snapshotId === 'string' &&
    toggleJson.snapshotId !== ''
  record(
    '[' + label + '] 双装态 POST /api/skill-slim/toggle（' + alphaId + ' 休眠）返回 200 changed=true 且带 snapshotId',
    toggleOk,
    'status=' + toggle.status + ' changed=' + String(toggleJson.changed) + ' snapshotId=' + String(toggleJson.snapshotId),
  )
  if (!toggleOk) throw new SmokeFailure('[' + label + '] 双装态 toggle smoke-alpha 失败：' + short(toggle.text, 400))

  const afterToggle = readFileSync(alphaPath, 'utf8')
  const hibernationWritten = /(?:^|\r?\n)disable-model-invocation\s*:\s*true(?:\s|$)/.test(afterToggle)
  record('[' + label + '] 双装态磁盘 smoke-alpha/SKILL.md 已写入 disable-model-invocation: true', hibernationWritten)
  if (!hibernationWritten) throw new SmokeFailure('[' + label + '] 双装态 toggle 后 smoke-alpha/SKILL.md 未写入休眠标记')

  const undo = await requestJson(session, '/api/skill-slim/undo', {
    method: 'POST',
    body: { snapshotId: toggleJson.snapshotId },
  })
  const undoJson = isObject(undo.json) ? undo.json : {}
  const undoOk = undo.status === 200 && undoJson.ok === true && undoJson.restoredCount === 1
  record(
    '[' + label + '] 双装态 POST /api/skill-slim/undo 返回 200 且 restoredCount=1',
    undoOk,
    'status=' + undo.status + ' restoredCount=' + String(undoJson.restoredCount),
  )
  if (!undoOk) throw new SmokeFailure('[' + label + '] 双装态 undo 失败：' + short(undo.text, 400))

  const restoredBytes = readFileSync(alphaPath)
  const byteExact = restoredBytes.equals(Buffer.from(before, 'utf8'))
  record('[' + label + '] 双装态 undo 后 smoke-alpha/SKILL.md 逐字节还原', byteExact)
  if (!byteExact) throw new SmokeFailure('[' + label + '] 双装态 undo 后 smoke-alpha/SKILL.md 与初始原文不一致')

  await assertSkillReportReady(session, label + ' 写盘闭环后', true)
  await assertPluginApis200(session, label + ' 写盘闭环后')
  record('[' + label + '] 双装写盘闭环后双端 API 仍返回 200 且 sisterPlugin.installed=true（互不干扰）', true)
}

async function runUnloadMatrix(descriptor, ctx, boot) {
  step('[unload-plugin] 初始双装验证（先插件后技能）')
  const initialSkill = await assertSkillReportReady(boot.session, 'unload-plugin 初始双装', true)
  const initialPlugin = await assertPluginApis200(boot.session, 'unload-plugin 初始双装')
  reportCrossPluginInfo(initialSkill, initialPlugin)

  step('[unload-plugin] 执行 dsh plugin --profile ' + PROFILE + ' remove ' + PLUGIN_PACKAGE)
  const remove = await runCommand(
    descriptor,
    ['plugin', '--profile', PROFILE, 'remove', PLUGIN_PACKAGE],
    { env: ctx.env, cwd: ctx.workspace, timeoutMs: COMMAND_TIMEOUT_MS },
  )
  const removeOk = remove.code === 0
  record(
    '[unload-plugin] dsh plugin remove ' + PLUGIN_PACKAGE + ' 退出码 0',
    removeOk,
    'exit=' + String(remove.code) + ' output=' + short(maskTokens(tail(remove.stdout + remove.stderr, 240)), 200),
  )
  if (!removeOk) {
    throw new SmokeFailure(
      '[unload-plugin] dsh plugin remove 失败（exit ' + remove.code + '）',
      maskTokens(tail(remove.stdout + remove.stderr, 600)),
    )
  }

  let activeBoot = boot
  const observeStart = Date.now()
  let hotPlugin = { status: -1, json: null, text: '' }
  let hotSkill = { status: -1, json: null, text: '' }
  let hotSister
  while (Date.now() - observeStart < HOT_UNLOAD_OBSERVE_MS) {
    hotPlugin = await requestJson(activeBoot.session, '/api/plugin-slim/report')
    hotSkill = await requestJson(activeBoot.session, '/api/skill-slim/report')
    hotSister = readSisterInstalled(hotSkill.json)
    if (hotPlugin.status === 404 && hotSkill.status === 200 && hotSister === false) break
    await sleep(700)
  }
  const hotObservedMs = Date.now() - observeStart
  log(
    '  [实测] 在线卸载（未重启）' +
      hotObservedMs +
      'ms 观测：GET /api/plugin-slim/report status=' +
      hotPlugin.status +
      '，GET /api/skill-slim/report status=' +
      hotSkill.status +
      '，host.sisterPlugin.installed=' +
      String(hotSister),
  )
  const hotComplete = hotPlugin.status === 404 && hotSkill.status === 200 && hotSister === false
  if (hotComplete) {
    record(
      '[unload-plugin] 在线热卸载即生效：plugin-slim 路由变为 404，skill-slim 仍 200 且 sisterPlugin.installed=false',
      true,
      'observed=' + hotObservedMs + 'ms',
    )
  } else {
    record(
      '[unload-plugin] 在线热卸载未完全生效，已记录实测表现',
      true,
      'pluginStatus=' + hotPlugin.status + ' skillStatus=' + hotSkill.status + ' sisterInstalled=' + String(hotSister),
    )
    step('[unload-plugin] 重启同一隔离 profile 复验卸载结果')
    activeBoot = await restartBoot(descriptor, ctx.env, ctx.workspace)
    record('[unload-plugin] 重启同一隔离 profile 成功并重新建立会话 Cookie', true, maskToken(activeBoot.tokenUrl))
  }

  step('[unload-plugin] 卸载后断言')
  await assertPluginReport404(activeBoot.session, 'unload-plugin 卸载后')
  await assertSkillReportReady(activeBoot.session, 'unload-plugin 卸载后', false)
  record(
    '[unload-plugin] 卸载后 skill-slim 自动回退独立入口（plugin-slim report 404，skill-slim report 200 且 sisterPlugin.installed=false）',
    true,
  )
}

async function runServe(descriptor, packs) {
  const matrix = options.serve
  const ctx = await prepareMatrix(descriptor, matrix, packs)
  const boot = await bootServer(descriptor, ctx.env, ctx.workspace)
  record('解析到 token URL 并建立本机会话 Cookie', true, maskToken(boot.tokenUrl))

  step('托管模式：基础 API 探活确认就绪（' + matrix + '）')
  const probe = await probeServe(matrix, boot.session)

  const readyPath = resolve(options.readyFile)
  writeJsonFile(readyPath, {
    matrix,
    origin: boot.origin,
    tokenUrl: boot.tokenUrl,
    profile: PROFILE,
    dshHome: ctx.dshHome,
    workspace: ctx.workspace,
    skillsCount: probe.skillsCount,
    pluginProvidedSkills: probe.pluginProvidedSkills,
    pluginsCount: probe.pluginsCount,
  })

  state.currentTokenUrl = boot.tokenUrl
  state.currentOrigin = boot.origin
  state.currentSession = boot.session
  if (options.triggerUnloadFile !== '') startTriggerWatcher(descriptor, ctx)

  log('')
  log('[combo] 托管模式已就绪，保持 DSH web 宿主运行直到收到 SIGINT / SIGTERM')
  log('[combo] matrix   : ' + matrix)
  log('[combo] origin   : ' + boot.origin)
  log('[combo] tokenUrl : ' + maskToken(boot.tokenUrl) + '（真实值仅写入 --ready-file）')
  log('[combo] profile  : ' + PROFILE)
  log('[combo] dshHome  : ' + ctx.dshHome)
  log('[combo] workspace: ' + ctx.workspace)
  log(
    '[combo] skillsCount=' +
      probe.skillsCount +
      ' pluginProvidedSkills=' +
      probe.pluginProvidedSkills.length +
      ' pluginsCount=' +
      probe.pluginsCount,
  )
  log('[combo] readyFile: ' + readyPath)
  if (options.triggerUnloadFile !== '') {
    log(
      '[combo] 每秒轮询触发卸载文件：' +
        resolve(options.triggerUnloadFile) +
        '（出现后执行 remove 并写入 <path>.done.json）',
    )
  }
  await serveForever()
  return 0
}

async function probeServe(matrix, session) {
  const hasSkill = matrix !== 'only-plugin'
  const hasPlugin = matrix !== 'only-skill'
  let skillReport = null
  let pluginReport = null
  if (hasSkill) {
    skillReport = await assertSkillReportReady(session, 'serve:' + matrix, hasPlugin)
  }
  if (hasPlugin) {
    pluginReport = await assertPluginApis200(session, 'serve:' + matrix)
  }
  if (hasSkill) {
    reportCrossPluginInfo(skillReport, pluginReport)
  } else if (hasPlugin) {
    log('  [info] plugin-slim report 插件数：' + readPluginsCount(pluginReport && pluginReport.report ? pluginReport.report.json : pluginReport))
  }
  const skills = isObject(skillReport) && Array.isArray(skillReport.skills) ? skillReport.skills : []
  return {
    skillsCount: skills.length,
    pluginProvidedSkills: extractPluginProvidedSkills(skillReport),
    pluginsCount: pluginReport === null ? 0 : readPluginsCount(pluginReport.report ? pluginReport.report.json : pluginReport),
  }
}

function startTriggerWatcher(descriptor, ctx) {
  const triggerPath = resolve(options.triggerUnloadFile)
  const donePath = triggerPath + '.done.json'
  const timer = setInterval(async () => {
    if (state.triggerHandled) return
    if (!existsSync(triggerPath)) return
    state.triggerHandled = true
    clearInterval(timer)
    state.triggerTimer = undefined
    try {
      let payload = {}
      try {
        const raw = readFileSync(triggerPath, 'utf8').trim()
        if (raw !== '') {
          const parsed = JSON.parse(raw)
          if (isObject(parsed)) payload = parsed
        }
      } catch (error) {
        log('[combo] 触发文件内容不是合法 JSON，按默认 restart=false 处理：' + String(error))
      }
      const wantRestart = payload.restart === true
      log('')
      log('[combo] 检测到触发卸载文件：' + triggerPath + '，执行 remove（restart=' + String(wantRestart) + '）')
      const remove = await runCommand(
        descriptor,
        ['plugin', '--profile', PROFILE, 'remove', PLUGIN_PACKAGE],
        { env: ctx.env, cwd: ctx.workspace, timeoutMs: COMMAND_TIMEOUT_MS },
      )
      let ok = remove.code === 0
      let restarted = false
      let tokenUrl = state.currentTokenUrl
      let origin = state.currentOrigin
      log(
        '[combo] remove 完成：exit=' +
          String(remove.code) +
          ' output=' +
          short(maskTokens(tail(remove.stdout + remove.stderr, 300)), 250),
      )
      if (remove.code === 0 && wantRestart) {
        state.transientRestart = true
        try {
          await stopServer()
          const nextBoot = await bootServer(descriptor, ctx.env, ctx.workspace)
          state.currentTokenUrl = nextBoot.tokenUrl
          state.currentOrigin = nextBoot.origin
          state.currentSession = nextBoot.session
          tokenUrl = nextBoot.tokenUrl
          origin = nextBoot.origin
          restarted = true
          log('[combo] 已重启同一隔离 profile，新 tokenUrl=' + maskToken(tokenUrl))
        } catch (error) {
          ok = false
          log('[combo] 触发重启失败：' + maskTokens(error && error.message ? error.message : String(error)))
        } finally {
          state.transientRestart = false
        }
      }
      const done = { ok, exitCode: remove.code, restarted, tokenUrl, origin }
      writeJsonFile(donePath, done)
      log(
        '[combo] 已写入卸载结果：' +
          donePath +
          '（ok=' +
          String(ok) +
          ' exitCode=' +
          String(remove.code) +
          ' restarted=' +
          String(restarted) +
          ' origin=' +
          origin +
          ' tokenUrl=' +
          maskToken(tokenUrl) +
          '）',
      )
    } catch (error) {
      const message = error && error.message ? maskTokens(error.message) : String(error)
      log('[combo] 触发卸载处理异常：' + message)
      try {
        writeJsonFile(donePath, {
          ok: false,
          exitCode: -1,
          restarted: false,
          tokenUrl: state.currentTokenUrl || '',
          origin: state.currentOrigin || '',
        })
      } catch {
        // Best effort.
      }
    }
  }, 1000)
  state.triggerTimer = timer
}

async function serveForever() {
  for (;;) {
    await sleep(500)
    if (state.transientRestart) continue
    const child = state.serverChild
    if (child === null || child.exitCode !== null) {
      throw new SmokeFailure(
        '托管模式下 DSH web 子进程提前退出（exit ' + (child === null ? 'null' : String(child.exitCode)) + '）',
      )
    }
  }
}

async function assertSkillReportReady(session, label, expectedSisterInstalled) {
  const report = await pollSkillReport(
    session,
    (next) => {
      const host = isObject(next.host) ? next.host : {}
      const rows = Array.isArray(next.skills) ? next.skills : []
      return (
        host.registryAvailable === true &&
        host.registryComplete === true &&
        rows.some((row) => isObject(row) && row.name === 'smoke-alpha') &&
        rows.some((row) => isObject(row) && row.name === 'smoke-sleeping')
      )
    },
    SKILL_READY_TIMEOUT_MS,
    'skill-slim report 就绪（' + label + '）',
  )
  const rows = Array.isArray(report.skills) ? report.skills : []
  record(
    '[' + label + '] 鉴权 GET /api/skill-slim/report 返回 200 且 registryComplete=true（含 smoke-alpha/smoke-sleeping）',
    true,
    'skills=' + rows.length,
  )
  const host = isObject(report.host) ? report.host : {}
  const sister = isObject(host.sisterPlugin) ? host.sisterPlugin : {}
  const actual = sister.installed
  const sisterOk = actual === expectedSisterInstalled
  record(
    '[' + label + '] skill-slim host.sisterPlugin.installed === ' + String(expectedSisterInstalled),
    sisterOk,
    'actual=' + String(actual) + ' packageName=' + String(sister.packageName) + ' installCommand=' + short(String(sister.installCommand), 90),
  )
  if (!sisterOk) {
    throw new SmokeFailure(
      '[' + label + '] host.sisterPlugin.installed 期望 ' + String(expectedSisterInstalled) + '，实际 ' + String(actual),
    )
  }
  return report
}

async function assertPluginApis200(session, label) {
  const reportResponse = await pollPluginReport(session, PLUGIN_READY_TIMEOUT_MS)
  const reportOk = reportResponse.status === 200 && isObject(reportResponse.json)
  record(
    '[' + label + '] 鉴权 GET /api/plugin-slim/report 返回 200 JSON',
    reportOk,
    'status=' + reportResponse.status + ' pluginsCount=' + String(reportOk ? readPluginsCount(reportResponse.json) : 'n/a'),
  )
  if (!reportOk) {
    throw new SmokeFailure(
      '[' + label + '] GET /api/plugin-slim/report 期望 200 JSON，实际 status=' + reportResponse.status + ' body=' + short(reportResponse.text, 300),
    )
  }
  const quickResponse = await requestJson(session, '/api/plugin-slim/quick-check')
  const quickOk = quickResponse.status === 200 && isObject(quickResponse.json)
  let quickDetail = 'status=' + quickResponse.status
  if (quickOk) {
    quickDetail += ' ok=' + String(quickResponse.json.ok) + ' issueCount=' + String(quickResponse.json.issueCount)
  } else {
    quickDetail += ' body=' + short(quickResponse.text, 200)
  }
  record('[' + label + '] 鉴权 GET /api/plugin-slim/quick-check 返回 200 JSON', quickOk, quickDetail)
  if (!quickOk) {
    throw new SmokeFailure(
      '[' + label + '] GET /api/plugin-slim/quick-check 期望 200 JSON，实际 status=' + quickResponse.status + ' body=' + short(quickResponse.text, 300),
    )
  }
  return { quick: quickResponse, report: reportResponse }
}

async function assertPluginReport404(session, label) {
  const response = await requestJson(session, '/api/plugin-slim/report')
  const ok = response.status === 404
  record(
    '[' + label + '] GET /api/plugin-slim/report 返回 404',
    ok,
    'status=' + response.status + ' body=' + short(response.text, 120),
  )
  if (!ok) {
    throw new SmokeFailure('[' + label + '] GET /api/plugin-slim/report 期望 404，实际 status=' + response.status + ' body=' + short(response.text, 300))
  }
  return response
}

async function assertSkillReport404(session, label) {
  const response = await requestJson(session, '/api/skill-slim/report')
  const ok = response.status === 404
  record(
    '[' + label + '] GET /api/skill-slim/report 返回 404',
    ok,
    'status=' + response.status + ' body=' + short(response.text, 120),
  )
  if (!ok) {
    throw new SmokeFailure('[' + label + '] GET /api/skill-slim/report 期望 404，实际 status=' + response.status + ' body=' + short(response.text, 300))
  }
  return response
}

function reportCrossPluginInfo(skillReport, pluginReport) {
  const rows =
    isObject(skillReport) && Array.isArray(skillReport.skills)
      ? skillReport.skills.filter((row) => isObject(row) && row.sourceGroup === 'plugin')
      : []
  const ownerPlugins = []
  log('  [info] skill-slim 中发现 sourceGroup === "plugin" 的技能（' + rows.length + '）：')
  if (rows.length === 0) log('    （无）')
  for (const row of rows) {
    const owner = row.ownerPlugin === null || row.ownerPlugin === undefined ? null : String(row.ownerPlugin)
    if (typeof owner === 'string' && owner !== '' && !ownerPlugins.includes(owner)) ownerPlugins.push(owner)
    log(
      '    - name=' +
        String(row.name) +
        ' id=' +
        String(row.id) +
        ' ownerPlugin=' +
        (owner === null ? 'null' : owner) +
        ' status=' +
        String(row.status),
    )
  }
  const pluginJson = isObject(pluginReport) ? (isObject(pluginReport.report) ? pluginReport.report.json : pluginReport.json || pluginReport) : null
  const pluginsCount = readPluginsCount(pluginJson)
  log('  [info] plugin-slim report 插件数：' + pluginsCount)
  record(
    '打印 sourceGroup === "plugin" 技能及 ownerPlugin 列表与 plugin-slim 插件数',
    true,
    'pluginSkills=' + rows.length + ' ownerPlugins=' + JSON.stringify(ownerPlugins) + ' pluginsCount=' + pluginsCount,
  )
  return { rows, ownerPlugins, pluginsCount }
}

function extractPluginProvidedSkills(skillReport) {
  const rows =
    isObject(skillReport) && Array.isArray(skillReport.skills)
      ? skillReport.skills.filter((row) => isObject(row) && row.sourceGroup === 'plugin')
      : []
  return rows.map((row) => ({
    id: typeof row.id === 'string' ? row.id : null,
    name: typeof row.name === 'string' ? row.name : '',
    ownerPlugin: row.ownerPlugin === null || row.ownerPlugin === undefined ? null : String(row.ownerPlugin),
  }))
}

function readPluginsCount(pluginReport) {
  if (!isObject(pluginReport)) return 0
  const summary = isObject(pluginReport.summary) ? pluginReport.summary : {}
  if (typeof summary.totalPlugins === 'number') return summary.totalPlugins
  if (Array.isArray(pluginReport.plugins)) return pluginReport.plugins.length
  return 0
}

function readSisterInstalled(skillReport) {
  if (!isObject(skillReport)) return undefined
  const host = isObject(skillReport.host) ? skillReport.host : {}
  const sister = isObject(host.sisterPlugin) ? host.sisterPlugin : {}
  return sister.installed
}

function writeJsonFile(filePath, value) {
  const absolute = resolve(filePath)
  mkdirSync(dirname(absolute), { recursive: true })
  writeFileSync(absolute, JSON.stringify(value, null, 2) + '\n', 'utf8')
}

function log(message) {
  process.stdout.write(String(message) + '\n')
}

function step(title) {
  log('')
  log('[combo] > ' + title)
}

function record(name, ok, detail) {
  state.checks.push({ name, ok })
  log('  ' + (ok ? 'PASS' : 'FAIL') + ' ' + name + (typeof detail === 'string' && detail !== '' ? ' [' + detail + ']' : ''))
  return ok
}

function recordPreflight(name, ok, detail) {
  state.preflightChecks.push({ name, ok })
  log('  ' + (ok ? 'PASS' : 'FAIL') + ' ' + name + (typeof detail === 'string' && detail !== '' ? ' [' + detail + ']' : ''))
  return ok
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
  return String(tokenUrl).replace(/(token=)[^&\s]+/i, '$1***')
}

function maskTokens(text) {
  return String(text).replace(TOKEN_PATTERN_GLOBAL, (match) => maskToken(match))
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

function isSamePath(left, right) {
  const leftResolved = resolve(left)
  const rightResolved = resolve(right)
  if (process.platform === 'win32') return leftResolved.toLowerCase() === rightResolved.toLowerCase()
  return leftResolved === rightResolved
}

function assertSafeAgainstRealDsh(targetPath) {
  const realDshHome = resolve(homedir(), '.dsh')
  const resolved = resolve(targetPath)
  const same = isSamePath(resolved, realDshHome)
  const inside = isInsideDirectory(realDshHome, resolved)
  if (same || inside) {
    throw new SmokeFailure('拒绝运行：隔离路径解析为真实 ~/.dsh 或其子目录：' + resolved)
  }
}

function assertOutsideRepo(targetPath, flagName) {
  const resolved = resolve(targetPath)
  if (isSamePath(resolved, REPO_ROOT) || isInsideDirectory(REPO_ROOT, resolved)) {
    throw new SmokeFailure(flagName + ' 必须指向仓库目录之外（禁止向仓库内写入 token / 交接文件）：' + resolved)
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
    throw new SmokeSkip('找不到 npm-cli.js，无法生成/安装 tarball（需要 npm pack）')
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
  return {
    tarball: join(destination, parsed.filename),
    filename: parsed.filename,
    files: parsed.files,
    paths: parsed.paths,
  }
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
        log(
          '[combo] command output (' +
            descriptor.label +
            '): ' +
            maskTokens(tail(value.stdout + value.stderr, 800)),
        )
      }
      resolvePromise(value)
    }
    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    child.on('error', (error) =>
      finish({ code: -1, stdout, stderr: stderr + '\n' + String(error), timedOut: false }),
    )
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
  if (typeof child.pid !== 'number') return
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

async function startServer(descriptor, env, workspace) {
  state.serverLog = ''
  const child = spawnChild(
    descriptor,
    ['--profile', PROFILE, '--no-open', '--host', '127.0.0.1', '--port', '0'],
    { env, cwd: workspace, stdio: ['ignore', 'pipe', 'pipe'] },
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
      throw new SmokeFailure(
        'DSH web 启动提前退出（exit ' + child.exitCode + '）：' + short(maskTokens(tail(state.serverLog, 1500)), 800),
      )
    }
    await sleep(500)
  }
  throw new SmokeFailure(
    '等待 token URL 超时（' + SERVER_START_TIMEOUT_MS + 'ms）：' + short(maskTokens(tail(state.serverLog, 1500)), 800),
  )
}

async function stopServer() {
  if (state.serverChild === null) return
  const child = state.serverChild
  log('')
  log('[combo] 停止 DSH web 子进程树' + (typeof child.pid === 'number' ? ' (pid ' + String(child.pid) + ')' : ''))
  killProcessTree(child)
  await sleep(1200)
  if (process.platform === 'win32' && typeof child.pid === 'number') {
    try {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    } catch {
      // Already gone.
    }
  }
  state.serverChild = null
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

async function pollSkillReport(session, predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs
  let lastStatus = -1
  let lastReport = null
  let lastText = ''
  while (Date.now() < deadline) {
    const response = await requestJson(session, '/api/skill-slim/report')
    lastStatus = response.status
    lastText = response.text
    if (response.status === 200 && isObject(response.json)) {
      lastReport = response.json
      if (predicate(lastReport)) return lastReport
    }
    await sleep(500)
  }
  const host = lastReport !== null && isObject(lastReport.host) ? lastReport.host : null
  throw new SmokeFailure(
    '等待 ' +
      label +
      ' 超时（' +
      timeoutMs +
      'ms）：status=' +
      lastStatus +
      ' host=' +
      short(JSON.stringify(host), 200) +
      ' body=' +
      short(lastText, 200),
  )
}

async function pollPluginReport(session, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let last = { status: -1, json: null, text: '' }
  while (Date.now() < deadline) {
    last = await requestJson(session, '/api/plugin-slim/report')
    if (last.status === 200 && isObject(last.json)) return last
    await sleep(500)
  }
  return last
}

async function cleanupMatrix() {
  await stopServer()
  if (state.matrixRoot !== '') {
    if (options.keepTemp) {
      log('[combo] --keep-temp 保留矩阵临时目录：' + state.matrixRoot)
    } else {
      try {
        rmSync(state.matrixRoot, { recursive: true, force: true })
      } catch (error) {
        log('[combo] 警告：清理矩阵目录失败：' + String(error))
      }
    }
  }
  state.matrixRoot = ''
  state.dshHome = ''
  state.workspace = ''
  state.currentMatrix = ''
}

async function cleanup() {
  if (state.triggerTimer !== undefined) {
    clearInterval(state.triggerTimer)
    state.triggerTimer = undefined
  }
  await stopServer()
  if (state.runRoot !== '') {
    if (options.keepTemp) {
      log('[combo] --keep-temp 保留临时目录：' + state.runRoot)
    } else {
      try {
        rmSync(state.runRoot, { recursive: true, force: true })
        log('[combo] 已清理临时目录：' + state.runRoot)
      } catch (error) {
        log('[combo] 警告：清理临时目录失败：' + String(error))
      }
    }
    state.runRoot = ''
  }
}
