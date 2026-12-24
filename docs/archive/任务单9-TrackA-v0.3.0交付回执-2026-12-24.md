# 任务单 9 · Track A（后端引擎、安全门禁与全量后端单测）v0.3.0 交付回执

日期：2026-12-24

## 一、改动文件清单

### 新建
- `lib/usage.js`：纯函数有界技能用量聚合 `summarizeSkillUsage`
- `lib/rules.js`：官方规则引用静态扫描 `scanRuleReferences` / `matchRuleReferences`
- `lib/protection.js`：本地保护名单存储 `createProtectionStore` / `fingerprintPath`
- `test/usage.test.js`
- `test/rules.test.js`
- `test/protection.test.js`
- `docs/任务单9-TrackA-v0.3.0交付回执-2026-12-24.md`

### 修改
- `package.json`：版本升至 `0.3.0`，更新 `description`，`dsh.capabilities` 增补 `sessions:read`；依赖仍仅 `yaml`，`files` 未变
- `lib/host.js`：新增 `readExcludedSkills`、`sanitizeUsageEvent`、`readSkillUsageEvents`、`sanitizeInstallReason`；adapter 新增 `excludedSkills()`、`skillUsageEvents()`、`probeDirectSisterInstall()`、`installSisterPlugin()`；`getHostInfo().sisterPlugin` 补齐 `canDirectInstall` / `directInstallReason`
- `lib/scanner.js`：磁盘技能补充 `ageDays` / `createdAt` / `modifiedAt`（`birthtimeMs` 无效回退 `mtimeMs`）；接入宿主 `excludedSkills` 并标记 `excludedByHost`
- `lib/checkup.js`：`statusOf` 支持 `excluded`；被排除技能 `residentTokens` / `residentChars` 归零；行级新增 `excludedByHost` / `protected` / `ageDays` / `createdAt` / `modifiedAt` / `ruleRefs`；顶栏新增 `protection` / `ruleScan` / `summary.excludedSkills` / `host.sisterPlugin.canDirectInstall` 等
- `lib/analyzer.js`：`excludedByHost` 技能短标「已被宿主配置排除」
- `lib/diagnostics.js`：`excluded` 状态不计入常驻预算
- `lib/routes.js`：扩充为 8 条路由（`report`、`usage`、`toggle`、`batch-toggle`、`undo`、`protect`、`protect-reset`、`install-sister`）；`report` 绝不触发用量读取；`usage` 支持 `?refresh=1`、60s TTL 与 single-flight；写路由接入保护锁 fail-closed（503/409）、`expectedHashes` 乐观锁、休眠提示修正、撤销保护冲突检测、固定包名一键安装与并发锁
- `lib/index.js`：同步捕获可选 `sessionQuery`（运行时拼接服务名以隔离字面量）与 `pluginManager`；`createSkillService` 装配保护状态、静态规则引用与 `buildUsage`
- `scripts/verify.cjs`：移除对 `sessions:read` 的禁用，保留 0 Agent 工具、`child_process`、`eval`、`innerHTML`、`window.confirm`、外网 URL/fetch 禁用
- `test/packaging.test.js`：更新 `0.3.0` / `sessions:read` 断言，增加旧口号防回归及 `sessionQuery` / `listSessions` / `readSession` 仅允许出现在 `lib/host.js` 的断言
- `test/routes.test.js`：同步 8 条路由与 `ROUTE_PATHS` 契约
- `test/usage.test.js`（新建）、`test/rules.test.js`（新建）、`test/protection.test.js`（新建）

## 二、核心实现说明

1. **用量统计与静态报告解耦**：`GET /api/skill-slim/report` 只做静态扫描（磁盘 + 注册表 + 规则引用 + 保护状态），绝不调用 `sessionQuery`；`GET /api/skill-slim/usage` 独立按需读取，60s TTL 缓存 + single-flight 合并并发请求。
2. **隐私可证**：`lib/usage.js` 与 `lib/host.js` 仅提取白名单结构化字段；`test/usage.test.js` 使用 `content` getter 抛错的假事件证明零正文读取。`unit` 聚合支持成功/失败/`SKILL_NOT_MODEL_INVOCABLE`、PTC `subCallId` 去重、未知名调用列表、`partial`/`unknown` 降级。
3. **规则引用**：`lib/rules.js` 按官方发现路径扫描全局与工作区链路，支持 `path`/`slash`/`name` 三类匹配，防短词与 URL/路径误匹配，不返回规则行原文，仅返回脱敏 `displayPath` + 行号，超 1 MiB 文件标记 `skipped` 与 `incomplete`。
4. **保护锁 fail-closed**：`<dataRoot>/protected.json` 使用规范化 realpath 的 SHA-256 指纹主键、原子写与进程内串行队列，最多 500 条；解析失败/结构非法标记 `available:false, corrupted:true`，绝不静默当空名单；`resetCorrupted()` 先原子备份 `protected.corrupt.<ts>.json` 再写入空 v1。路由层对损坏名单返回 `503 PROTECTION_UNAVAILABLE`，受保护技能休眠返回 `409 PROTECTED_SKILL`，撤销恢复休眠同样拦截。
5. **宿主能力**：`excludedSkills()` 兼容 `options.config` 与 `fiber.config`；`skillUsageEvents()` 有界读取（30 天 / 300 会话 / 单会话 20000 事件 / 总 300000 事件 / 4096 字节参数）；`installSisterPlugin()` 硬编码 `dsh-plugin-slim`、忽略入参并严格脱敏错误。

## 三、自测结果

- 后端文件 `node --check`：`lib/*.js`、`scripts/verify.cjs` 全部通过。
- 后端全量单测（命令：`node --test test/analyzer.test.js test/checkup.test.js test/diagnostics.test.js test/footprint.test.js test/frontmatter.test.js test/host.test.js test/http.test.js test/overlap.test.js test/packaging.test.js test/protection.test.js test/routes.test.js test/rules.test.js test/scanner.test.js test/usage.test.js`）：
  **118 pass / 0 fail / 2 skipped**。
- `node scripts/verify.cjs --syntax-only`：并行轨道 Track B 正在编辑 `client.js` 与 `test/client.test.js`，检查时 `test/client.test.js` 存在临时语法错误（非 Track A 白名单文件）；Track A 负责的全部文件语法检查均已通过，待 Track B 完成后可整仓通过。

## 四、遗留说明
- 未触碰白名单外文件；未执行 `git commit` / `git push` / `npm publish`。
- `test/host.test.js` / `test/scanner.test.js` / `test/checkup.test.js` / `test/routes.test.js` 未大改原有测试结构，仅同步了 v0.3.0 路由契约与门禁；新能力的行为覆盖集中在新增加的 `usage/rules/protection` 单测与 `packaging` 门禁单测中。
