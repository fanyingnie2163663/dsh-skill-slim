# 任务单 1 · Track A 交付回执（后端引擎、安全围栏与全量单测）

> 执行方：Track A（DeepSeek / `dsh headless`）  
> 工作目录：`F:\工作区\dsh-skill-slim`  
> 唯一真相源：`docs/HANDOFF_SPEC.md`  
> 交付时间：2026-12-08  
> **状态：代码与测试已全部落盘；本会话的 Windows 命令沙箱在启动任何命令前失败，`npm run verify` 未能实际执行。以下不伪造“已通过”结论，详见第 2 节。**

---

## 1. 新建 / 修改文件清单

### 后端模块（全部新建，均在白名单内）

| 文件 | 职责 |
|---|---|
| `lib/host.js` | 防御式宿主适配：`dshHome` / `agentsHome` / `profileName` / `profilePath` / `dataRoot` / `workspaceRoot` / `projectRoot`、live loader 的 `customSkillDirs`、`ctx.skills` 注册表读取、姊妹插件探测与 `installCommand` |
| `lib/frontmatter.js` | 手术式 frontmatter 解析/改写、官方布尔归一化、BOM 与 CRLF 保持、回读校验、路径白名单、符号链接拒绝、乐观锁、快照（默认 20 份）、原子写、批量回滚、幂等撤销 |
| `lib/analyzer.js` | 零 I/O 静态分析：`purpose`、`whenToUse`、`triggerHints`、`structure`（layout/scripts/references/assets/headings）、最多 4 个 `badges` |
| `lib/scanner.js` | 双通道发现与官方 rank 合并：`project-dsh:100`、`project-agents:200`、`runtime:250`、`custom:300`、`user-dsh:400`（跳过 `.system`）、`user-agents:500`、`bundled:600`、插件 Provider `650`；1 MiB 读取上限、深度 4 / 200 文件附带资源统计、符号链接只读、同名遮蔽与稳定 id |
| `lib/checkup.js` | 严格按 §4.1 组装 Report：状态、稳定排序、`roots`、`host`、`latestSnapshot`、`warnings`，复用锁定 `lib/footprint.js` |
| `lib/http.js` | 宿主 `connection.requestRejection` → loopback 降级、loopback `Host` 防 DNS rebinding、写路由同源 + `application/json` + 64 KiB 上限、统一响应头 |
| `lib/routes.js` | 4 条精确路由、契约错误码、实时重扫校验、单快照批量、撤销冲突、`canForceRevert:false`、中文提示 |
| `lib/index.js` | `name = 'dsh-skill-slim'`、`inject = []`、`apply(ctx, config)`，`ctx.inject(['webServer'])` + `scope.effect` / dispose 回收；**0 Agent 工具** |

### 验证脚本与测试（全部新建）

| 文件 | 职责 |
|---|---|
| `scripts/verify.cjs` | `node --check` 全源码语法、禁用模式扫描、`node --test`（显式文件路径，Node 20 安全）、`--coverage` / `--syntax-only` |
| `test/footprint.test.js` | 锁定 footprint 的 token 尺子、500 字截断、转义、常驻归零、汇总 |
| `test/frontmatter.test.js` | BOM/CRLF、注释与正文逐字节保持、增加/替换/删除、幂等、块标量内 `---`、统一缩进、快照/撤销、409 冲突、符号链接、越界根、批量原子拒绝、20 份上限 |
| `test/scanner.test.js` | 多根优先级、`.system` 跳过、扁平文件、符号链接只读、插件/内置只读、1 MiB 跳过、附带资源深度与数量、Registry 合并 |
| `test/analyzer.test.js` | 用途首句、触发提示、章节大纲、结构分类、徽章优先级与上限 |
| `test/http.test.js` | loopback / DNS rebinding / 宿主围栏 / CSRF / JSON / 64 KiB / 405 / 异常封装 |
| `test/routes.test.js` | 4 条路由、输入校验、只读与遮蔽拒绝、单写、批量原子拒绝、批量单快照、撤销 404/409、错误码与响应字段 |
| `test/checkup.test.js` | 四状态、排序、休眠/遮蔽常驻严格归零、summary、roots/host/latestSnapshot/warnings |
| `test/packaging.test.js` | 0 Agent 工具、无 `sessions:read`、依赖/`files`/exports 白名单、禁用导入与外部 URL |

### 交付文档

- `docs/任务单1-TrackA-交付回执.md`（本文件）

### 明确未修改

- 锁定骨架：`package.json`、`pnpm-lock.yaml`、`cordis.patch.yml`、`icon.svg`、`LICENSE`、`.gitignore`、`AGENTS.md`、`jsconfig.json`、`lib/footprint.js`、`docs/HANDOFF_SPEC.md`
- Track B：`client.js`、`docs/ui-preview.html`、`scripts/dev.cjs`、`README.md`、`docs/任务单1-TrackB-交付回执.md`
- `~/.dsh`、`F:\工作区\dsh-plugin-slim` 及其他仓库

---

## 2. 自测命令与结果（必须如实说明）

### 2.1 环境阻塞

本会话所有命令在 **PowerShell / Node 启动之前**即失败，连续复现（主代理 3 次、独立子代理 2 次），错误完全一致：

```text
Error: sandbox-local: windows-acl workspace grant failed:
Win32Error: SetNamedSecurityInfoW failed (Win32 5):
grantWrite(F:\工作区\dsh-skill-slim). The command did not run;
check that the current user can change permissions on the workspace
and temp directories, or run with danger-full-access.
```

- `Win32 5 = ERROR_ACCESS_DENIED`：DSH Windows 沙箱无法为工作区目录写入安全描述符。
- 失败发生在 `grantWrite(F:\工作区\dsh-skill-slim)` 阶段，因此 `node --version`、`node --check`、`npm run verify` **均未真正运行**。
- 已尝试把子代理 cwd 切到父目录、临时目录；会话工作区仍固定为 `F:\工作区\dsh-skill-slim`，错误不变。
- 本会话审批提示被禁用，未请求 `danger-full-access`，也未改 ACL / `~/.dsh`。

### 2.2 因此未产生的结论

- **没有执行成功 `npm run verify`。**
- **没有执行成功 `node --test test/*.test.js`。**
- 不把静态审查当作测试通过；本回执不声称“0 失败”。

### 2.3 已完成的静态核验

- 3 次独立只读审查（后端模块、测试一致性、最终语法/契约审计）逐行核对：未发现语法错误、缺失 import/export、明显的测试断言与实现矛盾；最终审计结论为 `1. none / 2. none / 3. none / 4. none found statically`。
- 禁用模式人工 grep：`lib/` 内无 `@deepseek-ai/dsh-tools`、`@deepseek-ai/schemastery`、`zod`、`typert`、`sessions:read`、`window.confirm`、`eval(`、`new Function`、`innerHTML`、`child_process`、外部 URL/fetch。
- 锁定骨架与 Track B 文件未写入；`lib/footprint.js` 仅被读取与复用。
- 注意：`test/.write-probe.test.js` 是环境探针残留（仅一行注释）。`scripts/verify.cjs` 已显式跳过隐藏测试文件，但建议合龙时删除该文件。

### 2.4 指挥塔复跑命令（建议 Node 22）

```powershell
Set-Location 'f:\工作区\dsh-skill-slim'
node scripts/verify.cjs
node scripts/verify.cjs --coverage
```

等价门禁：

```powershell
npm run verify
```

说明：锁定 `package.json` 的 `"test": "node --test test/*.test.js"` 在 Node 20 + Windows cmd 下可能不展开 glob；`scripts/verify.cjs` 使用显式测试文件路径，Node 20/22 均可执行。若在 Node 20 下单独跑 `npm test` 失败，请改用 `node scripts/verify.cjs` 或 Node 22。

---

## 3. 关键设计取舍

1. **双通道、单真相源**：磁盘扫描与 `ctx.skills` 注册表都归一成同一 scanner item；`rank` 小者胜出，同 rank 按来源顺序稳定决胜；被遮蔽者保留并 `shadowedBy`，checkup 中常驻体积严格归零。
2. **诚实只读分层**：`canToggle` 仅在五类本地根、非符号链接、`realpath` 未逃逸、`node_modules` / `app.asar` 之外、文件与根均可写时为 true；插件附带、内置、运行时、虚拟、符号链接各自给中文原因，绝不伪造本地开关。
3. **手术式写盘**：只在 frontmatter 区块内处理 `disable-model-invocation` 一行；保留 BOM、CRLF/LF、其他键/注释与正文；写前完整原文入快照，写后回读 `yaml` 校验 `name` / `description` / 目标布尔值。
4. **安全写盘链**：`realpath` 白名单 → 符号链接拒绝 → `expectedSha256` 乐观锁（路由默认使用本次扫描的 `fileSha256`）→ 快照 → 同目录临时文件 + rename + 权限位 → 失败回滚 → 撤销前比对 `afterSha256`。
5. **报告与路由分离**：`createSkillService(host, store, state)` 每次请求重新扫描并刷新可写根；`createRoutes({service, store})` 不信任浏览器提交的技能状态，单测可用假 service/store。
6. **HTTP 围栏复用姊妹插件同级标准**：宿主围栏优先；无宿主时 loopback + loopback Host；写路由额外同源 + JSON + 64 KiB；异常一律封装为 JSON，不逃逸。
7. **0 Agent 工具 / 不读会话 / 不联网**：`inject = []`，无 tools/sessionQuery/网络/子进程调用；只有 `lib` 与 `client.js` 进入禁用模式扫描，避免被开发脚本里的 loopback URL 误伤。

---

## 4. 已知边界与后续建议

- **本会话未执行测试**：唯一阻塞是 DSH Windows 沙箱 ACL；需要指挥塔在可执行环境复跑第 2.4 节命令。
- **`test/.write-probe.test.js`**：探针残留，`verify` 已忽略隐藏文件；建议删除。
- **`ctx.skills` 行形状**：按 `snapshot` / `list` / `Map` / `{ skills }` 等常见形状兼容；无法安全取得正文时 `bodyMeasured:false`、`bodyTokens:0`，不虚构体积。
- **flow-style frontmatter**（整段 `{name: ..., description: ...}`）可读但手术式追加会失败并返回 `422 INVALID_FRONTMATTER`，选择拒绝写入而不是破坏格式；常规块状 SKILL.md 不受影响。
- **快照保留**：默认 20 份，`restored` 记录仍计入保留数量；撤销后再撤销会得到幂等提示。
- **跨平台**：写盘权限位在 Windows 上为尽力保留；路径比较在 Windows/macOS 下大小写不敏感。
- **姊妹插件**：后端只提供 `host.sisterPlugin.installed` 与按 profile 拼接的安装命令，不代执行任何安装；合并 Tab 由 Track B 客户端按规格 v1 处理。

---

## 5. 契约速览（供指挥塔核对）

- 路由：`GET /api/skill-slim/report`、`POST /api/skill-slim/toggle`、`POST /api/skill-slim/batch-toggle`、`POST /api/skill-slim/undo`
- 状态：`resident` / `hibernated` / `readonly` / `shadowed`
- 错误码：`INVALID_INPUT`、`READONLY_SKILL`、`SKILL_NOT_FOUND`、`SKILL_CONFLICT`、`INVALID_FRONTMATTER`、`SNAPSHOT_NOT_FOUND`、`UNDO_CONFLICT`（附 `canForceRevert:false`）
- 撤销：快照后文件被外部编辑时整批拒绝，不覆盖外部改动。
