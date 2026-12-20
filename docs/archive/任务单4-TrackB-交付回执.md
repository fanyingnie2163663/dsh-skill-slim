# 任务单 4 · Track B 交付回执（M2 前端需求驱动升级 + D1 主题 + DSH 0.3 适配）

> 执行方：MiniMax（`mcode` / `MiniMax-M4`） · 日期：2026-12-20
> 唯一执行单：`docs/任务单4-TrackB-M2前端需求驱动升级与0.3适配-MiniMax执行单.md`

## 1. 改动摘要（严格白名单内）

| 文件 | 改动 |
|---|---|
| `icon.svg` | 按 §2.1 全文替换为 128×128 暮山兰紫（Orchid Dusk）× 造型 1（叶与星芒）正式版 |
| `client.js` | 整体重写为需求驱动的单工作区前端（详见下） |
| `docs/ui-preview.html` | 新增「定高 Electron 视口（760px）」开关（默认开启）、第 5 个场景 `incomplete`、合体态改用 `slimEmbedded` / `slimSwitchTab` 并回显 `ownerPlugin`、冲突场景新增纯文本 `403` 门禁演示 |
| `scripts/dev.cjs` | `SCENARIOS` 增加 `incomplete`；首次返回 `registryComplete: false` + 精简清单、后续自动变完整；冲突场景批量写入返回纯文本 `403`（模拟 DSH 0.3 准入层） |
| `README.md` | 新增「界面与 DSH 0.3 适配」章节；离线预览说明升级为 5 场景 + 定高视口 |

### `client.js` 关键实现

- **D1 主题体系**：`THEME_VARS`（浅 `#9340ad` / 深 `#dfa6ff`）驱动 `STYLE_TEXT`，`--ss-accent: var(--ss-f-accent)`、`--ss-focus: var(--ss-f-focus)`，**不继承宿主主色**；中性色仍继承宿主变量；`.ss-root` 与 `.ss-drawerhost` 共享变量，深色覆盖 `data-theme` / `.dark` / `prefers-color-scheme`。
- **定高防坍缩 + 单滚动**：`.ss-root`（`height:100%; overflow:hidden`）+ `.ss-root > *{flex-shrink:0}` / `.ss-shell-body-inner > *` / `.ss-skills > *`；`.ss-shell-top`（`flex:0 0 auto`）+ `.ss-shell-body`（`flex:1 1 auto; min-height:0; overflow-y:auto`）为唯一滚动视口；`(max-height:580px),(max-width:720px)` 降级为整页滚动；嵌入态 `.ss-embedded` 走紧凑单行工具条。
- **单工作区**：顶栏（品牌 + `0 Agent 工具 · 不读会话` 徽章 + 可隐藏姊妹胶囊 + 撤销 / 重新体检）、双体积账本 Hero（3 张数字卡 + 异常速览快捷筛选）、统一工具条（搜索 / 状态胶囊 / 来源胶囊 / 排序 `按常驻开销|按按需正文|按名称 A-Z`）、勾选即浮现的批量减负栏（实时预计每轮变化量 + 内联二次确认，无 `window.confirm`）、SkillCard（双体积对比条 + 操作区 + 「详情」）。
- **异常按需浮现**：`host.registryComplete === false` 时显示温和横幅并**最多 1 次** 2200ms 短退避自动重拉（卸载 / 手动刷新会取消，绝不死循环）；`超长截断` / `被遮蔽` 胶囊仅在数量 > 0 或当前选中时展示。
- **右侧详情抽屉 `SkillDetailDrawer`**：`position:fixed; inset:0; z-index:9000`，含 500 字截断标尺、触发提示、章节大纲、双体积明细、路径复制（含无剪贴板降级）、只读原因与元信息；`Esc` 关闭 + 打开时焦点落到关闭按钮。
- **DSH 0.3 门禁**：`request()` 改为先读 `text()` 再解析，JSON 解析失败时按状态码映射 `401→UNAUTHORIZED` / `403→FORBIDDEN` / `503→HOST_AUTH_UNAVAILABLE`；保留后端 `code/error/detail/failedItems/canForceRevert/snapshotId`；错误横幅明确区分「确定未改动任何技能文件」与「结果待确认」。
- **嵌入协议 v1**：`slimEmbedded` / `slimSwitchTab` 优先；`去插件管理停用` 依次走 嵌入态 `switchTab('plugins', { ownerPlugin })` → 独立态 `layout.selectPanel('plugin-slim')` → `pluginNavigation.openBundle/openList` → 姊妹导流 Tab；`plugin-slim.tabs` 回调全程 `try/catch`，独立态切入合体态时撤除独立入口并安全尝试 `selectPanel`。
- **测试钩子**：`window.__skillSlimTestExports` 仅暴露纯函数 `THEME_VARS / STYLE_TEXT / SORT_OPTIONS / normalizeSort / classifyHttpFailure / errorTitle / errorHint / isSafeUnchangedWriteError / filterSkills / sortSkills / computeSelectionDelta / visibleFiltersForCounts`，无任何写盘或改宿主状态能力。
- **侧栏图标**：造型 1 线性版（24×24），响应 `props.size`（缺省 20）。

## 2. 自检命令与输出

1. `npm run verify` → **exit 0**
   - 语法检查通过：22 个文件（含 `client.js`）
   - 禁用模式扫描通过：10 个文件，**0 命中**（`client.js` 无 `innerHTML` / `dangerouslySetInnerHTML` / `window.confirm(` / `eval(` / `new Function` / `child_process` / `sessions:read` / `zod` / `typert` / 任何非 loopback `http(s)://`）
   - 单元测试：`tests 91 / pass 89 / fail 0 / skipped 2`（2 项为 Windows 符号链接权限跳过，与基线一致）
2. `npm pack --dry-run` → **15 个文件**（`LICENSE / README.md / client.js / icon.svg / cordis.patch.yml / package.json / lib/*`），`scripts/smoke-dsh.mjs` 未打入，清单干净
3. `git status --short` → 本次仅改动白名单文件：`README.md`、`client.js`、`docs/ui-preview.html`、`icon.svg`、`scripts/dev.cjs`。
   - 说明：`docs/HANDOFF.md`（M）与 `docs/ROADMAP.md`、执行单（??）在 `git status` 中出现为**本次开工前既有状态**，Track B 全程只读、未写入。

## 3. 已知待真机验收盲区（诚实声明）

1. **未在真实 DSH Desktop Electron 窗口目视验收**：本次仅完成静态自检与预览台升级；`client.js` 在真实 `.mainPanel` 定高容器下的零坍缩 / 零双滚动条仍需 M3/M4 用隔离 `$DSH_HOME` + 真实浏览器实测。
2. **预览台未做浏览器实跑**：`docs/ui-preview.html` 与 `scripts/dev.cjs` 的改动已通过 `node --check`（dev.cjs）与人工核对，但本轮未在浏览器中逐场景点验（定高视口、`incomplete` 自动重拉、`403` 纯文本门禁提示、合体态 `ownerPlugin` 回传）。
3. **合体双 Tab 未做跨仓联调**：`dsh-plugin-slim` 侧 `plugin-slim.tabs` 槽位声明属 M3 范围，本次仅在预览台用 `slimEmbedded` / `slimSwitchTab` 模拟；五种安装矩阵与卸载回退仍待 M3 实测。
4. **抽屉定位**：抽屉挂在 `.ss-root` 内，因 `container-type: inline-size` 的布局包含特性，`position: fixed` 实际相对面板容器定位（不会溢出面板），真实宿主下的层级（`z-index: 9000`）仍需真机确认。
5. **`registryComplete` 自动重拉仅一次**：若宿主持续返回 `false`，前端只提示不循环，需用户手动「立即重新体检」——该策略按执行单 §3.2 实现，真机行为待确认。
