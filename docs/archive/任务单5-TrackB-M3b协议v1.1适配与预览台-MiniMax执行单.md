# 任务单 5（Track B · MiniMax）：M3-b 跨插件嵌入协议 v1.1 适配与离线预览台升级

## 1. 背景与事实依据

- 目标仓库：`f:\工作区\dsh-skill-slim`
- 唯一真相源：`docs/ROADMAP.md`（第 3 节「跨插件嵌入协议 v1.1」）、`docs/HANDOFF_SPEC.md`（不可妥协红线）
- 姊妹宿主壳（只读参考，严禁修改）：`F:\工作区\dsh-plugin-slim\client.js`（已在 M3-a 完结 `plugin-slim.tabs` 宿主壳实现）
- 宿主在 `renderSlot('plugin-slim.tabs', ownerProps, { only: activeFamilyTab })` 传入的 8 个 `slim*` props（全部只读读取）：
  ```js
  {
    slimEmbedded: true,
    slimHostVersion: '0.4.x',
    slimSwitchTab: function (tabId, opts) {},       // e.g. ('plugins', { ownerPlugin })
    slimSetTopActions: function (descriptor) {},    // 接收顶栏动作描述符或 null
    slimHostRevision: 0,                            // 插件页写操作成功后递增
    slimSyncScanToken: 0,                           // 触发联合体检时递增
    slimScanMode: 'current' | 'both',               // 宿主当前扫描模式
    slimRequestHostRefresh: function () {},         // 技能页在 both 模式主动刷新时通知宿主刷新
  }
  ```
- 宿主 `dsh-plugin-slim/client.js` 消费 `slimSetTopActions(descriptor)` 的真实逻辑：
  - `setEmbeddedTopActions(descriptor && typeof descriptor === 'object' ? descriptor : null)`（对象引用变化即触发宿主重渲染）。
  - `embeddedRefreshAction()` 优先取 `descriptor.refresh`（函数），其次取 `descriptor.actions` 中 `icon === 'refresh' || key === 'refresh'` 的 `onClick`。
  - `embeddedActionsNode()` 渲染 `descriptor.summary`（带 `title: descriptor.summaryTitle`）以及 `descriptor.actions` 中**除 `icon === 'refresh' || key === 'refresh'` 外**的按钮（如 `undo`）；刷新按钮由宿主 Split Button 统一渲染，全页只留 1 个「重新体检 / 联合体检」。
  - `runFamilyScan('both')` 会依次执行：宿主 `refresh()` → `setSyncScanToken(n + 1)` → 调用 `embeddedRefreshAction()`。在真实 React 异步批处理与同步渲染器下，`slimSyncScanToken` 更新与 `descriptor.refresh()` 调用先后顺序均可出现。
  - 若旧版子插件未传 `slimSetTopActions`，宿主右侧留白（`blankActions: true`）。

## 2. 严格文件写入白名单

- **仅允许修改 / 新建**：
  1. `f:\工作区\dsh-skill-slim\client.js`
  2. `f:\工作区\dsh-skill-slim\docs\ui-preview.html`
  3. `f:\工作区\dsh-skill-slim\docs\任务单5-TrackB-M3b交付回执.md`
- **严禁触碰**：`lib/*`、`test/*`、`scripts/*`、`package.json`、`cordis.patch.yml`、`icon.svg`、`README.md`、`docs/HANDOFF.md`、`docs/ROADMAP.md`、`F:\工作区\dsh-plugin-slim`、`~/.dsh` 及其他任何文件。

## 3. 必须交付项与契约

### 3.1 `client.js` 接入协议 v1.1（保持 ES2020 纯 `React.createElement` IIFE、零构建、零新增依赖）

1. **完整识别协议 v1.1 props 并向后兼容 v1**：
   - `embedded = props.slimEmbedded === true || props.embedded === true`
   - `switchTab = typeof props.slimSwitchTab === 'function' ? props.slimSwitchTab : (typeof props.switchTab === 'function' ? props.switchTab : null)`
   - `setTopActions = embedded && typeof props.slimSetTopActions === 'function' ? props.slimSetTopActions : null`
   - `hostRevision = typeof props.slimHostRevision === 'number' && isFinite(props.slimHostRevision) ? props.slimHostRevision : 0`
   - `syncScanToken = typeof props.slimSyncScanToken === 'number' && isFinite(props.slimSyncScanToken) ? props.slimSyncScanToken : 0`
   - `scanMode = normalizeScanMode(props.slimScanMode)`（仅 `'both'` 返回 `'both'`，其余一律 `'current'`）
   - `requestHostRefresh = embedded && typeof props.slimRequestHostRefresh === 'function' ? props.slimRequestHostRefresh : null`

2. **`slimSetTopActions` 单排顶栏接力与零死循环**：
   - 当 `setTopActions` 存在时：
     - **隐藏本组件自身的 `.ss-shell-top`**（避免双顶栏与重复撤销/刷新按钮；`.ss-shell-body` 直接占满 `.ss-root.ss-embedded` 定高容器）。
     - 通过稳定签名/引用向 `setTopActions` 上报描述符（仅当展示字段或禁用状态真正变化时才构造新对象并上报，绝不在每次渲染无条件新建对象触发无限重渲染循环）：
       ```js
       {
         summary: '...',         // 简洁中文摘要：如 '加载中…' / '注册表初始化中…' / '常驻 ~X tokens · 已省 ~Y tokens'（无报告报错时给出简洁提示）
         summaryTitle: '...',    // 完整悬停说明（含常驻技能数、已休眠数、框架提示等）
         loading: loading,
         busy: busy,
         refresh: stableHostRefreshFn,
         actions: [
           {
             key: 'undo',
             icon: 'undo',
             label: busy === 'undo' ? '撤销中…' : '撤销',
             disabled: loading || Boolean(busy) || !snapshot,
             title: snapshot ? ('撤销：' + (snapshot.summary || '最近一次修改')) : '当前没有可撤销的快照',
             onClick: stableUndoFn,
           },
           {
             key: 'refresh',
             icon: 'refresh',
             label: loading ? '体检中…' : '重新体检',
             disabled: loading || Boolean(busy),
             onClick: stableHostRefreshFn,
           },
         ],
       }
       ```
     - `stableHostRefreshFn` / `stableUndoFn` 通过 ref 转发最新闭包，避免闭包过期。
     - **仅在组件真正卸载时**（`useEffect(..., [])` 的 cleanup）安全调用 `setTopActionsRef.current(null)`（`try/catch` 包裹）；**绝不在描述符更新 effect 的 cleanup 中置 `null`**（防止按钮闪烁或重渲染抖动）。
   - 当 `embedded && !setTopActions`（协议 v1 旧宿主）：保持原有紧凑 `.ss-shell-top` 渲染，零功能回退。
   - 当 `!embedded`（独立态）：保持原样，绝不调用 `slimSetTopActions`。

3. **`slimHostRevision` 静默刷新**：
   - 挂载时将初始 `hostRevision` 记录到 `lastHostRevisionRef`（不因初始值非 0 而多发一次请求）。
   - 仅当 `embedded && hostRevision !== lastHostRevisionRef.current` 且 `hostRevision > 0` 时更新 ref：若当前没有在途写操作（`!busyRef.current`），调用 `loadReport({ keepSelection: true, silent: true })` 静默重新拉取 `api/skill-slim/report`（`silent: true` 且已有 `report` 时不把页面重置为 loading 骨架，保留筛选、勾选、抽屉与成功反馈，失败时诚实更新 `loadError`）。

4. **`slimSyncScanToken`、`descriptor.refresh()` 与 `slimScanMode === 'both'` 联动（严格防双刷、防回弹）**：
   - **宿主发起的刷新**（`descriptor.refresh()`）：
     - 重置 `registryRetried.current = false`，调用技能报告刷新，**绝不回调 `slimRequestHostRefresh()`**（避免宿主已刷新自己后又被反调二次刷新）。
   - **宿主 `slimSyncScanToken` 递增**：
     - 挂载时将初始 `syncScanToken` 记录到 `lastSyncScanTokenRef`（不触发额外请求）。
     - 当 `embedded && syncScanToken > 0 && syncScanToken !== lastSyncScanTokenRef.current` 时，更新 ref 并触发静默刷新（同样不反调 `slimRequestHostRefresh()`，若当前 `busyRef.current` 有在途写操作则跳过不打断写盘）。
   - **同轮跨源去重（核心防坑）**：
     - 宿主 `runFamilyScan('both')` 会同轮触发 `setSyncScanToken(n+1)` 与 `descriptor.refresh()`，两者先后顺序随 React 批处理/同步渲染器而变。
     - 维护 `sameTurnScanSourceRef`（值为 `'' | 'hostRefresh' | 'syncToken'`，配 `setTimeout(..., 0)` 兜底清空，卸载时 `clearTimeout`）：
       - `hostRefresh` 触发时若 `sameTurnScanSourceRef.current === 'syncToken'`，清空标记并直接跳过本次重复拉取；否则置 `'hostRefresh'` 并拉取。
       - `syncToken` 触发时若 `sameTurnScanSourceRef.current === 'hostRefresh'`，清空标记并直接跳过本次重复拉取；否则置 `'syncToken'` 并拉取。
       - 同源连续两次调用（如连续点两次 `hostRefresh` 或连续两次 `syncToken` 递增）不被误去重。
   - **技能页内部主动刷新**（错误横幅「重试 / 重新体检」、注册表提示条「立即重新体检」、首屏失败「重新体检」、旧宿主回退 `.ss-shell-top`「重新体检」）：
     - 若 `embedded && scanMode === 'both' && requestHostRefresh`，刷新技能报告的同时 `try { requestHostRefresh() } catch (_) {}` 通知宿主同步刷新插件页；
     - `scanMode === 'current'` 或独立态绝不调用 `requestHostRefresh`。

5. **只读测试导出与不可妥协红线**：
   - `window.__skillSlimTestExports` 补充导出纯函数 `normalizeScanMode` 与 `buildEmbeddedTopActionsDescriptor`（均为纯函数、无副作用、保持 `Object.freeze`）。
   - 严禁出现任何禁用模式：`@deepseek-ai/dsh-tools`、`sessions:read`、`window.confirm`、`eval(`、`new Function`、`innerHTML`、`dangerouslySetInnerHTML`、`child_process`、外网 URL / `fetch('http...')`。
   - 严禁破坏定高容器（`.ss-root.ss-embedded` 保持 `height: 100%; min-height: 0; flex: 1 1 auto; overflow: hidden;`、`.ss-shell-body` 为唯一滚动区）。

### 3.2 `docs/ui-preview.html` 离线预览台同步升级（零外网依赖）

- 升级 `merged` 场景的模拟宿主壳（`#owner-tabs` 及其脚本）：
  1. 呈现模拟协议 v1.1 宿主顶栏：左侧「插件 | 技能」标识 + 右侧承接 `slimSetTopActions` 上报的 `summary`、撤销按钮（与真实技能页快照联动）以及宿主 Split Button（切换 `slimScanMode`: `仅体检当前页` / `联合体检`，点击触发模拟宿主 `runFamilyScan`）；
  2. 提供可点击的协议验证小按钮（均在模拟宿主条内，仅 `merged` 场景可见）：
     - 「模拟插件写操作（revision +1）」→ 递增 `slimHostRevision`，直观展示技能页静默重拉且不清空筛选/勾选；
     - 「切换 v1 旧宿主模式」→ 切换是否传递 `slimSetTopActions`，直观对比 v1.1 单排接力（隐藏 `.ss-shell-top`）与 v1 旧宿主回退（显示紧凑 `.ss-shell-top`）；
  3. 当技能页触发 `slimRequestHostRefresh` 或 `slimSwitchTab('plugins', { ownerPlugin })` 时，通过 `#preview-status` 清晰提示收到的调用与参数；
  4. 确保在「定高 Electron 视口（760px）」下，模拟宿主条（`flex: 0 0 auto`）+ `#preview-root`（`flex: 1 1 auto; min-height: 0`）不溢出、无双滚动条、浅/深色与宽/窄屏均正常。

## 4. 自检与交付回执

- 完成后运行 `node scripts/verify.cjs` 确认语法检查、禁用模式扫描与现有单测全通过。
- 写交付回执到 `docs/任务单5-TrackB-M3b交付回执.md`，包含：改动文件清单、协议 v1.1 实现要点（含防死循环与防双刷机制）、预览台验证步骤、自检命令与输出摘要。
