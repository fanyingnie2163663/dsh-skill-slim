import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeSkillOverlaps, semanticFeaturesOf } from '../lib/overlap.js'

let seq = 0

function makeRow(overrides = {}) {
  seq += 1
  const description = overrides.catalogDescription ?? overrides.description ?? '处理日常杂务。'
  const residentTokens = overrides.residentTokens ?? overrides.footprint?.residentTokens ?? 120
  return {
    id: overrides.id ?? `user-dsh::skill-${seq}`,
    name: overrides.name ?? `skill-${seq}`,
    source: overrides.source ?? 'user-dsh',
    sourceLabel: overrides.sourceLabel ?? '全局技能 (~/.dsh/skills)',
    sourceGroup: overrides.sourceGroup ?? 'user',
    status: overrides.status ?? (overrides.canToggle === false ? 'readonly' : 'resident'),
    modelInvocable: overrides.modelInvocable ?? true,
    shadowed: overrides.shadowed ?? false,
    canToggle: overrides.canToggle ?? true,
    description,
    catalogDescription: description.slice(0, 500),
    whenToUse: overrides.whenToUse ?? null,
    triggerHints: overrides.triggerHints ?? [],
    bodyText: overrides.bodyText ?? '',
    footprint: { residentTokens, ...(overrides.footprint ?? {}) },
    ...overrides,
  }
}

const FRONTEND_ANCHOR = makeRow({
  id: 'plugin::frontend-design',
  name: 'frontend-design',
  source: 'plugin',
  sourceLabel: '插件附带技能（dsh-frontend-design）',
  sourceGroup: 'plugin',
  canToggle: false,
  residentTokens: 200,
  catalogDescription: '前端界面设计规范与组件库页面布局指南，涵盖设计系统与视觉设计。Use when designing web interfaces.',
})

test('only effective resident skills participate; hibernated and shadowed never enter groups', () => {
  const text = '前端界面设计与组件库页面布局规范。用于页面布局设计。'
  const rows = [
    makeRow({ id: 'user-dsh::active-a', catalogDescription: text }),
    makeRow({ id: 'user-dsh::active-b', catalogDescription: text }),
    makeRow({
      id: 'user-dsh::sleeping',
      status: 'hibernated',
      modelInvocable: false,
      catalogDescription: text,
    }),
    makeRow({
      id: 'user-dsh::shadowed',
      status: 'shadowed',
      shadowed: true,
      modelInvocable: true,
      catalogDescription: text,
    }),
  ]
  const result = analyzeSkillOverlaps(rows)
  assert.ok(result.overlapGroups.length > 0)
  for (const group of result.overlapGroups) {
    for (const member of group.members) {
      assert.ok(member.status === 'resident' || member.status === 'readonly')
      assert.notEqual(member.id, 'user-dsh::sleeping')
      assert.notEqual(member.id, 'user-dsh::shadowed')
    }
  }
  assert.deepEqual(result.overlapSkillIds, ['user-dsh::active-a', 'user-dsh::active-b'])
})

test('corpus excludes SKILL.md body, skill names and fallback manual slash hints', () => {
  const rows = [
    makeRow({
      id: 'user-dsh::alpha',
      name: 'frontend-alpha',
      catalogDescription: '记录咖啡豆烘焙曲线与磨豆机刻度。',
      bodyText: '前端界面设计 组件库 页面布局 视觉设计 设计系统',
      triggerHints: ['手动输入 /frontend-alpha'],
    }),
    makeRow({
      id: 'user-dsh::beta',
      name: 'frontend-beta',
      catalogDescription: '观察热带鱼呼吸频率并记录水族箱换水日期。',
      bodyText: '前端界面设计 组件库 页面布局 视觉设计 设计系统',
      triggerHints: ['手动输入 /frontend-beta'],
    }),
    makeRow({
      id: 'user-dsh::gamma',
      name: 'gamma',
      catalogDescription: '整理冰箱食材保质期与剩菜清单。',
      triggerHints: ['手动输入 /gamma'],
    }),
    makeRow({
      id: 'user-dsh::delta',
      name: 'delta',
      catalogDescription: '统计阳台绿植浇水周期与施肥记录。',
      triggerHints: ['手动输入 /delta'],
    }),
  ]
  const result = analyzeSkillOverlaps(rows)
  assert.deepEqual(result.overlapGroups, [])
  assert.deepEqual(result.overlapSkillIds, [])
  assert.equal(result.overlapTruncated, false)
  assert.equal(result.overlapSavableTokens, 0)
})

test('Layer 1 detects trigger-condition token collisions with high severity', () => {
  const rows = [
    makeRow({
      id: 'user-dsh::trigger-a',
      name: 'alpha-tool',
      catalogDescription: '转换外部参数格式。',
      whenToUse: '当用户提交合并请求或准备发布新版本时，用于检查变更集合并生成校验报告',
    }),
    makeRow({
      id: 'user-dsh::trigger-b',
      name: 'beta-tool',
      catalogDescription: '汇总外部反馈清单。',
      whenToUse: '当用户提交合并请求或准备发布新版本时，用于检查变更集合并生成校验报告',
    }),
  ]
  const result = analyzeSkillOverlaps(rows)
  const triggerGroup = result.overlapGroups.find((group) => group.kind === 'trigger-collision')
  assert.ok(triggerGroup, 'expected a trigger-collision group')
  assert.equal(triggerGroup.severity, 'high')
  assert.deepEqual(triggerGroup.members.map((member) => member.id), ['user-dsh::trigger-a', 'user-dsh::trigger-b'])
  assert.ok(triggerGroup.matchedFeatures.length >= 3)
  assert.ok(triggerGroup.similarity >= 0.45)
})

test('Layer 2 domain roles, conservative savings and severities for mixed / peer / readonly groups', () => {
  // Mixed group: readonly anchor + local candidate >= 100 tokens -> high, sum of local-candidates.
  const mixed = analyzeSkillOverlaps([
    makeRow({ ...FRONTEND_ANCHOR, id: 'plugin::frontend-design', residentTokens: 128 }),
    makeRow({
      id: 'user-dsh::ui-a',
      residentTokens: 218,
      catalogDescription: '前端界面设计与组件库页面布局优化。用于网页界面视觉设计。',
    }),
    makeRow({
      id: 'user-dsh::ui-b',
      residentTokens: 80,
      catalogDescription: '前端界面设计组件库，负责页面布局与视觉规范。',
    }),
  ])
  const mixedGroup = mixed.overlapGroups.find((group) => group.domainId === 'frontend-ui-design')
  assert.ok(mixedGroup)
  assert.equal(mixedGroup.kind, 'domain-overlap')
  assert.deepEqual(mixedGroup.members.map((member) => member.role), [
    'readonly-anchor',
    'local-candidate',
    'local-candidate',
  ])
  assert.equal(mixedGroup.members[0].id, 'plugin::frontend-design')
  assert.equal(mixedGroup.writableMemberCount, 2)
  assert.equal(mixedGroup.readonlyMemberCount, 1)
  assert.equal(mixedGroup.potentialSavableTokens, 218 + 80)
  assert.equal(mixedGroup.severity, 'high')

  // Mixed group below 100 savable tokens -> medium.
  const smallMixed = analyzeSkillOverlaps([
    makeRow({ ...FRONTEND_ANCHOR, residentTokens: 100 }),
    makeRow({ id: 'user-dsh::ui-small', residentTokens: 40, catalogDescription: '前端界面设计组件库，页面布局与视觉规范。' }),
  ])
  const smallGroup = smallMixed.overlapGroups.find((group) => group.domainId === 'frontend-ui-design')
  assert.equal(smallGroup.severity, 'medium')

  // All-writable peer group: keep the largest member, savable = sum - max.
  const peer = analyzeSkillOverlaps([
    makeRow({ id: 'user-dsh::peer-a', residentTokens: 300, catalogDescription: '浏览器自动化控制与网页抓取，支持网页截图和表单填写。' }),
    makeRow({ id: 'user-dsh::peer-b', residentTokens: 180, catalogDescription: '网页抓取与浏览器自动化脚本，自动点击网页并截图。' }),
  ])
  const peerGroup = peer.overlapGroups.find((group) => group.domainId === 'browser-automation')
  assert.ok(peerGroup)
  assert.ok(peerGroup.members.every((member) => member.role === 'peer'))
  assert.equal(peerGroup.potentialSavableTokens, 180)
  assert.equal(peerGroup.severity, 'medium')

  // Pure readonly group -> info, potentialSavableTokens 0, all readonly-anchor.
  const readonly = analyzeSkillOverlaps([
    makeRow({ ...FRONTEND_ANCHOR, id: 'plugin::frontend-a', catalogDescription: '前端界面设计规范与组件库页面布局指南，涵盖设计系统与视觉设计。' }),
    makeRow({ ...FRONTEND_ANCHOR, id: 'plugin::frontend-b', catalogDescription: '视觉设计体系与交互设计参考，搭配响应式布局和配色方案实践。' }),
  ])
  const infoGroup = readonly.overlapGroups.find((group) => group.domainId === 'frontend-ui-design')
  assert.ok(infoGroup)
  assert.equal(infoGroup.severity, 'info')
  assert.equal(infoGroup.potentialSavableTokens, 0)
  assert.ok(infoGroup.members.every((member) => member.role === 'readonly-anchor'))
})

test('Layer 2 negative exclusion prevents local code search from joining web search domain', () => {
  const result = analyzeSkillOverlaps([
    makeRow({ id: 'user-dsh::local-grep', catalogDescription: '本地代码搜索与符号跳转，兼顾资料检索关键词索引。' }),
    makeRow({ id: 'user-dsh::web-a', catalogDescription: '联网搜索与资料检索调研工具，查询互联网公开网页。' }),
    makeRow({ id: 'user-dsh::web-b', catalogDescription: '支持联网搜索和深度调研，检索英文文献资料。' }),
  ])
  const webGroup = result.overlapGroups.find((group) => group.domainId === 'web-search-research')
  assert.ok(webGroup, 'two web search skills form a group')
  assert.deepEqual(webGroup.members.map((member) => member.id).sort(), ['user-dsh::web-a', 'user-dsh::web-b'])
})

test('Layer 3 semantic cosine runs only on pairs not already co-grouped by Layer 1 or Layer 2', () => {
  const result = analyzeSkillOverlaps([
    makeRow({ id: 'user-dsh::tank-a', catalogDescription: '水族箱硝化系统维护与亚硝酸盐浓度记录手册，定期更换滤材并校准探针' }),
    makeRow({ id: 'user-dsh::tank-b', catalogDescription: '鱼缸水质亚硝酸盐监测与滤材更换周期记录手册，维护硝化系统并校准探针' }),
    makeRow({ id: 'user-dsh::unrelated', catalogDescription: '天文望远镜赤道仪极轴校准与星轨曝光参数记录手册' }),
  ])
  const semanticGroups = result.overlapGroups.filter((group) => group.kind === 'semantic-overlap')
  assert.equal(semanticGroups.length, 1)
  assert.deepEqual(semanticGroups[0].members.map((member) => member.id), ['user-dsh::tank-a', 'user-dsh::tank-b'])
  assert.ok(semanticGroups[0].similarity >= 0.36)
  assert.equal(semanticGroups[0].severity, 'medium')

  // Identical frontend pair is already covered by Layer 2: no duplicate Layer 3 group with same members.
  const covered = analyzeSkillOverlaps([
    makeRow({ id: 'user-dsh::f1', catalogDescription: '前端界面设计组件库与页面布局规范手册。用于网页视觉设计。' }),
    makeRow({ id: 'user-dsh::f2', catalogDescription: '前端界面设计组件库与页面布局规范手册。用于网页视觉设计。' }),
  ])
  for (const group of covered.overlapGroups.filter((item) => item.kind === 'semantic-overlap')) {
    const memberIds = group.members.map((member) => member.id).sort().join(',')
    assert.notEqual(memberIds, 'user-dsh::f1,user-dsh::f2')
  }
})

test('global overlapSavableTokens dedups by skill.id and never exceeds writableResidentTokens', () => {
  // Domain peers without shared trigger-clause guides so L1 does not pre-cover all L2 pairs.
  const result = analyzeSkillOverlaps([
    makeRow({ id: 'plugin::anchor', canToggle: false, residentTokens: 100, catalogDescription: '前端界面设计组件库与页面布局规范手册，视觉设计参考。' }),
    makeRow({ id: 'user-dsh::multi', canToggle: true, residentTokens: 150, catalogDescription: '前端界面布局组件库实践与视觉设计体系搭建手册。' }),
    makeRow({ id: 'user-dsh::extra', canToggle: true, residentTokens: 90, catalogDescription: '组件库页面布局搭配视觉设计规范与交互设计参考。' }),
  ])
  assert.ok(result.overlapGroups.length >= 1)
  const writableSum = 150 + 90
  assert.ok(result.overlapSavableTokens <= writableSum)
  assert.equal(result.overlapSavableTokens, 240)

  // Peer group excludes its single largest keeper from global savings.
  const peerOnly = analyzeSkillOverlaps([
    makeRow({ id: 'user-dsh::p1', residentTokens: 200, catalogDescription: '数据库建模与 SQL 查询优化，负责数据库迁移和表结构设计。' }),
    makeRow({ id: 'user-dsh::p2', residentTokens: 140, catalogDescription: 'SQL 查询编写与数据库迁移脚本，包含表结构设计规范。' }),
  ])
  assert.ok(peerOnly.overlapGroups.some((group) => group.domainId === 'database-sql'))
  assert.ok(peerOnly.overlapSavableTokens <= 140)
})

test('hard caps set overlapTruncated: skill count 400, corpus 1200 chars, candidate pairs 5000', () => {
  // 405 resident skills, collision pair placed at lowest residentTokens ranks 401 and 402.
  const filler = []
  for (let index = 0; index < 405; index += 1) {
    filler.push(
      makeRow({
        id: `user-dsh::filler-${index}`,
        residentTokens: 500 - index,
        catalogDescription: `独立条目编号 ${index} 内容完全不相关的说明。`,
      }),
    )
  }
  filler[403].catalogDescription = FRONTEND_ANCHOR.catalogDescription
  filler[404].catalogDescription = FRONTEND_ANCHOR.catalogDescription
  const cappedSkills = analyzeSkillOverlaps(filler)
  assert.equal(cappedSkills.overlapTruncated, true)
  for (const group of cappedSkills.overlapGroups) {
    assert.ok(!group.members.some((member) => member.id === `user-dsh::filler-403` || member.id === `user-dsh::filler-404`))
  }

  const cappedCorpus = analyzeSkillOverlaps([
    makeRow({ id: 'a', catalogDescription: '独立描述', whenToUse: '当用户需要' + '甲'.repeat(1500) }),
    makeRow({ id: 'b', catalogDescription: '另一个完全无关的描述' }),
  ])
  assert.equal(cappedCorpus.overlapTruncated, true)

  // 110 skills with the same trigger clause -> 5995 candidate pairs > 5000.
  const sameTrigger = '当用户提交合并请求或准备发布新版本时，用于检查变更集合并生成校验报告'
  const manyPairSkills = []
  for (let index = 0; index < 110; index += 1) {
    manyPairSkills.push(makeRow({ id: `user-dsh::m-${index}`, whenToUse: sameTrigger, catalogDescription: '简短说明' }))
  }
  const cappedPairs = analyzeSkillOverlaps(manyPairSkills)
  assert.equal(cappedPairs.overlapTruncated, true)
  for (const group of cappedPairs.overlapGroups) {
    assert.ok(group.members.length <= 8)
  }
})

test('group ordering and output are deterministic regardless of input order', () => {
  const rows = [
    makeRow({ ...FRONTEND_ANCHOR, id: 'plugin::frontend-a' }),
    makeRow({ ...FRONTEND_ANCHOR, id: 'plugin::frontend-b' }),
    makeRow({ id: 'user-dsh::ui-x', residentTokens: 50, catalogDescription: '前端界面设计组件库与页面布局。' }),
    makeRow({ id: 'user-dsh::ui-y', residentTokens: 160, catalogDescription: '前端界面设计组件库与页面布局。' }),
    makeRow({ id: 'user-dsh::sleep', status: 'hibernated', modelInvocable: false, catalogDescription: '前端界面设计组件库与页面布局。' }),
  ]
  const first = analyzeSkillOverlaps(rows)
  const second = analyzeSkillOverlaps([...rows].reverse())
  assert.deepEqual(first, second)

  const ranks = first.overlapGroups.map((group) => ({ high: 0, medium: 1, info: 2 })[group.severity])
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b))
  const infoIndex = first.overlapGroups.findIndex((group) => group.severity === 'info')
  if (infoIndex !== -1) {
    assert.ok(first.overlapGroups.slice(infoIndex).every((group) => group.severity === 'info'))
  }
  for (const group of first.overlapGroups) {
    assert.ok(Array.isArray(group.matchedFeatures))
    assert.equal(typeof group.keepWhen, 'string')
    assert.equal(typeof group.reason, 'string')
  }
})

test('audit regressions: small N=2/3 Layer 3, space-free CJK-ASCII terms, and >120 posting cap', () => {
  // P1-1: N=2 workspace where df === N still detects semantic overlap via smoothed IDF.
  const twoSkills = analyzeSkillOverlaps([
    makeRow({ id: 'user-dsh::tank-a', catalogDescription: '水族箱硝化系统维护与亚硝酸盐浓度记录手册，定期更换滤材并校准探针' }),
    makeRow({ id: 'user-dsh::tank-b', catalogDescription: '鱼缸水质亚硝酸盐监测与滤材更换周期记录手册，维护硝化系统并校准探针' }),
  ])
  assert.equal(twoSkills.overlapGroups.filter((group) => group.kind === 'semantic-overlap').length, 1)

  // P1-2: Space-free CJK-ASCII phrases hit domains and honor negative exclusions.
  const spaceFreeOffice = analyzeSkillOverlaps([
    makeRow({ id: 'user-dsh::doc-a', catalogDescription: '用于PDF生成与Word文档导出' }),
    makeRow({ id: 'user-dsh::doc-b', catalogDescription: '支持PDF合并和Excel表格处理' }),
  ])
  assert.ok(spaceFreeOffice.overlapGroups.some((group) => group.domainId === 'office-documents'))

  const spaceFreeNeg = analyzeSkillOverlaps([
    makeRow({ id: 'user-dsh::ocr-ui', catalogDescription: 'OCR识图与前端界面设计文字识别，支持视觉设计提取' }),
    makeRow({ id: 'user-dsh::real-ui', catalogDescription: '前端界面设计与组件库页面布局规范' }),
  ])
  assert.equal(
    spaceFreeNeg.overlapGroups.some((group) => group.domainId === 'frontend-ui-design'),
    false,
    'space-free OCR识图 must still trigger negative exclusion',
  )

  // P1-3: 125 skills sharing the same trigger clause must stay grouped and honestly set overlapTruncated.
  const sameTrigger = '当用户提交合并请求或准备发布新版本时，用于检查变更集合并生成校验报告'
  const hugeBatch = []
  for (let index = 0; index < 125; index += 1) {
    hugeBatch.push(makeRow({ id: `user-dsh::huge-${index}`, whenToUse: sameTrigger, catalogDescription: '简短说明' }))
  }
  const hugeResult = analyzeSkillOverlaps(hugeBatch)
  assert.equal(hugeResult.overlapTruncated, true)
  assert.ok(hugeResult.overlapGroups.length > 0)
  for (const group of hugeResult.overlapGroups) {
    assert.ok(group.members.length <= 8)
  }
})

test('P1-h bare 当 words in catalog do not become L1 trigger clauses', () => {
  const catalog = '当前版本应当适当配合担当角色处理事务，当然模块支持定时任务。'
  const result = analyzeSkillOverlaps([
    makeRow({ id: 'user-dsh::bare-dang-a', catalogDescription: catalog, whenToUse: '需要整理绿植浇水记录' }),
    makeRow({ id: 'user-dsh::bare-dang-b', catalogDescription: catalog, whenToUse: '需要统计水族箱换水周期' }),
  ])
  assert.equal(result.overlapGroups.some((group) => group.kind === 'trigger-collision'), false)
})

test('P1-i Fix 1: sharing only one four-character Chinese word never triggers Layer 3', () => {
  for (const word of ['项目管理', '数据安全', '性能优化', '跨境支付网关']) {
    const result = analyzeSkillOverlaps([
      makeRow({ id: `user-dsh::four-a-${word}`, catalogDescription: word }),
      makeRow({ id: `user-dsh::four-b-${word}`, catalogDescription: word }),
    ])
    assert.deepEqual(
      result.overlapGroups.filter((group) => group.kind === 'semantic-overlap'),
      [],
      `single four-char word ${word} must not form an L3 group`,
    )
  }

  // Embedded single shared phrase inside a longer continuous CJK run, high cosine, one source run only.
  const embedded = analyzeSkillOverlaps([
    makeRow({ id: 'user-dsh::embed-a', catalogDescription: '跨境支付网关架构说明' }),
    makeRow({ id: 'user-dsh::embed-b', catalogDescription: '跨境支付网关计费对接' }),
  ])
  assert.equal(embedded.overlapGroups.some((group) => group.kind === 'semantic-overlap'), false)

  // Positive control: two independent shared Chinese segments still trigger Layer 3.
  const multiSegment = analyzeSkillOverlaps([
    makeRow({ id: 'user-dsh::multi-a', catalogDescription: '跨境支付网关对接。欧洲税务申报与退税表单整理' }),
    makeRow({ id: 'user-dsh::multi-b', catalogDescription: '跨境支付网关配置。欧洲税务申报与退税表单填报' }),
  ])
  assert.ok(multiSegment.overlapGroups.some((group) => group.kind === 'semantic-overlap'))

  // Stopword-joined independent terms ("性能优化与日志分析") and punctuation-free long CJK overlap both trigger L3.
  const stopwordJoined = analyzeSkillOverlaps([
    makeRow({ id: 'user-dsh::sw-a', catalogDescription: '性能优化与日志分析的实用手册' }),
    makeRow({ id: 'user-dsh::sw-b', catalogDescription: '性能优化与日志分析的排查指引' }),
  ])
  assert.ok(stopwordJoined.overlapGroups.some((group) => group.kind === 'semantic-overlap'))

  const longNoPunct = analyzeSkillOverlaps([
    makeRow({ id: 'user-dsh::np-a', catalogDescription: '专门负责容器集群日志采集告警规则编排通知' }),
    makeRow({ id: 'user-dsh::np-b', catalogDescription: '专门负责容器集群日志采集告警规则推送通知' }),
  ])
  assert.ok(longNoPunct.overlapGroups.some((group) => group.kind === 'semantic-overlap'))
})

test('P1-i Fix 2: semanticFeaturesOf keeps core Chinese features with >180 English words', () => {
  const cjkCore = '水族箱硝化系统亚硝酸盐浓度滤材探针校准'
  const englishWords = Array.from({ length: 195 }, (_, index) => `q${index}v`).join(' ')
  const text = `${cjkCore} ${englishWords}`

  const standalone = semanticFeaturesOf(text)
  assert.equal(standalone.size, 180)
  for (const bigram of ['水族', '硝化', '硝酸', '酸盐', '浓度', '滤材', '探针', '校准']) {
    assert.ok(standalone.has(bigram), `expected Chinese bigram retained: ${bigram}`)
  }

  // Corpus IDF weighting: English filler words appear in nearly all docs (low IDF), CJK core is rare (high IDF).
  const df = new Map()
  for (const token of englishWords.split(' ')) df.set(token, 90)
  for (const bigram of ['水族', '硝化', '硝酸', '酸盐', '浓度', '滤材', '探针', '校准']) df.set(bigram, 2)
  const corpusRanked = semanticFeaturesOf(text, df, 100)
  assert.equal(corpusRanked.size, 180)
  for (const bigram of ['水族', '硝化', '硝酸', '酸盐', '浓度', '滤材', '探针', '校准']) {
    assert.ok(corpusRanked.has(bigram), `expected high-IDF Chinese bigram retained: ${bigram}`)
  }
})

test('P1-i Fix 3: Layer 2 caps at 8 members by score, tokens, name and ignores input order', () => {
  const rows = [
    makeRow({ id: 'top-a', name: 'top-a', residentTokens: 100, catalogDescription: '前端界面 组件库 视觉设计 落地页' }),
    makeRow({ id: 'top-b', name: 'top-b', residentTokens: 200, catalogDescription: '前端界面 组件库 视觉设计 落地页' }),
    makeRow({ id: 'tie-a', name: 'tie-a', residentTokens: 150, catalogDescription: '前端界面 组件库 视觉设计' }),
    makeRow({ id: 'tie-b', name: 'tie-b', residentTokens: 150, catalogDescription: '前端界面 组件库 视觉设计' }),
    makeRow({ id: 'five-hi', name: 'five-hi', residentTokens: 130, catalogDescription: '前端界面 组件库' }),
    makeRow({ id: 'five-lo', name: 'five-lo', residentTokens: 120, catalogDescription: '前端界面 组件库' }),
    makeRow({ id: 'low-500', name: 'low-500', residentTokens: 500, catalogDescription: '前端界面' }),
    makeRow({ id: 'low-400', name: 'low-400', residentTokens: 400, catalogDescription: '前端界面' }),
    makeRow({ id: 'low-300', name: 'low-300', residentTokens: 300, catalogDescription: '前端界面' }),
    makeRow({ id: 'low-200', name: 'low-200', residentTokens: 200, catalogDescription: '前端界面' }),
  ]
  const expectedIds = ['top-b', 'top-a', 'tie-a', 'tie-b', 'five-hi', 'five-lo', 'low-500', 'low-400']
  const first = analyzeSkillOverlaps(rows)
  const group = first.overlapGroups.find((item) => item.domainId === 'frontend-ui-design')
  assert.ok(group, 'expected frontend-ui-design domain group')
  assert.equal(group.members.length, 8)
  assert.deepEqual([...group.members.map((member) => member.id)].sort(), [...expectedIds].sort())

  const reversed = analyzeSkillOverlaps([...rows].reverse())
  const reversedGroup = reversed.overlapGroups.find((item) => item.domainId === 'frontend-ui-design')
  assert.deepEqual(reversedGroup.members, group.members)
})

test('P1-i Fix 3: Layer 2 skips groups whose pairs are all covered by Layer 1 but keeps partial overlaps', () => {
  const coveredRows = [
    makeRow({ id: 'user-dsh::l1-a', catalogDescription: '前端界面设计组件库页面布局规范', whenToUse: '当用户需要设计前端页面时检查组件规范' }),
    makeRow({ id: 'user-dsh::l1-b', catalogDescription: '前端界面设计组件库页面布局指南', whenToUse: '当用户需要设计前端页面时检查组件规范' }),
    makeRow({ id: 'user-dsh::l1-c', catalogDescription: '前端界面视觉设计与组件库参考', whenToUse: '当用户需要设计前端页面时检查组件规范' }),
  ]
  const fullyCovered = analyzeSkillOverlaps(coveredRows)
  assert.equal(fullyCovered.overlapGroups.filter((group) => group.kind === 'trigger-collision').length, 1)
  assert.equal(fullyCovered.overlapGroups.filter((group) => group.domainId === 'frontend-ui-design').length, 0)

  const partialRows = [
    makeRow({ id: 'user-dsh::part-a', catalogDescription: '前端界面设计组件库页面布局规范', whenToUse: '当用户需要设计前端页面时检查组件规范' }),
    makeRow({ id: 'user-dsh::part-b', catalogDescription: '前端界面设计组件库页面布局指南', whenToUse: '当用户需要设计前端页面时检查组件规范' }),
    makeRow({ id: 'user-dsh::part-c', catalogDescription: '前端界面视觉设计与组件库参考', whenToUse: '当用户需要配色方案建议时给出视觉规范' }),
  ]
  const partial = analyzeSkillOverlaps(partialRows)
  const partialGroup = partial.overlapGroups.find((group) => group.domainId === 'frontend-ui-design')
  assert.ok(partialGroup, 'L2 group with only a subset of pairs covered must still be emitted')
  assert.deepEqual(partialGroup.members.map((member) => member.id), [
    'user-dsh::part-a',
    'user-dsh::part-b',
    'user-dsh::part-c',
  ])
})
