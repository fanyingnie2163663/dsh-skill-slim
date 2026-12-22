# 任务单 8（Track A2 · DeepSeek-Flash）交付回执：M4 插件推荐卡方案 A 单元测试

- 仓库：`f:\工作区\dsh-skill-slim`
- 交付时间：2026-12-22

## 1. 实际改动文件（严格遵守白名单）

| 文件 | 类型 | 说明 |
| --- | --- | --- |
| `test/client.test.js` | 修改 | 沙箱补充可选 `localStorage`、`mountPage` 支持宿主 `services` 注入（`layout` / `pluginNavigation`）；测试 harness 为带 `ref` 的节点挂接可记录的 `focus` / `scrollIntoView`；新增 8 个 M4 用例 |
| `docs/任务单8-TrackA-M4插件推荐卡单测-DeepSeekFlash回执.md` | 新建 | 本回执 |

未修改 `client.js`、`lib/*`、`package.json`、`README.md`、`docs/ui-preview.html`、`docs/HANDOFF.md`、`scripts/*`、其他仓库或 `~/.dsh`。

## 2. 新增测试用例（均通过）

1. `M4-1 单装顶栏清爽化：无 .ss-sistertabs、无「姊妹版」文案，client.js 无 https:// 外链且旧键名不变`
   - 单装非嵌入渲染 `.ss-shell-top` 时无 `.ss-sistertabs`；源码与渲染文本均无「姊妹版」「姊妹标签」；`client.js` 无 `https://`；旧键 `dsh-skill-slim:hide-sister-tab` 保持不变。
2. `M4-2a 未安装插件版推荐卡：Hero 下方渲染、兜底命令与按钮、无 openList 时不显示插件页按钮`
   - 校验推荐卡位于 Hero 之后；展示兜底安装命令；存在「复制安装命令」「不再提示」；无 `pluginNavigation.openList` 时不显示「打开 DSH 插件页」。
3. `M4-2b 未安装插件版推荐卡：展示宿主 installCommand，有 openList 时点击打开 DSH 插件页`
   - 展示宿主自定义 `installCommand`；点击「打开 DSH 插件页」触发 `openList()`。
4. `M4-2c initialFailure 无 report 时不渲染推荐卡`
   - 首屏 500 失败、无 `report` 时展示失败 Hero 且不渲染 `.ss-pluginpromo`。
5. `M4-3 已安装旧版插件推荐卡：旧版升级文案、按 layout 能力显示「打开轻装 · 插件」并调用 selectPanel`
   - `installed: true` 展示旧版提示与合并说明、无安装命令；无 `layout.selectPanel` 时不显示按钮；有该服务时点击调用 `selectPanel('plugin-slim')`。
6. `M4-4 旧 localStorage 键兼容：不再提示写旧键、预置旧键冷启动隐藏、页脚恢复并移除旧键`
   - 点击「不再提示」写入 `dsh-skill-slim:hide-sister-tab = '1'`，推荐卡隐藏且页脚出现「显示插件管理推荐」；点击页脚恢复移除旧键并重新展示；预置旧键冷启动初始隐藏，恢复行为一致。
7. `M4-5 合体态零渲染：v1.1 slimEmbedded 与旧 v1 embedded 在任意 installed/隐藏状态下都不渲染推荐卡与页脚恢复入口`
   - 覆盖协议 v1.1（`slimEmbedded`）与旧 v1（`embedded`）× `installed` true/false × 是否预置隐藏键，均无 `.ss-pluginpromo` 与页脚「显示插件管理推荐」。
8. `M4-6 去插件管理停用单装降级：已装旧版选插件面板、未装优先 openBundle、无 openBundle 恢复并聚焦推荐卡`
   - 单装 + `installed: true` + `layout.selectPanel` → 调用 `selectPanel('plugin-slim')`；
   - 单装 + 未装插件 + `ownerPlugin` + `pluginNavigation.openBundle` → 调用 `openBundle(ownerPlugin)`；
   - 单装 + 未装插件 + 无 `openBundle` + 推荐卡此前被隐藏 → 不抛错、清除隐藏键并恢复展示推荐卡，随后触发 `scrollIntoView` 与 `focus`。

## 3. `node scripts/verify.cjs` 输出摘要

- 语法检查（`node --check`）：24 个文件全部通过；
- 禁用模式扫描（`lib/*.js` + `client.js`）：10 个文件，0 命中；
- 单元测试：`tests 113 / pass 111 / fail 0 / cancelled 0 / skipped 2`（2 个跳过为环境不支持创建符号链接的既有用例）；
- 进程退出码：`0`。

## 4. `client.js` 缺陷

未发现 `client.js` 实现缺陷；全部 M4 行为与任务要求一致，无需上报修复项。
