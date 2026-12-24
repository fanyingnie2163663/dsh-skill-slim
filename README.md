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
  <img src="https://img.shields.io/badge/DSH-0.1.5%2B%20~%200.3.x-9340ad" alt="DSH 0.1.5+ ~ 0.3.x">
  <img src="https://img.shields.io/badge/Agent%20tools-0-9340ad" alt="0 Agent tools">
  <a href="https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/fanyingnie2163663__dsh-skill-slim.yml"><img src="https://img.shields.io/badge/awesome--dsh--plugin-listed-9340ad" alt="awesome-dsh-plugin · 已收录"></a>
  <a href="https://github.com/fanyingnie2163663/dsh-skill-slim"><img src="https://img.shields.io/github/stars/fanyingnie2163663/dsh-skill-slim?style=flat&color=9340ad" alt="GitHub stars"></a>
  <a href="https://github.com/fanyingnie2163663/dsh-skill-slim/issues"><img src="https://img.shields.io/github/issues/fanyingnie2163663/dsh-skill-slim?style=flat&color=9340ad&label=issues" alt="GitHub issues"></a>
</p>

<p align="center">
  <a href="https://github.com/fanyingnie2163663/dsh-skill-slim">
    <img src="https://raw.githubusercontent.com/fanyingnie2163663/dsh-skill-slim/master/assets/star-badge.svg" width="284" height="42" alt="求个 Star · 喜欢轻装技能？欢迎点亮">
  </a>
</p>

<p align="center">
  已收录于 <a href="https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/fanyingnie2163663__dsh-skill-slim.yml">awesome-dsh-plugin</a>
</p>

<p align="center">
  <a href="#为什么需要它">为什么需要它</a> ·
  <a href="#双体积怎么看">双体积怎么看</a> ·
  <a href="#常驻休眠是什么">常驻休眠是什么</a> ·
  <a href="#安装">安装</a> ·
  <a href="#面板使用">面板使用</a> ·
  <a href="#与轻装--插件自动合体">与「轻装 · 插件」自动合体</a> ·
  <a href="#安全隐私与可逆性">安全、隐私与可逆性</a> ·
  <a href="#界面与-dsh-03-适配">界面与 DSH 0.3 适配</a> ·
  <a href="#离线交互预览">离线交互预览</a> ·
  <a href="#问题反馈--license">问题反馈 &amp; License</a>
</p>

---

面向 DeepSeek Harness（DSH）的技能双体积静态体检面板：看清每个 Skill 每轮常驻的目录开销、按需加载的正文与附带资源，并了解它的用途、来源和结构。本地可写技能可一键「常驻休眠」，无需重启，仍可随时用 `/技能名` 手动唤起，也可随时恢复或撤销。

- **0 Agent 工具**：不会给模型增加工具定义。
- **不读会话正文**：不读取消息、会话事件流或工具调用参数。
- **绝不联网**：面板只访问 DSH 同源接口，不加载 CDN、外链字体或远程脚本。
- **不做伪吃灰统计**：没有可靠使用数据时，不编造「0 次使用」或「建议吃灰休眠」。

## 为什么需要它

Skill 的上下文成本不只是一个文件大小：

1. 每个可被模型调用且未被遮蔽的技能，都会把名称和简介放进每轮的 `<available_skills>` 技能目录。
2. 技能的 `SKILL.md` 正文、参考文档和脚本通常只在真正调用时加载。

只看磁盘体积，会误以为大正文每轮都占上下文；只看目录行，又会漏掉触发后加载的资源。轻装把这两笔账分开，同时提供用途摘要、触发提示、章节大纲和来源归属，让休眠决策有据可查。

## 双体积怎么看

### 每轮常驻目录开销

对应 DSH 注入 `<available_skills>` 的目录行：

```text
- <name>: <description>
```

简介会折叠空白，并按 DSH 规则最多显示 500 字。面板还单独计算 `<available_skills>` 框架开销。

只有 `modelInvocable === true` 且未被同名高优先级技能遮蔽的条目计入常驻开销：

- 已设置 `disable-model-invocation: true`：每轮常驻为 **0**。
- 被高优先级同名技能遮蔽：每轮常驻为 **0**，清单中仍保留并标明遮蔽来源。
- 插件附带、内置和运行时技能：即使只读，也如实计入常驻账单。

### 按需正文与附带资源

统计 `SKILL.md` 去除 frontmatter 后的正文字符、估算 tokens 与字节数，以及目录型技能同目录下的附带文档、脚本和资源。

这些内容**平时不占每轮上下文**，只有模型调用技能或你输入 `/技能名` 时才加载。扫描有深度、文件数和单文件大小上限；读不到正文时会诚实标注「未测得」，不会把未知当成 0。

> tokens 按字符特征估算，适合比较体量，不等于任何模型的精确计费账单。

## 常驻休眠是什么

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
- 仍可在聊天中输入 `/my-skill` 手动唤起。
- DSH 文件监听会自动热更新，**无需重启**。
- 点击「恢复常驻」即可移除这个开关。

休眠不是根据虚假的「吃灰次数」自动做出的。请结合面板展示的常驻体积、按需体积、用途和来源，自己决定保留哪些技能。

## 安装

先确认 DSH 版本为 `0.1.5+`、`0.2.x` 或 `0.3.x`，Node.js 为 20 或更高版本。

将 `<你的profile名>` 换成当前 DSH profile：

```bash
dsh plugin --profile <你的profile名> add dsh-skill-slim
```

例如当前 profile 为 `desktop`：

```bash
dsh plugin --profile desktop add dsh-skill-slim
```

安装后打开侧栏「轻装 · 技能」。如果同时安装了 `dsh-plugin-slim@0.5.0+`，入口会自动合并为侧栏唯一的「轻装」；单独安装时保持独立侧栏入口。其中 DSH `0.3.0-rc.4` 已在隔离 `$DSH_HOME` 下完成真机验证。

## 面板使用

- **Hero 结论卡**：汇总每轮目录开销、按需正文与资源、已节省和仍可管理的常驻空间。
- **深度诊断（按需浮现，0 异常零占位）**：存在异常时在 Hero 下方默认以折叠条出现，展开可查看三类纯静态诊断（绝不自动勾选休眠）：
  - **触发 / 描述重合**：识别多个有效常驻技能的触发条件或目录描述撞车，展示共享特征、只读锚点 vs 本地可写角色与「何时建议都保留」，支持只看本组技能或在抽屉内一键对比同组对方。
  - **常驻大头与截断隐患**：展示 Top 5 常驻占比条，检查超 500 字简介被截断的后半段是否丢失触发条件，并温和提醒 420–500 字接近截断线的技能。
  - **同名遮蔽链**：完整展示 `胜出（来源 + rank）▸ 覆盖 ▸ 被遮蔽（来源 + rank）`，按文件哈希诚实标出「内容完全一致 / 内容不同 / 无法比对」。
- **搜索与筛选**：按名称、用途、来源和标签搜索；按常驻、已休眠、只读、超长简介、同名遮蔽或描述重合筛选。
- **技能详情**：展开卡片可查看完整简介及 500 字截断点、触发提示、章节大纲、路径和只读原因。
- **单个切换**：本地可写技能可直接休眠或恢复；请求携带文件哈希，防止覆盖外部编辑。
- **批量切换**：勾选本地技能后选择批量操作，内联确认条会列出目标。整批使用一个快照，可一次撤销。
- **撤销**：顶栏「撤销」恢复最近快照；操作成功提示中也可撤销指定操作。

插件附带技能不提供假的本地开关。点击「去插件管理停用」会按以下顺序降级：

1. 已与「轻装 · 插件」合体时，切到「插件」Tab 并定位到对应插件。
2. 单装且检测到不支持合体的旧版 `dsh-plugin-slim` 时，跳转到旧版插件面板。
3. 宿主提供 `openBundle` 时，直接打开该插件的详情。
4. 以上都不满足时，自动恢复并聚焦内容区的轻量推荐卡，方便复制安装命令。

## 与「轻装 · 插件」自动合体

两个插件分工不同、互不替代：

- **轻装 · 插件（[`dsh-plugin-slim`](https://github.com/fanyingnie2163663/dsh-plugin-slim)）**：负责插件与 Agent 工具的常驻开销盘点，支持一键休眠吃灰插件。
- **轻装 · 技能（本插件 `dsh-skill-slim`）**：负责 Skill 双体积（每轮常驻目录 vs 按需正文与资源）与常驻休眠。

### 同时安装：自动合体

同时安装 `dsh-plugin-slim@0.5.0+` 与 `dsh-skill-slim` 时，本面板通过 `plugin-slim.tabs` 槽位嵌入「轻装」主壳的「技能」Tab，并立即撤除自己的独立侧栏入口，侧栏只保留唯一的「轻装」：

- 顶栏动作单排接力（撤销 / 重新体检由主壳统一承载），不会出现双排按钮。
- 扫描支持「仅体检当前页 / 联合体检」双模式；联合体检时两端各只发一次请求。
- 写操作联动刷新宿主数据，并可跨 Tab 定位到插件详情抽屉。
- 无论先装哪一个、甚至在线卸载插件版后，都能自动收敛或免刷新回退到独立侧栏，不依赖安装顺序。

### 单独安装：清爽单装 + 轻量推荐卡

只安装 `dsh-skill-slim`，或检测到不支持合体的旧版 `dsh-plugin-slim` 时，保持独立侧栏与清爽单装顶栏（没有多余的占位 Tab），只在内容区 Hero 结论卡下方给出一条克制的轻量推荐卡：

- 未装「轻装 · 插件」时，可复制按当前 profile 拼接的本机安装命令，宿主支持时还能跳转到 DSH 插件页；轻装只复制命令，不会替你执行安装，也不联网。
- 检测到旧版时，提示升级后自动合体，并可打开旧版面板。
- 「不再提示」会把选择持久化到本机 `localStorage`（沿用 `dsh-skill-slim:hide-sister-tab` 键）；页脚的「显示插件管理推荐」可随时恢复。
- 一旦与新版插件版合体，推荐卡自动彻底消失。

> 验证口径：合体与单装两条路径均已在隔离 `$DSH_HOME` 的 DSH `0.3.0-rc.4` 真机双装 5 矩阵（`only-skill` / `only-plugin` / `plugin-then-skill` / `skill-then-plugin` / `unload-plugin`）中实测通过；真实 Electron 桌面窗口内的最终目视验收仍待完成。

## 安全、隐私与可逆性

- 不注册 Agent 工具，不读取会话正文，不发起外网请求，不执行外部安装命令。
- 只改写本地可写技能头部的 `disable-model-invocation`，不重排其他字段、注释或 Markdown 正文。
- 保留原始 UTF-8 BOM、换行风格和文件权限，使用同目录临时文件原子替换。
- 写入前校验技能根目录、真实路径、符号链接和可选文件哈希；外部修改会触发 `409 SKILL_CONFLICT`，拒绝覆盖。
- 写前保存完整原文快照，批量操作共用一个快照，最多保留 20 份。
- 写后回读校验名称、简介与目标开关。
- 撤销前比较文件哈希；快照后又被外部编辑时返回 `409 UNDO_CONFLICT`，不会强制回滚。
- 插件附带、内置、运行时、虚拟、符号链接或不可写技能均明确标为只读。

## 界面与 DSH 0.3 适配

- **需求驱动的单工作区**：顶部固定工具条（撤销 / 重新体检），下方唯一滚动视口依次是「双体积账本卡」、统一工具条（搜索 / 状态筛选 / 来源筛选 / 排序）、勾选即浮现的批量减负栏与技能卡片；异常（注册表未就绪、超长截断、同名遮蔽）按需浮现，没有就不占空位。
- **右侧滑出详情抽屉**：完整 `description` 与 500 字截断标尺、触发提示、章节大纲、双体积明细、本地路径复制、只读原因与元信息，支持 `Esc` 关闭。
- **D1 暮山兰紫主题**：主色浅 `#9340ad` / 深 `#dfa6ff`，`--ss-accent` 绝不继承宿主主色，与「轻装 · 插件」的翠绿清晰区分。
- **DSH `0.3.x` 适配**：适配 `host.registryComplete === false`（最多一次自动短退避重拉）与宿主身份门禁 `HOST_IDENTITY_UNVERIFIED` / `UNAUTHORIZED` / `FORBIDDEN` / `HOST_AUTH_UNAVAILABLE`；非 JSON 的 `401` / `403` / `503` 准入层响应按状态码映射为结构化错误，并明确区分「确定未改动任何技能文件」与「结果待确认」。
- **零构建红线**：`client.js` 为纯 ES2020 `React.createElement` IIFE，0 Agent 工具、不读会话正文、不联网、不使用 `innerHTML` / `eval` / `window.confirm`。

## 离线交互预览

预览台只使用本机文件和内存 Mock，不接触真实 DSH 配置：

```bash
npm run dev
```

默认打开地址：`http://127.0.0.1:4319/`。可指定端口：

```bash
node scripts/dev.cjs --port 4320
```

预览台直接加载仓库根目录的真实 `client.js`，支持：

1. `standard` 标准多来源体检：工作区、用户全局、插件附带、内置、超长简介（含丢失触发词）、重合技能组、已休眠、同/异内容同名遮蔽链与符号链接只读。
2. `clean` 清爽无异常：含正常常驻技能但 0 重合/0 截断/0 遮蔽，验证深度诊断区严格零占位。
3. `merged` 合体双 Tab 嵌入模式：把 `slimEmbedded` / `slimSwitchTab` 传给真实 `client.js`，点击「去插件管理停用」可看到主壳收到的 `ownerPlugin`。
4. `uninstalled` 未安装「轻装 · 插件」时的单装形态：Hero 结论卡下方的方案 A 轻量推荐卡、复制安装命令、「不再提示」持久化与页脚「显示插件管理推荐」恢复。
5. `incomplete` DSH 0.3 注册表初始化中：首次返回 `registryComplete: false` 与精简清单，前端温和提示并自动短退避重拉一次后变为完整清单。
6. `conflict` 冲突与门禁：`409 SKILL_CONFLICT`、`409 UNDO_CONFLICT`，以及批量写入时的 `403 HOST_IDENTITY_UNVERIFIED`（纯文本准入层响应）。

工具栏默认开启「定高 Electron 视口（760px）」，模拟真实 DSH Desktop `.mainPanel` 的 `height: 760px; display: flex; flex-direction: column; overflow: hidden` 约束，用于暴露 flex 坍缩或双滚动条；也可切到「自由高度」对比。另可切换浅/深色和窄/宽屏。直接双击 `docs/ui-preview.html` 也可运行，内置内存 Mock 支持同样的交互；所有改动都只存在于当前演示进程或页面中。

## 问题反馈 & License

遇到问题、有改进想法，或发现某个技能的盘点结果与预期不符，欢迎到 [GitHub Issues](https://github.com/fanyingnie2163663/dsh-skill-slim/issues) 提一条：

- 请尽量附上 DSH 版本、Node.js 版本、复现步骤，以及面板上看到的提示文案或错误码（例如 `409 SKILL_CONFLICT`）。
- **请不要贴出隐私或敏感配置**：技能路径、`SKILL.md` 正文、简介内容、快照与本机目录结构都可能包含私人信息，贴之前请先脱敏或改用示意内容。
- 插件附带、内置与运行时技能只读、不可休眠属于设计行为，在 Issue 里说明场景即可。

本项目采用 MIT License 开源，详见 [LICENSE](./LICENSE)。
