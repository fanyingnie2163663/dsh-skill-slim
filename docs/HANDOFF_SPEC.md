# 轻装 · 技能 Skill Slim (`dsh-skill-slim`) 并行开发交接规范

> **定位**：面向 DeepSeek Harness（DSH）用户的**技能双体积静态体检、用途特点解读与免重启常驻休眠**工具，与 `dsh-plugin-slim`（轻装 · 插件版）互为姊妹插件。  
> **副标题**：一眼看清每个 Skill 的每轮常驻开销与按需正文体积、用途特点与来源，本地技能一键「常驻休眠（仍可 `/技能名` 手动唤起）」、免重启秒生效、随时撤销；**0 Agent 工具、按需结构化统计绝不检查/回传聊天正文、常规体检绝不联网**（v0.3.0 能力修订详见 §8）。
> **协同模式**：本文档作为**唯一真相源（SSOT）**，将开发拆分为 **Track A：DeepSeek（`dsh headless` CLI — 系统工程、静态扫描、Frontmatter 安全写盘与全量单测）** 与 **Track B：Kimi（`kimi` CLI — 视觉交互、`client.js`、零外网离线预览台与新手向 `README.md`）** 两张可并行开工的任务单。双方严禁越界修改对方文件，交付后由指挥塔统一做代码、文件边界与安全终审。

---

## 1. 项目总览与锁定骨架（禁止覆盖重写）

目标仓库位于 `f:\工作区\dsh-skill-slim`。以下**骨架文件已由指挥塔锁定建好**，Track A 与 Track B **必须保留并直接复用**：

| 已有文件 | 约定与内容 | 状态 |
|---|---|---|
| `package.json` | `dsh-skill-slim`，纯 ESM（`"type": "module"`），依赖仅 `yaml: ^2.5.0`；`capabilities: ["fs:read", "fs:write", "network:ingress", "sessions:read"]`（v0.3.0 修订见 §8，白名单由 `scripts/verify.cjs` 强制锁定，绝不含 `network:egress` / `shell`）；`dsh.bundle.patch: "./cordis.patch.yml"`、`dsh.client: { platform: "web", inject: [] }` | **锁定保留** |
| `pnpm-lock.yaml` & `node_modules/` | 已通过 pnpm 安装 `yaml` | **锁定保留** |
| `cordis.patch.yml` | `- insert: [{ id: skill-slim, name: dsh-skill-slim }]` | **锁定保留** |
| `icon.svg` / `LICENSE` / `.gitignore` / `AGENTS.md` / `jsconfig.json` | 轻装家族姊妹图标、MIT License、忽略规则、协作约束、JSDoc 类型检查配置 | **锁定保留** |
| `lib/footprint.js` | 已实现并锁定导出：<br>• `CATALOG_DESCRIPTION_MAX_LENGTH = 500`、`CATALOG_WRAPPER_OVERHEAD_CHARS`、`CATALOG_WRAPPER_OVERHEAD_TOKENS`<br>• `estimateTokensFromText(text)`（与 `dsh-plugin-slim` 同尺子）<br>• `escapeCatalogText(value)`、`formatCatalogDescription(description, maxLength)`、`renderCatalogLine(name, description, maxLength)`<br>• `estimateSkillFootprint(skill)`（双体积：常驻目录行 vs 按需正文+附带文档）<br>• `sumSkillFootprints(items)`（汇总统计） | **锁定复用** |

### 并行文件写入边界（零重叠矩阵）

| 归属方 | 允许新建 / 编辑的文件 | 严格禁止触碰 |
|---|---|---|
| **Track A（DeepSeek / `dsh headless`）** | `lib/host.js`、`lib/scanner.js`、`lib/analyzer.js`、`lib/frontmatter.js`、`lib/checkup.js`、`lib/http.js`、`lib/routes.js`、`lib/index.js`、`scripts/verify.cjs`、`test/*.test.js`、`docs/任务单1-TrackA-交付回执.md` | `client.js`、`docs/ui-preview.html`、`scripts/dev.cjs`、`README.md`、所有锁定骨架文件（含 `lib/footprint.js`、`package.json`）、`~/.dsh`、工作区其他仓库 |
| **Track B（Kimi / `kimi` CLI）** | `client.js`、`docs/ui-preview.html`、`scripts/dev.cjs`、`README.md`、`docs/任务单1-TrackB-交付回执.md` | `lib/*.js`、`test/*.test.js`、`scripts/verify.cjs`、所有锁定骨架文件（含 `package.json`、`cordis.patch.yml`、`icon.svg`）、`~/.dsh`、工作区其他仓库 |
| **只读参考** | `f:\工作区\dsh-plugin-slim`（仅允许只读参考 HTTP 围栏、视觉 Token、离线预览台与测试门禁风格，严禁修改） | 任何真实 `~/.dsh` 或工作区其他仓库写入 |

---

## 2. 不可妥协红线（双方必须共同遵守）

1. **0 Agent 工具 & 聊天正文零接触（v0.3.0 修订，详见 §8）**
   - 全仓**严禁**引入 `@deepseek-ai/dsh-tools`、`@deepseek-ai/schemastery`、`zod`、`typert`。
   - `lib/index.js` **严禁**注册任何 Agent 工具；会话日志仅允许在用户主动触发按需端点 `GET /api/skill-slim/usage` 时，经 `lib/host.js` 唯一入口调用 `sessionQuery` 读取并**立即按结构化白名单裁剪**，不检查、不保留、不回传任何消息 `content` 正文、会话 ID 或自由参数。
   - **绝不伪造「Skill 吃灰用量统计」**：读不到或覆盖不足时如实标注 `unknown` / `partial`，绝不把未知充 0 或自动勾选休眠。
2. **常规体检绝不联网、绝不执行外部命令（v0.3.0 修订，详见 §8）**
   - 后端与前端代码不得直接发起外网请求（仅允许同源相对路径 `api/skill-slim/*`），不得 `child_process.exec/spawn` 调外部命令（`scripts/verify.cjs` / `test/*.test.js` / 冒烟脚本仅限开发验证，不打进 npm 包）。
   - 未安装姊妹插件 `dsh-plugin-slim` 时，仅允许在用户手动点击并完成**原位内联二次确认**后，调用宿主官方 `pluginManager.installBundle('dsh-plugin-slim')`（包名硬编码、忽略请求体、无新增 `network:egress`）；旧宿主不支持时自动回退为按当前 profile 拼接的安装命令一键复制。
3. **宽版本兼容与零构建**
   - 兼容 DSH `0.1.5+` / `0.2.x` / `0.3.x`，Node `>= 20.0.0`。
   - 后端纯 ESM（`export const inject = []`，所有宿主服务防御式探测与降级，绝不抛错阻断 DSH 启动）。
   - 前端纯 ES2020 `React.createElement` IIFE（无 JSX、无构建、无外链字体/脚本/CDN、无 `innerHTML` / `window.confirm` / `eval` / `new Function`）。
4. **数据诚实口径（基于 DSH `0.2.2-rc.5` 官方源码实测对齐）**
   - **每轮常驻开销**：精确对应 `@deepseek-ai/dsh-tool-skill` 注入 `<available_skills>` 的目录行 `` - `<name>`: <description> ``（空白折叠、500 字符截断）。仅 `modelInvocable === true && !shadowed` 的技能计入常驻开销；已设为 `disable-model-invocation: true` 或被高优先级同名技能遮蔽的技能，每轮常驻开销严格为 `0`。
   - **按需正文体积**：仅在被模型调用 `skill` 工具或用户 `/skill-name` 唤起时才加载的 `SKILL.md` 去除 frontmatter 后的正文字符/估算 tokens/字节数，外加目录型技能同目录下附带文档与脚本的统计（只统计体积与结构分类，不把大文件读入内存；遍历深度上限 `4`，单技能文件数上限 `200`，防符号链接循环）。
   - **只读与可写诚实分层**：
     - 仅位于本地可写磁盘根目录（`project-dsh`、`project-agents`、`custom`、`user-dsh`、`user-agents`）且**非符号链接、非只读权限、非 `node_modules` / `app.asar` 路径**的技能标为 `canToggle: true`（可切换 `disable-model-invocation`）。
     - **插件附带技能**（通过 `ctx.skills` Provider 注入、文件在 `node_modules` 等目录，如 `superpowers-dsh`、`dsh-frontend-design`、`dsh-claude-design`）标为 `readOnlyReason: "plugin-provided"`，**严禁伪造面板本地假开关**，如实说明需在 `dsh-plugin-slim`（或 DSH 插件页）休眠对应插件。
     - **内置 / 运行时技能**（`source === 'bundled'`、`source === 'runtime'`、无本地路径或位于 `app.asar`）标为 `readOnlyReason: "bundled"` / `"runtime"` / `"virtual"`，同样**诚实计入总常驻上下文账单**。
5. **手术式 Frontmatter 写盘与完全可逆**
   - 休眠/唤醒仅改写目标 `SKILL.md`（或单文件 `.md`）头部 YAML frontmatter 中的 `disable-model-invocation` 字段：
     - 休眠（`hibernated: true`）→ 写入 `disable-model-invocation: true`；
     - 唤醒（`hibernated: false`）→ 删除该键（或若原本明确写 `false` 则保持清理干净），**严禁改写 frontmatter 其他字段、注释顺序以及 Markdown 正文一字一行**；保留原始 UTF-8 BOM 与行尾风格（`\r\n` / `\n`）。
   - 写盘前置门禁：
     1. 路径白名单校验（`realpath` 必须严格落在当前发现的可写技能根目录下，拒绝符号链接逃逸与路径穿越）；
     2. 乐观锁校验（前端可传 `expectedSha256`，或写前比对，外部变更时返回 `409 SKILL_CONFLICT` 不强行覆盖）；
     3. 写前将修改文件的完整原文落盘快照至 `<dataRoot>/snapshots/`（最多保留 20 份，支持单文件与批量快照）；
     4. 回读解析校验（确认 `yaml` 解析成功且 `name` / `description` 未损坏且 `disable-model-invocation` 等于目标值）；
     5. 原子写盘（同目录唯一临时文件 → `rename` 覆盖，保留原文件权限位）；
     6. 幂等撤销（`POST /api/skill-slim/undo` 对比当前文件 `sha256` 是否等于快照写入后哈希，防覆盖外部编辑，外部改动时返回 `409 UNDO_CONFLICT` 并给出 `canForceRevert: false` 清晰提示）。

---

## 3. Skill 发现与解析规则（后端 `lib/scanner.js` + `lib/analyzer.js`）

### 3.1 双通道发现（必选！）
DSH `web` profile 将 `@deepseek-ai/dsh-skill-filesystem` 挂在 Agent Preset 作用域层，导致主机层 `ctx.skills.snapshot()` 看不到全部本地目录。因此后端必须做双通道发现并按官方优先级合并：

1. **磁盘直扫通道**（按官方 `dsh-skill-filesystem` 优先级 `rank` 升序）：
   - `project-dsh` (`rank: 100`)：`<projectRoot>/.dsh/skills`（`projectRoot` 从当前工作区向上找 `.git`，找不到则退回工作区自身；无工作区时跳过）
   - `project-agents` (`rank: 200`)：`<projectRoot>/.agents/skills`
   - `custom` (`rank: 300`)：从 live loader 行提取的 `skill-filesystem` `customSkillDirs`（容错读取 `options.config.customSkillDirs` 与 `fiber.config.customSkillDirs`，去重规范化；排除位于 `app.asar` / `node_modules` 的只读目录标记为只读）
   - `user-dsh` (`rank: 400`)：`<dshHome>/skills`（**跳过 `.system`**，与官方一致）
   - `user-agents` (`rank: 500`)：`<agentsHome>/skills`（`$DSH_AGENTS_HOME` 或 `~/.agents/skills`）
   - 扫描形态：`<root>/<dir>/SKILL.md`（目录包）与 `<root>/<file>.md`（扁平单文件）；忽略 `.` 开头隐藏项（含 `.trash`、`.system`）。单 `SKILL.md` 读取上限 `1 MiB`（超限跳过并记入 `warnings`）。
   - 符号链接识别：通过 `lstat` 识别符号链接并标 `isSymlink: true`、`canToggle: false`（`readOnlyReason: "symlink"`），但仍只读统计其体积与说明。
2. **宿主 `ctx.skills` 补充通道**：
   - 防御式探测 `ctx.skills?.snapshot({ cwd })` 或 `ctx.skills?.list({ cwd })`；捕获任何异常记入 `warnings`，不阻断磁盘扫描结果。
   - 合并来自宿主注册表的 `bundled` (`rank: 600`)、`runtime` (`rank: 250`) 及第三方插件 Provider（如 `superpowers-dsh`、`dsh-office`、`dsh-frontend-design` 等）。
   - 对于宿主通道补进来的条目，若 `ctx.skills.get(name, { cwd })` 可安全读取正文，可只读获取 `content` 计算 `bodyTokens`（带单次上限保护），否则 `bodyMeasured: false`、`bodyTokens: 0` 诚实标注。
3. **同名遮蔽规则**：
   - 多个来源出现同名 `name`（kebab-case `^[a-z0-9]+(?:-[a-z0-9]+)*$`）时，**rank 较小者胜出**（同 rank 按来源顺序稳定决胜）。
   - 胜出者 `shadowed: false`；被遮蔽者**保留在清单中**并标 `shadowed: true`、`shadowedBy: "<胜出来源>"`、`residentTokens: 0`（帮用户发现“白放着但被覆盖”的同名 skill！）。

### 3.2 静态用途与特点提取（`lib/analyzer.js`，纯函数零 I/O）
为每个 Skill 生成用户一眼能看懂的静态卡片信息（不调任何 LLM）：
- `purpose`：简洁用途摘要（优先取 `description` 首句或前 140 字符，空白折叠；若存在 `whenToUse` 且不同于 `description`，单独放到 `whenToUse` 字段）。
- `triggerHints`：字符串数组（最多 3 条），从 `whenToUse`、`description` 中提取触发关键词/场景短句（如匹配「用于… / 当… / Use when … / Trigger when …」或斜杠命令 `/<name>` 提示）。
- `structure`：
  - `layout`: `"directory"` | `"flat-file"` | `"virtual"`
  - `hasScripts`: boolean（存在 `scripts/` 目录或 `.js/.mjs/.cjs/.ts/.py/.sh/.ps1/.bat` 附带文件）
  - `hasReferences`: boolean（存在 `references/`、`docs/` 或除 `SKILL.md` 外的 `.md/.txt` 文档）
  - `hasAssets`: boolean（存在 `assets/`、`templates/`、`examples/` 或图片/JSON/YAML 等资源文件）
  - `headings`: string[]（从正文提取前 4 个 `##` / `###` 章节标题，帮用户秒懂这个技能里写了什么）
- `badges`（最多 4 个短特点标签，用于前端卡片一眼扫读）：
  - 例如：`简介超 500 字会被截断`、`带脚本`、`含参考文档`、`正文偏大 (>4k tokens)`、`仅支持手动 /技能名`、`同名已被遮蔽`、`符号链接只读`、`插件附带`、`内置核心`。

---

## 4. 共享 HTTP API 契约（4 条 `/api/skill-slim/*` 路由 — 唯一真相源）

### 路径与安全约定
- **服务端精确路径**：
  - `GET  /api/skill-slim/report`
  - `POST /api/skill-slim/toggle`
  - `POST /api/skill-slim/batch-toggle`
  - `POST /api/skill-slim/undo`
- **客户端相对路径（重要，禁止前导 `/`）**：
  - `api/skill-slim/report`
  - `api/skill-slim/toggle`
  - `api/skill-slim/batch-toggle`
  - `api/skill-slim/undo`
- **通用响应头**：`content-type: application/json; charset=utf-8`、`cache-control: no-store`、`referrer-policy: no-referrer`。
- **HTTP 安全围栏（`lib/http.js`）**：复用 `dsh-plugin-slim/lib/http.js` 同级标准：
  - 优先调用宿主 `connection.requestRejection(req)`，缺失时降级为 loopback 地址 + loopback `Host` 头校验（防 DNS rebinding）；
  - 所有写路由（`POST`）必须校验同源（`Origin`/`Referer`/`Sec-Fetch-Site`）+ `application/json` + 请求体上限 `64 KiB`。

### 4.1 `GET /api/skill-slim/report`

返回 HTTP `200` 完整静态体检报告：

```json
{
  "generatedAt": "2026-12-08T15:00:00.000Z",
  "host": {
    "profileName": "desktop",
    "dshHome": "C:\\Users\\demo\\.dsh",
    "workspaceRoot": "F:\\工作区",
    "registryAvailable": true,
    "registryComplete": true,
    "sisterPlugin": {
      "packageName": "dsh-plugin-slim",
      "installed": true,
      "installCommand": "dsh plugin --profile desktop add dsh-plugin-slim"
    }
  },
  "summary": {
    "totalSkills": 18,
    "activeResidentSkills": 14,
    "hibernatedSkills": 3,
    "shadowedSkills": 1,
    "writableSkills": 11,
    "readOnlySkills": 7,
    "truncatedDescriptions": 2,
    "totalResidentChars": 4820,
    "totalResidentTokens": 1890,
    "catalogWrapperChars": 612,
    "catalogWrapperTokens": 185,
    "totalCatalogTokens": 2075,
    "writableResidentTokens": 1240,
    "savedResidentTokens": 420,
    "totalBodyChars": 68400,
    "totalBodyTokens": 24800,
    "totalOnDemandBytes": 142600
  },
  "roots": [
    {
      "source": "user-dsh",
      "label": "全局技能 (~/.dsh/skills)",
      "path": "C:\\Users\\demo\\.dsh\\skills",
      "exists": true,
      "writable": true,
      "skillCount": 10
    }
  ],
  "skills": [
    {
      "id": "user-dsh::ui-ux-pro-max",
      "name": "ui-ux-pro-max",
      "source": "user-dsh",
      "sourceLabel": "全局技能 (~/.dsh/skills)",
      "sourceGroup": "user",
      "provider": "filesystem",
      "ownerPlugin": null,
      "rank": 400,
      "path": "C:\\Users\\demo\\.dsh\\skills\\ui-ux-pro-max\\SKILL.md",
      "fileSha256": "a1b2c3...",
      "status": "resident",
      "modelInvocable": true,
      "userInvocable": true,
      "shadowed": false,
      "shadowedBy": null,
      "canToggle": true,
      "readOnlyReason": null,
      "readOnlyMessage": null,
      "isSymlink": false,
      "description": "完整 frontmatter description 原文",
      "catalogDescription": "截断后的目录显示文本（最多 500 字）",
      "whenToUse": null,
      "purpose": "一句话用途摘要",
      "triggerHints": ["创建或改版 Web UI 时", "手动输入 /ui-ux-pro-max"],
      "structure": {
        "layout": "directory",
        "hasScripts": true,
        "hasReferences": true,
        "hasAssets": false,
        "headings": ["设计原则", "色彩系统", "组件规范"]
      },
      "badges": ["简介超 500 字会被截断", "带脚本", "含参考文档"],
      "footprint": {
        "residentChars": 524,
        "residentTokens": 218,
        "potentialResidentChars": 524,
        "potentialResidentTokens": 218,
        "descriptionOriginalChars": 642,
        "descriptionRenderedChars": 500,
        "descriptionTruncated": true,
        "bodyChars": 8420,
        "bodyTokens": 3150,
        "bodyBytes": 12480,
        "extraBytes": 38900,
        "extraFileCount": 6,
        "totalOnDemandBytes": 51380,
        "bodyMeasured": true
      }
    }
  ],
  "latestSnapshot": {
    "id": "snap-2026-12-08T14-58-00-000Z-a1b2c3",
    "createdAt": "2026-12-08T14:58:00.000Z",
    "count": 1,
    "summary": "常驻休眠 ui-ux-pro-max"
  },
  "warnings": []
}
```

#### 字段枚举与默认排序
- `skills[].id`：稳定唯一标识 `${source}::${name}`（若同一 source 内罕见重名则追加短路径哈希）。
- `skills[].sourceGroup`：归类为 `"workspace"`（`project-dsh`/`project-agents`）、`"user"`（`user-dsh`/`user-agents`/`custom`）、`"plugin"`（第三方插件 Provider）、`"builtin"`（`bundled`/`runtime`/官方内置）。
- `skills[].status` 严格为以下 4 个值之一：
  1. `"resident"`：`!shadowed && modelInvocable === true && canToggle === true`（常驻中 · 可休眠）
  2. `"hibernated"`：`!shadowed && modelInvocable === false`（已常驻休眠 · 0 常驻开销，仍可 `/name` 手动调用）
  3. `"readonly"`：`!shadowed && modelInvocable === true && canToggle === false`（常驻中 · 只读，含插件附带/内置/符号链接）
  4. `"shadowed"`：`shadowed === true`（同名已被高优先级技能遮蔽，0 常驻开销）
- `skills` 默认排序：`resident`（按 `footprint.residentTokens` 降序、再按 `bodyTokens` 降序） → `readonly`（按 `residentTokens` 降序） → `hibernated`（按 `potentialResidentTokens` 降序） → `shadowed`，同组按 `name` 字典序稳定兜底。
- `host.sisterPlugin.installCommand`：若能解析到 `profileName`（如 `desktop`），拼为 `dsh plugin --profile <profileName> add dsh-plugin-slim`；无法确定 profile 名时兜底为 `dsh plugin --profile <你的profile名> add dsh-plugin-slim`。

### 4.2 `POST /api/skill-slim/toggle`

对单个本地可写 Skill 切换常驻休眠（`hibernated: true` → 写入 `disable-model-invocation: true`）或恢复常驻（`hibernated: false` → 移除 `disable-model-invocation`）。

- **Request Body**：
  ```json
  { "id": "user-dsh::ui-ux-pro-max", "hibernated": true, "expectedSha256": "可选乐观锁哈希" }
  ```
- **Response `200`**：
  ```json
  {
    "ok": true,
    "snapshotId": "snap-2026-12-08T15-01-00-000Z-f1e2d3",
    "applied": { "id": "user-dsh::ui-ux-pro-max", "name": "ui-ux-pro-max", "hibernated": true },
    "changed": true,
    "hotReloadHint": "已写入 SKILL.md 头部 disable-model-invocation；DSH 文件监听会自动热更新，无需重启。聊天中仍可随时输入 /ui-ux-pro-max 手动唤起。",
    "report": { "...最新完整 Report..." }
  }
  ```
- **错误码**：
  - `400 INVALID_INPUT`：参数缺失或类型不对
  - `403 READONLY_SKILL`：目标是内置/插件附带/符号链接/无写权限技能
  - `404 SKILL_NOT_FOUND`：目标 `id` 不存在
  - `409 SKILL_CONFLICT`：`expectedSha256` 与当前文件不一致（文件刚被外部编辑）
  - `422 INVALID_FRONTMATTER`：文件缺少合法 YAML frontmatter 或改写后校验失败（拒绝写入）

### 4.3 `POST /api/skill-slim/batch-toggle`

批量切换多个本地可写 Skill 的常驻休眠/恢复状态（如用户勾选若干大体积技能一键常驻休眠），**生成单个批量快照，一次撤销全部还原**。

- **Request Body**：
  ```json
  { "ids": ["user-dsh::skill-a", "user-dsh::skill-b"], "hibernated": true }
  ```
- **约束**：`ids` 必须是 1..100 个去重字符串；若任一目标不存在或为只读，**整批拒绝写入**（保证原子语义），返回明确中文错误与失败项列表。
- **Response `200`**：
  ```json
  {
    "ok": true,
    "snapshotId": "snap-...",
    "applied": [{ "id": "...", "name": "...", "hibernated": true }],
    "changedCount": 2,
    "hotReloadHint": "...",
    "report": { "...最新完整 Report..." }
  }
  ```

### 4.4 `POST /api/skill-slim/undo`

撤销最近一次（或指定 `snapshotId` 的）改写操作，恢复所有对应 `SKILL.md` 到快照前原文。

- **Request Body**：`{ "snapshotId": "可选；省略则撤销最新快照" }`
- **Response `200`**：
  ```json
  {
    "ok": true,
    "restoredSnapshotId": "snap-...",
    "restoredCount": 1,
    "hotReloadHint": "已还原 SKILL.md 原始头部配置；DSH 会自动热更新，无需重启。",
    "report": { "...最新完整 Report..." }
  }
  ```
- **错误码**：
  - `404 SNAPSHOT_NOT_FOUND`：无可用快照或指定快照不存在
  - `409 UNDO_CONFLICT`：目标文件在轻装写入后又被外部编辑过，为避免覆盖外部改动拒绝整文件回滚

---

## 5. 姊妹插件共用侧栏与扩展槽协议 v1（`client.js` 必选规范）

基于 DSH `0.2.2-rc.5` `SlotRegistry` 实测规则（同一 `children` 槽位只能有一个存活 owner，复用已有 `main` key 会遮蔽替换），`dsh-skill-slim` 与 `dsh-plugin-slim` 采用如下 **零冲突合并协议**：

1. **宿主合并槽位名称**：`SLOT_SLIM_TABS = 'plugin-slim.tabs'`（由新版 `dsh-plugin-slim` 在 `main[key='plugin-slim']` 的 `children` 中声明 `{ 'plugin-slim.tabs': { kind: 'list', scope: 'root' } }`）。
2. **`dsh-skill-slim` 的双模式自适应挂载（必须同时支持！）**：
   - **合并模式（当 `plugin-slim.tabs` 槽位已声明时）**：
     - 通过 `ctx.slots.inject('plugin-slim.tabs', () => ctx.slots.register({ name: 'plugin-slim.tabs', id: 'skills', order: 20, label: function () { return '技能' } }, EmbeddedSkillPage))` 注入为「轻装」主面板的「技能」Tab；
     - 在此模式下，**立即撤除自身的独立侧栏入口与独立主面板**，保证侧栏只有一个「轻装」入口！
     - 嵌入渲染组件 `EmbeddedSkillPage` 接收主壳传入的 owner props（如 `{ embedded: true, switchTab?: (id) => void }`），隐藏重复的顶层双 Tab 栏（由主壳渲染统一顶栏），并在「插件附带只读技能」卡片上点击「去插件页管理」时，若有 `switchTab` 则直切 `switchTab('plugins')`！
   - **独立兜底模式（当未安装 `dsh-plugin-slim` 或装的是尚未支持扩展槽的旧版 `<= 0.1.8` 时）**：
     - `dsh-skill-slim` 注册自己的独立入口：`sidebar.panellist`（`id: 'skill-slim'`，`order: 22`，`label: () => '轻装 · 技能'`，**绝不抢占 `id: 'plugin-slim'`**，避免遮蔽旧版 `dsh-plugin-slim`！）与 `main`（`key: 'skill-slim'`）。
     - 面板顶部展示统一的轻装双 Tab 栏：`[ 技能（当前） ] [ 插件 · 姊妹版 ]`：
       - 若后端报告 `host.sisterPlugin.installed === false`：点击「插件 · 姊妹版」占位 Tab 展开一张克制低调的导流卡，介绍「轻装 · 插件版（`dsh-plugin-slim`）可盘点 Agent 工具常驻开销与吃灰休眠」，提供**一键复制按当前 profile 拼接的安装命令**（主按钮）+ 若检测到 `ctx.pluginNavigation?.openList` 则附带「打开 DSH 插件页」次按钮 + 「隐藏此占位标签」按钮（写入 `localStorage` 键 `dsh-skill-slim:hide-sister-tab`，页脚保留「重新显示姊妹标签」入口）。
       - 若后端报告 `host.sisterPlugin.installed === true`（说明装的是旧版 `dsh-plugin-slim` 尚未声明 `plugin-slim.tabs`）：占位 Tab 友好提示「已检测到旧版轻装插件，升级后两者将自动合并到同一个侧栏入口」，并提供若 `ctx.layout?.selectPanel` 存在时一键切到 `plugin-slim` 面板的按钮！
   - **热重载 / 任意加载顺序收敛**：通过 `ctx.slots.inject('plugin-slim.tabs', ...)` 的进入/退出回调（以及对 `ctx.slots.spec('plugin-slim.tabs')` 的同步初判）动态开关独立兜底入口，无论两款插件谁先加载、谁先热重载，都不会出现双入口或空页面。

---

## 6. 视觉交互与新手体验规范（Track B 参考）

1. **视觉语言与 `dsh-plugin-slim` 一脉相承**：
   - 继承同一套浅/深色自适应 CSS 变量体系（`--ss-*` 前缀，避免与 `--ps-*` 样式冲突！）、柔和绿意点缀、容器查询响应式（`@container skill-slim (max-width: 650px)`）、无障碍焦点环与键盘方向键切 Tab。
2. **首屏信息层级（3 秒看懂双体积）**：
   - **顶栏**：轻装家族小叶+星芒品牌标 + 「轻装 · 技能」+ `0 Agent 工具 · 不读会话` 绿色徽章 + 独立模式双 Tab 栏 + 刷新 / 撤销按钮。
   - **结论卡（Hero）**：
     - 一句话结论（例如：「当前共有 14 个技能常驻在每轮技能目录中，共占约 ~2,075 tokens；另有 3 个本地技能已常驻休眠（省下 ~420 tokens），仍可随时输入 `/技能名` 手动唤起。」）
     - 3 张关键数字卡：
       1. **每轮常驻目录开销**：`~X tokens`（注明含 `<available_skills>` 框架，且仅 `modelInvocable` 计入）
       2. **按需正文与附带资源**：`~Y tokens / Z KB`（明确标注「平时不占上下文，触发时才加载」）
       3. **已常驻休眠 / 可随时省下**：`已省 ~A tokens` + 可管理常驻技能的潜在可省空间
     - 若存在「简介超 500 字会被截断」的技能，给出温和提示条（支持一键筛选查看）。
   - **筛选与搜索区**：
     - 搜索框（按技能名、用途摘要、目录/来源、标签搜索）
     - 状态筛选 Tab：`全部` / `常驻可休眠` / `已常驻休眠` / `只读(插件/内置)` / `超长截断` / `被遮蔽`
     - 来源筛选胶囊：`全部来源` / `工作区` / `用户全局` / `插件附带` / `官方内置`
     - 支持多选勾选本地可写技能 + 顶部批量「批量常驻休眠 / 批量恢复常驻」操作栏（含内联二次确认条，禁止 `window.confirm`）。
   - **技能卡片**：
     - 标题（`name`）+ 来源徽章 + 状态徽章（`常驻中` / `已休眠 · 可 /name 调用` / `插件附带 · 只读` / `内置只读` / `同名已被遮蔽`）+ 特点短标签（如 `带脚本`、`含参考文档`、`简介超 500 字截断`）
     - **双体积直观对比条/双指标**：清楚分列「每轮常驻 `~X tokens`」与「按需正文 `~Y tokens`（附带 N 个文件 / Z KB）」
     - **用途与特点摘要**：`purpose` + 触发提示 + 可展开抽屉查看：完整 `description`（超 500 字处标明截断点）、`SKILL.md` 章节大纲（`headings`）、文件路径与只读原因说明。
     - **卡片动作**：
       - 本地可写常驻技能：「常驻休眠」（附简短提示：仍可 `/name` 手动调用）
       - 本地可写已休眠技能：「恢复常驻」
       - 插件附带只读技能：「去插件管理停用」（双装切 Tab / 单装提示）
   - **离线预览台（`docs/ui-preview.html` + `scripts/dev.cjs`）**：
     - 零外网依赖，支持切换 4 种内置场景：`标准多来源场景（含插件/内置/超长截断/被遮蔽）`、`与轻装插件合体双 Tab 模式`、`未装姊妹插件导流模式`、`只读/冲突告警演示`，且用真实 `client.js` 渲染！

---

## 7. 验收门禁（指挥塔终审标准）

1. `npm run verify`：全仓 JS 语法检查 + `node --test test/*.test.js` 全量通过 + `package.json` `dsh.capabilities` 白名单校验通过 + 禁用模式扫描 0 命中（无 `@deepseek-ai/dsh-tools`、`window.confirm`、`eval(`、`new Function`、`innerHTML`、外网 URL 请求）。
2. `npm pack --dry-run`：仅包含 `package.json` `files` 白名单文件，体积精简干净。
3. `scripts/dev.cjs` 本地冒烟：`/`、`./client.js`、`/api/skill-slim/report` 均返回 `200` 且 UI 正常交互。
4. 独立文件边界检查：各并行轨道均零越界修改锁定骨架或对方文件，且未触碰 `~/.dsh`。

---

## 8. v0.3.0 修订（2026-12-25 补记）

> **修订背景**：本文档 §1、§2 初版写于 `v0.1.0`（基于 DSH `0.2.2-rc.5`），当时明确不含 `sessions:read` 且不提供一键安装姊妹插件。随着 `v0.3.0` 面向 DSH `0.3.0-rc.4` 落地「正交四事实触发画像」与「单装一键安装姊妹插件」，`package.json` 与后端实现已做出两项受控扩展，特此补记对齐唯一真相源（SSOT）。

1. **按需引入 `sessions:read` capability（严格白名单裁剪）**
   - **理由**：为支持用户按需点击「分析近 30 天触发」查看 `tool/call[name=skill]`、`tool/result` 结构化错误码（如 `SKILL_NOT_MODEL_INVOCABLE`）与 `user/message[source.kind=skill-invocation]` 元数据，避免盲目休眠高频技能，在 `package.json` 的 `dsh.capabilities` 中新增 `sessions:read`（完整白名单锁定为 `["fs:read", "fs:write", "network:ingress", "sessions:read"]`，并由 `scripts/verify.cjs` 与 `test/packaging.test.js` 强校验）。
   - **隐私与边界约束**：调用宿主 `sessionQuery.readSession(id)` 加载会话事件日志后，在 `lib/host.js` 中**立即按结构化白名单裁剪**，不检查、不保留、不回传任何消息 `content` 正文、会话 ID、工作目录或工具自由参数（并由单测通过“访问 `content` getter 即抛错”持续验证）。
2. **受控的一键安装姊妹插件（无新增 `network:egress` capability）**
   - **理由**：单装模式下，为了让新手无需手敲命令行即可配齐 `dsh-plugin-slim` 实现自动合体，允许经 `POST /api/skill-slim/install-sister` 调用宿主官方 `pluginManager.installBundle('dsh-plugin-slim')`。
   - **安全与边界约束**：
     - 仅在用户主动点击并完成**原位内联二次确认**后触发；
     - 后端**完全忽略请求体**，包名硬编码为 `'dsh-plugin-slim'`，不接受任意包名或参数，由宿主自身按其配置包源下载安装，本插件仍不直接发起外网请求、不引入 `network:egress`、不使用 `child_process`；
     - 常规体检、深度诊断与规则扫描仍严格 100% 本地离线完成；旧宿主无 `pluginManager.installBundle` 时自动退回复制安装命令。
