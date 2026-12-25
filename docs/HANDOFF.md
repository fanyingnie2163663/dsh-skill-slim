# 当前交接（HANDOFF）

> 本文件是 `dsh-skill-slim`（轻装 · 技能）的**最新交接入口**，用于接续 2026-12-20 在 `dsh-plugin-slim` 仓完成的路线拍板与 DSH 0.3 实测结论。
> **当前活路线图与嵌入协议 v1**：见 [docs/ROADMAP.md](./ROADMAP.md)（已落盘 M1 摸底结论、一步到位工作台 + 主题色区分与 M2–M5 里程碑）。
> 历史立项交接见 `docs/archive/CONTROL_TOWER_HANDOFF_2026-12-08.md`，原始规格见 `docs/HANDOFF_SPEC.md`（注意：原规格基于 DSH `0.2.2-rc.5`，DSH `0.3.x` 差异以本文件与 `docs/ROADMAP.md` 实测为准）。

最后更新：2026-12-25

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

## 2. 本仓现状（2026-12-25 v0.3.1 发布基线）

| 项 | 现状 |
|---|---|
| 单测门禁 | `npm run verify` exit 0：34 文件语法通过、15 发布文件禁用模式 0 命中、`dsh.capabilities` 严格白名单校验通过、**217 项单测（215 通过 / 0 失败 / 2 因 Windows 符号链接权限跳过）**；`git diff --check` exit 0 |
| 真机冒烟 | 单仓 `scripts/smoke-dsh.mjs`（**28/28**，含本机 `app.asar` 官方 `CATALOG_WRAPPER_TEMPLATE` 有序对齐比对）+ 双装 5 矩阵 `scripts/smoke-combo.mjs`（**5/5 矩阵、62/62 项全通过**）均在隔离 `$DSH_HOME` 下实测 DSH `0.3.0-rc.4` 通过；真实浏览器 760px 定高（`standard` 17 张 `MemoSkillCard` 单滚动区、搜索 140ms 防抖与清空立即同步、`merged` 顶栏单行对齐、`uninstalled` 推荐卡隐藏冷刷新持久化）实渲染验收通过（0 控制台报错） |
| 本轮加固（`v0.3.1` 已发布） | 已完成 P0 + P1 + P2 全面审查修复与三厂交叉只读审计（Kimi K3.1 Pro + MiniMax-M4 + Gemini）清零：P0 规格书 §1/§2/§8 与 README/`package.json` 文案/capability 白名单门禁统一对齐；P1 5 条写路由进程内 FIFO 串行队列 + 锁内强制重扫 + 回滚前外部编辑哈希保护与部分回滚失败不谎报冲突 + Windows `renameWithRetry` 4 次退避重试 + `usage?refresh=1` 并发复用与 5s 冷却 + `buildReport` single-flight 与解析缓存（`ino/ctimeMs`/15s TTL/写后清空）+ `buildUsage` 复用名单（5min TTL + epoch 防竞态）+ `install-sister` 锁等原 Promise 真正 settle + `copyCall` 保留 `event.tool`/`data.skillName` 与事件 `cutoff` 过滤 + 共享触发词正则收紧裸「当」+ 重合检测单四字词封堵/中文保底配额/L2 上限去重 + 497 字截断与换行句界保留 + 先拆句再折叠空白；P2 `pathKey` 统一（无循环依赖）、`sleep.unref`、`textMetaCache` 扫描后清理、冒烟比对 `app.asar` 官方模板、前端 140ms 搜索防抖 + 首帧同步清空 + `React.memo(SkillCard)` + `window.__skillSlimTestExports` 严格测试门控 |
| 打包清单 | `npm pack --dry-run` 精确 20 个文件（`0.3.1`，`assets/`、`scripts/`、`docs/`、`.npmrc` 与 `test/` 均不打入，README 截图通过 GitHub raw 链接引用） |
| Git 与远端 | 已发布 `dsh-skill-slim@0.3.1`（`origin/master` + tag `v0.3.1` + npm + GitHub Release），过程文档已归档至 `docs/archive/` |
| 已实现核心 | 双通道扫描、八档来源优先级、宿主 `excludedSkills` 排除归零、同名遮蔽链、三层重合检测、常驻大头与 497 字截断丢触发词、独立按需 30 天结构化触发统计（宿主日志加载后立即按白名单裁剪，不检查、不回传正文，含 `SKILL_NOT_MODEL_INVOCABLE` 休眠后尝试提醒）、官方规则静态引用（不回传原文）、真实路径指纹保护锁（fail-closed）、进程内串行写队列 + 手术式可逆休眠与快照撤销、合体协议 v1.1 + 对称单装一键安装 |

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

> 详细探针记录见姊妹仓：`F:\工作区\dsh-plugin-slim\docs\archive\给指挥塔的回执-DSH0.3技能枚举接口验证-2026-12-20.md`。

---

## 4. 尚未验证的盲区（开工前须知）

1. **真实 DSH 0.3 下带 `sourceGroup === 'plugin'` 技能的跨 Tab 弹 `PluginDetailDrawer` 未实装第三方插件样本**：隔离 `$DSH_HOME` 默认 web profile 的 9 条技能全为本地/内置/运行时技能（`pluginProvidedSkills = 0`）；跨 Tab `slimSwitchTab('plugins', { ownerPlugin })` 与打开 `PluginDetailDrawer` 已由两仓单测 + 离线预览台浏览器实测通过，M4 真机 Electron 窗口内可连同用户已装第三方插件（如 `superpowers-dsh`）一并目视核验。
2. **真实 DSH Desktop Electron 窗口目视验收与旧版脏缓存升级未做（M4 范围）**：M3-c 已在隔离 `$DSH_HOME` 的真实 DSH `0.3.0-rc.4` Web 宿主 + 浏览器中实测 `dsh-skill-slim:hide-sister-tab`、`plugin-slim:last-report:v1` 与 `plugin-slim:family-scan-mode:v1` 冷重载持久化，但尚未在真实 Electron 客户端窗口内做最终目视验收与旧版 `localStorage` 升级验收。

---

## 5. 分阶段推进清单（详细路线与嵌入协议见 `docs/ROADMAP.md`）

### 阶段 P0：收尾到 DSH 0.3 可发布 + 双插件合体
1. **Git 基线收敛**：✅ 已完成 v0.1.0 基线提交、历史文档归档、GitHub 建库并推送至 `origin/master`。
2. **适配 DSH 0.3 漂移（后端）**：✅ 已完成并通过 Track C 独立审计与 DSH `0.3.0-rc.4` 真机冒烟（9 条技能全齐、0 告警）。
3. **补齐安全与门禁（后端）**：✅ 已完成宿主身份门禁对齐与隔离 `$DSH_HOME` 冒烟脚本 `scripts/smoke-dsh.mjs`。
4. **M1 摸底与路线图落盘**：✅ 已完成 DSH `0.3.0-rc.4` 槽位与容器源码摸底，落盘 `docs/ROADMAP.md`（锁定 D1 暮山兰紫 × 叶与星芒、按 Skill 需求驱动单工作区、M3 跨仓授权）。
5. **M2 前端需求驱动升级与 0.3 适配**：✅ 已完成 MiniMax Track B 重构 + DeepSeek Track C 跨厂只读审计 + P1/P2 全量修完 + `test/client.test.js` 单测 + 真实浏览器 760px 定高 7 项实测，并已定稿 M3 家族切换器 **方案 A**（精致工具感 + Detent Snap 顿挫手感 + 可拖拽硬限位，参考稿保留 `docs/design-refs/switcher-ref.html` 与 `switcher-ref-card-A.png`）。
6. **M3-a 宿主壳合体改造（`dsh-plugin-slim`）**：✅ **已完成并经用户亲测拍板（2026-12-21）**。已在 `F:\工作区\dsh-plugin-slim\client.js` 与 `docs/ui-preview.html` 落地 `plugin-slim.tabs` 子槽位、方案 A 切换器（Detent 260ms 顿挫 + 拖拽 3px 硬限位 + 0px 零漂移锚定）、Split-Flap 实体机械四片翻牌与 30px 品牌徽章 3D 翻面、ViewNav 闸板平滑折叠、`slimSetTopActions` 单排动作接力、`slimHostRevision` 写联动、双模式扫描（`current`/`both`）与跨 Tab 打开 `PluginDetailDrawer`；通过 DeepSeek 两轮跨厂只读审计、579/579 单测与真实浏览器 760px 浅/深/窄屏全量实测（尚未 `git commit`）。
7. **M3-b `dsh-skill-slim` 协议 v1.1 适配 + 两仓补单测**：✅ **已完成终审（2026-12-21）**。`dsh-skill-slim` 已完成 MiniMax Track B 协议 v1.1 改造与预览台升级、DeepSeek Track C 独立只读跨厂审计（抓出 P1-1 写盘竞态与 6 项 P2，双仓协同修复并全量归零）、两仓合体单测补齐（`dsh-plugin-slim` 592/592、`dsh-skill-slim` 104 项 102 通过 / 0 失败 / 2 Windows 符号链接跳过）以及真实浏览器 760px 定高 7 项实测（含 `clean=1`、深色窄屏、单排接力、联合体检实测严格 1 次 report、v1 旧宿主回退）；过程单与回执已归档至两仓 `docs/archive/`（尚未 `git commit`）。
8. **M3-c 隔离真机 DSH 0.3 双装 5 矩阵实测**：✅ **已完成终审（2026-12-22）**。已由 `minimax/DeepSeek-Flash` 交付隔离双装矩阵脚本 `scripts/smoke-combo.mjs`（不打入 npm 包），实跑 DSH `0.3.0-rc.4` 隔离 `$DSH_HOME` **5/5 矩阵 62/62 检查全通过**；并在真实 DSH `0.3.0-rc.4` Web 宿主 + 真实浏览器中逐一通过全部 5 矩阵（0 控制台报错）：`only-skill`（独立侧栏+导流+隐藏持久化）、`only-plugin`（零合体 DOM 回退）、`plugin-then-skill`（单侧栏合体+方案 A 切换器+单排顶栏接力+真写盘休眠/宿主撤销+联合体检双端严格各 1 次请求+冷重载持久化）、`skill-then-plugin`（反向顺序零双侧栏收敛）、`unload-plugin`（在线 `dsh plugin remove dsh-plugin-slim` 3s 内免刷新热卸载自动恢复 `轻装 · 技能` 独立侧栏、零白屏）。
9. **M4 发布准备（✅ 已正式首发 2026-12-22）**：
   - **已发布**：提交 `bbc083a`、推送 `origin/master` + tag `v0.1.0`、添加 `dsh-plugin` 等 GitHub topics、npm 发布 `dsh-skill-slim@0.1.0`（精确 15 文件，83.9 kB，shasum `c4ccaa46100c67b577d41e57b0f7fd98f10b1230`）、创建 GitHub Release `v0.1.0`；`dsh-plugin-slim@0.5.0` 已同步发布（提交 `8a755d4`）；
   - **双市场收录状态**：
     - `awesome-dsh-plugin`：✅ **已合并收录（2026-12-23）**，PR #25608（https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/25608）→ `data/plugins/fanyingnie2163663__dsh-skill-slim.yml`；
     - dshopen（`polang233/dsh-plugin-index`）：✅ **已正式收录（2026-12-24）**，Issue #1247（https://github.com/polang233/dsh-plugin-index/issues/1247）已由维护者关闭完成，入库提交 `a4a8215`（已按 `0.2.0` 完成 `static-security` 审查；暂未配市场预览图，后续按需在 `assets/readme/` 补截图即可）。

### 阶段 P1（M5）：顺着 `plugin-slim` 思路做深（✅ 已完成并发布 `v0.2.0`，2026-12-24）
- **三层触发/描述重合检测**（`lib/overlap.js`）：触发短句碰撞 + 10 域双语指纹（含 CJK-ASCII 空格折叠与负向排除）+ 平滑 IDF 余弦相似度，保守去重可省 tokens，绝不自动勾选；
- **超长描述丢触发词与常驻大头体检**（`lib/diagnostics.js`）：Top 5 常驻占比 + 500 字截断后半段丢失触发词高危提示 + 420–500 字近限温和提醒；
- **同名遮蔽与跨作用域覆盖链**（`lib/diagnostics.js`）：按名称聚合 `winner` / `losers[]` 与基于 `fileSha256` 的三态内容比对；
- **前端按需折叠诊断面板 + 抽屉联动**（`client.js`）：0 异常严格零占位，支持子 Tab 键盘切换、单组聚焦筛选与抽屉跨技能对比；过程规格与回执已归档至 `docs/archive/`。
- **待用户后续统一目视验收**：真实 DSH Desktop Electron 客户端窗口内加载 `v0.2.0` 核验真实多技能重合与遮蔽链展示。

### 阶段 P2（v0.3.0 基础骨架一步到位）：✅ **已协同 `dsh-plugin-slim@0.5.1` 正式发布（2026-12-25）**
- **正交四事实触发画像**：独立按需端点 `GET /api/skill-slim/usage`（60s 缓存 + single-flight，零污染 `report` 热路径，抛错 `content` getter 实证不读聊天正文）+ 官方 `AGENTS.md`/`CLAUDE.md` 静态规则引用（`lib/rules.js`，绝不回传规则原文）+ 本机文件年龄防新技能误判 + 休眠后模型调用 `SKILL_NOT_MODEL_INVOCABLE` 强提醒与一键恢复 + 宿主 `excludedSkills` 准确归零；
- **本地技能保护锁（fail-closed）**：`lib/protection.js` 真实路径指纹存 `<dataRoot>/protected.json`，后端拦截休眠与冲突撤销（`409 PROTECTED_SKILL`），损坏或权限错 `503 PROTECTION_UNAVAILABLE` + 备份重置自救；
- **对称一键安装 + 存量补洞 + 成品门面**：复刻插件版硬编码 `dsh-plugin-slim` 一键安装（零新增 capability、错误脱敏、旧宿主回退复制）、补齐 `batch-toggle` 精确 `expectedHashes` 乐观锁与 `userInvocable: false` 诚实提示；拍齐 6 张脱敏 `assets/readme/*.png` 成品图并升级 `README.md`（补 `dshopen` 徽章与 Agent 安全契约）；
- **姊妹仓合体切换器协同升级（`dsh-plugin-slim@0.5.1`）**：响应 2026-12-25 真机深色目视反馈，在 `dsh-plugin-slim` 落地双行合体顶栏 + 方案 1 常驻慢速双色边缘流光切换器（绿×紫 `6.5s` 旋转描边、修复 `--ps-line` 缺失与深色明暗倒挂、体量升至 `42px`、`0px` 像素对齐），经 Track C 跨厂只读审查清零 4 P1 / 3 P2 及 760px 真实浏览器实测通过，并与 `dsh-skill-slim@0.3.0` 同步发版。

---

## 6. 跨仓参考资料（只读参考）

- 姊妹仓交接：`F:\工作区\dsh-plugin-slim\docs\HANDOFF.md`
- 姊妹仓架构：`F:\工作区\dsh-plugin-slim\docs\ARCHITECTURE.md`
- 宿主身份门禁参考：`F:\工作区\dsh-plugin-slim\lib\http.js`
- 隔离真机冒烟参考：`F:\工作区\dsh-plugin-slim\scripts\smoke-dsh.mjs`
- 旧仓核查回执：`F:\工作区\dsh-plugin-slim\docs\archive\给指挥塔的回执-Skill方向旧仓核查与路线修正-2026-12-20.md`
- DSH 0.3 技能接口实测回执：`F:\工作区\dsh-plugin-slim\docs\archive\给指挥塔的回执-DSH0.3技能枚举接口验证-2026-12-20.md`
