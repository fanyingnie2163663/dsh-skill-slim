# 任务单 7（Track B2 · MiniMax）：M4 将 `dsh-skill-slim` 单装插件推荐统一为方案 A 轻量卡片

## 1. 背景与事实依据

- 目标仓库：`f:\工作区\dsh-skill-slim`
- 当前状态：`dsh-skill-slim` 单装态在顶栏放了一个 `[ 技能 | 插件 · 姊妹版 ]` 占位双 Tab。用户反馈：
  1. 「姊妹版 / 姊妹标签」称呼生硬，只需直白说清分工：**轻装 · 插件管插件与 Agent 工具、轻装 · 技能管 Skill 双体积与常驻休眠**；
  2. 两款插件统一采用**方案 A**：撤掉单装顶栏多余的占位双 Tab，改在内容区 Hero 结论卡下方放一条克制的轻量推荐卡（翠绿点缀，呼应 `dsh-plugin-slim` 主题色），支持「不再提示」持久化与页脚恢复，一旦合体（`embedded === true`）自动彻底消失！

## 2. 严格文件写入白名单

- **仅允许修改 / 新建**：
  1. `f:\工作区\dsh-skill-slim\client.js`
  2. `f:\工作区\dsh-skill-slim\docs\ui-preview.html`
  3. `f:\工作区\dsh-skill-slim\docs\任务单7-TrackB-M4插件推荐卡方案A-MiniMax回执.md`
- **严禁触碰**：`lib/*`、`test/*`、`package.json`、`README.md`、`scripts/*`、`F:\工作区\dsh-plugin-slim`、`~/.dsh` 及其他任何文件。
- **硬红线**：
  - **严禁修改 `HIDE_SISTER_KEY = 'dsh-skill-slim:hide-sister-tab'`**（保持跨版本 `localStorage` 兼容，旧用户已隐藏的升级后继续生效！）；
  - 保持 ES2020 纯 `React.createElement` IIFE、零构建、无禁用模式（无外网请求/URL、`window.confirm`、`innerHTML`、`eval`、`new Function`；注意：`dsh-skill-slim/scripts/verify.cjs` 禁止 `client.js` 中出现 `https://` 绝对外链，因此**绝不要**在 `dsh-skill-slim/client.js` 里写 `https://github.com/...`！只提供本机安装命令复制与宿主 `pluginNavigation` 跳转！）；
  - 保持 `.ss-root` 定高防坍缩与单纵向滚动（`.ss-shell-body` 唯一滚动区）。

## 3. 必须交付项与契约

### 3.1 `client.js` 改造为方案 A 轻量插件推荐卡
1. **清爽单装顶栏（移除顶栏占位双 Tab）**：
   - 移除 `ShellTop` 中的 `.ss-sistertabs`（`[ 技能 | 插件 · 姊妹版 ]`）与 `topTab` 切整页分支；
   - 单装顶栏更简洁：左侧暮山兰紫叶与星芒标 + `轻装 · 技能` + `0 Agent 工具 · 不读会话` + 副标题；右侧 `撤销` + `重新体检`。
   - 嵌入态（`embedded === true`）保持协议 v1.1 行为 100% 不变（有 `slimSetTopActions` 时隐藏 `.ss-shell-top` 单排接力，旧版 v1 宿主保留紧凑 `.ss-shell-top`）。
2. **内容区方案 A 轻量推荐卡（`PluginPromoCard`，仅 `!embedded && promoVisible` 展示）**：
   - 摆放位置：紧接 `Hero` 结论卡下方（位于 `Hero` 与工具条之间；首屏 `initialFailure` 或加载中不强抢焦点，加载出 `report` 后自然呈现）。
   - 视觉风格：`.ss-pluginpromo`（`flex-shrink: 0`），采用克制的翠绿点缀（浅 `#287854` / 深 `#6fdcab`，呼应 `dsh-plugin-slim` 品牌色），左侧插件叶+双风纹迷你图标，浅/深色与窄屏 `@container skill-slim (max-width: 650px)` 自适应折行，零溢出。
   - **未安装插件版（`host.sisterPlugin.installed !== true`）**：
     - 标题：`想同时管理插件与 Agent 工具开销？搭配「轻装 · 插件（dsh-plugin-slim）」`
     - 正文：`当前面板负责 Skill 双体积与常驻休眠；轻装 · 插件负责盘点插件与 Agent 工具常驻开销、一键休眠吃灰插件，安装后自动合并进同一个「轻装」顶栏。`
     - 命令条：展示 `host.sisterPlugin.installCommand`（兜底 `dsh plugin --profile <你的profile名> add dsh-plugin-slim`），按钮：`复制安装命令`（展示复制状态）+ 宿主支持 `pluginNavigation.openList` 时附 `打开 DSH 插件页` + `不再提示`（写入 `localStorage[HIDE_SISTER_KEY] = '1'`）。
     - 小注：`轻装只复制命令，不会替你执行安装，也不会联网。`
   - **检测到旧版插件版（`host.sisterPlugin.installed === true`，说明未声明合并槽位）**：
     - 标题：`已检测到旧版「轻装 · 插件（dsh-plugin-slim）」`
     - 正文：`升级到新版后，轻装 · 插件与轻装 · 技能会自动合并进同一个「轻装」顶栏，无需手动配置。`
     - 按钮：宿主支持 `layout.selectPanel` 时附 `打开轻装 · 插件` + `不再提示`。
3. **点击插件附带只读技能「去插件管理停用」时的单装降级**：
   - 保留既有优先级：嵌入态 → `switchTab('plugins', { ownerPlugin })`；单装已装旧版插件 → `layout.selectPanel('plugin-slim')`；单装有 `ownerPlugin` 且宿主提供 `pluginNavigation.openBundle` → `openBundle(ownerPlugin)`；
   - 否则（未装插件版且无 `openBundle`）：如果推荐卡当前被隐藏则先调用 `showPromo()` 恢复展示，并将焦点/视图平滑滚到推荐卡（`promoRef.current?.scrollIntoView` / `focus`）方便用户复制安装命令！
4. **页脚（`Footer`）同步**：
   - 当 `!embedded && !promoVisible` 时，页脚提供轻按钮 **`显示插件管理推荐`**（移除 `HIDE_SISTER_KEY` 并重新展示推荐卡），不再出现「姊妹版 / 姊妹标签」字样。

### 3.2 `docs/ui-preview.html` 同步
- `uninstalled` 场景按钮文案与离线提示保持准确（打开 `uninstalled` 场景即可在 Hero 下方直接看到未安装「轻装 · 插件」方案 A 推荐卡，支持复制安装命令、点「不再提示」、点页脚「显示插件管理推荐」恢复）；
- `standard` 场景（`installed: true`）展示旧版升级提示卡片（同样可关闭与恢复）；
- `merged` 场景（合体态）推荐卡自动完全不渲染；
- 确保 760px 定高、浅/深色、宽/窄屏零坍缩、零横向溢出。

## 4. 自检与交付回执

- 运行 `node scripts/verify.cjs` 确认全仓语法检查、禁用模式扫描（特别注意 0 命中 `external URL`）与单测全部通过。
- 写交付回执到 `docs/任务单7-TrackB-M4插件推荐卡方案A-MiniMax回执.md`。
