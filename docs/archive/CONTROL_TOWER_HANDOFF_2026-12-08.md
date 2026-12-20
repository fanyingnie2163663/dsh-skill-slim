# 轻装 · 技能 Skill Slim (`dsh-skill-slim`) 指挥塔会话交接文档

> **交接时间**：2026-12-08 22:42（Asia/Shanghai）  
> **原立项对话 ID**：`1e4545cb-d88f-431d-a5de-05092c34cd69`（工作区：`f:\工作区`）  
> **新工作区**：`f:\工作区\dsh-skill-slim`  
> **交接目的**：将已完成的本机 DSH 摸底、立项建库、唯一规格书与全自动 CLI 派活验证结果无损交接给 `dsh-skill-slim` 独立工作区中的新指挥塔会话。

---

## 1. 角色与协作模式

- **你的角色（指挥塔）**：负责架构与规格把关、CLI 派发任务单、文件写入边界审计、安全红线核验、验收门禁与放行决策；**不要替下游大包大揽重写业务实现**（除非用户明确要求由你收口）。
- **全自动双线并行 CLI 执行方（均已探针实测跑通）**：
  - **Track A：DeepSeek（`dsh headless` CLI）** — 负责后端引擎、双通道扫描、Frontmatter 安全改写/快照撤销、HTTP 围栏与全量单测。
  - **Track B：Kimi（`kimi` CLI `v2.8.1`）** — 负责 `client.js`（ES2020 `React.createElement` IIFE）、零外网离线预览台 `docs/ui-preview.html`、`scripts/dev.cjs` 与新手向 `README.md`。
- **唯一真相源规格书**：`docs/HANDOFF_SPEC.md`
- **已就绪的执行单**：
  - Track A：`docs/任务单1-TrackA-后端引擎与安全单测-DeepSeek执行单.md`
  - Track B：`docs/任务单1-TrackB-前端面板预览台与文档-Kimi执行单.md`

---

## 2. 已拍板的产品方向与关键摸底结论

1. **命名（已核实零撞名）**：npm 包名 `dsh-skill-slim`（npm 404 可用、`awesome-dsh-plugin` 0 撞名），中文「轻装 · 技能」，与姊妹插件 `f:\工作区\dsh-plugin-slim`（轻装 · 插件版）互补。
2. **第一版范围（已拍板方案 A）**：
   - **双体积纯静态盘点**：精确对齐官方 `@deepseek-ai/dsh-tool-skill`（DSH `0.2.2-rc.5` 源码实测）：
     - 每轮常驻开销：`<available_skills>` 中仅含 `modelInvocable === true` 条目，渲染为 `` - `<name>`: <description> ``，空白折叠且 `description` **最多 500 字符截断**（`whenToUse` 不进目录）；
     - 按需正文体积：`SKILL.md` 正文 + 同目录附带脚本/参考文档体积（平时不占上下文，触发时才加载）。
   - **静态用途与特点提取**：零 LLM 提取用途摘要、触发场景提示、来源归属、章节大纲与结构徽章（如超 500 字截断提示、带脚本、含参考文档、同名被遮蔽）。
   - **本地可写 Skill 原生免重启「常驻休眠 / 恢复」**：手术式改写 YAML frontmatter 的 `disable-model-invocation: true`（落盘快照 + 原子写 + 乐观锁 + 幂等撤销）。利用官方 `dsh-skill-filesystem` 的 `chokidar` 监听**免重启秒生效、每轮常驻开销归 0，且用户仍可在聊天中输入 `/技能名` 手动唤起**。
   - **只读 Skill 诚实标注**：插件附带（如 `superpowers-dsh`、`dsh-frontend-design`、`dsh-claude-design`，其 Provider 不读 `disable-model-invocation`）与内置/运行时技能（如 `dsh-skill-office`、`dsh-doc`）标为只读，绝不伪造假开关，插件附带的引导至 `dsh-plugin-slim` 休眠对应插件。
   - **姊妹插件共用入口协议 v1（`plugin-slim.tabs`）**：
     - 当新版 `dsh-plugin-slim` 声明 `children: { 'plugin-slim.tabs': { kind: 'list', scope: 'root' } }` 时，`dsh-skill-slim` 通过 `ctx.slots.inject('plugin-slim.tabs', ...)` 无缝合体为「轻装」主面板的「技能」Tab，并自动撤除自身独立侧栏入口；
     - 未装或遇旧版 `dsh-plugin-slim`（`<= 0.1.8`）时，安全挂载独立侧栏入口 `id: 'skill-slim'`（绝不覆盖 `plugin-slim`），顶栏带可隐藏的低调「插件 · 姊妹版」占位 Tab，提供按当前 profile 拼接的安装命令一键复制 + 可选 `ctx.pluginNavigation?.openList()` 跳转。
3. **不可妥协红线**：
   - **0 Agent 工具**（严禁 `@deepseek-ai/dsh-tools`、`@deepseek-ai/schemastery`、`zod`、`typert`）；
   - **不读会话正文**（`capabilities` 严格不含 `sessions:read`，不做伪吃灰统计）；
   - **绝不联网、绝不代执行外部安装命令**；
   - **严禁改动 `~/.dsh` 或工作区其他仓库**（`f:\工作区\dsh-plugin-slim` 仅只读参考，除非用户后续明确立项升级它支持 `plugin-slim.tabs`）。

---

## 3. 仓库当前精确状态

- **锁定骨架与基线提交已就位**（`git status` 干净）：
  - `package.json`、`pnpm-lock.yaml`（仅 `yaml@2.9.1`，24 行）、`cordis.patch.yml`、`icon.svg`、`LICENSE`、`.gitignore`、`AGENTS.md`、`jsconfig.json`、`lib/footprint.js`（已自测通过）
  - `docs/HANDOFF_SPEC.md`、`docs/任务单1-TrackA-...md`、`docs/任务单1-TrackB-...md`、`docs/CONTROL_TOWER_HANDOFF_2026-12-08.md`
- **尚未派发下游编码**：Track A 与 Track B 的业务代码文件均未创建，可直接进入并行派发阶段。

---

## 4. 本机环境与已验证 CLI 派活速记（Windows PowerShell 5.1）

- **Shell 约束**：Windows PowerShell 5.1，使用 `;` 拼接命令，不要用 `&&` / `||`。
- **Git 路径**（不在默认 PATH 中）：`C:\Program Files\Git\cmd\git.exe`
- **DSH 官方安装**：`F:\DSH_offical`（`@deepseek-ai/dsh-desktop-runtime@0.2.2-rc.5`），CLI 入口 `F:\DSH_offical\resources\runtime\cli\bin\dsh.cmd`。
- **Track A（DeepSeek / `dsh headless`）已验证调用方式**：
  - `dsh-headless` 禁用了交互式 `credentials` 存储，仅认启动环境变量 `DEEPSEEK_API_KEY`。用户已通过 `setx` 写入 Windows 用户环境变量。
  - 拉起时在子进程安全透传（**绝不打印 Key**）：
    ```powershell
    Set-Location 'f:\工作区\dsh-skill-slim'
    $k = [System.Environment]::GetEnvironmentVariable('DEEPSEEK_API_KEY', 'User')
    if (-not $k) { $k = [System.Environment]::GetEnvironmentVariable('DEEPSEEK_API_KEY', 'Machine') }
    $env:DEEPSEEK_API_KEY = $k
    & 'F:\DSH_offical\resources\runtime\cli\bin\dsh.cmd' --profile headless --permission-mode workspace-write --approval-policy never --add-dir 'f:\工作区\dsh-plugin-slim' "请完整阅读 docs/HANDOFF_SPEC.md 与 docs/任务单1-TrackA-后端引擎与安全单测-DeepSeek执行单.md，严格遵守文件写入白名单完成 Track A 全部开发、自测与交付回执。绝对不要修改任何锁定骨架或 Track B 文件，绝对不要改动 ~/.dsh 或 dsh-plugin-slim。"
    ```
    *(注意：如需严格限制不写 `dsh-plugin-slim`，不要给它 `--add-dir` 可写授权；仅在 workspace 根 `f:\工作区\dsh-skill-slim` 内运行即可！)*
- **Track B（Kimi / `kimi` CLI `v2.8.1`）已验证调用方式**：
  - `kimi` 在默认 PATH（`C:\Users\Administrator\.kimi-code\bin\kimi.exe`），登录态已就绪。
  - **关键注意事项**（源自实测 + `nagi-studio/skills` `clis.md`）：`kimi -p` 无只读模式且全自动执行；派活完成后必须立刻跑 `git status` 与 `git diff` 检查是否有任何越界修改，越界直接用 `git checkout -- <file>` 撤回并反馈。
  - 拉起命令：
    ```powershell
    Set-Location 'f:\工作区\dsh-skill-slim'
    kimi -p "请完整阅读 docs/HANDOFF_SPEC.md 与 docs/任务单1-TrackB-前端面板预览台与文档-Kimi执行单.md，严格遵守文件写入白名单完成 Track B 全部开发、语法检查、dev 冒烟与交付回执。绝对不要修改任何锁定骨架、lib/*、test/*、scripts/verify.cjs 或仓库外文件。" --output-format text
    ```
  - 提示：`kimi` 和 `dsh.cmd` 会把诊断/版本号打到 stderr，PowerShell 加 `2>&1` 可能触发 `NativeCommandError`（非真正失败），建议 stdout/stderr 分开重定向到临时日志文件或在后台任务中观察实际产物与退出码。

---

## 5. 新指挥塔接手后的第一步动作

1. 向用户确认可以立即开始并行派发 Track A（`dsh headless`）与 Track B（`kimi`）（两个后台任务同时跑，文件边界零重叠）。
2. 两边完成后执行**指挥塔首轮联合终审**：
   - 用 `C:\Program Files\Git\cmd\git.exe status --short` 与 `git diff` 逐一核验双方文件写入边界，确保锁定骨架 0 改动、双方 0 越界；
   - 通读核心实现与双方交付回执，核查安全红线与 API 契约一致性（字段名、错误码、`plugin-slim.tabs` 协议）；
   - 跑通门禁：`npm run verify`、`npm pack --dry-run`、冒烟 `scripts/dev.cjs`（`/`、`/client.js`、`/api/skill-slim/report` 均 `200`）。
3. 首轮验收通过并收敛完返工项后，再与用户确认后续两步：
   - 在隔离临时 `DSH_HOME` 中跑真实 DSH 端到端冒烟（不碰真实 `~/.dsh`）；
   - 为姊妹插件 `dsh-plugin-slim` 补一个轻量升级（在 `main[key='plugin-slim']` 声明 `children: { 'plugin-slim.tabs': { kind: 'list', scope: 'root' } }` 与低调占位 Tab），实现双插件真机合体。
