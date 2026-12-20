# 任务单 1 · Track A（后端引擎、安全围栏与全量单测）— DeepSeek 执行单

> **派发方**：指挥塔  
> **执行方**：Track A（DeepSeek via `dsh headless`）  
> **工作目录**：`f:\工作区\dsh-skill-slim`  
> **唯一真相源规格书**：`f:\工作区\dsh-skill-slim\docs\HANDOFF_SPEC.md`（开工前必须完整通读）

---

## 1. 你的文件写入边界（红线，严禁越界）

- **允许新建/修改**：
  - `lib/host.js`
  - `lib/scanner.js`
  - `lib/analyzer.js`
  - `lib/frontmatter.js`
  - `lib/checkup.js`
  - `lib/http.js`
  - `lib/routes.js`
  - `lib/index.js`
  - `scripts/verify.cjs`
  - `test/*.test.js`
  - `docs/任务单1-TrackA-交付回执.md`
- **绝对禁止修改**：
  - 锁定骨架：`package.json`、`pnpm-lock.yaml`、`cordis.patch.yml`、`icon.svg`、`LICENSE`、`.gitignore`、`AGENTS.md`、`jsconfig.json`、`lib/footprint.js`、`docs/HANDOFF_SPEC.md`
  - Track B 文件：`client.js`、`docs/ui-preview.html`、`scripts/dev.cjs`、`README.md`
  - 任何 `~/.dsh` 文件或工作区其他仓库（`f:\工作区\dsh-plugin-slim` 仅允许只读参考）

---

## 2. 交付模块清单与核心要求

1. **`lib/host.js`（宿主适配器，纯防御式探测）**
   - 参考 `f:\工作区\dsh-plugin-slim\lib\host.js` 的设计风格，解析 `dshHome`、`agentsHome`（`$DSH_AGENTS_HOME` / `~/.agents`）、`profilePath`、`profileName`、`dataRoot`（`<dshHome>/skill-slim`）、当前 `workspaceRoot`（防御式探测 `workingDirectory` / `options.cwd` / `process.cwd()`，并向上找 `.git` 定位项目根）。
   - 提取 live loader 中的 `skill-filesystem` `customSkillDirs`（同时兼容 `options.config` 与 `fiber.config`）。
   - 探测姊妹插件 `dsh-plugin-slim` 是否已安装在当前 profile（读 profile `package.json` 或 loader 项，只读不抛错），并按 `profileName` 拼接 `installCommand`。
   - 封装 `readRegistrySkills(ctx, { cwd })`：防御式调用 `ctx.skills?.snapshot({ cwd })` / `ctx.skills?.list({ cwd })` 及可选 `ctx.skills?.get(name, { cwd })`，缺服务或抛错时降级返回 `{ available, complete, skills, warning }`。
   - **严禁读取 `sessionQuery` 或任何会话消息**。

2. **`lib/frontmatter.js`（手术式 YAML Frontmatter 解析、改写与快照存储）**
   - 导出 `parseSkillDocument(raw)`：容忍 UTF-8 BOM 与 `\r\n`/`\n`，提取 frontmatter 原文、使用 `yaml` 包解析出 `name`、`description`、`whenToUse`、`disable-model-invocation`、`user-invocable`（兼容官方 boolean 规则 `true/false/yes/no/on/off/1/0`）与 `body` 原文。
   - 导出 `rewriteDisableModelInvocation(raw, hibernated)`：
     - **手术式修改**：仅在 frontmatter 区块内新增、替换或删除 `disable-model-invocation` 这一行，**保持 frontmatter 其他键/注释及 Markdown 正文逐字节不变**，保持原 BOM 与换行符。
     - 若原文件缺少合法 frontmatter 或无法解析 `name`/`description`，返回明确错误（`INVALID_FRONTMATTER`），拒绝写入。
     - 改写后回读并用 `parseSkillDocument` 校验，确保目标布尔值精确生效且 `name`/`description` 无损。
   - 导出 `createSnapshotStore({ backupDir, allowedRoots, maxSnapshots = 20 })`：
     - 写前把受影响文件的原文、写入前 `sha256`、写入后 `sha256` 落盘到 `<backupDir>/snapshots/`，原子写目标文件（同目录临时文件 + `rename`），保留最多 20 份快照。
     - 支持 `applyBatch(mutations)`（单文件与批量共用，带路径白名单 `realpath` 校验 + 符号链接拒绝 + 乐观锁 `expectedSha256` 校验，失败时回滚已改文件）。
     - 支持 `undo(snapshotId)`：校验当前文件 `sha256 === afterSha256`，若被外部编辑过则返回 `UNDO_CONFLICT` 不强行覆盖。

3. **`lib/scanner.js`（双通道 Skill 扫描与附带资源体积统计）**
   - 实现 `HANDOFF_SPEC.md` 第 3.1 节规定的全部优先级扫描（`project-dsh:100`、`project-agents:200`、`runtime:250`、`custom:300`、`user-dsh:400`（跳过 `.system`）、`user-agents:500`、`bundled:600`）+ 合并 `ctx.skills` 补充通道。
   - 目录型技能安全遍历同目录附带文件（排除 `SKILL.md` 自身与 `.git`/隐藏项；最大深度 `4`、最多统计 `200` 文件、不跟随目录符号链接以防循环），产出 `extraBytes`、`extraFileCount` 及附带文件相对路径清单供 `analyzer.js` 分类。
   - 严格判定可写性：`canToggle`、`readOnlyReason`（`plugin-provided` / `bundled` / `runtime` / `virtual` / `symlink` / `not-writable` / `outside-writable-root`）及中文 `readOnlyMessage`。
   - 处理同名遮蔽（`shadowed: true`、`shadowedBy`）。

4. **`lib/analyzer.js`（纯静态用途与结构特点提取）**
   - 零 I/O 纯函数，生成 `purpose`、`triggerHints`、`structure`（`layout`、`hasScripts`、`hasReferences`、`hasAssets`、`headings`）与 `badges`（最多 4 个高信息量中文短标签）。

5. **`lib/checkup.js`（体检报告组装器）**
   - 复用锁定模块 `lib/footprint.js` 的 `estimateSkillFootprint` 与 `sumSkillFootprints`，组装严格符合 `HANDOFF_SPEC.md` 第 4.1 节 schema 的完整 `Report` 对象（含稳定排序、`roots`、`host`、`latestSnapshot`、`warnings`）。

6. **`lib/http.js`、`lib/routes.js`、`lib/index.js`**
   - `lib/http.js`：参照 `dsh-plugin-slim/lib/http.js` 实现完整安全围栏（`connection.requestRejection` → loopback + loopback `Host` 防 DNS rebinding、写路由同源 CSRF、JSON Content-Type、`64 KiB` body 上限、安全响应头）。
   - `lib/routes.js`：实现 4 条精确路由（`GET /api/skill-slim/report`、`POST /api/skill-slim/toggle`、`POST /api/skill-slim/batch-toggle`、`POST /api/skill-slim/undo`），严格对齐 `HANDOFF_SPEC.md` 第 4 节错误码与响应体。
   - `lib/index.js`：导出 `name = 'dsh-skill-slim'`、`inject = []`、`apply(ctx, config)`，通过 `ctx.inject(['webServer'], ...)` 挂载 4 条路由并正确处理 `scope.effect` / `dispose` 热重载回收，**注册 0 个 Agent 工具**。

7. **`scripts/verify.cjs` 与 `test/*.test.js`**
   - `scripts/verify.cjs`：检查全仓 JS 语法（`node --check`）、扫描禁用模式（严禁 `@deepseek-ai/dsh-tools`、`@deepseek-ai/schemastery`、`zod`、`typert`、`sessions:read`、`window.confirm`、`eval(`、`new Function`、`innerHTML`、代码内直连外网）、运行 `node --test test/*.test.js`（支持 `--coverage`）。
   - 补齐全面单测覆盖：`footprint.test.js`、`frontmatter.test.js`（BOM/CRLF/保留正文/冲突/快照/撤销）、`scanner.test.js`（多根优先级/遮蔽/符号链接/插件附带只读/跳过 `.system`）、`analyzer.test.js`、`http.test.js`（loopback/DNS rebinding/CSRF/64KB 上限）、`routes.test.js`（全 4 条路由 + 批量原子拒绝 + 撤销冲突）、`packaging.test.js`（校验 `0 Agent tools`、无 `sessions:read`、`package.json` 导出与白名单）。

---

## 3. 完成标准与交付回执

1. 运行 `npm run verify` 全部通过（0 失败，若 `client.js` 尚未由 Track B 写入，`scripts/verify.cjs` 应对尚未存在的 Track B 文件宽容或按存在文件检查，待合龙后全量检查）。
2. 将最终交付总结写入 `docs/任务单1-TrackA-交付回执.md`，列明：新建/修改文件清单、自测命令与结果、关键设计取舍与已知边界。
