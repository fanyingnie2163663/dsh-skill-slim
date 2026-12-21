# 任务单 5（Track A2 · DeepSeek）：M3-b 补齐 `dsh-skill-slim` 协议 v1.1 交互与合体单测

## 1. 背景与事实依据

- 目标仓库：`f:\工作区\dsh-skill-slim`
- `client.js` 已完成跨插件嵌入协议 v1.1 适配与 Track C 审计 P1/P2 修复，包含：
  - 纯函数导出（`window.__skillSlimTestExports`）：`normalizeScanMode`、`buildEmbeddedTopActionsDescriptor`（连同既有导出均 `Object.freeze`）；
  - 嵌入态 props：`slimEmbedded`（兼容 `embedded`）、`slimSwitchTab`（兼容 `switchTab`）、`slimSetTopActions`、`slimHostRevision`、`slimSyncScanToken`、`slimScanMode`、`slimRequestHostRefresh`；
  - 单排顶栏接力：收到 `slimSetTopActions` 时隐藏自身 `.ss-shell-top`、按签名去重稳定上报描述符（不触发死循环）、卸载时调用最新 setter 清 `null`；未收到 `slimSetTopActions` 时平滑保留紧凑 `.ss-shell-top`；
  - 静默刷新与防双刷防竞态：
    - `slimHostRevision` 初值不额外发请求，变更后静默重拉（保留筛选、勾选、抽屉与成功反馈），在途写操作（`busy`）时不打断；
    - `slimSyncScanToken` 与 `descriptor.refresh()` 经统一入口 `runHostTriggeredScan` 做 120ms 跨源去重（无论谁先到均只发 **1 次** `GET api/skill-slim/report`、行为语义一致、且绝不反调 `slimRequestHostRefresh`）；同源连续两次触发不被误去重；
    - 技能页内部主动刷新在 `embedded && slimScanMode === 'both'` 时调用 `slimRequestHostRefresh()`，在 `current` 或独立态绝不调用；
    - 在途写操作（`busy`）期间，`descriptor.refresh()`、内部 `refresh()` 与报错横幅「重试」按钮均被保护，绝不发起并发 GET 覆盖写结果或吞没写失败 `actionError`。

## 2. 严格文件写入白名单

- **仅允许修改 / 新建**：
  1. `f:\工作区\dsh-skill-slim\test\client.test.js`
  2. `f:\工作区\dsh-skill-slim\docs\任务单5-TrackA-M3b单测回执.md`
- **严禁触碰**：`client.js`、`docs/ui-preview.html`、`lib/*`、`scripts/*`、`package.json`、`F:\工作区\dsh-plugin-slim`、`~/.dsh` 及其他任何文件。
- 必须保持完全自包含，不得硬编码读取外部仓库路径。

## 3. 需要补充的测试覆盖（保留原有 4 条测试，向 `test/client.test.js` 追加）

请引入一个轻量同步 React hook harness（支持 `useState` / `useEffect` / `useMemo` / `useRef`、支持 `rerender(nextProps)` 与 `unmount()`，并做 Rules of Hooks 数量一致性校验），覆盖以下场景：

1. **纯函数与冻结导出**：
   - `window.__skillSlimTestExports` 保持冻结；
   - `normalizeScanMode('both') === 'both'`，其余（`'current'` / `''` / `null` / `undefined` / `'bogus'`）均返回 `'current'`；
   - `buildEmbeddedTopActionsDescriptor` 覆盖：加载中（无报告）、注册表初始化中（`registryPending`）、正常报告（含 `summary`/`summaryTitle` 与快照 `undo` 可用/禁用态）、加载失败无报告；返回 `refresh` 函数与 `actions[undo, refresh]`。

2. **协议 v1.1 `slimSetTopActions` 单排顶栏接力、防死循环与卸载清理**：
   - 嵌入态传入 `slimSetTopActions`：
     - 渲染树中**不出现** `.ss-shell-top`；
     - 首次挂载 + 报告返回后上报描述符，包含最新 `summary`、`summaryTitle`、`refresh`、`actions`（`undo` 随 `latestSnapshot` 切换 `disabled`）；
     - 即使宿主每次重渲染传入**新的 inline `slimSetTopActions` 函数引用**且报告字段未变，也不发生无限重渲染或重复调用 setter；
     - 真正 `unmount()` 时调用**最新** setter 传入 `null`。
   - 嵌入态不传 `slimSetTopActions`（协议 v1 旧宿主）：
     - 渲染紧凑 `.ss-shell-top`（含摘要 pill、撤销、重新体检），不报错。
   - 独立态（`slimEmbedded: false`）：
     - 渲染完整 `.ss-shell-top`，绝不调用 `slimSetTopActions`。

3. **`slimHostRevision` 静默刷新与状态保留**：
   - 挂载时初始 `slimHostRevision: 2` → 仅执行 1 次初始 `GET api/skill-slim/report`（不因非 0 初值重复拉取）；
   - 勾选技能 / 输入搜索词 / 打开详情抽屉后，将 `slimHostRevision` 递增至 `3` → 触发静默重拉 `GET api/skill-slim/report`（总计第 2 次），**筛选词、勾选态与详情抽屉均保持不丢失**。

4. **`slimSyncScanToken` 与 `descriptor.refresh()` 双向顺序跨源防双刷（核心）**：
   - **顺序 A（真实 React 批处理顺序）**：先调用 `descriptor.refresh()`，再立即 `rerender` 递增 `slimSyncScanToken`（0 → 1）→ 严格只发起 **1 次** `GET api/skill-slim/report`，且**绝不回调** `slimRequestHostRefresh()`；
   - **顺序 B（同步渲染顺序）**：先 `rerender` 递增 `slimSyncScanToken`（1 → 2），再立即调用 `descriptor.refresh()` → 同样严格只发起 **1 次** `GET api/skill-slim/report`，且**绝不回调** `slimRequestHostRefresh()`；
   - **单源与同源连点**：单独调用 `descriptor.refresh()` 触发 1 次 GET；连续两次调用 `descriptor.refresh()`（或单独连续两次递增 `slimSyncScanToken`）触发 2 次 GET（不被误去重）；
   - 等同轮 120ms 窗口过后再次触发，正常拉取。

5. **`slimScanMode === 'both'` 内部刷新通知宿主**：
   - 在 `slimScanMode: 'both'` 下，通过页面内主动刷新入口（如 `registryComplete: false` 提示条「立即重新体检」或错误横幅「重试」/「重新体检」）触发刷新 → 既拉取 `api/skill-slim/report`，又调用 `slimRequestHostRefresh()` 1 次；
   - 在 `slimScanMode: 'current'` 下同样点击内部刷新 → 只拉取 `api/skill-slim/report`，**绝不调用** `slimRequestHostRefresh()`。

6. **P1-1 写操作 `busy` 保护回归（防止并发 GET 打断写盘或吞错）**：
   - 发起技能休眠 `POST api/skill-slim/toggle`（Promise 挂起模拟在途 `busy`）；
   - 在途期间依次尝试触发：`descriptor.refresh()`、递增 `slimHostRevision`、递增 `slimSyncScanToken` → **全部被跳过，0 次额外 GET 发出**；
   - 若此前已有 `loadError` 横幅，在途期间横幅「重试」按钮 `disabled === true`；
   - POST 返回失败（如 `409 SKILL_CONFLICT`）后，`actionError` 正确显示且不被旧请求清掉。

7. **跨 Tab `ownerPlugin` 跳转与 v1 遗留 props 兼容**：
   - 插件附带只读技能点击「去插件管理停用」→ 调用 `slimSwitchTab('plugins', { ownerPlugin: 'superpowers-dsh' })`；
   - 传入旧版 `{ embedded: true, switchTab }` 同样识别为嵌入态并正确回调 `switchTab`。

## 4. 自检与交付回执

- 如沙箱允许执行命令，运行 `node scripts/verify.cjs` 验证全量通过；若受 Windows ACL 沙箱限制无法起子进程，如实在回执中说明（绝不虚报结果），由指挥塔统一复验。
- 将回执写入 `docs/任务单5-TrackA-M3b单测回执.md`。
