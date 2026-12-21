# 任务单 5（Track A2 · DeepSeek）M3-b 单测补齐交付回执

## 1. 交付范围

- 仓库：`f:\工作区\dsh-skill-slim`
- 实际修改/新建文件：
  1. `test/client.test.js`（保留原有 4 条测试，追加 M3-b 单测与轻量同步 React hook harness）
  2. `docs/任务单5-TrackA-M3b单测回执.md`（本回执）
- 未修改 `client.js`、`docs/ui-preview.html`、`lib/*`、`scripts/*`、`package.json` 或其他任何文件；未触碰 `~/.dsh`。

## 2. 新增测试基础设施

在 `test/client.test.js` 内新增完全自包含的测试辅助：

- `createHookHarness()`：同步 React hook harness，支持 `useState` / `useEffect` / `useMemo` / `useRef`、`rerender(nextProps)`、`flush()`、`unmount()`；
  - 校验每次渲染的 hook 数量与 hook kind 顺序一致（Rules of Hooks 校验）；
  - 检测可能的无限重渲染循环（单次 flush 最多 100 轮渲染上限保护）。
- 轻量虚拟 DOM 树查询/事件触发工具：`findNodesByClass`、`textContent`、`findButton`、`collectNodes`、`clickNode`。
- `createFetchMock()`：记录 `GET api/skill-slim/report` / `POST api/skill-slim/toggle` 调用次数，支持挂起 Promise 模拟在途写操作与返回 409 错误。
- `makeReport()` / `makeSkill()` 与 `mountPage()`：通过真实 `plugin.apply(ctx)` 插槽注册路径挂载 `EmbeddedSkillPage` / `StandaloneSkillPage`。
- `loadClientSandbox(options)` 扩展为可注入 `fetch` 等测试依赖，对原有 4 条测试保持向后兼容。

## 3. 覆盖场景对照

1. **M3b-1 纯函数与冻结导出**
   - 校验 `window.__skillSlimTestExports` 冻结及新导出存在；
   - `normalizeScanMode('both') === 'both'`，`'current'` / `''` / `null` / `undefined` / `'bogus'` 均归一为 `'current'`；
   - `buildEmbeddedTopActionsDescriptor` 覆盖加载中、`registryPending`、正常报告（`summary` / `summaryTitle`、快照可用/不可用下 `undo` 禁用态、`busy` 态）、加载失败无报告、空报告；校验 `refresh` 与 `actions[undo, refresh]` 回调及 disabled/label/title。

2. **M3b-2 协议 v1.1 单排顶栏接力、防死循环、卸载清理与降级**
   - 嵌入态传入 `slimSetTopActions`：不渲染 `.ss-shell-top`；上报最新摘要与动作；报告更新后 `summary` 与 `undo` 禁用态随 `latestSnapshot` 刷新；
   - 宿主多次传入新的 inline `slimSetTopActions` 且报告字段未变：不重复调用 setter、每次 rerender 仅渲染一次（无死循环）；
   - `unmount()` 时由最新 setter 收到 `null`（且仅一次）；
   - 未传 `slimSetTopActions` 的协议 v1 旧宿主：渲染紧凑 `.ss-shell-top`（含摘要 pill、撤销、重新体检）；
   - 独立态：渲染完整 `.ss-shell-top`（品牌头、零工具徽标），绝不调用 `slimSetTopActions`。

3. **M3b-3 `slimHostRevision` 静默刷新**
   - 初始 `slimHostRevision: 2` 仅产生 1 次初始 `GET report`；
   - 勾选技能、输入搜索词、打开详情抽屉后递增至 `3`，触发第 2 次 `GET report`，搜索词、勾选态、抽屉全部保留。

4. **M3b-4 `slimSyncScanToken` 与 `descriptor.refresh()` 跨源防双刷**
   - 顺序 A（先 `descriptor.refresh()` 再 rerender 递增 token 0→1）仅 1 次额外 GET，且不回调 `slimRequestHostRefresh`；
   - 顺序 B（先 rerender token 1→2 再 `descriptor.refresh()`）同样仅 1 次额外 GET，且不回调宿主；
   - 单次 `descriptor.refresh()` 触发 1 次；连续两次 `descriptor.refresh()` 或连续两次递增 token 触发 2 次（不误去重）；
   - 120ms 窗口过后再次触发正常拉取（额外等待 150ms 验证）；
   - 全场景断言 `slimRequestHostRefresh` 调用次数为 0。

5. **M3b-5 `slimScanMode === 'both'` 内部刷新通知宿主**
   - `registryComplete: false` 提示条点击「立即重新体检」：`both` 模式下拉取 `GET report` 且调用 `slimRequestHostRefresh()` 1 次；`current` 模式下只拉取报告，调用 0 次。

6. **M3b-6 写操作 `busy` 保护回归**
   - 先制造持久 `loadError` 横幅并验证「重试」按钮可用；
   - 发起挂起的 `POST api/skill-slim/toggle` 后，在途依次调用 `descriptor.refresh()`、递增 `slimHostRevision`、递增 `slimSyncScanToken`，断言 0 次额外 GET；
   - 在途期间「重试」按钮 `disabled === true`；
   - POST 返回 `409 SKILL_CONFLICT` 后 `actionError` 正确显示（标题、安全未改动提示），并再次结算后仍保留。

7. **M3b-7 跨 Tab `ownerPlugin` 与遗留 props 兼容**
   - 插件附带只读技能点击「去插件管理停用」→ `slimSwitchTab('plugins', { ownerPlugin: 'superpowers-dsh' })`；
   - 传入旧版 `{ embedded: true, switchTab }` 同样识别为嵌入态（`.ss-root.ss-embedded`）并回调 `switchTab` 传递 `ownerPlugin`。

## 4. 自检执行情况（如实记录）

- 已尝试执行：`node --test test/client.test.js`（工作目录 `f:\工作区\dsh-skill-slim`）。
- 沙箱在命令启动前即失败，未实际运行任何 Node 进程，输出原文：
  ```
  Error: sandbox-local: windows-acl workspace grant failed: Win32Error: SetNamedSecurityInfoW failed (Win32 5): grantWrite(F:\工作区\dsh-skill-slim). The command did not run; check that the current user can change permissions on the workspace and temp directories, or run with danger-full-access.
  ```
- 因此 **未执行** `node scripts/verify.cjs`，也**未能本地执行**新增单测；以上编译/运行结果均未虚报验证结论，需由指挥塔在可执行子进程的环境中统一运行 `node scripts/verify.cjs` 复验。
- 代码已做人工静态复核（语法、hook 顺序、异步微任务与 120ms 去重时序、跨 realm 断言对象处理）。

## 5. 备注

- 新增测试未引入任何第三方依赖，未读取外部仓库路径，完全自包含于 `test/client.test.js`。
- 新增测试使用真实 `setTimeout` 验证 120ms 窗口（仅等待 150ms），未使用伪造计时器，无残留定时器：所有挂载实例在测试末尾均执行 `unmount()` 以清理客户端内部定时器。
