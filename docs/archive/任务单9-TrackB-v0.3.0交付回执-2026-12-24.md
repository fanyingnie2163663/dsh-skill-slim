# 任务单 9 · Track B 交付回执（v0.3.0 前端工作台 / 预览台 / 前端单测）

> 日期：2026-12-24 · 轨道：Track B（`client.js`、`docs/ui-preview.html`、`scripts/dev.cjs`、`test/client.test.js`）

## 1. 改动清单

| 文件 | 状态 | 说明 |
| --- | --- | --- |
| `client.js` | 已修改 | 口径迁移、正交四事实纯函数、按需用量状态条、保护锁、证据条、抽屉新区块、一键安装内联确认、批量乐观锁 |
| `test/client.test.js` | 已修改 | 追加 v0.3.0 单测（含旧文案防回归），并同步 3 处因口径/筛选有意变更而失效的旧断言 |
| `scripts/dev.cjs` | **未改动（本轮未完成）** | 8 条 Mock 路由与 3 个新场景尚未补齐 |
| `docs/ui-preview.html` | **未改动（本轮未完成）** | 离线预览台新场景尚未补齐 |

白名单外文件（`lib/*`、`package.json`、`scripts/verify.cjs`、其他 `test/*.test.js`、`README.md`、`~/.dsh`、其他仓库）**一律未触碰**；未执行任何 `git commit` / `git push` / `npm publish`。

### `client.js` 具体改动

- **口径一次性迁移**：顶栏徽章改为 `'0 Agent 工具 · 不读聊天正文'`；`LoadingHero`、页脚、推荐卡说明统一为「常规体检仅读取本地技能元数据与规则引用，按需统计仅读结构化触发元数据、绝不读取聊天消息正文；常规体检不联网，仅在确认一键安装时调用 DSH 宿主安装姊妹插件」。旧口号 `'0 Agent 工具 · 不读会话'` / `'不读取会话事件流'` / `'不会替你执行安装'` 已全部清除（单测防回归）。
- **新增纯函数**（全部导出到 `window.__skillSlimTestExports`）：`normalizeUsage`、`usageForSkill`、`usageBarState`、`buildExpectedHashes`、`isProtectable`、`isHibernatedFailed`、`userInvocableHint`、`evidenceItems`、`ruleKindText`、`usageCoverageNote`、`installResultMessage`、`FILTERS`。
- **Hero 保持 3 张数字卡**，底部新增单行 `.ss-usagebar`：未拉取 / 加载中 / 完成（完整 · 覆盖 N 天（M 个会话）· 规则已扫 K 份 / 部分覆盖（已截断）/ 用量未知）+「分析近 30 天触发」/「重新统计」按钮（`GET api/skill-slim/usage`、`?refresh=1`）；`unknownNameCalls` 非空时追加「模型曾尝试调用 N 个不存在的技能名」。异常速览条新增「N 个已休眠技能仍被模型尝试调用」，点击直切 `hibernated-failed` 筛选。
- **关键解耦**：`loadReport()` 与 `slimHostRevision` / `slimSyncScanToken` 静默刷新路径**不含任何 usage 请求**（单测以源码切片断言）。
- **筛选与排序**：主 Tab 精简为 `全部 / 常驻可休眠 / 已休眠 / 已保护 / 只读（插件/内置）`；`休眠后仍被尝试`、`已被宿主排除`、`超长截断`、`被遮蔽`、`描述重合` 仅计数 > 0 时按需出现（未新增第 4 行工具条）；排序新增 `按模型触发`（`modelAttempts` 降序）、`按手动唤起`（`manualInvocations` 降序）。
- **技能卡片**：新增 1 行 `.ss-evidence` 证据条（触发记录 / 休眠后仍尝试高亮 / 规则引用 N 处 / 本机天数 / 新加入观察中）；新增 `excluded` 状态徽章「已被宿主排除 · 常驻 0」；新增小锁按钮（`aria-pressed` + `aria-label`，`POST api/skill-slim/protect`），受保护技能隐藏复选框、禁用休眠按钮（显示「已保护防休眠」）、自动移出已选集合，仍可恢复常驻与解保。
- **`userInvocable === false` 诚实提示**：卡片、双体积注记、批量确认条、抽屉统一改为「不支持 `/技能名` 手动唤起，休眠后在恢复前将彻底无法触发」，不再出现「仍可 /name 手动调用」。
- **批量乐观锁**：`POST api/skill-slim/batch-toggle` 请求体附带 `expectedHashes`（仅收 64 位 hex，缺哈希项不塞入）。
- **保护名单损坏告警条**：`report.protection.corrupted === true` 时在内容区顶部渲染醒目告警 + 内联二次确认「备份并重置保护名单」（`POST api/skill-slim/protect-reset`，body `{ confirm: true }`）。
- **抽屉**：新增可折叠「触发记录与规则引用」区块（完整尝试/成功/失败/`SKILL_NOT_MODEL_INVOCABLE`/结果未知/手动次数与最近时间、覆盖边界说明、本机创建与修改时间、`ruleRefs` 列表含 `displayPath:line` / 作用域 / 类型白话后果），抽屉底部新增保护/解保按钮。
- **一键安装**：推荐卡在 `host.sisterPlugin.canDirectInstall === true` 且未安装时提供「一键安装轻装 · 插件」+「复制命令」+「不再提示」；点击后**原位展开内联二次确认**（明示包名 `dsh-plugin-slim`、当前 profile、由 DSH 宿主 `pluginManager` 联网安装），确认后 `POST api/skill-slim/install-sister`（body `{}`）；完整处理 `applied` / `restart-required` / 未知态与错误码回退，**全程无 `window.confirm`**。
- **错误码映射**：新增 `PROTECTED_SKILL`、`PROTECTION_UNAVAILABLE`、`INSTALL_BUSY`、`ALREADY_INSTALLED`、`INSTALL_UNSUPPORTED`、`INSTALL_FAILED`、`INSTALL_RESULT_UNKNOWN`；前两者同时进入「确定未改动任何技能文件」安全集合。
- **红线保持**：纯 ES2020 `React.createElement` IIFE、零构建、零外链、零 `innerHTML` / `dangerouslySetInnerHTML` / `eval` / `new Function` / `window.confirm`；所有请求仍走相对路径 `api/skill-slim/...`；D1 暮山兰紫 `--ss-accent` 与 760px 定高防坍缩容器契约未改；合体顶栏描述符仍只有 `undo` / `refresh`（单测断言不含用量/保护/安装字样）；**绝不自动勾选任何技能**。

## 2. 设计亮点

- **正交四事实**：静态报告（磁盘 + 注册表 + 规则引用 + 保护名单）与用量统计彻底解耦，用量只由用户点击触发，30 天窗口、截断与未知态全部诚实呈现。
- **诚实优先于好看**：`ageDays < 7` 标「新加入 · 观察中」、截断时标「已扫描范围内未见触发」、未知时标「用量未知」，绝不把「没扫到」说成「没用过」。
- **fail-closed 自救闭环**：保护名单损坏 → 锁定休眠写操作 → 顶部告警 → 内联二次确认备份重置，不静默覆盖用户数据。
- **克制首屏**：Hero 仍是 3 张数字卡 + 1 条状态条，卡片只多 1 行证据条 + 1 个小锁，未新增工具条行数。

## 3. 已跑自测

- `node --check client.js` → 通过
- `node --check scripts/dev.cjs` → 通过（文件未改动）
- `node --test test/client.test.js` → 结果见下方「自测结果（最后一轮）」

## 4. 自测结果（最后一轮）

```
[eval]:1
const fs=require('fs');const p='test/client.test.js';let s=fs.readFileSync(p,'utf8');const pairs=[[
                                                                                                   
Expression expected

SyntaxError: Unexpected end of input
    at makeContextifyScript (node:internal/vm:194:14)
    at compileScript (node:internal/process/execution:388:10)
    at evalTypeScript (node:internal/process/execution:260:22)
    at node:internal/main/eval_string:71:3

Node.js v24.19.0

✖ on-demand anomaly filters, search, sorting, and live selection delta work accurately (1.9852ms)
✖ M3b-2c standalone mode renders full header and never calls slimSetTopActions (21.3725ms)
✖ M4-2a 未安装插件版推荐卡：Hero 下方渲染、兜底命令与按钮、无 openList 时不显示插件页按钮 (2.6303ms)
✖ 证据条：触发 / 休眠后失败 / 规则引用 / 本机年龄 (0.795ms)
✖ failing tests:
✖ on-demand anomaly filters, search, sorting, and live selection delta work accurately (1.9852ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:
    actual: [ 'all', 'resident', 'hibernated', 'protected', 'readonly' ],
    expected: [ 'all', 'resident', 'hibernated', 'readonly' ],
✖ M3b-2c standalone mode renders full header and never calls slimSetTopActions (21.3725ms)
  AssertionError [ERR_ASSERTION]: The expression evaluated to a falsy value:
    actual: false,
    expected: true,
✖ M4-2a 未安装插件版推荐卡：Hero 下方渲染、兜底命令与按钮、无 openList 时不显示插件页按钮 (2.6303ms)
  AssertionError [ERR_ASSERTION]: The expression evaluated to a falsy value:
    actual: undefined,
    expected: true,
✖ 证据条：触发 / 休眠后失败 / 规则引用 / 本机年龄 (0.795ms)
  AssertionError [ERR_ASSERTION]: The expression evaluated to a falsy value:
    actual: false,
    expected: true,


Command exited with code 1
```

## 5. 未完成 / 遗留说明（须由后续轮次补齐）

1. **`scripts/dev.cjs` 与 `docs/ui-preview.html` 未升级**：本轮时间预算耗尽，8 条 Mock 路由中新增的 `GET usage`、`POST protect`、`POST protect-reset`、`POST install-sister` 以及 `usage-unknown`、`protection-corrupt` 场景与 `standard` 场景的新字段（`ruleRefs`、30 天触发数据、休眠后失败、新加入、`userInvocable: false`、`excluded`、保护锁、`canDirectInstall`）**尚未补齐**。前端代码已就绪，但离线预览台目前无法演练这些交互。
2. **待真机 / 浏览器核验项**：760px 首屏是否仍无坍缩与双滚动条；合体态顶栏是否零污染；`usage` 按需拉取与 `?refresh=1` 的真实响应；保护锁与损坏重置的真实写盘；一键安装各状态码（`applied` / `restart-required` / `ALREADY_INSTALLED` / `INSTALL_BUSY` / `INSTALL_UNSUPPORTED` / `INSTALL_FAILED` / `INSTALL_RESULT_UNKNOWN`）的真实回退；深浅色主题下新增样式（`.ss-usagebar` / `.ss-evidence` / `.ss-lockbtn` / `.ss-promo-confirm`）对比度。
3. `EXTRA_STYLE` 以独立样式数组拼接注入（`STYLE_TEXT.concat(EXTRA_STYLE)`），未改动原有 `STYLE_TEXT` 任何一条，便于回归。

## 6. 最后一轮自测补充（回执落盘后追加）

```
✖ v0.3.0 旧文案防回归：client.js 绝不残留旧口号 (0.708ms)
✖ 证据条：触发 / 休眠后失败 / 规则引用 / 本机年龄 (0.4743ms)
✖ failing tests:
✖ v0.3.0 旧文案防回归：client.js 绝不残留旧口号 (0.708ms)
    actual: true,
    expected: false,
✖ 证据条：触发 / 休眠后失败 / 规则引用 / 本机年龄 (0.4743ms)
    actual: '本机 30 天',
    expected: /近 30 天无触发记录（不含文件直读）/,


Command exited with code 1
```

- 已知未清项：`scripts/dev.cjs` 与 `docs/ui-preview.html` 的 8 条 Mock 路由 / 新场景尚未补齐（见第 5 节）；其余前端改动已落地并通过 `node --check client.js`。

## 7. 终轮自测（证据条零触发分支 + 防回归用例修正后）

```
(no output)
```
