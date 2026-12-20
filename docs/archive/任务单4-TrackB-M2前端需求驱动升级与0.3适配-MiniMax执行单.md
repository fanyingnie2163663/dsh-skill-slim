# 任务单 4 · Track B：M2 前端需求驱动升级、D1 主题换装与 DSH 0.3 适配（MiniMax 执行单）

> **执行方**：MiniMax (`mcode`, `MiniMax-M4`)  
> **参考真相源**：`docs/ROADMAP.md`、`docs/HANDOFF.md`、`docs/HANDOFF_SPEC.md`、`lib/routes.js`、`lib/http.js`  
> **只读参考（严禁写入）**：`f:\工作区\dsh-plugin-slim\client.js`（仅参考定高防坍缩 CSS、抽屉交互与错误分类工程习惯，**绝不照搬多 Tab 壳子**）

---

## 1. 严格文件写入白名单（越界直接退回）

- **允许修改 / 新建**：
  - `icon.svg`
  - `client.js`
  - `docs/ui-preview.html`
  - `scripts/dev.cjs`
  - `README.md`
  - `docs/任务单4-TrackB-交付回执.md`
- **严格禁止触碰**：
  - `lib/*`、`test/*`、`scripts/verify.cjs`、`scripts/smoke-dsh.mjs`、`package.json`、`cordis.patch.yml`、`docs/HANDOFF.md`、`docs/ROADMAP.md`、`~/.dsh`、`f:\工作区\dsh-plugin-slim` 及任何工作区外路径。

---

## 2. 已锁定的视觉与品牌规格（D1：暮山兰紫 × 叶与星芒）

### 2.1 `icon.svg`（128×128 正式版）
替换为已拍板的 **暮山兰紫（Orchid Dusk）× 造型 1（叶与星芒）**：
```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" role="img" aria-label="轻装 · 技能 Skill Slim">
  <defs>
    <linearGradient id="ss-bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#2a1838"/>
      <stop offset="100%" stop-color="#120a18"/>
    </linearGradient>
    <radialGradient id="ss-glow" cx="76%" cy="34%" r="58%">
      <stop offset="0%" stop-color="#a45fd0" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#a45fd0" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="ss-rim" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#e6b8ff" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="#e6b8ff" stop-opacity="0.06"/>
    </linearGradient>
    <linearGradient id="ss-leaf" x1="1" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#f0d4ff"/>
      <stop offset="48%" stop-color="#c58be8"/>
      <stop offset="100%" stop-color="#7a35a0"/>
    </linearGradient>
    <linearGradient id="ss-spark" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fbf0ff"/>
      <stop offset="100%" stop-color="#e3b6ff"/>
    </linearGradient>
    <mask id="ss-leaf-cut">
      <rect width="128" height="128" fill="#ffffff"/>
      <path d="M46 100Q64 76 86 52" fill="none" stroke="#000000" stroke-width="6.5" stroke-linecap="round"/>
    </mask>
  </defs>
  <rect width="128" height="128" rx="28" fill="url(#ss-bg)"/>
  <rect width="128" height="128" rx="28" fill="url(#ss-glow)"/>
  <rect x="1.25" y="1.25" width="125.5" height="125.5" rx="26.75" fill="none" stroke="url(#ss-rim)" stroke-width="1.5"/>
  <path d="M47 99C45.5 72 58 45 93 36c6-1.5 9 2 8 8-5.5 36-28 53-54 55Z" fill="url(#ss-leaf)" mask="url(#ss-leaf-cut)"/>
  <path d="M36 18l4.4 13.6L54 36l-13.6 4.4L36 54l-4.4-13.6L18 36l13.6-4.4Z" fill="url(#ss-spark)"/>
  <path d="M63 18.5l1.7 4.8 4.8 1.7-4.8 1.7L63 31.5l-1.7-4.8-4.8-1.7 4.8-1.7Z" fill="url(#ss-spark)" opacity="0.78"/>
</svg>
```

### 2.2 侧栏线性图标（`client.js` `sidebar.panellist`）
- 采用 **造型 1 线性版（24×24 viewBox）**：
  - `<path d="M9 20.5C8.5 14.5 12 10.2 20.2 8.6C20.8 15.2 17.4 20 9 20.5Z" />`
  - `<path d="M6.4 3.2l1 2.6 2.6 1-2.6 1-1 2.6-1-2.6-2.6-1 2.6-1Z" />`
- **必须响应 DSH 0.3 侧栏 `props.size`**（例如 `function Icon(props) { var size = props && typeof props.size === 'number' && props.size > 0 ? props.size : 20; return renderBrandIcon(React, size) }`）。

### 2.3 独立暮山兰紫 CSS 变量体系（`--ss-*` 前缀，`.ss-root` 与 `.ss-drawerhost` 共享）
- **关键铁律**：`--ss-accent: var(--ss-f-accent)`、`--ss-focus: var(--ss-f-focus)`，**绝不继承宿主 `--accent-color` 或 `--dsw-alias-state-business-primary`**（否则会与插件版洗成同色）；中性底/文字/边框仍优先继承宿主变量（`--bg-primary` / `--dsw-alias-bg-base`、`--text-primary` / `--dsw-alias-label-primary`、`--border-color` / `--dsw-alias-border-l2`）以自然融入 DSH 浅深色。
- **浅色**：`--ss-f-accent:#9340ad`、`--ss-f-accent2:#76328d`、`--ss-f-onaccent:#ffffff`、`--ss-f-focus:#a452be`、`--ss-f-brandtint:rgba(147,64,173,.11)`、`--ss-f-brandline:rgba(147,64,173,.30)`；中性兜底冷白 `#f8f7fa` / `#ffffff` / `#f2eff5`。
- **深色**（同时覆盖 `:root[data-theme="dark"]`、`:root.dark`、`.ss-root[data-theme="dark"]`、`.ss-drawerhost[data-theme="dark"]` 与 `@media(prefers-color-scheme:dark)`）：`--ss-f-accent:#dfa6ff`、`--ss-f-accent2:#ecc4ff`、`--ss-f-onaccent:#1a0d22`、`--ss-f-focus:#e4b5ff`、`--ss-f-brandtint:rgba(223,166,255,.15)`、`--ss-f-brandline:rgba(223,166,255,.34)`；中性兜底 `#0f0c14` / `#17131e` / `#201a2a`。
- **语义色隔离**：健康常驻绿（浅 `#23724d` / 深 `#7fd9aa`）、超长截断/警告琥珀黄（浅 `#9a5a08` / 深 `#f2c47c`）、错误/冲突危险红（浅 `#a13f3f` / 深 `#f4a59f`）、只读/信息蓝（浅 `#326c9b` / 深 `#8fc6ec`），均与暮山兰紫主色清晰分离。

---

## 3. `client.js` 核心改造要求（需求驱动，一步到位）

### 3.1 定高宿主容器防坍缩与单滚动架构（真实 DSH 0.3 Electron 铁律）
DSH 0.3 的 `AppFrame` `.mainPanel` 为 `display:flex; flex-direction:column; flex:1; min-height:0;`（外层 `overflow:hidden`）：
- `.ss-root`：`display:flex; flex-direction:column; width:100%; height:100%; min-height:100%; max-height:100%; overflow:hidden; container-type:inline-size; container-name:skill-slim;`
- **防坍缩**：`.ss-root > * { flex-shrink: 0; }`、`.ss-shell-body-inner > * { flex-shrink: 0; }`、`.ss-skills > * { flex-shrink: 0; }`。
- **两段式单滚动**：
  - `.ss-shell-top`（`flex: 0 0 auto; border-bottom: 1px solid var(--ss-hair); background: var(--ss-bg);`）：居中 `max-width: 1120px` 固定顶栏；
  - `.ss-shell-body`（`flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain;`）：唯一滚动视口，内部 `.ss-shell-body-inner`（`max-width: 1120px; margin: 0 auto;`）。
- **小视口降级**：`@media (max-height: 580px), (max-width: 720px)` 下切为 `.ss-root { overflow-y: auto; }` 且 `.ss-root > .ss-shell-body { flex: 0 0 auto; overflow: visible; }`，防止矮屏顶栏挤占内容区。
- **嵌入态（`.ss-root.ss-embedded`）**：外层 `height: 100%; min-height: 0; flex: 1 1 auto;`；隐藏重复的品牌大标题与姊妹导流 Tab，仅在 `.ss-shell-top` 呈现紧凑单行工具条（快照/状态轻胶囊 + 「撤销」+「重新体检」），避免与 `dsh-plugin-slim` 顶栏叠罗汉或出现双滚动条。

### 3.2 按 Skill 需求设计的主界面（单工作区一气呵成 + 右侧详情抽屉）
**严禁硬造空荡荡的 4 页 Tab 壳子**，所有高频动作在同一工作区顺畅闭环：
1. **顶栏**：
   - 独立态：暮山兰紫叶与星芒标 + 「轻装 · 技能」+ `0 Agent 工具 · 不读会话` 徽章 + 可隐藏的姊妹切换胶囊 `[ 技能 | 插件 · 姊妹版 ]` + 「撤销」「重新体检」；
   - 嵌入态：紧凑单行工具条（技能概览摘要/状态胶囊 + 「撤销」「重新体检」）。
2. **紧凑首屏「双体积账本卡」（Hero）**：
   - 一句话白话结论 + 3 张紧凑数字卡：**每轮常驻目录开销**（`~X tokens`，注明含 `<available_skills>` 框架、仅可自动调用计入）/ **按需正文与附带资源**（`~Y tokens / Z KB`，注明平时不占上下文）/ **休眠已省与可减负空间**（`已省 ~A tokens` + 可管理常驻空间，强调仍可 `/技能名` 唤起）。
   - **异常按需浮现（有才渲染，没有不占空位）**：
     - `host.registryComplete === false`：在 Hero 上方显示温和提示横幅「技能注册表仍在初始化，当前清单可能还不完整」，**自动安排最多 1 次短退避重试（约 2200ms，卸载或手动刷新时自动取消，绝不死循环）**，并附「立即重新体检」按钮；
     - 存在 `truncatedDescriptions > 0` 或 `shadowedSkills > 0`：在 Hero 底部给出紧凑一键筛选快捷条，点击即筛选出对应技能（同时确保顶部筛选胶囊可见）。
3. **统一主工作区工具条**：
   - 实时搜索框（匹配名称、用途、`description`、来源、标签）；
   - 状态筛选胶囊：`全部`、`常驻可休眠`、`已常驻休眠`、`只读（插件/内置）`；**`超长截断` 与 `被遮蔽` 胶囊仅在对应数量 > 0（或当前正选中该筛选）时按需展示**；保留左右方向键无障碍切换；
   - 来源筛选胶囊：`全部来源`、`工作区`、`用户全局`、`插件附带`、`官方内置`；
   - 排序切换：`按常驻开销`（默认，保持默认状态分组与降序） / `按按需正文` / `按名称 A-Z`。
4. **勾选即浮现的批量减负栏**：
   - 仅当勾选 ≥ 1 个本地可写技能时出现；
   - **实时计算预计每轮变化量**（如「已选 2 个可写常驻技能 · 预计每轮省下 ~314 tokens」或恢复时「预计每轮增加 ~74 tokens」）；
   - 内联二次确认条（严禁 `window.confirm`），写明涉及技能名单、单批单快照可一次撤销。
5. **清晰可扫读的技能卡片（SkillCard）**：
   - 勾选框（仅本地可写技能显示）+ 名称 + 来源徽章 + 状态徽章 + 特点短标（最多 4 个）；
   - 一句话 `purpose` + 触发提示；
   - **双体积对比条**：直观并列「每轮常驻 `~X tokens`」与「按需正文 `~Y tokens`（附带 N 个文件 / Z KB）」；
   - 右侧操作区：本地可写技能「常驻休眠」（附 `仍可 /name 唤起`）/「恢复常驻」；插件附带只读技能「去插件管理停用」；所有卡片均可点击标题或「详情」按钮打开右侧抽屉（点击勾选框或操作按钮不误触抽屉）。
6. **右侧滑出详情抽屉（`SkillDetailDrawer`）**：
   - `position: fixed; inset: 0; z-index: 9000`（`.ss-drawerhost` 独立挂入同一套 `--ss-*` `THEME_VARS`，支持浅/深色自适应）；
   - 顶部：技能名 + 状态/来源徽章 + 关闭按钮（支持 `Esc` 关闭与焦点管理）；
   - 正文可滚动区：
     - **完整 `description`（含 500 字截断点可视化标尺）**：前 500 字与超出部分之间清晰标出截断线；
     - `whenToUse` 与触发提示；
     - `SKILL.md` 章节大纲（`headings`）；
     - 双体积明细（目录行字符/tokens、是否被截断、正文字符/tokens/字节、附带文件数与大小）；
     - 本地路径（带「复制路径」按钮，含无剪贴板降级）；
     - 若不可写：清晰解释只读原因，若为 `plugin-provided` 且有 `ownerPlugin`，提供「去插件页管理」按钮；
     - 元信息（结构形态、rank 优先级、文件 SHA-256，若被遮蔽则说明胜出来源 `shadowedBy`）；
   - 底部固定栏：本地可写技能提供主操作按钮（「常驻休眠」/「恢复常驻」），只读插件技能提供「去插件管理停用」。

### 3.3 DSH 0.3 宿主身份门禁错误处理（严防误报与假话）
- 改造 `request(path, options)`：
  - 若 `response.json()` 失败（例如 DSH 0.3 WebServer 准入层直接返回纯文本 `401` / `403` / `503`），**不得一律扔出“无法识别的内容”**；应根据 HTTP 状态码映射为结构化错误：
    - `401` → `code = 'UNAUTHORIZED'`
    - `403` → `code = 'FORBIDDEN'`
    - `503` → `code = 'HOST_AUTH_UNAVAILABLE'`
  - 保留后端返回的结构化 `code`、`error`、`detail`、`failures` / `failedItems`、`canForceRevert`、`snapshotId`。
- 新增清晰中文人话错误标题与提示（明确区分「确定未改动任何技能文件」与「结果待确认」）：
  - `HOST_IDENTITY_UNVERIFIED`：「无法确认宿主身份，已拒绝本次写入」→ 提示本次未修改任何技能文件，请从 DSH 面板内操作或升级 DSH 后重试；
  - `UNAUTHORIZED` / `FORBIDDEN`：「当前会话未通过 DSH 身份验证，已拒绝本次操作」→ 明确未修改任何技能文件，请刷新 DSH 页面或重新打开面板；
  - `HOST_AUTH_UNAVAILABLE`：「DSH 身份验证服务暂不可用，本次未写入」→ 明确未修改任何技能文件，请稍后重试；
  - `SKILL_CONFLICT`、`UNDO_CONFLICT`、`READONLY_SKILL`、`INVALID_FRONTMATTER`、`SKILL_NOT_FOUND`、`SNAPSHOT_NOT_FOUND`、`INVALID_INPUT` 全部给出明确人话与动作按钮；
  - 网络中断/未知 5xx 绝不谎称“未修改”，诚实提示「本次操作结果待确认，请点击「重新体检」核对最新状态」。

### 3.4 跨插件嵌入协议 v1 与宿主导航（对齐 M1 实测事实）
- 识别嵌入态：`var embedded = props.slimEmbedded === true || props.embedded === true`；
- 切换回插件页回调：`var switchTab = typeof props.slimSwitchTab === 'function' ? props.slimSwitchTab : typeof props.switchTab === 'function' ? props.switchTab : null`；
- 点击插件附带技能的「去插件管理停用」：
  1. 嵌入态且 `switchTab` 存在 → 调用 `switchTab('plugins', skill && skill.ownerPlugin ? { ownerPlugin: skill.ownerPlugin } : {})`；
  2. 独立态且 `host.sisterPlugin.installed === true` → 尝试 `(hostCtx.get && hostCtx.get('layout') || hostCtx.layout)?.selectPanel('plugin-slim')`（包在 `try/catch`）；
  3. 独立态且未装插件版 → 若 `skill && skill.ownerPlugin` 且 `pluginNavigation.openBundle` 可用，直接 `openBundle(skill.ownerPlugin)`；否则若 `pluginNavigation.openList` 可用或有姊妹导流 Tab，按优先级平滑引导。
- `ctx.slots.inject('plugin-slim.tabs', ...)` 回调内全程 `try/catch` 保护；当动态从独立态切入合体态时，撤除独立入口并安全尝试通知 `layout.selectPanel('plugin-slim')`（仅在无异常时，不阻断挂载）。
- 暴露只读纯函数测试钩子 `window.__skillSlimTestExports`（不暴露任何写盘或改宿主状态的能力）：
  - `THEME_VARS`、`STYLE_TEXT`、`SORT_OPTIONS`、`normalizeSort`、`classifyHttpFailure`、`errorTitle`、`errorHint`、`isSafeUnchangedWriteError`、`filterSkills`、`sortSkills`、`computeSelectionDelta`、`visibleFiltersForCounts`。

### 3.5 `verify.cjs` 禁用模式绝对红线（务必自查！）
`client.js` 会被 `scripts/verify.cjs` 扫描，**必须 0 命中**：
- 严禁出现 `innerHTML`、`dangerouslySetInnerHTML`、`window.confirm(`、`eval(`、`new Function`、`child_process`、`sessions:read`、`@deepseek-ai/dsh-tools`、`@deepseek-ai/schemastery`、`zod`、`typert`；
- **特别注意**：`client.js` 中**不得出现任何 `http://`（除 localhost/127.0.0.1/[::1]）或 `https://` 字符串**（连注释里、SVG `xmlns` 里都不要写 `http://www.w3.org/2000/svg`！React `createElement('svg', ...)` 本身不需要 `xmlns`）。

---

## 4. `docs/ui-preview.html`、`scripts/dev.cjs` 与 `README.md` 升级要求

1. **`docs/ui-preview.html` + `scripts/dev.cjs`（零外网依赖，加载真实 `client.js`）**：
   - 新增 **「定高 Electron 视口（760px）」开关（默认开启！）**，模拟真实 DSH Desktop `.mainPanel` 的 `height: 760px; display: flex; flex-direction: column; overflow: hidden;` 容器约束，彻底暴露任何 flex 坍缩或双滚动条问题（也支持切到「自由高度」对比）；
   - 保留浅/深色切换、宽/窄屏切换与「重置演示」；
   - 升级为 **5 种演示场景**：
     1. `standard`：标准多来源体检（含超长截断、同名遮蔽、插件附带、内置只读、符号链接只读、已休眠）；
     2. `merged`：合体双 Tab 嵌入模式（顶部模拟 `dsh-plugin-slim` 翠绿插件点 + 暮山兰紫技能点切换栏，把 `slimEmbedded: true` 与 `slimSwitchTab` 传给真实 `client.js`，点击插件附带技能「去插件管理停用」弹出清晰回传提示显示收到的 `ownerPlugin`）；
     3. `uninstalled`：未装姊妹插件导流模式；
     4. `incomplete`：DSH 0.3 注册表初始化中（首次返回 `registryComplete: false` + 精简列表，触发前端温和提示与自动短退避重拉后变为 `registryComplete: true` 完整列表！）；
     5. `conflict`：冲突与 0.3 门禁告警演示（覆盖乐观锁 `409 SKILL_CONFLICT`、`409 UNDO_CONFLICT` 以及可演示的 `403 HOST_IDENTITY_UNVERIFIED` 宿主身份拒绝提示）。
   - `docs/ui-preview.html` 内的轻量虚拟 React 运行时需完整支持新用到的 DOM 属性/事件（如键盘 `onKeyDown`、抽屉 `position: fixed`、`<select>` 或自定义排序按钮等），不得有控制台报错。
2. **`README.md`**：
   - 更新产品界面说明与能力描述（对齐需求驱动的单工作区 + 右侧详情抽屉、D1 暮山兰紫与插件版视觉区分、DSH `0.3.x` 适配与安全门禁、零构建与 0 Agent 工具红线）。

---

## 5. 完成自检与交付回执

完成后请自行运行：
1. `npm run verify`（必须 0 失败、0 禁用模式命中）；
2. `npm pack --dry-run`（确认发布清单仍保持干净）；
3. 核查 `git status --short`，确认仅改动白名单内文件。

将改动摘要、自检命令与输出、以及已知待真机验收盲区写入 **`docs/任务单4-TrackB-交付回执.md`**。
