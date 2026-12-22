# 任务单 7（Track B2 · MiniMax）交付回执：M4 插件推荐卡方案 A

- 执行单：`docs/任务单7-TrackB-M4插件推荐卡方案A-MiniMax执行单.md`
- 仓库：`f:\工作区\dsh-skill-slim`
- 交付时间：2026-12-22

## 1. 实际改动文件（严格遵守白名单）

| 文件 | 类型 | 说明 |
| --- | --- | --- |
| `client.js` | 修改 | 单装顶栏去掉占位双 Tab；新增方案 A 轻量推荐卡 `PluginPromoCard`；页脚恢复入口改名；单装降级改为恢复并聚焦推荐卡 |
| `docs/ui-preview.html` | 修改 | `uninstalled` 场景按钮文案改为「未装轻装 · 插件」；「重置演示」同时清掉持久化的「不再提示」标记 |
| `docs/任务单7-TrackB-M4插件推荐卡方案A-MiniMax回执.md` | 新建 | 本回执 |

未触碰 `lib/*`、`test/*`、`package.json`、`README.md`、`scripts/*`、`F:\工作区\dsh-plugin-slim`、`~/.dsh` 及任何其他文件。

## 2. 契约落实情况

### 2.1 单装顶栏（清爽化）
- 删除 `ShellTop` 中的 `.ss-sistertabs` 占位双 Tab（`[ 技能 | 插件 · 姊妹版 ]`）与 `topTab` 整页切换分支及其样式；
- 单装顶栏现在只有：左侧暮山兰紫叶与星芒标 + `轻装 · 技能` + `0 Agent 工具 · 不读会话` + 副标题；右侧 `撤销` + `重新体检`；
- 嵌入态（`embedded === true`）行为 100% 不变：有 `slimSetTopActions` 时隐藏 `.ss-shell-top` 单排接力，旧版 v1 宿主保留紧凑 `.ss-shell-top`。

### 2.2 方案 A 轻量推荐卡 `PluginPromoCard`
- 位置：紧接 `Hero` 结论卡下方、工具条之上；仅 `!embedded && promoVisible` 且已有 `report` 时渲染，加载中 / 首屏 `initialFailure` 不抢焦点；
- 视觉：`.ss-pluginpromo`（`flex-shrink:0`），翠绿点缀（浅 `#287854` / 深 `#6fdcab`，新增 `--ss-f-promo / --ss-f-promoline / --ss-f-promotint` 主题变量，呼应 `dsh-plugin-slim` 品牌色），左侧插件叶 + 双风纹迷你图标；窄屏 `@container skill-slim (max-width:650px)` 自适应折行；
- 未安装版（`host.sisterPlugin.installed !== true`）：标题 / 正文按执行单原文；命令条展示 `host.sisterPlugin.installCommand`（兜底 `dsh plugin --profile <你的profile名> add dsh-plugin-slim`）；按钮 `复制安装命令`（含复制状态）+ 宿主支持 `pluginNavigation.openList` 时附 `打开 DSH 插件页` + `不再提示`（写 `localStorage[HIDE_SISTER_KEY] = '1'`）；小注「轻装只复制命令，不会替你执行安装，也不会联网。」；
- 旧版插件版（`installed === true`）：标题「已检测到旧版「轻装 · 插件（dsh-plugin-slim）」」+ 合并说明；宿主支持 `layout.selectPanel` 时附 `打开轻装 · 插件` + `不再提示`；
- 合体态（`embedded === true`）推荐卡完全不渲染。

### 2.3 「去插件管理停用」单装降级优先级
1. 嵌入态 → `switchTab('plugins', { ownerPlugin })`；
2. 单装已装旧版插件 → `layout.selectPanel('plugin-slim')`；
3. 单装有 `ownerPlugin` 且宿主提供 `pluginNavigation.openBundle` → `openBundle(ownerPlugin)`；
4. 否则：推荐卡被隐藏时先 `showPromo()` 恢复，再 `focusPromo()` 把视图 / 焦点平滑滚到推荐卡（`scrollIntoView` + `focus`，尊重 `prefers-reduced-motion`，含挂载重试）。

### 2.4 页脚
- `!embedded && !promoVisible` 时提供轻按钮 **「显示插件管理推荐」**（`localStorage.removeItem(HIDE_SISTER_KEY)` 后重新展示）；全仓不再出现「姊妹版 / 姊妹标签」文案。

## 3. 硬红线自检

- `HIDE_SISTER_KEY = 'dsh-skill-slim:hide-sister-tab'` **未修改**（跨版本 `localStorage` 兼容，旧用户已隐藏的升级后继续生效）；
- `client.js` **无任何 `https://` 绝对外链**，不发起外网请求；只提供本机安装命令复制与宿主 `pluginNavigation` / `layout` 跳转；
- 保持 ES2020 纯 `React.createElement` IIFE、零构建；无 `window.confirm` / `innerHTML` / `eval` / `new Function` / `child_process`；
- 保持 `.ss-root` 定高防坍缩与单纵向滚动（`.ss-shell-body` 仍是唯一滚动区）。

## 4. 校验结果（`node scripts/verify.cjs`）

- 语法检查（`node --check`，含 `client.js`）：通过；
- 禁用模式扫描（`lib/*.js` + `client.js`）：**0 命中**（含 `external URL`）；
- 单元测试：`tests 105 / pass 103 / fail 0 / skipped 2`，全部通过；
- 进程退出码：`0`。

## 5. 遗留与说明

- `.ss-sisteractions` 仍是抽屉「复制路径」与首屏失败卡复用的内部样式类名（无用户可见文案），未做改名以避免影响无关布局；
- `host.sisterPlugin` 为宿主既有契约字段名，保持不变；
- 预览页自检：`uninstalled` 场景 Hero 下方即方案 A 推荐卡（可复制命令 / 不再提示 / 页脚恢复）；`standard`（`installed: true`）展示旧版升级卡；`merged` 合体态不渲染推荐卡；760px 定高、浅 / 深色、宽 / 窄屏无横向溢出。
