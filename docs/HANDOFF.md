# 当前交接（HANDOFF）

> 本文件是 `dsh-skill-slim`（轻装 · 技能）的**最新交接入口**，用于接续 2026-12-20 在 `dsh-plugin-slim` 仓完成的路线拍板与 DSH 0.3 实测结论。
> 历史立项交接见 `docs/archive/CONTROL_TOWER_HANDOFF_2026-12-08.md`，原始规格见 `docs/HANDOFF_SPEC.md`（注意：原规格基于 DSH `0.2.2-rc.5`，DSH `0.3.x` 差异以下文实测为准）。

最后更新：2026-12-20

---

## 1. 已拍板的产品路线

- **载体路线（已拍板：路线一）**：重启独立包 `dsh-skill-slim`（姊妹插件），不物理并入 `dsh-plugin-slim`；通过 `plugin-slim.tabs` 槽位与 `dsh-plugin-slim` 自动合体为「插件 / 技能」双 Tab，未装插件版或遇旧版时自动退回独立侧栏入口。
- **产品定位与思路**：顺着 `dsh-plugin-slim` 的核心打法继续往 Skill 方向做深——**0 Agent 工具 + 透明体积账本 + 重合/超长/遮蔽诊断 + 无损一键休眠与撤销**。
- **不可妥协红线**：
  - 0 Agent 工具（绝不注册 tools）；
  - 宽兼容与防御式探测，缺服务不阻断 DSH 启动；
  - 零构建（后端纯 ESM，前端 `client.js` 为 ES2020 `React.createElement` IIFE）；
  - 数据诚实（只读来源绝不伪造假开关；未来做频次统计时取不到就标 `unknown`）；
  - 严禁触碰真实 `~/.dsh`，真机验证一律走隔离 `$DSH_HOME`。

---

## 2. 本仓现状（2026-12-20 只读核查基线）

| 项 | 现状 |
|---|---|
| 单测门禁 | `node scripts/verify.cjs` exit 0：91 项单测（89 通过 / 0 失败 / 2 因 Windows 符号链接权限跳过），禁用模式 0 命中 |
| 真机冒烟 | `node scripts/smoke-dsh.mjs --dsh "F:\DSH_offical\resources\runtime\cli\bin\dsh.cmd" --require-dsh` exit 0：隔离 `$DSH_HOME` 下 DSH `0.3.0-rc.4` **27/27 项全通过**（首次即 `complete=true`、9 条技能全齐、0 告警、休眠/3s 热更新复核/409 冲突/逐字节撤销全通） |
| 宿主契约 | 后端已完成 DSH `0.3.0-rc.4` 适配（`ctx.inject(['skills'])` / `agentPresets.acquireScope` 租约释放 / `SkillSummary.invocation` / `complete: false` 短退避重试 / 写路由 `auth: 'required'` + `403 HOST_IDENTITY_UNVERIFIED` 宿主身份门禁） |
| 打包清单 | `npm pack --dry-run` 精确 15 个文件（72.3 kB，`scripts/smoke-dsh.mjs` 不打入） |
| Git 与远端 | 已推送 `origin/master`（`https://github.com/fanyingnie2163663/dsh-skill-slim`），历史任务单与回执均已归档至 `docs/archive/` |
| 已实现核心 | 双通道扫描、八档来源优先级、同名遮蔽、只读标注、双体积账（常驻目录 vs 按需正文）、手术式改写 `disable-model-invocation`（保留 BOM/换行/权限 + 原子写 + 哈希乐观锁 + 快照撤销）、合体 + 独立双模式前端 |

---

## 3. DSH `0.3.0-rc.4` 技能接口实测结论（2026-12-20 已验证）

已在隔离 `$DSH_HOME` 的 DSH `0.3.0-rc.4` 环境下通过临时探针实测跑通「枚举 → 读 path → 写 frontmatter 休眠 → 再枚举生效 → 恢复原文」完整闭环：

- **推荐接口（常驻账本）**：`inject = ['skills']` 后调用 `ctx.skills.snapshot({ scope, cwd })` / `ctx.skills.list({ scope, cwd })` / `ctx.skills.get(name, { scope, cwd })`。
  - 返回 `SkillSummary` 含：`name` / `description` / `whenToUse?` / `path?` / `invocation { modelInvocable, userInvocable }` / `source` / `provider` / `resourceBase?`。
- **关键坑（适配 0.3 必须处理）**：
  1. **必须传 `scope`**：default web profile 顶层 `skill-filesystem` 默认 `disabled: true`，文件系统提供方挂在 agent preset scope 下。无 `scope` 只能看到 bundled/runtime 技能，看不到 `user-dsh` / `custom`。实测可用 `ctx.get('agentPresets').acquireScope(undefined).key` 拿 `scope`（有 live Agent 时也可直接传 `scope: agent`）。
  2. **首次 `snapshot` 可能 `complete: false`**：刚起服时可能只返回 2 条 bundled，约 2s 后重试才返回 `complete: true`（9 条）。后端与 UI 需尊重 `complete` 字段并支持重试/提示，不能把不完整结果当最终快照。
  3. **必须用 `inject = ['skills']` 拿 `ctx.skills`**：实测 `ctx.get('skills') !== ctx.skills`，不要用 `ctx.get('skills')` 代替（注意同时评估缺 `skills` 服务时的宽兼容降级策略）。
  4. **写 frontmatter 生效延迟**：向可写 `SKILL.md` 写入 `disable-model-invocation: true` 后约 2.5s 在 `snapshot` 中变为 `modelInvocable: false`，恢复原文后约 2.5s 恢复 `true`。
  5. **bundled / runtime 技能无 `path`**：如 `computer-use`（0.3 rc.3 起运行时注册）、`office`、`official-plugins` 等没有 `path`，必须诚实标为只读、不可休眠。
  6. **`sessionSkillCatalog.list({ sessionId })` 仅返回 `isUserInvocable`**：会漏掉 `official-plugins`、`personalized-pages` 等仅模型可见技能，不能替代 `ctx.skills` 做常驻账本。

> 详细探针记录见姊妹仓：`F:\工作区\dsh-plugin-slim\docs\给指挥塔的回执-DSH0.3技能枚举接口验证-2026-12-20.md`。

---

## 4. 尚未验证的盲区（开工前须知）

1. **前端 UI 适配尚未开工**：`client.js` 尚未适配 `host.registryComplete === false` 提示/温和重试及 `HOST_IDENTITY_UNVERIFIED` / `UNAUTHORIZED` / `HOST_AUTH_UNAVAILABLE` 新错误码文案。
2. **SlotRegistry 合体槽位未在 0.3 实测**：`children: { 'plugin-slim.tabs': { kind: 'list', scope: 'root' } }` 及 `ctx.slots.inject('plugin-slim.tabs', ...)` 在 DSH `0.3.0-rc.4` 的真实行为尚未验证。
3. **真实 Electron 窗口渲染验收未做**：目前后端真机冒烟已通过，但 `client.js` 尚未在真实 DSH Electron 固定视口容器下目视验收。

---

## 5. 分阶段推进清单（给新会话的起点）

### 阶段 P0：把旧仓收尾到 DSH 0.3 可发布（先独立可用）
1. **Git 基线收敛**：✅ 已完成 v0.1.0 基线提交、历史文档归档、GitHub 建库并推送至 `origin/master`。
2. **适配 DSH 0.3 漂移（后端）**：✅ 已完成并通过 Track C 独立审计与 DSH `0.3.0-rc.4` 真机冒烟（9 条技能全齐、0 告警）。
3. **补齐安全与门禁（后端）**：✅ 已完成宿主身份门禁对齐（`peer` / `admit` / `requestRejection` / `auth: 'required'` / `HOST_IDENTITY_UNVERIFIED`）与隔离 `$DSH_HOME` 冒烟脚本 `scripts/smoke-dsh.mjs`。
4. **前端 0.3 适配（Track B）**：待派发 MiniMax（`client.js` 处理 `registryComplete: false` 与新门禁错误码文案，更新离线预览台）。
5. **验证 0.3 槽位合体**：在隔离 DSH 0.3 上用最小验证确认 SlotRegistry `children` / `plugin-slim.tabs` 机制是否仍有效（确认后再去 `dsh-plugin-slim` 开工加槽位声明）。
6. **发布准备**：对齐 `peerDependencies` / `engines.dsh`（`>=0.3.0-rc.1 <0.4.0`）、本地真机 UI 目视验收、发 npm 并提 dshopen 收录。

### 阶段 P1：顺着 `plugin-slim` 思路做深（体检与诊断）
- **触发/描述重合检测**（对标 `plugin-slim` 的 `overlap.js`）：检测不同 Skill 的 `description` / `whenToUse` 高度相似、容易互相抢触发或重复占坑的情况；
- **超长描述与常驻大头体检**：高亮超过 500 字符截断或占用常驻上下文比例最高的 Skill；
- **同名遮蔽与跨作用域诊断**：更清晰地展示用户级 / 项目级 / 插件内置 / 运行时之间的覆盖关系。

### 阶段 P2：吃灰闭环（视 DSH 0.3 会话/调用日志能力而定）
- 若宿主提供可验证的技能触发记录，再引入 30 天触发频次统计（对标 `usage.js`）；取不到时严格标 `unknown`，绝不造假数据。

---

## 6. 跨仓参考资料（只读参考）

- 姊妹仓交接：`F:\工作区\dsh-plugin-slim\docs\HANDOFF.md`
- 姊妹仓架构：`F:\工作区\dsh-plugin-slim\docs\ARCHITECTURE.md`
- 宿主身份门禁参考：`F:\工作区\dsh-plugin-slim\lib\http.js`
- 隔离真机冒烟参考：`F:\工作区\dsh-plugin-slim\scripts\smoke-dsh.mjs`
- 旧仓核查回执：`F:\工作区\dsh-plugin-slim\docs\给指挥塔的回执-Skill方向旧仓核查与路线修正-2026-12-20.md`
- DSH 0.3 技能接口实测回执：`F:\工作区\dsh-plugin-slim\docs\给指挥塔的回执-DSH0.3技能枚举接口验证-2026-12-20.md`
