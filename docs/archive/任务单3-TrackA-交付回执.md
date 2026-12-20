# 任务单 3 · Track A 交付回执（DSH 0.3 适配、安全门禁与隔离真机冒烟）

> 执行角色：Track A 后端工程师（DeepSeek）
> 仓库：`F:\工作区\dsh-skill-slim`
> 规格基准：`docs/HANDOFF.md` + `docs/HANDOFF_SPEC.md` + 任务单 3 执行单
> 日期：2026-12-20

---

## 1. 改动文件清单（全部在任务单白名单内）

| 文件 | 改动摘要 |
|---|---|
| `lib/host.js` | 捕获式 `skills` / `agentPresets` 服务解析；`agentPresets.acquireScope(undefined)` 租约获取与 `finally` 释放；`{ scope, cwd }` 透传 `snapshot/list/get`；`complete: false` 有上限重试；`SkillSummary.invocation` 嵌套字段优先与旧平铺字段回退；`bundled/runtime/custom/virtual` 只读来源诚实归类 |
| `lib/index.js` | 通过可选 `ctx.inject(['skills'], ...)` 与 `ctx.inject(['agentPresets'], ...)` 捕获真实服务引用并透传 host adapter，dispose 时清理；`webServer.register` 对 `hostIdentity === 'required'` 的路由显式设置 `registration.auth = 'required'`；保持顶层 `export const inject = []` |
| `lib/scanner.js` | 新增 `virtual` 只读来源归类；`registryRowToSkill` 按实际路径与来源标注只读原因；`custom` 注册表行按“同路径/同 realpath”与磁盘通道去重，磁盘未扫到的路径保留用于完整账单 |
| `lib/http.js` | 对齐姊妹仓宿主身份门禁：消费第 3 参数 `peer`（`isAdmittedPeer` 防护）；`peer → connection.requestRejection → connection.admit` 兼容链；401/503/403 规范 JSON 错误；写路由无宿主确认直接 `403 HOST_IDENTITY_UNVERIFIED`；读路由保留回环 + 回环 `Host` 防 DNS rebinding；`readBody` 处理 `aborted`/`close`；`writeJson` 防御序列化 |
| `lib/routes.js` | `GET /api/skill-slim/report` 声明 `hostIdentity: 'optional'`；`toggle` / `batch-toggle` / `undo` 声明 `hostIdentity: 'required'` |
| `test/host.test.js` | 新增 `invocation` 嵌套字段、来源/只读归类、`acquireScope` 租约与释放、scope 获取失败降级、`complete: false` 重试（恢复/耗尽）、live 服务优先于 `tryGet` 等单测 |
| `test/http.test.js` | 新增/调整：peer 放行、恶意 peer 不作为确认、写路由回环 fail-closed `HOST_IDENTITY_UNVERIFIED`、`connection.requestRejection`、`connection.admit`、401/503/403 透传、回环读兼容与 DNS rebinding、`aborted`/`close` 请求体、`writeJson` 防御序列化 |
| `test/routes.test.js` | 新增四条路由 `hostIdentity` 元数据断言（report optional / 三条写路由 required） |
| `test/scanner.test.js` | 新增 `bundled/runtime` 无路径只读且计入常驻账单、未知来源无路径标 `virtual`、`custom` preset 路径在 `node_modules` / `app.asar` / 宿主内部目录时保留并诚实只读、同路径磁盘通道去重等单测 |
| `scripts/smoke-dsh.mjs` | 新增零第三方依赖的隔离 `$DSH_HOME` 真机冒烟脚本（9 步闭环，见下） |
| `docs/任务单3-TrackA-交付回执.md` | 本回执 |

未修改任何白名单外文件；未触碰 `~/.dsh` 与 `F:\工作区\dsh-plugin-slim`；未执行 `git commit` / `git push` / `npm publish`。

---

## 2. 关键设计

### 2.1 DSH 0.3 技能接口适配（P0-2）

1. **真实服务注入与回退**
   - `lib/index.js` 增加 `captureLiveService(ctx, name, live)`：若宿主提供 `ctx.inject`，分别以 `ctx.inject(['skills'], ...)` 与 `ctx.inject(['agentPresets'], ...)` 捕获 `scope.skills` / `scope.agentPresets`，写入共享 `live` 引用；优先通过 `scope.effect` 注册清理，其次 `scope.on('dispose')` / `ctx.on('dispose')`。
   - `lib/host.js` 的 `createHostAdapter` 在每次 `registrySkills()` 调用时优先读取该 `live` 引用；若宿主无 `ctx.inject` 或测试 stub 未提供，则回退 `tryGet(ctx, 'skills')` / `tryGet(ctx, 'agentPresets')`。缺失服务只降级并记录 warning，不抛错、不阻断启动。
2. **`acquireScope(undefined)` 租约**
   - `readRegistrySkills` 在拿到 `agentPresets.acquireScope` 时调用 `await acquireScope(undefined)`，读取 `lease.key` 作为 `scope`，并把 `{ scope, cwd }` 传入 `snapshot` / `list` / `get`。
   - `finally` 中按 `Symbol.asyncDispose` → `lease.dispose()` → `Symbol.dispose` 顺序释放租约，释放异常被吞掉不影响报告。
   - 获取 scope 失败或返回值缺少有效 `key` 时记录清晰中文 warning 并降级为无 `scope` 调用。
3. **`SkillSummary.invocation` 嵌套结构**
   - `normalizeRegistryRow` 优先读取 `row.invocation.modelInvocable` / `row.invocation.userInvocable`，缺失（或非布尔）时依次回退 `row.modelInvocable` / `disableModelInvocation` / `disable-model-invocation` 与 `row.userInvocable` / `user-invocable`。
4. **首次 `snapshot` 不完整**
   - 默认最多重试 3 次、间隔 900ms（硬上限 10 次 / 5000ms）；支持通过 options 注入 `completeRetries` / `maxCompleteRetries` / `retries` 与 `retryDelayMs` / `completeRetryDelayMs` / `completeRetryDelay` / `retryDelay`，单测可设 `retryDelayMs: 0` 秒跑。
   - 重试耗尽仍为 `complete: false` 时如实返回 `complete: false` 并追加中文 warning，绝不伪造 `complete: true`。
5. **只读来源诚实归类**
   - `bundled` / `runtime` 无路径技能保持原 `source` 并标 `canToggle: false`、对应 `readOnlyReason`；未知来源且无路径标 `virtual`；均按既有 `modelInvocable === true && !shadowed` 口径计入常驻账单。
   - `custom` 注册表行：先按路径 / `realpath` 与磁盘通道去重（命中则磁盘通道胜出）；未命中的路径（`node_modules` / `app.asar` / 宿主内部 preset 目录）保留该行，按实际路径标 `plugin-provided` / `bundled` / `outside-writable-root` 等只读原因，绝不误标可写。
   - `scanner.js` 新增 `virtual` 来源的 rank / label / group 映射（`rank 700`，`builtin` 分组）。

### 2.2 宿主身份门禁（P0-3）

1. **路由元数据**：`report` 为 `optional`；`toggle` / `batch-toggle` / `undo` 为 `required`。`lib/index.js` 注册时仅对 `required` 路由设置 `registration.auth = 'required'`。
2. **`lib/http.js` 对齐姊妹仓**
   - handler 签名 `async (request, response, peer)`，`isAdmittedPeer` 拒绝非对象 peer、`signal.aborted === true` 或非对象 `principal`。
   - 兼容链：有效 `peer` → `connection.requestRejection(request)` → `connection.admit(request)`；宿主显式拒绝透传 401 `UNAUTHORIZED` / 503 `HOST_AUTH_UNAVAILABLE` / 403 `FORBIDDEN`。
   - `routeNeedsHostIdentity(route)` 为 true 且 `fence.source !== 'host'` 时，写路由在读取请求体 / 调用业务 handler 之前直接返回 `403 HOST_IDENTITY_UNVERIFIED`，不放行回环裸写。
   - 读路由保留回环 + 回环 `Host` 头校验；`readBody` 增加 `aborted` / `close` 提前关闭处理；`writeJson` 对循环引用等序列化失败返回 `RESPONSE_SERIALIZE_FAILED` JSON 兜底。

### 2.3 隔离 `$DSH_HOME` 真机冒烟（`scripts/smoke-dsh.mjs`）

- CLI：`node scripts/smoke-dsh.mjs [--dsh <cliPath>] [--require-dsh] [--keep-temp] [--verbose]`。
- 安全：始终在 `mkdtempSync(join(tmpdir(), 'dsh-skill-slim-smoke-'))` 下创建 `dsh-home` 与 `workspace`；启动前校验 `resolve(dshHome) !== resolve(homedir(), '.dsh')`；子进程用 `shell:false` 直接 spawn，`finally` 中杀进程树并清理临时目录（`--keep-temp` 保留）；同时把 `DSH_AGENTS_HOME` 指向临时目录避免读到用户其它技能目录。
- 9 步闭环：初始化 `skill-smoke` profile → `npm pack` 精确 15 文件且 tarball 不含 `smoke-dsh.mjs` → 创建 `smoke-alpha` 与初始已休眠 `smoke-sleeping` → `dsh plugin add` 安装 tarball → 无头启动 web 宿主并换取本机会话 Cookie → 未授权 GET/POST 被 401/403 拒绝且 `smoke-alpha/SKILL.md` 原文未变 → 鉴权 report 校验 `registryAvailable/registryComplete`、两个本地技能状态与 `path` 严格位于隔离 `DSH_HOME`、至少 1 个内置/运行时只读技能 → 只读技能 toggle 返回 `403 READONLY_SKILL` → 休眠写入（`changed:true`、`snapshotId`、磁盘写入、快照落盘）→ 轮询热更新（hibernated / `modelInvocable:false` / `residentTokens:0` / 无重复行）→ 过期 `expectedSha256` 返回 `409 SKILL_CONFLICT` → `undo` 返回 `200 restoredCount:1` 且文件逐字节还原、复查恢复 resident。

---

## 3. 门禁命令与实测输出（如实记录）

> 重要：本会话环境在执行任何 `pwsh` 命令时都在沙箱预配置阶段失败，命令未真正启动。因此以下三项门禁**本次会话均未能实际执行**，不能宣称通过。失败原文如下：

尝试命令：

```text
node scripts/verify.cjs
```

实际结果（命令未运行）：

```text
Error: sandbox-local: windows-acl workspace grant failed: Win32Error: SetNamedSecurityInfoW failed (Win32 5): grantWrite(F:\工作区\dsh-skill-slim). The command did not run; check that the current user can change permissions on the workspace and temp directories, or run with danger-full-access.
```

相同错误也出现在：

```text
node --version
node scripts/smoke-dsh.mjs --dsh "F:\DSH_offical\resources\runtime\cli\bin\dsh.cmd" --require-dsh
npm pack --dry-run
```

- `node scripts/verify.cjs`：**未执行成功（被 Windows 工作区访问授权失败阻断，见上）**。
- `npm pack --dry-run`：**未执行成功（同上）**；静态核对 `package.json` 的 `files`：`lib/` 9 个模块 + `client.js` + `icon.svg` + `cordis.patch.yml` + `README.md` + `LICENSE` + `package.json` = 15 个文件，`scripts/smoke-dsh.mjs` 不在 `files` 内。
- `node scripts/smoke-dsh.mjs --dsh "F:\DSH_offical\resources\runtime\cli\bin\dsh.cmd" --require-dsh`：**未执行成功（同上，尚未进入脚本逻辑）**。

本会话未修改 `~/.dsh` 与 `F:\工作区\dsh-plugin-slim`。

---

## 4. 明确遗留的未验证项

1. **真机 DSH 0.3.0-rc.4 冒烟尚未在本会话跑通**：受上述工作区 Windows 权限阻断，`scripts/smoke-dsh.mjs` 未能在当前会话实际启动 DSH 验证；需在 shell 可用的环境（或把会话切到 full access / 完全权限后）依次执行：
   - `node scripts/verify.cjs`
   - `npm pack --dry-run`
   - `node scripts/smoke-dsh.mjs --dsh "F:\DSH_offical\resources\runtime\cli\bin\dsh.cmd" --require-dsh`
2. **前端 UI / 合体交互**：`client.js`、`docs/ui-preview.html`、`scripts/dev.cjs`、`README.md` 不在本单白名单内，本次未改动、未验证。
3. **DSH 0.3 SlotRegistry「插件 / 技能」槽位合体**：仍属任务单 3 之外的盲区，本次未验证 `plugin-slim.tabs` 槽位在 0.3 的真实行为。
4. **单测新增项的实际运行结果**：新增/调整的 `test/host.test.js`、`test/http.test.js`、`test/routes.test.js`、`test/scanner.test.js` 已按契约编写并通过静态审阅，但因 shell 沙箱预配置失败，尚未获得 `node --test` 的真实通过输出。
5. **真实宿主 UI 渲染与真实 Electron 窗口**：未验证。
