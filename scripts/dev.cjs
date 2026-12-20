'use strict'

const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const HOST = '127.0.0.1'
const MAX_BODY = 64 * 1024
const MAX_SNAPSHOTS = 20
const SCENARIOS = ['standard', 'merged', 'uninstalled', 'incomplete', 'conflict']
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
  const longDescription = '创建或改版 Web UI 时使用，覆盖设计原则、色彩系统、排版、组件规范与可访问性检查。'.repeat(14)
  return [
    {
      id: 'user-dsh::ui-ux-pro-max', name: 'ui-ux-pro-max', source: 'user-dsh', sourceLabel: '全局技能 (~/.dsh/skills)', sourceGroup: 'user', provider: 'filesystem', ownerPlugin: null, rank: 400,
      path: 'C:\\Users\\demo\\.dsh\\skills\\ui-ux-pro-max\\SKILL.md（离线演示）', fileSha256: 'demo-ui-v1', modelInvocable: true, userInvocable: true, shadowed: false, shadowedBy: null, canToggle: true, readOnlyReason: null, readOnlyMessage: null, isSymlink: false,
      description: longDescription, catalogDescription: longDescription.slice(0, 500), whenToUse: '创建、审查或改版网站、应用界面时使用。', purpose: '创建或改版 Web UI，并提供设计系统与可访问性检查。', triggerHints: ['创建或改版 Web UI 时', '需要设计系统审查时', '手动输入 /ui-ux-pro-max'],
      structure: { layout: 'directory', hasScripts: true, hasReferences: true, hasAssets: true, headings: ['设计原则', '色彩系统', '组件规范', '交付检查'] }, badges: ['简介超 500 字会被截断', '带脚本', '含参考文档', '正文偏大 (>4k tokens)'], footprint: footprint(218, 5150, 38900, 6, true),
    },
    {
      id: 'project-dsh::release-check', name: 'release-check', source: 'project-dsh', sourceLabel: '工作区技能 (.dsh/skills)', sourceGroup: 'workspace', provider: 'filesystem', ownerPlugin: null, rank: 100,
      path: 'F:\\workspace\\demo\\.dsh\\skills\\release-check\\SKILL.md（离线演示）', fileSha256: 'demo-release-v1', modelInvocable: true, userInvocable: true, shadowed: false, shadowedBy: null, canToggle: true, readOnlyReason: null, readOnlyMessage: null, isSymlink: false,
      description: '发布前核对版本、变更记录、构建和回归结果，输出清晰的发布检查清单。', catalogDescription: '发布前核对版本、变更记录、构建和回归结果，输出清晰的发布检查清单。', whenToUse: '准备发布新版本时。', purpose: '发布前核对版本、文档、构建与回归结果。', triggerHints: ['准备发布新版本时', '手动输入 /release-check'],
      structure: { layout: 'directory', hasScripts: true, hasReferences: false, hasAssets: false, headings: ['发布前检查', '回归清单'] }, badges: ['带脚本'], footprint: footprint(96, 1680, 8200, 2, false),
    },
    {
      id: 'user-agents::meeting-notes', name: 'meeting-notes', source: 'user-agents', sourceLabel: '全局技能 (~/.agents/skills)', sourceGroup: 'user', provider: 'filesystem', ownerPlugin: null, rank: 500,
      path: 'C:\\Users\\demo\\.agents\\skills\\meeting-notes.md（离线演示）', fileSha256: 'demo-notes-v1', modelInvocable: false, userInvocable: true, shadowed: false, shadowedBy: null, canToggle: true, readOnlyReason: null, readOnlyMessage: null, isSymlink: false,
      description: '把会议记录整理成决议、待办和责任人，适合会后快速归档。', catalogDescription: '把会议记录整理成决议、待办和责任人，适合会后快速归档。', whenToUse: '整理会议记录时。', purpose: '整理会议决议、待办事项与责任人。', triggerHints: ['整理会议记录时', '手动输入 /meeting-notes'],
      structure: { layout: 'flat-file', hasScripts: false, hasReferences: false, hasAssets: false, headings: ['整理格式', '输出模板'] }, badges: ['仅支持手动 /技能名'], footprint: footprint(74, 920, 0, 0, false),
    },
    {
      id: 'superpowers-dsh::brainstorming', name: 'brainstorming', source: 'superpowers-dsh', sourceLabel: '插件附带 · superpowers-dsh', sourceGroup: 'plugin', provider: 'superpowers-dsh', ownerPlugin: 'superpowers-dsh', rank: 300,
      path: 'C:\\Users\\demo\\.dsh\\plugins\\node_modules\\superpowers-dsh\\skills\\brainstorming\\SKILL.md（离线演示）', fileSha256: null, modelInvocable: true, userInvocable: true, shadowed: false, shadowedBy: null, canToggle: false, readOnlyReason: 'plugin-provided', readOnlyMessage: '插件附带技能不能单独改写；请休眠 superpowers-dsh 插件。', isSymlink: false,
      description: '在实现前通过问题澄清需求、比较方案并收敛设计，适合从模糊想法开始工作。', catalogDescription: '在实现前通过问题澄清需求、比较方案并收敛设计，适合从模糊想法开始工作。', whenToUse: '需求尚不明确或需要方案探索时。', purpose: '在实现前澄清需求、探索方案并收敛设计。', triggerHints: ['需求尚不明确时', '需要比较实现方案时', '手动输入 /brainstorming'],
      structure: { layout: 'directory', hasScripts: false, hasReferences: true, hasAssets: false, headings: ['澄清问题', '方案比较', '设计确认'] }, badges: ['含参考文档', '插件附带'], footprint: footprint(112, 2380, 12600, 3, false),
    },
    {
      id: 'bundled::office', name: 'office', source: 'bundled', sourceLabel: 'DSH 官方内置', sourceGroup: 'builtin', provider: 'bundled', ownerPlugin: null, rank: 600,
      path: 'C:\\Program Files\\DSH\\resources\\app.asar\\skills\\office\\SKILL.md（离线演示）', fileSha256: null, modelInvocable: true, userInvocable: true, shadowed: false, shadowedBy: null, canToggle: false, readOnlyReason: 'bundled', readOnlyMessage: 'DSH 内置核心技能，只读但如实计入常驻账单。', isSymlink: false,
      description: '处理办公文档、表格与演示文稿的内置能力，由 DSH 官方提供。', catalogDescription: '处理办公文档、表格与演示文稿的内置能力，由 DSH 官方提供。', whenToUse: null, purpose: '处理办公文档、表格与演示文稿。', triggerHints: ['处理办公文档时', '手动输入 /office'],
      structure: { layout: 'directory', hasScripts: true, hasReferences: true, hasAssets: true, headings: ['文档处理', '表格处理', '演示文稿'] }, badges: ['带脚本', '含参考文档', '内置核心'], footprint: footprint(86, 3260, 24800, 5, false),
    },
    {
      id: 'project-agents::release-check', name: 'release-check', source: 'project-agents', sourceLabel: '工作区技能 (.agents/skills)', sourceGroup: 'workspace', provider: 'filesystem', ownerPlugin: null, rank: 200,
      path: 'F:\\workspace\\demo\\.agents\\skills\\release-check.md（离线演示）', fileSha256: 'demo-shadowed-v1', modelInvocable: true, userInvocable: true, shadowed: true, shadowedBy: 'project-dsh', canToggle: true, readOnlyReason: null, readOnlyMessage: null, isSymlink: false,
      description: '同名的旧版发布检查技能，被更高优先级的 .dsh/skills 版本遮蔽。', catalogDescription: '同名的旧版发布检查技能，被更高优先级的 .dsh/skills 版本遮蔽。', whenToUse: null, purpose: '同名的旧版发布检查技能。', triggerHints: ['同名已被 project-dsh 遮蔽'],
      structure: { layout: 'flat-file', hasScripts: false, hasReferences: false, hasAssets: false, headings: ['旧版检查清单'] }, badges: ['同名已被遮蔽'], footprint: footprint(0, 680, 0, 0, false),
    },
    {
      id: 'custom::linked-runbook', name: 'linked-runbook', source: 'custom', sourceLabel: '自定义目录', sourceGroup: 'user', provider: 'filesystem', ownerPlugin: null, rank: 300,
      path: 'F:\\skills\\linked-runbook\\SKILL.md（离线演示）', fileSha256: null, modelInvocable: true, userInvocable: true, shadowed: false, shadowedBy: null, canToggle: false, readOnlyReason: 'symlink', readOnlyMessage: '符号链接技能只读，避免链接目标逃逸。', isSymlink: true,
      description: '链接到团队共享运行手册的只读技能。', catalogDescription: '链接到团队共享运行手册的只读技能。', whenToUse: null, purpose: '读取团队共享运行手册。', triggerHints: ['手动输入 /linked-runbook'],
      structure: { layout: 'directory', hasScripts: false, hasReferences: true, hasAssets: false, headings: ['运行手册'] }, badges: ['含参考文档', '符号链接只读'], footprint: footprint(58, 760, 2300, 1, false),
    },
  ]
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
  skills = baseSkills()
  snapshots = []
  snapshotSerial = 0
  skillConflictArmed = scenario === 'conflict'
  undoConflictArmed = scenario === 'conflict'
  registryComplete = scenario !== 'incomplete'
  if (scenario === 'conflict') {
    const snapshot = createSnapshot([{ id: 'user-dsh::ui-ux-pro-max', hibernated: false }], '常驻休眠 ui-ux-pro-max')
    skills.find((skill) => skill.id === 'user-dsh::ui-ux-pro-max').modelInvocable = false
    skills.find((skill) => skill.id === 'user-dsh::ui-ux-pro-max').fileSha256 = 'demo-after-external-edit'
    snapshot.createdAt = new Date().toISOString()
  }
}

resetDemo()

function statusFor(skill) {
  if (skill.shadowed) return 'shadowed'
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

function buildReport() {
  const views = skills.map((skill) => {
    const view = clone(skill)
    view.status = statusFor(view)
    if (view.shadowed) {
      view.footprint.residentTokens = 0
      view.footprint.residentChars = 0
    } else if (!view.modelInvocable) {
      view.footprint.potentialResidentTokens = view.footprint.potentialResidentTokens || 74
      view.footprint.residentTokens = 0
      view.footprint.residentChars = 0
    }
    return view
  })
  const order = { resident: 0, readonly: 1, hibernated: 2, shadowed: 3 }
  views.sort((left, right) => {
    const group = order[left.status] - order[right.status]
    if (group) return group
    const leftTokens = left.status === 'hibernated' ? left.footprint.potentialResidentTokens : left.footprint.residentTokens
    const rightTokens = right.status === 'hibernated' ? right.footprint.potentialResidentTokens : right.footprint.residentTokens
    return rightTokens - leftTokens || right.footprint.bodyTokens - left.footprint.bodyTokens || left.name.localeCompare(right.name)
  })
  const resident = views.filter((skill) => !skill.shadowed && skill.modelInvocable)
  const hibernated = views.filter((skill) => skill.status === 'hibernated')
  const wrapperTokens = resident.length ? 185 : 0
  const totalResidentTokens = resident.reduce((sum, skill) => sum + skill.footprint.residentTokens, 0)
  return {
    generatedAt: new Date().toISOString(),
    host: {
      profileName: 'desktop', dshHome: 'C:\\Users\\demo\\.dsh（离线演示）', workspaceRoot: 'F:\\workspace\\demo', registryAvailable: true, registryComplete,
      sisterPlugin: { packageName: 'dsh-plugin-slim', installed: scenario !== 'uninstalled', installCommand: 'dsh plugin --profile desktop add dsh-plugin-slim' },
    },
    summary: {
      totalSkills: views.length,
      activeResidentSkills: resident.length,
      hibernatedSkills: hibernated.length,
      shadowedSkills: views.filter((skill) => skill.shadowed).length,
      writableSkills: views.filter((skill) => skill.canToggle).length,
      readOnlySkills: views.filter((skill) => !skill.canToggle).length,
      truncatedDescriptions: views.filter((skill) => skill.footprint.descriptionTruncated).length,
      totalResidentChars: resident.reduce((sum, skill) => sum + skill.footprint.residentChars, 0),
      totalResidentTokens,
      catalogWrapperChars: resident.length ? 612 : 0,
      catalogWrapperTokens: wrapperTokens,
      totalCatalogTokens: totalResidentTokens + wrapperTokens,
      writableResidentTokens: resident.filter((skill) => skill.canToggle).reduce((sum, skill) => sum + skill.footprint.residentTokens, 0),
      savedResidentTokens: hibernated.reduce((sum, skill) => sum + skill.footprint.potentialResidentTokens, 0),
      totalBodyChars: views.reduce((sum, skill) => sum + skill.footprint.bodyChars, 0),
      totalBodyTokens: views.reduce((sum, skill) => sum + skill.footprint.bodyTokens, 0),
      totalOnDemandBytes: views.reduce((sum, skill) => sum + skill.footprint.totalOnDemandBytes, 0),
    },
    roots: [
      { source: 'project-dsh', label: '工作区技能 (.dsh/skills)', path: 'F:\\workspace\\demo\\.dsh\\skills', exists: true, writable: true, skillCount: 1 },
      { source: 'user-dsh', label: '全局技能 (~/.dsh/skills)', path: 'C:\\Users\\demo\\.dsh\\skills', exists: true, writable: true, skillCount: 1 },
    ],
    skills: registryComplete ? views : views.slice(0, 3),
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

function responseWithReport(value) {
  return Object.assign({ ok: true, hotReloadHint: HOT_RELOAD_HINT, report: buildReport() }, value || {})
}

function findSkill(id) {
  return skills.find((skill) => skill.id === id)
}

function nextHash(skill) {
  const current = String(skill.fileSha256 || 'demo')
  const serial = Number((current.match(/-v(\d+)$/) || [])[1] || 1) + 1
  return current.replace(/-v\d+$/, '') + '-v' + serial + '-' + snapshotSerial
}

async function handlePost(request, response, route) {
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
    if ((scenario === 'conflict' && skillConflictArmed) || (body.expectedSha256 && body.expectedSha256 !== skill.fileSha256)) {
      skillConflictArmed = false
      sendError(response, 409, 'SKILL_CONFLICT', 'SKILL.md 在体检后被外部修改，本次未写入。请重新体检后再试。', { detail: 'expectedSha256 与当前文件哈希不一致（离线冲突演示）' })
      return
    }
    if (skill.modelInvocable === !body.hibernated) {
      sendJson(response, 200, responseWithReport({ snapshotId: null, applied: { id: skill.id, name: skill.name, hibernated: body.hibernated }, changed: false }))
      return
    }
    const snapshot = createSnapshot([{ id: skill.id, hibernated: !skill.modelInvocable }], body.hibernated ? '常驻休眠 ' + skill.name : '恢复常驻 ' + skill.name)
    skill.modelInvocable = !body.hibernated
    skill.fileSha256 = nextHash(skill)
    sendJson(response, 200, responseWithReport({ snapshotId: snapshot.id, applied: { id: skill.id, name: skill.name, hibernated: body.hibernated }, changed: true }))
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
    if (scenario === 'conflict' && skillConflictArmed) {
      skillConflictArmed = false
      sendError(response, 409, 'SKILL_CONFLICT', '批量写入前检测到外部修改，整批未写入。', { failedItems: body.ids })
      return
    }
    const changing = selected.filter((skill) => skill.modelInvocable !== !body.hibernated)
    if (!changing.length) {
      sendJson(response, 200, responseWithReport({ snapshotId: null, applied: [], changedCount: 0 }))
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
    }))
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
    if (pathname === '/api/skill-slim/report' && (request.method === 'GET' || request.method === 'HEAD')) {
      const prepare = url.searchParams.get('prepare') === '1'
      if (url.searchParams.get('reset') === '1') resetDemo('standard')
      const requestedScenario = url.searchParams.get('scenario')
      if (SCENARIOS.includes(requestedScenario) && (requestedScenario !== scenario || prepare)) resetDemo(requestedScenario)
      sendJson(response, 200, buildReport())
      if (!prepare && scenario === 'incomplete' && registryComplete === false) registryComplete = true
      return
    }
    if (pathname.startsWith('/api/skill-slim/')) {
      if (request.method !== 'POST') {
        sendError(response, 405, 'METHOD_NOT_ALLOWED', '这个接口只接受 POST。')
        return
      }
      await handlePost(request, response, pathname.slice('/api/skill-slim/'.length))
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
