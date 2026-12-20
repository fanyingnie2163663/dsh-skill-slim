# 任务单 2 · Track B 交付回执

- **执行方**：Track B（Kimi）
- **日期**：2026-12-08
- **唯一真相源**：`docs/HANDOFF_SPEC.md`
- **交付状态**：P1-3 与 P3 修复完成，执行单要求的语法、交互分支及统计口径自测均通过。

## 1. 修改内容

### P1-3：隐藏姊妹占位 Tab 后的插件管理跳转

仅修改 `client.js` 的 `managePlugin()`：

1. 保留嵌入模式下 `props.switchTab('plugins')` 的优先跳转。
2. 保留独立模式、姊妹插件已安装且宿主支持时的 `hostCtx.layout.selectPanel('plugin-slim')`。
3. 其余独立场景中，姊妹 Tab 可见时继续切换至 `sister`。
4. 姊妹 Tab 已隐藏时：
   - 宿主提供 `pluginNavigation.openList()`：直接打开 DSH 插件列表，不改动用户的隐藏偏好。
   - 宿主不提供 `openList()`：调用 `showSister()` 清除隐藏状态，再切换至 `sister`，明确显示姊妹插件页面。

### P3：超长截断统计口径对齐

在 `client.js` 的 `counts.truncated` 与 `filter === 'truncated'` 判定中统一增加 `skill.shadowed !== true`，仅统计 `descriptionTruncated === true` 且未被遮蔽的技能，使 Hero 的 `summary.truncatedDescriptions`、筛选 Tab 角标及筛选结果使用相同口径。

## 2. 自测结果

| 检查 | 结果 |
|---|---|
| `node --check client.js` | 通过 |
| 隐藏姊妹 Tab，`openList` 可用 | 通过：真实按钮回调调用 `openList()` 一次，隐藏偏好保持不变 |
| 隐藏姊妹 Tab，`openList` 不可用 | 通过：隐藏键被移除，姊妹 Tab 恢复，姊妹页被选中并实际渲染 |
| 已安装姊妹插件且 `selectPanel` 可用 | 通过：仍优先调用 `selectPanel('plugin-slim')`，未错误调用 `openList()` |
| P3 统计与筛选 | 通过：构造 1 个未遮蔽截断技能及 1 个被遮蔽截断技能，Hero 为 1、Tab 角标为 1，筛选结果仅包含未遮蔽技能 |
| `node scripts/verify.cjs` | 通过：21 个文件语法检查通过，禁用模式扫描 0 命中；74 项测试中 72 通过、2 项因当前环境不允许创建符号链接而跳过、0 失败 |

交互自测通过标准输入执行内存 Node/React 测试桩，直接加载并运行真实 `client.js`，未创建测试脚手架或临时仓库文件，也未宣称已在真实 DSH 宿主进程中人工联调。

当前环境执行 `npm run verify` 时，npm 启动层报 `/usr/bin/env: 'bash': No such file or directory`，未进入项目脚本；随后直接执行该命令对应的唯一入口 `node scripts/verify.cjs`，完整检查通过，结果如上。

## 3. 文件边界说明

本次仅写入 `client.js` 与本回执 `docs/任务单2-TrackB-交付回执.md`。未修改任何锁定骨架、`lib/*`、`test/*`、`scripts/verify.cjs`、规格书或其他非白名单文件，未写入 `~/.dsh`、其他仓库或仓库外文件。
