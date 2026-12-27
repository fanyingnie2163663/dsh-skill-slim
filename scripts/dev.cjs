'use strict'

const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const HOST = '127.0.0.1'
const MAX_BODY = 64 * 1024
const MAX_SNAPSHOTS = 20
const crypto = require('node:crypto')
const SCENARIOS = ['standard', 'merged', 'uninstalled', 'incomplete', 'conflict', 'clean', 'usage-unknown', 'protection-corrupt', 'loading']
const USAGE_TTL_MS = 60000
const HOT_RELOAD_HINT = '已写入 SKILL.md 头部 disable-model-invocation；DSH 文件监听会自动热更新，无需重启。聊天中仍可随时输入 /技能名 手动唤起。'

function parsePort(argv) {
  const index = argv.indexOf('--port')
  const inline = argv.find((arg) => arg.startsWith('--port='))
  const raw = inline ? inline.slice('--port='.length) : index >= 0 ? argv[index + 1] : process.env.PORT || '4319'
  const port = Number(raw)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('端口必须是 1–65535 的整数。')
  return port
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function footprint(residentTokens, bodyTokens, extraBytes, extraFileCount, truncated) {
  const descriptionOriginalChars = truncated ? 642 : 180
  return {
    residentChars: residentTokens * 2,
    residentTokens,
    potentialResidentChars: residentTokens * 2,
    potentialResidentTokens: residentTokens,
    descriptionOriginalChars,
    descriptionRenderedChars: truncated ? 500 : descriptionOriginalChars,
    descriptionTruncated: truncated === true,
    bodyChars: bodyTokens * 3,
    bodyTokens,
    bodyBytes: Math.round(bodyTokens * 3.6),
    extraBytes,
    extraFileCount,
    totalOnDemandBytes: Math.round(bodyTokens * 3.6) + extraBytes,
    bodyMeasured: true,
  }
}

function baseSkills() {
  const longDescription = '创建或改版 Web UI 时使用，覆盖设计原则、色彩系统、排版、组件规范与可访问性检查。'.repeat(14) + 'Use when creating or redesigning a web page, or when the user asks for a design system review.'
  const apiDescription = padTo('当需要为后端接口变更编写或更新 OpenAPI 规范、评审字段命名与错误码时使用；输出可直接提交的规范片段与差异说明。', 468)
  const items = [
    {
      id: 'user-dsh::ui-ux-pro-max', name: 'ui-ux-pro-max', source: 'user-dsh', sourceLabel: '全局技能 (~/.dsh/skills)', sourceGroup: 'user', provider: 'filesystem', ownerPlugin: null, rank: 400, isOfficial: false, officialKind: null, triggerScenario: '常驻每轮目录：模型可自动触发，也可手动输入 /ui-ux-pro-max 唤起。',
      path: 'C:\\Users\\demo\\.dsh\\skills\\ui-ux-pro-max\\SKILL.md（离线演示）', fileSha256: 'demo-ui-v1', modelInvocable: true, userInvocable: true, shadowed: false, shadowedBy: null, canToggle: true, readOnlyReason: null, readOnlyMessage: null, isSymlink: false,
      description: longDescription, catalogDescription: longDescription.slice(0, 500), whenToUse: '创建、审查或改版网站、应用界面时使用。', purpose: '创建或改版 Web UI，并提供设计系统与可访问性检查。', triggerHints: ['创建或改版 Web UI 时', '需要设计系统审查时', '手动输入 /ui-ux-pro-max'],
      structure: { layout: 'directory', hasScripts: true, hasReferences: true, hasAssets: true, headings: ['设计原则', '色彩系统', '组件规范', '交付检查'] }, badges: ['简介超 500 字会被截断', '带脚本', '含参考文档', '正文偏大 (>4k tokens)'], footprint: footprint(218, 5150, 38900, 6, true),
    },
    {
      id: 'project-dsh::release-check', name: 'release-check', source: 'project-dsh', sourceLabel: '工作区技能 (.dsh/skills)', sourceGroup: 'workspace', provider: 'filesystem', ownerPlugin: null, rank: 100, isOfficial: false, officialKind: null, triggerScenario: '常驻每轮目录：模型可自动触发，也可手动输入 /release-check 唤起。',
      path: 'F:\\workspace\\demo\\.dsh\\skills\\release-check\\SKILL.md（离线演示）', fileSha256: 'demo-release-v1', modelInvocable: true, userInvocable: true, shadowed: false, shadowedBy: null, canToggle: true, readOnlyReason: null, readOnlyMessage: null, isSymlink: false,
      description: '发布前核对版本、变更记录、构建和回归结果，输出清晰的发布检查清单。', catalogDescription: '发布前核对版本、变更记录、构建和回归结果，输出清晰的发布检查清单。', whenToUse: '准备发布新版本时。', purpose: '发布前核对版本、文档、构建与回归结果。', triggerHints: ['准备发布新版本时', '手动输入 /release-check'],
      structure: { layout: 'directory', hasScripts: true, hasReferences: false, hasAssets: false, headings: ['发布前检查', '回归清单'] }, badges: ['带脚本'], footprint: footprint(96, 1680, 8200, 2, false),
    },
    {
      id: 'user-agents::meeting-notes', name: 'meeting-notes', source: 'user-agents', sourceLabel: '全局技能 (~/.agents/skills)', sourceGroup: 'user', provider: 'filesystem', ownerPlugin: null, rank: 500, isOfficial: false, officialKind: null, triggerScenario: '已常驻休眠，不进入每轮目录：仍可手动输入 /meeting-notes 唤起。',
      path: 'C:\\Users\\demo\\.agents\\skills\\meeting-notes.md（离线演示）', fileSha256: 'demo-notes-v1', modelInvocable: false, userInvocable: true, shadowed: false, shadowedBy: null, canToggle: true, readOnlyReason: null, readOnlyMessage: null, isSymlink: false,
      description: '把会议记录整理成决议、待办和责任人，适合会后快速归档。', catalogDescription: '把会议记录整理成决议、待办和责任人，适合会后快速归档。', whenToUse: '整理会议记录时。', purpose: '整理会议决议、待办事项与责任人。', triggerHints: ['整理会议记录时', '手动输入 /meeting-notes'],
      structure: { layout: 'flat-file', hasScripts: false, hasReferences: false, hasAssets: false, headings: ['整理格式', '输出模板'] }, badges: ['仅支持手动 /技能名'], footprint: footprint(74, 920, 0, 0, false),
    },
    {
      id: 'superpowers-dsh::brainstorming', name: 'brainstorming', source: 'superpowers-dsh', sourceLabel: '插件附带 · superpowers-dsh', sourceGroup: 'plugin', provider: 'superpowers-dsh', ownerPlugin: 'superpowers-dsh', rank: 300, isOfficial: false, officialKind: null, triggerScenario: '常驻每轮目录：模型可自动触发，也可手动输入 /brainstorming 唤起。',
      path: 'C:\\Users\\demo\\.dsh\\plugins\\node_modules\\superpowers-dsh\\skills\\brainstorming\\SKILL.md（离线演示）', fileSha256: null, modelInvocable: true, userInvocable: true, shadowed: false, shadowedBy: null, canToggle: false, readOnlyReason: 'plugin-provided', readOnlyMessage: '插件附带技能不能单独改写；请休眠 superpowers-dsh 插件。', isSymlink: false,
      description: '在实现前通过问题澄清需求、比较方案并收敛设计，适合从模糊想法开始工作。', catalogDescription: '在实现前通过问题澄清需求、比较方案并收敛设计，适合从模糊想法开始工作。', whenToUse: '需求尚不明确或需要方案探索时。', purpose: '在实现前澄清需求、探索方案并收敛设计。', triggerHints: ['需求尚不明确时', '需要比较实现方案时', '手动输入 /brainstorming'],
      structure: { layout: 'directory', hasScripts: false, hasReferences: true, hasAssets: false, headings: ['澄清问题', '方案比较', '设计确认'] }, badges: ['含参考文档', '插件附带'], footprint: footprint(112, 2380, 12600, 3, false),
    },
    {
      id: 'bundled::office', name: 'office', source: 'bundled', sourceLabel: '官方内置技能', sourceGroup: 'builtin', provider: 'bundled', ownerPlugin: null, rank: 600, isOfficial: true, officialKind: 'builtin', triggerScenario: 'DSH 官方内置技能（只读），常驻每轮目录：模型可自动触发，也可手动输入 /office 唤起。',
      path: 'C:\\Program Files\\DSH\\resources\\app.asar\\skills\\office\\SKILL.md（离线演示）', fileSha256: null, modelInvocable: true, userInvocable: true, shadowed: false, shadowedBy: null, canToggle: false, readOnlyReason: 'bundled', readOnlyMessage: 'DSH 内置核心技能，只读但如实计入常驻账单。', isSymlink: false,
      description: '处理办公文档、表格与演示文稿的内置能力，由 DSH 官方提供。', catalogDescription: '处理办公文档、表格与演示文稿的内置能力，由 DSH 官方提供。', whenToUse: null, purpose: '处理办公文档、表格与演示文稿。', triggerHints: ['处理办公文档时', '手动输入 /office'],
      structure: { layout: 'directory', hasScripts: true, hasReferences: true, hasAssets: true, headings: ['文档处理', '表格处理', '演示文稿'] }, badges: ['带脚本', '含参考文档', '内置核心'], footprint: footprint(86, 3260, 24800, 5, false),
    },
    {
      id: 'plugin::auto-review', name: 'auto-review', source: 'plugin', sourceLabel: '官方插件技能（@deepseek-ai/dsh-experimental-auto-review）', sourceGroup: 'plugin', provider: '@deepseek-ai/dsh-experimental-auto-review', ownerPlugin: '@deepseek-ai/dsh-experimental-auto-review', rank: 300, isOfficial: true, officialKind: 'plugin', triggerScenario: 'DSH 官方插件 @deepseek-ai/dsh-experimental-auto-review 附带技能（只读）：停用或休眠该插件会一并移除；常驻每轮目录，模型可自动触发，也可手动输入 /auto-review 唤起。',
      path: '~/.dsh/plugins/node_modules/@deepseek-ai/dsh-experimental-auto-review/skills/auto-review/SKILL.md（离线演示）', fileSha256: null, modelInvocable: true, userInvocable: true, shadowed: false, shadowedBy: null, canToggle: false, readOnlyReason: 'plugin-provided', readOnlyMessage: '插件附带技能不能单独改写；请停用或休眠 @deepseek-ai/dsh-experimental-auto-review 插件。', isSymlink: false,
      description: '由 DSH 官方实验性自动审查插件附带的技能，用于对改动做二次复核并标注风险点。', catalogDescription: '由 DSH 官方实验性自动审查插件附带的技能，用于对改动做二次复核并标注风险点。', whenToUse: '需要官方自动审查插件复核改动时。', purpose: '官方插件附带的改动复核与风险标注。', triggerHints: ['需要自动复核改动时', '手动输入 /auto-review'],
      structure: { layout: 'directory', hasScripts: false, hasReferences: true, hasAssets: false, headings: ['复核清单', '风险标注'] }, badges: ['含参考文档', '插件附带'], footprint: footprint(72, 1240, 3600, 1, false),
    },
    {
      id: 'project-agents::release-check', name: 'release-check', source: 'project-agents', sourceLabel: '工作区技能 (.agents/skills)', sourceGroup: 'workspace', provider: 'filesystem', ownerPlugin: null, rank: 200, isOfficial: false, officialKind: null, triggerScenario: '同名技能已被更高优先级来源遮蔽：不进入每轮目录，模型不会自动触发，也不支持手动输入 /release-check 唤起。',
      path: 'F:\\workspace\\demo\\.agents\\skills\\release-check.md（离线演示）', fileSha256: 'demo-shadowed-v1', modelInvocable: true, userInvocable: true, shadowed: true, shadowedBy: 'project-dsh', canToggle: true, readOnlyReason: null, readOnlyMessage: null, isSymlink: false,
      description: '同名的旧版发布检查技能，被更高优先级的 .dsh/skills 版本遮蔽。', catalogDescription: '同名的旧版发布检查技能，被更高优先级的 .dsh/skills 版本遮蔽。', whenToUse: null, purpose: '同名的旧版发布检查技能。', triggerHints: ['同名已被 project-dsh 遮蔽'],
      structure: { layout: 'flat-file', hasScripts: false, hasReferences: false, hasAssets: false, headings: ['旧版检查清单'] }, badges: ['同名已被遮蔽'], footprint: footprint(0, 680, 0, 0, false),
    },
    {
      id: 'custom::linked-runbook', name: 'linked-runbook', source: 'custom', sourceLabel: '自定义目录', sourceGroup: 'user', provider: 'filesystem', ownerPlugin: null, rank: 300, isOfficial: false, officialKind: null, triggerScenario: '常驻每轮目录：模型可自动触发，也可手动输入 /linked-runbook 唤起。',
      path: 'F:\\skills\\linked-runbook\\SKILL.md（离线演示）', fileSha256: null, modelInvocable: true, userInvocable: true, shadowed: false, shadowedBy: null, canToggle: false, readOnlyReason: 'symlink', readOnlyMessage: '符号链接技能只读，避免链接目标逃逸。', isSymlink: true,
      description: '链接到团队共享运行手册的只读技能。', catalogDescription: '链接到团队共享运行手册的只读技能。', whenToUse: null, purpose: '读取团队共享运行手册。', triggerHints: ['手动输入 /linked-runbook'],
      structure: { layout: 'directory', hasScripts: false, hasReferences: true, hasAssets: false, headings: ['运行手册'] }, badges: ['含参考文档', '符号链接只读'], footprint: footprint(58, 760, 2300, 1, false),
    },
    {
      id: 'plugin::frontend-design', name: 'frontend-design', source: 'plugin', sourceLabel: '插件附带技能（dsh-frontend-design）', sourceGroup: 'plugin', provider: 'dsh-frontend-design', ownerPlugin: 'dsh-frontend-design', rank: 300, isOfficial: false, officialKind: null, triggerScenario: '常驻每轮目录：模型可自动触发，也可手动输入 /frontend-design 唤起。',
      path: 'C:\\Users\\demo\\.dsh\\plugins\\node_modules\\dsh-frontend-design\\skills\\frontend-design\\SKILL.md（离线演示）', fileSha256: null, modelInvocable: true, userInvocable: true, shadowed: false, shadowedBy: null, canToggle: false, readOnlyReason: 'plugin-provided', readOnlyMessage: '插件附带技能不能单独改写；请休眠 dsh-frontend-design 插件。', isSymlink: false,
      description: '创建或改版 Web UI 时使用，提供界面设计规范、组件与页面布局审查。', catalogDescription: '创建或改版 Web UI 时使用，提供界面设计规范、组件与页面布局审查。', whenToUse: '创建、审查或改版网站与应用界面时使用。', purpose: '插件附带的前端界面设计规范与页面布局审查。', triggerHints: ['创建或改版 Web UI 时', '需要界面设计规范审查时', '手动输入 /frontend-design'],
      structure: { layout: 'directory', hasScripts: false, hasReferences: true, hasAssets: false, headings: ['设计规范', '布局审查'] }, badges: ['含参考文档', '插件附带'], footprint: footprint(128, 2100, 9800, 2, false),
    },
    {
      id: 'user-dsh::api-spec', name: 'api-spec', source: 'user-dsh', sourceLabel: '全局技能 (~/.dsh/skills)', sourceGroup: 'user', provider: 'filesystem', ownerPlugin: null, rank: 400, isOfficial: false, officialKind: null, triggerScenario: '常驻每轮目录：模型可自动触发，也可手动输入 /api-spec 唤起。',
      path: 'C:\\Users\\demo\\.dsh\\skills\\api-spec\\SKILL.md（离线演示）', fileSha256: 'demo-api-v1', modelInvocable: true, userInvocable: true, shadowed: false, shadowedBy: null, canToggle: true, readOnlyReason: null, readOnlyMessage: null, isSymlink: false,
      description: apiDescription, catalogDescription: apiDescription, whenToUse: '需要为接口变更编写或评审 OpenAPI 规范时。', purpose: '为接口变更编写 OpenAPI 规范并输出评审清单。', triggerHints: ['需要编写接口规范时', '评审接口字段与错误码时', '手动输入 /api-spec'],
      structure: { layout: 'directory', hasScripts: true, hasReferences: false, hasAssets: false, headings: ['规范片段', '评审清单'] }, badges: ['带脚本'], footprint: footprint(132, 1900, 6400, 1, false),
    },
    {
      id: 'project-dsh::code-review', name: 'code-review', source: 'project-dsh', sourceLabel: '工作区技能 (.dsh/skills)', sourceGroup: 'workspace', provider: 'filesystem', ownerPlugin: null, rank: 100, isOfficial: false, officialKind: null, triggerScenario: '常驻每轮目录：模型可自动触发，也可手动输入 /code-review 唤起。',
      path: 'F:\\workspace\\demo\\.dsh\\skills\\code-review\\SKILL.md（离线演示）', fileSha256: 'demo-review-v1', modelInvocable: true, userInvocable: true, shadowed: false, shadowedBy: null, canToggle: true, readOnlyReason: null, readOnlyMessage: null, isSymlink: false,
      description: '审查改动中的缺陷、回归与测试缺口，输出可执行的修改建议。', catalogDescription: '审查改动中的缺陷、回归与测试缺口，输出可执行的修改建议。', whenToUse: '提交或合并前需要代码评审时。', purpose: '审查改动缺陷、回归风险与测试缺口。', triggerHints: ['提交前需要代码评审时', '手动输入 /code-review'],
      structure: { layout: 'directory', hasScripts: false, hasReferences: true, hasAssets: false, headings: ['评审清单', '风险分级'] }, badges: ['含参考文档'], footprint: footprint(86, 1500, 5200, 2, false),
    },
    {
      id: 'user-dsh::code-review', name: 'code-review', source: 'user-dsh', sourceLabel: '全局技能 (~/.dsh/skills)', sourceGroup: 'user', provider: 'filesystem', ownerPlugin: null, rank: 400, isOfficial: false, officialKind: null, triggerScenario: '同名技能已被更高优先级来源遮蔽：不进入每轮目录，模型不会自动触发，也不支持手动输入 /code-review 唤起。',
      path: 'C:\\Users\\demo\\.dsh\\skills\\code-review\\SKILL.md（离线演示）', fileSha256: 'demo-review-v1', modelInvocable: true, userInvocable: true, shadowed: true, shadowedBy: 'project-dsh', canToggle: true, readOnlyReason: null, readOnlyMessage: null, isSymlink: false,
      description: '审查改动中的缺陷、回归与测试缺口，输出可执行的修改建议。', catalogDescription: '审查改动中的缺陷、回归与测试缺口，输出可执行的修改建议。', whenToUse: null, purpose: '与工作区版本内容一致的全局副本，当前被遮蔽。', triggerHints: ['同名已被 project-dsh 遮蔽'],
      structure: { layout: 'directory', hasScripts: false, hasReferences: true, hasAssets: false, headings: ['评审清单', '风险分级'] }, badges: ['同名已被遮蔽'], footprint: footprint(86, 1500, 5200, 2, false),
    },
  ]
  items.forEach((skill) => {
    const normalized = normalizeText(skill.description)
    skill.footprint.descriptionOriginalChars = normalized.length
    skill.footprint.descriptionRenderedChars = skill.footprint.descriptionTruncated === true ? 500 : normalized.length
  })
  return items
}

/* M5 离线演示诊断：每次生成报告都按当前内存状态重算，toggle / batch-toggle / undo 后不会出现坏数据。 */
const TRIGGER_CLAUSE = /(?:用于|当|适用|適合|适合|触发|唤起|use when|trigger when|use this when|triggered when|invoke when|when the user)/i

function normalizeText(value) { return String(value || '').replace(/\s+/g, ' ').trim() }

function round1(value) { return Math.round(value * 10) / 10 }

function padTo(text, length) {
  let out = text
  while (out.length < length) out += '补充说明：保持字段命名一致，标注必填项与枚举值。'
  return out.slice(0, length)
}

function cleanSkills() {
  const make = (id, name, source, sourceLabel, sourceGroup, rank, path, residentTokens, bodyTokens, extraBytes, extraFileCount, description) => ({
    id, name, source, sourceLabel, sourceGroup, provider: 'filesystem', ownerPlugin: null, rank,
    path, fileSha256: 'demo-' + name + '-v1', modelInvocable: true, userInvocable: true, shadowed: false, shadowedBy: null, canToggle: true, readOnlyReason: null, readOnlyMessage: null, isSymlink: false,
    isOfficial: false, officialKind: null, triggerScenario: '常驻每轮目录：模型可自动触发，也可手动输入 /' + name + ' 唤起。',
    description, catalogDescription: description, whenToUse: null, purpose: description, triggerHints: ['手动输入 /' + name],
    structure: { layout: 'directory', hasScripts: false, hasReferences: false, hasAssets: false, headings: ['使用说明'] }, badges: [], footprint: footprint(residentTokens, bodyTokens, extraBytes, extraFileCount, false),
  })
  const officialBuiltin = Object.assign(make('bundled::office', 'office', 'bundled', '官方内置技能', 'builtin', 600, '<dsh>/skills/office/SKILL.md（离线演示）', 86, 3260, 24800, 5, '处理办公文档、表格与演示文稿的内置能力，由 DSH 官方提供。'), {
    provider: 'bundled', canToggle: false, readOnlyReason: 'bundled', readOnlyMessage: 'DSH 内置核心技能，只读但如实计入常驻账单。',
    isOfficial: true, officialKind: 'builtin', badges: ['带脚本', '含参考文档', '内置核心'],
    triggerScenario: 'DSH 官方内置技能（只读），常驻每轮目录：模型可自动触发，也可手动输入 /office 唤起。',
  })
  const officialPlugin = Object.assign(make('plugin::auto-review', 'auto-review', 'plugin', '官方插件技能（@deepseek-ai/dsh-experimental-auto-review）', 'plugin', 300, '~/.dsh/plugins/node_modules/@deepseek-ai/dsh-experimental-auto-review/skills/auto-review/SKILL.md（离线演示）', 72, 1240, 3600, 1, '由 DSH 官方实验性自动审查插件附带的技能，用于对改动做二次复核并标注风险点。'), {
    provider: '@deepseek-ai/dsh-experimental-auto-review', ownerPlugin: '@deepseek-ai/dsh-experimental-auto-review', canToggle: false, readOnlyReason: 'plugin-provided', readOnlyMessage: '插件附带技能不能单独改写；请停用或休眠 @deepseek-ai/dsh-experimental-auto-review 插件。',
    isOfficial: true, officialKind: 'plugin', badges: ['含参考文档', '插件附带'],
    triggerScenario: 'DSH 官方插件 @deepseek-ai/dsh-experimental-auto-review 附带技能（只读）：停用或休眠该插件会一并移除；常驻每轮目录，模型可自动触发，也可手动输入 /auto-review 唤起。',
  })
  return [
    make('user-dsh::note-tidy', 'note-tidy', 'user-dsh', '全局技能 (~/.dsh/skills)', 'user', 400, 'C:\\Users\\demo\\.dsh\\skills\\note-tidy\\SKILL.md（离线演示）', 64, 820, 0, 0, '整理零散笔记为结构化待办，简洁无重合无截断。'),
    make('project-dsh::changelog', 'changelog', 'project-dsh', '工作区技能 (.dsh/skills)', 'workspace', 100, 'F:\\workspace\\demo\\.dsh\\skills\\changelog\\SKILL.md（离线演示）', 72, 1100, 2400, 1, '根据提交记录生成发布变更说明，简洁无重合无截断。'),
    officialBuiltin,
    officialPlugin,
  ]
}

/* v0.3.0 离线演示数据：脱敏合成路径、正交四事实字段、规则引用与近 30 天触发记录。 */
function hexOf(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex')
}

function cleanPath(value) {
  return String(value || '')
    .split('C:\\Users\\demo\\.dsh\\plugins\\node_modules').join('~/.dsh/plugins/node_modules')
    .split('C:\\Users\\demo\\.dsh').join('~/.dsh')
    .split('C:\\Users\\demo\\.agents').join('~/.agents')
    .split('C:\\Program Files\\DSH').join('<dsh>')
    .split('F:\\workspace\\demo').join('/workspace/demo-app')
    .split('F:\\skills').join('/workspace/demo-app/extra-skills')
    .split('\\').join('/')
}

function ruleRef(kind, confidence, scope, displayPath, line) {
  return { kind, confidence, scope, displayPath, line }
}

const RULE_SCAN = {
  scannedFiles: ['AGENTS.md', 'sub/AGENTS.md', '~/.dsh/AGENTS.md', '~/.agents/CLAUDE.md'],
  skipped: [],
  incomplete: false,
  scopeLabel: '全局规则 + 当前工作区',
}

const RULE_REFS = {
  'user-dsh::ui-ux-pro-max': [ruleRef('slash', 'high', 'current-workspace', 'AGENTS.md', 14), ruleRef('path', 'high', 'global', '~/.dsh/AGENTS.md', 8)],
  'project-dsh::release-check': [ruleRef('slash', 'high', 'current-workspace', 'AGENTS.md', 22)],
  'project-dsh::deploy-guard': [ruleRef('path', 'high', 'current-workspace', 'sub/AGENTS.md', 5), ruleRef('slash', 'high', 'global', '~/.dsh/AGENTS.md', 8)],
  'user-dsh::api-spec': [ruleRef('name', 'weak', 'global', '~/.agents/CLAUDE.md', 12)],
  'user-dsh::incident-runbook': [ruleRef('slash', 'high', 'global', '~/.dsh/AGENTS.md', 19)],
}

function demoSkill(id, name, source, sourceLabel, sourceGroup, rank, path, resident, body, extraBytes, extraFileCount, description, extra) {
  return Object.assign({
    id, name, source, sourceLabel, sourceGroup, provider: 'filesystem', ownerPlugin: null, rank,
    path, fileSha256: 'demo-' + name + '-v1', modelInvocable: true, userInvocable: true, shadowed: false, shadowedBy: null,
    canToggle: true, readOnlyReason: null, readOnlyMessage: null, isSymlink: false, isOfficial: false, officialKind: null,
    description, catalogDescription: description, whenToUse: null, purpose: description, triggerHints: ['手动输入 /' + name],
    structure: { layout: 'directory', hasScripts: false, hasReferences: false, hasAssets: false, headings: ['使用说明'] },
    badges: [], footprint: footprint(resident, body, extraBytes, extraFileCount, false),
  }, extra || {})
}

function extraSkills() {
  return [
    demoSkill('project-dsh::deploy-guard', 'deploy-guard', 'project-dsh', '工作区技能 (.dsh/skills)', 'workspace', 100, '/workspace/demo-app/.dsh/skills/deploy-guard/SKILL.md（离线演示）', 92, 1400, 4200, 1, '发布前核对灰度开关、回滚预案与监控告警，输出可执行的发布守则。', { protected: true, ageDays: 46, triggerScenario: '常驻每轮目录：模型可自动触发，也可手动输入 /deploy-guard 唤起。' }),
    demoSkill('project-dsh::onboarding-kit', 'onboarding-kit', 'project-dsh', '工作区技能 (.dsh/skills)', 'workspace', 100, '/workspace/demo-app/.dsh/skills/onboarding-kit/SKILL.md（离线演示）', 78, 1150, 2600, 1, '为新成员生成上手路线、环境准备清单与首周任务。', { ageDays: 2, badges: ['新加入'], triggerScenario: '常驻每轮目录：模型可自动触发，也可手动输入 /onboarding-kit 唤起。' }),
    demoSkill('user-dsh::legacy-report', 'legacy-report', 'user-dsh', '全局技能 (~/.dsh/skills)', 'user', 400, '~/.dsh/skills/legacy-report/SKILL.md（离线演示）', 88, 1620, 3100, 1, '生成旧版月报模板；仅供模型按需调用，不支持手动唤起。', { userInvocable: false, ageDays: 120, triggerScenario: '常驻每轮目录：仅模型可自动触发，不支持手动输入 /legacy-report 唤起。' }),
    demoSkill('user-dsh::incident-runbook', 'incident-runbook', 'user-dsh', '全局技能 (~/.dsh/skills)', 'user', 400, '~/.dsh/skills/incident-runbook/SKILL.md（离线演示）', 96, 2050, 5400, 2, '线上故障分级、止血步骤与复盘模板。', { modelInvocable: false, ageDays: 64, badges: ['已休眠'], triggerScenario: '已常驻休眠，不进入每轮目录：仍可手动输入 /incident-runbook 唤起。' }),
    demoSkill('user-dsh::noisy-helper', 'noisy-helper', 'user-dsh', '全局技能 (~/.dsh/skills)', 'user', 400, '~/.dsh/skills/noisy-helper/SKILL.md（离线演示）', 104, 1380, 0, 0, '已被宿主 tool-skill excludedSkills 排除的技能，不计入每轮常驻开销。', { excludedByHost: true, ageDays: 210, triggerScenario: '已被宿主 tool-skill excludedSkills 排除：不进入每轮目录，模型不会自动触发，也不支持手动输入 /noisy-helper 唤起。' }),
  ]
}

function decorateSkills(list) {
  const now = Date.now()
  list.forEach((skill, index) => {
    skill.path = cleanPath(skill.path)
    if (typeof skill.fileSha256 === 'string' && skill.fileSha256) skill.fileSha256 = hexOf(skill.fileSha256)
    if (typeof skill.protected !== 'boolean') skill.protected = false
    if (typeof skill.excludedByHost !== 'boolean') skill.excludedByHost = false
    if (typeof skill.userInvocable !== 'boolean') skill.userInvocable = true
    skill.ruleRefs = RULE_REFS[skill.id] ? RULE_REFS[skill.id].map((ref) => Object.assign({}, ref)) : []
    if (typeof skill.ageDays !== 'number') {
      const local = skill.provider === 'filesystem' && skill.isSymlink !== true
      skill.ageDays = local ? 12 + ((index * 7) % 60) : null
    }
    const created = skill.ageDays === null ? null : new Date(now - skill.ageDays * 86400000).toISOString()
    skill.createdAt = created
    skill.modifiedAt = skill.ageDays === null ? null : new Date(now - Math.max(0, skill.ageDays - 3) * 86400000).toISOString()
  })
}

let protection = { corrupted: false, error: null }
let usageCache = null
let sisterInstalled = true
let installBusy = false

function protectionView() {
  const count = skills.filter((skill) => skill.protected === true).length
  if (protection.corrupted) return { available: false, corrupted: true, count: 0, error: protection.error || '保护名单 JSON 解析失败' }
  return { available: true, corrupted: false, count, error: null }
}

function usageRow(name, modelAttempts, modelSucceeded, modelFailed, modelNotInvocableFailed, manualInvocations, daysAgo) {
  const at = (offset) => new Date(Date.now() - offset * 86400000).toISOString()
  return {
    name, modelAttempts, modelSucceeded, modelFailed, modelNotInvocableFailed, modelOutcomeUnknown: 0, manualInvocations,
    lastAttemptAt: modelAttempts ? at(daysAgo) : null,
    lastSuccessAt: modelSucceeded ? at(daysAgo + 1) : null,
    lastManualAt: manualInvocations ? at(daysAgo + 2) : null,
    lastUsedAt: modelAttempts || manualInvocations ? at(daysAgo) : null,
    attribution: 'name-level',
  }
}

function buildUsage(refresh) {
  const unknown = scenario === 'usage-unknown'
  const cached = Boolean(usageCache) && !refresh && Date.now() - usageCache.at < USAGE_TTL_MS
  if (cached) return Object.assign({}, usageCache.payload, { cached: true })
  const rows = {}
  if (scenario === 'clean') {
    rows['note-tidy'] = usageRow('note-tidy', 4, 4, 0, 0, 2, 3)
    rows['changelog'] = usageRow('changelog', 6, 6, 0, 0, 5, 1)
  } else {
    rows['ui-ux-pro-max'] = usageRow('ui-ux-pro-max', 12, 11, 1, 0, 4, 1)
    rows['release-check'] = usageRow('release-check', 6, 6, 0, 0, 2, 2)
    rows['api-spec'] = usageRow('api-spec', 3, 2, 1, 0, 0, 5)
    rows['code-review'] = usageRow('code-review', 9, 9, 0, 0, 5, 1)
    rows['meeting-notes'] = usageRow('meeting-notes', 0, 0, 0, 0, 7, 4)
    rows['brainstorming'] = usageRow('brainstorming', 4, 4, 0, 0, 1, 6)
    rows['office'] = usageRow('office', 2, 2, 0, 0, 0, 9)
    rows['deploy-guard'] = usageRow('deploy-guard', 5, 5, 0, 0, 3, 2)
    rows['incident-runbook'] = usageRow('incident-runbook', 3, 0, 3, 3, 1, 1)
    rows['legacy-report'] = usageRow('legacy-report', 1, 1, 0, 0, 0, 8)
  }
  const payload = {
    ok: true,
    generatedAt: new Date().toISOString(),
    cached: false,
    windowDays: 30,
    coverage: unknown
      ? { status: 'unknown', unknown: true, truncated: false, sessionsScanned: 0, maxSessions: 300, eventsScanned: 0, maxTotalEvents: 300000, oldestSessionAt: null, windowCoveredDays: 0, reason: '宿主未提供会话查询（离线演示）', note: '仅统计本地技能元数据与结构化触发记录，绝不读取聊天消息正文。' }
      : { status: 'complete', unknown: false, truncated: false, sessionsScanned: 42, maxSessions: 300, eventsScanned: 8600, maxTotalEvents: 300000, oldestSessionAt: new Date(Date.now() - 28 * 86400000).toISOString(), windowCoveredDays: 28, reason: null, note: '仅统计宿主可枚举会话中的 skill 工具调用与 /技能名 手动唤起，不读取消息正文，不含文件直读。' },
    bySkillName: unknown ? {} : rows,
    unknownNameCalls: unknown || scenario === 'clean' ? [] : [{ name: 'ghost-skill', attempts: 2, lastAttemptAt: new Date(Date.now() - 4 * 86400000).toISOString() }],
  }
  usageCache = { at: Date.now(), payload }
  return payload
}

function guardProtection(response, targets, hibernating) {
  const ids = targets.map((skill) => skill.id)
  /* 保护名单损坏只拦截「会进入休眠态」的写操作：恢复常驻（hibernating === false）必须正常放行。 */
  if (protection.corrupted && hibernating === true) {
    sendError(response, 503, 'PROTECTION_UNAVAILABLE', '保护名单文件已损坏，无法确认保护锁，已拒绝本次休眠写操作；恢复常驻不受影响，请先在顶部横幅备份并重置保护名单。', { failedItems: ids })
    return true
  }
  const blocked = targets.filter((skill) => skill.protected === true && hibernating)
  if (blocked.length) {
    sendError(response, 409, 'PROTECTED_SKILL', '受保护锁保护的技能不能被休眠，本次未修改任何技能文件。', { failedItems: blocked.map((skill) => ({ id: skill.id, name: skill.name, reason: 'protected' })) })
    return true
  }
  return false
}

const OVERLAP_TEMPLATES = [
  {
    id: 'overlap-domain-frontend-design',
    kind: 'domain-overlap',
    domainId: 'frontend-design',
    title: '多个常驻技能覆盖相似的前端界面设计触发面',
    reason: '这些常驻技能在每轮注入的目录描述或触发条件中命中了相同的界面设计特征，模型可能同时纠结调用哪一个。',
    keepWhen: '若一个侧重规范审查、另一个侧重页面出稿，或工作区与全局有明确分工，可保留多个。',
    matchedFeatures: ['前端界面设计', '组件与页面布局'],
    similarity: 0.46,
    memberIds: ['plugin::frontend-design', 'user-dsh::ui-ux-pro-max'],
  },
  {
    id: 'overlap-semantic-release-api',
    kind: 'semantic-overlap',
    domainId: null,
    title: '两个本地技能都在核对「变更能否安全交付」',
    reason: '这两个本地技能在目录描述与触发条件中共享了变更核对与清单输出特征，模型可能同时纠结调用哪一个。',
    keepWhen: '若一个只管接口规范、另一个只管发布流程，且触发描述已写清边界，可保留多个。',
    matchedFeatures: ['变更核对清单', '交付前检查'],
    similarity: 0.41,
    memberIds: ['project-dsh::release-check', 'user-dsh::api-spec'],
  },
]

function residentTokensOf(skill) { return Number(skill.footprint && skill.footprint.residentTokens) || 0 }

function buildOverlapGroups(views) {
  const byId = new Map(views.map((skill) => [skill.id, skill]))
  const groups = []
  OVERLAP_TEMPLATES.forEach((template) => {
    const members = template.memberIds.map((id) => byId.get(id)).filter((skill) => skill && !skill.shadowed && skill.modelInvocable)
    if (members.length < 2) return
    const hasReadonly = members.some((skill) => skill.canToggle !== true)
    const hasWritable = members.some((skill) => skill.canToggle === true)
    const roles = new Map()
    members.forEach((skill) => {
      if (hasReadonly && hasWritable) roles.set(skill.id, skill.canToggle === true ? 'local-candidate' : 'readonly-anchor')
      else if (hasWritable) roles.set(skill.id, 'peer')
      else roles.set(skill.id, 'readonly-anchor')
    })
    const sorted = members.slice().sort((left, right) => {
      const leftAnchor = roles.get(left.id) === 'readonly-anchor' ? 0 : 1
      const rightAnchor = roles.get(right.id) === 'readonly-anchor' ? 0 : 1
      if (leftAnchor !== rightAnchor) return leftAnchor - rightAnchor
      return residentTokensOf(right) - residentTokensOf(left) || left.name.localeCompare(right.name)
    })
    const writable = sorted.filter((skill) => roles.get(skill.id) !== 'readonly-anchor')
    const total = sorted.reduce((sum, skill) => sum + residentTokensOf(skill), 0)
    const potentialSavableTokens = !writable.length ? 0 : hasReadonly ? writable.reduce((sum, skill) => sum + residentTokensOf(skill), 0) : total - Math.max.apply(null, writable.map(residentTokensOf))
    let severity = 'medium'
    if (!writable.length) severity = 'info'
    else if (template.kind === 'trigger-collision' || (hasReadonly && potentialSavableTokens >= 100)) severity = 'high'
    groups.push({
      id: template.id, kind: template.kind, severity, domainId: template.domainId, title: template.title, reason: template.reason, keepWhen: template.keepWhen,
      matchedFeatures: template.matchedFeatures.slice(), similarity: template.similarity,
      members: sorted.map((skill) => ({
        id: skill.id, name: skill.name, source: skill.source, sourceLabel: skill.sourceLabel, sourceGroup: skill.sourceGroup,
        status: skill.status, canToggle: skill.canToggle === true, residentTokens: residentTokensOf(skill), role: roles.get(skill.id),
      })),
      writableMemberCount: writable.length,
      readonlyMemberCount: sorted.length - writable.length,
      potentialSavableTokens,
    })
  })
  const rank = { high: 0, medium: 1, info: 2 }
  groups.sort((left, right) => (rank[left.severity] - rank[right.severity]) || (right.potentialSavableTokens - left.potentialSavableTokens) || left.id.localeCompare(right.id))
  return groups
}

function buildBudget(views) {
  const active = views.filter((skill) => !skill.shadowed && skill.modelInvocable)
  const totalResidentLineTokens = active.reduce((sum, skill) => sum + residentTokensOf(skill), 0)
  const topResident = active.filter((skill) => residentTokensOf(skill) > 0)
    .sort((left, right) => residentTokensOf(right) - residentTokensOf(left) || left.name.localeCompare(right.name))
    .slice(0, 5)
    .map((skill) => ({
      id: skill.id, name: skill.name, sourceLabel: skill.sourceLabel, status: skill.status, canToggle: skill.canToggle === true,
      residentTokens: residentTokensOf(skill),
      sharePercent: totalResidentLineTokens ? round1(residentTokensOf(skill) / totalResidentLineTokens * 100) : 0,
    }))
  const topSum = topResident.reduce((sum, item) => sum + item.residentTokens, 0)
  const truncationRisks = active.filter((skill) => skill.footprint && skill.footprint.descriptionTruncated === true).map((skill) => {
    const normalized = normalizeText(skill.description)
    const lostSegment = normalized.slice(500)
    const originalChars = normalized.length
    const lostTriggerClauses = lostSegment.split(/[。；;\n!?！？]+/).map((clause) => clause.trim()).filter((clause) => clause && TRIGGER_CLAUSE.test(clause)).slice(0, 3).map((clause) => clause.slice(0, 90))
    const triggerLost = lostTriggerClauses.length > 0
    return {
      id: skill.id, name: skill.name, sourceLabel: skill.sourceLabel, status: skill.status, canToggle: skill.canToggle === true,
      originalChars, lostChars: Math.max(0, originalChars - 500), lostTriggerClauses, triggerLost, severity: triggerLost ? 'high' : 'medium',
    }
  }).sort((left, right) => (right.triggerLost === true) - (left.triggerLost === true) || right.lostChars - left.lostChars || left.name.localeCompare(right.name))
  const nearLimitSkills = active.filter((skill) => skill.footprint && skill.footprint.descriptionTruncated !== true && Number(skill.footprint.descriptionOriginalChars) >= 420)
    .map((skill) => {
      const originalChars = Number(skill.footprint.descriptionOriginalChars) || 0
      return { id: skill.id, name: skill.name, sourceLabel: skill.sourceLabel, status: skill.status, canToggle: skill.canToggle === true, originalChars, remainingChars: 500 - originalChars }
    })
    .sort((left, right) => left.remainingChars - right.remainingChars || left.name.localeCompare(right.name))
  return {
    totalResidentLineTokens,
    topResident,
    topResidentSharePercent: totalResidentLineTokens ? Math.min(100, round1(topSum / totalResidentLineTokens * 100)) : 0,
    truncationRisks,
    nearLimitSkills,
  }
}

function buildShadowChains(views) {
  const byName = new Map()
  views.forEach((skill) => {
    if (!byName.has(skill.name)) byName.set(skill.name, [])
    byName.get(skill.name).push(skill)
  })
  const chains = []
  byName.forEach((members, name) => {
    if (members.length < 2 || !members.some((skill) => skill.shadowed === true)) return
    const winner = members.filter((skill) => skill.shadowed !== true)[0]
    if (!winner) return
    const losers = members.filter((skill) => skill.shadowed === true).sort((left, right) => left.rank - right.rank || left.id.localeCompare(right.id))
    const mappedLosers = losers.map((skill) => {
      const winnerSha = typeof winner.fileSha256 === 'string' && winner.fileSha256 ? winner.fileSha256 : null
      const loserSha = typeof skill.fileSha256 === 'string' && skill.fileSha256 ? skill.fileSha256 : null
      const sameContentAsWinner = winnerSha && loserSha ? winnerSha === loserSha : null
      return {
        id: skill.id, source: skill.source, sourceLabel: skill.sourceLabel, rank: skill.rank, status: 'shadowed', path: skill.path,
        potentialResidentTokens: Number(skill.footprint && skill.footprint.potentialResidentTokens) || 0, canToggle: skill.canToggle === true, sameContentAsWinner,
      }
    })
    const allSameContent = mappedLosers.every((loser) => loser.sameContentAsWinner === true) ? true : mappedLosers.some((loser) => loser.sameContentAsWinner === false) ? false : null
    const difference = allSameContent === true ? '文件内容完全一致，可安心清理冗余副本。' : allSameContent === false ? '内容不同，低优先级版本当前不会生效。' : '含虚拟或无哈希来源，无法比对文件内容。'
    chains.push({
      name,
      winner: { id: winner.id, source: winner.source, sourceLabel: winner.sourceLabel, rank: winner.rank, status: winner.status, path: winner.path, residentTokens: residentTokensOf(winner), canToggle: winner.canToggle === true },
      losers: mappedLosers,
      allSameContent,
      explanation: winner.sourceLabel + '（rank ' + winner.rank + '）优先级高于' + mappedLosers.map((loser) => loser.sourceLabel + '（rank ' + loser.rank + '）').join('、') + '，后者已被遮蔽。' + difference,
    })
  })
  chains.sort((left, right) => right.losers.length - left.losers.length || left.name.localeCompare(right.name))
  return chains
}

function buildDiagnostics(views) {
  const overlapGroups = buildOverlapGroups(views)
  const budget = buildBudget(views)
  const shadowChains = buildShadowChains(views)
  const overlapSkillIds = []
  const seen = new Set()
  overlapGroups.forEach((group) => group.members.forEach((member) => { if (!seen.has(member.id)) { seen.add(member.id); overlapSkillIds.push(member.id) } }))
  const counted = new Set()
  let overlapSavableTokens = 0
  overlapGroups.forEach((group) => {
    const writable = group.members.filter((member) => member.role !== 'readonly-anchor')
    if (!writable.length) return
    const keepId = group.members.some((member) => member.role === 'local-candidate') ? null : writable.slice().sort((left, right) => right.residentTokens - left.residentTokens)[0].id
    writable.forEach((member) => {
      if (member.id === keepId || counted.has(member.id)) return
      counted.add(member.id)
      overlapSavableTokens += member.residentTokens
    })
  })
  const truncationRiskCount = budget.truncationRisks.length
  const triggerLostCount = budget.truncationRisks.filter((risk) => risk.triggerLost === true).length
  return {
    overlapGroups,
    overlapTruncated: false,
    overlapSkillIds,
    budget,
    shadowChains,
    summary: {
      overlapGroupCount: overlapGroups.length,
      overlapSkillCount: overlapSkillIds.length,
      overlapSavableTokens,
      truncationRiskCount,
      triggerLostCount,
      nearLimitCount: budget.nearLimitSkills.length,
      shadowChainCount: shadowChains.length,
      totalDiagnosticCount: overlapGroups.length + truncationRiskCount + shadowChains.length,
    },
  }
}

function attachDiagnostics(views) {
  const diagnostics = buildDiagnostics(views)
  const groupIds = new Map()
  diagnostics.overlapGroups.forEach((group) => group.members.forEach((member) => {
    if (!groupIds.has(member.id)) groupIds.set(member.id, [])
    groupIds.get(member.id).push(group.id)
  }))
  const lostIds = new Set(diagnostics.budget.truncationRisks.filter((risk) => risk.triggerLost === true).map((risk) => risk.id))
  views.forEach((skill) => {
    skill.overlapGroupIds = groupIds.get(skill.id) || []
    skill.triggerLostByTruncation = lostIds.has(skill.id)
  })
  return diagnostics
}

let scenario = 'standard'
let skills = []
let snapshots = []
let snapshotSerial = 0
let skillConflictArmed = false
let undoConflictArmed = false
let registryComplete = true

function createSnapshot(changes, summary) {
  snapshotSerial += 1
  const snapshot = {
    id: 'snap-demo-' + Date.now().toString(36) + '-' + snapshotSerial,
    createdAt: new Date().toISOString(),
    changes: clone(changes),
    summary,
    restored: false,
  }
  snapshots.push(snapshot)
  if (snapshots.length > MAX_SNAPSHOTS) snapshots.splice(0, snapshots.length - MAX_SNAPSHOTS)
  return snapshot
}

function resetDemo(nextScenario) {
  scenario = SCENARIOS.includes(nextScenario) ? nextScenario : 'standard'
  skills = scenario === 'clean' ? cleanSkills() : baseSkills().concat(scenario === 'incomplete' ? [] : extraSkills())
  decorateSkills(skills)
  snapshots = []
  snapshotSerial = 0
  skillConflictArmed = scenario === 'conflict'
  undoConflictArmed = scenario === 'conflict'
  registryComplete = scenario !== 'incomplete'
  protection = { corrupted: scenario === 'protection-corrupt', error: scenario === 'protection-corrupt' ? '保护名单 JSON 解析失败' : null }
  usageCache = null
  sisterInstalled = scenario !== 'uninstalled'
  installBusy = false
  if (scenario === 'conflict') {
    const snapshot = createSnapshot([{ id: 'user-dsh::ui-ux-pro-max', hibernated: false }], '常驻休眠 ui-ux-pro-max')
    const target = skills.find((skill) => skill.id === 'user-dsh::ui-ux-pro-max')
    target.modelInvocable = false
    target.fileSha256 = hexOf('demo-after-external-edit')
    snapshot.createdAt = new Date().toISOString()
  }
}

resetDemo()

function statusFor(skill) {
  if (skill.shadowed) return 'shadowed'
  if (skill.excludedByHost === true) return 'excluded'
  if (!skill.modelInvocable) return 'hibernated'
  return skill.canToggle ? 'resident' : 'readonly'
}

function latestSnapshot() {
  for (let index = snapshots.length - 1; index >= 0; index -= 1) {
    if (!snapshots[index].restored) {
      return { id: snapshots[index].id, createdAt: snapshots[index].createdAt, count: snapshots[index].changes.length, summary: snapshots[index].summary }
    }
  }
  return null
}

function triggerScenarioFor(skill) {
  const slash = '/' + skill.name
  const refs = Array.isArray(skill.ruleRefs) ? skill.ruleRefs.length : 0
  const suffix = refs > 0 && skill.shadowed !== true && skill.excludedByHost !== true && skill.status !== 'shadowed' && skill.status !== 'excluded'
    ? ' 已被官方规则文件引用（' + refs + ' 处），在对应范围内可能被规则显式引导触发。'
    : ''
  if (skill.shadowed === true || skill.status === 'shadowed') return '同名已被高优先级来源（' + (skill.shadowedBy || '其他目录') + '）遮蔽，当前不会进入每轮目录，也不会被触发。'
  if (skill.excludedByHost === true || skill.status === 'excluded') return '已被宿主 tool-skill 的 excludedSkills 配置排除，不进入每轮目录（常驻 0）。'
  if (skill.isOfficial === true) {
    if (skill.officialKind === 'builtin') return 'DSH 官方内置技能，每轮常驻技能目录；模型匹配对应任务时自动触发，也可输入 ' + slash + ' 手动唤起（只读）。' + suffix
    return '官方插件（' + (skill.ownerPlugin || '@deepseek-ai/dsh') + '）附带技能，随插件启用进入每轮目录，模型匹配任务时自动触发或输入 ' + slash + ' 手动唤起；停用插件可一并移除。' + suffix
  }
  if (skill.sourceGroup === 'plugin' || skill.readOnlyReason === 'plugin-provided') {
    return '插件（' + (skill.ownerPlugin || skill.provider || '插件') + '）附带技能，随插件启用进入每轮目录，模型匹配任务时自动触发或输入 ' + slash + ' 手动唤起；停用插件可一并移除。' + suffix
  }
  if (skill.status === 'hibernated' || skill.modelInvocable === false) {
    if (skill.userInvocable === false) return '本地技能已休眠且不支持 ' + slash + ' 手动唤起，恢复常驻前将无法被模型或斜杠命令触发。' + suffix
    return '本地技能已常驻休眠（不占每轮目录），需要时在聊天中输入 ' + slash + ' 手动唤起。' + suffix
  }
  if (skill.userInvocable === false) return '本地常驻技能，仅由模型在匹配任务时自动触发，不支持 ' + slash + ' 手动唤起。' + suffix
  return '本地常驻技能，每轮进入技能目录由模型按需自动触发，也可输入 ' + slash + ' 手动唤起。' + suffix
}

function buildReport() {
  const views = skills.map((skill) => {
    const view = clone(skill)
    view.status = statusFor(view)
    view.triggerScenario = triggerScenarioFor(view)
    if (view.shadowed || view.excludedByHost === true) {
      view.footprint.residentTokens = 0
      view.footprint.residentChars = 0
    } else if (!view.modelInvocable) {
      view.footprint.potentialResidentTokens = view.footprint.potentialResidentTokens || 74
      view.footprint.residentTokens = 0
      view.footprint.residentChars = 0
    }
    return view
  })
  const order = { resident: 0, readonly: 1, excluded: 2, hibernated: 3, shadowed: 4 }
  views.sort((left, right) => {
    const group = order[left.status] - order[right.status]
    if (group) return group
    const leftTokens = left.status === 'hibernated' ? left.footprint.potentialResidentTokens : left.footprint.residentTokens
    const rightTokens = right.status === 'hibernated' ? right.footprint.potentialResidentTokens : right.footprint.residentTokens
    return rightTokens - leftTokens || right.footprint.bodyTokens - left.footprint.bodyTokens || left.name.localeCompare(right.name)
  })
  const shown = registryComplete ? views : views.slice(0, 3)
  const resident = shown.filter((skill) => !skill.shadowed && skill.status !== 'excluded' && skill.modelInvocable)
  const hibernated = shown.filter((skill) => skill.status === 'hibernated')
  const wrapperTokens = resident.length ? 185 : 0
  const totalResidentTokens = resident.reduce((sum, skill) => sum + skill.footprint.residentTokens, 0)
  const diagnostics = attachDiagnostics(shown)
  return {
    version: '0.3.3',
    generatedAt: new Date().toISOString(),
    diagnostics,
    host: {
      profileName: 'desktop', dshHome: '~/.dsh（离线演示）', workspaceRoot: '/workspace/demo-app', registryAvailable: true, registryComplete,
      sisterPlugin: { packageName: 'dsh-plugin-slim', installed: sisterInstalled, installCommand: 'dsh plugin --profile desktop add dsh-plugin-slim', canDirectInstall: true, directInstallReason: 'ok' },
    },
    protection: protectionView(),
    ruleScan: clone(RULE_SCAN),
    summary: {
      totalSkills: shown.length,
      excludedSkills: shown.filter((skill) => skill.status === 'excluded').length,
      activeResidentSkills: resident.length,
      hibernatedSkills: hibernated.length,
      shadowedSkills: shown.filter((skill) => skill.shadowed).length,
      writableSkills: shown.filter((skill) => skill.canToggle).length,
      readOnlySkills: shown.filter((skill) => !skill.canToggle).length,
      truncatedDescriptions: shown.filter((skill) => skill.footprint.descriptionTruncated).length,
      totalResidentChars: resident.reduce((sum, skill) => sum + skill.footprint.residentChars, 0),
      totalResidentTokens,
      catalogWrapperChars: resident.length ? 612 : 0,
      catalogWrapperTokens: wrapperTokens,
      totalCatalogTokens: totalResidentTokens + wrapperTokens,
      writableResidentTokens: resident.filter((skill) => skill.canToggle).reduce((sum, skill) => sum + skill.footprint.residentTokens, 0),
      savedResidentTokens: hibernated.reduce((sum, skill) => sum + skill.footprint.potentialResidentTokens, 0),
      totalBodyChars: shown.reduce((sum, skill) => sum + skill.footprint.bodyChars, 0),
      totalBodyTokens: shown.reduce((sum, skill) => sum + skill.footprint.bodyTokens, 0),
      totalOnDemandBytes: shown.reduce((sum, skill) => sum + skill.footprint.totalOnDemandBytes, 0),
    },
    roots: [
      { source: 'project-dsh', label: '工作区技能 (.dsh/skills)', path: '/workspace/demo-app/.dsh/skills', exists: true, writable: true, skillCount: 3 },
      { source: 'user-dsh', label: '全局技能 (~/.dsh/skills)', path: '~/.dsh/skills', exists: true, writable: true, skillCount: 5 },
    ],
    skills: shown,
    latestSnapshot: latestSnapshot(),
    warnings: scenario === 'conflict' ? ['演示：下一次技能写入和下一次撤销会分别触发乐观锁冲突；重新体检可解除对应演示冲突。'] : [],
  }
}

function commonHeaders(contentType) {
  return { 'content-type': contentType, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' }
}

function sendJson(response, status, value) {
  response.writeHead(status, commonHeaders('application/json; charset=utf-8'))
  response.end(JSON.stringify(value))
}

function sendError(response, status, code, error, extra) {
  sendJson(response, status, Object.assign({ ok: false, code, error }, extra || {}))
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let size = 0
    let text = ''
    request.setEncoding('utf8')
    request.on('data', (chunk) => {
      size += Buffer.byteLength(chunk)
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('请求体超过 64 KiB。'), { code: 'BODY_TOO_LARGE' }))
        request.destroy()
        return
      }
      text += chunk
    })
    request.on('end', () => {
      try {
        const value = text ? JSON.parse(text) : {}
        if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('not object')
        resolve(value)
      } catch (_) {
        reject(Object.assign(new Error('请求体必须是 JSON 对象。'), { code: 'INVALID_JSON' }))
      }
    })
    request.on('error', reject)
  })
}

/* userInvocable === false 的技能休眠后彻底无法手动唤起：Mock 必须与真实后端一样给诚实提示，绝不写「仍可输入 /... 手动唤起」。 */
function honestHotReloadHint(targets, hibernated) {
  const list = Array.isArray(targets) ? targets.filter(Boolean) : []
  const blocked = hibernated === true ? list.filter((skill) => skill.userInvocable === false) : []
  if (!blocked.length) return HOT_RELOAD_HINT
  return '已写入 SKILL.md 头部 disable-model-invocation；DSH 文件监听会自动热更新，无需重启。其中 ' + blocked.length + ' 个技能不支持 /技能名 手动唤起，休眠后需恢复常驻才能再次触发。'
}

function responseWithReport(value, hint) {
  return Object.assign({ ok: true, hotReloadHint: typeof hint === 'string' && hint ? hint : HOT_RELOAD_HINT, report: buildReport() }, value || {})
}

function findSkill(id) {
  return skills.find((skill) => skill.id === id)
}

function nextHash(skill) {
  return hexOf(String(skill.fileSha256 || skill.id) + ':' + (snapshotSerial + 1) + ':' + Date.now())
}

async function handlePost(request, response, route, demoMode) {
  if (!String(request.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
    sendError(response, 415, 'JSON_REQUIRED', '请使用 application/json 提交请求。')
    return
  }
  let body
  try {
    body = await readJson(request)
  } catch (error) {
    sendError(response, error.code === 'BODY_TOO_LARGE' ? 413 : 400, error.code || 'INVALID_JSON', error.message)
    return
  }

  if (scenario === 'conflict' && route === 'batch-toggle') {
    sendError(response, 403, 'HOST_IDENTITY_UNVERIFIED', '无法确认宿主身份，已拒绝本次写入；请从 DSH 面板内操作，或升级 DSH 后重试。')
    return
  }

  if (route === 'toggle') {
    if (typeof body.id !== 'string' || !body.id || typeof body.hibernated !== 'boolean') {
      sendError(response, 400, 'INVALID_INPUT', 'id 必须是非空字符串，hibernated 必须是布尔值。')
      return
    }
    const skill = findSkill(body.id)
    if (!skill) {
      sendError(response, 404, 'SKILL_NOT_FOUND', '没有找到这个技能。')
      return
    }
    if (!skill.canToggle) {
      sendError(response, 403, 'READONLY_SKILL', skill.readOnlyMessage || '这个技能是只读的，不能切换。')
      return
    }
    if (guardProtection(response, [skill], body.hibernated === true)) return
    if ((scenario === 'conflict' && skillConflictArmed) || (body.expectedSha256 && body.expectedSha256 !== skill.fileSha256)) {
      skillConflictArmed = false
      sendError(response, 409, 'SKILL_CONFLICT', 'SKILL.md 在体检后被外部修改，本次未写入。请重新体检后再试。', { detail: 'expectedSha256 与当前文件哈希不一致（离线冲突演示）' })
      return
    }
    if (skill.modelInvocable === !body.hibernated) {
      sendJson(response, 200, responseWithReport({ snapshotId: null, applied: { id: skill.id, name: skill.name, hibernated: body.hibernated }, changed: false }, honestHotReloadHint([skill], body.hibernated === true)))
      return
    }
    const snapshot = createSnapshot([{ id: skill.id, hibernated: !skill.modelInvocable }], body.hibernated ? '常驻休眠 ' + skill.name : '恢复常驻 ' + skill.name)
    skill.modelInvocable = !body.hibernated
    skill.fileSha256 = nextHash(skill)
    sendJson(response, 200, responseWithReport({ snapshotId: snapshot.id, applied: { id: skill.id, name: skill.name, hibernated: body.hibernated }, changed: true }, honestHotReloadHint([skill], body.hibernated === true)))
    return
  }

  if (route === 'batch-toggle') {
    if (!Array.isArray(body.ids) || body.ids.length < 1 || body.ids.length > 100 || body.ids.some((id) => typeof id !== 'string' || !id) || new Set(body.ids).size !== body.ids.length || typeof body.hibernated !== 'boolean') {
      sendError(response, 400, 'INVALID_INPUT', 'ids 必须是 1–100 个去重字符串，hibernated 必须是布尔值。')
      return
    }
    const selected = body.ids.map(findSkill)
    const missing = body.ids.filter((id) => !findSkill(id))
    if (missing.length) {
      sendError(response, 404, 'SKILL_NOT_FOUND', '批量操作中有技能不存在，整批未修改。', { failedItems: missing })
      return
    }
    const readonly = selected.filter((skill) => !skill.canToggle).map((skill) => ({ id: skill.id, name: skill.name, reason: skill.readOnlyReason }))
    if (readonly.length) {
      sendError(response, 403, 'READONLY_SKILL', '批量操作中有只读技能，整批未修改。', { failedItems: readonly })
      return
    }
    if (typeof body.expectedHashes !== 'undefined') {
      if (!body.expectedHashes || typeof body.expectedHashes !== 'object' || Array.isArray(body.expectedHashes)) {
        sendError(response, 400, 'INVALID_INPUT', 'expectedHashes 必须是 { 技能 id: 文件哈希 } 映射。')
        return
      }
      /* 与真实后端对齐：非空 expectedHashes 必须与 ids 精确覆盖且每个值都是 64 位 hex，否则 400。 */
      const hashKeys = Object.keys(body.expectedHashes)
      if (hashKeys.length > 0) {
        const idSet = new Set(body.ids)
        const coversExactly = hashKeys.length === idSet.size && hashKeys.every((key) => idSet.has(key)) && !body.ids.some((id) => !Object.prototype.hasOwnProperty.call(body.expectedHashes, id))
        const allHex = hashKeys.every((key) => typeof body.expectedHashes[key] === 'string' && /^[0-9a-fA-F]{64}$/.test(body.expectedHashes[key]))
        if (!coversExactly || !allHex) {
          sendError(response, 400, 'INVALID_INPUT', 'expectedHashes 必须与 ids 精确覆盖，且每个值都是 64 位十六进制文件哈希。')
          return
        }
      }
      const stale = selected.filter((skill) => hashKeys.length > 0 && body.expectedHashes[skill.id] !== skill.fileSha256)
      if (stale.length) {
        sendError(response, 409, 'SKILL_CONFLICT', '批量写入前检测到外部修改，整批未写入。请重新体检后再试。', { failedItems: stale.map((skill) => ({ id: skill.id, name: skill.name, reason: 'hash-mismatch' })) })
        return
      }
    }
    if (guardProtection(response, selected, body.hibernated === true)) return
    if (scenario === 'conflict' && skillConflictArmed) {
      skillConflictArmed = false
      sendError(response, 409, 'SKILL_CONFLICT', '批量写入前检测到外部修改，整批未写入。', { failedItems: body.ids })
      return
    }
    const changing = selected.filter((skill) => skill.modelInvocable !== !body.hibernated)
    if (!changing.length) {
      sendJson(response, 200, responseWithReport({ snapshotId: null, applied: [], changedCount: 0 }, honestHotReloadHint(selected, body.hibernated === true)))
      return
    }
    const snapshot = createSnapshot(changing.map((skill) => ({ id: skill.id, hibernated: !skill.modelInvocable })), (body.hibernated ? '批量常驻休眠 ' : '批量恢复常驻 ') + changing.length + ' 个技能')
    changing.forEach((skill) => {
      skill.modelInvocable = !body.hibernated
      skill.fileSha256 = nextHash(skill)
    })
    sendJson(response, 200, responseWithReport({
      snapshotId: snapshot.id,
      applied: changing.map((skill) => ({ id: skill.id, name: skill.name, hibernated: body.hibernated })),
      changedCount: changing.length,
    }, honestHotReloadHint(changing, body.hibernated === true)))
    return
  }

  if (route === 'undo') {
    if (typeof body.snapshotId !== 'undefined' && (typeof body.snapshotId !== 'string' || !body.snapshotId)) {
      sendError(response, 400, 'INVALID_INPUT', 'snapshotId 必须是非空字符串。')
      return
    }
    let snapshot = body.snapshotId ? snapshots.find((item) => item.id === body.snapshotId) : null
    if (!body.snapshotId) {
      for (let index = snapshots.length - 1; index >= 0; index -= 1) {
        if (!snapshots[index].restored) { snapshot = snapshots[index]; break }
      }
    }
    if (!snapshot) {
      sendError(response, 404, 'SNAPSHOT_NOT_FOUND', '没有可撤销的快照。')
      return
    }
    if (scenario === 'conflict' && undoConflictArmed && !snapshot.restored) {
      undoConflictArmed = false
      sendError(response, 409, 'UNDO_CONFLICT', '快照写入后文件又被外部编辑，为避免覆盖新改动，本次未回滚。', { canForceRevert: false, snapshotId: snapshot.id })
      return
    }
    if (!snapshot.restored) {
      const undoTargets = snapshot.changes.map((change) => findSkill(change.id)).filter(Boolean)
      const wouldHibernate = undoTargets.filter((skill, index) => snapshot.changes[index] && snapshot.changes[index].hibernated === true)
      if (guardProtection(response, wouldHibernate, true)) return
      snapshot.changes.forEach((change) => {
        const skill = findSkill(change.id)
        if (skill) {
          skill.modelInvocable = !change.hibernated
          skill.fileSha256 = nextHash(skill)
        }
      })
      snapshot.restored = true
    }
    sendJson(response, 200, responseWithReport({ restoredSnapshotId: snapshot.id, restoredCount: snapshot.changes.length, hotReloadHint: '已还原 SKILL.md 原始头部配置；DSH 会自动热更新，无需重启。' }))
    return
  }

  if (route === 'protect') {
    if (typeof body.id !== 'string' || !body.id || typeof body.protected !== 'boolean') {
      sendError(response, 400, 'INVALID_INPUT', 'id 必须是非空字符串，protected 必须是布尔值。')
      return
    }
    if (protection.corrupted) {
      sendError(response, 503, 'PROTECTION_UNAVAILABLE', '保护名单文件已损坏，无法读写保护锁；请先备份并重置保护名单。')
      return
    }
    const skill = findSkill(body.id)
    if (!skill) {
      sendError(response, 404, 'SKILL_NOT_FOUND', '没有找到这个技能。')
      return
    }
    if (!skill.canToggle || !skill.path) {
      sendError(response, 403, 'READONLY_SKILL', skill.readOnlyMessage || '只有拥有真实路径的本地可写技能可以加保护锁。')
      return
    }
    skill.protected = body.protected
    sendJson(response, 200, { ok: true, id: skill.id, protected: skill.protected, report: buildReport() })
    return
  }

  if (route === 'protect-reset') {
    if (body.confirm !== true) {
      sendError(response, 400, 'INVALID_INPUT', '重置保护名单必须显式提交 confirm: true。')
      return
    }
    protection = { corrupted: false, error: null }
    skills.forEach((skill) => { skill.protected = false })
    sendJson(response, 200, { ok: true, reset: true, backup: 'protected.corrupt.' + Date.now() + '.json（离线演示）', report: buildReport() })
    return
  }

  if (route === 'install-sister') {
    /* 后端完全忽略请求体：包名硬编码为 dsh-plugin-slim。 */
    if (installBusy) {
      sendError(response, 409, 'INSTALL_BUSY', '已有一次插件安装在后台进行。')
      return
    }
    if (demoMode === 'busy') {
      sendError(response, 409, 'INSTALL_BUSY', '已有一次插件安装在后台进行。')
      return
    }
    if (demoMode === 'unsupported') {
      sendError(response, 501, 'INSTALL_UNSUPPORTED', '当前 DSH 宿主不支持一键安装（pluginManager.installBundle 不可用）。', { installCommand: 'dsh plugin --profile desktop add dsh-plugin-slim' })
      return
    }
    if (sisterInstalled) {
      sendError(response, 409, 'ALREADY_INSTALLED', '轻装 · 插件已经安装过，无需重复安装。', { sisterPlugin: { packageName: 'dsh-plugin-slim', installed: true, installCommand: 'dsh plugin --profile desktop add dsh-plugin-slim' } })
      return
    }
    if (demoMode === 'fail') {
      sendError(response, 502, 'INSTALL_FAILED', '宿主安装 dsh-plugin-slim 失败（离线演示，已脱敏）。', { installCommand: 'dsh plugin --profile desktop add dsh-plugin-slim' })
      return
    }
    installBusy = true
    sisterInstalled = true
    installBusy = false
    sendJson(response, 200, {
      ok: true,
      packageName: 'dsh-plugin-slim',
      application: 'applied',
      installedVersion: '0.5.0',
      sisterPlugin: { packageName: 'dsh-plugin-slim', installed: true, installCommand: 'dsh plugin --profile desktop add dsh-plugin-slim', canDirectInstall: true, directInstallReason: 'ok' },
      hotReloadHint: '已安装 dsh-plugin-slim，宿主热加载后自动合体到同一个「轻装」顶栏。',
      report: buildReport(),
    })
    return
  }

  sendError(response, 404, 'NOT_FOUND', '未知演示接口。')
}

function serveFile(response, file, contentType, method) {
  fs.readFile(file, (error, content) => {
    if (error) {
      sendJson(response, 404, { ok: false, code: 'NOT_FOUND', error: '文件不存在。' })
      return
    }
    response.writeHead(200, commonHeaders(contentType))
    response.end(method === 'HEAD' ? undefined : content)
  })
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://' + HOST)
    const pathname = decodeURIComponent(url.pathname)
    if (pathname === '/api/skill-slim/usage' && (request.method === 'GET' || request.method === 'HEAD')) {
      sendJson(response, 200, buildUsage(url.searchParams.get('refresh') === '1'))
      return
    }
    if (pathname === '/api/skill-slim/report' && (request.method === 'GET' || request.method === 'HEAD')) {
      const prepare = url.searchParams.get('prepare') === '1'
      if (url.searchParams.get('reset') === '1') resetDemo('standard')
      const requestedScenario = url.searchParams.get('scenario')
      if (SCENARIOS.includes(requestedScenario) && (requestedScenario !== scenario || prepare)) resetDemo(requestedScenario)
      sendJson(response, 200, buildReport())
      if (!prepare && scenario === 'incomplete' && registryComplete === false) registryComplete = true
      return
    }
    if (pathname === '/api/skill-slim/github-stars') {
      if (request.method !== 'GET') {
        sendError(response, 405, 'METHOD_NOT_ALLOWED', '这个接口只接受 GET。')
        return
      }
      const starsParam = url.searchParams.get('stars')
      let stars
      if (starsParam === null) {
        stars = scenario === 'incomplete' ? null : 86
      } else if (starsParam === 'null') {
        stars = null
      } else if (/^\d+$/.test(starsParam) && Number.isSafeInteger(Number(starsParam))) {
        stars = Number(starsParam)
      } else {
        sendError(response, 400, 'INVALID_INPUT', 'stars 必须是非负安全整数或 null。')
        return
      }
      const stale = stars !== null && url.searchParams.get('stale') === '1'
      const cached = stars !== null && (stale || url.searchParams.get('cached') === '1')
      const ageMs = stale ? 12 * 60 * 60 * 1000 : cached ? 60 * 60 * 1000 : 0
      const fetchedAt = stars === null ? null : new Date(Date.now() - ageMs).toISOString()
      sendJson(response, 200, { ok: true, repo: 'fanyingnie2163663/dsh-skill-slim', stars, cached, stale, fetchedAt })
      return
    }
    if (pathname.startsWith('/api/skill-slim/')) {
      if (request.method !== 'POST') {
        sendError(response, 405, 'METHOD_NOT_ALLOWED', '这个接口只接受 POST。')
        return
      }
      await handlePost(request, response, pathname.slice('/api/skill-slim/'.length), url.searchParams.get('demo'))
      return
    }
    if (pathname === '/docs/ui-preview.html') {
      response.writeHead(302, Object.assign(commonHeaders('text/html; charset=utf-8'), { Location: '/' + url.search }))
      response.end()
      return
    }
    if (pathname === '/' || pathname === '/index.html') {
      serveFile(response, path.join(ROOT, 'docs', 'ui-preview.html'), 'text/html; charset=utf-8', request.method)
      return
    }
    if (pathname === '/client.js' || pathname === '/docs/client.js') {
      serveFile(response, path.join(ROOT, 'client.js'), 'text/javascript; charset=utf-8', request.method)
      return
    }
    if (pathname === '/favicon.ico') {
      response.writeHead(204, commonHeaders('image/x-icon'))
      response.end()
      return
    }
    sendJson(response, 404, { ok: false, code: 'NOT_FOUND', error: '没有这个预览资源。' })
  } catch (error) {
    if (!response.headersSent) sendError(response, 500, 'DEMO_ERROR', '演示服务遇到问题：' + error.message)
    else response.end()
  }
})

server.on('error', (error) => {
  console.error('[skill-slim] 预览服务启动失败：' + error.message)
  process.exitCode = 1
})

server.listen(parsePort(process.argv.slice(2)), HOST, () => {
  const address = server.address()
  console.log('[skill-slim] 轻装技能交互预览已启动')
  console.log('  页面：http://' + HOST + ':' + address.port + '/')
  console.log('  Mock API：http://' + HOST + ':' + address.port + '/api/skill-slim/report')
  console.log('  所有操作仅修改内存；按 Ctrl+C 停止。')
})
