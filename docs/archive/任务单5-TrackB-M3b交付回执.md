# 任务单 5（Track B）交付回执：M3-b 协议 v1.1 适配与离线预览台升级

## 1. 改动文件清单（严格白名单）

| 文件 | 类型 | 说明 |
| --- | --- | --- |
| `client.js` | 修改 | 接入跨插件嵌入协议 v1.1（顶栏单排接力 / 静默刷新 / 联合体检联动），仍为 ES2020 纯 `React.createElement` IIFE、零构建、零新增依赖 |
| `docs/ui-preview.html` | 修改 | `merged` 场景模拟宿主壳升级为协议 v1.1（宿主顶栏 + Split Button + 协议验证按钮 + 定高视口布局） |
| `docs/任务单5-TrackB-M3b交付回执.md` | 新建 | 本回执 |

未触碰：`lib/*`、`test/*`、`scripts/*`、`package.json`、`cordis.patch.yml`、`icon.svg`、`README.md`、`docs/HANDOFF.md`、`docs/ROADMAP.md`、`F:\工作区\dsh-plugin-slim`（只读参考）、`~/.dsh`。

## 2. 协议 v1.1 实现要点

### 2.1 props 识别（向后兼容 v1）

- `embedded = props.slimEmbedded === true || props.embedded === true`
- `switchTab`：优先 `slimSwitchTab`，回退 `switchTab`，否则 `null`
- `setTopActions = embedded && typeof props.slimSetTopActions === 'function' ? … : null`
- `hostRevision` / `syncScanToken`：仅接受有限 number，否则 0
- `scanMode = normalizeScanMode(props.slimScanMode)`（仅 `'both'` 视为联合体检，其余一律 `'current'`）
- `requestHostRefresh = embedded && typeof props.slimRequestHostRefresh === 'function' ? … : null`

### 2.2 单排顶栏接力

- `setTopActions` 存在时**隐藏本组件 `.ss-shell-top`**，`.ss-shell-body` 直接占满 `.ss-root.ss-embedded` 定高容器；宿主全页只留 1 个「重新体检 / 联合体检」。
- 描述符由纯函数 `buildEmbeddedTopActionsDescriptor(input)` 构造：`summary`（加载中… / 注册表初始化中… / 常驻 ~X tokens · 已省 ~Y tokens / 体检失败 · 可重新体检）、`summaryTitle`（常驻数、已休眠数、总数、框架提示 tokens）、`loading`、`busy`、`refresh`、`actions[undo, refresh]`。
- `stableHostRefreshFn` / `stableUndoFn` 为 `useRef` 一次性创建的稳定引用，内部转发到 `hostRefreshRef.current` / `undoRef.current`（每渲染写入最新闭包），避免宿主按钮拿到过期闭包。

### 2.3 防死循环（关键）

- 描述符用 `useMemo` 缓存，依赖仅 `[relayTopActions, loading, busy, report, loadError, registryPending]`；**宿主重渲染（`setTopActions` 引用变化）不会构造新对象**。
- 上报 effect 另有签名闸门：`embeddedTopActionsSignature(descriptor)`（summary / summaryTitle / loading / busy / 各 action 的 key、label、disabled、title）未变则**不调用** `setTopActions`；只有展示字段或禁用状态真正变化才上报。
- **绝不在描述符更新 effect 的 cleanup 中置 `null`**；仅在 `useEffect(..., [])` 卸载 cleanup 中 `try { setter(null) } catch (_) {}`（同时清理同轮去重定时器）。宿主从 v1.1 切回 v1（setter 消失）时，用最近一次真实 setter 补发一次 `null`，避免宿主残留陈旧按钮。

### 2.4 防双刷 / 防回弹

- `sameTurnScanSourceRef`（`'' | 'hostRefresh' | 'syncToken'`，`setTimeout(…, 0)` 兜底清空，卸载 `clearTimeout`）：
  - `hostRefresh`（`descriptor.refresh()`）触发时若标记为 `'syncToken'` → 清空标记并**跳过**本次拉取；否则置 `'hostRefresh'` 并拉取。
  - `syncToken`（`slimSyncScanToken` 递增）触发时若标记为 `'hostRefresh'` → 清空并跳过；否则置 `'syncToken'` 并拉取。
  - 同源连续两次调用不被误去重。
- 宿主发起的两条路径**绝不回调** `slimRequestHostRefresh()`；只有技能页内部主动刷新（错误横幅重试、注册表提示条、首屏失败、旧宿主回退顶栏）在 `embedded && scanMode === 'both' && requestHostRefresh` 时才通知宿主，且 `try/catch` 包裹。
- `slimHostRevision` / `slimSyncScanToken` 初值写入 ref（挂载不多发请求）；`busyRef.current` 有在途写操作时跳过，不打断写盘。
- 静默刷新走 `loadReport({ keepSelection: true, silent: true })`：已有报告时不置 loading 骨架，保留筛选、勾选、抽屉与成功反馈；失败仍诚实写入 `loadError`。

### 2.5 红线

- `window.__skillSlimTestExports` 补充导出纯函数 `normalizeScanMode`、`buildEmbeddedTopActionsDescriptor`（无副作用，导出对象仍 `Object.freeze`）。
- 定高容器未破坏：`.ss-root.ss-embedded{height:100%;min-height:0;flex:1 1 auto;overflow:hidden}`，`.ss-shell-body` 仍是唯一滚动区。
- 禁用模式扫描 0 命中（无 dsh-tools / sessions:read / window.confirm / eval / new Function / innerHTML / dangerouslySetInnerHTML / child_process / 外网 URL）。

## 3. 预览台验证步骤（`docs/ui-preview.html`，零外网）

1. 打开页面 → 场景选「已合体双 Tab」：宿主条左侧「插件 | 技能」，右侧出现技能页上报的 `summary`（悬停看 `summaryTitle`）、撤销按钮与宿主 Split Button；技能页自身 `.ss-shell-top` 隐藏（单排顶栏）。
2. 点「切换 v1 旧宿主模式」：宿主条右侧留白（blankActions），技能页回退显示紧凑 `.ss-shell-top`；再点「切回 v1.1 接力宿主」恢复单排接力。
3. 先在技能页勾选若干技能 / 输入搜索词 / 打开详情抽屉，再点「模拟插件写操作（revision +1）」：`#preview-status` 提示 revision 递增，技能页静默重拉，筛选、勾选、抽屉与成功反馈均保持。
4. 点 Split Button 右侧「模式：仅体检当前页 / 联合体检」切换 `slimScanMode`；联合体检下点主按钮触发模拟 `runFamilyScan('both')`（token +1 与 `descriptor.refresh()` 同轮去重，只拉一次）。
5. 联合体检模式下点技能页内「立即重新体检 / 重试」：`#preview-status` 提示「主壳收到 slimRequestHostRefresh()」；切回「仅体检当前页」后不再回调宿主。
6. 在技能卡片点「管理插件」：`#preview-status` 提示 `slimSwitchTab('plugins', {"ownerPlugin":…})` 及参数。
7. 切「定高 Electron 视口（760px）」+ 浅/深色 + 宽/窄屏：宿主条 `flex:0 0 auto`、`#preview-root` `flex:1 1 auto; min-height:0`，无溢出、无双滚动条。

## 4. 自检命令与输出摘要

```powershell
node scripts/verify.cjs
```

- 语法检查（`node --check`，含 `client.js`）：全部通过。
- 禁用模式扫描（lib/*.js + client.js）：0 命中。
- 单元测试：`tests 95 / pass 93 / fail 0 / skipped 2`，结尾输出「[skill-slim] 单元测试全部通过。」，进程退出码 0。
- 另：`node --check client.js` 与 `docs/ui-preview.html` 全部 5 段内联脚本解析校验均通过（预览台改动后再次确认）。
