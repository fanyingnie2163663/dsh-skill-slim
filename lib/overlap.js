/**
 * Static trigger / description overlap detection for resident skills.
 *
 * Pure deterministic functions, zero disk/network I/O, zero dynamic RegExp
 * construction and no nested quantifiers. Only effective resident skills
 * (status resident/readonly, not shadowed, modelInvocable !== false) take part;
 * only catalogDescription + whenToUse + non-fallback triggerHints are read
 * (never the SKILL.md body, never the skill name alone).
 *
 * @module dsh-skill-slim/overlap
 */

import { TRIGGER_CLAUSE_PATTERN } from './analyzer.js'

export const MAX_OVERLAP_SKILLS = 400
export const MAX_CORPUS_CHARS = 1200
export const MAX_CANDIDATE_PAIRS = 5000

const MAX_GROUP_MEMBERS = 8
const MAX_POSTING_LIST = 120
const MAX_MATCHED_FEATURES = 8
const MAX_SKILL_FEATURES = 180
const MIN_CJK_FEATURE_QUOTA = 60
const L1_JACCARD_MIN = 0.45
const L1_MIN_SHARED = 3
const L3_COSINE_MIN = 0.36
const L3_MIN_SHARED = 3

const MANUAL_HINT_PATTERN = /^\s*手动输入\s*\//
const LATIN_WORD_PATTERN = /[a-z0-9]+/g
const CJK_RUN_PATTERN = /[\u4e00-\u9fff]+/g
const CJK_CHAR_PATTERN = /[\u4e00-\u9fff]/
const ASCII_FEATURE_PATTERN = /^[a-z0-9]+$/

const EN_STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'while', 'for', 'to', 'of', 'in', 'on',
  'at', 'by', 'with', 'from', 'into', 'about', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'this',
  'that', 'these', 'those', 'it', 'its', 'you', 'your', 'yours', 'user', 'users', 'asks', 'ask', 'asked', 'help',
  'helps', 'use', 'used', 'uses', 'using', 'useful', 'skill', 'skills', 'trigger', 'triggers', 'triggered',
  'invoked', 'invoke', 'can', 'could', 'may', 'might', 'should', 'would', 'will', 'need', 'needs', 'needed',
  'want', 'wants', 'helping', 'via', 'per', 'each', 'any', 'all', 'both', 'also', 'not', 'no', 'yes', 'do', 'does',
  'doing', 'done', 'have', 'has', 'had', 'make', 'makes', 'making', 'how', 'what', 'which', 'who', 'where', 'why',
  'they', 'them', 'their', 'we', 'our', 'he', 'she', 'his', 'her', 'i', 'my', 'me', 'some', 'more', 'most',
])

const L1_ZH_STOPWORDS = new Set([
  '用于', '需要', '使用', '处理', '帮我', '技能', '适用', '適用', '适合', '触发', '唤起', '用户', '一个',
  '可以', '进行', '相关', '这个', '什么', '以及', '或者', '如果', '通过', '时候', '场景', '当你',
  '你在', '你的', '您的', '想要', '希望', '来做', '来做某', '一种', '各类', '各种',
])

const L3_GENERIC_STOPWORDS = new Set([
  'skill', 'skills', 'plugin', 'plugins', 'tool', 'tools', 'agent', 'agents', 'workflow', 'workflows', 'task',
  'tasks', 'file', 'files', 'code', 'markdown', 'prompt', 'prompts', 'content', 'information', 'info', 'data',
  'document', 'documents', 'support', 'supported', 'auto', 'automatic', 'automatically', 'generate', 'generated',
  'generation', 'help', 'toolkit', 'utility', 'utils', 'system', 'module', 'package', 'feature', 'features',
])

const L3_ZH_STOPWORDS = new Set([
  '技能', '插件', '工具', '帮助', '支持', '自动', '生成', '文档', '内容', '信息', '文件', '任务', '用户',
  '用于', '使用', '需要', '可以', '通过', '进行', '相关', '以及', '或者', '功能', '提供', '一个', '这个',
  '什么', '时候', '场景', '如果', '适合', '适用', '触发', '调用', '执行', '处理', '操作', '工作', '完成',
  '基于', '针对', '实现', '获取', '管理', '数据',
])

const BIGRAM_BOUNDARY_STOP_CHARS = new Set([
  '的', '了', '是', '在', '和', '与', '或', '及', '把', '被', '请', '你', '您', '我', '它', '这', '那', '吗', '于',
])

const COMMON_TECH_TERMS = [
  '组件库', '代码审查', '代码评审', '代码重构', '单元测试', '集成测试', '测试驱动', '端到端测试', '回归测试', '错误排查',
  '性能优化', '日志分析', '前端组件', '页面布局', '视觉设计', '交互设计', '设计系统', '响应式布局', '网页设计',
  '流程图', '思维导图', '架构图', '时序图', '演示文稿', '幻灯片', '数据库', '数据建模', '数据库迁移', '查询优化',
  '网页抓取', '网页截图', '浏览器自动化', '表单填写', '联网搜索', '网络搜索', '深度调研', '资料检索', '知识库检索',
  '插件开发', '技能开发', '技能打包', '插件打包', '需求分析', '架构设计', '头脑风暴', '任务拆解', '接口文档',
  '数据可视化', '图表制作', '文档导出', '表格处理', '演示设计', '合并请求', '分支管理', '提交规范', '持续集成',
]

const ASCII_SHORT_ALLOWLIST = new Set(['ui', 'ux', 'pr'])

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function residentTokensOf(row) {
  const footprint = isRecord(row?.footprint) ? row.footprint : null
  const value = footprint && typeof footprint.residentTokens === 'number' ? footprint.residentTokens : row?.residentTokens
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

function isEffectiveResident(row) {
  if (!isRecord(row)) return false
  if (row.status !== 'resident' && row.status !== 'readonly') return false
  return row.shadowed !== true && row.modelInvocable !== false
}

function stemEnglish(word) {
  if (word.length <= 3) return word
  if (word.endsWith('ies') && word.length > 4) return word.slice(0, -3) + 'y'
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3)
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2)
  if (word.endsWith('es') && word.length > 4 && !word.endsWith('ss')) return word.slice(0, -2)
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) return word.slice(0, -1)
  return word
}

function cleanEnglishToken(word, genericStopwords) {
  const stemmed = stemEnglish(word)
  if (EN_STOPWORDS.has(word) || EN_STOPWORDS.has(stemmed)) return ''
  if (genericStopwords && L3_GENERIC_STOPWORDS.has(word)) return ''
  if (genericStopwords && L3_GENERIC_STOPWORDS.has(stemmed)) return ''
  if (stemmed.length < 3 && !ASCII_SHORT_ALLOWLIST.has(stemmed)) return ''
  return stemmed
}

/** Extract CJK runs with simple char classification (no user RegExp). */
function cjkRunsOf(text) {
  return text.match(CJK_RUN_PATTERN) ?? []
}

function latinWordsOf(text) {
  return text.toLowerCase().match(LATIN_WORD_PATTERN) ?? []
}

function pushBigrams(run, out, stopwords, termFreq) {
  for (let index = 0; index < run.length - 1; index += 1) {
    const left = run[index]
    const right = run[index + 1]
    if (BIGRAM_BOUNDARY_STOP_CHARS.has(left) || BIGRAM_BOUNDARY_STOP_CHARS.has(right)) continue
    const bigram = left + right
    if (stopwords.has(bigram)) continue
    out.add(bigram)
    if (termFreq) termFreq.set(bigram, (termFreq.get(bigram) ?? 0) + 1)
  }
}

/** Layer 1 trigger feature set: stems + clean CJK bigrams from trigger clauses. */
function triggerFeaturesOf(text) {
  const features = new Set()
  for (const word of latinWordsOf(text)) {
    const token = cleanEnglishToken(word, false)
    if (token !== '') features.add(token)
  }
  for (const run of cjkRunsOf(text)) {
    pushBigrams(run, features, L1_ZH_STOPWORDS)
  }
  for (const term of COMMON_TECH_TERMS) {
    if (text.includes(term)) features.add(term)
  }
  return features
}

function splitCleanCjkSubRuns(run) {
  const segments = []
  let current = ''
  for (let index = 0; index < run.length; index += 1) {
    const ch = run[index]
    if (BIGRAM_BOUNDARY_STOP_CHARS.has(ch)) {
      if (current.length >= 2) segments.push(current)
      current = ''
    } else {
      current += ch
    }
  }
  if (current.length >= 2) segments.push(current)
  return segments
}

/** Uncapped Layer 3 semantic features plus term frequencies and per-subrun CJK spans. */
function rawSemanticFeaturesOf(text) {
  const features = new Set()
  const termFreq = new Map()
  for (const word of latinWordsOf(text)) {
    const token = cleanEnglishToken(word, true)
    if (token !== '') {
      features.add(token)
      termFreq.set(token, (termFreq.get(token) ?? 0) + 1)
    }
  }
  const runSpans = []
  for (const run of cjkRunsOf(text)) {
    for (const segment of splitCleanCjkSubRuns(run)) {
      const bigrams = []
      for (let index = 0; index < segment.length - 1; index += 1) {
        const bigram = segment[index] + segment[index + 1]
        if (L3_ZH_STOPWORDS.has(bigram)) continue
        features.add(bigram)
        termFreq.set(bigram, (termFreq.get(bigram) ?? 0) + 1)
        bigrams.push({ bigram, pos: index })
      }
      if (bigrams.length > 0) runSpans.push(bigrams)
    }
  }
  for (const term of COMMON_TECH_TERMS) {
    if (text.includes(term)) {
      features.add(term)
      termFreq.set(term, (termFreq.get(term) ?? 0) + 1)
    }
  }
  return { features, termFreq, runSpans }
}

/**
 * Cap a skill's semantic features by corpus IDF (high discrimination first),
 * then term frequency, with a reserved CJK quota and codepoint tie-break so
 * >180 English words never crowd out core Chinese features.
 */
function selectCappedFeatures(features, termFreq, df, totalDocs) {
  if (features.size <= MAX_SKILL_FEATURES) return new Set(features)
  const idfOf = (feature) => {
    if (df instanceof Map && totalDocs > 0) {
      return Math.log((totalDocs + 1) / ((df.get(feature) ?? 0) + 1)) + 1
    }
    return 1
  }
  const ranked = [...features].sort((left, right) => {
    const idfDiff = idfOf(right) - idfOf(left)
    if (idfDiff !== 0) return idfDiff
    const tfDiff = (termFreq.get(right) ?? 0) - (termFreq.get(left) ?? 0)
    if (tfDiff !== 0) return tfDiff
    return left < right ? -1 : left > right ? 1 : 0
  })
  const cjkQuota = Math.min(MIN_CJK_FEATURE_QUOTA, MAX_SKILL_FEATURES)
  const picked = new Set()
  for (const feature of ranked) {
    if (picked.size >= cjkQuota) break
    if (CJK_CHAR_PATTERN.test(feature)) picked.add(feature)
  }
  for (const feature of ranked) {
    if (picked.size >= MAX_SKILL_FEATURES) break
    picked.add(feature)
  }
  return new Set(ranked.filter((feature) => picked.has(feature)))
}

/** Layer 3 semantic feature set with heavier generic stopword filtering. */
export function semanticFeaturesOf(text, df = null, totalDocs = 0) {
  const raw = rawSemanticFeaturesOf(textOf(text))
  return selectCappedFeatures(raw.features, raw.termFreq, df, totalDocs)
}

/** Non-fallback trigger hints (drop the synthetic `手动输入 /name` hint). */
function nonFallbackHints(row) {
  if (!Array.isArray(row?.triggerHints)) return []
  return row.triggerHints.filter((hint) => typeof hint === 'string' && hint.trim() !== '' && !MANUAL_HINT_PATTERN.test(hint))
}

function buildCorpus(row) {
  const catalog =
    typeof row.catalogDescription === 'string'
      ? row.catalogDescription
      : textOf(row.description).replace(/\s+/g, ' ').trim().slice(0, 500)
  const whenToUse = textOf(row.whenToUse)
  const hints = nonFallbackHints(row).join('。')
  return [catalog, whenToUse, hints].filter((part) => part.trim() !== '').join('。')
}

function triggerClausesOf(row) {
  const clauses = []
  const pushClauses = (value, requireGuide) => {
    for (const raw of textOf(value).split(/(?:[。；;!?！？\n]+|\.(?=\s|$))/)) {
      const clause = raw.replace(/\s+/g, ' ').trim()
      if (clause === '') continue
      if (requireGuide && !TRIGGER_CLAUSE_PATTERN.test(clause)) continue
      if (!clauses.includes(clause)) clauses.push(clause)
    }
  }
  const catalog =
    typeof row.catalogDescription === 'string'
      ? row.catalogDescription
      : textOf(row.description).replace(/\s+/g, ' ').trim().slice(0, 500)
  pushClauses(row.whenToUse, false)
  pushClauses(catalog, true)
  for (const hint of nonFallbackHints(row)) pushClauses(hint, true)
  return clauses.join('。')
}

/** Collapse optional whitespace between CJK and ASCII so "PDF 生成" and "PDF生成" match equally. */
function foldCjkAsciiSpaces(text) {
  return text
    .replace(/([\u4e00-\u9fff])\s+([a-z0-9])/g, '$1$2')
    .replace(/([a-z0-9])\s+([\u4e00-\u9fff])/g, '$1$2')
}

/** Boundary-aware ASCII term matcher; CJK-ASCII space-folded matcher for mixed/CJK phrases. */
function containsTerm(lowerCorpus, foldedCorpus, term) {
  const needle = term.toLowerCase()
  if (needle === '') return false
  const isAscii = /^[a-z0-9 ]+$/.test(needle)
  if (!isAscii) return lowerCorpus.includes(needle) || foldedCorpus.includes(foldCjkAsciiSpaces(needle))
  let from = 0
  while (from <= lowerCorpus.length - needle.length) {
    const index = lowerCorpus.indexOf(needle, from)
    if (index === -1) return false
    const before = index > 0 ? lowerCorpus.charCodeAt(index - 1) : -1
    const afterIndex = index + needle.length
    const after = afterIndex < lowerCorpus.length ? lowerCorpus.charCodeAt(afterIndex) : -1
    if (!isAsciiWordCode(before) && !isAsciiWordCode(after)) return true
    from = index + 1
  }
  return false
}

function isAsciiWordCode(code) {
  return (code >= 97 && code <= 122) || (code >= 48 && code <= 57)
}

/**
 * High-frequency Skill capability domains. `weight` sums over matched positive
 * feature groups; a domain hits when score >= 2 and no negative term matches.
 */
const DOMAINS = Object.freeze([
  {
    id: 'frontend-ui-design',
    title: '多个常驻技能覆盖相似的前端界面设计触发面',
    reason: '这些常驻技能在目录描述或触发条件中同时命中了前端界面与视觉设计特征，模型可能同时纠结调用哪一个。',
    keepWhen: '若一个侧重设计规范审查、另一个侧重页面出稿或特定框架实现，或工作区与全局有明确分工，可保留多个。',
    negative: ['ocr 识图', '文字识别提取', 'excel 公式计算', '纯命令行参数解析'],
    features: [
      { label: '前端界面设计', weight: 3, terms: ['前端界面', '界面设计', 'ui design', 'user interface', 'frontend design', '前端设计', '网页界面'] },
      { label: '组件与页面布局', weight: 2, terms: ['组件库', 'ui 组件', '页面布局', 'component library', 'ui components', 'responsive layout', '响应式布局', '网页布局'] },
      { label: '视觉与设计系统', weight: 2, terms: ['视觉设计', '设计系统', 'design system', '交互设计', '配色方案', 'typography', '视觉规范'] },
      { label: '页面样式落地', weight: 1, terms: ['tailwind', 'landing page', '落地页', 'web page design', '前端页面', 'css 样式', 'web ui'] },
    ],
  },
  {
    id: 'office-documents',
    title: '多个常驻技能同时处理 Office / PDF 文档',
    reason: '多个常驻技能都声称处理 Word、Excel 或 PDF 等办公文档，触发范围重叠，模型可能选错入口或重复加载。',
    keepWhen: '若一个专精 PDF 表单/解析、另一个专精 Word/Excel 生成，且边界在描述里写得很清楚，可同时保留。',
    negative: ['git diff 审查', '本地代码搜索专用', '纯数据库迁移'],
    features: [
      { label: 'Office 文档处理', weight: 2, terms: ['word 文档', 'docx', 'excel 表格', 'xlsx', 'pptx', 'office 文档', '电子表格处理', 'spreadsheet'] },
      { label: 'PDF 生成与处理', weight: 2, terms: ['pdf 生成', '生成 pdf', 'pdf 处理', '导出 pdf', 'pdf export', 'pdf generation', 'pdf 转换', 'pdf 合并'] },
      { label: '文档解析与提取', weight: 1, terms: ['pdf 解析', 'pdf 提取', '文档解析', 'extract text from pdf', '表格提取', '文档转换', 'document parsing'] },
      { label: '办公文档格式', weight: 1, terms: ['word', 'excel', 'pdf', 'ppt', '办公文档'] },
    ],
  },
  {
    id: 'git-pr-review',
    title: '多个常驻技能覆盖 Git 提交与代码评审触发面',
    reason: '这些技能都在提交、分支或合并请求评审场景下触发，用户发起代码审查时容易出现职责重叠。',
    keepWhen: '若一个只管 commit 规范、另一个专做 PR 安全审查，分工明确且描述已区分开，可保留。',
    negative: ['纯数据库建模', '图像识别标注'],
    features: [
      { label: '代码评审', weight: 2, terms: ['代码审查', '代码评审', 'code review', 'review code', 'pr review', '审查代码', '评审合并请求'] },
      { label: 'Git 提交与分支', weight: 2, terms: ['git commit', '提交规范', 'commit message', '分支管理', 'git branch', 'git workflow', 'git 提交', '合并冲突'] },
      { label: '合并请求处理', weight: 1, terms: ['pull request', 'merge request', '合并请求', 'github pr', 'gitlab mr', 'pr 描述'] },
    ],
  },
  {
    id: 'debug-test-tdd',
    title: '多个常驻技能覆盖调试排错与测试触发面',
    reason: '多个常驻技能都在测试编写、失败排查或缺陷定位时触发，遇到报错时模型难以判断该加载哪一份指引。',
    keepWhen: '若一个只做单元测试生成、另一个专精线上日志根因定位，测试类型或场景明显不同可保留。',
    negative: ['纯文档翻译', '纯视觉海报设计'],
    features: [
      { label: '测试驱动与测试编写', weight: 2, terms: ['单元测试', 'unit test', 'tdd', '测试驱动', 'test-driven', '测试用例编写', '编写测试', 'vitest', 'jest', 'pytest'] },
      { label: '调试与根因定位', weight: 2, terms: ['调试排错', '排查 bug', 'debugging', '根因分析', 'root cause', '缺陷定位', '修复 bug', '排查错误', 'debug'] },
      { label: '测试策略与质量', weight: 1, terms: ['集成测试', '回归测试', 'e2e test', '端到端测试', '覆盖率', 'test coverage', '测试策略'] },
    ],
  },
  {
    id: 'plan-brainstorm',
    title: '多个常驻技能覆盖需求规划与方案拆解触发面',
    reason: '这些技能都在需求分析、任务拆解或头脑风暴阶段被触发，规划类请求容易同时命中多份流程。',
    keepWhen: '若一个面向产品需求梳理、另一个面向大型架构设计，且触发时机已写明区分，可保留。',
    negative: ['纯代码格式化', '纯 sql 执行'],
    features: [
      { label: '需求与任务拆解', weight: 2, terms: ['需求分析', '任务拆解', '需求梳理', 'requirement analysis', 'task breakdown', '需求拆解', '拆分任务'] },
      { label: '架构方案规划', weight: 2, terms: ['架构设计', '技术方案', 'architecture design', '方案设计', 'implementation plan', '实施计划', '技术规划'] },
      { label: '头脑风暴', weight: 2, terms: ['头脑风暴', 'brainstorm', '创意发散', '方案 brainstorm', '点子碰撞'] },
      { label: '计划方法论', weight: 1, terms: ['spec 驱动', 'spec-driven', 'plan mode', '规划优先', 'roadmap 制定', 'okr'] },
    ],
  },
  {
    id: 'browser-automation',
    title: '多个常驻技能覆盖浏览器自动化与网页抓取触发面',
    reason: '多个常驻技能都能驱动浏览器点击、截图或抓取网页，网页操作请求可能触发错误的执行通道。',
    keepWhen: '若一个面向无头浏览器脚本控制、另一个面向基于浏览器的人工流程录制回放，可保留。',
    negative: ['纯本地文件搜索', '纯数据库查询'],
    features: [
      { label: '浏览器自动化控制', weight: 3, terms: ['浏览器自动化', 'browser automation', 'playwright', 'puppeteer', '控制浏览器', '浏览器操作', '自动点击网页'] },
      { label: '网页抓取与采集', weight: 2, terms: ['网页抓取', '网页爬虫', 'web scraping', 'scrape webpage', '抓取网页内容', '爬取网页', '网页采集'] },
      { label: '网页交互取证', weight: 1, terms: ['网页截图', 'screenshot webpage', '表单自动填写', '网页表单', 'headless browser', '无头浏览器'] },
    ],
  },
  {
    id: 'skill-plugin-authoring',
    title: '多个常驻技能覆盖 Skill / 插件编写与打包触发面',
    reason: '这些常驻技能都在指导创建、校验或打包 Skill 与插件，开发新技能时容易同时加载多份相互冲突的规范。',
    keepWhen: '若一个专讲 DSH 宿主插件、另一个专讲跨平台 SKILL.md 规范，目标产物不同可保留。',
    negative: ['仅手动调用技能', '技能目录浏览'],
    features: [
      { label: 'Skill 编写规范', weight: 3, terms: ['编写 skill', '开发 skill', 'skill 开发', '创建 skill', 'skill 编写', 'write a skill', 'create a skill', 'skill authoring', 'frontmatter 规范', '技能编写', '开发技能', '创建技能'] },
      { label: '插件开发与打包', weight: 2, terms: ['插件开发', '插件打包', 'plugin development', 'package a plugin', '技能打包', 'skill 打包', 'dsh plugin', 'cordis 插件', 'plugin manifest'] },
      { label: '技能结构文件', weight: 1, terms: ['skill.md', '技能模板', '技能骨架', 'skill scaffold', 'bundled skill'] },
    ],
  },
  {
    id: 'web-search-research',
    title: '多个常驻技能覆盖联网检索与资料调研触发面',
    reason: '多个常驻技能都面向联网搜索和外部资料调研，查资料时模型可能在多个检索工具间摇摆。',
    keepWhen: '若一个侧重快速网页检索、另一个侧重多来源深度研究报告，或绑定了不同检索源，可保留。',
    negative: ['本地代码搜索', '本地文件搜索', '代码库内搜索', 'local codebase search', 'local code search', '代码库全文检索'],
    features: [
      { label: '联网网页搜索', weight: 3, terms: ['联网搜索', '网络搜索', '网页搜索', 'web search', 'search the web', 'online search', 'google 搜索', '搜索引擎查询', 'bing 搜索'] },
      { label: '资料检索调研', weight: 2, terms: ['资料检索', '在线调研', '联网调研', 'web research', 'deep research', '深度调研', '文献检索', '信息检索'] },
      { label: '外部网页读取', weight: 1, terms: ['网页正文提取', 'fetch url content', '抓取网页正文', '网页内容读取', 'read web page'] },
    ],
  },
  {
    id: 'database-sql',
    title: '多个常驻技能覆盖数据库建模与 SQL 触发面',
    reason: '这些技能都在数据库表结构、SQL 查询或迁移场景触发，写 SQL 或改表时容易选中不匹配的规范。',
    keepWhen: '若一个面向特定方言的查询调优、另一个面向 schema 迁移管理，数据库类型或职责不同可保留。',
    negative: ['纯表格美化排版', 'csv 图表配色'],
    features: [
      { label: 'SQL 查询编写', weight: 2, terms: ['sql 查询', '编写 sql', 'sql query', 'write sql', '查询语句优化', 'sql 优化', '慢查询'] },
      { label: '数据库建模迁移', weight: 2, terms: ['数据库建模', '数据库迁移', 'schema migration', 'database migration', '表结构设计', 'schema 设计', '数据库设计'] },
      { label: '数据库方言', weight: 1, terms: ['postgresql', 'postgres', 'mysql', 'sqlite', 'clickhouse', '关系型数据库', 'sql 语句'] },
    ],
  },
  {
    id: 'presentation-diagram',
    title: '多个常驻技能覆盖演示文稿与图表制作触发面',
    reason: '多个常驻技能都声称制作 PPT、流程图或架构图，做汇报或画图时容易重复触发。',
    keepWhen: '若一个专做幻灯片成稿、另一个专做代码绘制的架构/时序图，产物形态不同可保留。',
    negative: ['ocr 识图', '图片文字识别', '本地代码搜索'],
    features: [
      { label: '演示文稿制作', weight: 2, terms: ['演示文稿', '幻灯片', 'ppt 制作', 'powerpoint', 'slide deck', 'slides 制作', '做 ppt', 'keynote'] },
      { label: '流程与结构图表', weight: 2, terms: ['流程图', '架构图', '时序图', 'flowchart', 'sequence diagram', 'architecture diagram', 'mermaid 图'] },
      { label: '思维导图与图解', weight: 1, terms: ['思维导图', 'mind map', 'mindmap', 'drawio', 'excalidraw', '图表绘制'] },
    ],
  },
])

function memberSort(left, right) {
  const leftRank = left.role === 'readonly-anchor' ? 0 : 1
  const rightRank = right.role === 'readonly-anchor' ? 0 : 1
  if (leftRank !== rightRank) return leftRank - rightRank
  if (left.residentTokens !== right.residentTokens) return right.residentTokens - left.residentTokens
  const nameDiff = String(left.name).localeCompare(String(right.name))
  if (nameDiff !== 0) return nameDiff
  return String(left.id).localeCompare(String(right.id))
}

function baseMember(row, role) {
  return {
    id: textOf(row.id) || textOf(row.name),
    name: textOf(row.name),
    source: textOf(row.source),
    sourceLabel: textOf(row.sourceLabel),
    sourceGroup: textOf(row.sourceGroup) || 'user',
    status: textOf(row.status),
    canToggle: row.canToggle === true,
    residentTokens: residentTokensOf(row),
    role,
  }
}

const SEVERITY_RANK = { high: 0, medium: 1, info: 2 }

function finalizeGroup({ id, kind, domainId, title, reason, keepWhen, matchedFeatures, similarity, rows }) {
  const hasWritable = rows.some((row) => row.canToggle === true)
  const hasReadonly = rows.some((row) => row.canToggle !== true)

  let roleOf
  if (hasWritable && hasReadonly) roleOf = (row) => (row.canToggle === true ? 'local-candidate' : 'readonly-anchor')
  else if (hasWritable) roleOf = () => 'peer'
  else roleOf = () => 'readonly-anchor'

  const members = rows.map((row) => baseMember(row, roleOf(row))).sort(memberSort)
  const writableMemberCount = members.filter((member) => member.canToggle).length
  const readonlyMemberCount = members.length - writableMemberCount

  let potentialSavableTokens = 0
  if (writableMemberCount === 0) {
    potentialSavableTokens = 0
  } else if (hasReadonly) {
    potentialSavableTokens = members
      .filter((member) => member.role === 'local-candidate')
      .reduce((sum, member) => sum + member.residentTokens, 0)
  } else {
    const sum = members.reduce((total, member) => total + member.residentTokens, 0)
    const max = members.reduce((best, member) => Math.max(best, member.residentTokens), 0)
    potentialSavableTokens = Math.max(0, sum - max)
  }

  let severity = 'medium'
  if (writableMemberCount === 0) severity = 'info'
  else if (kind === 'trigger-collision' || (readonlyMemberCount > 0 && potentialSavableTokens >= 100)) severity = 'high'

  const group = {
    id,
    kind,
    severity,
    title,
    reason,
    keepWhen,
    matchedFeatures: matchedFeatures.slice(0, MAX_MATCHED_FEATURES),
    similarity: Math.round(similarity * 100) / 100,
    members,
    writableMemberCount,
    readonlyMemberCount,
    potentialSavableTokens,
  }
  if (domainId !== undefined) group.domainId = domainId
  return group
}

function groupSort(left, right) {
  const severityDiff = (SEVERITY_RANK[left.severity] ?? 9) - (SEVERITY_RANK[right.severity] ?? 9)
  if (severityDiff !== 0) return severityDiff
  if (left.potentialSavableTokens !== right.potentialSavableTokens) {
    return right.potentialSavableTokens - left.potentialSavableTokens
  }
  return left.id.localeCompare(right.id)
}

/** Union-find with a max component size cap to avoid unbounded chaining. */
function createCappedUnionFind(size, maxSize) {
  const parent = Array.from({ length: size }, (_, index) => index)
  const sizes = Array.from({ length: size }, () => 1)
  const find = (value) => {
    let root = value
    while (parent[root] !== root) root = parent[root]
    let current = value
    while (parent[current] !== current) {
      const next = parent[current]
      parent[current] = root
      current = next
    }
    return root
  }
  return {
    union(left, right) {
      const rootLeft = find(left)
      const rootRight = find(right)
      if (rootLeft === rootRight) return true
      if (sizes[rootLeft] + sizes[rootRight] > maxSize) return false
      if (sizes[rootLeft] < sizes[rootRight]) {
        parent[rootLeft] = rootRight
        sizes[rootRight] += sizes[rootLeft]
      } else {
        parent[rootRight] = rootLeft
        sizes[rootLeft] += sizes[rootRight]
      }
      return true
    },
    groups() {
      const buckets = new Map()
      for (let index = 0; index < size; index += 1) {
        const root = find(index)
        if (!buckets.has(root)) buckets.set(root, [])
        buckets.get(root).push(index)
      }
      return [...buckets.values()].filter((indices) => indices.length >= 2)
    },
  }
}

function pairKey(left, right) {
  return left < right ? left + ':' + right : right + ':' + left
}

function coveredKey(idLeft, idRight) {
  return idLeft < idRight ? idLeft + '\u0000' + idRight : idRight + '\u0000' + idLeft
}

function markGroupPairsCovered(coveredPairs, rowsInGroup) {
  for (let left = 0; left < rowsInGroup.length; left += 1) {
    const leftId = textOf(rowsInGroup[left].id) || textOf(rowsInGroup[left].name)
    for (let right = left + 1; right < rowsInGroup.length; right += 1) {
      const rightId = textOf(rowsInGroup[right].id) || textOf(rowsInGroup[right].name)
      coveredPairs.add(coveredKey(leftId, rightId))
    }
  }
}

function averagePairScore(indices, scoreOf) {
  if (indices.length < 2) return 0
  let sum = 0
  let count = 0
  for (let left = 0; left < indices.length; left += 1) {
    for (let right = left + 1; right < indices.length; right += 1) {
      sum += scoreOf(indices[left], indices[right])
      count += 1
    }
  }
  return count > 0 ? sum / count : 0
}

/** Top shared features by member frequency (>=2 members), tie-broken by name. */
function frequentFeatures(featureSets, indices, limit) {
  const counts = new Map()
  for (const index of indices) {
    for (const feature of featureSets[index]) {
      counts.set(feature, (counts.get(feature) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= 2)
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, limit)
    .map(([feature]) => feature)
}

/** Layer 1: trigger clause token collision with Jaccard >= 0.45 and >=3 shared. */
function runLayer1(entries, coveredPairs) {
  const featureSets = entries.map((entry) => triggerFeaturesOf(entry.triggerClauses))
  const inverted = new Map()
  featureSets.forEach((set, index) => {
    for (const feature of set) {
      if (!inverted.has(feature)) inverted.set(feature, [])
      inverted.get(feature).push(index)
    }
  })

  const pairShared = new Map()
  let postingTruncated = false
  for (const posting of inverted.values()) {
    if (posting.length < 2) continue
    const bounded = posting.length > MAX_POSTING_LIST ? ((postingTruncated = true), posting.slice(0, MAX_POSTING_LIST)) : posting
    for (let left = 0; left < bounded.length; left += 1) {
      for (let right = left + 1; right < bounded.length; right += 1) {
        const key = pairKey(bounded[left], bounded[right])
        pairShared.set(key, (pairShared.get(key) ?? 0) + 1)
      }
    }
  }

  let pairs = []
  for (const [key, shared] of pairShared) {
    if (shared < L1_MIN_SHARED) continue
    const [left, right] = key.split(':').map(Number)
    const unionSize = featureSets[left].size + featureSets[right].size - shared
    const jaccard = unionSize > 0 ? shared / unionSize : 0
    if (jaccard >= L1_JACCARD_MIN) pairs.push({ left, right, jaccard, shared })
  }
  let truncated = postingTruncated || pairs.length > MAX_CANDIDATE_PAIRS
  pairs.sort((left, right) => right.jaccard - left.jaccard || left.left - right.left || left.right - right.right)
  pairs = pairs.slice(0, MAX_CANDIDATE_PAIRS)

  const uf = createCappedUnionFind(entries.length, MAX_GROUP_MEMBERS)
  for (const pair of pairs) uf.union(pair.left, pair.right)
  const components = uf.groups().sort((a, b) => a[0] - b[0])
  const scoreMap = new Map(pairs.map((pair) => [pairKey(pair.left, pair.right), pair.jaccard]))

  const groups = []
  let sequence = 1
  for (const indices of components) {
    const rows = indices.map((index) => entries[index].row)
    const similarity = averagePairScore(indices, (left, right) => scoreMap.get(pairKey(left, right)) ?? 0)
    const group = finalizeGroup({
      id: `overlap-trigger-${sequence++}`,
      kind: 'trigger-collision',
      title: '多个常驻技能的触发条件用词高度重合',
      reason: '这些技能在 whenToUse 或触发条件短句中共享了大量触发特征词，模型仅靠目录简介很难区分何时该调用哪一个。',
      keepWhen: '若这些技能面向完全不同的细分场景，建议各自把「什么时候不要用」或差异化触发词写进简介；否则可考虑休眠多余副本。',
      matchedFeatures: frequentFeatures(featureSets, indices, MAX_MATCHED_FEATURES),
      similarity,
      rows,
    })
    groups.push(group)
    markGroupPairsCovered(coveredPairs, rows)
  }
  return { groups, truncated }
}

function isGroupFullyCovered(coveredPairs, rows) {
  if (rows.length < 2) return false
  for (let left = 0; left < rows.length; left += 1) {
    const leftId = textOf(rows[left].id) || textOf(rows[left].name)
    for (let right = left + 1; right < rows.length; right += 1) {
      const rightId = textOf(rows[right].id) || textOf(rows[right].name)
      if (!coveredPairs.has(coveredKey(leftId, rightId))) return false
    }
  }
  return true
}

/** Layer 2: weighted bilingual domain fingerprints with negative exclusions. */
function runLayer2(entries, coveredPairs) {
  const groups = []
  for (const domain of DOMAINS) {
    const memberHits = []
    for (const entry of entries) {
      const lowerCorpus = entry.corpus.toLowerCase()
      const foldedCorpus = foldCjkAsciiSpaces(lowerCorpus)
      if (domain.negative.some((term) => containsTerm(lowerCorpus, foldedCorpus, term))) continue
      const labels = []
      let score = 0
      for (const feature of domain.features) {
        if (feature.terms.some((term) => containsTerm(lowerCorpus, foldedCorpus, term))) {
          score += feature.weight
          labels.push(feature.label)
        }
      }
      if (score >= 2) memberHits.push({ row: entry.row, labels, score })
    }
    if (memberHits.length < 2) continue

    memberHits.sort((left, right) => {
      if (left.score !== right.score) return right.score - left.score
      const leftTokens = residentTokensOf(left.row)
      const rightTokens = residentTokensOf(right.row)
      if (leftTokens !== rightTokens) return rightTokens - leftTokens
      const nameDiff = textOf(left.row.name).localeCompare(textOf(right.row.name))
      if (nameDiff !== 0) return nameDiff
      return textOf(left.row.id).localeCompare(textOf(right.row.id))
    })
    const selectedHits = memberHits.slice(0, MAX_GROUP_MEMBERS)
    const rows = selectedHits.map((hit) => hit.row)
    if (isGroupFullyCovered(coveredPairs, rows)) continue

    const labelFrequency = new Map()
    for (const hit of selectedHits) {
      for (const label of hit.labels) labelFrequency.set(label, (labelFrequency.get(label) ?? 0) + 1)
    }
    const commonLabels = [...labelFrequency.entries()]
      .filter(([, count]) => count >= 2)
      .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
      .map(([label]) => label)

    const group = finalizeGroup({
      id: `overlap-domain-${domain.id}`,
      kind: 'domain-overlap',
      domainId: domain.id,
      title: domain.title,
      reason: domain.reason,
      keepWhen: domain.keepWhen,
      matchedFeatures: commonLabels.length > 0 ? commonLabels : [...labelFrequency.keys()].slice(0, MAX_MATCHED_FEATURES),
      similarity: domainSimilarity(selectedHits.map((hit) => new Set(hit.labels))),
      rows,
    })
    groups.push(group)
    markGroupPairsCovered(coveredPairs, group.members.map((member) => ({ id: member.id })))
  }
  return groups
}

function domainSimilarity(labelSets) {
  if (labelSets.length < 2) return 0
  let sum = 0
  let count = 0
  for (let left = 0; left < labelSets.length; left += 1) {
    for (let right = left + 1; right < labelSets.length; right += 1) {
      let shared = 0
      for (const label of labelSets[left]) if (labelSets[right].has(label)) shared += 1
      const union = labelSets[left].size + labelSets[right].size - shared
      sum += union > 0 ? shared / union : 0
      count += 1
    }
  }
  return sum / count
}

function countIndependentCjkSignals(runSpans, selfSet, otherSet) {
  let signals = 0
  for (const bigrams of runSpans) {
    const coveredPositions = new Set()
    for (const item of bigrams) {
      if (selfSet.has(item.bigram) && otherSet.has(item.bigram)) {
        coveredPositions.add(item.pos)
        coveredPositions.add(item.pos + 1)
      }
    }
    if (coveredPositions.size === 0) continue
    // Split covered positions into contiguous character spans so one 4-6 char
    // compound phrase (e.g. 项目管理 / 跨境支付网关) counts as 1 signal only,
    // while >= 2 disjoint shared spans or a long (>= 8 char) shared phrase
    // inside a punctuation-free Chinese run still registers >= 2 signals.
    const sorted = [...coveredPositions].sort((a, b) => a - b)
    let spanStart = sorted[0]
    let spanEnd = sorted[0]
    const pushSpan = () => {
      const length = spanEnd - spanStart + 1
      signals += length >= 8 ? 2 : 1
    }
    for (let index = 1; index < sorted.length; index += 1) {
      if (sorted[index] === spanEnd + 1) {
        spanEnd = sorted[index]
      } else {
        pushSpan()
        spanStart = sorted[index]
        spanEnd = sorted[index]
      }
    }
    pushSpan()
  }
  return signals
}

/** Layer 3: smoothed IDF cosine similarity over remaining uncovered pairs. */
function runLayer3(entries, coveredPairs) {
  const rawFeatures = entries.map((entry) => rawSemanticFeaturesOf(entry.corpus))
  const corpusDf = new Map()
  for (const { features } of rawFeatures) {
    for (const feature of features) corpusDf.set(feature, (corpusDf.get(feature) ?? 0) + 1)
  }
  const featureSets = rawFeatures.map(({ features, termFreq }) =>
    selectCappedFeatures(features, termFreq, corpusDf, entries.length),
  )
  const n = entries.length
  if (n < 2) return { groups: [], truncated: false }

  const df = new Map()
  const inverted = new Map()
  featureSets.forEach((set, index) => {
    for (const feature of set) {
      df.set(feature, (df.get(feature) ?? 0) + 1)
      if (!inverted.has(feature)) inverted.set(feature, [])
      inverted.get(feature).push(index)
    }
  })

  const idf = new Map()
  for (const [feature, frequency] of df) {
    idf.set(feature, Math.log((n + 1) / (frequency + 1)) + 1)
  }

  const norms = featureSets.map((set) => {
    let sum = 0
    for (const feature of set) {
      const weight = idf.get(feature) ?? 1
      sum += weight * weight
    }
    return Math.sqrt(sum)
  })

  const pairShared = new Map()
  let postingTruncated = false
  for (const [feature, posting] of inverted) {
    if (posting.length < 2) continue
    if (n >= 20 && (df.get(feature) ?? 0) / n > 0.6) continue
    const bounded = posting.length > MAX_POSTING_LIST ? ((postingTruncated = true), posting.slice(0, MAX_POSTING_LIST)) : posting
    for (let left = 0; left < bounded.length; left += 1) {
      for (let right = left + 1; right < bounded.length; right += 1) {
        const key = pairKey(bounded[left], bounded[right])
        pairShared.set(key, (pairShared.get(key) ?? 0) + 1)
      }
    }
  }

  let candidates = []
  for (const [key, shared] of pairShared) {
    if (shared < L3_MIN_SHARED) continue
    const [left, right] = key.split(':').map(Number)
    const idLeft = textOf(entries[left].row.id) || textOf(entries[left].row.name)
    const idRight = textOf(entries[right].row.id) || textOf(entries[right].row.name)
    if (coveredPairs.has(coveredKey(idLeft, idRight))) continue
    let dot = 0
    const smaller = featureSets[left].size <= featureSets[right].size ? featureSets[left] : featureSets[right]
    const larger = smaller === featureSets[left] ? featureSets[right] : featureSets[left]
    for (const feature of smaller) {
      if (larger.has(feature)) {
        const weight = idf.get(feature) ?? 1
        dot += weight * weight
      }
    }
    const cosine = norms[left] > 0 && norms[right] > 0 ? dot / (norms[left] * norms[right]) : 0
    if (cosine < L3_COSINE_MIN) continue

    let sharedAscii = 0
    for (const feature of smaller) {
      if (larger.has(feature) && ASCII_FEATURE_PATTERN.test(feature)) sharedAscii += 1
    }
    const leftRuns = countIndependentCjkSignals(rawFeatures[left].runSpans, featureSets[left], featureSets[right])
    const rightRuns = countIndependentCjkSignals(rawFeatures[right].runSpans, featureSets[right], featureSets[left])
    const independentSignals = Math.min(leftRuns, rightRuns) + sharedAscii
    if (independentSignals < 2) continue

    candidates.push({ left, right, cosine, shared })
  }

  let truncated = postingTruncated || candidates.length > MAX_CANDIDATE_PAIRS
  candidates.sort((left, right) => right.cosine - left.cosine || right.shared - left.shared || left.left - right.left || left.right - right.right)
  candidates = candidates.slice(0, MAX_CANDIDATE_PAIRS)

  const uf = createCappedUnionFind(n, MAX_GROUP_MEMBERS)
  for (const pair of candidates) uf.union(pair.left, pair.right)
  const components = uf.groups().sort((a, b) => a[0] - b[0])
  const similarityMap = new Map(candidates.map((pair) => [pairKey(pair.left, pair.right), pair.cosine]))

  const groups = []
  let sequence = 1
  for (const indices of components) {
    const rows = indices.map((index) => entries[index].row)
    const similarity = averagePairScore(indices, (left, right) => similarityMap.get(pairKey(left, right)) ?? 0)
    groups.push(
      finalizeGroup({
        id: `overlap-semantic-${sequence++}`,
        kind: 'semantic-overlap',
        title: '多个常驻技能的目录描述语义高度相近',
        reason: '去掉通用技能套话后，这些技能的目录简介在加权词向量上依然高度相似，模型容易把它们当成同一类能力。',
        keepWhen: '若简介相似只是因为措辞模板相近、实际能力不同，建议改写简介突出各自独有的输入或产物；确实重复再考虑精简。',
        matchedFeatures: frequentFeatures(featureSets, indices, MAX_MATCHED_FEATURES),
        similarity,
        rows,
      }),
    )
  }
  return { groups, truncated }
}

/**
 * Conservative global dedup of savable tokens: each writable local skill id is
 * counted at most once. Mixed groups contribute their local-candidates; all-peer
 * groups contribute all peers except their single largest keeper. Result never
 * exceeds summary.writableResidentTokens.
 */
function computeGlobalSavableTokens(groups, writableResidentTokensBound) {
  const byId = new Map()
  for (const group of groups) {
    if (group.writableMemberCount === 0) continue
    if (group.readonlyMemberCount > 0) {
      for (const member of group.members) {
        if (member.role === 'local-candidate') byId.set(member.id, member.residentTokens)
      }
    } else {
      const maxTokens = group.members.reduce((best, member) => Math.max(best, member.residentTokens), 0)
      let keeperSkipped = false
      for (const member of group.members) {
        if (!keeperSkipped && member.residentTokens === maxTokens) {
          keeperSkipped = true
          continue
        }
        byId.set(member.id, member.residentTokens)
      }
    }
  }
  let total = 0
  for (const tokens of byId.values()) total += tokens
  if (typeof writableResidentTokensBound === 'number' && Number.isFinite(writableResidentTokensBound)) {
    return Math.min(total, Math.max(0, writableResidentTokensBound))
  }
  return total
}

/**
 * Analyze trigger / domain / semantic overlap among effective resident skills.
 *
 * @param {object[]} rows report skill rows (or row-shaped plain objects)
 * @param {{ writableResidentTokens?: number }} [options]
 * @returns {{ overlapGroups: object[], overlapTruncated: boolean, overlapSkillIds: string[], overlapSavableTokens: number }}
 */
export function analyzeSkillOverlaps(rows, options = {}) {
  const list = Array.isArray(rows) ? rows : []
  const residents = list.filter(isEffectiveResident)
  const sortedResidents = [...residents].sort((left, right) => {
    const diff = residentTokensOf(right) - residentTokensOf(left)
    if (diff !== 0) return diff
    return (textOf(left.id) || textOf(left.name)).localeCompare(textOf(right.id) || textOf(right.name))
  })

  let overlapTruncated = sortedResidents.length > MAX_OVERLAP_SKILLS
  const selected = sortedResidents.slice(0, MAX_OVERLAP_SKILLS)

  const entries = selected.map((row, index) => {
    const rawCorpus = buildCorpus(row)
    if (rawCorpus.length > MAX_CORPUS_CHARS) overlapTruncated = true
    return {
      row,
      order: index,
      corpus: rawCorpus.slice(0, MAX_CORPUS_CHARS),
      triggerClauses: triggerClausesOf(row).slice(0, MAX_CORPUS_CHARS),
    }
  })

  const coveredPairs = new Set()
  const layer1 = runLayer1(entries, coveredPairs)
  if (layer1.truncated) overlapTruncated = true
  const layer2 = runLayer2(entries, coveredPairs)
  const layer3 = runLayer3(entries, coveredPairs)
  if (layer3.truncated) overlapTruncated = true

  const overlapGroups = [...layer1.groups, ...layer2, ...layer3.groups].sort(groupSort)
  const overlapSkillIds = [...new Set(overlapGroups.flatMap((group) => group.members.map((member) => member.id)))].sort()
  const writableBound =
    typeof options.writableResidentTokens === 'number'
      ? options.writableResidentTokens
      : selected
          .filter((row) => row.canToggle === true)
          .reduce((sum, row) => sum + residentTokensOf(row), 0)
  const overlapSavableTokens = computeGlobalSavableTokens(overlapGroups, writableBound)

  return { overlapGroups, overlapTruncated, overlapSkillIds, overlapSavableTokens }
}
