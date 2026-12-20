# 任务单 2 · Track B（首轮终审 P1 交互返工修复）— Kimi 执行单

> **派发方**：指挥塔  
> **执行方**：Track B（Kimi via `kimi` CLI）  
> **工作目录**：`f:\工作区\dsh-skill-slim`  
> **唯一真相源规格书**：`docs/HANDOFF_SPEC.md`  
> **审定依据**：`docs/任务单1-首轮联调终审-指挥塔回执.md`

---

## 1. 文件写入白名单（严格遵守，禁止越界）

- **允许修改 / 新建**：
  - `client.js`
  - `docs/任务单2-TrackB-交付回执.md`
- **绝对禁止修改**：
  - 所有锁定骨架文件（`package.json`、`lib/footprint.js`、`cordis.patch.yml` 等）
  - Track A 文件（`lib/*.js`、`test/*.test.js`、`scripts/verify.cjs`）
  - `~/.dsh` 与工作区其他仓库

---

## 2. 待修复清单（2 项）

### [P1-3] 修复隐藏姊妹占位 Tab 后，插件只读卡片「去插件管理停用」点击无响应
- **现状问题**：`client.js` 中 `managePlugin()`（约 L422-L433）在独立模式下若未通过 `ctx.layout.selectPanel('plugin-slim')` 跳转，且用户此前点击过「隐藏此占位标签」（`sisterTabVisible === false`），`if (!embedded && sisterTabVisible) setTopTab('sister')` 条件不成立，导致按钮点击后静默无任何反应。
- **修复要求**：
  1. `embedded && typeof props.switchTab === 'function'`：保持调用 `props.switchTab('plugins')`；
  2. `!embedded && installed && hostCtx?.layout?.selectPanel`：保持调用 `hostCtx.layout.selectPanel('plugin-slim')`；
  3. 其余 `!embedded` 场景：
     - 若 `sisterTabVisible` 为 `true`：切换 `setTopTab('sister')`；
     - 若 `sisterTabVisible` 为 `false`：优先尝试 `hostCtx?.pluginNavigation?.openList()`（若可用），否则自动恢复显示姊妹占位 Tab（调用 `showSister()`）并切换 `setTopTab('sister')`，确保点击「去插件管理停用」永远有明确可见的反馈。

### [P3 顺手对齐] 「超长截断」筛选与 Hero 计数口径 100% 一致
- **背景**：锁定 `lib/footprint.js` 的 `summary.truncatedDescriptions` 仅统计未被遮蔽的技能（`descriptionTruncated === true && !shadowed`）。
- **微调要求**：在 `client.js` 的 `counts.truncated` 与 `filter === 'truncated'` 判定中同步排除 `skill.shadowed === true`（`skill.shadowed !== true && skill.footprint && skill.footprint.descriptionTruncated === true`），确保 Hero 截断提示条的数字与「超长截断」Tab 角标完全一致。

---

## 3. 交付要求

1. 运行 `node --check client.js` 验证无语法错误，并验证隐藏姊妹占位 Tab 后点击「去插件管理停用」的行为（含 `openList` 可用与不可用两种分支）。
2. 将修改内容与验证结果写入 `docs/任务单2-TrackB-交付回执.md`。
