# 任务单 6（Track A · DeepSeek-Flash via MiniMax）M3-c 双装 5 矩阵隔离脚本交付回执

- 执行单：`docs/任务单6-TrackA-M3c双装5矩阵隔离脚本-DeepSeekFlash执行单.md`
- 目标仓库：`f:\工作区\dsh-skill-slim`
- 交付日期：2026-12-22

## 1. 写入白名单核对

本次仅新建以下 2 个文件，未修改任何其他文件（`client.js`、`lib/*`、`test/*`、`package.json`、`scripts/verify.cjs`、`scripts/smoke-dsh.mjs`、`scripts/dev.cjs`、`docs/ui-preview.html`、`F:\工作区\dsh-plugin-slim` 与真实 `~/.dsh` 均未触碰）：

1. `scripts/smoke-combo.mjs`
2. `docs/任务单6-TrackA-M3c双装脚本回执.md`（本文件）

## 2. 参数用法

### 2.1 自动 API 矩阵模式（默认）

```powershell
node scripts/smoke-combo.mjs --dsh <cliPath> [--plugin-slim-dir <dir>] [--matrix all|only-skill|only-plugin|plugin-then-skill|skill-then-plugin|unload-plugin] [--require-dsh] [--keep-temp] [--verbose]
```

- `--dsh <cliPath>`：DSH CLI 路径；未提供时依次读取 `DSH_CLI` 环境变量、PATH 与常见安装目录（`dsh.cmd`/`dsh.exe`/`dsh`）。
- `--plugin-slim-dir <dir>`：姊妹插件仓库目录，默认 `<本仓库>/../dsh-plugin-slim`。
- `--matrix <name|all>`：默认 `all`，依次运行 5 个隔离矩阵；逐个打印 `PASS`/`FAIL` 明细与矩阵/检查总计。
- `--require-dsh`：缺少 CLI 时以退出码 1 结束（默认干净跳过并退出 0）。
- `--keep-temp`：保留临时目录便于排查（默认退出时彻底清理）。
- `--verbose`：命令失败时打印更多输出（token 仍脱敏）。
- 退出码：所选矩阵与检查全部通过为 0；存在失败或 `--require-dsh` 缺少 CLI 为 1。矩阵失败不会阻断后续矩阵，最终统一汇总。

### 2.2 真机浏览器托管模式（`--serve`）

```powershell
node scripts/smoke-combo.mjs --dsh <cliPath> --serve <matrix> --ready-file <jsonPath> [--trigger-unload-file <path>] [--plugin-slim-dir <dir>] [--keep-temp] [--verbose]
```

- 完成指定矩阵的隔离安装、启动真实 DSH web 宿主并做完基础 API 探活后，将 `{ matrix, origin, tokenUrl, profile, dshHome, workspace, skillsCount, pluginProvidedSkills, pluginsCount }` 以 UTF-8 JSON 写入 `--ready-file`。
- 控制台只输出脱敏信息（`token=***`），真实 `tokenUrl` 仅写入 `--ready-file` / 触发结果文件；两者均强制位于仓库目录之外，严禁写入仓库内文件。
- 写入就绪文件后保持 DSH 进程持续运行，直到收到 `SIGINT` / `SIGTERM` / `SIGBREAK`（Windows）才清理子进程树与临时目录并以 130 退出。
- `--trigger-unload-file <path>`：每秒轮询该文件是否出现；出现后立即执行 `dsh plugin --profile combo-smoke remove dsh-plugin-slim`，并把 `{ ok, exitCode, restarted, tokenUrl, origin }` 写入 `<path>.done.json`。
  - 触发文件内容为 JSON `{"restart": true}` 时，remove 成功后自动重启同一隔离 profile 并在 done 文件中写入新 `tokenUrl` / `origin`；
  - 默认不重启，以真实测试在线热卸载行为；触发文件为空或非合法 JSON 时按 `restart=false` 处理。

## 3. 安全硬围栏实现

复用并扩展 `scripts/smoke-dsh.mjs` 的成熟做法：

1. 每次运行在 `mkdtempSync(join(tmpdir(), 'dsh-combo-smoke-'))` 下创建全新临时根目录，每个矩阵独立使用 `<temp>/<matrix>/dsh-home`、`<temp>/<matrix>/workspace`、`<temp>/<matrix>/agents-home`，profile 为一次性 `combo-smoke`。
2. 启动前对临时根目录及每个计划的 `dshHome` 做 `resolve` 强校验：若等于真实 `~/.dsh` 或位于其子目录内，立即抛出安全围栏失败（退出码 1）；同时校验 `dshHome` 严格落在本次临时根目录内且不复用已存在目录。
3. Windows `.cmd` / `.bat` 启动器解析为 Electron `ELECTRON_RUN_AS_NODE=1` 调用，所有子进程 `shell: false`。
4. 正常退出与 `SIGINT` / `SIGTERM`（含 Windows `SIGBREAK`）均 `taskkill /T /F`（Unix 为进程组 kill）清理服务进程树，并 `rmSync` 临时目录（`--keep-temp` 除外）。
5. 控制台与错误详情统一用 `maskToken` / `maskTokens` 脱敏为 `token=***`；真实 `tokenUrl` 只出现在 `--ready-file` 与 `<trigger>.done.json`，且该两处路径禁止位于仓库内。

其余直接复用 `scripts/smoke-dsh.mjs` 的做法：`npm pack --json` 解析与 tarball 定位、`--from-default-profile web --dump-config` 初始化 profile、`startServer` 解析 token URL、`establishSession` 换取本机会话 Cookie、同源 POST 请求、`pollReport` 轮询思路、进程树清理与临时目录清理。

## 4. 5 矩阵实现说明

### 公共预检

- 两仓 tarball 在预检阶段一次性打包并复用于全部矩阵：校验 `dsh-skill-slim` 精确 15 文件且不含 `scripts/smoke-combo.mjs`；校验 `dsh-plugin-slim` 精确 17 文件。
- 每个矩阵初始化隔离 profile 后，在 `<dshHome>/skills/` 下创建可写本地技能 `smoke-alpha`（常驻）与 `smoke-sleeping`（`disable-model-invocation: true` 休眠）。
- 安装命令统一为 `dsh plugin --profile combo-smoke add <tarball>`，按各矩阵规定顺序执行。
- skill-slim 报告就绪统一轮询至 `200` + `host.registryAvailable === true` + `host.registryComplete === true` + 清单含 `smoke-alpha`/`smoke-sleeping`（超时 45s）。
- plugin-slim 报告轮询至 `200` JSON（超时 20s），并校验 `/api/plugin-slim/quick-check` 返回 `200` JSON。

### 矩阵 1：`only-skill`

- 安装顺序：仅 `dsh plugin add <skillTarball>`。
- API 断言：鉴权 `GET /api/skill-slim/report` 返回 200（轮询至 `registryComplete === true` 且含 `smoke-alpha`/`smoke-sleeping`），`host.sisterPlugin.installed === false`；`GET /api/plugin-slim/report` 返回 404。

### 矩阵 2：`only-plugin`

- 安装顺序：仅 `dsh plugin add <pluginTarball>`。
- API 断言：鉴权 `GET /api/plugin-slim/quick-check` 与 `GET /api/plugin-slim/report` 返回 200 JSON；`GET /api/skill-slim/report` 返回 404。

### 矩阵 3：`plugin-then-skill`

- 安装顺序：先 `dsh plugin add <pluginTarball>`，再 `dsh plugin add <skillTarball>`。
- API 断言：双端 API 均 200；skill-slim 报告 `host.sisterPlugin.installed === true`。
- 打印 skill-slim 清单中所有 `sourceGroup === "plugin"` 技能（`name` / `id` / `ownerPlugin` / `status`）及 `ownerPlugin` 去重列表，并打印 plugin-slim 报告中的插件数（优先 `summary.totalPlugins`），便于真机浏览器核验跨 Tab 定位。
- 写盘闭环抽检：双装态对 `user-dsh::smoke-alpha` 执行 `POST /api/skill-slim/toggle`（休眠）并校验返回 200 / `changed=true` / `snapshotId` 与磁盘写入 `disable-model-invocation: true`；随后 `POST /api/skill-slim/undo` 校验 `restoredCount=1` 且 `SKILL.md` 逐字节还原；最后再次验证双端 API 仍 200 且 `host.sisterPlugin.installed === true`。

### 矩阵 4：`skill-then-plugin`

- 安装顺序：先 `dsh plugin add <skillTarball>`，再 `dsh plugin add <pluginTarball>`。
- API 断言：双端 API 均 200；skill-slim 报告 `host.sisterPlugin.installed === true`；同样打印插件附带技能与 plugin-slim 插件数。

### 矩阵 5：`unload-plugin`

- 初始按 `plugin-then-skill` 安装并验证双端 API 均 200、`host.sisterPlugin.installed === true`。
- 随后执行 `dsh plugin --profile combo-smoke remove dsh-plugin-slim`，并观察在线热卸载表现（最多观测 6s，每 700ms 请求一次）：记录 `GET /api/plugin-slim/report` 状态、`GET /api/skill-slim/report` 状态与 `host.sisterPlugin.installed`。
- 若未重启的在线热卸载已满足目标（plugin report 404、skill report 200、sisterPlugin.installed=false），直接通过；否则如实记录实测表现并重启同一隔离 profile（保留同一隔离 `DSH_HOME`）复验。
- 最终断言：`GET /api/plugin-slim/report` 返回 404；`GET /api/skill-slim/report` 仍返回 200 且 `host.sisterPlugin.installed === false`（技能版自动回退独立入口）。

## 5. 自检结果

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 脚本语法 | `node --check scripts/smoke-combo.mjs` | 通过（exit 0） |
| 帮助输出 | `node scripts/smoke-combo.mjs --help` | 通过（exit 0，完整列出两种模式、全部参数、5 矩阵与安全围栏说明） |
| 非法矩阵快速失败 | `node scripts/smoke-combo.mjs --matrix bogus --dsh C:\nonexistent-dsh.cmd` | 符合预期（exit 1，输出未知矩阵 FAIL 提示） |
| 全仓验证 | `node scripts/verify.cjs` | 通过（exit 0）：语法检查 24 个文件（含 `scripts\smoke-combo.mjs`）；禁用模式扫描 10 个文件 0 命中；单测 10 个文件 104 项：pass 102 / fail 0 / skipped 2（当前环境不允许创建符号链接，与本次改动无关） |
| 打包门禁 | `npm pack --dry-run --json` | 通过（exit 0）：`entryCount: 15`，精确为 LICENSE、README.md、client.js、cordis.patch.yml、icon.svg、lib/analyzer.js、lib/checkup.js、lib/footprint.js、lib/frontmatter.js、lib/host.js、lib/http.js、lib/index.js、lib/routes.js、lib/scanner.js、package.json；不含 `scripts/smoke-combo.mjs` |

## 6. 说明与未执行项

- 按执行单要求，本轨道只完成脚本与静态/单测/打包门禁自检；未在本机执行耗时的真实 DSH 5 矩阵，也未伪造任何真机通过结果。真机 5 矩阵与浏览器托管验收由指挥塔统一执行。
- `--serve` 与 `--trigger-unload-file` 使用的交接文件被强制要求位于仓库目录之外，避免真实 token 落入仓库；`--matrix all` 下每个矩阵使用独立临时目录并在矩阵结束立即清理。
- 脚本零第三方依赖，仅使用 Node.js 内置模块与全局 `fetch`。
