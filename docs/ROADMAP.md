# 轻装 · 技能（`dsh-skill-slim`）UI 一步到位与双插件嵌入路线图

> **定位**：本文件是 `dsh-skill-slim` 后续 **UI 工作台升级、主题视觉区分与 `dsh-plugin-slim` 跨仓合体嵌入** 的单一活路线图（Living Roadmap），随时可按需微调，避免开发偏航。  
> **关联基线**：[docs/HANDOFF.md](./HANDOFF.md)（当前仓状态） · [docs/HANDOFF_SPEC.md](./HANDOFF_SPEC.md)（原始 API 与写盘红线） · 姊妹仓 `F:\工作区\dsh-plugin-slim`（已获跨仓联动修改授权）。

最后更新：2026-12-24

---

## 0. 已拍板的核心决策（防偏航锚点）

| 决策项 | 已锁定结论 | 说明 |
|---|---|---|
| **产品载体** | 独立姊妹包 `dsh-skill-slim` + 槽位合体 | 不物理合并代码仓；双装自动合体，单装自动退回独立侧栏入口 |
| **UI 改造深度** | **按 Skill 自身需求一步到位**：紧凑双体积账本 + 单工作区一气呵成 + 右侧滑出详情抽屉 + 异常按需浮现 | 不强行照搬 `plugin-slim` 的多 Tab 工作台壳子；保持同家族工程质感与定高防坍缩，界面完全顺着 Skill 真实使用流走 |
| **主题色与图标（已锁定）** | **配色 D · 暮山兰紫（Orchid Dusk）× 造型 1 · 叶与星芒** | 与 `dsh-plugin-slim`（翠绿 `#287854` / `#6fdcab`）清晰分野：浅 `#9340ad` / 深 `#dfa6ff`，色环距翠绿与红/黄/绿语义告警均 ≥ 60° |
| **家族切换器与顶栏换装（已定稿）** | **方案 A · 精致工具感 + Detent Snap 顿挫手感 + 风味 2 Split-Flap 机械翻牌** | 滑块微浮起、仅选中项上模块色（插件翠绿 / 技能暮山兰紫）+ 迷你双图标；叠加爬坡减速→停顿→咔哒落位、微按压 `scale(.98)`、指针捕获拖拽（两端 3px 硬限位 + 过半吸附）与左右方向键；联动左上徽章 3D 翻折（翠绿叶 ↔ 紫星芒）、标题双字 Split-Flap 错峰翻牌（`插→技` / `件→能`）、右侧动作区 `slimSetTopActions` 同位换装与二级 Tab 栏闸板收合；单装 `skill-slim` 维持轻量导流胶囊；参考稿 `docs/design-refs/switcher-ref.html` 与 `switcher-ref-card-A.png` |
| **合体扫描策略（已拍板）** | **双模式扫描 + 跨页写变更静默联动** | 默认「仅体检当前页」（互不拖慢），合体态顶栏提供双模式切换「联合体检（插件 + 技能）」（持久化 `plugin-slim:family-scan-mode:v1`）；同时插件页发生写操作（休眠/唤醒/撤销/升级）后递增 `slimHostRevision`，切到或停留在技能页时自动静默重拉 `api/skill-slim/report` |
| **跨仓权限** | 已授权在 M3 阶段同步修改 `f:\工作区\dsh-plugin-slim` | 严禁触碰真实 `~/.dsh`；跨仓变更走独立文件白名单与门禁 |
| **不可妥协红线** | 0 Agent 工具、不读会话正文、零构建 ES2020 IIFE、数据诚实、写前快照可逆 | 任何视觉或嵌入改造均不得突破红线 |

---

## 1. M1 摸底结论（基于 DSH `0.3.0-rc.4` 源码实证，2026-12-20）

已对本机 `F:\DSH_offical\resources\app.asar`（DSH `0.3.0-rc.4`）与 `F:\工作区\dsh-plugin-slim\client.js`（v0.4.5）完成只读核验，确认以下硬事实：

### 1.1 `SlotRegistry` 槽位合体机制在 DSH 0.3 完全可用
源码依据：`@deepseek-ai/dsh-client-ui-renderer/src/client/registry.ts`、`scoped-slots.tsx`、`@deepseek-ai/dsh-client-ui-slots/src/client/index.ts`。

1. **声明子槽位**：父插件（`dsh-plugin-slim`）在注册 `main` 面板时传入 `children: { 'plugin-slim.tabs': { kind: 'list', scope: 'root' } }` 即可动态声明扩展槽；同一子槽位仅允许单一声明方，父插件卸载时 `SlotCore` 自动级联回收子槽位。
2. **渲染子槽位（关键约束）**：
   - `ctx.slots.renderSlot(key, owner)` **只能渲染 `'root'`**，直接调子槽位会抛错；
   - 父组件必须通过框架自动注入的 **`props.renderSlot('plugin-slim.tabs', ownerProps, { only: activeTabId })`** 渲染对应子 Tab。
3. **动态发现与订阅**：父插件通过 `ctx.slots.entriesOfSlot('plugin-slim.tabs')` + `ctx.slots.subscribe('plugin-slim.tabs', fn)`（配合 `ctx.slots.getVersion('plugin-slim.tabs')`）感知已注入的子 Tab（读取 `options.id` / `options.order` / `options.label`）；**0 注入项时零额外 UI，单装插件版不受任何影响**。
4. **任意加载顺序与热重载收敛**：子插件（`dsh-skill-slim`）调用 `ctx.slots.inject('plugin-slim.tabs', callback)`，无论两款插件谁先加载、谁先热重载，框架都会自动在声明生效时运行 `callback`、在声明回收时执行返回清理函数。
   - **已发现坑点**：延迟声明期间若 `callback` 抛异常，`SlotRegistry` 会永久退役该 `inject` 监听；因此子插件回调内必须 `try/catch` 兜底，绝不向外抛错。
5. **Prop 冲突硬门禁**：`SlotOutlet` 内置 `assertNoPropOverlap`，若父插件传给子组件的 `ownerProps` 与框架标准属性（如 `renderSlot`、`t`、`usePanelInfo` 等）重名，会直接抛出 `SlotAssemblyError`。因此跨插件 `ownerProps` 统一使用带 `slim` 前缀的专属键名。
6. **容器透传特性**：`SlotOutlet` 渲染子条目时使用 `<Anchor data-plugin="..." data-slot-item="" style={{ display: 'contents' }}>`，外层锚点不破坏 flex 布局，子根元素可直接参与父容器弹性伸缩。
7. **侧栏图标与宿主导航实证**：
   - `sidebar.panellist` 会向图标组件传入 `{ size, active }`，`dsh-skill-slim` 图标需响应 `props.size`（替代当前写死 `22`）；
   - `ctx.get('layout')?.selectPanel(panelId)` 确认存在（目标未注册时会抛错，必须 `try/catch`）；
   - `ctx.get('pluginNavigation')` 确认提供 `openList()`、`openBundle(packageName)`、`openItem(id)`——当未装 `dsh-plugin-slim` 但已知只读技能所属 `ownerPlugin` 时，可直接调 `openBundle(ownerPlugin)` 直达官方插件详情。

### 1.2 DSH 0.3 `SLOT_MAIN` 定高容器与防坍缩铁律
源码依据：`@deepseek-ai/dsh-client-ui-layout/src/client/AppFrame.module.css` 与 `dsh-plugin-slim/client.js`。

- DSH 0.3 的 `.centerCol`（`overflow: hidden`）+ `.mainPanel`（`display: flex; flex-direction: column; flex: 1; min-height: 0;`）是**严格定高视口弹性容器**。
- `dsh-skill-slim` 旧版 `client.js` 存在与早期 `plugin-slim` 相同的隐患：`.ss-root` 未锁定 `height: 100%; overflow: hidden` 与内部滚动体，且 `.ss-hero`/`.ss-skill` 带 `overflow: hidden` 却无 `flex-shrink: 0`，在真实 Electron 窗口中会被弹性压缩或裁切。
- **统一滚动契约（杜绝双顶栏与双滚动条）**：
  - **独立态**：`.ss-root` 占满 `100%` 定高，`overflow: hidden` → 顶部 `.ss-shell-top`（固定不滚，`flex: 0 0 auto`）+ 下方 `.ss-shell-body`（唯一滚动区，`flex: 1 1 auto; min-height: 0; overflow-y: auto`）+ 右侧固定滑出抽屉 `.ss-drawerhost`（`position: fixed; inset: 0; z-index: 9000`）。
  - **嵌入态**：`dsh-plugin-slim` 顶部保留紧凑的家族切换栏，下方给外部 Tab 提供 `.ps-slot-host`（`flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden;`）；`EmbeddedSkillPage` 挂载其中并隐藏重复外层品牌头，仅渲染紧凑工具条/视图导航 + 自身 `.ss-shell-body` 滚动区。
  - **小视口降级**：`@media (max-height: 580px), (max-width: 720px)` 下切回整页单滚动，避免顶栏挤压内容区。

---

## 2. 视觉体系与 Skill 需求驱动 UI 规范（已定稿，M2 设计输入）

### 2.1 同家族统一（只留真有用的工程与视觉基因，不盲搬多 Tab 壳子）
- 继承 `dsh-plugin-slim@0.4.5` 的硬工程与视觉质感：定高 `SLOT_MAIN` 内部单滚动体（`flex-shrink: 0` 防坍缩）、发丝边框（`--ss-hair`）、层次阴影（`--ss-elev`）、等宽数字（`tabular-nums`）、容器查询响应式（`@container skill-slim`）、浅/深色自适应与右侧滑出详情抽屉（`min(440px, 100vw)`）。
- 品牌图标采用已拍板的 **造型 1 · 叶与星芒**（128px 圆角深底应用图标 + 24px 侧栏线性图标），与 `dsh-plugin-slim`（叶 + 双风纹）一眼看出姊妹血统又清晰分野。

### 2.2 已锁定主题色：配色 D · 暮山兰紫（Orchid Dusk）
- **关键 CSS 规则**：`--ss-accent` 必须指向 `--ss-f-accent`（与 `plugin-slim` 的 `--ps-accent: var(--ps-f-accent)` 一致），**禁止**优先继承宿主的 `--dsw-alias-state-business-primary`；中性背景/文字/边框仍继承宿主变量以融入 DSH 浅深色。
- **锁定色值表（与插件版翠绿 `#287854` / `#6fdcab` 拉开 ~136° 色相，且距红/黄/绿语义色 ≥ 60°）**：
  - **浅色模式**：`--ss-f-accent: #9340ad`、`--ss-f-accent2: #76328d`、`--ss-f-onaccent: #ffffff`、`--ss-f-focus: #a452be`、`--ss-f-brandtint: rgba(147,64,173,.11)`、`--ss-f-brandline: rgba(147,64,173,.30)`
  - **深色模式**：`--ss-f-accent: #dfa6ff`、`--ss-f-accent2: #ecc4ff`、`--ss-f-onaccent: #1a0d22`、`--ss-f-focus: #e4b5ff`、`--ss-f-brandtint: rgba(223,166,255,.15)`、`--ss-f-brandline: rgba(223,166,255,.34)`
  - **128px 图标色板**：深底 `#2a1838 → #120a18`、柔光 `#a45fd0`、细边 `#e6b8ff`、叶渐变 `#f0d4ff → #c58be8 → #7a35a0`、星芒 `#fbf0ff → #e3b6ff`

### 2.3 Skill 需求驱动的信息架构（单工作区一气呵成 + 右侧详情抽屉）

不强行拆出经常空荡荡的「诊断 Tab」或割裂「看技能」与「休眠技能」——界面完全顺着 **看双体积 → 查用途与来源 → 顺手常驻休眠（仍可 `/技能名` 唤起）→ 深度查详情** 的自然流走：

1. **极简固定顶栏（`.ss-shell-top`）**：
   - **独立态**：暮山兰紫叶与星芒标 + 「轻装 · 技能」+ `0 Agent 工具 · 不读会话` + 可隐藏的姊妹切换胶囊 `[ 技能 | 插件 · 姊妹版 ]` + 右侧「撤销」「重新体检」。
   - **嵌入态（`slimEmbedded: true`）**：隐藏重复外层品牌标题与姊妹导流 Tab，仅保留一行紧凑动作条（快照/注册表状态胶囊 +「撤销」「重新体检」），把面积全还给内容区。
2. **紧凑首屏「双体积账本卡」（Hero）**：
   - 一句话白话结论 + 3 张核心数字卡：**每轮常驻目录开销**（`~X tokens`）/ **按需正文与附带资源**（平时 0 占用）/ **休眠已省与可减负空间**（强调仍可 `/技能名` 手动唤起）。
   - **按需浮现的提醒条（有才显示，没有不占位）**：
     - `host.registryComplete === false` → 温和提示「技能注册表仍在初始化」，自动短退避重拉 1 次并提供手动刷新按钮；
     - 存在「超 500 字截断」或「同名被遮蔽」技能 → 紧凑快捷胶囊，点一下即筛选出对应技能。
3. **统一主工作区（同屏完成筛选、预览与一键休眠）**：
   - **工具条**：实时搜索 + 状态筛选（`全部` / `常驻可休眠` / `已休眠` / `只读`；`超长截断`与`被遮蔽`仅在数量 > 0 时按需显示）+ 来源筛选胶囊（`全部来源` / `工作区` / `用户全局` / `插件附带` / `官方内置`）+ 排序切换（默认按常驻开销降序，可切按需正文降序 / 名称升序）。
   - **勾选即浮现的批量减负条**：勾选本地可写技能时才显示，实时汇总「已选 N 个 · 预计每轮省下 / 恢复 `~X tokens`」，配内联二次确认条（禁 `window.confirm`，单批单快照）。
   - **技能卡片**：名称 + 来源 + 状态 + 特点短标（`带脚本`、`含参考文档`、`超 500 字截断`等）+ 一句话用途 + **双体积对比条**（常驻 vs 按需）+ 直达操作（本地「常驻休眠 / 恢复常驻」，插件附带「去插件页管理」，点击卡片或「详情」打开右侧抽屉）。
4. **右侧滑出详情抽屉（`SkillDetailDrawer`）**：
   - 呈现完整 `description`（超 500 字处直观标出截断标尺）、`whenToUse` 与触发提示、`SKILL.md` 章节大纲（`headings`）、双体积细账、本地路径一键复制、只读原因与插件跳转、文件 SHA-256、底部固定操作按钮；复用 `--ss-*` 变量，支持 `Esc` 关闭与焦点回归。

---

## 3. 跨插件嵌入协议 v1.1（`plugin-slim.tabs`）

### 3.1 `dsh-plugin-slim`（宿主壳）契约
- 注册 `main[key='plugin-slim']` 时声明 `children: { 'plugin-slim.tabs': { kind: 'list', scope: 'root' } }`。
- 监听 `ctx.slots.subscribe('plugin-slim.tabs', ...)`，读取 `ctx.slots.entriesOfSlot('plugin-slim.tabs')`。
- **单装（无外部 Tab）**：顶栏与页面结构保持与 `0.4.5` 完全一致，零额外 UI、零行为回退。
- **合体（有外部 Tab）**：
  - 在 `.ps-shell-top` 顶部呈现已定稿的 **方案 A 家族切换器**（Segmented Control + Soft Elevation 轻浮起滑块 + 迷你双图标：插件翠绿 `#287854`/`#6fdcab`、技能暮山兰紫 `#9340ad`/`#dfa6ff`；叠加 Detent Snap 260ms 顿挫动效与落位 1px 轻沉提亮、`scale(.98)` 微按压、指针捕获拖拽两端 3px 硬限位 + 过半吸附、左右方向键切换、`prefers-reduced-motion` 降级；详见 `docs/design-refs/switcher-ref.html`）。
  - **顶栏 Split-Flap 机械翻牌联动**：切换「插件 ↔ 技能」时，左上徽章上下半片 3D 翻折（翠绿叶 ↔ 紫星芒）、标题后缀「插件 ↔ 技能」双字错峰翻牌（`插→技`、`件→能` 错峰 ~45ms，静止干净现代字形、翻动时现细中缝与阴影 + 2° 轻回弹）、插件二级 Tab 栏（`ViewNav`）像闸板一样平滑折叠收合、右侧动作区通过 `slimSetTopActions` 同位换装，顶栏始终保持单排无重复按钮；下方主工作台仅做克制顺向微滑落位。
  - **双模式扫描与写操作联动**：
    - 宿主维护 `familyScanMode`（`'current'` 默认仅体检当前页 / `'both'` 联合体检插件与技能，持久化 `plugin-slim:family-scan-mode:v1`），合体态在顶栏「重新体检」旁提供紧凑 Split Button 切换双模式或单次一并体检；单装态隐藏下拉；
    - 宿主维护 `hostRevision`（插件页任一写操作成功后递增）与 `syncScanToken`（触发联合体检时递增），并透传 `slimRequestHostRefresh()` 供子插件在联合模式下联动刷新插件页。
  - 切到外部 Tab（如 `skills`）时，隐藏插件视图导航与 `.ps-shell-body`，渲染 `.ps-slot-host` 并调用：
    ```js
    props.renderSlot('plugin-slim.tabs', {
      slimEmbedded: true,
      slimHostVersion: selfVersion,
      slimSwitchTab: switchFamilyTab,
      slimSetTopActions: setEmbeddedTopActions,
      slimHostRevision: hostRevision,
      slimSyncScanToken: syncScanToken,
      slimScanMode: familyScanMode,
      slimRequestHostRefresh: requestHostRefresh,
    }, { only: activeFamilyTab })
    ```
    （所有自定义 prop 统一 `slim` 前缀，严防触发 DSH `SlotOutlet` 的 `assertNoPropOverlap` 报错。）
  - `slimSwitchTab('plugins', { ownerPlugin })`：切回插件 Tab；若携带 `ownerPlugin`，按 `packageName` / `name` / `entryId` 精准定位对应插件并打开 `PluginDetailDrawer`；未命中或报告未就绪时自动切到「全部插件」并预填搜索框（报告到达后再补定位）。

### 3.2 `dsh-skill-slim`（子插件）契约
- 通过 `ctx.slots.inject('plugin-slim.tabs', ...)` 订阅槽位声明：
  - **声明存在**：撤除独立侧栏与独立 `main` 面板，注册 `{ name: 'plugin-slim.tabs', id: 'skills', order: 20, label: () => '技能' }` 指向 `EmbeddedSkillPage`；若当前正停留在独立 `skill-slim` 面板，安全尝试 `ctx.get('layout')?.selectPanel('plugin-slim')` 避免白屏。
  - **声明不存在或被卸载**：立即挂载独立侧栏（`id: 'skill-slim'`，`order: 22`）与独立 `main`（`key: 'skill-slim'`），顶部显示姊妹插件导流 Tab（支持隐藏并持久化 `dsh-skill-slim:hide-sister-tab`）。
- **单排顶栏接力与双模式联动**：
  - 收到 `props.slimSetTopActions` 时，将嵌入态的摘要状态、撤销（`onUndo` / `canUndo` / `undoSummary` / `busy`）与刷新（`onRefresh` / `loading`）描述符上报宿主顶栏，自身隐藏重复的 `.ss-shell-top` 按钮行；未传 `slimSetTopActions` 时平滑回退为自带紧凑动作条。
  - 监听 `props.slimHostRevision` 与 `props.slimSyncScanToken` 变化，静默重新拉取 `api/skill-slim/report`；在 `slimScanMode === 'both'` 且用户触发技能页刷新时调用 `props.slimRequestHostRefresh()` 同步刷新插件页。
- **兼容旧版 props**：`EmbeddedSkillPage` 同时识别 `props.slimEmbedded === true || props.embedded === true` 与 `props.slimSwitchTab || props.switchTab`。

---

## 4. 分阶段里程碑与指挥塔分工

### M1 · DSH 0.3 槽位与容器摸底（✅ 已完成源码实证）
- [x] 核验 DSH `0.3.0-rc.4` `SlotRegistry` / `SlotCore` / `SlotOutlet` / `AppFrame` / `ILayout` / `pluginNavigation` 源码契约
- [x] 核验 `dsh-plugin-slim@0.4.5` 三层工作台与定高滚动实现
- [x] 落盘本路线图与嵌入协议 v1

### M2 · `dsh-skill-slim` 前端一步到位重构与 DSH 0.3 适配（✅ 已完成终审，2026-12-20）
- **改动白名单（仅限 `dsh-skill-slim` 仓）**：
  - Track B（**MiniMax `mcode`**）：`icon.svg`、`client.js`、`docs/ui-preview.html`、`scripts/dev.cjs`、`README.md`、`docs/任务单4-TrackB-交付回执.md`
  - Track A / 测试（指挥塔或 **DeepSeek `dsh headless`**）：`test/client.test.js`（新增前端纯函数与状态流单测）与 `scripts/verify.cjs`（确认自动纳入 `test/*.test.js`）
  - Track C（**DeepSeek `dsh headless --permission-mode read-only`**）：跨厂独立只读审计 MiniMax 改动
- **必须交付项**：
  1. 正式落盘 **D1（暮山兰紫 × 叶与星芒）** `icon.svg` 与 24px 侧栏线性图标，按 Skill 自身需求重构为 **紧凑双体积账本 + 单工作区一气呵成 + 右侧滑出详情抽屉 `SkillDetailDrawer` + 异常按需浮现**；
  2. DSH 0.3 契约补全：`host.registryComplete === false` 温和提示与 1 次自动短退避重试；`HOST_IDENTITY_UNVERIFIED` / `UNAUTHORIZED` / `FORBIDDEN` / `HOST_AUTH_UNAVAILABLE` 及纯文本 401/403/503 诚实错误提示（明确「未修改任何技能文件」）；
  3. 定高容器防坍缩实现 + `docs/ui-preview.html` / `scripts/dev.cjs` 新增**「定高 Electron 视口（760px）」开关**、浅/深色切换、宽/窄屏切换与 5 种演示场景（标准多来源 / 合体嵌入态 / 未装姊妹插件 / 注册表初始化中 / 门禁与冲突告警）；
  4. 侧栏图标响应 `props.size`，暴露只读 `window.__skillSlimTestExports` 纯函数测试钩子。
- **验收门禁**：
  - 纸面：`npm run verify` 全绿、`npm pack --dry-run` 精确文件清单、Track C 独立审计归零；
  - 真实渲染：在真实浏览器打开 `scripts/dev.cjs` / `docs/ui-preview.html` 的「定高视口模式」，实测宽/窄屏、浅/深色、抽屉滑出、批量确认与零坍缩/零双滚动条。

### M3 · 双仓合体联调（`dsh-plugin-slim` ↔ `dsh-skill-slim`）
- **改动白名单（已获用户跨仓授权，分仓顺序落盘）**：
  - `f:\工作区\dsh-plugin-slim`：`client.js`（声明 `plugin-slim.tabs` 槽位 + 家族切换器 + `.ps-slot-host` + `ownerPlugin` 定位）、`docs/ui-preview.html`（增加嵌入槽模拟场景）、`test/client.test.js`；
  - `f:\工作区\dsh-skill-slim`：`client.js`（如有联调微调）、补充双装合体校验用例。
- **指挥塔分工**：MiniMax `mcode` 改前端 + DeepSeek 只读审计；严禁改动两仓锁定骨架与 `~/.dsh`。
- **真实宿主验收矩阵（打破纸面幻觉）**：
  - 隔离 `$DSH_HOME` 启动 DSH `0.3.0-rc.4` web 服务，用真实浏览器验证 5 种安装矩阵：
    1. 仅装 `dsh-skill-slim`（独立侧栏 + 姊妹导流）；
    2. 仅装 `dsh-plugin-slim`（无多余 Tab，外观零回退）；
    3. 先装 `plugin-slim` 后装 `skill-slim`（自动合体单侧栏双 Tab）；
    4. 先装 `skill-slim` 后装 `plugin-slim`（反向顺序自动收敛，无双侧栏）；
    5. 禁用/卸载 `plugin-slim` 后 `skill-slim` 自动恢复独立侧栏入口。
  - 跨 Tab 联动验收：技能页点击插件附带只读技能的「去插件管理停用」→ 切回插件 Tab 并高亮/打开对应插件详情。
  - 跨版本 `localStorage` 验收：注入旧版 `dsh-skill-slim:hide-sister-tab` 与 `plugin-slim:last-report:v1` 旧缓存后冷启动，确认无脏状态或报错。

### M4 · 真机目视验收与协同发版
- 核对 `dsh-skill-slim/package.json` 的 `peerDependencies` / `engines.dsh`（评估是否与 `dsh-plugin-slim` 对齐为 `>=0.3.0-rc.1 <0.4.0` 以满足 DSH 0.3 门禁口径）。
- 在真实 DSH Desktop Electron 窗口进行本地安装与目视验收（宽/窄屏、浅/深色、独立/合体双态）。
- 仓库瘦身：将已结案执行单与回执归档到 `docs/archive/`，同步更新两仓 `docs/HANDOFF.md` 与 `CHANGELOG.md`。
- 等用户最终拍板后，再执行 `git commit` / `git push` / `npm publish` 与 dshopen 收录提交。

### M5 · 发版后能力做深（✅ 已完成并发布 `v0.2.0`，2026-12-24）
- [x] **Skill 描述重合 / 抢触发诊断**（`lib/overlap.js` 三层检测 + `client.js` 按需折叠诊断面板与抽屉跨技能对比）；
- [x] **常驻大头与 500 字截断丢触发词诊断**（`lib/diagnostics.js` Top 5 占比 + 截断后半段触发词检测 + 420–500 字近限提示）；
- [x] **同名遮蔽与跨作用域覆盖链**（`shadowChains[]` + `fileSha256` 三态内容比对）；
- [x] **30 天可观测技能触发记录 + 官方规则静态引用 + 保护锁 fail-closed + 对称一键安装 + 成品门面（`v0.3.0` 已本地完成并过双 Pro 审计、真机冒烟与 760px 实渲染验收，待用户拍板发版，2026-12-24）**。

---

## 5. 变更记录

| 日期 | 变更摘要 |
|---|---|
| 2026-12-20 | 初始定稿：落盘 M1 DSH `0.3.0-rc.4` 源码摸底结论、嵌入协议 v1 与 M2–M5 推进计划 |
| 2026-12-20 | M2 收口完成：D1 图标与需求驱动单工作区 + 右侧抽屉上线，过 DeepSeek 跨厂独立审计与 P1/P2 修复、补齐 `test/client.test.js`（95 项单测全绿）、真实浏览器 760px 定高 7 项实测通过；执行单与回执已归档至 `docs/archive/` |
| 2026-12-21 | M3-a & M3-b 收口完成：`dsh-plugin-slim` 落地 `plugin-slim.tabs` 宿主壳与方案 A 切换器；`dsh-skill-slim` 接入协议 v1.1 并协同修完 Track C 审计 P1-1（写盘 `busy` 竞态）与 6 项 P2；两仓单测全绿（`plugin-slim` 592/592、`skill-slim` 104 项 0 失败）、760px 定高浏览器 7 项实测通过，过程文档均已归档至 `docs/archive/` |
| 2026-12-22 | M3-c 隔离真机 5 矩阵收口完成：新增隔离双装脚本 `scripts/smoke-combo.mjs`（不打入 npm 包），实跑真实 DSH `0.3.0-rc.4` 5/5 矩阵 62/62 项全通过，并在真实 DSH 0.3 Web 宿主 + 浏览器中完成 5 种装卸顺序实渲染验收（含免重启免刷新热卸载 `dsh-plugin-slim` 自动恢复独立 `轻装 · 技能` 侧栏、联合体检严格各 1 次请求、0 控制台报错） |
| 2026-12-24 | M5（P1 深度体检）收口并发布 `v0.2.0`：新增 `lib/overlap.js`（三层触发/描述重合检测）与 `lib/diagnostics.js`（常驻大头 Top 5、超 500 字截断丢触发词、同名遮蔽链与三态内容比对），前端新增按需折叠诊断面板（0 异常零占位、绝不自动勾选）与抽屉对比切换；过双线跨厂只读审计（4 P1 + 6 P2 全修）、137 项单测全绿、760px 浏览器实渲染 0 报错、隔离 DSH `0.3.0-rc.4` 单装 27/27 与双装 62/62 全通过；过程文档已归档至 `docs/archive/` |
| 2026-12-24 | P2（`v0.3.0` 基础骨架一步到位）本地收口待拍板：落地正交四事实模型（独立按需 `GET /api/skill-slim/usage` + `lib/rules.js` 官方规则静态引用 + `lib/protection.js` fail-closed 保护锁 + `excludedSkills` 归零 + `ageDays`）、对称单包一键安装 `dsh-plugin-slim`、存量 `userInvocable: false` 文案与批量 `expectedHashes` 补洞；通过 Kimi K3.1 Pro + MiniMax-M4 双 Pro 跨厂只读审计并清零全部 P0/P1/P2，188 项单测全绿、隔离 DSH `0.3.0-rc.4` 单装 27/27 与双装 5 矩阵 62/62 全通过、760px 真实浏览器 6 大场景 0 报错实渲染验收通过；拍齐 6 张脱敏 `assets/readme/*.png` 成品图并升级 `README.md` 旗舰门面 |
