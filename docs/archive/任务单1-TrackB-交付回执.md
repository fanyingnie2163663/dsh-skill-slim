# 任务单 1 · Track B 交付回执

- **执行方**：Track B（Kimi）
- **日期**：2026-12-08
- **唯一真相源**：`docs/HANDOFF_SPEC.md`
- **交付状态**：Track B 前端面板、离线预览台、Mock 服务、产品文档及执行单要求的检查均已完成。

## 1. 新建文件清单

1. `client.js`
   - 纯 ES2020 `React.createElement` IIFE，零 JSX、零构建。
   - 使用独立 `data-skill-slim-style`、`.ss-*` 样式前缀，覆盖浅/深色、窄屏容器查询、焦点环与减少动态效果偏好。
   - 四条 API 均使用无前导 `/` 的同源相对路径，单卡切换附带 `expectedSha256`。
   - 实现 Hero 双体积总账、搜索、状态/来源筛选、键盘方向键切换状态 Tab、单卡详情、批量内联确认、休眠/恢复、撤销、中文异常提示与重新体检。
   - 实现独立/嵌入双模式、姊妹插件导流、安装命令复制及降级、占位标签隐藏/恢复、插件只读技能跳转。
2. `docs/ui-preview.html`
   - 零外网 React shim，`INPUT onChange` 映射原生 `input` 事件，直接运行真实 `../client.js`。
   - 内置标准多来源、已合体、未装姊妹插件、冲突与只读四种场景。
   - 支持浅/深色、宽/窄屏、直接双击文件的内存 Mock，以及真实休眠、批量、撤销、复制和标签交互。
3. `scripts/dev.cjs`
   - 仅使用 Node 内置模块，仅监听 `127.0.0.1`，默认端口 `4319`，支持 `--port`、`--port=` 与 `PORT`。
   - 提供 `/`、`/client.js` 和四条完整内存 Mock API。
   - 实现真实内存状态变更、单文件/批量快照栈、撤销、只读拒绝、乐观锁冲突与撤销冲突。
4. `README.md`
   - 面向新手说明双体积口径、非伪吃灰统计、常驻休眠原理、安装、面板使用、姊妹插件合体、安全隐私和离线预览。
5. `docs/任务单1-TrackB-交付回执.md`
   - 本交付回执。

## 2. 自测结果

| 检查 | 结果 |
|---|---|
| `node --check client.js` | 通过 |
| `node --check scripts/dev.cjs` | 通过 |
| `docs/ui-preview.html` 5 段内联脚本 `vm.Script` 语法检查 | 通过 |
| `GET /` | HTTP 200，返回真实离线预览台 |
| `GET /client.js` | HTTP 200，返回当前真实面板代码 |
| `GET /api/skill-slim/report` | HTTP 200，返回完整双体积报告 |
| 四场景 Mock API 切换 | 通过 |
| 单卡休眠、批量休眠、快照撤销 | 通过，报告状态随之更新 |
| `READONLY_SKILL`、`SKILL_CONFLICT`、`UNDO_CONFLICT` | 分别返回预期 403 / 409，并展示中文提示 |
| 真实 `client.js` 经预览 React shim 挂载 | 四种场景均成功渲染 |
| DOM 交互 | 休眠、批量二次确认、撤销、搜索、`switchTab('plugins')`、复制安装命令、隐藏/恢复标签、冲突提示均通过 |
| 双模式槽位热切换 | 两种加载顺序均通过“独立 → 合体 → 独立 → 合体”，清理后 0 个残留注册 |
| 禁用模式扫描 | `innerHTML`、`dangerouslySetInnerHTML`、`eval(`、`new Function`、`window.confirm`、外部命令、会话读取及禁用依赖均 0 命中 |
| 冒烟进程清理 | 本地预览服务已关闭 |

以上 DOM 与槽位验证均在内存测试桩中执行，未创建测试脚手架或临时仓库文件。双插件合并验证覆盖真实 `client.js` 的注册与回调逻辑；未宣称已在真实 DSH 双插件宿主进程中进行人工联调。

## 3. 预览台场景覆盖

- **标准多来源体检**：工作区、用户全局、超 500 字截断、已休眠、插件附带 `superpowers-dsh`、内置 `office`、同名遮蔽及符号链接只读。
- **已与轻装插件合体**：显示主壳「插件 | 技能」双 Tab，真实面板以 `embedded: true` 挂载，不渲染重复姊妹顶栏；只读插件技能可调用 `switchTab('plugins')`。
- **未装姊妹插件**：保留独立入口与姊妹占位 Tab，安装命令含 `--profile desktop`，支持复制、DSH 插件页动作、隐藏与页脚恢复。
- **冲突与只读**：可体验技能写入 409、撤销 409、重新体检后重试、只读锁定及预置快照撤销。

## 4. 文件边界说明

本轨道仅写入上述 5 个白名单文件。未修改 `package.json`、锁文件、`cordis.patch.yml`、图标、许可证、协作文件、`jsconfig.json`、`lib/*`、`test/*`、`scripts/verify.cjs`、规格书，也未写入 `~/.dsh`、其他仓库或仓库外业务文件。

最终 `git status` 中同时出现的 Track A 后端、测试与验证脚本属于并行轨道产物，本轨道未触碰。所有预览写操作仅修改内存 Mock，不接触真实技能文件。
