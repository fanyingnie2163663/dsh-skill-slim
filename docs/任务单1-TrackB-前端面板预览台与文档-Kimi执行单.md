# 任务单 1 · Track B（前端面板、离线预览台与产品文档）— Kimi 执行单

> **派发方**：指挥塔  
> **执行方**：Track B（Kimi via `kimi` CLI）  
> **工作目录**：`f:\工作区\dsh-skill-slim`  
> **唯一真相源规格书**：`f:\工作区\dsh-skill-slim\docs\HANDOFF_SPEC.md`（开工前必须完整通读）

---

## 1. 你的文件写入边界（红线，严禁越界）

- **允许新建/修改**：
  - `client.js`
  - `docs/ui-preview.html`
  - `scripts/dev.cjs`
  - `README.md`
  - `docs/任务单1-TrackB-交付回执.md`
- **绝对禁止修改**：
  - 锁定骨架：`package.json`、`pnpm-lock.yaml`、`cordis.patch.yml`、`icon.svg`、`LICENSE`、`.gitignore`、`AGENTS.md`、`jsconfig.json`、`lib/footprint.js`、`docs/HANDOFF_SPEC.md`
  - Track A 文件：`lib/*.js`、`test/*.test.js`、`scripts/verify.cjs`
  - 任何 `~/.dsh` 文件或工作区其他仓库（`f:\工作区\dsh-plugin-slim` 仅允许只读参考）

---

## 2. 交付文件与核心要求

### 2.1 `client.js`（纯 ES2020 `React.createElement` IIFE，零构建、零 JSX）
- 注册格式严格遵循 DSH 客户端约定：
  `window.__ModuleLoader__.load({ id: 'dsh-skill-slim', factory: function (require) { return createPanelPlugin(require('react')) } })`
- 样式注入使用独立 marker `data-skill-slim-style` 与 `.ss-*` CSS 前缀（绝不污染宿主或 `dsh-plugin-slim` 的 `.ps-*` 样式），完整适配浅色/深色主题与 `@container skill-slim (max-width: 650px)` 窄屏布局，支持 `prefers-reduced-motion`。
- **所有接口必须走相对路径（无前导 `/`）**：
  - `GET  api/skill-slim/report`
  - `POST api/skill-slim/toggle`（附带 `expectedSha256`）
  - `POST api/skill-slim/batch-toggle`
  - `POST api/skill-slim/undo`
- **姊妹插件双模式无缝自适应（严格按 `HANDOFF_SPEC.md` 第 5 节）**：
  - 监听 `ctx.slots.inject('plugin-slim.tabs', ...)`：一旦新版 `dsh-plugin-slim` 声明了合并槽位，立即以 `{ name: 'plugin-slim.tabs', id: 'skills', order: 20, label: function () { return '技能' } }` 挂载，并撤除自身独立侧栏入口，实现侧栏唯一「轻装」、主面板合并为「插件 | 技能」。
  - 当未安装 `dsh-plugin-slim`（或装的是旧版 `<= 0.1.8` 未声明 `plugin-slim.tabs`）时，自动挂载独立入口：`sidebar.panellist`（`id: 'skill-slim'`，`order: 22`，`label: function () { return '轻装 · 技能' }`）+ `main`（`key: 'skill-slim'`），绝不覆盖旧版 `plugin-slim`。
  - 独立模式下顶栏展示双 Tab：`技能` | `插件 · 姊妹版`（可点击隐藏并记入 `localStorage` 键 `dsh-skill-slim:hide-sister-tab`，页脚可一键恢复显示）：
    - 未安装 `dsh-plugin-slim` 时，占位页展示克制导流卡：一键复制 `host.sisterPlugin.installCommand`（自动带当前 profile）+ 若 `ctx.pluginNavigation?.openList` 存在提供「打开 DSH 插件页」按钮。
    - 检测到旧版 `dsh-plugin-slim` 时，提示升级后自动合体，并若 `ctx.layout?.selectPanel` 存在提供一键跳转到 `plugin-slim`。
- **完整交互与无障碍**：
  - 顶栏品牌标（与 `icon.svg` 视觉一致的内联 SVG）、`0 Agent 工具 · 不读会话` 绿色徽章、刷新按钮、撤销按钮（有 `latestSnapshot` 时可用）。
  - Hero 结论卡 + 3 张核心数据卡（每轮常驻目录开销 / 按需正文与附带资源 / 已常驻休眠节省与可省空间）+ 超 500 字截断提醒条。
  - 搜索框（使用标准 React `onChange`）、状态筛选 Tab（含键盘左右键导航与数量角标）、来源筛选胶囊、本地可写技能勾选与内联二次确认批量休眠/恢复条（**严禁使用 `window.confirm`**）。
  - 技能卡片：双体积对比展示、状态/来源/特点徽章、用途与触发提示、展开详情抽屉（完整 description 与 500 字截断点标识、章节大纲 `headings`、路径、只读原因/如何停用指引）、单卡常驻休眠/恢复按钮。
  - 完善错误处理：409 `SKILL_CONFLICT` / `UNDO_CONFLICT`、403 `READONLY_SKILL`、422 `INVALID_FRONTMATTER`、网络断开均有清晰中文提示与「重新体检」动作。
  - **严禁**：`innerHTML`、`dangerouslySetInnerHTML`、`eval(`、`new Function`、`window.confirm`、任何外网链接资源加载。

### 2.2 `docs/ui-preview.html`（零外网离线预览台）
- 参考 `f:\工作区\dsh-plugin-slim\docs\ui-preview.html` 的纯本地轻量 React shim 架构（注意 `INPUT` 的 `onChange` 映射到原生 `input` 事件，`<script src="../client.js">` 或通过 `scripts/dev.cjs` 服务 `./client.js` 均可流畅运行！建议在 `scripts/dev.cjs` 中提供 `/` 与 `./client.js`，同时兼容直接预览）。
- 内置 4 组可一键切换的模拟场景与浅/深色切换开关、窄屏/宽屏切换开关：
  1. `标准多来源体检`（含用户全局、工作区、超 500 字截断、已休眠、插件附带只读 `superpowers-dsh`、内置只读 `office`、同名被遮蔽）
  2. `已与轻装插件合体（嵌入式双 Tab 模式）`
  3. `未装姊妹插件（占位 Tab 导流体验）`
  4. `冲突与异常状态演示`（体验 409 冲突、只读锁定与撤销）
- 支持真实交互（切换休眠/恢复、批量休眠、撤销、隐藏/恢复姊妹占位 Tab、一键复制命令）。

### 2.3 `scripts/dev.cjs`（零外部依赖本地预览服务器）
- 仅使用 Node 内置模块，仅监听 `127.0.0.1`（支持 `--port` 或环境变量 `PORT`，默认 `4319`）。
- 挂载 `/`（提供 `docs/ui-preview.html`）、`/client.js`（实时读取仓库 `client.js`）、以及完整的内存 mock 路由 `/api/skill-slim/report`、`/api/skill-slim/toggle`、`/api/skill-slim/batch-toggle`、`/api/skill-slim/undo`（带真实状态变更、快照栈撤销与场景切换参数）。

### 2.4 `README.md`（面向 DSH 新手的清晰产品文档）
- 讲清楚：解决什么问题（为什么不做伪吃灰统计、而是做双体积 + 用途特点 + 原生免重启常驻休眠）、双体积口径解释、`disable-model-invocation: true` 如何做到「0 常驻开销 + 仍可 `/技能名` 手动用」、安装命令、与姊妹插件 `dsh-plugin-slim` 的自动合体机制、安全与隐私承诺（0 Agent 工具 / 不读会话正文 / 绝不联网 / 快照可逆）。

---

## 3. 完成标准与交付回执

1. 对你创建的全部 JS 文件运行 `node --check client.js` 和 `node --check scripts/dev.cjs` 确认无语法错误。
2. 冒烟启动 `scripts/dev.cjs` 验证 `GET /`、`GET /client.js`、`GET /api/skill-slim/report` 均返回 HTTP `200` 后立即关闭测试进程。
3. 将最终交付总结写入 `docs/任务单1-TrackB-交付回执.md`，列明：新建/修改文件清单、自测结果、预览台覆盖场景与双插件合并验证说明。
