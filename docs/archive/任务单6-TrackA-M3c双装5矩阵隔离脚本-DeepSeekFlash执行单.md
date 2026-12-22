# 任务单 6（Track A · DeepSeek-Flash via MiniMax）：M3-c 编写双装 5 矩阵隔离真机验证脚本

## 1. 背景与事实依据

- 目标仓库：`f:\工作区\dsh-skill-slim`
- 姊妹插件仓库（只读，严禁修改）：`F:\工作区\dsh-plugin-slim`（默认相对路径 `../dsh-plugin-slim`，支持 `--plugin-slim-dir <path>` 覆盖）
- 已有单仓隔离冒烟参考实现：`f:\工作区\dsh-skill-slim\scripts\smoke-dsh.mjs`（可直接参考其 Windows `.cmd` Electron launcher 解析、`npmPack`、隔离 `$DSH_HOME` 安全围栏、`startServer` 解析 token URL、`establishSession`、`killProcessTree` 与临时目录清理逻辑）
- DSH CLI 插件管理实测命令（`F:\DSH_offical\resources\runtime\cli\bin\dsh.cmd`）：
  - 初始化 profile：`dsh --profile <name> --from-default-profile web --dump-config`
  - 安装本地包：`dsh plugin --profile <name> add <tarballPath>`
  - 卸载插件：`dsh plugin --profile <name> remove <pkgName>`
  - 启动无头 web 宿主：参照 `scripts/smoke-dsh.mjs` 的 `startServer` 实现（`127.0.0.1`、`port 0` 或指定端口）

## 2. 严格文件写入白名单

- **仅允许新建 / 修改**：
  1. `f:\工作区\dsh-skill-slim\scripts\smoke-combo.mjs`
  2. `f:\工作区\dsh-skill-slim\docs\任务单6-TrackA-M3c双装脚本回执.md`
- **严禁触碰**：`client.js`、`lib/*`、`test/*`、`package.json`、`scripts/verify.cjs`、`scripts/smoke-dsh.mjs`、`scripts/dev.cjs`、`docs/ui-preview.html`、`F:\工作区\dsh-plugin-slim`、`~/.dsh` 及其他任何文件。
- 零第三方依赖：仅使用 Node.js 内置模块与全局 `fetch`；`npm pack --dry-run` 必须保持精确 15 个文件（`scripts/smoke-combo.mjs` 绝不打入 npm 包）。

## 3. 必须交付功能（`scripts/smoke-combo.mjs`）

### 3.1 安全硬围栏（与 `scripts/smoke-dsh.mjs` 同级）
1. 每次运行必须在全新 `mkdtempSync(join(tmpdir(), 'dsh-combo-smoke-'))` 下创建隔离 `dshHome` 与 `workspace`；
2. 强校验 `resolve(dshHome)` 绝不等于或位于真实 `~/.dsh` 内，否则立即拒跑退出码 1；
3. 子进程统一 `shell: false`（Windows `.cmd` 解析为 Electron `ELECTRON_RUN_AS_NODE=1` 启动）；
4. 退出或收到 `SIGINT` / `SIGTERM` 时彻底 `killProcessTree` 并清理临时目录（除非显式传 `--keep-temp`）；
5. 控制台打印 token URL 时默认脱敏（`token=***`），仅在 `--ready-file <path>`（用于本机浏览器实测交接）中写入真实 `tokenUrl`；绝不写入仓库内任何文件。

### 3.2 5 种隔离安装矩阵定义（`--matrix <name|all>`）
打包两仓 tarball 一次并在各矩阵间复用（校验 `dsh-skill-slim` 为精确 15 文件且不含 `smoke-combo.mjs`、`dsh-plugin-slim` 为精确 17 文件），并在每个隔离 `dshHome/skills/` 下创建 2 个可写本地技能（`smoke-alpha` 常驻、`smoke-sleeping` 休眠）：

1. **`only-skill`（矩阵 1：仅装技能版）**：
   - 安装顺序：仅 `dsh plugin add <skillTarball>`；
   - API 断言：鉴权 `GET /api/skill-slim/report` 返回 `200`（轮询至 `registryComplete === true` 且含 `smoke-alpha`/`smoke-sleeping`）、`host.sisterPlugin.installed === false`；`GET /api/plugin-slim/report` 返回 `404`。
2. **`only-plugin`（矩阵 2：仅装插件版）**：
   - 安装顺序：仅 `dsh plugin add <pluginTarball>`；
   - API 断言：鉴权 `GET /api/plugin-slim/quick-check` 与 `GET /api/plugin-slim/report` 返回 `200`；`GET /api/skill-slim/report` 返回 `404`。
3. **`plugin-then-skill`（矩阵 3：先插件后技能合体）**：
   - 安装顺序：先 `dsh plugin add <pluginTarball>`，再 `dsh plugin add <skillTarball>`；
   - API 断言：双端 API 均 `200`；`skill-slim` 报告 `host.sisterPlugin.installed === true`；打印 `skill-slim` 中发现的所有 `sourceGroup === 'plugin'` 技能及其 `ownerPlugin` 列表，以及 `plugin-slim` 报告中的插件数，便于真机浏览器核验跨 Tab 定位；
   - 写盘闭环抽检：在双装态对 `user-dsh::smoke-alpha` 执行一次 `POST /api/skill-slim/toggle`（休眠）与 `POST /api/skill-slim/undo`（还原），确认双装不互相干扰。
4. **`skill-then-plugin`（矩阵 4：先技能后插件反向顺序）**：
   - 安装顺序：先 `dsh plugin add <skillTarball>`，再 `dsh plugin add <pluginTarball>`；
   - API 断言：双端 API 均 `200`，`skill-slim` 报告 `host.sisterPlugin.installed === true`。
5. **`unload-plugin`（矩阵 5：双装后卸载插件版，技能版自动回退独立入口）**：
   - 先按 `plugin-then-skill` 安装并启动验证双端 API 均为 `200`；
   - 随后执行 `dsh plugin --profile <profile> remove dsh-plugin-slim`（若在线热卸载不支持，记录实测表现并支持重启同一隔离 profile 复验）；
   - 验证卸载后：`GET /api/plugin-slim/report` 变为 `404`（不再存在），而 `GET /api/skill-slim/report` 仍返回 `200` 且 `host.sisterPlugin.installed === false`。

### 3.3 两种 CLI 运行模式
1. **自动 API 矩阵模式（默认）**：
   ```
   node scripts/smoke-combo.mjs --dsh <cliPath> [--plugin-slim-dir <dir>] [--matrix all|only-skill|only-plugin|plugin-then-skill|skill-then-plugin|unload-plugin] [--require-dsh] [--keep-temp] [--verbose]
   ```
   - 逐项输出 `PASS` / `FAIL` 明细与总计（exit 0 全部通过，exit 1 存在失败或 `--require-dsh` 缺失 CLI）。
2. **真机浏览器托管模式（`--serve <matrix>`）**：
   ```
   node scripts/smoke-combo.mjs --dsh <cliPath> --serve <matrix> --ready-file <jsonPath> [--trigger-unload-file <path>] [--keep-temp]
   ```
   - 完成指定矩阵的隔离安装、启动真实 DSH web 宿主、先做一次基础 API 探活确认就绪后：
     - 将 `{ matrix, origin, tokenUrl, profile, dshHome, workspace, skillsCount, pluginProvidedSkills, pluginsCount }` 写入 `--ready-file`（UTF-8 JSON，原子或直接写盘）；
     - 控制台输出脱敏的就绪信息并**保持 DSH 进程持续运行**，直到收到 `SIGINT` / `SIGTERM` 才清理退出；
     - 特别支持 `--trigger-unload-file <path>`（用于 `unload-plugin` 或 `plugin-then-skill` 场景的在线卸载浏览器验收）：脚本每秒轮询该文件是否出现；一旦检测到文件出现，立即执行 `dsh plugin --profile <profile> remove dsh-plugin-slim`（并把结果写入 `<path>.done.json`，包含 `{ ok, exitCode, restarted, tokenUrl, origin }`——若原服务器进程因移除插件需要重启，支持在触发文件含 `"restart": true` 时自动重启同一 profile 并写入新 `tokenUrl`，默认先不重启以真实测试热卸载行为！）。

## 4. 自检与交付回执

1. 运行 `node --check scripts/smoke-combo.mjs` 与 `node scripts/smoke-combo.mjs --help` 确认语法与帮助输出正常；
2. 运行 `node scripts/verify.cjs` 确认全仓语法检查（会纳入 `scripts/smoke-combo.mjs`）、禁用模式扫描与 104 项单测全绿；
3. 运行 `npm pack --dry-run` 确认打包清单仍精确为 15 个文件且不含 `smoke-combo.mjs`；
4. 写交付回执到 `docs/任务单6-TrackA-M3c双装脚本回执.md`（包含参数用法、5 矩阵实现说明与自检结果）。
