#!/usr/bin/env node
'use strict'
/**
 * 轻装 · 技能 (Skill Slim) backend verification entry.
 *
 * Usage:
 *   node scripts/verify.cjs                 # syntax + banned-pattern scan + unit tests
 *   node scripts/verify.cjs --syntax-only   # syntax + banned-pattern scan only
 *   node scripts/verify.cjs --coverage      # tests with Node's experimental coverage
 *   node scripts/verify.cjs --no-tests      # alias for --syntax-only
 *
 * Checks:
 * 1. `node --check` over every real source file (lib/*.js, scripts/*.cjs,
 *    test/*.test.js, client.js once Track B has delivered it);
 * 2. banned-pattern scan over the shipped backend and client sources: no Agent
 *    tool SDK, no window.confirm / eval / new Function /
 *    innerHTML, no child_process, no external URL request. Only the hard-coded
 *    single-repo GitHub API constant line in lib/routes.js and the repository
 *    homepage link literal in client.js are whitelisted; external fetch() calls
 *    are never whitelisted. scripts/verify.cjs itself is skipped because it
 *    necessarily contains those needle strings;
 * 3. `node --test test/*.test.js`.
 *
 * No dependency is installed and no network request is made.
 */
const { existsSync, readdirSync, readFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { spawnSync } = require('node:child_process')

const ROOT = resolve(__dirname, '..')
const ARGS = process.argv.slice(2)
const SYNTAX_ONLY = ARGS.includes('--syntax-only') || ARGS.includes('--no-tests')
const COVERAGE = ARGS.includes('--coverage')

/** List regular files directly inside `relativeDir` matching `predicate`. */
function listFiles(relativeDir, predicate) {
  const absoluteDir = join(ROOT, relativeDir)
  if (!existsSync(absoluteDir)) return []
  return readdirSync(absoluteDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && predicate(entry.name))
    .map((entry) => join(relativeDir, entry.name))
    .sort()
}

/** Every real source file this repository ships or verifies. */
function collectSources() {
  const visible = (name) => !name.startsWith('.')
  const files = [
    ...listFiles('lib', (name) => visible(name) && /\.(?:js|mjs|cjs)$/.test(name)),
    ...listFiles('scripts', (name) => visible(name) && /\.(?:js|mjs|cjs)$/.test(name)),
    ...listFiles('test', (name) => visible(name) && /\.test\.(?:js|mjs|cjs)$/.test(name)),
  ]
  if (existsSync(join(ROOT, 'client.js'))) files.push('client.js')
  return files
}

/** Unit-test files only. */
function collectTests() {
  return listFiles('test', (name) => !name.startsWith('.') && /\.test\.(?:js|mjs|cjs)$/.test(name))
}

/** Files scanned for banned patterns (the scanner itself is excluded). */
function collectBannedScanSources() {
  // Only shipped runtime code: lib/*.js and client.js. Development-only helper
  // scripts are syntax-checked but may legitimately mention a loopback URL.
  const files = listFiles('lib', (name) => /\.(?:js|mjs|cjs)$/.test(name))
  if (existsSync(join(ROOT, 'client.js'))) files.push('client.js')
  return files
}

/** Run `node --check` on one file. */
function checkSyntax(relativeFile) {
  const result = spawnSync(process.execPath, ['--check', join(ROOT, relativeFile)], { encoding: 'utf8' })
  return {
    ok: result.status === 0,
    output: [result.stdout, result.stderr].filter((text) => typeof text === 'string' && text.trim() !== '').join('\n').trim(),
  }
}

/** Allowed manifest capabilities whitelist (enforced against package.json). */
const ALLOWED_CAPABILITIES = new Set(['fs:read', 'fs:write', 'network:ingress', 'sessions:read'])

/**
 * Precise anchored external-URL whitelist for the read-only GitHub star counter:
 * - lib/routes.js: only the exact single-repo GitHub API constant declaration line;
 * - client.js: only the exact repository homepage link constant declaration line.
 * Each file may match at most once, and external fetch('http...') / split-URL
 * concatenation are never whitelisted.
 */
const WHITELISTED_ROUTES_API_LINE = "const GITHUB_STARS_API_URL = 'https://api.github.com/repos/' + GITHUB_REPO_SLUG"
const WHITELISTED_ROUTES_SLUG_LINE = "export const GITHUB_REPO_SLUG = 'fanyingnie2163663/dsh-skill-slim'"
const WHITELISTED_CLIENT_REPO_LINES = new Set([
  "var REPO_URL = 'https://github.com/fanyingnie2163663/dsh-skill-slim'",
  'var REPO_URL = "https://github.com/fanyingnie2163663/dsh-skill-slim"',
])

function isWhitelistedExternalUrlLine(relativeFile, line) {
  const trimmed = typeof line === 'string' ? line.trim() : ''
  const file = String(relativeFile || '').replaceAll(String.fromCharCode(92), '/')
  if (file === 'lib/routes.js') return trimmed === WHITELISTED_ROUTES_API_LINE
  if (file === 'client.js') return WHITELISTED_CLIENT_REPO_LINES.has(trimmed)
  return false
}

/** Banned patterns. Each name is reported with file and line. */
const BANNED_PATTERNS = [
  { name: '@deepseek-ai/dsh-tools', pattern: /@deepseek-ai\/dsh-tools/ },
  { name: '@deepseek-ai/schemastery', pattern: /@deepseek-ai\/schemastery/ },
  { name: 'zod import', pattern: /(?:from\s*|require\s*\(\s*)['"]zod['"]/ },
  { name: 'typert', pattern: /\btypert\b/ },
  { name: 'window.confirm', pattern: /window\.confirm\s*\(/ },
  { name: 'eval(', pattern: /\beval\s*\(/ },
  { name: 'new Function', pattern: /\bnew\s+Function\b/ },
  { name: 'innerHTML', pattern: /\binnerHTML\b/ },
  { name: 'dangerouslySetInnerHTML', pattern: /dangerouslySetInnerHTML/ },
  { name: 'child_process', pattern: /\bchild_process\b/ },
  // Loopback URLs are local wiring, not external network access; any other
  // absolute http(s) URL is banned from the shipped backend / client.
  {
    name: 'external URL',
    pattern: /https:\/\/|http:\/\/(?!localhost(?=[:\/'"`\s]|$)|127\.0\.0\.1(?=[:\/'"`\s]|$)|\[::1\](?=[:\/'"`\s]|$))/,
  },
  { name: 'split external URL', pattern: /['"]https?:['"]\s*\+/ },
  { name: 'external fetch', pattern: /fetch\s*\(\s*['"`]https?:/ },
]

/** Scan one file for banned patterns; returns [{name,line,text}]. */
function scanBanned(relativeFile) {
  let content
  try {
    content = readFileSync(join(ROOT, relativeFile), 'utf8')
  } catch (error) {
    return [{ name: 'READ_FAILED', line: 0, text: String(error && error.message ? error.message : error) }]
  }
  const hits = []
  const lines = content.split(/\r?\n/)
  const fileNorm = String(relativeFile || '').replaceAll(String.fromCharCode(92), '/')
  let whitelistedExternalCount = 0
  for (const banned of BANNED_PATTERNS) {
    for (let index = 0; index < lines.length; index += 1) {
      if (!banned.pattern.test(lines[index])) continue
      if (banned.name === 'external URL' && isWhitelistedExternalUrlLine(relativeFile, lines[index])) {
        whitelistedExternalCount += 1
        if (whitelistedExternalCount <= 1) continue
      }
      hits.push({ name: banned.name, line: index + 1, text: lines[index].trim().slice(0, 160) })
    }
  }
  if (fileNorm === 'lib/routes.js' && whitelistedExternalCount > 0) {
    const hasExactSlug = lines.some((line) => line.trim() === WHITELISTED_ROUTES_SLUG_LINE)
    if (!hasExactSlug) {
      hits.push({ name: 'GITHUB_REPO_SLUG pin', line: 0, text: 'missing exact GITHUB_REPO_SLUG single-repo pin' })
    }
  }
  return hits
}

/** Validate package.json dsh.capabilities against the strict allowlist. */
function checkManifestCapabilities() {
  let pkg
  try {
    pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  } catch (error) {
    return ['读取 package.json 失败：' + String(error && error.message ? error.message : error)]
  }
  const caps = pkg && pkg.dsh && pkg.dsh.capabilities
  if (!Array.isArray(caps)) return ['package.json 缺少 dsh.capabilities 数组']
  const errors = []
  const seen = new Set()
  for (const cap of caps) {
    if (typeof cap !== 'string' || !ALLOWED_CAPABILITIES.has(cap)) {
      errors.push('未授权 capability：' + String(cap))
      continue
    }
    if (seen.has(cap)) errors.push('重复 capability：' + cap)
    seen.add(cap)
  }
  return errors
}

function main() {
  console.log('[skill-slim] 语法检查（node --check）')

  const sources = collectSources()
  if (sources.length === 0) {
    console.error('[skill-slim] 未找到任何源码文件，请检查项目结构。')
    process.exit(1)
  }
  let syntaxFailures = 0
  for (const file of sources) {
    const result = checkSyntax(file)
    if (result.ok) {
      console.log('  ✔ ' + file)
    } else {
      syntaxFailures += 1
      console.error('  ✖ ' + file)
      if (result.output !== '') console.error(result.output.replace(/^/gm, '    '))
    }
  }
  if (!existsSync(join(ROOT, 'client.js'))) {
    console.log('[skill-slim] 提示：client.js 尚未由 Track B 交付，已跳过前端语法检查；后端单测不受影响。')
  }
  if (syntaxFailures > 0) {
    console.error('[skill-slim] 语法检查失败：' + syntaxFailures + ' 个文件未通过。')
    process.exit(1)
  }
  console.log('[skill-slim] 语法检查通过：' + sources.length + ' 个文件。')

  console.log('[skill-slim] 禁用模式扫描（0 Agent 工具 / 不读聊天正文 / 不联网 / 无 eval）')
  const scanned = collectBannedScanSources()
  let bannedFailures = 0
  for (const file of scanned) {
    const hits = scanBanned(file)
    if (hits.length === 0) {
      console.log('  ✔ ' + file)
      continue
    }
    bannedFailures += hits.length
    for (const hit of hits) {
      console.error('  ✖ ' + file + ':' + hit.line + ' [' + hit.name + '] ' + hit.text)
    }
  }
  if (bannedFailures > 0) {
    console.error('[skill-slim] 禁用模式扫描失败：' + bannedFailures + ' 处命中。')
    process.exit(1)
  }
  console.log('[skill-slim] 禁用模式扫描通过：' + scanned.length + ' 个文件，0 命中。')

  console.log('[skill-slim] manifest capability 白名单校验')
  const capErrors = checkManifestCapabilities()
  if (capErrors.length > 0) {
    for (const msg of capErrors) console.error('  ✖ ' + msg)
    console.error('[skill-slim] capability 白名单校验失败：' + capErrors.length + ' 项异常。')
    process.exit(1)
  }
  console.log('[skill-slim] capability 白名单校验通过：仅含允许集合 [' + [...ALLOWED_CAPABILITIES].join(', ') + ']。')

  if (SYNTAX_ONLY) {
    console.log('[skill-slim] --syntax-only：跳过单元测试。')
    return
  }

  const tests = collectTests()
  if (tests.length === 0) {
    console.error('[skill-slim] 未找到 test/*.test.js，无法执行单元测试。')
    process.exit(1)
  }
  console.log('[skill-slim] 单元测试（node --test' + (COVERAGE ? ' --experimental-test-coverage' : '') + '）：' + tests.length + ' 个测试文件')
  const testArgs = ['--test']
  if (COVERAGE) testArgs.push('--experimental-test-coverage')
  for (const file of tests) testArgs.push(join(ROOT, file))
  const result = spawnSync(process.execPath, testArgs, { cwd: ROOT, stdio: 'inherit' })
  if (result.error) {
    console.error('[skill-slim] 启动单元测试失败：' + String(result.error.message || result.error))
    process.exit(1)
  }
  if (result.status !== 0) {
    console.error('[skill-slim] 单元测试失败（exit code ' + String(result.status) + '）。')
    process.exit(result.status === null ? 1 : result.status)
  }
  console.log('[skill-slim] 单元测试全部通过。')
}

main()
