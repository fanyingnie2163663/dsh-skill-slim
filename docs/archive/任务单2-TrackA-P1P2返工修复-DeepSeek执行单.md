# 任务单 2 · Track A（首轮终审 P1/P2 返工修复）— DeepSeek 执行单

> **派发方**：指挥塔  
> **执行方**：Track A（DeepSeek via `dsh headless`）  
> **工作目录**：`f:\工作区\dsh-skill-slim`  
> **唯一真相源规格书**：`docs/HANDOFF_SPEC.md`  
> **审定依据**：`docs/任务单1-首轮联调终审-指挥塔回执.md`

---

## 1. 文件写入白名单（严格遵守，禁止越界）

- **允许修改 / 新建 / 删除**：
  - `lib/host.js`
  - `lib/scanner.js`
  - `lib/frontmatter.js`
  - `test/scanner.test.js`
  - `test/frontmatter.test.js`
  - `test/host.test.js`（可选新建，覆盖缓存刷新）
  - 删除残留探针文件 `test/.write-probe.test.js`
  - `docs/任务单2-TrackA-交付回执.md`
- **绝对禁止修改**：
  - 所有锁定骨架文件（`package.json`、`lib/footprint.js`、`cordis.patch.yml` 等）
  - Track B 文件（`client.js`、`docs/ui-preview.html`、`scripts/dev.cjs`、`README.md`）
  - `~/.dsh` 与工作区其他仓库

---

## 2. 待修复清单（4 项）

### [P1-1] 双通道合并去重：杜绝本地磁盘技能产生幽灵 `plugin::` 遮蔽副本
- **现状问题**：`lib/host.js` 的 `normalizeRegistryRow` 将所有非 `bundled`/`runtime` 的注册表条目归为 `source: 'plugin'`，且 `lib/scanner.js` 的 `scanSkills` 在合并宿主 `ctx.skills` 行时未对磁盘已扫描技能去重。指挥塔 E2E 实测复现：当 `ctx.skills.snapshot()` 同时返回本地磁盘技能 `alpha` 时，`report.skills` 产出 2 条 `alpha`（一条真实的 `resident`，一条伪造的 `plugin::alpha` `shadowed`）。
- **修复要求**：
  1. 在 `lib/host.js` `normalizeRegistryRow` 中保留宿主原始来源信息（如 `rawSource: sourceValue || null`）。
  2. 在 `lib/scanner.js` `scanSkills` 中收集所有磁盘扫描技能的规范化文件路径集合（`resolve(path)` 及可解析时的 `realpath`，Windows 大小写不敏感）与磁盘技能 `name` 集合。
  3. 合并 `ctx.skills` 通道时：
     - 若宿主行 `path`（规范化路径或 `realpath`）命中已扫描磁盘技能，直接跳过；
     - 若宿主行原始 `rawSource` 属于本地文件系统来源（如 `user`/`project`/`filesystem`/`custom`/`project-dsh`/`project-agents`/`user-dsh`/`user-agents`），且路径不在 `node_modules`/`.asar` 下并命中磁盘已扫描同名技能，同样跳过。
     - 真正的插件附带技能（如 `node_modules` 下 `superpowers-dsh`）、`bundled`、`runtime` 及真正来自不同文件/来源的同名遮蔽仍完整保留。
  4. 在 `test/scanner.test.js` 新增单测：模拟 `ctx.skills.snapshot()` 同时返回与磁盘同路径的本地技能 + 第三方插件技能，断言本地技能只出现 `1` 条（`canToggle: true`、`shadowed: false`），不产生幽灵 `plugin::` 遮蔽副本；同时验证真正的不同路径同名遮蔽仍正常工作。

### [P1-2] `lib/frontmatter.js` `undo()` 补齐 `lstat` 符号链接拦截
- **现状问题**：`applyBatch` 通过 `lstat(filePath)` 拒绝符号链接，但 `undo()`（L831-L847）仅做 `realpath` 根目录包含检查，未拦截写入后被替换为指向允许目录内其他文件的符号链接。
- **修复要求**：
  1. 在 `undo()` 校验循环中先执行 `lstat(filePath)`：文件不存在抛 `409 UNDO_CONFLICT`；`info.isSymbolicLink()` 抛 `403`（`ERROR_CODES.symlink`，经 `routes.js` 对外映射为 `READONLY_SKILL`）；`!info.isFile()` 同样拒绝；整批校验通过前不修改任何文件。
  2. 在 `test/frontmatter.test.js` 新增单测（Windows 无符号链接权限时优雅 `skip`，与现有符号链接测试风格一致）。

### [P2-1] `lib/host.js` 取消 `sisterPlugin()` 与 `customSkillDirs()` 永久缓存
- **现状问题**：`createHostAdapter` 中的 `customDirsPromise` 与 `sisterPromise` 首次求值后永久缓存，运行中安装 `dsh-plugin-slim` 后点击「重新体检」不会刷新。
- **修复要求**：移除永久 Promise 缓存，改为每次调用实时探测，确保「重新体检」拿到最新状态；并清理 `lib/frontmatter.js` L215 `firstText` 重复参数 `data.whenToUse`。

### [P2-2] 清理探针残留文件
- 删除 `test/.write-probe.test.js`（若沙箱无法删除请在回执中如实说明）。

---

## 3. 交付要求

1. 完成全部修改后如实尝试验证（若仍遇 Windows ACL 沙箱限制，请在回执中如实说明，由指挥塔复跑 `npm run verify`）。
2. 将修复摘要、变更文件列表与新增单测说明写入 `docs/任务单2-TrackA-交付回执.md`。
