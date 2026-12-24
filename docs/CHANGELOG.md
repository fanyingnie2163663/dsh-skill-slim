# 更新日志（CHANGELOG）

> 每次发版在顶部追加一段。
> 放在 `docs/` 而不是仓库根目录，是为了不影响 npm 打包精确文件白名单门禁。

## 0.3.0 — 2026-12-25

P2 基础骨架一步到位升级（与姊妹插件 `dsh-plugin-slim@0.5.1` 合体切换器边缘流光升级协同发版）：正交四事实触发画像（独立按需 30 天可观测触发记录 + 官方规则静态引用 + 本地技能保护锁 + 宿主排除识别）、对称单装一键安装姊妹插件、存量漏洞补齐、全仓隐私/权限口径迁移与 6 张成品高清截图门面。

**后端基础骨架升级（新增 `lib/usage.js`、`lib/rules.js`、`lib/protection.js`）**

- **正交四事实与独立用量管道（`GET /api/skill-slim/usage`）**：用量统计与 `GET /api/skill-slim/report` 热路径彻底解耦（60s 短 TTL 缓存 + 非 refresh 并发 single-flight，`?refresh=1` 独立重扫）；`report`、写操作与双插件合体联合体检仍保持纯静态秒开。
- **可证隐私围栏（不读聊天正文）**：新增 `sessions:read` 声明型权限；`lib/host.js` 与 `lib/usage.js` 严格仅提取白名单结构化元数据（`tool/call[name=skill]`、`tool/ptc-dispatch` 按 `subCallId` 去重、`tool/result` 结构化 `error.code === 'SKILL_NOT_MODEL_INVOCABLE'` 关联、`user/message[source.kind=skill-invocation]`），单会话超上限取尾部最新并用 `sessionIndex` 隔离跨会话 `callId`；覆盖不足/截断/无时间事件严格降级 `partial`/`unknown`，异常 reason 全脱敏；单测用**抛错 `content` getter** 实证零正文读取。
- **官方规则静态引用（`lib/rules.js`）**：按 `@deepseek-ai/dsh-agent-instructions` 官方发现链扫描全局（`~/.dsh`、`~/.agents`）与当前工作区的 `AGENTS.md` / `CLAUDE.md` / `*.local.md`（文件级归一化缓存 + 二分行号、严格路径/斜杠边界防 `.bak` 与子串误报、过滤短词噪声），仅返回脱敏 `displayPath:line`，**绝不回传规则原文**。
- **本地技能保护锁（`lib/protection.js` + `POST /api/skill-slim/protect` / `protect-reset`）**：以规范化真实路径 SHA-256 指纹为跨项目主键存 `<dataRoot>/protected.json`（原子写 + 进程内串行队列）；单条/批量休眠与退回休眠的撤销（经 `parseSkillDocument` 精确解析 frontmatter，防引号/缩进/正文绕过）全链路后端强制拦截（`409 PROTECTED_SKILL`）；名单损坏或权限异常 fail-closed 返回 `503 PROTECTION_UNAVAILABLE`，支持备份取证后显式确认重置自救；恢复常驻始终放行。
- **宿主 `excludedSkills` 与本机文件年龄**：从 live loader 读取 `tool-skill` 的 `excludedSkills`（标 `status: 'excluded'` 且常驻开销、常驻计数与目录框架开销严格归零）；本地磁盘技能补充 `ageDays` / `createdAt` / `modifiedAt` 防止新技能被误判无触发。
- **对称单装一键安装（`POST /api/skill-slim/install-sister`）与存量补洞**：复刻 `dsh-plugin-slim@0.5.0` 成熟范式——忽略请求体、硬编码 `dsh-plugin-slim`、实例级并发锁（含超时释放）、严格脱敏错误（含 UNC / 正斜杠 / `npm ERR!`）、装后经 `detectSisterPlugin` 复核诚实回报；补齐 `batch-toggle` 精确覆盖的 `expectedHashes` 乐观锁与 `userInvocable === false` 诚实休眠提示。

**前端克制工作台与成品门面**

- **760px 定高防挤爆与翻牌加载体验**：Hero 保持 3 张双体积数字卡，加载态升级为同源 Split-Flap 机械翻牌加载板（阶段词翻动 + 3 组 KPI 翻牌占位 + 列表轻量骨架），数据就绪后 KPI 机械翻牌落定并归于干净静止态（含 `.ss-sr-only` 无障碍与 `prefers-reduced-motion: reduce` 静态降级），主区短促柔入场消除加载跳变；独立态顶栏与合体态 Hero 顶行均实时显示 `package.json` 版本号（绝不硬编码）；新增官方 Skill 专属徽章（`官方内置` / `官方插件`，覆 `bundled` / `app.asar` / `@deepseek-ai/*`）与结构化一句话「触发情景」说明（卡片一行 + 抽屉首段）；底部单行按需「触发统计状态条」（不污染合体顶栏 `slimSetTopActions`）；卡片仅增 1 行紧凑证据条 + 小锁按钮；已休眠且 `modelNotInvocableFailed > 0` 高亮提醒并直达「恢复常驻」；详情抽屉新增可折叠「触发记录与规则引用」与易读本地时间格式；单装推荐卡支持原位内联二次确认一键安装并回退复制命令；同步 `busyRef` 互斥防双击/安装并发，修复 `EXTRA_STYLE` 数组拼接逗号导致 4 条 CSS 规则失效的隐蔽缺陷。
- **离线预览台与成品门面**：`scripts/dev.cjs` 与 `docs/ui-preview.html` 同步升级全部 8 条 Mock 路由、64 位合成哈希、`version: '0.3.0'`、官方内置/官方插件样例、`triggerScenario`、`loading` 翻牌加载场景与「重播加载翻牌」一键重播（兼容 `http://` 与 `file://`），并修复预览台微型 React 的 `--*` CSS 变量写入；新增 6 张高清成品截图（`assets/readme/*.png`），升级 `README.md`（补齐 `dshopen` 实时徽章、浅/深色自动切换组图与「给你的 Agent 看：技术评估与安全契约」）。

**验证基线**

- `npm run verify` 全绿：34 文件语法通过、15 发布文件禁用模式 0 命中、**185 项单测（183 通过 / 0 失败 / 2 Windows 符号链接跳过）**。
- 双 Pro 跨厂只读交叉审计（Kimi K3.1 Pro + MiniMax-M4）及任务单 10 跨厂只读审计（`research` 审计官）抓出的全部 P0/P1/P2 已全部修复清零并补齐回归单测。
- 隔离 `$DSH_HOME` 下 DSH `0.3.0-rc.4` 单装冒烟（27/27）与双装 5 矩阵冒烟（5/5 矩阵、62/62 检查）全通过；`npm pack` 精确 20 个文件（新增 `lib/usage.js`、`lib/rules.js`、`lib/protection.js`）。
- 760px 真实浏览器全场景（`standard` / `loading` / `replay=1` / `uninstalled` / `protection-corrupt` / `usage-unknown` / `clean` / `merged`）实渲染验收通过，0 控制台报错。
- 已知待后续补验：用户已在真实 DSH Desktop 窗口验收合体顶栏与 `v0.3.0`；`dsh-plugin-slim@0.5.1` 新增常驻慢速边缘流光切换器已在 760px 真实浏览器深/浅/窄屏实测通过，待用户升级正式版后在真实 Electron 窗口内最终目视复核 DPI 与流光观感。

## 0.2.0 — 2026-12-24

M5（P1）Skill 重合检测与深度体检升级（完全向后兼容既有 `/api/skill-slim/report` 字段与跨插件合体协议 v1.1，仍保持 0 Agent 工具、不读会话正文、零新增依赖）。

**后端深度体检引擎（纯静态、零 I/O）**

- **三层触发 / 描述重合检测（`lib/overlap.js`）**：仅对有效常驻技能（`resident` / `readonly`）基于每轮注入目录的 `catalogDescription` + `whenToUse` + 非兜底触发提示做静态分析——Layer 1 触发短句碰撞、Layer 2 10 个高频 Skill 能力域指纹（含中英双语、CJK-ASCII 空格折叠与负向排除防误杀）、Layer 3 平滑 IDF 加权余弦相似度；硬上限超限时诚实标 `overlapTruncated: true`，全局可省 tokens 按 `skill.id` 保守去重。
- **常驻大头与 500 字截断丢触发词体检（`lib/diagnostics.js`）**：统计 Top 5 常驻大头与占比；静态核查超 500 字简介被截断的后半段是否包含触发条件短语（`triggerLost` + `lostTriggerClauses`）；温和提醒 420–500 字接近截断线的技能。
- **同名遮蔽与跨作用域覆盖链（`lib/diagnostics.js`）**：按名称聚合 `winner` 与 `losers[]`，对比 `fileSha256` 给出三态内容比对（`true` 一致 / `false` 不同 / `null` 无法比对）与白话优先级解释。

**前端单工作区按需诊断面板**

- **按需浮现、0 异常零占位**：正常常驻但无异常的工作区不渲染诊断区；有异常时默认折叠在 Hero 与工具条之间，不挤压 760px 首屏，支持展开切换「触发/描述重合」「常驻大头与截断」「同名遮蔽链」三子 Tab（含键盘方向键导航）。
- **防误杀交互**：全程绝不自动勾选任何技能；重合卡片展示共享特征、`何时建议都保留`、只读锚点 vs 本地可写角色，支持「在下方只看本组技能」聚焦筛选（组消失后自动清理不静默复活）。
- **卡片与抽屉联动**：按需新增「描述重合」状态筛选 Tab、卡片警示微标、详情抽屉内「对比同组技能」一键切换、遮蔽链详情与截断丢触发词高亮警示；离线预览台同步升级 `standard` 与 `clean`（有常驻但 0 异常）场景。

**验证基线**

- `npm run verify` 全绿：28 文件语法通过、12 发布文件禁用模式 0 命中、**137 项单测（135 通过 / 0 失败 / 2 Windows 符号链接跳过）**。
- 跨厂独立只读审计（Track C-A 后端 + Track C-B DeepSeek 前端）发现的全部 4 项 P1 与 6 项 P2 已全部修复归零。
- 真实浏览器 760px 定高视口（浅宽 / 深窄 / `clean` 零占位 / `merged` 合体态）实渲染验收通过，0 控制台报错。
- 隔离 `$DSH_HOME` 下 DSH `0.3.0-rc.4` 单装冒烟（27/27）与双装 5 矩阵冒烟（5/5 矩阵、62/62 检查）全通过；`npm pack` 精确 17 个文件（新增 `lib/overlap.js` 与 `lib/diagnostics.js`）。
- 已知待后续补验：尚未在真实 DSH Desktop Electron 桌面窗口内加载 `0.2.0` 做最终目视验收。

## 0.1.0 — 2026-12-22

首次发布。

**核心能力**

- 0 Agent 工具、不读会话正文、不联网：面板只访问 DSH 同源接口，不加载 CDN、外链字体或远程脚本。
- 双通道扫描 + 八档来源优先级 + 同名遮蔽；只读来源如实标注，不提供假的本地开关。
- 双体积账本：每轮常驻目录开销 vs 按需正文/资源；读不到正文时标「未测得」，不把未知当成 0。
- 手术式 frontmatter 休眠/恢复：只改写 `disable-model-invocation`，保留 BOM/换行/权限，原子写 + 哈希乐观锁 + 最多 20 份快照撤销。

**界面与 DSH 0.3 适配**

- D1 暮山兰紫主题、需求驱动单工作区、右侧详情抽屉、760px 定高防坍缩。
- 适配 DSH `0.3.0-rc.4`：`ctx.skills` + `agentPresets` scope、`complete: false` 自动重试、宿主身份门禁（`auth: 'required'` / `403 HOST_IDENTITY_UNVERIFIED`）。

**跨插件合体（协议 v1.1）与单装推荐卡**

- 与 `dsh-plugin-slim@0.5.0+` 自动合体为侧栏唯一的「轻装」：单排顶栏动作接力、双模式扫描、写操作联动刷新、跨 Tab 定位插件详情抽屉。
- 未装插件版或遇到不支持合体的旧版时，保持清爽单装顶栏，仅在内容区展示可关闭、可恢复的轻量推荐卡（沿用 `dsh-skill-slim:hide-sister-tab` 键）；合体后自动消失。

**验证基线**

- `npm run verify` 全量单测通过。
- 隔离 `$DSH_HOME` 下 DSH `0.3.0-rc.4` 单装与双装 5 矩阵冒烟通过。
- `npm pack` 精确 15 个文件。
