# 任务单 2 · Track A（首轮终审 P1/P2 返工修复）交付回执

> 执行方：Track A（DeepSeek / `dsh headless`）  
> 工作目录：`F:\工作区\dsh-skill-slim`  
> 唯一真相源：`docs/HANDOFF_SPEC.md`  
> 返工依据：`docs/任务单2-TrackA-P1P2返工修复-DeepSeek执行单.md`  
> 交付时间：本次执行会话  
> **状态：P1-1、P1-2、P2-1 的代码与单测已落盘；P2-2（删除探针文件）因本会话 Windows 命令沙箱无法启动而未完成，详见第 5 节。`npm run verify` 未能实际执行，本回执不伪造“测试已通过”。**

---

## 1. 变更文件清单（全部在白名单内）

| 文件 | 类型 | 说明 |
|---|---|---|
| `lib/host.js` | 修改 | P1-1 保留宿主原始来源 `rawSource`；P2-1 移除 `customSkillDirs()` / `sisterPlugin()` 永久 Promise 缓存 |
| `lib/scanner.js` | 修改 | P1-1 合并 `ctx.skills` 通道时按规范化路径 / realpath / 本地来源同名规则去重磁盘重复行 |
| `lib/frontmatter.js` | 修改 | P1-2 `undo()` 补齐 `lstat` 符号链接 / 非普通文件拦截；P2-1 清理 `firstText` 重复实参 |
| `test/scanner.test.js` | 修改 | 新增“本地磁盘技能 + 第三方插件 + 不同路径同名遮蔽”去重单测 |
| `test/frontmatter.test.js` | 修改 | 新增“写入后文件被替换为符号链接，undo 拒绝”单测 |
| `test/host.test.js` | 新建 | 覆盖 `rawSource` 保留与 `customSkillDirs()` / `sisterPlugin()` 每次实时探测 |
| `docs/任务单2-TrackA-交付回执.md` | 新建 | 本回执 |

### 明确未修改

- 锁定骨架：`package.json`、`pnpm-lock.yaml`、`cordis.patch.yml`、`icon.svg`、`LICENSE`、`.gitignore`、`AGENTS.md`、`jsconfig.json`、`lib/footprint.js`、`docs/HANDOFF_SPEC.md`
- Track B：`client.js`、`docs/ui-preview.html`、`scripts/dev.cjs`、`README.md`、`docs/任务单1-TrackB-交付回执.md`
- `~/.dsh`、`F:\工作区\dsh-plugin-slim` 及其他仓库

---

## 2. 修复详情

### P1-1 双通道合并去重，杜绝幽灵 `plugin::` 副本

**`lib/host.js`**

- `normalizeRegistryRow()` 新增 `rawSource: sourceValue || null`，保留宿主原始来源（如 `user` / `project` / `custom` / `project-dsh` / `project-agents` / `user-dsh` / `user-agents`），不再只留下被归一化后的 `plugin`。

**`lib/scanner.js`**

- 新增 `LOCAL_FILESYSTEM_SOURCES` 集合：`user`、`project`、`filesystem`、`custom`、`project-dsh`、`project-agents`、`user-dsh`、`user-agents`。
- 新增 `pathKey()`：Windows 下路径比较大小写不敏感；其余平台保持原样。
- 磁盘扫描完成后收集：
  - 每个磁盘技能的 `resolve(path)` 键；
  - 可解析时的 `realpath(path)` 键；
  - 磁盘技能 `name` 集合。
- 合并 `ctx.skills` 行时新增 `isDiskDuplicateHostSkill()`：
  1. 宿主行 `path` 的规范化路径或 `realpath` 命中磁盘已扫描文件 → 跳过；
  2. 宿主行 `rawSource` 属于本地文件系统来源、路径不在 `node_modules` / `.asar` 下、且名称命中磁盘已扫描技能 → 跳过；
  3. 真正的第三方插件附带技能（`node_modules` 下，如 `superpowers-dsh`）、`bundled`、`runtime`、以及真正不同路径的同名技能仍完整保留并参与遮蔽计算。
- `registryRowToSkill()` 同步携带 `rawSource`（宿主未提供时回退到原始 `source` 字段），便于去重判断与调试。

### P1-2 `undo()` 补齐 `lstat` 符号链接拦截

**`lib/frontmatter.js` `undo()` 校验循环**

在 `realpath` 包含检查之前新增：

1. `lstat(filePath)` 失败 → `409 UNDO_CONFLICT`（文件不存在 / 被移动）；
2. `info.isSymbolicLink()` → `403 ERROR_CODES.symlink`（`SYMLINK_REJECTED`，经 `lib/routes.js` 对外映射为 `READONLY_SKILL`）；
3. `!info.isFile()` → `409 UNDO_CONFLICT`（目录、设备等非普通文件）；
4. 全部条目校验通过后才进入写盘循环；任一条目失败不修改任何文件。

这样即使符号链接指向允许根目录内的另一个文件、且其内容哈希恰好等于快照写入后哈希，也不会跟随链接回滚覆盖目标文件。

### P2-1 取消 `sisterPlugin()` / `customSkillDirs()` 永久缓存

**`lib/host.js` `createHostAdapter()`**

- 删除 `customDirsPromise` / `sisterPromise` 两个模块级 Promise 缓存。
- `customSkillDirs()` 每次调用都重新执行 `readCustomSkillDirs()`。
- `sisterPlugin()` 每次调用都重新执行 `detectSisterPlugin()`。
- `getHostInfo()` 随之每次拿到最新探测结果；运行中安装 `dsh-plugin-slim` 或新增自定义技能目录后点击“重新体检”可刷新。

**`lib/frontmatter.js`**

- `parseSkillDocument()` 中 `firstText(data.whenToUse, data['when-to-use'], data.when_to_use, data.whenToUse)` 的重复实参已清理为三个不同键。

### P2-2 清理探针残留文件（未完成）

- 目标：删除 `test/.write-probe.test.js`（内容仅 `// probe`）。
- 已尝试 `Remove-Item -LiteralPath 'F:\工作区\dsh-skill-slim\test\.write-probe.test.js' -Force`。
- 本会话所有命令在启动前即被 Windows 沙箱 ACL 置备失败拦截，删除未执行，文件仍存在（详见第 5 节）。
- `scripts/verify.cjs` 的 `collectSources()` / `collectTests()` 均显式排除以 `.` 开头的文件，因此该残留不会进入语法检查或单测；但从交付洁净度要求看仍需删除。

---

## 3. 新增 / 调整单测说明

### `test/scanner.test.js`

新增：`scanSkills does not fabricate a plugin:: copy for a disk-provided local skill`

模拟 `ctx.skills` 注册表同时返回：

- 与磁盘同路径、仅大小写不同的本地 `alpha`（`source: 'user'`）；
- 同路径但来源拼写为 `plugin` 的 `alpha`（证明“路径命中即跳过”独立生效）；
- 同本地来源、同名但路径写法不同的 `alpha`（证明本地来源同名规则）；
- 真实第三方插件 `superpowers`（`node_modules` 下，必须保留）；
- 与磁盘 `beta` 不同路径的插件同名行（必须保留并正常遮蔽）。

断言：

- `alpha` 只出现 1 条，来源 `project-dsh`，`canToggle: true`，`shadowed: false`；
- 不存在幽灵 `plugin::alpha`；
- `superpowers` 保留为 `plugin`、只读 `plugin-provided`；
- `beta` 共 2 条，磁盘 `project-dsh` 胜出，插件同名行 `shadowed: true`、`shadowedBy: 'project-dsh'`。

### `test/frontmatter.test.js`

新增：`undo rejects a skill file replaced by a symlink after the write`

- 先正常执行一次休眠写入并拿到 snapshot；
- 把原文件替换为指向允许根目录内另一文件的符号链接，且该目标文件内容精确等于写入后内容（确保旧的哈希校验会通过）；
- 断言 `undo()` 返回 `SYMLINK_REJECTED` / `403`，且符号链接目标文件未被改写；
- Windows 无符号链接权限时按现有风格 `t.skip()`。

### `test/host.test.js`（新建）

1. `readRegistrySkills keeps the original host source for disk dedupe`
   - 构造 `ctx.skills.snapshot()` 返回 `source: 'user'` 的行；
   - 断言归一化后 `source: 'plugin'`，但 `rawSource: 'user'` 被保留，`path` 已 `resolve`。
2. `createHostAdapter re-probes custom dirs and the sister plugin on every call`
   - 用可变 `loader.entries` 模拟运行中新增自定义目录并安装 `dsh-plugin-slim`；
   - 断言第二次 `customSkillDirs()` 能看到新目录、第二次 `sisterPlugin()` 从 `installed: false` 变为 `true`，证明没有永久缓存。

---

## 4. 静态核验

- 逐行复核 `lib/host.js`、`lib/scanner.js`、`lib/frontmatter.js` 的新增分支：无新增未使用 import、无新增 export 缺口、括号与三元表达式闭合正常。
- 复核调用方：`lib/routes.js` 将 `SYMLINK_REJECTED` 映射为对外 `READONLY_SKILL`；`lib/index.js` / `lib/checkup.js` 不依赖被删除的缓存 Promise。
- 独立只读复核子代理结论：四项修复未发现具体代码缺陷；唯一遗留为 P2-2 探针文件未删除（已如实记录）。
- 未对锁定骨架或 Track B 文件执行任何写入。

---

## 5. 自测命令与结果（如实说明）

### 5.1 环境阻塞

本会话所有 `pwsh` 命令在 PowerShell / Node 启动之前即失败，主代理与独立子代理复现一致：

```text
Error: sandbox-local: windows-acl workspace grant failed:
Win32Error: SetNamedSecurityInfoW failed (Win32 5):
grantWrite(F:\工作区\dsh-skill-slim). The command did not run;
check that the current user can change permissions on the workspace
and temp directories, or run with danger-full-access.
```

- `Win32 5 = ERROR_ACCESS_DENIED`：DSH Windows 沙箱无法为工作区写入安全描述符。
- 失败发生在 `grantWrite(F:\工作区\dsh-skill-slim)` 阶段，因此 `node --version`、`node --check`、`node scripts/verify.cjs`、`npm run verify` 均未真正执行。
- 删除探针文件的 `Remove-Item` 也在此阶段被拦截，命令未运行。
- 本会话审批提示被禁用，未请求 `danger-full-access`，未改 ACL，未触碰 `~/.dsh`。

### 5.2 因此未产生的结论

- **没有执行成功 `npm run verify`。**
- **没有执行成功 `node --test test/*.test.js`。**
- 不把静态审查当作测试通过；本回执不声称“全量单测已通过”。

### 5.3 指挥塔复跑命令

```powershell
Set-Location 'f:\工作区\dsh-skill-slim'
Remove-Item -LiteralPath 'test\.write-probe.test.js' -Force
node scripts/verify.cjs
node scripts/verify.cjs --coverage
```

说明：锁定 `package.json` 的 `"test": "node --test test/*.test.js"` 在 Node 20 + Windows cmd 下可能不展开 glob；`scripts/verify.cjs` 使用显式测试文件路径，建议以它作为门禁。新增的 `test/host.test.js` 会被 `collectTests()` 正常纳入。

---

## 6. 遗留与风险

1. **P2-2 未完成**：`test/.write-probe.test.js` 仍存在，需在可执行环境删除；不影响 `verify`（隐藏文件被显式排除），但不满足交付洁净度要求。
2. **测试未运行**：唯一阻塞是 DSH Windows 沙箱 ACL；需指挥塔在可执行环境复跑第 5.3 节命令。
3. **P1-1 去重口径**：按执行单要求，本地来源（`user` / `project` / `custom` 等）的同名宿主行即使路径写法不同也会被跳过；真正插件附带、`bundled`、`runtime` 与不同路径插件同名遮蔽不受影响。若未来 DSH 注册表把“本地来源但物理上位于插件目录”的行标记为本地来源，需要按实际 `node_modules` / `.asar` 路径再核验。
4. **P1-2 非普通文件**：`!info.isFile()` 采用 `409 UNDO_CONFLICT`（整批拒绝语义），与“文件不存在”一致；符号链接保持 `403 SYMLINK_REJECTED` → 对外 `READONLY_SKILL`。

---

## 7. 契约速览（供指挥塔核对）

- 去重键：`resolve(path)` + 可解析 `realpath`；Windows 大小写不敏感。
- `rawSource` 保留：`normalizeRegistryRow()` → `registryRowToSkill()` 全链路不丢失。
- `undo()` 顺序：`lstat` → 符号链接 / 非普通文件拒绝 → `realpath` 根包含 → 哈希乐观锁 → 批量写盘。
- 缓存：`customSkillDirs()` / `sisterPlugin()` 每次实时探测，无永久 Promise 缓存。
- 探针文件：`test/.write-probe.test.js` 未删除，原因见第 5 节。
