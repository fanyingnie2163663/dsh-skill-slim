<p align="center">
  <img src="https://raw.githubusercontent.com/fanyingnie2163663/dsh-skill-slim/master/assets/logo.svg" width="88" height="88" alt="轻装 · 技能 Skill Slim">
</p>

<h1 align="center">轻装 · 技能（Skill Slim）</h1>

<p align="center">
  <b>技能装了一堆，每轮都在悄悄吃上下文？把「每轮常驻」和「按需加载」两笔账分开算清，一键常驻休眠，随时反悔。</b>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-skill-slim"><img src="https://img.shields.io/npm/v/dsh-skill-slim?color=9340ad&label=npm" alt="npm version"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-9340ad" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20-9340ad" alt="Node >= 20">
  <img src="https://img.shields.io/badge/DSH-0.1.5%2B%20~%200.4.x-9340ad" alt="DSH 0.1.5+ ~ 0.4.x">
  <img src="https://img.shields.io/badge/Agent%20tools-0-9340ad" alt="0 Agent tools">
  <a href="https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/fanyingnie2163663__dsh-skill-slim.yml"><img src="https://img.shields.io/badge/awesome--dsh--plugin-listed-9340ad" alt="awesome-dsh-plugin · 已收录"></a>
  <a href="https://dshopen.org/zh/plugins/dsh-skill-slim/"><img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fdshopen.polang.workers.dev%2Fbadge%2Fdsh-skill-slim.json" alt="dshopen 开放插件市场 · 已收录"></a>
  <a href="https://github.com/fanyingnie2163663/dsh-skill-slim"><img src="https://img.shields.io/github/stars/fanyingnie2163663/dsh-skill-slim?style=flat&color=9340ad" alt="GitHub stars"></a>
  <a href="https://github.com/fanyingnie2163663/dsh-skill-slim/issues"><img src="https://img.shields.io/github/issues/fanyingnie2163663/dsh-skill-slim?style=flat&color=9340ad&label=issues" alt="GitHub issues"></a>
</p>

<p align="center">
  <a href="https://github.com/fanyingnie2163663/dsh-skill-slim">
    <img src="https://raw.githubusercontent.com/fanyingnie2163663/dsh-skill-slim/master/assets/star-badge.svg" width="284" height="42" alt="求个 Star · 喜欢轻装技能？欢迎点亮">
  </a>
</p>

<p align="center">
  已收录于 <a href="https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/fanyingnie2163663__dsh-skill-slim.yml">awesome-dsh-plugin</a>（<a href="https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/25608">PR #25608</a>）
  与 <a href="https://dshopen.org/zh/plugins/dsh-skill-slim/">dshopen 开放插件市场</a>（已审查收录）
</p>

<p align="center">
  <a href="#10-秒看懂怎么用">10 秒看懂</a> ·
  <a href="#怕搞坏先吃-3-颗定心丸">3 颗定心丸</a> ·
  <a href="#v030-新特性正交四事实触发画像">v0.3.0 新特性</a> ·
  <a href="#双体积账本怎么算">双体积账本</a> ·
  <a href="#深度体检重合截断与遮蔽链">深度体检</a> ·
  <a href="#保护锁与可逆休眠">保护锁与休眠</a> ·
  <a href="#与轻装--插件自动合体">双插件合体</a> ·
  <a href="#权限隐私与联网口径">权限与隐私</a> ·
  <a href="#安装">安装</a> ·
  <a href="#面板使用">面板使用</a> ·
  <a href="#离线交互预览台">离线预览</a> ·
  <a href="#验证口径">验证口径</a> ·
  <a href="#给你的-agent-看技术评估与安全契约">给 Agent 看的安全契约</a>
</p>

---

面向 DeepSeek Harness（DSH）的技能双体积体检面板：看清每个 Skill 每轮常驻的目录开销、按需加载的正文与附带资源，并了解它的用途、来源、触发证据和结构。本地可写技能可一键「常驻休眠」，无需重启，仍可随时用 `/技能名` 手动唤起，也可随时恢复或撤销。

- **0 Agent 工具**：绝不注册任何模型工具，不给模型每轮上下文增加任何工具定义。
- **不检查、不回传聊天正文**：仅在你按需点击分析时调用宿主会话日志接口，加载后立即按白名单裁剪出结构化触发元数据，不检查、不回传任何消息 `content` 正文（单测可证）。
- **常规体检不联网**：只有你明确点击「一键安装轻装 · 插件」并二次确认后，才由 DSH 宿主官方接口安装唯一硬编码的姊妹插件。
- **不做伪吃灰统计**：没有可靠使用数据时，如实显示「用量未知」，不编造「0 次使用」或「建议吃灰休眠」。

## 10 秒看懂怎么用

Skill 的上下文成本不是一个文件大小：每个可被模型调用的技能，都会把名称和简介塞进每轮的技能目录；而 `SKILL.md` 正文、参考文档和脚本只在真正调用时才加载。

打开左侧栏 **「轻装 · 技能」**（与插件版同时安装时是唯一的 **「轻装」** 入口）点一下体检，直接看到两笔账、能省多少，以及谁在重合、谁被截断、谁被遮蔽（首屏自动跟随系统浅色 / 深色）：

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/fanyingnie2163663/dsh-skill-slim/master/assets/readme/01-overview-dark.png">
    <img src="https://raw.githubusercontent.com/fanyingnie2163663/dsh-skill-slim/master/assets/readme/01-overview-light.png" width="880" alt="轻装 · 技能 v0.3.0 总览：Hero 双体积结论卡、触发统计状态条、状态筛选与技能卡片">
  </picture>
</p>

---

## 怕搞坏？先吃 3 颗定心丸

1. **绝不替你勾选，只改一个开关**：休眠必须由你手动勾选并二次确认后才会写入；轻装只改写该技能 `SKILL.md` 头部 YAML 的 `disable-model-invocation` 字段，不重排其他字段、注释或 Markdown 正文，不卸载、不删除任何文件。
2. **读不到就老实说，绝不把未知当 0**：触发统计读不到记录时显示 **「用量未知」**；扫描读不到正文时标注 **「未测得」**；宿主 `excludedSkills` 排除的技能准确归零并单独标明；本机刚加入的新技能按文件年龄标注，避免被误判成吃灰。
3. **一键可反悔，外部改动不覆盖**：写前保存完整原文快照（批量共用一个快照，最多保留 20 份），顶栏「撤销」随时一键回退；写入前校验哈希，外部改过就拒绝覆盖（`409 SKILL_CONFLICT` / `409 UNDO_CONFLICT`），不会粗暴回滚你的改动。

<p align="center">
  <img src="https://raw.githubusercontent.com/fanyingnie2163663/dsh-skill-slim/master/assets/readme/05-sleep-undo.png" width="880" alt="轻装 · 技能 v0.3.0：休眠完成后的快照一键撤销，以及单装态一键安装轻装 · 插件的内联二次确认">
</p>

---

## v0.3.0 新特性：正交四事实触发画像

`v0.3.0` 不再用「猜」来判断一个技能该不该留，而是把四个互相独立、互不污染的事实摆在同一张卡片上：

1. **近 30 天可观测触发记录（按需）**：只有你点击 Hero 上的「分析近 30 天触发」才会调用独立端点 `GET /api/skill-slim/usage`（60s 短缓存 + 并发合并），与静态体检热路径彻底解耦。宿主日志加载后立即按白名单裁剪，仅保留 `tool/call[name=skill]`、`tool/result` 结构化错误码（如 `SKILL_NOT_MODEL_INVOCABLE`）与 `user/message[source.kind=skill-invocation]` 元数据，**不检查、不回传任何消息 `content` 正文**，也不回传会话 ID、cwd 或规则文件原文。覆盖不足（会话数 / 事件数触顶）时如实标 `partial`，读不到就标 `unknown`，绝不充 0。
2. **官方规则静态引用（纯本地）**：按 DSH 官方发现路径扫描 `AGENTS.md` / `CLAUDE.md` / `AGENTS.local.md` / `CLAUDE.local.md`，识别技能被「路径直引 / `/技能名` 提醒 / 名称提及」三类引用。**绝不回传规则行原文**，只给脱敏 `displayPath:line` 与引用类型；`/技能名` 提醒意味着休眠后模型调用会失败，路径直引提醒计数可能偏低。
3. **本机文件年龄防误判**：基于技能文件的创建 / 修改时间给出 `ageDays`，7 天内的新技能标注「新加入（N 天）」，避免刚装就被当成吃灰。
4. **休眠后模型仍尝试调用的强提醒**：已休眠技能若出现 `SKILL_NOT_MODEL_INVOCABLE` 失败，卡片高亮显示「休眠后模型仍尝试 N 次」并直接给出「恢复常驻」快捷按钮。

<p align="center">
  <img src="https://raw.githubusercontent.com/fanyingnie2163663/dsh-skill-slim/master/assets/readme/03-drawer-trigger-rules.png" width="880" alt="轻装 · 技能 v0.3.0 详情抽屉：触发记录与官方规则引用区块，含 500 字截断标尺，不回传规则原文">
</p>

---

## 双体积账本怎么算

### 每轮常驻目录开销

对应 DSH 注入 `<available_skills>` 的目录行：

```text
- <name>: <description>
```

简介会折叠空白，并按 DSH 规则最多显示 500 字。面板还单独计算 `<available_skills>` 框架开销。

只有 `modelInvocable === true` 且未被同名高优先级技能遮蔽的条目计入常驻开销：

- 已设置 `disable-model-invocation: true`：每轮常驻为 **0**。
- 被高优先级同名技能遮蔽：每轮常驻为 **0**，清单中仍保留并标明遮蔽来源。
- 命中宿主 `excludedSkills` 配置：标为「已被宿主配置排除 · 常驻 0」，**准确归零**而不是算成大头。
- 插件附带、内置和运行时技能：即使只读，也如实计入常驻账单。

### 按需正文与附带资源

统计 `SKILL.md` 去除 frontmatter 后的正文字符、估算 tokens 与字节数，以及目录型技能同目录下的附带文档、脚本和资源。

这些内容**平时不占每轮上下文**，只有模型调用技能或你输入 `/技能名` 时才加载。扫描有深度、文件数和单文件大小上限；读不到正文时会诚实标注「未测得」，不会把未知当成 0。

> tokens 按字符特征估算，适合比较体量，不等于任何模型的精确计费账单。

---

## 深度体检：重合、截断与遮蔽链

异常按需浮现（0 异常时严格零占位），三类纯静态诊断**绝不自动勾选休眠**：

- **触发 / 描述重合（三层检测）**：触发短句碰撞 + 10 域双语指纹 + 平滑 IDF 余弦相似度，识别多个有效常驻技能的触发条件或目录描述撞车；展示共享特征、只读锚点 vs 本地可写角色与「何时建议都保留」，支持只看本组技能或在抽屉内一键对比同组对方。
- **常驻大头与 500 字截断丢触发词**：展示 Top 5 常驻占比条，检查超 500 字简介被截断的后半段是否丢失触发条件，并对 420–500 字接近截断线的技能给出温和提醒。
- **同名遮蔽链**：完整展示 `胜出（来源 + rank）▸ 覆盖 ▸ 被遮蔽（来源 + rank）`，按文件哈希诚实标出「内容完全一致 / 内容不同 / 无法比对」三态。

<p align="center">
  <img src="https://raw.githubusercontent.com/fanyingnie2163663/dsh-skill-slim/master/assets/readme/02-diagnostics-overlap.png" width="880" alt="轻装 · 技能 v0.3.0 深度体检：触发与描述重合分组、Top 5 常驻大头与 500 字截断丢触发词、同名遮蔽链">
</p>

---

## 保护锁与可逆休眠

### 本地技能保护锁（fail-closed）

- 名称行的小锁按钮即可给本地可写技能加 / 解保护；受保护技能隐藏复选框、禁用休眠按钮。
- 名单以**真实路径指纹**（规范化 `realpath` 的 SHA-256）为主键，存放在 `<dataRoot>/protected.json`（固定文件名，无路径参数），进程内串行写 + 原子 rename。
- 保护由**后端强制拦截**：休眠或撤销会撞上受保护技能时返回 `409 PROTECTED_SKILL`，前端按钮只是第二道防线。
- 名单损坏或权限异常时返回 `503 PROTECTION_UNAVAILABLE`，**绝不静默覆盖**；面板顶部显示故障横幅，可内联二次确认后走 `protect-reset`：先把原文件原子备份为 `protected.corrupt.<timestamp>.json` 保留取证，再重置为空名单。

### 手术式可逆休眠

对本地可写技能点击「常驻休眠」，轻装只修改该技能 `SKILL.md` 头部 YAML frontmatter：

```yaml
---
name: my-skill
description: 我的技能
disable-model-invocation: true
---
```

效果是：

- 不再自动进入每轮技能目录，常驻开销变为 0。
- 文件、正文和附带资源都保留，不是卸载或删除。
- 仍可在聊天中输入 `/my-skill` 手动唤起；`userInvocable === false` 的技能会**诚实提示**「不支持 `/技能名` 手动唤起，休眠后在恢复前将无法触发」。
- DSH 文件监听会自动热更新，**无需重启**。
- 保留原始 UTF-8 BOM、换行风格和文件权限，使用同目录临时文件原子替换；写后回读校验名称、简介与目标开关。
- 批量休眠附带精确 `expectedHashes` 乐观锁，整批共用一个快照，可一次撤销。
- 点击「恢复常驻」或顶栏「撤销」即可回退；撤销前比较文件哈希，快照后又被外部编辑时返回 `409 UNDO_CONFLICT`，不会强制回滚。

休眠不是根据虚假的「吃灰次数」自动做出的。请结合面板展示的常驻体积、按需体积、触发证据、用途和来源，自己决定保留哪些技能。

插件附带、内置、运行时、虚拟、符号链接或不可写技能均明确标为只读，不提供假的本地开关。点击「去插件管理停用」会按以下顺序降级：

1. 已与「轻装 · 插件」合体时，切到「插件」Tab 并定位到对应插件。
2. 单装且检测到不支持合体的旧版 `dsh-plugin-slim` 时，跳转到旧版插件面板。
3. 宿主提供 `openBundle` 时，直接打开该插件的详情。
4. 以上都不满足时，自动恢复并聚焦内容区的轻量推荐卡，方便复制安装命令。

---

## 与「轻装 · 插件」自动合体

两个插件分工不同、互不替代：

- **轻装 · 插件（[`dsh-plugin-slim`](https://github.com/fanyingnie2163663/dsh-plugin-slim)）**：负责插件与 Agent 工具的常驻开销盘点，支持一键休眠吃灰插件。
- **轻装 · 技能（本插件 `dsh-skill-slim`）**：负责 Skill 双体积（每轮常驻目录 vs 按需正文与资源）、触发画像与常驻休眠。

### 同时安装：自动合体

同时安装 `dsh-plugin-slim@0.5.0+` 与 `dsh-skill-slim` 时，本面板通过 `plugin-slim.tabs` 槽位嵌入「轻装」主壳的「技能」Tab，并立即撤除自己的独立侧栏入口，侧栏只保留唯一的「轻装」：

- 顶栏动作单排接力（撤销 / 重新体检由主壳统一承载），不会出现双排按钮。
- 扫描支持「仅体检当前页 / 联合体检」双模式；联合体检时两端各只发一次请求。
- 写操作联动刷新宿主数据，并可跨 Tab 定位到插件详情抽屉。
- 无论先装哪一个、甚至在线卸载插件版后，都能自动收敛或免刷新回退到独立侧栏，不依赖安装顺序。

<p align="center">
  <img src="https://raw.githubusercontent.com/fanyingnie2163663/dsh-skill-slim/master/assets/readme/04-merged-family.png" width="880" alt="轻装 · 技能 v0.3.0 与轻装 · 插件合体后的双插件工作台：家族切换器、插件 / 技能双 Tab 与单排顶栏动作">
</p>

### 单独安装：清爽单装 + 对称一键安装

只安装 `dsh-skill-slim`，或检测到不支持合体的旧版 `dsh-plugin-slim` 时，保持独立侧栏与清爽单装顶栏（没有多余的占位 Tab），只在内容区 Hero 结论卡下方给出一条克制的轻量推荐卡：

- 宿主提供官方 `pluginManager.installBundle` 时，提供 **「一键安装轻装 · 插件」+ 原位内联二次确认**（明示包名 `dsh-plugin-slim`、当前 profile、将由 DSH 宿主联网安装），确认后由宿主从其配置的包源安装并热合体。
- 旧宿主或不兼容时自动退回「复制安装命令」，也可跳转到 DSH 插件页。
- 「不再提示」会把选择持久化到本机 `localStorage`（沿用 `dsh-skill-slim:hide-sister-tab` 键）；页脚的「显示插件管理推荐」可随时恢复。
- 一旦与新版插件版合体，推荐卡自动彻底消失。

---

## 权限、隐私与联网口径

`v0.3.0` 的数据契约写在这里，逐条可核：

**0 Agent 工具**

- 绝不注册任何模型工具（不调用 `tools.register`，不依赖工具定义库），`inject: []`，不给模型每轮上下文增加任何开销。

**不检查、不回传聊天正文（测试可证）**

- 只有当你明确点击「分析近 30 天触发」时，才会调用独立端点 `GET /api/skill-slim/usage`。
- 宿主会话日志加载后立即按白名单裁剪，仅提取 `tool/call[name=skill]`、`tool/result` 的结构化错误码（如 `SKILL_NOT_MODEL_INVOCABLE`）与 `user/message[source.kind=skill-invocation]` 元数据。
- **不检查、不回传任何消息 `content` 正文**——单测用「`content` getter 被访问即抛错」的样本实证裁剪过程绝不访问正文属性。
- 不回传会话 ID、cwd 或规则文件原文；规则引用只给脱敏展示路径与行号。

**常规体检不联网**

- 静态体检、规则引用扫描、深度诊断全部在本机完成，面板不加载 CDN、外链字体或远程脚本。
- 只有当你明确点击「一键安装轻装 · 插件」并通过内联二次确认后，才由 **DSH 宿主官方 `pluginManager.installBundle('dsh-plugin-slim')`** 从宿主配置的包源安装**唯一硬编码**的姊妹插件。
- 后端**完全忽略请求体**，不接受任意包名 / spec / 选项，全程无 `child_process`，不执行任何外部命令。

**写入边界**

- 只改写本地可写技能头部的 `disable-model-invocation`，不重排其他字段、注释或 Markdown 正文。
- 保护名单只写 `<dataRoot>/protected.json`，快照只写本机数据目录；不上传配置、源码、技能正文或会话内容。

---

## 安装

先确认 Node.js 为 20 或更高版本。`package.json` 保留了宽版本范围（`0.1.5+`、`0.2.x`、`0.3.x`、`0.4.x`，防御式探测降级），其中 **DSH `0.3.0-rc.4` / `0.3.0-rc.5` / `0.4.0-rc.1` 已完成隔离真机实测，`0.1.5 / 0.2.x` 暂未实机验证**。

将 `<你的profile名>` 换成当前 DSH profile：

```bash
dsh plugin --profile <你的profile名> add dsh-skill-slim
```

例如当前 profile 为 `desktop`：

```bash
dsh plugin --profile desktop add dsh-skill-slim
```

安装后打开侧栏「轻装 · 技能」。如果同时安装了 `dsh-plugin-slim@0.5.0+`，入口会自动合并为侧栏唯一的「轻装」；单独安装时保持独立侧栏入口，并可在面板内一键安装姊妹插件。

---

## 面板使用

- **Hero 结论卡**：汇总每轮目录开销、按需正文与资源、已节省和仍可管理的常驻空间，底部一条紧凑「触发统计状态条」（按需分析 / 重新统计 + 覆盖与规则扫描摘要）。
- **深度诊断（按需浮现，0 异常零占位）**：见 [深度体检](#深度体检重合截断与遮蔽链)。
- **搜索与筛选**：按名称、用途、来源和标签搜索；按常驻、已休眠、已保护、只读、超长简介、同名遮蔽或描述重合筛选；排序支持常驻开销、按需正文、名称、按模型触发次数、按手动唤起次数。
- **技能卡片**：双体积数字 + 一行紧凑「触发与规则证据条」（模型成功 X / 失败 Y · 手动 Z ｜ 规则引用 N 处 · 本机存在 D 天），休眠后仍被尝试的技能高亮并给出恢复入口，新技能标「新加入」，被宿主排除的技能标「已被宿主配置排除 · 常驻 0」。
- **技能详情抽屉**：完整 `description` 与 500 字截断标尺、触发提示、章节大纲、双体积明细、可折叠「触发记录与规则引用」区块、本地路径复制、只读原因与元信息，支持 `Esc` 关闭。
- **批量减负**：勾选即浮现批量栏，内联确认条会列出目标；整批使用一个快照，可一次撤销。
- **撤销**：顶栏「撤销」恢复最近快照；操作成功提示中也可撤销指定操作。

---

## 界面与 DSH 0.3 / 0.4 适配

- **需求驱动的单工作区**：顶部固定工具条（撤销 / 重新体检），下方唯一滚动视口依次是「双体积账本卡」、统一工具条（搜索 / 状态筛选 / 来源筛选 / 排序）、勾选即浮现的批量减负栏与技能卡片；异常按需浮现，没有就不占空位。
- **760px 定高克制**：首屏只放 3 张双体积数字卡与一条状态条，不堆控件；更多筛选仅在数量 > 0 时出现。
- **D1 暮山兰紫主题**：主色浅 `#9340ad` / 深 `#dfa6ff`，`--ss-accent` 绝不继承宿主主色，与「轻装 · 插件」的翠绿清晰区分。
- **DSH `0.3.x / 0.4.x` 适配**：适配 `host.registryComplete === false`（最多一次自动短退避重拉）与宿主身份门禁 `HOST_IDENTITY_UNVERIFIED` / `UNAUTHORIZED` / `FORBIDDEN` / `HOST_AUTH_UNAVAILABLE`；非 JSON 的 `401` / `403` / `503` 准入层响应按状态码映射为结构化错误，并明确区分「确定未改动任何技能文件」与「结果待确认」。
- **零构建红线**：`client.js` 为纯 ES2020 `React.createElement` IIFE，不使用 `innerHTML` / `eval` / `window.confirm`，无外链字体与 CDN。

---

## 离线交互预览台

预览台只使用本机文件和内存 Mock，不接触真实 DSH 配置、不联网：

```bash
npm run dev
```

默认打开地址：`http://127.0.0.1:4319/`。可指定端口：

```bash
node scripts/dev.cjs --port 4320
```

也可以直接双击 `docs/ui-preview.html`，内置内存 Mock 支持同样的交互。预览台直接加载仓库根目录的真实 `client.js`，共 8 个脱敏场景：

1. `standard` 标准多来源体检：工作区、用户全局、插件附带、内置、超长简介（含丢失触发词）、重合技能组、已休眠、同 / 异内容同名遮蔽链、符号链接只读，外加完整触发记录 / 规则引用 / 休眠后调用失败 / 保护锁 / 一键安装内联确认。
2. `clean` 清爽无异常：含正常常驻技能但 0 重合 / 0 截断 / 0 遮蔽，验证深度诊断区严格零占位。
3. `merged` 合体双 Tab 嵌入模式：把 `slimEmbedded` / `slimSwitchTab` 传给真实 `client.js`，点击「去插件管理停用」可看到主壳收到的 `ownerPlugin`。
4. `uninstalled` 未安装「轻装 · 插件」时的单装形态：轻量推荐卡、一键安装内联确认、复制安装命令、「不再提示」持久化与页脚恢复。
5. `usage-unknown` 触发统计不可用：诚实显示「用量未知」，绝不充 0。
6. `protection-corrupt` 保护名单损坏：故障横幅 + 备份重置自救。
7. `incomplete` DSH 0.3 注册表初始化中：首次返回 `registryComplete: false` 与精简清单，前端温和提示并自动短退避重拉一次后变为完整清单。
8. `conflict` 冲突与门禁：`409 SKILL_CONFLICT`、`409 UNDO_CONFLICT`、`409 PROTECTED_SKILL`，以及批量写入时的 `403 HOST_IDENTITY_UNVERIFIED`（纯文本准入层响应）。

工具栏默认开启「定高 Electron 视口（760px）」，模拟真实 DSH Desktop `.mainPanel` 的 `height: 760px; display: flex; flex-direction: column; overflow: hidden` 约束，用于暴露 flex 坍缩或双滚动条；也可切到「自由高度」对比。另可切换浅 / 深色和窄 / 宽屏。所有改动都只存在于当前演示进程或页面中。

---

## 验证口径

已完成的验证（如实列出）：

- **`npm run verify` 通过**：34 文件语法检查 + 15 发布文件禁用模式 0 命中（含整行锚定单仓外链白名单与拆分外链拦截）+ `dsh.capabilities` 严格白名单校验 + **247 项单测（245 通过 / 0 失败 / 2 项因 Windows 符号链接权限跳过）**，含「`content` getter 抛错」防正文读取实证、写队列串行与回滚保护、Windows `rename` 退避重试、分析准确度反例矩阵、保护锁损坏 fail-closed、流式 256KB 截断与失败冷却、独立态 5 层流光顶栏与合体态双路径零渲染零请求断言、以及前端 `React.memo` 跳过 / 零全局测试钩子暴露断言。
- **独立跨厂只读审计**：跨厂只读代码与看图复核检出项（P0/P1 与 P2）全部修清并回归。
- **隔离 `$DSH_HOME` 真机冒烟**：DSH `0.3.0-rc.5` 与 DSH `0.4.0-rc.1` 均通过——单装 `scripts/smoke-dsh.mjs` **28 / 28**（含本机 `app.asar` 官方技能目录模板有序对齐比对）、双装 5 矩阵 `scripts/smoke-combo.mjs` **5 / 5 矩阵、62 / 62** 全通过（`only-skill` / `only-plugin` / `plugin-then-skill` / `skill-then-plugin` / `unload-plugin`）；DSH `0.4.0-rc.1` 下 `ctx.skills`、`dsh-skill-filesystem` 优先级与 frontmatter、`dsh-tool-skill` 500 字截断与模板、`dsh-agent-instructions`、`dsh-session-query` 与 session format v4、`SlotRegistry` 与 `AppFrame` 布局均无破坏性变更。
- **真实浏览器实渲染验收**：标准/合体/单装多场景布局（1280px / 688px / 620px 悬停 Star 与反馈均 0 跳行、0 横向溢出，有计数时宽度 0 漂移、无计数时丝滑展开，4× 特写单轮廓零重影，DSH 0.4 深浅色与 `prefers-reduced-motion` 静态降级、`file://` 离线切换均实测通过），**0 控制台报错**。

尚未完成的验证（同样如实）：

- **DSH `0.1.5 / 0.2.x` 仅按防御式降级兼容，未在低版本 DSH 真机实测**（已实测版本为 DSH `0.4.0-rc.1` / `0.3.0-rc.5` / `0.3.0-rc.4`）。
- **尚未在真实 DSH Desktop Electron 桌面窗口内做 `v0.3.4` 最终目视验收与实网回源 `api.github.com` 实测**，旧版 `localStorage` 缓存升级也待一并核验。
- 本 README 的 6 张截图全部来自**离线合成样本预览台**，**不含任何真实路径、技能正文或会话隐私**。

---

## 给你的 Agent 看：技术评估与安全契约

> 本节面向帮用户做安装评估、安全审计或排错的 Agent / 开发者，所有约束与实测数据均与源码及单测对齐。你可以把仓库链接发给自己的 DSH Agent，说一句：「评估一下安不安全，没问题就帮我装上 `dsh-skill-slim@0.3.4`」。

| 维度 | 确定性承诺 |
| :--- | :--- |
| **包身份** | `dsh-skill-slim@0.3.4`（npm，MIT，`type: module`，`main: ./lib/index.js`）；运行时依赖**仅 `yaml` ^2.5.0**；零构建、零 postinstall 脚本。 |
| **权限声明** | `dsh.capabilities`: `fs:read` / `fs:write` / `network:ingress` / `sessions:read`；`dsh.bundle.patch: ./cordis.patch.yml`；`client.platform: web`、`client.inject: []`。 |
| **零上下文副作用** | **0 Agent 工具**：绝不注册任何模型工具，不给模型每轮上下文增加任何开销。 |
| **9 条同源路由** | `GET /api/skill-slim/report`、`GET /api/skill-slim/usage`、`GET /api/skill-slim/github-stars`（`hostIdentity: 'optional'`，纯静态 / 按需统计 / 单仓只读 Star 缓存）；`POST /api/skill-slim/toggle`、`/batch-toggle`、`/undo`、`/protect`、`/protect-reset`、`/install-sister`（`hostIdentity: 'required'`，写路由先过宿主身份围栏，未确认身份一律拒绝写入）。客户端一律使用相对路径 `api/skill-slim/...`；写方法校验同源与 `application/json`，响应不设 CORS 通配头。 |
| **读取清单** | 本机技能目录与 `SKILL.md`（只读扫描，有深度 / 文件数 / 单文件大小上限）、宿主技能注册表快照、官方 `AGENTS.md` / `CLAUDE.md` 规则文件（单文件上限 1 MiB，**绝不回传原文**）、本机 `<dataRoot>/protected.json`、`<dataRoot>/github-stars-cache.json` 与快照、按需触发统计的结构化事件元数据（`tool/call[name=skill]`、`tool/result` 错误码、`user/message[source.kind=skill-invocation]`）。 |
| **写入清单** | 仅本地可写技能 `SKILL.md` 头部 `disable-model-invocation` 字段（同目录临时文件原子替换，保留 BOM / 换行 / 权限）、`<dataRoot>/protected.json`、`<dataRoot>/github-stars-cache.json`、`<dataRoot>` 下的撤销快照。 |
| **不检查 / 不回传** | 宿主会话日志加载后立即按白名单裁剪，不检查、不回传任何消息 `content` 正文（单测抛错 getter 实证）、会话 ID、cwd、规则文件原文、工具调用参数原文；不上传配置、源码、技能正文或会话内容。 |
| **联网边界** | 常规体检、规则扫描、深度诊断、触发统计全部本机完成；联网动作严格收敛为两处白名单：① 独立态顶栏「求个 Star」徽章经只读 `GET /api/skill-slim/github-stars` 查询唯一硬编码单仓公开 GitHub Star 数（`redirect: 'error'`、流式 256 KB 上限、6h 磁盘与浏览器缓存、10min 失败冷却，合体态零请求、离线静默回退）；② 你明确点击「一键安装轻装 · 插件」并内联二次确认后，由宿主官方 `pluginManager.installBundle('dsh-plugin-slim')` 安装**唯一硬编码**包名——后端完全忽略请求体、不接受任意包名、无 `child_process`、不执行外部命令。 |
| **写入安全** | 写前校验技能根目录、真实路径、符号链接与可选文件哈希；外部修改返回 `409 SKILL_CONFLICT`；批量休眠带精确 `expectedHashes` 乐观锁；保护锁由后端强制拦截（`409 PROTECTED_SKILL`），名单损坏 fail-closed（`503 PROTECTION_UNAVAILABLE`）并提供备份重置；撤销前比对哈希，外部改动返回 `409 UNDO_CONFLICT`，不强制回滚；快照最多保留 20 份。 |
| **兼容性** | `engines.node >= 20.0.0`；`engines.dsh: ">=0.1.5-alpha.1 <0.2.0 \|\| >=0.2.0-0 <0.3.0 \|\| >=0.3.0-rc.1 <0.4.0 \|\| >=0.4.0-rc.1 <0.5.0"`（与 `peerDependencies["@deepseek-ai/dsh"]` 一致）；**已在 `0.4.0-rc.1` / `0.3.0-rc.5` / `0.3.0-rc.4` 真机实测，`0.1.5 / 0.2.x` 未实机测试**。 |
| **验证命令** | `npm run verify`（语法检查 + 禁用模式扫描 + 全量单测，0 失败）。npm 包精确 20 个文件（`lib/`、`client.js`、`icon.svg`、`cordis.patch.yml`、`README.md`、`LICENSE`），不含 `scripts/`、`docs/`、`test/`、`assets/`。 |

---

## 轻装系列（独立安装，按需搭配）

| 插件 | 负责的事 | 关系说明 |
| :--- | :--- | :--- |
| **轻装 · 插件（[`dsh-plugin-slim`](https://github.com/fanyingnie2163663/dsh-plugin-slim)）** | 盘点插件与 Agent 工具常驻开销、一键可逆休眠、查重与 DSH 版本兼容排查 | 翠绿叶；与本插件同装自动合体进同一个「轻装」顶栏 |
| **轻装 · 技能（`dsh-skill-slim`，本插件）** | 算清 Skill 每轮常驻目录与按需正文双体积、触发分析与常驻休眠 | 暮山兰紫 |
| **轻装 · 安检（[`dsh-safe-check`](https://github.com/fanyingnie2163663/dsh-safe-check)）** | 100% 纯只读零写盘不联网体检：查裸奔本地接口、明文凭据、能力不符、Skill 提示词注入与暗藏广告，以及发版前隐私自检 | 深海警盾蓝；独立侧栏运行，互不捆绑 |

---

## 问题反馈 & License

遇到问题、有改进想法，或发现某个技能的盘点结果与预期不符，欢迎到 [GitHub Issues](https://github.com/fanyingnie2163663/dsh-skill-slim/issues) 提一条：

- 请尽量附上 DSH 版本、Node.js 版本、复现步骤，以及面板上看到的提示文案或错误码（例如 `409 SKILL_CONFLICT`、`503 PROTECTION_UNAVAILABLE`）。
- **请不要贴出隐私或敏感配置**：技能路径、`SKILL.md` 正文、简介内容、快照与本机目录结构都可能包含私人信息，贴之前请先脱敏或改用示意内容。
- 插件附带、内置与运行时技能只读、不可休眠属于设计行为，在 Issue 里说明场景即可。

本项目采用 MIT License 开源，详见 [LICENSE](./LICENSE)。
