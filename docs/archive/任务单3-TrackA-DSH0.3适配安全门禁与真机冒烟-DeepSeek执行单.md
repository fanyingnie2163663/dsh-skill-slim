# 任务单 3 · Track A：DSH 0.3 适配、宿主身份门禁与隔离真机冒烟（DeepSeek 执行单）

> 目标仓库：`f:\工作区\dsh-skill-slim`
> 唯一规格基准：`docs/HANDOFF.md`（DSH 0.3 实测结论）+ `docs/HANDOFF_SPEC.md`（原静态架构与红线）
> 姊妹仓只读参考：`F:\工作区\dsh-plugin-slim\lib\http.js`、`F:\工作区\dsh-plugin-slim\lib\index.js`、`F:\工作区\dsh-plugin-slim\scripts\smoke-dsh.mjs`

---

## 1. 目标

完成 `dsh-skill-slim` 后端的 P0-2（DSH 0.3 技能接口适配）与 P0-3（宿主身份门禁 + 隔离 `$DSH_HOME` 真机冒烟脚本），使本插件在真实 DSH `0.3.0-rc.4`（隔离 `$DSH_HOME`）上跑通「未授权拒访 → 鉴权体检拿到完整技能账单（bundled + runtime + custom + user-dsh）→ 写保护校验 → 真机 toggle 休眠 → 文件与注册表生效 → undo 还原」完整闭环，同时保持 DSH 0.1.5+ / 0.2.x / 0.3.x 宽兼容与零 Agent 工具红线。

---

## 2. 不可妥协红线

1. **0 Agent 工具 / 0 会话正文读取 / 绝不联网 / 零外部子进程（运行期代码）**：`lib/*.js` 严禁引入 `@deepseek-ai/dsh-tools`、`schemastery`、`zod`、`typert`、`sessions:read`、`sessionQuery`、`child_process` 或任何非回环外部 URL（`scripts/smoke-dsh.mjs` 与 `test/*.test.js` 为开发验证脚本，不打进 npm 包）。
2. **顶层 `export const inject = []` 保持不变**：缺失 `webServer`、`skills`、`agentPresets` 或 `connection` 均不得抛错或阻断 DSH 启动，全部防御式降级。
3. **绝不触碰真实 `~/.dsh` 或姊妹仓 `F:\工作区\dsh-plugin-slim`**（姊妹仓仅只读参考）。
4. **严禁修改锁定骨架与白名单外文件**。

---

## 3. 允许写入文件白名单（严禁越界）

仅允许新建或修改以下文件：
- `lib/index.js`
- `lib/host.js`
- `lib/scanner.js`
- `lib/http.js`
- `lib/routes.js`
- `test/host.test.js`
- `test/http.test.js`
- `test/routes.test.js`
- `test/scanner.test.js`
- `scripts/smoke-dsh.mjs`
- `docs/任务单3-TrackA-交付回执.md`

**严禁触碰**：`lib/footprint.js`、`lib/frontmatter.js`、`lib/analyzer.js`、`lib/checkup.js`、`client.js`、`package.json`、`cordis.patch.yml`、`scripts/verify.cjs`、`scripts/dev.cjs`、`README.md`、`docs/ui-preview.html`、`docs/HANDOFF.md`、`docs/HANDOFF_SPEC.md`、`~/.dsh`、`F:\工作区\dsh-plugin-slim`。

---

## 4. 真实宿主契约事实（DSH `0.3.0-rc.4` 已核查源码与实测）

1. **`ctx.skills` 必须通过可选 `ctx.inject(['skills'], ...)` 获取**：
   - DSH 0.3 中 `ctx.get('skills') !== ctx.skills`；
   - 保持模块顶层 `export const inject = []`，在 `lib/index.js` 中增加防御式 `ctx.inject(['skills'], (scope) => { ... })` 捕获真实的 `scope.skills` 引用（卸载/dispose 时清理引用），透传给 host adapter；若宿主不支持 `ctx.inject` 或测试 stub 未提供 `inject`，降级回退到 `tryGet(ctx, 'skills')`。
2. **`agentPresets.acquireScope(undefined)` 获取 `scope`（重要：带 asyncDispose 租约）**：
   - DSH 0.3 default `web` profile 顶层 `skill-filesystem` 默认 `disabled: true`，文件系统提供方挂在 agent preset scope 下；无 `scope` 时 `skills.snapshot({ cwd })` 只能看到 bundled/runtime 技能，看不到 `custom` / `user-dsh`。
   - DSH `0.3.0-rc.4` `@deepseek-ai/dsh-agent-preset-registry` 源码契约：
     ```js
     async acquireScope(id) // 返回 { key, [Symbol.asyncDispose]: async () => { ... } }
     ```
   - 调用 `readRegistrySkills` 时：若能从 `ctx` 拿到 `agentPresets`（支持可选 `ctx.inject(['agentPresets'], ...)` 与 `tryGet(ctx, 'agentPresets')`）且 `typeof agentPresets.acquireScope === 'function'`，则 `await agentPresets.acquireScope(undefined)` 获取 `lease`，将 `scope: lease.key` 传给 `skills.snapshot({ scope, cwd })` / `skills.list({ scope, cwd })` / `skills.get(name, { scope, cwd })`，并在 `try ... finally` 中释放租约：优先 `await lease[Symbol.asyncDispose]?.()`，兼容兜底 `await lease.dispose?.()` / `lease[Symbol.dispose]?.()`；获取 scope 失败时记录 warning 并降级为无 `scope` 调用（不阻断）。
3. **`SkillSummary.invocation` 嵌套结构**：
   - DSH 0.3 `SkillSummary` 字段：`name / description / whenToUse? / path? / invocation: { modelInvocable: boolean, userInvocable: boolean } / source / provider / resourceBase?`。
   - `lib/host.js` 的 `normalizeRegistryRow` 必须优先读取 `row.invocation?.modelInvocable` 与 `row.invocation?.userInvocable`，再回退旧平铺字段 `row.modelInvocable` / `row.disableModelInvocation` / `row['disable-model-invocation']` 与 `row.userInvocable` / `row['user-invocable']`。
4. **首次 `snapshot` 可能 `complete: false`**：
   - DSH 0.3 起服瞬间首次 `snapshot` 可能只返回部分 bundled 技能且 `complete: false`，约 2s 后变为 `complete: true`。
   - `readRegistrySkills` 当收到 `complete: false` 时，做有上限的短退避重试（例如最多重试 3 次，每次间隔 ~800ms–1000ms，支持通过 `options` 注入重试次数/延迟以便单测秒跑）；若重试后仍 `complete: false`，如实返回 `complete: false` 并追加清晰中文 warning，绝不伪造 `complete: true`。
5. **只读来源诚实归类（`lib/host.js` + `lib/scanner.js`）**：
   - bundled / runtime 技能（如 `computer-use`、`office`、`official-plugins`、`personalized-pages`、`diagnose-windows-sandbox-acl`）无 `path`，必须标为只读（`canToggle: false`），`source` 保留 `bundled` / `runtime`（若无 `path` 且 `source` 未知标 `virtual`），诚实计入常驻账单（仅 `modelInvocable === true && !shadowed` 计入）。
   - 带 `scope` 后，注册表可能返回 preset 内的 `custom` 技能（例如 `dsh-doc`、`dsh-upgrade-plugin`，其 `path` 可能位于 `node_modules` 或 `app.asar`，不在用户可写目录，也不在顶层 `skill-filesystem` 的 `discoverRoots` 里）。
     - 若磁盘通道已扫到同路径/同 `realpath` 文件：磁盘通道胜出，不产生重复副本；
     - 若磁盘通道未扫到该 `custom` 路径（例如位于 `app.asar` / `node_modules` 或宿主内部 preset 目录）：保留该行以便账单完整，按实际路径与 `rawSource` 诚实标注只读（`canToggle: false`），绝不误标为可写，也不无故丢弃。
6. **宿主身份门禁（对齐 `F:\工作区\dsh-plugin-slim\lib\http.js` 与 `lib\index.js`）**：
   - `lib/routes.js`：明确声明每条路由的 `hostIdentity`：
     - `GET /api/skill-slim/report` → `hostIdentity: 'optional'`（读路由保留旧版回环 + 回环 `Host` 头防 DNS rebinding 兼容）；
     - `POST /api/skill-slim/toggle`、`POST /api/skill-slim/batch-toggle`、`POST /api/skill-slim/undo` → `hostIdentity: 'required'`（写路由必须有宿主确认身份，fail-closed）。
   - `lib/index.js`：在 `webServer.register(registration)` 时，若 `route.hostIdentity === 'required'`，显式设置 `registration.auth = 'required'`。
   - `lib/http.js`：参照 `F:\工作区\dsh-plugin-slim\lib\http.js` 对齐：
     - `createHttpHandler(ctx, route)` 返回 `async (request, response, peer) => ...`，消费 DSH 0.3 WebServer 传入的第 3 参数 `peer`（带 `isAdmittedPeer(peer)` 防护：拒绝 `signal.aborted === true` 或非对象 `principal`）；
     - 兼容链：`peer` → `connection.requestRejection(request)` → `connection.admit(request)`；
     - 显式拒绝（401 / 503 / 403）按状态码返回规范 JSON 错误（`UNAUTHORIZED` / `HOST_AUTH_UNAVAILABLE` / `FORBIDDEN`）；
     - `routeNeedsHostIdentity(route)` 为 true 且未获宿主确认（`fence.source !== 'host'`）时，写路由直接返回 `403 HOST_IDENTITY_UNVERIFIED`（不放行回环裸写）；
     - 补齐 `readBody` 的 `aborted` / `close` 提前关闭处理与 `writeJson` 防御序列化。
   - `test/http.test.js` 同步覆盖：`peer` 放行与恶意 `peer` 拒绝、`connection.admit`、`connection.requestRejection`、写路由无宿主身份返回 `403 HOST_IDENTITY_UNVERIFIED`、读路由回环兼容与 DNS rebinding 防护、401/503 宿主拒绝透传。

---

## 5. 隔离 `$DSH_HOME` 真机冒烟脚本（`scripts/smoke-dsh.mjs`）

参照 `F:\工作区\dsh-plugin-slim\scripts\smoke-dsh.mjs` 编写零第三方依赖的 `scripts/smoke-dsh.mjs`：
- CLI 用法：`node scripts/smoke-dsh.mjs [--dsh <cliPath>] [--require-dsh] [--keep-temp] [--verbose]`
- 绝对安全：始终在 `mkdtempSync(join(tmpdir(), 'dsh-skill-slim-smoke-'))` 下建一次性 `dsh-home` 和 `workspace`；启动前校验 `resolve(dshHome) !== resolve(homedir(), '.dsh')`；`finally` 中可靠杀掉子进程并清理临时目录（`--keep-temp` 时保留）。
- 流程：
  1. `dsh --profile skill-smoke --from-default-profile web --dump-config` 初始化隔离 profile；
  2. `npm pack` 本仓 tarball，断言精确 15 个文件（`smoke-dsh.mjs` 不被打入）；
  3. 在隔离 `DSH_HOME/skills` 下创建测试本地技能：
     - `smoke-alpha/SKILL.md`（正常常驻、可休眠）
     - `smoke-sleeping/SKILL.md`（初始带 `disable-model-invocation: true`，验证已休眠识别）
  4. `dsh plugin --profile skill-smoke add <tarball>` 安装本插件到隔离 profile；
  5. 无头启动 DSH web 宿主（`127.0.0.1`, port `0`），解析带 token 的 URL 并换取本机会话 Cookie；
  6. 校验访问围栏：
     - 未授权 `GET /api/skill-slim/report` 被拒（401/403）；
     - 未授权 `POST /api/skill-slim/toggle` 被拒（401/403），`smoke-alpha/SKILL.md` 原文未被改写；
  7. 校验鉴权 `GET /api/skill-slim/report`：
     - 返回 200 JSON；
     - `host.registryAvailable === true` 且 `host.registryComplete === true`；
     - 清单中同时包含：
       - 用户技能 `smoke-alpha`（`status: 'resident'`, `canToggle: true`）与 `smoke-sleeping`（`status: 'hibernated'`, `canToggle: true`, `footprint.residentTokens === 0`）；
       - 至少 1 个宿主内置/运行时只读技能（如 `computer-use` / `office` / `official-plugins` 等，`canToggle: false`）；
       - 校验 `smoke-alpha` 的 `path` 严格落在隔离 `DSH_HOME` 内；
  8. 校验只读保护：对一个内置/运行时只读技能发 `POST /api/skill-slim/toggle` 返回 `403 READONLY_SKILL`；
  9. 校验真机休眠 → 热更新 → 外部冲突 409 → 撤销还原闭环：
     - `POST /api/skill-slim/toggle` 休眠 `smoke-alpha`（携带 `expectedSha256`）→ 返回 200，`changed: true`，带 `snapshotId`，磁盘 `SKILL.md` 写入 `disable-model-invocation: true`，快照落盘隔离 `DSH_HOME/skill-slim/snapshots/`；
     - 轮询 `GET /api/skill-slim/report`（或等待 3s 后复查）确认 `smoke-alpha` 保持 `status: 'hibernated'`, `modelInvocable: false`, `footprint.residentTokens === 0` 且无重复幽灵行；
     - 验证带过期 `expectedSha256` 再次 `toggle` 返回 `409 SKILL_CONFLICT`；
     - `POST /api/skill-slim/undo`（带 `snapshotId`）→ 返回 200，`restoredCount: 1`，磁盘 `smoke-alpha/SKILL.md` 逐字节还原至初始原文，复查 `GET /api/skill-slim/report` 恢复 `status: 'resident'`, `modelInvocable: true`。

---

## 6. 验收与交付

1. 跑通 `node scripts/verify.cjs`（全绿，0 禁用模式命中）；
2. 跑通 `npm pack --dry-run`（精确 15 个文件）；
3. 跑通 `node scripts/smoke-dsh.mjs --dsh "F:\DSH_offical\resources\runtime\cli\bin\dsh.cmd" --require-dsh`（全绿，0 触碰 `~/.dsh`）；
4. 编写 `docs/任务单3-TrackA-交付回执.md`：列出改动的每个文件、关键设计、实测命令与输出摘要、以及明确遗留的未验证项（如前端 UI / 0.3 SlotRegistry 槽位合体）。
5. 严禁执行 `git commit` / `git push` / `npm publish`。
