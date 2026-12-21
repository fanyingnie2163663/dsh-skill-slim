# M3-b 独立只读代码审计报告

审计对象：`f:\工作区\dsh-skill-slim\client.js`、`f:\工作区\dsh-skill-slim\docs\ui-preview.html`  
对照依据：`docs/ROADMAP.md` 第 3 节、任务单 5 执行单、真实宿主 `F:\工作区\dsh-plugin-slim\client.js` 指定区段。  
审计方式：纯只读，未修改任何文件。

## 结论摘要

| 级别 | 数量 | 结论 |
|---|---:|---|
| **P0 阻断** | 0 | 未发现红线违规、协议致命错误或默认 760px 定高布局坍缩 |
| **P1 必修** | 1 | 在途写操作期间宿主顶栏刷新可并发发起 GET，存在写后报告被旧数据覆盖、写失败错误被吞没的竞态 |
| **P2 建议** | 6 | setter 引用/清理、0ms 去重窗口、联合体检两种顺序 UI 语义不一致、预览台 `clean=1` 定高回归、预览撤销按钮边框、v1 模拟保真度 |

协议字段、无死循环、v1 回退、卸载清理、默认定高布局、红线项均已核验；发现的问题集中在**真实宿主未消费 `descriptor.loading/busy` 与子插件 `hostRefresh` 无 busy 保护**的叠加竞态。

---

## P0（阻断）

**无。**

已核验：无 Agent 工具、不读会话、无外网请求、零构建 ES2020、`window.__skillSlimTestExports` 仍冻结、禁用模式在 `client.js` 中 0 命中；默认 760px 定高布局下 `.ss-shell-body` 为唯一滚动区。

---

## P1（必修）

### P1-1 `descriptor.loading/busy` 未被真实宿主 Split Button 消费，且子插件 `hostRefresh`/`refresh` 无 busy 保护，导致在途写操作可被并发 GET 打断

**精确位置**

- `client.js:823-828`：`hostRefresh()` 未检查 `busyRef.current`，直接 `loadReport({})`。
- `client.js:732-749`：`loadReport()` 递增 `requestSerial`，成功时 `setReport(data)`；非 silent 路径在 `client.js:742` 执行 `setActionError(null)`。
- `client.js:830-851`：`operate()` 的 POST 成功/失败回调未使并发启动的 GET 失效。
- `client.js:791-796`：内部 `refresh()` 同样无 busy 保护；`client.js:991` 的“重试”按钮没有 `disabled: loading || Boolean(busy)`。
- `client.js:303-326`：描述符正确上报 `loading` / `busy`，但真实宿主未将其用于 Split Button。
- `F:\工作区\dsh-plugin-slim\client.js:6698`：`scanSplitNode` 的禁用条件只判断宿主自己的 `loading || Boolean(busy)`，没有读取 `embeddedTopActions.loading` / `embeddedTopActions.busy`。
- `F:\工作区\dsh-plugin-slim\client.js:6407-6420`：`runFamilyScan` 在 `current` 模式（技能页）及 `both` 模式都会直接调用 `childRefresh()`（L6414、L6418），不判断子插件 busy。
- `docs/ui-preview.html:320`：预览台用 `descriptor.loading || descriptor.busy` 禁用 `scanMain`，**恰好掩盖了真实宿主的缺口**。

**触发路径与复现条件**

1. 合体态进入技能页，点击某个可写技能的「常驻休眠/恢复」或批量写入；`busy` 变为 `toggle:<id>` / `batch`，POST 在途。
2. 真实宿主右上角 Split Button 仍保持可点击：宿主自身的 `loading`/`busy` 是插件页状态，此时均为空。
3. 点击「重新体检/联合体检」：`runFamilyScan('current')` 在技能页调用 `descriptor.refresh()` → 子插件 `hostRefresh()` → `loadReport({})`，与在途 POST 并发。
4. 两种响应交错均会产生问题：
   - POST 失败先返回，设置 `actionError`；随后 GET 成功，`client.js:742` 因非 silent 执行 `setActionError(null)`，**写失败提示被吞掉**。
   - GET 携带写前报告后返回，`client.js:741` `setReport(data)` 覆盖 POST 返回的新报告，**界面报告回退**，但成功反馈仍残留。
5. 另一条可达路径：已有报告但上次静默刷新失败留下 `loadError` 横幅（`client.js:989-991`），随后发起写操作；写操作不清 `loadError`，横幅“重试”按钮未禁用，点击后走 `refresh()` → `loadReport({})`，同样与 POST 竞态。

**最小修复建议**

- 在 `hostRefresh()` 开头增加 `if (busyRef.current) return`；在 `refresh()` 开头同样增加 busy 保护，避免内部重试与宿主通知打断写盘。
- 为 `client.js:991` 的“重试”按钮补上 `disabled: loading || Boolean(busy)`。
- 防御性加固：在 `operate()` 的 POST settle（成功与失败分支）递增 `requestSerial.current`，使 busy 期间意外启动的 GET 失效；或从源头禁止 busy 期间启动任何 `loadReport`。
- 宿主侧（只读参考，需协同修复）：`scanSplitNode` 禁用条件补 `embeddedTopActions.loading || Boolean(embeddedTopActions.busy)`，按钮文案也应消费 `descriptor.loading`；预览台应与修复后的宿主保持同一消费口径，而不是继续用更严格的条件掩盖问题。

---

## P2（建议）

### P2-1 `topActionsSetterRef` 只记录“最近一次实际调用的 setter”，宿主换新函数引用时可能保留旧 setter，且签名闸门在真实宿主下会被 setter 身份比较绕过

**位置**：`client.js:705`、`client.js:1057-1074`、`client.js:1077-1086`

**触发路径与影响**

- 上报 effect 的依赖只有 `[topActionsDescriptor]`。若宿主重渲染传入新的 `slimSetTopActions` 函数但描述符引用未变，effect 不会运行，`topActionsSetterRef.current` 仍指向旧 setter；后续描述符更新和卸载清理都会调用旧 setter。
- 当前真实宿主的 `handleSetEmbeddedTopActions` 每次渲染虽是新函数，但闭包只调用稳定 React setter，因此**当前联调不出现功能故障**；预览台的旧闭包也共享同一个 `hostState`，同样不暴露问题。但协议层若宿主把回调切到不同状态源，更新会打到旧宿主状态。
- 因为宿主每次渲染都新建 setter，当静默刷新返回新的 `report` 对象但展示字段未变时，描述符 `useMemo` 重建，effect 内 `topActionsSetterRef.current === setter` 为 false，签名相同仍会调用 setter，导致一次额外宿主重渲染；**但不会死循环**，因为上报后宿主重渲染时描述符 `useMemo` 依赖未变、effect 不再触发。

**最小修复建议**

- 签名相同时可更新记录的 setter 但不重新调用；卸载清理优先使用 `setTopActionsRef.current` 的最新 setter。
- 不要简单地把 `setTopActions` 加入上报 effect 依赖，否则宿主每次传新函数会形成循环。
- 明确宿主契约：`slimSetTopActions` 必须是语义稳定的回调（推荐 `useCallback`），或由协议提供稳定通道。

### P2-2 同轮跨源去重依赖 `setTimeout(..., 0)`，React 被动 effect 延迟时仍可能双 GET

**位置**：`client.js:807-820`、`client.js:823-828`、`client.js:1097-1104`；`docs/ui-preview.html:326-331`

**触发路径与影响**

- 当前去重依赖 `sameTurnScanSourceRef` 在 `setTimeout(0)` 后清空。
- 在真实 React 中，`runFamilyScan('both')` 先调用子插件 `hostRefresh()`，再在宿主提交后运行 `slimSyncScanToken` 的 passive effect。如果 passive effect 被推迟到该 0ms 定时器之后（主线程繁忙、后台标签页、特定调度器实现），标记已被清空，`syncToken` effect 会再次 `loadReport`，产生两次 GET。
- `requestSerial` 会丢弃较早响应，因此通常不导致错误数据，但违反“同轮只拉一次”的性能与演示承诺。
- 预览台的自定义渲染器在 `rerender()` 内同步执行 effect，必然先走 `syncToken`，再调用 `child()` 被去重，因此**无法暴露该时序窗口**。`docs/ui-preview.html:327` 又硬编码“（同轮去重，只拉一次）”，并未实际计数请求。

**最小修复建议**

- 去重标记不要在 0ms 定时器上清空，改用能覆盖一轮 React passive effect 的窗口；或记录 `hostRefresh` 发生时子插件观察到的 token，用 token 增量判断是否属于同一宿主扫描动作。
- 在预览台 mock `fetch` 中统计 `api/skill-slim/report` 实际请求次数，并在状态条展示“本轮 report 请求 N 次”，避免硬编码结论掩盖双刷。

### P2-3 `runFamilyScan('both')` 两种先后顺序导致 loading/反馈清理语义不一致

**位置**：`client.js:823-828`、`client.js:1097-1104`、`client.js:732-749`

**触发路径与影响**

- **hostRefresh 先到**：`hostRefresh()` 执行 `setFeedback(null)`、`setCopyStatus('')`、`setActionError(null)`，并走非 silent `loadReport({})`，进入 loading。
- **syncToken 先到**（预览台顺序）：`syncToken` effect 走 `loadReport({ keepSelection: true, silent: true })`；随后 `hostRefresh()` 被去重提前 return，**没有执行上面的清理和 loading 设置**。
- 因此在同一宿主动作下，旧成功横幅是否保留、页面是否进入 loading、`actionError` 是否清空，取决于 React 调度顺序。

**最小修复建议**

- 将宿主发起的扫描清理逻辑（重置 `registryRetried`、清反馈/错误、设置 loading）提取为共享入口，在判定为同轮去重前先执行统一状态迁移；或明确让两条来源统一采用同一种 silent/非 silent 语义。

### P2-4 预览台 `clean=1` 会覆盖 760px 定高，导致固定视口模拟失效

**位置**：`docs/ui-preview.html:14` 与 `docs/ui-preview.html:19`

**触发路径与影响**

- M3-b 将固定高度从 `#preview-root` 移到 `.preview-stage[data-viewport="fixed"]`。
- L19 的 `:root[data-clean="1"] .preview-stage` / `... .ss-root` 位于更后且选择器特异性更高，设置 `min-height:100vh`；当浏览器高度大于 760px 时，`min-height` 覆盖 `height:760px; max-height:760px`，舞台高度被撑到视口高度，固定 760px 模拟失效。
- 复现：打开 `docs/ui-preview.html?scenario=merged&clean=1`，浏览器高度 >760px，默认固定视口。

**最小修复建议**

- 增加 `:root[data-clean="1"] .preview-stage[data-viewport="fixed"]{min-height:0}` 及对应的 `.ss-root` 定高覆盖，或让 `data-clean` 规则只在非 fixed 视口生效。

### P2-5 预览台单个“撤销”按钮误用 Split 容器样式，左边框/圆角缺失

**位置**：`docs/ui-preview.html:17`、`:47`、`:307-317`

**触发路径与影响**

- `#owner-embedded-actions` 使用 `class="owner-split"`，但 `renderHostBar` 在其中只渲染一个撤销按钮（refresh 被过滤）。
- CSS `.owner-split button:first-child` 设置 `border-radius:7px 0 0 7px`，随后同特异性的 `button:last-child` 设置 `border-radius:0 7px 7px 0;border-left:0`，单按钮同时命中首尾，后者胜出，撤销按钮左侧无边框、左侧圆角消失。

**最小修复建议**

- 为单选动作容器使用独立类名，或补 `.owner-split button:only-child{border-radius:7px;border-left:1px solid #d1dcd5}`（深色对应色）。

### P2-6 预览台“v1 旧宿主模式”仅切换 `slimSetTopActions`，其余 v1.1 props 与宿主扫描控件仍保留，文案与实际画面不一致

**位置**：`docs/ui-preview.html:303-325`、`:336-341`

**触发路径与影响**

- 切到 v1 模式时只把 `slimSetTopActions` 设为 `null`，但仍传入 `slimHostRevision`、`slimSyncScanToken`、`slimScanMode`、`slimRequestHostRefresh`；真实旧 v1 宿主不会传这些 props。
- 状态条文案显示“v1 旧宿主：右侧留白（blankActions）”，但 `owner-scan-main`、`owner-scan-mode`、revision、v1 切换按钮仍在右侧可见；点击扫描按钮在 `both` 模式下仍会递增 token，子插件仍响应 v1.1 行为。
- 这不会破坏 `.ss-shell-top` 回退对比本身，但预览台不是完整的旧 v1 宿主模拟。

**最小修复建议**

- 按执行单若只需验证 `slimSetTopActions` 回退，可在文案中明确“仅关闭 slimSetTopActions 的局部模拟”；若要做完整 v1 对比，则在 v1 模式省略其余 `slim*` v1.1 props，并隐藏/禁用宿主扫描动作区，仅保留协议验证按钮可操作。

---

## 逐维度核验结论

### 1. 协议 v1.1 逐字段对齐

| 字段 | 子插件实现 | 真实宿主消费 | 结论 |
|---|---|---|---|
| `summary` | `client.js:291-296`、`:304` | `host:6670` | 对齐 |
| `summaryTitle` | `client.js:297-302`、`:305` | `host:6670` 作为 `title` | 对齐 |
| `loading` | `client.js:306` | 宿主 Split Button 未消费（`host:6698` 只看宿主自身 loading） | **不对齐，见 P1-1** |
| `busy` | `client.js:307`、`:313-322` | 未用于宿主 Split Button；用于 action disabled 时也只叠加宿主自身 busy | **不对齐，见 P1-1** |
| `refresh` | `client.js:308`，稳定 ref 转发（`:708-709`、`:1042`） | `host:6396` 优先取该函数 | 对齐 |
| `actions` | `client.js:309-325`，含 undo/refresh | `host:6668-6682` 过滤 refresh 后渲染 undo | 对齐；全页仅一个刷新按钮由宿主 Split Button 承担 |
| 刷新去重 | 子插件同时提供 `descriptor.refresh` 与 refresh action，宿主优先 `descriptor.refresh` | `host:6396` 优先 `refresh`，不会重复触发 | 对齐 |
| 卸载清理 | 仅 `useEffect(..., [])` cleanup `client.js:1077-1086` 调 `setter(null)`；描述符 effect 无 cleanup | `host:6379`、`:6742` 也会清空 | 对齐，无按钮闪烁式 cleanup |
| v1 回退 | `client.js:677` 仅 embedded 且函数时启用；`client.js:1046`、`:1108` 无 setter 时渲染紧凑 `.ss-shell-top` | `host:8431` blankActions 分支 | 对齐 |

### 2. 无限重渲染 / 闭包过期

- **无死循环**：`topActionsDescriptor` 的 `useMemo` 依赖为 `[relayTopActions, loading, busy, report, loadError, registryPending]`（`client.js:1047-1054`），不包含宿主传入的 setter；effect 依赖仅 `[topActionsDescriptor]`（`:1074`）。宿主因上报重渲染后，描述符引用不变，effect 不重跑。
- `stableHostRefreshRef` / `stableUndoRef` 通过 ref 转发最新闭包（`:708-709`、`:1042-1043`），宿主顶栏按钮不会拿到过期操作闭包。
- 存在 **P2-1** 的 setter 引用/清理问题；当前真实宿主因旧闭包仍调用稳定 React setter 而不暴露。
- `hostRevision` / `syncScanToken` 初始值写入 ref（`:703`），挂载不会多发一次请求；`busy` 变化会更新 `busyRef`（`:711`）。

### 3. 双刷 / 回弹 / 竞态

- 普通并发响应由 `requestSerial` 保护：`loadReport` 在 `client.js:734` 递增、`:740`/`:746` 校验；`operate` 开始于 `:832` 递增，作废先前 GET。
- 静默刷新成功保留筛选/勾选/抽屉/成功反馈（`:736`、`:743`），失败设置 `loadError`（`:747`），与执行单一致。
- `slimHostRevision` effect（`:1089-1094`）按执行单先更新 ref，再在 `busyRef.current` 时跳过；不会补刷，符合执行单第 86 行语义。
- `slimSyncScanToken` effect（`:1097-1104`）在 busy 时跳过，宿主发起路径不反调 `slimRequestHostRefresh`；技能页内部刷新仅在 embedded + `scanMode === 'both'` 时通知宿主（`:799-804`）。
- **无反向死循环**：宿主 `requestHostRefresh`（`host:6391`）只刷新插件页，不会再调用子插件刷新或递增 token。
- 存在 **P1-1** 的写操作竞态、**P2-2** 的 0ms 定时器双 GET 窗口、**P2-3** 的顺序相关 UI 语义差异。

### 4. 定高容器与预览台真渲染

- `client.js:64-71`：`.ss-root` 固定 `height:100%; max-height:100%; overflow:hidden`；`.ss-root.ss-embedded` `height:100%; min-height:0; flex:1 1 auto`；`.ss-shell-body` `flex:1 1 auto; min-height:0; overflow-y:auto`，是唯一滚动体。`.ss-root > *{flex-shrink:0}` 与 `.ss-shell-body` 同特异性但因后者在后而保留 `flex-shrink:1`。
- `docs/ui-preview.html:14`：fixed 模式 `.preview-stage` 760px 定高 → `.owner-tabs` `flex:0 0 auto` → `#preview-root` `flex:1 1 auto; min-height:0; overflow:hidden` → `.ss-root` `min-height:0; height:100%`。默认宽/窄舞台、浅/深色下静态链路成立，**未发现坍缩或双滚动条**。
- 已核验窄屏开关限制：预览台“窄屏”只给舞台设置 `max-width:620px`，浏览器视口宽度不变，因此触发的是 `@container skill-slim` 分支，**不会触发** `client.js:71` 的 `@media (max-width:720px)` 整页单滚动分支；真实窄窗口分支本身静态检查无双滚动条，但预览台的窄屏按钮不能替代真实窄视口验证。
- 预览事件监听：静态宿主按钮监听只在 `register` 中绑定一次（`ui-preview.html:343-357`）；`actionsNode` 每次 `replaceChildren()` 后为新按钮绑定，旧按钮随 DOM 移除不会累积；切换场景会整页 `reload()`；当前流程仅一次 `__previewMount`，未发现泄漏或重复绑定。
- 预览状态同步：宿主切换 v1/v1.1、`scanMode`、`revision` 后通过 `rerender()` 同步子组件；v1/v1.1 切换通过 `renderHostBar()` 与子插件 effect 双向更新，当前路径未发现状态脱节。
- 存在 **P2-4**（`clean=1` 覆盖定高）、**P2-5**（撤销按钮样式）、**P2-6**（v1 模拟保真度）。

### 5. 不可妥协红线

- **0 Agent 工具 / 不读会话**：本次 diff 未动 `lib/*`、`package.json`；`client.js` 无 `dsh-tools`、`schemastery`、`zod`、`typert`、`sessionQuery`、`registerTool` 等；前端仅请求同源相对路径 `api/skill-slim/*`（`client.js:6`、`:333`）。
- **零构建 ES2020**：`client.js` 为纯 IIFE + `React.createElement`，无 JSX、无构建依赖；`node --check client.js` 退出码 0；预览台 5 个内联脚本块全部通过语法解析。
- **测试导出只读冻结**：`client.js:1236-1251` 仍为 `Object.freeze`，主题与排序对象嵌套冻结；VM 实测 `Object.isFrozen(window.__skillSlimTestExports) === true`，新增 `normalizeScanMode`、`buildEmbeddedTopActionsDescriptor` 为纯函数，返回值包含预期 `summary/summaryTitle/loading/busy/refresh/actions`。
- **禁用模式扫描**：`client.js` 独立扫描 0 命中；`docs/ui-preview.html` 仅命中 `http://www.w3.org/2000/svg`（`ui-preview.html:62` 的 SVG 命名空间常量，不是网络请求），无 `window.confirm`、`eval`、`new Function`、`innerHTML`、`dangerouslySetInnerHTML`、`child_process`、外网 `fetch` 或外链资源。

---

## 验证记录与限制

- `node --check client.js`：退出码 0。
- 预览台 5 段内联脚本解析：5/5 通过。
- VM 只读加载 `client.js`：`__skillSlimTestExports` 冻结；`normalizeScanMode('both') === 'both'`、其他值归一为 `'current'`；描述符动作为 `undo`、`refresh`。
- `client.js` 禁用模式扫描：0 命中。
- `node scripts/verify.cjs --syntax-only` 与 `node --test test/client.test.js` 在当前只读沙箱中因 `spawnSync` / 子进程启动返回 `EPERM` 无法独立重跑；这是沙箱限制，不是代码失败。现有 `test/client.test.js` 也尚未覆盖 `normalizeScanMode`、`buildEmbeddedTopActionsDescriptor` 及 v1.1 状态流，建议后续由 Track A 补充回归用例。

## 范围外事实核对

当前工作树 `git status --short` 显示 `docs/ROADMAP.md` 与 `docs/HANDOFF.md` 也有未提交修改，而 `docs/任务单5-TrackB-M3b交付回执.md:11` 声称“未触碰”这两个文件。该事实不属于 `client.js` / `docs/ui-preview.html` 的代码逻辑问题，也可能是指挥塔在 M3-b 阶段的同步文档修改；建议合入前由指挥塔确认归属，若确为执行方越界修改则需按白名单规则处理。
