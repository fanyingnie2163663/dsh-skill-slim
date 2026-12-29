(function () {
  'use strict'

  var PANEL_ID = 'skill-slim'
  var STYLE_MARKER = 'data-skill-slim-style'
  var API_BASE = 'api/skill-slim/'
  var SLOT_PANEL_LIST = 'sidebar.panellist'
  var SLOT_MAIN = 'main'
  var SLOT_SLIM_TABS = 'plugin-slim.tabs'
  /* localStorage 键版本约定：存量键名一律保持原样（老用户偏好无缝兼容，严禁重命名或追加后缀）；
     以后新增的 localStorage 键统一使用 `:v1` 后缀（例如 'dsh-skill-slim:some-pref:v1'），便于将来整体迁移。 */
  var HIDE_SISTER_KEY = 'dsh-skill-slim:hide-sister-tab'
  var REGISTRY_RETRY_MS = 2200
  /* 搜索防抖窗口（120–150ms）：输入框保持受控即时回显，只有筛选/排序派生计算走防抖后的值。 */
  var SEARCH_DEBOUNCE_MS = 140
  /* 「求个 Star」胶囊（暮山兰紫 × 暖金）：仓库地址只用于 <a href>，绝不用于任何请求。 */
  var REPO_URL = 'https://github.com/fanyingnie2163663/dsh-skill-slim'
  var ISSUES_URL = REPO_URL + '/issues'
  var GITHUB_STARS_STORAGE_KEY = 'dsh-skill-slim:gh-stars:v1'
  var GITHUB_STARS_TTL_MS = 6 * 60 * 60 * 1000
  var GITHUB_STARS_DELAY_MS = 1600

  var FILTERS = [
    { id: 'all', label: '全部' },
    { id: 'resident', label: '常驻可休眠' },
    { id: 'hibernated', label: '已休眠' },
    { id: 'protected', label: '已保护' },
    { id: 'readonly', label: '只读（插件/内置）' },
    { id: 'hibernated-failed', label: '休眠后仍被尝试' },
    { id: 'excluded', label: '已被宿主排除' },
    { id: 'truncated', label: '超长截断' },
    { id: 'shadowed', label: '被遮蔽' },
    { id: 'overlap', label: '描述重合' },
  ]

  var SOURCES = [
    { id: 'all', label: '全部来源' },
    { id: 'workspace', label: '工作区' },
    { id: 'user', label: '用户全局' },
    { id: 'plugin', label: '插件附带' },
    { id: 'builtin', label: '官方内置' },
  ]

  var SORT_OPTIONS = [
    { id: 'resident', label: '按常驻开销' },
    { id: 'body', label: '按按需正文' },
    { id: 'model', label: '按模型触发' },
    { id: 'manual', label: '按手动唤起' },
    { id: 'name', label: '按名称 A-Z' },
  ]

  /* D1 · 暮山兰紫（Orchid Dusk）。--ss-accent / --ss-focus 绝不继承宿主主色。 */
  var THEME_VARS = {
    light: {
      bg: '#f8f7fa', card: '#ffffff', soft: '#f2eff5', text: '#1e1826', text2: '#5d5269', text3: '#7b7089',
      border: '#e2dbe8', hair: '#e9e3ef', accent: '#9340ad', accent2: '#76328d', onaccent: '#ffffff', focus: '#a452be',
      brandtint: 'rgba(147,64,173,.11)', brandline: 'rgba(147,64,173,.30)',
      success: '#23724d', successbg: '#edf8f1', warn: '#9a5a08', warnbg: '#fff6e5', warnline: '#eed8ae',
      promo: '#287854', promoline: 'rgba(40,120,84,.30)', promotint: 'rgba(40,120,84,.07)',
      danger: '#a13f3f', dangerbg: '#fff2f1', info: '#326c9b', infobg: '#eef6fc',
    },
    dark: {
      bg: '#0f0c14', card: '#17131e', soft: '#201a2a', text: '#ece6f2', text2: '#b3a8c0', text3: '#9086a0',
      border: '#352c42', hair: '#2c2436', accent: '#dfa6ff', accent2: '#ecc4ff', onaccent: '#1a0d22', focus: '#e4b5ff',
      brandtint: 'rgba(223,166,255,.15)', brandline: 'rgba(223,166,255,.34)',
      success: '#7fd9aa', successbg: '#16261e', warn: '#f2c47c', warnbg: '#2c2416', warnline: '#5f4a26',
      promo: '#6fdcab', promoline: 'rgba(111,220,171,.34)', promotint: 'rgba(111,220,171,.12)',
      danger: '#f4a59f', dangerbg: '#32201f', info: '#8fc6ec', infobg: '#1a2633',
    },
  }

  function themeVarsText(theme) {
    return Object.keys(THEME_VARS[theme]).map(function (key) { return '--ss-f-' + key + ':' + THEME_VARS[theme][key] }).join(';')
  }

  var ALIAS_VARS = '--ss-bg:var(--bg-primary,var(--dsw-alias-bg-base,var(--ss-f-bg)));--ss-card:var(--bg-secondary,var(--ss-f-card));--ss-soft:var(--bg-tertiary,var(--ss-f-soft));--ss-text:var(--text-primary,var(--dsw-alias-label-primary,var(--ss-f-text)));--ss-text2:var(--text-secondary,var(--dsw-alias-label-secondary,var(--ss-f-text2)));--ss-text3:var(--text-tertiary,var(--ss-f-text3));--ss-border:var(--border-color,var(--dsw-alias-border-l2,var(--ss-f-border)));--ss-hair:var(--ss-f-hair);--ss-accent:var(--ss-f-accent);--ss-focus:var(--ss-f-focus)'

  var STYLE_TEXT = [
    '.ss-root,.ss-drawerhost{' + themeVarsText('light') + ';' + ALIAS_VARS + '}',
    ':root[data-theme="dark"] .ss-root,:root.dark .ss-root,body[data-ds-dark-theme] .ss-root,.ss-root[data-theme="dark"],:root[data-theme="dark"] .ss-drawerhost,:root.dark .ss-drawerhost,body[data-ds-dark-theme] .ss-drawerhost,.ss-drawerhost[data-theme="dark"]{' + themeVarsText('dark') + '}',
    '@media(prefers-color-scheme:dark){:root:not([data-theme="light"]):not(.light):not([data-ds-theme-source="light"]) .ss-root,:root:not([data-theme="light"]):not(.light):not([data-ds-theme-source="light"]) .ss-drawerhost{' + themeVarsText('dark') + '}}',
    '.ss-root{display:flex;flex-direction:column;box-sizing:border-box;width:100%;height:100%;min-height:100%;max-height:100%;margin:0;padding:0;overflow:hidden;color:var(--ss-text);background:var(--ss-bg);font:13px/1.55 var(--font-family,var(--dsw-font-family,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif));container-type:inline-size;container-name:skill-slim}',
    '.ss-root.ss-embedded{height:100%;min-height:0;flex:1 1 auto}',
    '.ss-root > *{flex-shrink:0}.ss-shell-body-inner > *{flex-shrink:0}.ss-skills > *{flex-shrink:0}',
    '.ss-shell-top{flex:0 0 auto;border-bottom:1px solid var(--ss-hair);background:var(--ss-bg)}',
    '.ss-shell-topinner{display:flex;align-items:center;justify-content:space-between;gap:12px;max-width:1120px;margin:0 auto;padding:12px 20px}',
    '.ss-shell-body{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain}',
    '.ss-shell-body-inner{display:flex;flex-direction:column;gap:14px;max-width:1120px;margin:0 auto;padding:16px 20px 28px}',
    '@media (max-height:580px),(max-width:720px){.ss-root{overflow-y:auto}.ss-root > .ss-shell-body{flex:0 0 auto;overflow:visible}}',
    '.ss-root *,.ss-drawerhost *{box-sizing:border-box}.ss-root button,.ss-root input,.ss-drawerhost button{font:inherit}.ss-root button,.ss-drawerhost button{cursor:pointer}.ss-root button:disabled,.ss-drawerhost button:disabled{cursor:not-allowed;opacity:.55}',
    '.ss-root button:focus-visible,.ss-root input:focus-visible,.ss-root [tabindex]:focus-visible,.ss-drawerhost button:focus-visible,.ss-drawerhost [tabindex]:focus-visible{outline:2px solid var(--ss-focus);outline-offset:2px}',
    '.ss-icon{display:block;flex:0 0 auto}',
    '.ss-brand{display:flex;align-items:center;gap:11px;min-width:0}.ss-brandmark{display:grid;place-items:center;width:34px;height:34px;flex:0 0 34px;border:1px solid var(--ss-f-brandline);border-radius:10px;color:var(--ss-accent);background:var(--ss-f-brandtint)}',
    '.ss-titleline{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}.ss-titleline h1{margin:0;font-size:17px;line-height:1.3;letter-spacing:.02em}.ss-subtitle{margin:2px 0 0;color:var(--ss-text2);font-size:12px}',
    '.ss-zerobadge{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;color:var(--ss-f-success);background:var(--ss-f-successbg);font-size:12px;font-weight:650}.ss-zerobadge:before{content:"";width:5px;height:5px;border-radius:50%;background:currentColor}',
    '.ss-pill{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border:1px solid var(--ss-border);border-radius:999px;color:var(--ss-text2);background:var(--ss-soft);font-size:12px;white-space:nowrap}',
    '.ss-headactions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}',
    '.ss-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:36px;padding:8px 12px;border:1px solid var(--ss-border);border-radius:9px;color:var(--ss-text);background:var(--ss-card);font-weight:600;line-height:1.35;transition:background .16s ease,border-color .16s ease,transform .16s ease}',
    '.ss-btn:hover:not(:disabled){border-color:var(--ss-f-text3);background:var(--ss-soft)}.ss-btn:active:not(:disabled){transform:translateY(1px)}',
    '.ss-btn-primary{border-color:var(--ss-accent);color:var(--ss-f-onaccent);background:var(--ss-accent)}.ss-btn-primary:hover:not(:disabled){border-color:var(--ss-f-accent2);background:var(--ss-f-accent2)}',
    '.ss-btn-quiet{border-color:transparent;background:transparent;color:var(--ss-text2)}.ss-btn-small{min-height:32px;padding:5px 11px;font-size:12px}',
    '.ss-pluginpromo{flex-shrink:0;display:flex;align-items:flex-start;gap:12px;padding:12px 14px;border:1px solid var(--ss-f-promoline);border-radius:12px;background:var(--ss-f-promotint);color:var(--ss-text2)}',
    '.ss-promoicon{display:grid;place-items:center;width:30px;height:30px;flex:0 0 30px;border:1px solid var(--ss-f-promoline);border-radius:9px;color:var(--ss-f-promo);background:var(--ss-card)}',
    '.ss-promobody{flex:1;min-width:0}.ss-promotitle{margin:0;color:var(--ss-text);font-size:13px;font-weight:650;overflow-wrap:anywhere}.ss-promotext{margin:4px 0 0;font-size:12px;overflow-wrap:anywhere}',
    '.ss-promocommand{display:block;margin:9px 0 0;padding:8px 10px;border:1px solid var(--ss-f-promoline);border-radius:8px;background:var(--ss-card);color:var(--ss-text);font:12px/1.6 var(--font-family-code,ui-monospace,SFMono-Regular,Consolas,monospace);overflow-wrap:anywhere;user-select:all}',
    '.ss-promoactions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:9px}.ss-promonote{margin:7px 0 0;color:var(--ss-text3);font-size:11px;overflow-wrap:anywhere}',
    '.ss-btn-promo{border-color:var(--ss-f-promo);color:var(--ss-f-promo)}.ss-btn-promo:hover:not(:disabled){border-color:var(--ss-f-promo);background:var(--ss-f-promotint)}',
    '.ss-hero{overflow:hidden;border:1px solid var(--ss-border);border-radius:16px;background:var(--ss-card);box-shadow:0 8px 26px rgba(32,16,46,.05)}.ss-herobody{padding:18px 20px}',
    '.ss-eyebrow{display:flex;align-items:center;gap:7px;margin-bottom:6px;color:var(--ss-accent);font-size:12px;font-weight:700;letter-spacing:.06em}',
    '.ss-conclusion{max-width:940px;margin:0;font-size:16px;line-height:1.6;font-weight:650}.ss-heronote{margin:6px 0 0;color:var(--ss-text2);font-size:12px}',
    '.ss-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:14px}.ss-stat{min-width:0;padding:12px 14px;border:1px solid var(--ss-border);border-radius:11px;background:var(--ss-soft)}',
    '.ss-statlabel{color:var(--ss-text2);font-size:12px}.ss-statvalue{margin-top:3px;font-size:25px;line-height:1.25;font-weight:720;font-variant-numeric:tabular-nums;letter-spacing:-.02em}.ss-statvalue small{font-size:12px;font-weight:550;letter-spacing:0}.ss-statnote{margin-top:3px;color:var(--ss-text2);font-size:12px;line-height:1.5;overflow-wrap:anywhere}',
    '.ss-quickbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 14px;border-top:1px solid var(--ss-hair);background:var(--ss-card)}.ss-quickbar span{color:var(--ss-text2);font-size:12px}',
    '.ss-registry{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 14px;border:1px solid var(--ss-f-brandline);border-radius:11px;background:var(--ss-f-brandtint);color:var(--ss-text2)}.ss-registry strong{color:var(--ss-text)}.ss-registry span{flex:1;min-width:220px}',
    '.ss-banner{display:flex;align-items:flex-start;gap:9px;padding:12px 14px;border:1px solid var(--ss-border);border-radius:11px;background:var(--ss-card);color:var(--ss-text2)}.ss-banner-success{background:var(--ss-f-successbg)}.ss-banner-error{border-color:var(--ss-f-danger);background:var(--ss-f-dangerbg);color:var(--ss-f-danger)}',
    '.ss-banner-body{flex:1;min-width:0}.ss-banner-title{color:var(--ss-text);font-weight:650}.ss-banner-error .ss-banner-title{color:var(--ss-f-danger)}.ss-banner-hint{margin-top:4px;font-size:12px;overflow-wrap:anywhere}.ss-banner-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:9px}',
    '.ss-banner details{margin-top:6px;font-size:12px}.ss-banner summary{cursor:pointer}.ss-banner pre{margin:6px 0 0;white-space:pre-wrap;overflow-wrap:anywhere}',
    '.ss-diag{flex-shrink:0;display:flex;flex-direction:column;gap:10px;padding:11px 14px;border:1px solid var(--ss-f-brandline);border-radius:12px;background:var(--ss-f-brandtint)}',
    '.ss-diagbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.ss-diagtitle{color:var(--ss-text);font-weight:650}.ss-diagcount{display:inline-flex;align-items:center;padding:1px 8px;border:1px solid var(--ss-border);border-radius:999px;background:var(--ss-card);color:var(--ss-text2);font-size:11px;font-weight:620}',
    '.ss-diagtabs{display:flex;gap:4px;flex-wrap:wrap}.ss-diagtab{min-height:30px;padding:3px 11px;border:1px solid var(--ss-border);border-radius:8px;color:var(--ss-text2);background:var(--ss-card);font-size:12px}.ss-diagtab[aria-selected="true"]{border-color:var(--ss-accent);color:var(--ss-f-accent);font-weight:650}',
    '.ss-diagbody{display:flex;flex-direction:column;gap:10px}.ss-diagcard{display:flex;flex-direction:column;gap:7px;padding:11px 12px;border:1px solid var(--ss-border);border-radius:11px;background:var(--ss-card)}.ss-diagcardhead{display:flex;align-items:center;gap:7px;flex-wrap:wrap}.ss-diagcardtitle{margin:0;color:var(--ss-text);font-size:13px;font-weight:650;overflow-wrap:anywhere}',
    '.ss-sev{display:inline-flex;align-items:center;padding:1px 8px;border-radius:999px;font-size:11px;font-weight:650}.ss-sev-high{color:var(--ss-f-danger);background:var(--ss-f-dangerbg)}.ss-sev-medium{color:var(--ss-f-warn);background:var(--ss-f-warnbg)}.ss-sev-info{color:var(--ss-f-info);background:var(--ss-f-infobg)}',
    '.ss-diagtext{margin:0;color:var(--ss-text2);font-size:12px;line-height:1.55;overflow-wrap:anywhere}.ss-diagkeep{margin:0;padding:7px 9px;border-radius:8px;background:var(--ss-f-successbg);color:var(--ss-text2);font-size:12px;overflow-wrap:anywhere}',
    '.ss-chips{display:flex;gap:6px;flex-wrap:wrap}.ss-chip{display:inline-flex;align-items:center;padding:2px 8px;border:1px solid var(--ss-border);border-radius:999px;background:var(--ss-soft);color:var(--ss-text2);font-size:11px}',
    '.ss-members{display:flex;flex-direction:column;gap:6px;margin:0;padding:0;list-style:none}.ss-member{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 9px;border:1px solid var(--ss-hair);border-radius:9px;background:var(--ss-soft)}.ss-memberrole{color:var(--ss-text3);font-size:11px;overflow-wrap:anywhere}.ss-membername{padding:0;border:0;background:transparent;color:var(--ss-accent);font-weight:650;text-align:left;overflow-wrap:anywhere}.ss-membername:hover{text-decoration:underline}',
    '.ss-diagactions{display:flex;gap:8px;flex-wrap:wrap}.ss-diagwarn{padding:8px 10px;border:1px solid var(--ss-f-warnline);border-radius:9px;background:var(--ss-f-warnbg);color:var(--ss-f-warn);font-size:12px;overflow-wrap:anywhere}.ss-diagdanger{padding:8px 10px;border:1px solid var(--ss-f-danger);border-radius:9px;background:var(--ss-f-dangerbg);color:var(--ss-f-danger);font-size:12px;overflow-wrap:anywhere}',
    '.ss-chain{display:flex;align-items:center;gap:7px;flex-wrap:wrap;font-size:12px}.ss-chainarrow{color:var(--ss-text3)}.ss-sharebar{display:flex;align-items:center;gap:8px}.ss-sharebar .ss-meter{flex:1;margin-top:0}.ss-sharename{min-width:120px;padding:0;border:0;background:transparent;color:var(--ss-text);text-align:left;overflow-wrap:anywhere}.ss-sharepct{color:var(--ss-text2);font-variant-numeric:tabular-nums;white-space:nowrap}',
    '.ss-focuschip{flex-shrink:0;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 12px;border:1px solid var(--ss-f-brandline);border-radius:11px;background:var(--ss-f-brandtint);color:var(--ss-text2);font-size:12px}',
    '.ss-warnbadge{display:inline-flex;align-items:center;min-height:20px;padding:2px 8px;border-radius:6px;font-size:11px;font-weight:620}.ss-warnbadge-overlap{color:var(--ss-f-warn);background:var(--ss-f-warnbg)}.ss-warnbadge-trigger{color:var(--ss-f-danger);background:var(--ss-f-dangerbg)}',
    '@container skill-slim (max-width:650px){.ss-diagcardhead{align-items:flex-start}.ss-sharename{min-width:96px}.ss-member{align-items:flex-start}}',
    '.ss-toolbar{display:flex;flex-direction:column;gap:9px;padding:12px 14px;border:1px solid var(--ss-border);border-radius:12px;background:var(--ss-card)}.ss-toolrow{display:flex;align-items:center;gap:9px;flex-wrap:wrap}',
    '.ss-search{position:relative;flex:1 1 260px;min-width:180px}.ss-search .ss-icon{position:absolute;left:11px;top:50%;transform:translateY(-50%);color:var(--ss-text3);pointer-events:none}.ss-search input{width:100%;height:36px;padding:7px 12px 7px 34px;border:1px solid var(--ss-border);border-radius:9px;color:var(--ss-text);background:var(--ss-card)}.ss-search input::placeholder{color:var(--ss-text3)}.ss-search input:focus{border-color:var(--ss-focus)}',
    '.ss-tabs{display:flex;gap:4px;flex-wrap:wrap;padding:3px;border:1px solid var(--ss-border);border-radius:11px;background:var(--ss-soft)}.ss-tab{min-height:30px;padding:3px 11px;border:0;border-radius:7px;color:var(--ss-text2);background:transparent;font-size:12px}.ss-tab:hover{color:var(--ss-text);background:var(--ss-card)}.ss-tab[aria-selected="true"]{color:var(--ss-text);background:var(--ss-card);font-weight:650;box-shadow:0 1px 4px rgba(24,12,34,.1)}',
    '.ss-count{display:inline-block;margin-left:4px;color:var(--ss-text3);font-variant-numeric:tabular-nums}.ss-sources{display:flex;gap:6px;flex-wrap:wrap}.ss-source{min-height:28px;padding:2px 11px;border:1px solid var(--ss-border);border-radius:999px;color:var(--ss-text2);background:var(--ss-card);font-size:12px}.ss-source[aria-pressed="true"]{border-color:var(--ss-accent);color:var(--ss-f-accent);background:var(--ss-f-brandtint);font-weight:650}',
    '.ss-sorts{display:flex;gap:4px;margin-left:auto;padding:3px;border:1px solid var(--ss-border);border-radius:10px;background:var(--ss-soft)}.ss-sort{min-height:28px;padding:2px 10px;border:0;border-radius:7px;color:var(--ss-text2);background:transparent;font-size:12px}.ss-sort[aria-pressed="true"]{color:var(--ss-f-onaccent);background:var(--ss-accent);font-weight:650}',
    '.ss-batch{display:flex;align-items:center;gap:9px;flex-wrap:wrap;padding:11px 13px;border:1px solid var(--ss-f-brandline);border-radius:11px;background:var(--ss-f-brandtint)}.ss-batch-label{flex:1;min-width:200px;font-weight:650}.ss-batch-delta{color:var(--ss-accent);font-weight:650}',
    '.ss-confirm{width:100%;padding:12px;border:1px solid var(--ss-f-warnline);border-radius:9px;background:var(--ss-f-warnbg)}.ss-confirm p{margin:0 0 7px;color:var(--ss-text2)}.ss-confirm strong{color:var(--ss-f-warn)}.ss-confirmactions{display:flex;gap:8px;flex-wrap:wrap}',
    '.ss-skills{display:flex;flex-direction:column;gap:9px}.ss-skill{overflow:hidden;border:1px solid var(--ss-border);border-radius:12px;background:var(--ss-card)}.ss-skillmain{display:flex;align-items:flex-start;gap:12px;padding:14px 16px}',
    '.ss-check{padding-top:3px}.ss-check input{width:16px;height:16px;margin:0;accent-color:var(--ss-accent)}.ss-skillbody{flex:1;min-width:0}.ss-topline{display:flex;align-items:center;gap:7px;flex-wrap:wrap}',
    '.ss-name{margin:0;padding:0;border:0;background:transparent;color:var(--ss-text);font-size:15px;font-weight:700;text-align:left;overflow-wrap:anywhere}.ss-name:hover{color:var(--ss-accent);text-decoration:underline}',
    '.ss-status,.ss-sourcebadge,.ss-badge{display:inline-flex;align-items:center;min-height:20px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:620;white-space:nowrap}',
    '.ss-status-resident{color:var(--ss-f-success);background:var(--ss-f-successbg)}.ss-status-hibernated{color:var(--ss-text2);background:var(--ss-soft)}.ss-status-readonly{color:var(--ss-f-info);background:var(--ss-f-infobg)}.ss-status-shadowed{color:var(--ss-f-warn);background:var(--ss-f-warnbg)}',
    '.ss-sourcebadge{border:1px solid var(--ss-border);color:var(--ss-text2);background:var(--ss-soft);font-weight:500}.ss-purpose{margin:7px 0 0;color:var(--ss-text2);overflow-wrap:anywhere}.ss-badges{display:flex;gap:6px;flex-wrap:wrap;margin-top:7px}.ss-badge{border-radius:6px;color:var(--ss-f-info);background:var(--ss-f-infobg);font-weight:500;white-space:normal}',
    '.ss-footprints{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:11px}.ss-footprint{min-width:0;padding:9px 11px;border-radius:8px;background:var(--ss-soft)}.ss-footprinthead{display:flex;justify-content:space-between;gap:8px;color:var(--ss-text2);font-size:12px}.ss-footprinthead strong{color:var(--ss-text);font-variant-numeric:tabular-nums;white-space:nowrap}',
    '.ss-meter{height:5px;margin-top:7px;overflow:hidden;border-radius:99px;background:var(--ss-border)}.ss-meter span{display:block;height:100%;border-radius:inherit;background:var(--ss-accent)}.ss-meter-onDemand span{background:var(--ss-f-info)}.ss-footprintnote{margin-top:5px;color:var(--ss-text2);font-size:11px;overflow-wrap:anywhere}',
    '.ss-triggers{margin:8px 0 0;padding:0;display:flex;gap:5px 14px;flex-wrap:wrap;list-style:none;color:var(--ss-text2);font-size:12px}.ss-triggers li:before{content:"↳";margin-right:4px;color:var(--ss-f-accent)}',
    '.ss-skillactions{display:flex;flex-direction:column;align-items:stretch;gap:7px;flex:0 0 auto}.ss-skillactions .ss-btn{white-space:nowrap}.ss-manualnote{color:var(--ss-text3);font-size:11px;text-align:center;max-width:150px}',
    '.ss-empty{padding:30px 16px;border:1px dashed var(--ss-border);border-radius:12px;text-align:center;color:var(--ss-text2);background:var(--ss-card)}.ss-empty strong{display:block;margin-bottom:5px;color:var(--ss-text)}',
    '.ss-footer{padding-top:3px;color:var(--ss-text3);font-size:12px;line-height:1.75}.ss-footer p{margin:0}.ss-footeractions{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-top:4px}.ss-footer .ss-btn{font-size:11px}',
    '.ss-sisteractions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.ss-copystatus{color:var(--ss-f-success);font-size:12px}',
    '.ss-drawerhost{position:fixed;inset:0;z-index:9000;display:flex;justify-content:flex-end;background:rgba(16,10,22,.4)}.ss-drawer{display:flex;flex-direction:column;width:min(520px,100vw);max-width:100%;height:100%;border-left:1px solid var(--ss-border);background:var(--ss-card);box-shadow:-12px 0 32px rgba(18,10,24,.2)}',
    '.ss-drawerhead{flex:0 0 auto;display:flex;align-items:flex-start;gap:10px;padding:16px 18px;border-bottom:1px solid var(--ss-hair)}.ss-drawerhead h2{margin:0;font-size:17px;overflow-wrap:anywhere}',
    '.ss-drawerbody{flex:1 1 auto;min-height:0;overflow-y:auto;padding:16px 18px;display:flex;flex-direction:column;gap:14px}.ss-drawerfoot{flex:0 0 auto;display:flex;gap:8px;flex-wrap:wrap;padding:12px 18px;border-top:1px solid var(--ss-hair);background:var(--ss-soft)}',
    '.ss-drawersection h3{margin:0 0 6px;font-size:12px;color:var(--ss-text)}.ss-drawersection p{margin:5px 0;color:var(--ss-text2);overflow-wrap:anywhere}.ss-description{white-space:pre-wrap;overflow-wrap:anywhere;color:var(--ss-text);margin:0}',
    '.ss-cutmark{display:block;margin:8px 0;padding:5px 8px;border-left:2px solid var(--ss-f-warn);color:var(--ss-f-warn);background:var(--ss-f-warnbg);font-weight:650;white-space:normal}.ss-path{display:block;margin-top:5px;padding:7px 9px;border-radius:6px;background:var(--ss-soft);color:var(--ss-text);font:11px/1.55 var(--font-family-code,ui-monospace,SFMono-Regular,Consolas,monospace);overflow-wrap:anywhere;user-select:text}',
    '.ss-headings{margin:5px 0;padding-left:20px;color:var(--ss-text2)}.ss-readonlynote{padding:8px 10px;border-left:2px solid var(--ss-f-info);color:var(--ss-f-info);background:var(--ss-f-infobg)}.ss-kv{display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 12px;margin:0;color:var(--ss-text2);font-size:12px}.ss-kv dt{color:var(--ss-text3)}.ss-kv dd{margin:0;overflow-wrap:anywhere}',
    '.ss-skeleton{position:relative;overflow:hidden;border-radius:7px;background:var(--ss-soft);color:transparent!important}.ss-skeleton:after{content:"";position:absolute;inset:0;transform:translateX(-100%);background:linear-gradient(90deg,transparent,rgba(255,255,255,.3),transparent);animation:ss-shimmer 1.4s infinite}.ss-skeleton-title{width:min(90%,680px);height:44px}.ss-skeleton-stat{height:96px}.ss-loadingnote{margin-top:14px;color:var(--ss-text2);font-size:12px}@keyframes ss-shimmer{to{transform:translateX(100%)}}',
    '@container skill-slim (max-width:650px){.ss-shell-topinner{flex-direction:column;align-items:stretch;gap:9px;padding:10px 12px}.ss-headactions{justify-content:flex-start}.ss-shell-body-inner{padding:12px 12px 24px}.ss-stats{grid-template-columns:1fr;gap:8px}.ss-stat{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;padding:11px}.ss-statvalue{grid-row:1/3;grid-column:2;margin:0 0 0 12px;font-size:21px;text-align:right}.ss-tabs{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:thin}.ss-tab{flex:0 0 auto}.ss-sorts{margin-left:0}.ss-skillmain{gap:9px;padding:12px;flex-wrap:wrap}.ss-skillbody{flex-basis:calc(100% - 30px)}.ss-skillactions{width:100%;flex-direction:row;align-items:center;padding-left:28px}.ss-manualnote{text-align:left;max-width:none}.ss-footprints{grid-template-columns:1fr}.ss-banner{flex-wrap:wrap}.ss-pluginpromo{flex-wrap:wrap;gap:9px;padding:11px 12px}.ss-promoicon{width:26px;height:26px;flex-basis:26px}.ss-promobody{flex-basis:calc(100% - 38px)}}',
    '@media(prefers-reduced-motion:reduce){.ss-root *,.ss-drawerhost *{scroll-behavior:auto!important;animation:none!important;transition:none!important}}',
    '.ss-flap{position:relative;display:inline-block;width:.72em;height:1.28em;line-height:1.28em;text-align:center;perspective:260px;vertical-align:middle;border-radius:3px;font-family:inherit;font-variant-numeric:tabular-nums}',
    '.ss-flap.is-static{display:inline-block;overflow:visible}',
    '.ss-flap.is-flipping{background:var(--ss-card);box-shadow:inset 0 0 0 1px var(--ss-border)}',
    '.ss-flap.is-flipping::after{content:"";position:absolute;left:0;right:0;top:50%;height:1px;z-index:4;background:var(--ss-f-brandline);pointer-events:none}',
    '.ss-flap-half{position:absolute;left:0;right:0;height:50%;overflow:hidden;backface-visibility:hidden;background:var(--ss-card);color:inherit}',
    '.ss-flap-top-static,.ss-flap-top-flip{top:0;border-radius:3px 3px 0 0;transform-origin:50% 100%}',
    '.ss-flap-bottom-static,.ss-flap-bottom-flip{top:50%;border-radius:0 0 3px 3px;transform-origin:50% 0}',
    '.ss-flap-top-static,.ss-flap-bottom-static{z-index:1}',
    '.ss-flap-top-flip{z-index:3;animation:ss-flap-top 150ms cubic-bezier(.55,0,.85,.45) both;animation-delay:var(--ss-flap-delay,0ms);box-shadow:0 1px 3px rgba(24,12,34,.18)}',
    '.ss-flap-bottom-flip{z-index:2;animation:ss-flap-bottom 180ms cubic-bezier(.2,.9,.35,1.08) both;animation-delay:calc(var(--ss-flap-delay,0ms) + 120ms);box-shadow:0 -1px 3px rgba(24,12,34,.14)}',
    '.ss-flap-in{display:block;height:1.28em;line-height:1.28em}',
    '.ss-flap-bottom-static .ss-flap-in,.ss-flap-bottom-flip .ss-flap-in{transform:translateY(-50%)}',
    '@keyframes ss-flap-top{0%{transform:rotateX(0deg);filter:brightness(1)}68%{transform:rotateX(-86deg);filter:brightness(.72)}100%{transform:rotateX(-90deg);filter:brightness(.62);opacity:0}}',
    '@keyframes ss-flap-bottom{0%{transform:rotateX(90deg);filter:brightness(1.2);opacity:1}58%{transform:rotateX(-3.5deg);filter:brightness(1.05);opacity:1}80%{transform:rotateX(1.5deg);filter:brightness(1);opacity:1}100%{transform:rotateX(0deg);filter:brightness(1);opacity:1}}',
    '.ss-flapnumber{display:inline-flex;align-items:center;gap:1px;white-space:nowrap;font-variant-numeric:tabular-nums}',
    '.ss-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}',
    '.ss-flapstage{display:inline-flex;align-items:center;gap:2px;padding:3px 7px;border:1px solid var(--ss-f-brandline);border-radius:8px;background:var(--ss-f-brandtint)}.ss-flapstage .ss-flap{width:1.16em;font-size:13px;font-weight:650;color:var(--ss-accent)}',
    '.ss-loadinglists{display:flex;flex-direction:column;gap:9px;margin-top:12px}.ss-loadinglist{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border:1px solid var(--ss-border);border-radius:12px;background:var(--ss-card)}.ss-loadinglist .ss-skeleton{height:12px}.ss-loadinglist .ss-skeleton + .ss-skeleton{width:62%}',
    '.ss-loading-hold{min-height:180px;flex-shrink:0}',
    '.ss-reveal-enter{animation:ss-reveal-enter 280ms cubic-bezier(.22,1,.36,1) both;animation-delay:var(--ss-reveal-delay,0ms)}',
    '@keyframes ss-reveal-enter{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}',
    '.ss-selfversion{display:inline-flex;align-items:center;padding:1px 7px;border:1px solid var(--ss-border);border-radius:7px;color:var(--ss-text2);background:var(--ss-soft);font:11px/1.65 var(--font-family-code,ui-monospace,SFMono-Regular,Consolas,monospace);letter-spacing:.02em;white-space:nowrap}',
    '.ss-eyebrow-split{justify-content:space-between;gap:10px;flex-wrap:wrap}.ss-eyebrow-left{display:inline-flex;align-items:center;gap:7px}',
    '.ss-officialbadge{display:inline-flex;align-items:center;gap:4px;min-height:20px;padding:2px 8px;border:1px solid var(--ss-f-brandline);border-radius:999px;font-size:11px;font-weight:650;white-space:nowrap}',
    '.ss-officialbadge-builtin{color:var(--ss-accent);background:var(--ss-f-brandtint)}.ss-officialbadge-plugin{color:var(--ss-f-info);background:var(--ss-f-infobg);border-color:var(--ss-f-info)}',
    '.ss-scenario{max-width:100%;margin:6px 0 0;color:var(--ss-text2);font-size:12px;line-height:1.5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ss-scenario-lead{margin:0 0 6px;padding:8px 10px;border-left:2px solid var(--ss-accent);border-radius:0 8px 8px 0;background:var(--ss-f-brandtint);color:var(--ss-text);font-weight:600;overflow-wrap:anywhere}',
    '@media(prefers-reduced-motion:reduce){.ss-flap-top-flip,.ss-flap-bottom-flip{display:none}.ss-reveal-enter{opacity:1;transform:none}}',
    '',
  ].join('\n')

  var STAR_DARK_ROOTS = [':root[data-theme="dark"] .ss-root ', ':root.dark .ss-root ', 'body[data-ds-dark-theme] .ss-root ', '.ss-root[data-theme="dark"] ']
  var STAR_DARK_MEDIA = ':root:not([data-theme="light"]):not(.light):not([data-ds-theme-source="light"]) .ss-root '
  /* DSH 0.4：body[data-ds-dark-theme] 与显式浅色守卫（data-ds-theme-source="light"）同源覆盖。 */
  function starDarkStyle(body) {
    return STAR_DARK_ROOTS.map(function (scope) { return body.replace(/&/g, scope) }).join('')
  }

  function starDarkMediaStyle(body) {
    return '@media(prefers-color-scheme:dark){' + body.replace(/&/g, STAR_DARK_MEDIA) + '}'
  }

  var STAR_DARK_BODY = '& .ss-starbtn{color:#e9c2ff}'
    + '& .ss-starbtn-core{background-color:#17131e;background-image:linear-gradient(112deg,#17131e 0%,#2a1c3a 26%,#3a2a3f 50%,#2a1c3a 74%,#17131e 100%);box-shadow:inset 0 1px 0 rgba(223,166,255,.1),inset 0 -1px 0 rgba(0,0,0,.3)}'
    + '& .ss-starbtn-core:after{background:radial-gradient(120% 150% at 50% 0%,rgba(223,166,255,.09) 0%,rgba(223,166,255,.03) 30%,rgba(223,166,255,0) 48%);opacity:1}'
    + '& .ss-starbtn-ring{background:conic-gradient(from var(--ss-beam,0deg),rgba(223,166,255,0) 0deg,rgba(223,166,255,.95) 48deg,rgba(255,214,150,1) 96deg,rgba(223,166,255,0) 150deg,rgba(223,166,255,0) 360deg),linear-gradient(112deg,rgba(147,64,173,.72) 0%,rgba(223,166,255,.56) 26%,rgba(239,190,106,.74) 50%,rgba(223,166,255,.56) 74%,rgba(147,64,173,.72) 100%);box-shadow:0 4px 18px -6px rgba(0,0,0,.62)}'
    + '& .ss-starbtn-sheen{background:linear-gradient(104deg,rgba(255,236,200,0) 0%,rgba(255,236,200,.1) 26%,rgba(255,236,200,.3) 50%,rgba(255,236,200,.1) 74%,rgba(255,236,200,0) 100%)}'
    + '& .ss-starbtn-star{color:#efbe6a}'
    + '& .ss-starbtn-star:before{background:radial-gradient(circle,rgba(255,226,168,.5) 0%,rgba(239,190,106,.24) 38%,rgba(239,190,106,.06) 58%,rgba(239,190,106,0) 68%)}'
    + '& .ss-starbtn-count{color:#f6d59e;border-color:rgba(246,213,158,.44);background-color:rgba(242,196,124,.09);background-image:linear-gradient(180deg,rgba(255,228,176,.16) 0%,rgba(242,196,124,.05) 58%,rgba(242,196,124,0) 100%);box-shadow:inset 0 1px 0 rgba(255,234,196,.22),0 1px 2px -1px rgba(0,0,0,.32)}'
    + '& .ss-starbtn:hover .ss-starbtn-count,& .ss-starbtn:focus-visible .ss-starbtn-count{color:#fbe3b4;border-color:rgba(246,213,158,.62);background-color:rgba(242,196,124,.14)}'
    + '& .ss-feedbackbtn{color:#b3a8c0}'
    + '& .ss-feedbackbtn:hover{color:#e9c2ff;border-color:rgba(223,166,255,.42);background:rgba(223,166,255,.14)}'
    + '& .ss-ghslide-inner{color:#b3a8c0}& .ss-starbtn .ss-ghslide-inner{color:#ecc4ff}'

  var STAR_STYLE = [
    '@property --ss-beam{syntax:"<angle>";inherits:false;initial-value:0deg}',
    '.ss-ghgroup{position:relative;z-index:30;display:flex;align-items:center;gap:8px;flex:0 0 auto}',
    '.ss-ghdivider{width:1px;height:20px;flex:0 0 1px;background:var(--ss-border);opacity:.7}',
    /* 层 1：单层绕沿流光外环（@property 角度驱动 conic-gradient；绝不旋转矩形、绝不叠第二道边） */
    '.ss-starbtn{position:relative;display:inline-flex;align-items:center;gap:7px;min-height:32px;padding:5px 14px 5px 9px;border:0;border-radius:999px;color:var(--ss-accent);background:transparent;font-size:12px;font-weight:650;line-height:1.35;text-decoration:none;white-space:nowrap;isolation:isolate;transition:transform .32s cubic-bezier(.34,1.56,.64,1)}',
    '.ss-starbtn:hover{transform:translateY(-1.5px) scale(1.02);text-decoration:none}',
    '.ss-starbtn:active{transform:translateY(0) scale(.985)}',
    '.ss-starbtn:focus-visible{outline:2px solid var(--ss-focus);outline-offset:2px}',
    '.ss-starbtn-ring{position:absolute;inset:-1.5px;z-index:1;border-radius:inherit;pointer-events:none;opacity:.96;background:conic-gradient(from var(--ss-beam,0deg),rgba(147,64,173,0) 0deg,rgba(147,64,173,.92) 48deg,rgba(242,196,124,1) 96deg,rgba(147,64,173,0) 150deg,rgba(147,64,173,0) 360deg),linear-gradient(112deg,rgba(147,64,173,.62) 0%,rgba(223,166,255,.5) 26%,rgba(242,196,124,.66) 50%,rgba(223,166,255,.5) 74%,rgba(147,64,173,.62) 100%);box-shadow:0 4px 16px -6px rgba(147,64,173,.3);animation:ss-ghbeam 4.4s linear infinite;transition:opacity .25s ease,box-shadow .2s ease}',
    '.ss-starbtn:hover .ss-starbtn-ring,.ss-starbtn:focus-visible .ss-starbtn-ring{opacity:1;animation-duration:2.2s;box-shadow:0 8px 22px -6px rgba(147,64,173,.46)}',
    /* 层 2：流动渐变内芯（浅色通透淡兰紫-柔暖金；深色暗夜深紫底，绝不发灰发棕） */
    '.ss-starbtn-core{position:absolute;inset:0;z-index:2;overflow:hidden;border-radius:inherit;pointer-events:none;background-color:#ffffff;background-image:linear-gradient(112deg,#faf5ff 0%,#f1e4fb 26%,#fff6e6 50%,#f1e4fb 74%,#faf5ff 100%);background-size:220% 100%;background-position:50% 50%;box-shadow:inset 0 1px 0 rgba(255,255,255,.92),inset 0 -1px 0 rgba(147,64,173,.1);animation:ss-starflow 6.4s cubic-bezier(.45,0,.25,1) infinite;transition:box-shadow .2s ease}',
    '.ss-starbtn-core:after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;background:radial-gradient(120% 150% at 50% 0%,rgba(255,255,255,.6) 0%,rgba(255,255,255,0) 58%);opacity:.9}',
    '.ss-starbtn:hover .ss-starbtn-core,.ss-starbtn:focus-visible .ss-starbtn-core{animation-duration:2.6s;box-shadow:inset 0 1px 0 rgba(255,255,255,.96),inset 0 -1px 0 rgba(147,64,173,.14)}',
    /* 层 3：周期玻璃扫光（待机长休止 + hover/focus-visible 单次利落扫光） */
    '.ss-starbtn-sheen{position:absolute;top:-30%;bottom:-30%;left:0;width:52%;pointer-events:none;opacity:0;background:linear-gradient(104deg,rgba(255,255,255,0) 0%,rgba(255,255,255,.32) 26%,rgba(255,255,255,.82) 50%,rgba(255,255,255,.32) 74%,rgba(255,255,255,0) 100%);transform:translateX(-150%) skewX(-20deg);animation:ss-sheen-idle 4.2s cubic-bezier(.22,1,.36,1) infinite}',
    '.ss-starbtn:hover .ss-starbtn-sheen,.ss-starbtn:focus-visible .ss-starbtn-sheen{animation:ss-sheen .9s cubic-bezier(.22,1,.36,1) 1}',
    /* 层 4：20×20 双层呼吸星标（描边 + 内芯） */
    '.ss-starbtn-star{position:relative;z-index:3;display:grid;place-items:center;width:20px;height:20px;flex:0 0 20px;color:#b8791f}',
    '.ss-starbtn-star:before{content:"";position:absolute;inset:-3px;border-radius:50%;pointer-events:none;background:radial-gradient(circle,rgba(242,196,124,.5) 0%,rgba(255,224,160,.26) 38%,rgba(255,224,160,.07) 58%,rgba(255,224,160,0) 68%);animation:ss-starhalo 3.6s ease-in-out infinite;transition:opacity .25s ease}',
    '.ss-starbadge{display:block;width:20px;height:20px;animation:ss-staridle 3.6s cubic-bezier(.45,0,.55,1) infinite;transition:transform .34s cubic-bezier(.34,1.56,.64,1)}',
    '.ss-starbtn:hover .ss-starbadge,.ss-starbtn:focus-visible .ss-starbadge{animation:none;transform:rotate(-14deg) scale(1.14)}',
    '.ss-starbtn:active .ss-starbadge{animation:none;transform:rotate(-7deg) scale(1.05)}',
    '.ss-starbadge-outline{fill:currentColor;fill-opacity:.1;stroke:currentColor;stroke-width:1.05;stroke-linejoin:round}',
    '.ss-starbadge-core{fill:currentColor;fill-opacity:.42;transform-box:fill-box;transform-origin:center;animation:ss-starcore 3.6s ease-in-out infinite;transition:fill-opacity .22s ease}',
    '.ss-starbtn:hover .ss-starbadge-core,.ss-starbtn:focus-visible .ss-starbadge-core{animation:none;fill-opacity:1}',
    /* 层 5：3 枚错相 4 角星芒 */
    '.ss-spark{fill:currentColor;stroke:none;opacity:.55;transform-box:fill-box;transform-origin:center;transform:scale(.82);animation:ss-twinkle 2.9s ease-in-out infinite;transition:opacity .22s ease,transform .34s cubic-bezier(.34,1.56,.64,1)}',
    '.ss-spark-2{animation:ss-twinkle-b 3.7s ease-in-out .5s infinite}',
    '.ss-spark-3{animation:ss-twinkle-c 3.1s ease-in-out 1.3s infinite}',
    '.ss-starbtn:hover .ss-spark,.ss-starbtn:focus-visible .ss-spark{animation:none;opacity:.96;transform:scale(1.06)}',
    '.ss-starbtn:hover .ss-spark-1,.ss-starbtn:focus-visible .ss-spark-1{transform:translate(1.5px,-1.5px) scale(1.14)}',
    '.ss-starbtn:hover .ss-spark-2,.ss-starbtn:focus-visible .ss-spark-2{transform:translate(-1.7px,-.7px) scale(1.1)}',
    '.ss-starbtn:hover .ss-spark-3,.ss-starbtn:focus-visible .ss-spark-3{transform:translate(1.4px,1.5px) scale(1.1)}',
    '.ss-starbtn-label{position:relative;z-index:3;letter-spacing:.02em;white-space:nowrap}',
    /* 实时 Star 数：同心嵌套暖金小胶囊（32px 外 / 22px 内） */
    '.ss-starbtn-count{position:relative;z-index:3;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;min-height:22px;padding:0 7px;margin-left:-2px;border:1px solid rgba(242,196,124,.38);border-radius:999px;color:var(--ss-f-warn);background-color:#fff6e5;box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 1px 2px -1px rgba(120,84,20,.16);font-size:11px;font-weight:700;line-height:1.4;font-variant-numeric:tabular-nums;white-space:nowrap;transition:border-color .2s ease,box-shadow .2s ease,background-color .2s ease,transform .22s cubic-bezier(.34,1.56,.64,1)}',
    '.ss-starbtn.has-count{padding:4px 6px 4px 9px}',
    '.ss-starbtn:hover .ss-starbtn-count,.ss-starbtn:focus-visible .ss-starbtn-count{border-color:rgba(242,196,124,.62);box-shadow:inset 0 1px 0 rgba(255,255,255,.72),0 0 0 1px rgba(242,196,124,.3),0 3px 12px -5px rgba(147,64,173,.45);transform:translateY(-.5px)}',
    /* 配对「反馈 · 提个 Issue」按钮 */
    '.ss-feedbackbtn{position:relative;display:inline-flex;align-items:center;gap:6px;min-height:32px;padding:5px 11px;border:1px solid transparent;border-radius:999px;color:var(--ss-text2);background:transparent;font-size:12px;font-weight:600;line-height:1.35;text-decoration:none;white-space:nowrap;transition:color .18s ease,background .18s ease,border-color .18s ease}',
    '.ss-feedbackbtn:hover{color:var(--ss-accent);border-color:var(--ss-f-brandline);background:var(--ss-f-brandtint);text-decoration:none}',
    '.ss-feedbackbtn:focus-visible{outline:2px solid var(--ss-focus);outline-offset:2px}',
    '.ss-feedbackicon{width:15px;height:15px;flex:0 0 auto;transition:transform .22s cubic-bezier(.34,1.56,.64,1)}',
    '.ss-feedbackbtn:hover .ss-feedbackicon{transform:translateY(-1px) scale(1.08)}',
    '.ss-ghslide{position:relative;z-index:3;display:grid;grid-template-columns:0fr;margin-left:-6px;opacity:0;transform:translateZ(0);transition:grid-template-columns .28s cubic-bezier(.22,1,.36,1),margin-left .28s cubic-bezier(.22,1,.36,1),opacity .18s ease}',
    '.ss-starbtn .ss-ghslide{margin-left:-7px}',
    '.ss-ghslide-inner{overflow:hidden;white-space:nowrap;color:var(--ss-text2);font-weight:500}',
    '.ss-starbtn .ss-ghslide-inner{color:#76328d}',
    '.ss-starbtn:hover .ss-ghslide,.ss-starbtn:focus-visible .ss-ghslide,.ss-feedbackbtn:hover .ss-ghslide,.ss-feedbackbtn:focus-visible .ss-ghslide{grid-template-columns:1fr;margin-left:0;opacity:1}',
    /* 已拍板：有实时 Star 数时提示文案永久收起，胶囊宽度 0px 漂移（对齐 dsh-plugin-slim） */
    '.ss-starbtn.has-count .ss-ghslide,.ss-starbtn.has-count:hover .ss-ghslide,.ss-starbtn.has-count:focus-visible .ss-ghslide{display:none}',
    starDarkStyle(STAR_DARK_BODY),
    starDarkMediaStyle(STAR_DARK_BODY),
    /* 结构化防跳行：容器宽度为准（预览台窄屏 / DSH 分屏侧栏容器窄于视口） */
    '.ss-headactions{flex:0 0 auto;flex-wrap:nowrap}',
    '@container skill-slim (max-width:1020px){.ss-shell-topinner{flex-wrap:wrap;row-gap:9px}.ss-headactions{width:100%;justify-content:flex-start}}',
    '@container skill-slim (max-width:700px){.ss-ghdivider{display:none}.ss-headactions{flex-wrap:wrap;row-gap:8px}.ss-ghgroup{flex:1 1 100%}.ss-starbtn{padding:4px 12px 4px 8px}.ss-starbtn.has-count{padding:4px 5px 4px 8px}.ss-starbtn-count{padding:0 6px}}',
    '@keyframes ss-ghbeam{from{--ss-beam:0deg}to{--ss-beam:360deg}}',
    '@keyframes ss-starflow{0%{background-position:100% 50%}50%{background-position:0% 50%}100%{background-position:100% 50%}}',
    '@keyframes ss-sheen{0%{transform:translateX(-150%) skewX(-20deg);opacity:0}18%{opacity:1}100%{transform:translateX(340%) skewX(-20deg);opacity:0}}',
    '@keyframes ss-sheen-idle{0%,62%{transform:translateX(-150%) skewX(-20deg);opacity:0}72%{opacity:.95}96%,100%{transform:translateX(340%) skewX(-20deg);opacity:0}}',
    '@keyframes ss-staridle{0%,100%{transform:translateY(0) rotate(0) scale(1)}50%{transform:translateY(-1.5px) rotate(-6deg) scale(1.06)}}',
    '@keyframes ss-starcore{0%,100%{opacity:.55;transform:scale(.92)}50%{opacity:1;transform:scale(1.06)}}',
    '@keyframes ss-starhalo{0%,100%{opacity:.45;transform:scale(.9)}50%{opacity:1;transform:scale(1.1)}}',
    '@keyframes ss-twinkle{0%,100%{opacity:.22;transform:scale(.7)}50%{opacity:.95;transform:scale(1.05)}}',
    '@keyframes ss-twinkle-b{0%,100%{opacity:.2;transform:scale(.72) rotate(0)}55%{opacity:.95;transform:scale(1.06) rotate(-18deg)}}',
    '@keyframes ss-twinkle-c{0%,100%{opacity:.15;transform:scale(.5) rotate(0)}40%{opacity:.95;transform:scale(1.22) rotate(28deg)}}',
    /* 降低动态效果：停用流光 / 扫光 / 浮起 / 闪烁与 hover 位移，保留清晰静态星标与单轮廓 */
    '@media(prefers-reduced-motion:reduce){.ss-starbtn,.ss-starbtn-ring,.ss-starbtn-core,.ss-starbtn-sheen,.ss-starbtn-star,.ss-starbadge,.ss-starbadge-core,.ss-spark,.ss-starbtn-count,.ss-ghslide,.ss-feedbackbtn,.ss-feedbackicon{animation:none!important;transition:none!important}.ss-starbtn:hover,.ss-starbtn:active,.ss-starbtn:hover .ss-starbadge,.ss-starbtn:focus-visible .ss-starbadge,.ss-starbtn:hover .ss-starbtn-star,.ss-starbtn:hover .ss-starbtn-sheen,.ss-starbtn:hover .ss-starbtn-count{transform:none!important}.ss-starbtn-ring{animation:none!important;opacity:.6!important}.ss-starbtn-core{animation:none!important;background-position:50% 50%!important}.ss-starbtn-sheen{opacity:0!important;transform:translateX(-150%) skewX(-20deg)!important}.ss-starbadge,.ss-starbadge-core{transform:none!important}.ss-starbadge-core{opacity:1!important;fill-opacity:.4!important}.ss-spark{opacity:.75!important;transform:none!important}.ss-starbtn-star:before{animation:none!important;opacity:.85!important;transform:none!important}.ss-feedbackicon,.ss-feedbackbtn:hover .ss-feedbackicon{transform:none!important}}',
  ]
  var EXTRA_STYLE = [
    '.ss-usagebar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:9px 14px;border-top:1px solid var(--ss-hair);background:var(--ss-soft);color:var(--ss-text2);font-size:12px}.ss-usagebar span{flex:1;min-width:200px}.ss-usageerror{color:var(--ss-f-danger)}',
    '.ss-evidence{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:2px 0}.ss-evidence-item{display:inline-flex;align-items:center;padding:1px 7px;border:1px solid var(--ss-hair);border-radius:999px;background:var(--ss-soft);color:var(--ss-text2);font-size:11px}.ss-evidence-warn{border-color:var(--ss-f-danger);background:var(--ss-f-dangerbg);color:var(--ss-f-danger);font-weight:650}',
    '.ss-lockbtn[aria-pressed="true"]{border-color:var(--ss-accent);color:var(--ss-f-accent);background:var(--ss-f-brandtint)}',
    '.ss-promo-confirm{margin-top:9px;padding:9px 11px;border:1px solid var(--ss-f-promoline);border-radius:9px;background:var(--ss-card);color:var(--ss-text2);font-size:12px}.ss-promo-confirm p{margin:0}',
    '.ss-confirmwarn{margin:6px 0 0;color:var(--ss-f-warn);font-size:12px}',
  ]

  function ensureStyle() {
    if (typeof document === 'undefined' || !document.head) return
    if (document.querySelector('style[' + STYLE_MARKER + ']') !== null) return
    var style = document.createElement('style')
    style.setAttribute(STYLE_MARKER, '')
    style.textContent = STYLE_TEXT + '\n' + EXTRA_STYLE.join('\n') + '\n' + STAR_STYLE.join('\n')
    document.head.appendChild(style)
  }

  function number(value) { return typeof value === 'number' && isFinite(value) ? value : 0 }

  function formatNumber(value) {
    try { return new Intl.NumberFormat('zh-CN').format(number(value)) } catch (_) { return String(number(value)) }
  }

  function formatTokens(value) { return '~' + formatNumber(value) + ' tokens' }

  function formatBytes(value) {
    var bytes = number(value)
    if (bytes >= 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB'
    return (bytes / 1024).toFixed(bytes >= 10240 ? 0 : 1) + ' KB'
  }

  function formatDateTime(value) {
    if (typeof value !== 'string' || !value) return ''
    var date = new Date(value)
    if (!isFinite(date.getTime())) return value
    var pad = function (n) { return n < 10 ? '0' + n : String(n) }
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
  }

  function readableError(error, fallback) {
    if (error && typeof error.message === 'string' && error.message) return error.message
    if (typeof error === 'string' && error) return error
    return fallback || '网络连接失败，请确认 DSH 正在运行后再试。'
  }

  /* DSH 0.3 准入层可能直接返回纯文本 401/403/503：按状态码映射结构化错误，绝不谎报。 */
  function classifyHttpFailure(status) {
    if (status === 401) return 'UNAUTHORIZED'
    if (status === 403) return 'FORBIDDEN'
    if (status === 503) return 'HOST_AUTH_UNAVAILABLE'
    return ''
  }

  var SAFE_UNCHANGED_CODES = [
    'HOST_IDENTITY_UNVERIFIED', 'UNAUTHORIZED', 'FORBIDDEN', 'HOST_AUTH_UNAVAILABLE',
    'SKILL_CONFLICT', 'UNDO_CONFLICT', 'READONLY_SKILL', 'INVALID_FRONTMATTER',
    'INVALID_INPUT', 'SKILL_NOT_FOUND', 'SNAPSHOT_NOT_FOUND',
    'PROTECTED_SKILL', 'PROTECTION_UNAVAILABLE',
  ]

  function isSafeUnchangedWriteError(code) { return SAFE_UNCHANGED_CODES.indexOf(String(code || '')) !== -1 }

  function errorTitle(error) {
    var code = error && error.code
    if (code === 'HOST_IDENTITY_UNVERIFIED') return '无法确认宿主身份，已拒绝本次写入'
    if (code === 'UNAUTHORIZED' || code === 'FORBIDDEN') return '当前会话未通过 DSH 身份验证，已拒绝本次操作'
    if (code === 'HOST_AUTH_UNAVAILABLE') return 'DSH 身份验证服务暂不可用，本次未写入'
    if (code === 'SKILL_CONFLICT') return '技能文件刚被外部修改，本次未写入'
    if (code === 'UNDO_CONFLICT') return '撤销已停止，避免覆盖外部改动'
    if (code === 'READONLY_SKILL') return '这个技能是只读的'
    if (code === 'INVALID_FRONTMATTER') return 'SKILL.md 头部配置不合法'
    if (code === 'SKILL_NOT_FOUND') return '没有找到这个技能'
    if (code === 'SNAPSHOT_NOT_FOUND') return '没有可撤销的快照'
    if (code === 'INVALID_INPUT') return '请求参数不完整，本次未写入'
    if (code === 'PROTECTED_SKILL') return '这个技能已被保护锁锁定，本次未写入'
    if (code === 'PROTECTION_UNAVAILABLE') return '保护名单文件已损坏，已锁定所有休眠写操作'
    if (code === 'INSTALL_BUSY') return '已有一次插件安装在后台进行'
    if (code === 'ALREADY_INSTALLED') return '轻装 · 插件已经安装过'
    if (code === 'INSTALL_UNSUPPORTED') return '当前 DSH 宿主不支持一键安装'
    if (code === 'INSTALL_FAILED') return '宿主安装轻装 · 插件失败'
    if (code === 'INSTALL_RESULT_UNKNOWN') return '安装结果待确认'
    return '这次操作没有完成'
  }

  function errorHint(error) {
    var code = error && error.code
    if (code === 'HOST_IDENTITY_UNVERIFIED') return '本次没有修改任何技能文件。请从 DSH 面板内打开本页面操作，或升级 DSH 后重试。'
    if (code === 'UNAUTHORIZED' || code === 'FORBIDDEN') return '本次没有修改任何技能文件。请刷新 DSH 页面或重新打开面板后再试。'
    if (code === 'HOST_AUTH_UNAVAILABLE') return '本次没有修改任何技能文件。请稍后重试。'
    if (code === 'SKILL_CONFLICT') return '文件哈希与体检时不一致。为防止覆盖你的新编辑，本次没有写入；请重新体检后再操作。'
    if (code === 'UNDO_CONFLICT') return '快照写入后文件又被外部编辑，不能强制整文件回滚。请保留当前文件并手动检查，或重新体检。'
    if (code === 'READONLY_SKILL') return '插件附带、内置、运行时或符号链接技能不能用本地开关切换；请按卡片中的来源指引进插件页管理。'
    if (code === 'INVALID_FRONTMATTER') return '文件缺少合法 YAML frontmatter，或改写后的名称、简介校验失败。本次拒绝写入，请检查 SKILL.md 头部。'
    if (code === 'SKILL_NOT_FOUND') return '这个技能可能已被删除或移出技能目录。本次没有修改任何技能文件，请重新体检后再操作。'
    if (code === 'SNAPSHOT_NOT_FOUND') return '没有找到对应快照，可能已被新的操作替换或已撤销。本次没有修改任何技能文件，请重新体检确认当前状态。'
    if (code === 'INVALID_INPUT') return '请求缺少必要字段，本次没有修改任何技能文件。请重新体检后再试。'
    if (code === 'PROTECTED_SKILL') return '本次没有修改任何技能文件。请先点技能名称旁的小锁解除保护，再执行休眠。'
    if (code === 'PROTECTION_UNAVAILABLE') return '本次没有修改任何技能文件。请用顶部「备份并重置保护名单」恢复后再操作。'
    if (code === 'INSTALL_BUSY') return '请等待后台安装结束后重试，或改用复制命令手动安装。'
    if (code === 'ALREADY_INSTALLED') return '无需重复安装；刷新页面即可看到合体后的「轻装」顶栏。'
    if (code === 'INSTALL_UNSUPPORTED') return '请改用复制命令手动安装 dsh-plugin-slim。'
    if (code === 'INSTALL_FAILED') return '请改用复制命令手动安装 dsh-plugin-slim；本次未修改任何技能文件。'
    if (code === 'INSTALL_RESULT_UNKNOWN') return '请刷新页面核对是否已安装；不确定时请改用复制命令手动安装。'
    return readableError(error) + '；本次操作结果待确认，请点击「重新体检」核对最新状态。'
  }

  function normalizeSort(value) {
    for (var index = 0; index < SORT_OPTIONS.length; index += 1) {
      if (SORT_OPTIONS[index].id === value) return value
    }
    return 'resident'
  }

  var ON_DEMAND_FILTERS = { truncated: true, shadowed: true, overlap: true, 'hibernated-failed': true, excluded: true }

  /* 主状态 Tab 永远显示；异常类 Tab 仅计数 > 0（或当前已选中）时按需出现，绝不新增第 4 行工具条。 */
  function visibleFiltersForCounts(counts, activeFilter) {
    var current = counts || {}
    return FILTERS.filter(function (item) {
      if (!ON_DEMAND_FILTERS[item.id]) return true
      return number(current[item.id]) > 0 || activeFilter === item.id
    })
  }

  function filterSkills(skills, options) {
    var list = Array.isArray(skills) ? skills : []
    var opts = options || {}
    var filter = opts.filter || 'all'
    var source = opts.source || 'all'
    var usage = opts.usage || null
    var needle = String(opts.query || '').trim().toLocaleLowerCase()
    return list.filter(function (skill) {
      var footprint = skill.footprint || {}
      var usageRow = usageForSkill(usage, skill)
      var filterMatch = filter === 'all'
        || (filter === 'protected' ? skill.protected === true
          : filter === 'hibernated-failed' ? skill.status === 'hibernated' && Boolean(usageRow) && usageRow.modelNotInvocableFailed > 0
            : filter === 'truncated' ? skill.shadowed !== true && footprint.descriptionTruncated === true
              : filter === 'overlap' ? Array.isArray(skill.overlapGroupIds) && skill.overlapGroupIds.length > 0
                : skill.status === filter)
      var sourceMatch = source === 'all' || skill.sourceGroup === source
      if (!filterMatch || !sourceMatch) return false
      if (Array.isArray(opts.focusIds) && opts.focusIds.indexOf(skill.id) === -1) return false
      if (!needle) return true
      var haystack = [skill.name, skill.purpose, skill.description, skill.sourceLabel, skill.source]
        .concat(Array.isArray(skill.badges) ? skill.badges : []).join(' ').toLocaleLowerCase()
      return haystack.indexOf(needle) !== -1
    })
  }

  function usageCount(usage, skill, field) {
    var row = usageForSkill(usage, skill)
    return row ? number(row[field]) : 0
  }

  function sortSkills(skills, sortKey, usage) {
    var list = (Array.isArray(skills) ? skills : []).slice()
    var key = normalizeSort(sortKey)
    if (key === 'body') {
      return list.sort(function (left, right) {
        return number(right.footprint && right.footprint.bodyTokens) - number(left.footprint && left.footprint.bodyTokens)
          || String(left.name).localeCompare(String(right.name))
      })
    }
    if (key === 'model') {
      return list.sort(function (left, right) {
        return usageCount(usage, right, 'modelAttempts') - usageCount(usage, left, 'modelAttempts')
          || String(left.name).localeCompare(String(right.name))
      })
    }
    if (key === 'manual') {
      return list.sort(function (left, right) {
        return usageCount(usage, right, 'manualInvocations') - usageCount(usage, left, 'manualInvocations')
          || String(left.name).localeCompare(String(right.name))
      })
    }
    if (key === 'name') return list.sort(function (left, right) { return String(left.name).localeCompare(String(right.name)) })
    return list
  }

  function computeSelectionDelta(skills) {
    var list = Array.isArray(skills) ? skills : []
    var saved = 0
    var added = 0
    var hibernateCount = 0
    var restoreCount = 0
    list.forEach(function (skill) {
      var footprint = skill.footprint || {}
      if (skill.status === 'resident') { hibernateCount += 1; saved += number(footprint.residentTokens) }
      else if (skill.status === 'hibernated') { restoreCount += 1; added += number(footprint.potentialResidentTokens) }
    })
    return { count: list.length, hibernateCount: hibernateCount, restoreCount: restoreCount, savedTokens: saved, addedTokens: added }
  }

  /* 跨插件嵌入协议 v1.1：宿主扫描模式归一（仅 'both' 视为联合体检，其余一律 'current'）。 */
  function normalizeScanMode(value) { return value === 'both' ? 'both' : 'current' }

  /* 顶栏描述符展示签名：仅当展示字段或禁用状态真正变化时才允许重新上报，避免无限重渲染循环。 */
  function embeddedTopActionsSignature(descriptor) {
    if (!descriptor || !Array.isArray(descriptor.actions)) return ''
    var parts = [descriptor.summary, descriptor.summaryTitle, descriptor.loading ? '1' : '0', String(descriptor.busy || '')]
    descriptor.actions.forEach(function (action) {
      parts.push(action.key, action.label, action.disabled ? '1' : '0', action.title || '')
    })
    return parts.join('\u0001')
  }

  /* 纯函数：按协议 v1.1 构造顶栏动作描述符（无副作用、不触碰宿主状态）。 */
  function buildEmbeddedTopActionsDescriptor(input) {
    var source = input || {}
    var loading = source.loading === true
    var busy = typeof source.busy === 'string' ? source.busy : ''
    var hasReport = source.hasReport === true
    var loadError = source.loadError === true
    var registryPending = source.registryPending === true
    var summary = source.summary || {}
    var snapshot = source.snapshot || null
    var refresh = typeof source.refresh === 'function' ? source.refresh : function () {}
    var undoAction = typeof source.undo === 'function' ? source.undo : function () {}
    var text
    if (loading && !hasReport) text = '加载中…'
    else if (registryPending) text = '注册表初始化中…'
    else if (hasReport) text = '常驻 ' + formatTokens(summary.totalCatalogTokens || 0) + ' · 已省 ' + formatTokens(summary.savedResidentTokens || 0)
    else if (loadError) text = '体检失败 · 可重新体检'
    else text = '暂无技能报告'
    var title
    if (hasReport) {
      title = '常驻 ' + formatNumber(summary.activeResidentSkills || 0) + ' 个技能 · 已休眠 ' + formatNumber(summary.hibernatedSkills || 0) + ' 个 · 共 ' + formatNumber(summary.totalSkills || 0) + ' 个 · 每轮技能目录约 ' + formatTokens(summary.totalCatalogTokens || 0) + '（含框架提示 ' + formatTokens(summary.catalogWrapperTokens || 0) + '）' + (registryPending ? ' · 技能注册表仍在初始化，清单可能不完整' : '')
    } else if (loading) title = '正在静态读取技能目录…'
    else if (loadError) title = '没有拿到技能报告，也未修改任何文件；可点击重新体检重试'
    else title = '尚未取得技能报告'
    return {
      summary: text,
      summaryTitle: title,
      loading: loading,
      busy: busy,
      refresh: refresh,
      actions: [
        {
          key: 'undo',
          icon: 'undo',
          label: busy === 'undo' ? '撤销中…' : '撤销',
          disabled: loading || Boolean(busy) || !snapshot,
          title: snapshot ? '撤销：' + (snapshot.summary || '最近一次修改') : '当前没有可撤销的快照',
          onClick: undoAction,
        },
        {
          key: 'refresh',
          icon: 'refresh',
          label: loading ? '体检中…' : '重新体检',
          disabled: loading || Boolean(busy),
          onClick: refresh,
        },
      ],
    }
  }

  /* M5 深度诊断：纯函数归一化。旧报告没有 diagnostics 时安全降级为空结构，绝不抛错。 */
  function arrayOf(value) { return Array.isArray(value) ? value : [] }

  function emptyDiagnostics() {
    return {
      overlapGroups: [], overlapTruncated: false, overlapSkillIds: [],
      budget: { totalResidentLineTokens: 0, topResident: [], topResidentSharePercent: 0, truncationRisks: [], nearLimitSkills: [] },
      shadowChains: [],
      summary: { overlapGroupCount: 0, overlapSkillCount: 0, overlapSavableTokens: 0, truncationRiskCount: 0, triggerLostCount: 0, nearLimitCount: 0, shadowChainCount: 0, totalDiagnosticCount: 0 },
    }
  }

  function normalizeDiagnostics(report) {
    var base = emptyDiagnostics()
    var diag = report && typeof report === 'object' ? report.diagnostics : null
    if (!diag || typeof diag !== 'object') return base
    var budget = diag.budget && typeof diag.budget === 'object' ? diag.budget : {}
    var summary = diag.summary && typeof diag.summary === 'object' ? diag.summary : {}
    var groups = arrayOf(diag.overlapGroups)
    var chains = arrayOf(diag.shadowChains)
    var risks = arrayOf(budget.truncationRisks)
    var nearLimit = arrayOf(budget.nearLimitSkills)
    base.overlapGroups = groups
    base.overlapTruncated = diag.overlapTruncated === true
    base.overlapSkillIds = arrayOf(diag.overlapSkillIds)
    base.budget = {
      totalResidentLineTokens: number(budget.totalResidentLineTokens),
      topResident: arrayOf(budget.topResident),
      topResidentSharePercent: number(budget.topResidentSharePercent),
      truncationRisks: risks,
      nearLimitSkills: nearLimit,
    }
    base.shadowChains = chains
    var lost = risks.filter(function (risk) { return risk && risk.triggerLost === true }).length
    base.summary = {
      overlapGroupCount: number(summary.overlapGroupCount) || groups.length,
      overlapSkillCount: number(summary.overlapSkillCount) || base.overlapSkillIds.length,
      overlapSavableTokens: number(summary.overlapSavableTokens),
      truncationRiskCount: number(summary.truncationRiskCount) || risks.length,
      triggerLostCount: number(summary.triggerLostCount) || lost,
      nearLimitCount: number(summary.nearLimitCount) || nearLimit.length,
      shadowChainCount: number(summary.shadowChainCount) || chains.length,
      totalDiagnosticCount: 0,
    }
    base.summary.totalDiagnosticCount = number(summary.totalDiagnosticCount)
      || (base.summary.overlapGroupCount + base.summary.truncationRiskCount + base.summary.shadowChainCount)
    return base
  }

  /* 0 异常且无近限/分析截断时，诊断区完全不渲染（零占位）；绝不因普通 topResident 非空强行占位。 */
  function hasDiagnostics(diag) {
    if (!diag) return false
    return diag.summary.totalDiagnosticCount > 0 || diag.summary.nearLimitCount > 0 || diag.overlapTruncated === true
  }

  function hasDiagnosticAnomalies(diag) {
    if (!diag) return false
    var s = diag.summary
    return s.overlapGroupCount > 0 || s.truncationRiskCount > 0 || s.shadowChainCount > 0
  }

  function overlapGroupsForSkill(diag, skillId) {
    return arrayOf(diag && diag.overlapGroups).filter(function (group) {
      return arrayOf(group && group.members).some(function (member) { return member && member.id === skillId })
    })
  }

  function shadowChainsForSkill(diag, skillId) {
    return arrayOf(diag && diag.shadowChains).filter(function (chain) {
      if (!chain) return false
      if (chain.winner && chain.winner.id === skillId) return true
      return arrayOf(chain.losers).some(function (loser) { return loser && loser.id === skillId })
    })
  }

  function truncationRiskForSkill(diag, skillId) {
    return arrayOf(diag && diag.budget && diag.budget.truncationRisks).filter(function (risk) { return risk && risk.id === skillId })[0] || null
  }

  function overlapGroupById(diag, groupId) {
    return arrayOf(diag && diag.overlapGroups).filter(function (group) { return group && group.id === groupId })[0] || null
  }

  function focusSkillIdsForGroup(group) {
    return arrayOf(group && group.members).map(function (member) { return member && member.id }).filter(Boolean)
  }

  /* v0.3.0 正交四事实：用量与静态报告彻底解耦，用量只允许按需拉取。 */
  function normalizeUsage(data) {
    var source = data && typeof data === 'object' ? data : {}
    var coverage = source.coverage && typeof source.coverage === 'object' ? source.coverage : {}
    var byName = source.bySkillName && typeof source.bySkillName === 'object' ? source.bySkillName : {}
    var unknownCalls = arrayOf(source.unknownNameCalls).map(function (item) {
      return { name: String((item && item.name) || ''), attempts: number(item && item.attempts), lastAttemptAt: (item && item.lastAttemptAt) || null }
    }).filter(function (item) { return item.name !== '' })
    return {
      loaded: true,
      windowDays: number(source.windowDays) || 30,
      generatedAt: typeof source.generatedAt === 'string' ? source.generatedAt : null,
      cached: source.cached === true,
      coverage: {
        status: typeof coverage.status === 'string' ? coverage.status : (coverage.unknown === true ? 'unknown' : 'complete'),
        unknown: coverage.unknown === true,
        truncated: coverage.truncated === true,
        sessionsScanned: number(coverage.sessionsScanned),
        windowCoveredDays: number(coverage.windowCoveredDays),
        reason: coverage.reason || null,
        note: typeof coverage.note === 'string' ? coverage.note : '',
      },
      bySkillName: byName,
      unknownNameCalls: unknownCalls,
    }
  }

  function usageForSkill(usage, skill) {
    if (!usage || !usage.bySkillName || !skill || typeof skill.name !== 'string') return null
    var row = usage.bySkillName[skill.name]
    if (!row || typeof row !== 'object') return null
    return {
      name: skill.name,
      modelAttempts: number(row.modelAttempts),
      modelSucceeded: number(row.modelSucceeded),
      modelFailed: number(row.modelFailed),
      modelNotInvocableFailed: number(row.modelNotInvocableFailed),
      modelOutcomeUnknown: number(row.modelOutcomeUnknown),
      manualInvocations: number(row.manualInvocations),
      lastAttemptAt: row.lastAttemptAt || null,
      lastSuccessAt: row.lastSuccessAt || null,
      lastManualAt: row.lastManualAt || null,
      lastUsedAt: row.lastUsedAt || null,
      attribution: typeof row.attribution === 'string' ? row.attribution : 'name-level',
    }
  }

  function usageBarState(state) {
    var source = state || {}
    var status = source.status === 'loading' ? 'loading' : source.status === 'ready' ? 'ready' : 'idle'
    var usage = source.usage || null
    if (status === 'loading') return { status: 'loading', text: '正在分析近 30 天触发记录…', actionLabel: '', canRefresh: false, unknownCalls: 0 }
    if (status === 'idle' || !usage) {
      return { status: 'idle', text: '近 30 天可观测触发记录：按需统计（仅读触发元数据，不读聊天正文）', actionLabel: '分析近 30 天触发', canRefresh: false, unknownCalls: 0 }
    }
    var coverage = usage.coverage
    if (coverage.unknown) {
      return { status: 'ready', text: '用量未知：宿主未提供会话查询，本次不统计触发记录（规则引用仍照常展示）', actionLabel: '重新统计', canRefresh: true, unknownCalls: 0 }
    }
    var text = '近 30 天记录：' + (coverage.truncated ? '部分覆盖（已截断）' : '完整')
      + ' · 覆盖 ' + formatNumber(coverage.windowCoveredDays) + ' 天（' + formatNumber(coverage.sessionsScanned) + ' 个会话）'
    var rules = source.ruleScan
    if (rules && Array.isArray(rules.scannedFiles)) text += '· 规则已扫 ' + formatNumber(rules.scannedFiles.length) + ' 份'
    var unknownCalls = usage.unknownNameCalls.length
    if (unknownCalls > 0) text += ' · 模型曾尝试调用 ' + formatNumber(unknownCalls) + ' 个不存在的技能名'
    return { status: 'ready', text: text, actionLabel: '重新统计', canRefresh: true, unknownCalls: unknownCalls }
  }

  function buildExpectedHashes(skills) {
    var list = Array.isArray(skills) ? skills : []
    var hashes = {}
    list.forEach(function (skill) {
      if (!skill || typeof skill.id !== 'string' || !skill.id) return
      var hash = skill.fileSha256
      if (typeof hash === 'string' && /^[0-9a-fA-F]{64}$/.test(hash)) hashes[skill.id] = hash
    })
    return hashes
  }

  function isHibernatedFailed(skill, usage) {
    var row = usageForSkill(usage, skill)
    return Boolean(skill) && skill.status === 'hibernated' && Boolean(row) && row.modelNotInvocableFailed > 0
  }

  function isProtectable(skill) {
    return Boolean(skill) && skill.canToggle === true && (skill.status === 'resident' || skill.status === 'hibernated')
  }

  function userInvocableHint(skill) {
    if (!skill || skill.userInvocable !== false) return ''
    return '不支持 /' + (skill.name || '技能名') + ' 手动唤起，休眠后在恢复前将彻底无法触发'
  }

  function hasAge(skill) { return Boolean(skill) && typeof skill.ageDays === 'number' && isFinite(skill.ageDays) }

  /* 卡片 1 行紧凑证据条：触发记录 / 休眠后仍被尝试 / 规则引用 / 本机年龄。 */
  function evidenceItems(skill, usage) {
    var items = []
    if (!skill) return items
    var row = usageForSkill(usage, skill)
    var coverage = usage && usage.coverage
    var fresh = hasAge(skill) && skill.ageDays < 7
    var stats = row || { modelSucceeded: 0, modelFailed: 0, manualInvocations: 0, modelNotInvocableFailed: 0 }
    if (coverage && !coverage.unknown) {
      if (stats.modelSucceeded + stats.modelFailed + stats.manualInvocations > 0) {
        items.push({ kind: 'trigger', warn: false, text: '近 30 天：模型成功 ' + formatNumber(stats.modelSucceeded) + (stats.modelFailed > 0 ? '（失败 ' + formatNumber(stats.modelFailed) + '）' : ' ') + '· 手动 /' + skill.name + ' ' + formatNumber(stats.manualInvocations) })
      } else if (fresh) {
        items.push({ kind: 'fresh', warn: false, text: '新加入（' + formatNumber(skill.ageDays) + ' 天 · 观察中）' })
      } else if (coverage.truncated) {
        items.push({ kind: 'quiet', warn: false, text: '已扫描范围内未见触发' })
      } else {
        items.push({ kind: 'quiet', warn: false, text: '近 30 天无触发记录（不含文件直读）' })
      }
      if (skill.status === 'hibernated' && stats.modelNotInvocableFailed > 0) {
        items.push({ kind: 'alert', warn: true, text: '休眠后模型仍尝试 ' + formatNumber(stats.modelNotInvocableFailed) + ' 次' })
      }
    } else if (fresh) {
      items.push({ kind: 'fresh', warn: false, text: '新加入（' + formatNumber(skill.ageDays) + ' 天 · 观察中）' })
    }
    var refs = arrayOf(skill.ruleRefs)
    if (refs.length) {
      var high = refs.filter(function (ref) { return ref && ref.confidence === 'high' }).length
      items.push({ kind: 'rules', warn: false, text: '规则引用 ' + formatNumber(refs.length) + ' 处（' + (high > 0 ? '高可信' : '弱证据') + '）' })
    }
    if (hasAge(skill)) items.push({ kind: 'age', warn: false, text: skill.ageDays <= 0 ? '今日新建' : '本机 ' + formatNumber(skill.ageDays) + ' 天' })
    return items
  }

  function ruleKindText(kind) {
    if (kind === 'slash') return '斜杠命令引用：休眠后模型调用 skill 工具会失败'
    if (kind === 'path') return '路径直引：规则可能走文件直读，触发计数会偏低'
    return '按名提及：弱证据，未必是真实触发'
  }

  function usageCoverageNote(usage) {
    if (!usage) return '覆盖边界：仅统计宿主可枚举会话中的 skill 工具调用与 /技能名 手动唤起，不读取聊天消息正文，不含文件直读。'
    var coverage = usage.coverage
    if (coverage.unknown) return '覆盖边界：宿主未提供会话查询，本次用量未知；绝不读取聊天消息正文。'
    return '覆盖边界：' + (coverage.truncated ? '部分覆盖（已截断）' : '完整') + ' · 覆盖 ' + formatNumber(coverage.windowCoveredDays) + ' 天 / ' + formatNumber(coverage.sessionsScanned) + ' 个会话；仅统计结构化触发元数据，绝不读取聊天消息正文，不含文件直读。'
  }

  function installResultMessage(data) {
    var application = (data && data.application) || null
    if (application === 'applied') return { state: 'done', text: '已安装 dsh-plugin-slim，正在等待热合体；稍后刷新即可看到合体顶栏。' }
    if (application === 'restart-required') return { state: 'done', text: '已安装 dsh-plugin-slim，重启 DSH 后自动合体到同一个「轻装」顶栏。' }
    return { state: 'unknown', text: '安装请求已提交，结果待确认；请刷新页面核对，或改用复制命令手动安装。' }
  }

  var LOADING_FLAP_STAGES = ['扫描目录', '核对规则', '核算体积']
  var LOADING_REVEAL_DELAY_MS = 120
  var FLAP_STEP_MS = 36
  var FLAP_SETTLE_MS = 300

  function prefersReducedMotion() {
    try {
      return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches === true
    } catch (_) { return false }
  }

  /* 翻牌位 diff：只翻发生变化的字符位；first=true 表示首次落位（全位错拍翻动）。 */
  function buildFlapCells(previous, next, options) {
    var opts = options || {}
    var prev = typeof previous === 'string' ? previous : ''
    var text = typeof next === 'string' ? next : next === null || next === undefined ? '' : String(next)
    var step = typeof opts.step === 'number' && isFinite(opts.step) ? opts.step : FLAP_STEP_MS
    var force = opts.first === true
    var length = Math.max(prev.length, text.length)
    var cells = []
    for (var index = 0; index < length; index++) {
      var prevChar = index < prev.length ? prev.charAt(index) : ' '
      var nextChar = index < text.length ? text.charAt(index) : ' '
      cells.push({ index: index, prev: prevChar, next: nextChar, changed: force || prevChar !== nextChar, delay: index * step })
    }
    return cells
  }

  /* 版本号只认真实字段，绝不硬编码假版本。 */
  function reportVersionText(report) {
    var raw = report && typeof report.version === 'string' ? report.version.trim() : ''
    return raw ? 'v' + raw : ''
  }

  function officialBadgeLabel(skill) {
    var row = skill || {}
    if (row.officialKind === 'builtin' || (row.isOfficial === true && row.sourceGroup === 'builtin') || row.source === 'bundled') return '官方内置'
    if (row.officialKind === 'plugin' || (row.isOfficial === true && row.sourceGroup === 'plugin')) return '官方插件'
    return ''
  }

  /* 旧版或精简报告缺少 triggerScenario 时，按已有字段诚实生成兜底一句（绝不编造未观测事实）。 */
  function fallbackTriggerScenario(skill) {
    var row = skill || {}
    var name = typeof row.name === 'string' && row.name ? row.name : '技能名'
    var model = row.modelInvocable !== false
    var manual = row.userInvocable !== false
    var refs = Array.isArray(row.ruleRefs) ? row.ruleRefs.length : 0
    if (row.shadowed === true || row.status === 'shadowed') return '被更高优先级的同名技能（' + (row.shadowedBy || '高优先级来源') + '）遮蔽，当前不进入每轮目录，也不会被触发。'
    if (row.excludedByHost === true || row.status === 'excluded') return '已被宿主 excludedSkills 配置排除，不进入每轮目录（常驻 0），当前不会被触发。'
    var how = model && manual ? '模型可自动触发，也可手动输入 /' + name + ' 唤起'
      : model ? '仅模型自动触发，不支持手动输入 /' + name + ' 唤起'
        : manual ? '不支持模型自动触发，仅在手动输入 /' + name + ' 时触发'
          : '既不支持模型自动触发，也不支持手动唤起（宿主内部调用）'
    var official = officialBadgeLabel(row)
    var head
    if (official === '官方内置') head = model ? 'DSH 官方内置技能（只读），常驻每轮目录：' : 'DSH 官方内置技能（只读），平时不占每轮目录：'
    else if (row.source === 'runtime' || row.source === 'virtual') head = model ? '宿主运行时/虚拟技能，随当前模式注入，无本地可写文件：' : '宿主运行时/虚拟技能，平时不占每轮目录（无本地可写文件）：'
    else if (row.source === 'plugin' || row.readOnlyReason === 'plugin-provided') head = (official === '官方插件' ? '官方插件（' : '插件（') + (row.ownerPlugin || '未知插件') + '）附带技能，' + (model ? '随插件启用进入每轮目录，' : '平时不占每轮目录，') + '停用对应插件可一并移除：'
    else if (!model || row.status === 'hibernated') return '已常驻休眠，不进入每轮目录：' + (manual ? '仍可手动输入 /' + name + ' 唤起。' : '恢复常驻前无法触发。') + (refs > 0 ? ' 已被官方规则文件引用（' + refs + ' 处），在对应范围内可能被规则显式引导触发。' : '')
    else head = '本地技能，常驻每轮目录：'
    var text = head + how + '。'
    if (refs > 0) text += ' 已被官方规则文件引用（' + refs + ' 处），在对应范围内可能被规则显式引导触发。'
    return text
  }

  function skillScenarioText(skill) {
    var row = skill || {}
    var own = typeof row.triggerScenario === 'string' ? row.triggerScenario.trim() : ''
    return own || fallbackTriggerScenario(row)
  }

  function isValidStarCount(count) {
    return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0
  }

  function formatStarCount(count) {
    if (!isValidStarCount(count)) return ''
    var n = count === 0 ? 0 : count
    if (n < 1000) return String(n)
    if (n >= 999950) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M'
    return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k'
  }

  function formatExactStarCount(count) {
    if (!isValidStarCount(count)) return ''
    var n = count === 0 ? 0 : count
    try { return n.toLocaleString('en-US') } catch (_) { return String(n) }
  }

  function githubStarsStorage() {
    try {
      if (typeof window !== 'undefined' && window && window.localStorage) return window.localStorage
      if (typeof localStorage !== 'undefined' && localStorage) return localStorage
    } catch (_) {}
    return null
  }

  function readGithubStarsCache(nowMs) {
    var storage = githubStarsStorage()
    if (!storage) return null
    var raw = null
    try { raw = storage.getItem(GITHUB_STARS_STORAGE_KEY) } catch (_) { return null }
    if (!raw) return null
    var parsed = null
    try { parsed = JSON.parse(raw) } catch (_) { return null }
    if (!parsed || !isValidStarCount(parsed.stars)) return null
    var fetchedAt = typeof parsed.fetchedAt === 'number' && isFinite(parsed.fetchedAt) ? parsed.fetchedAt : NaN
    if (!isFinite(fetchedAt)) return null
    var now = typeof nowMs === 'number' && isFinite(nowMs) ? nowMs : Date.now()
    var age = now - fetchedAt
    return { stars: parsed.stars, fetchedAt: fetchedAt, fresh: age >= 0 && age < GITHUB_STARS_TTL_MS }
  }

  function writeGithubStarsCache(stars, fetchedAtMs) {
    if (!isValidStarCount(stars)) return false
    var storage = githubStarsStorage()
    if (!storage) return false
    var ts = typeof fetchedAtMs === 'number' && isFinite(fetchedAtMs) ? fetchedAtMs : Date.now()
    try {
      storage.setItem(GITHUB_STARS_STORAGE_KEY, JSON.stringify({ stars: stars, fetchedAt: ts }))
      return true
    } catch (_) { return false }
  }

  function request(path, options) {
    var init = options || {}
    var headers = { Accept: 'application/json' }
    if (init.body) headers['Content-Type'] = 'application/json'
    return fetch(API_BASE + path, {
      method: init.method || 'GET', headers: headers, body: init.body,
      cache: 'no-store', credentials: 'same-origin',
    }).then(function (response) {
      return response.text().then(function (text) {
        var data = null
        try { data = text ? JSON.parse(text) : null } catch (_) { data = null }
        if (!response.ok || (data && data.ok === false)) {
          var code = data && typeof data.code === 'string' && data.code ? data.code : classifyHttpFailure(response.status)
          var message = data && typeof data.error === 'string' && data.error
            ? data.error
            : code ? errorTitle({ code: code }) : '操作未完成（HTTP ' + response.status + '），请稍后重试。'
          var error = new Error(message)
          error.code = code
          error.status = response.status
          error.detail = data && typeof data.detail === 'string' ? data.detail : data && data.detail ? JSON.stringify(data.detail, null, 2) : ''
          error.snapshotId = (data && data.snapshotId) || null
          error.canForceRevert = data ? data.canForceRevert === true : false
          error.failedItems = (data && (data.failedItems || data.failures)) || null
          throw error
        }
        if (!data) throw new Error('服务返回了无法识别的内容，本次操作结果待确认，请重新体检核对。')
        return data
      }, function () {
        throw new Error('读取轻装服务响应时连接中断；本次操作结果待确认，请重新体检核对。')
      })
    }, function () {
      throw new Error('无法连接轻装服务，请确认 DSH 正在运行；本次操作结果待确认，请重新体检核对。')
    })
  }

  function renderBrandIcon(React, size) {
    var h = React.createElement
    return h('svg', {
      className: 'ss-icon', width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
      stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
    },
    h('path', { key: 'leaf', d: 'M9 20.5C8.5 14.5 12 10.2 20.2 8.6C20.8 15.2 17.4 20 9 20.5Z' }),
    h('path', { key: 'spark', d: 'M6.4 3.2l1 2.6 2.6 1-2.6 1-1 2.6-1-2.6-2.6-1 2.6-1Z' }))
  }

  function getHostService(ctx, name) {
    if (!ctx) return null
    try {
      if (typeof ctx.get === 'function') {
        var resolved = ctx.get(name)
        if (resolved) return resolved
      }
    } catch (_) {}
    try {
      return ctx[name] || null
    } catch (_) {
      return null
    }
  }

  function createIcon(React) {
    return function Icon(props) {
      var size = props && typeof props.size === 'number' && props.size > 0 ? props.size : 20
      return renderBrandIcon(React, size)
    }
  }

  function createPage(React, hostCtx) {
    var h = React.createElement
    var useState = React.useState
    var useEffect = React.useEffect
    var useMemo = React.useMemo
    var useRef = React.useRef

    function starBadgeSvg() {
      return h('svg', { className: 'ss-starbadge', viewBox: '0 0 32 32', width: 20, height: 20, fill: 'none', focusable: 'false', 'aria-hidden': 'true' },
        h('g', { transform: 'translate(16 16.2) scale(1.14) translate(-12 -11.5)' },
          h('path', { className: 'ss-starbadge-outline', d: 'M12 3.4l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8L12 3.4Z' }),
          h('path', { className: 'ss-starbadge-core', d: 'M12 7l1.43 2.92 3.19.44-2.31 2.25.55 3.19L12 14.32l-2.86 1.48.55-3.19-2.31-2.25 3.19-.44L12 7Z' })),
        h('path', { className: 'ss-spark ss-spark-1', d: 'M27.2 3.6 Q27.75 5.65 29.8 6.2 Q27.75 6.75 27.2 8.8 Q26.65 6.75 24.6 6.2 Q26.65 5.65 27.2 3.6 Z' }),
        h('path', { className: 'ss-spark ss-spark-2', d: 'M5 8.9 Q5.45 10.55 7.1 11 Q5.45 11.45 5 13.1 Q4.55 11.45 2.9 11 Q4.55 10.55 5 8.9 Z' }),
        h('path', { className: 'ss-spark ss-spark-3', d: 'M26.8 24.5 Q27.22 25.98 28.7 26.4 Q27.22 26.82 26.8 28.3 Q26.38 26.82 24.9 26.4 Q26.38 25.98 26.8 24.5 Z' }))
    }

    function feedbackIcon() {
      return h('svg', { className: 'ss-feedbackicon', viewBox: '0 0 16 16', width: 15, height: 15, fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', focusable: 'false', 'aria-hidden': 'true' },
        h('path', { d: 'M2.5 3.4h11a1 1 0 0 1 1 1v6.1a1 1 0 0 1-1 1H7.9l-3.2 2.4v-2.4H2.5a1 1 0 0 1-1-1V4.4a1 1 0 0 1 1-1Z' }),
        h('path', { d: 'M5.1 6.5h5.8M5.1 8.8h3.5' }))
    }

    function glyph(name, size) {
      var paths = []
      if (name === 'refresh') paths = [h('path', { key: 'a', d: 'M19 12a7 7 0 1 1-2.05-4.95' }), h('path', { key: 'b', d: 'M19 4v5h-5' })]
      else if (name === 'undo') paths = [h('path', { key: 'a', d: 'M9 7 4 12l5 5' }), h('path', { key: 'b', d: 'M5 12h8a6 6 0 0 1 6 6v1' })]
      else if (name === 'search') paths = [h('circle', { key: 'a', cx: 10.5, cy: 10.5, r: 6.5 }), h('path', { key: 'b', d: 'm16 16 4 4' })]
      else if (name === 'check') paths = [h('path', { key: 'a', d: 'm5 12 4 4L19 6' })]
      else if (name === 'spark') paths = [h('path', { key: 'a', d: 'm12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z' })]
      else if (name === 'lock') paths = [h('rect', { key: 'a', x: 5, y: 10, width: 14, height: 10, rx: 2 }), h('path', { key: 'b', d: 'M8 10V7a4 4 0 0 1 8 0v3' })]
      else if (name === 'close') paths = [h('path', { key: 'a', d: 'M6 6l12 12M18 6 6 18' })]
      else if (name === 'shield') paths = [h('path', { key: 'a', d: 'M12 3.5 5 6.2v5.4c0 4.2 2.9 7.4 7 8.9 4.1-1.5 7-4.7 7-8.9V6.2L12 3.5Z' })]
      else if (name === 'star') paths = [h('path', { key: 'a', d: 'm12 3.6 2.5 5.2 5.7.8-4.1 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4.1-4 5.7-.8L12 3.6Z' })]
      else if (name === 'copy') paths = [h('rect', { key: 'a', x: 9, y: 9, width: 11, height: 11, rx: 2 }), h('path', { key: 'b', d: 'M5 15V5a2 2 0 0 1 2-2h8' })]
      return h('svg', { className: 'ss-icon', width: size || 15, height: size || 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' }, paths)
    }

    function drawerUsageText(usage, skill) {
      var row = usageForSkill(usage, skill)
      if (!usage) return '尚未拉取触发统计；点击顶部「分析近 30 天触发」后在此查看完整记录。'
      if (!row) return usage.coverage.unknown ? '本次用量未知：宿主未提供会话查询。' : '近 ' + formatNumber(usage.windowDays) + ' 天内没有这个技能名的触发记录（不含文件直读）。'
      return '近 ' + formatNumber(usage.windowDays) + ' 天（按技能名归属）：模型尝试 ' + formatNumber(row.modelAttempts) + ' · 成功 ' + formatNumber(row.modelSucceeded) + ' · 失败 ' + formatNumber(row.modelFailed) + '（其中 SKILL_NOT_MODEL_INVOCABLE ' + formatNumber(row.modelNotInvocableFailed) + '）· 结果未知 ' + formatNumber(row.modelOutcomeUnknown) + ' · 手动 /' + skill.name + ' ' + formatNumber(row.manualInvocations) + ' · 最近尝试 ' + (formatDateTime(row.lastAttemptAt) || '无') + ' · 最近成功 ' + (formatDateTime(row.lastSuccessAt) || '无') + ' · 最近手动 ' + (formatDateTime(row.lastManualAt) || '无')
    }

    function statusLabel(skill) {
      if (skill.status === 'excluded') return '已被宿主排除 · 常驻 0'
      if (skill.status === 'hibernated') return skill.userInvocable === false ? '已休眠 · 不支持手动唤起' : '已休眠 · 可 /' + skill.name + ' 调用'
      if (skill.status === 'shadowed') return '同名已被遮蔽'
      if (skill.status === 'readonly') {
        if (skill.sourceGroup === 'plugin') return '插件附带 · 只读'
        if (skill.sourceGroup === 'builtin') return '内置只读'
        if (skill.readOnlyReason === 'symlink') return '符号链接 · 只读'
        return '常驻中 · 只读'
      }
      return '常驻中 · 可休眠'
    }

    function readOnlyText(skill) {
      if (skill.readOnlyMessage) return skill.readOnlyMessage
      var messages = {
        'plugin-provided': '这是插件附带的技能，不能单独改写。请前往轻装插件页或 DSH 插件页休眠对应插件。',
        bundled: '这是 DSH 内置技能，已计入真实常驻账单，但不能由本地文件开关停用。',
        runtime: '这是宿主运行时注入的技能，没有可由本工具安全改写的本地文件。',
        virtual: '这个技能没有可安全改写的本地 SKILL.md 文件。',
        symlink: '符号链接技能只读，避免链接目标越出允许的技能目录。',
      }
      return messages[skill.readOnlyReason] || '该技能当前不可写；轻装不会伪造一个看似可用的本地开关。'
    }

    function ShellTop(props) {
      var report = props.report
      var selfVersion = reportVersionText(report)
      var snapshot = report && report.latestSnapshot
      var summary = (report && report.summary) || {}
      var starCountText = formatStarCount(props.starCount)
      var starExactText = formatExactStarCount(props.starCount)
      var actions = h('div', { className: 'ss-headactions' },
        h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: props.onUndo, disabled: props.loading || Boolean(props.busy) || !snapshot, title: snapshot ? '撤销：' + (snapshot.summary || '最近一次修改') : '当前没有可撤销的快照' }, glyph('undo', 14), props.busy === 'undo' ? '撤销中…' : '撤销'),
        h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: props.onRefresh, disabled: props.loading || Boolean(props.busy) }, glyph('refresh', 14), props.loading ? '体检中…' : '重新体检'),
        props.embedded ? null : h('span', { className: 'ss-ghdivider', 'aria-hidden': 'true' }),
        props.embedded ? null : h('div', { className: 'ss-ghgroup' },
        h('a', {
          className: 'ss-starbtn' + (starCountText ? ' has-count' : ''),
          href: REPO_URL,
          target: '_blank',
          rel: 'noopener noreferrer',
          title: starExactText ? '当前 ' + starExactText + ' Stars · 点击前往 GitHub 点亮' : undefined,
          'aria-label': starExactText
            ? '在 GitHub 给 dsh-skill-slim 点个 Star（当前 ' + starExactText + ' Stars，在新标签页打开）'
            : '在 GitHub 给 dsh-skill-slim 点个 Star（在新标签页打开）',
        },
          h('span', { className: 'ss-starbtn-ring', 'aria-hidden': 'true' }),
          h('span', { className: 'ss-starbtn-core', 'aria-hidden': 'true' },
            h('span', { className: 'ss-starbtn-sheen', 'aria-hidden': 'true' })),
          h('span', { className: 'ss-starbtn-star', 'aria-hidden': 'true' }, starBadgeSvg()),
          h('span', { className: 'ss-starbtn-label' }, '求个 Star'),
          starCountText ? h('span', { className: 'ss-starbtn-count' }, starCountText) : null,
          h('span', { className: 'ss-ghslide', 'aria-hidden': 'true' },
            h('span', { className: 'ss-ghslide-inner' }, '· 喜欢轻装技能？欢迎点亮'))),
        h('a', {
          className: 'ss-feedbackbtn', href: ISSUES_URL, target: '_blank', rel: 'noopener noreferrer',
          'aria-label': '在 GitHub 提交问题反馈（在新标签页打开）',
        }, feedbackIcon(), h('span', null, '反馈'),
          h('span', { className: 'ss-ghslide', 'aria-hidden': 'true' },
            h('span', { className: 'ss-ghslide-inner' }, '· 提个 Issue')))))
      if (props.embedded) {
        return h('div', { className: 'ss-shell-topinner' },
          h('div', { className: 'ss-titleline' },
            h('span', { className: 'ss-brandmark' }, renderBrandIcon(React, 18)),
            h('span', { className: 'ss-pill' }, '技能 · 常驻 ' + formatTokens(summary.totalCatalogTokens || 0)),
            h('span', { className: 'ss-pill' }, '已休眠省下 ' + formatTokens(summary.savedResidentTokens || 0)),
            props.registryPending ? h('span', { className: 'ss-pill' }, '注册表初始化中…') : null),
          actions)
      }
      return h('div', { className: 'ss-shell-topinner' },
        h('div', { className: 'ss-brand' },
          h('div', { className: 'ss-brandmark' }, renderBrandIcon(React, 21)),
          h('div', null,
            h('div', { className: 'ss-titleline' }, h('h1', null, '轻装 · 技能'), selfVersion ? h('span', { className: 'ss-selfversion', title: '轻装 · 技能 版本 ' + selfVersion }, selfVersion) : null, h('span', { className: 'ss-zerobadge' }, '0 Agent 工具 · 不读聊天正文')),
            h('p', { className: 'ss-subtitle' }, '双体积静态体检 · 本地技能免重启常驻休眠'))),
        actions)
    }

    function officialBadgeNode(skill) {
      var label = officialBadgeLabel(skill)
      if (!label) return null
      var kind = label === '官方内置' ? 'builtin' : 'plugin'
      return h('span', { className: 'ss-officialbadge ss-officialbadge-' + kind, title: kind === 'builtin' ? 'DSH 官方内置技能' : 'DSH 官方插件附带技能' }, glyph(kind === 'builtin' ? 'shield' : 'star', 12), label)
    }

    function flapCell(cell, seq) {
      var key = 'flap-' + seq + '-' + cell.index
      if (!cell.changed) return h('span', { className: 'ss-flap is-static', key: key, 'aria-hidden': 'true' }, cell.next)
      return h('span', { className: 'ss-flap is-flipping', key: key, 'aria-hidden': 'true', style: { '--ss-flap-delay': cell.delay + 'ms' } },
        h('span', { className: 'ss-flap-half ss-flap-top-static' }, h('span', { className: 'ss-flap-in' }, cell.next)),
        h('span', { className: 'ss-flap-half ss-flap-bottom-static' }, h('span', { className: 'ss-flap-in' }, cell.prev)),
        h('span', { className: 'ss-flap-half ss-flap-top-flip' }, h('span', { className: 'ss-flap-in' }, cell.prev)),
        h('span', { className: 'ss-flap-half ss-flap-bottom-flip' }, h('span', { className: 'ss-flap-in' }, cell.next)))
    }

    /* 成稿落位翻牌（纯渲染函数，不注册任何 Hook）：只翻变化位；翻完自动回到干净静止文本（无中缝、无残留 3D 图层）。 */
    function renderFlapDisplay(store, slotKey, value, label, settledSeq, extraClass, options) {
      var opts = options || {}
      var text = typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value)
      var state = store && store.current ? store.current : { seq: 0, slots: {} }
      var slot = state.slots[slotKey]
      if (!slot) { slot = { text: null, cells: null, seq: 0 }; state.slots[slotKey] = slot }
      if (slot.text !== text) {
        var first = slot.text === null
        slot.cells = buildFlapCells(first ? '' : slot.text, text, { first: first })
        state.seq += 1
        slot.seq = state.seq
        slot.text = text
      }
      var reduced = prefersReducedMotion()
      var settled = typeof settledSeq === 'number' ? settledSeq : 0
      var flipping = Boolean(slot.cells) && slot.seq > settled && !reduced
      var accessible = label || text
      return h('span', { className: 'ss-flapnumber' + (extraClass ? ' ' + extraClass : ''), 'aria-label': opts.skipSr ? undefined : accessible },
        opts.skipSr ? null : h('span', { className: 'ss-sr-only' }, accessible),
        h('span', { className: 'ss-flapnumber-cells', 'aria-hidden': 'true' }, flipping ? slot.cells.map(function (cell) { return flapCell(cell, slot.seq) }) : text))
    }

    function LoadingFlapPlaceholder(props) {
      var text = props.text || '~----'
      var beat = number(props.beat)
      var reduced = prefersReducedMotion()
      var indexes = []
      for (var index = 0; index < text.length; index++) indexes.push(index)
      return h('span', { className: 'ss-flapnumber', 'aria-hidden': 'true' }, indexes.map(function (position) {
        var ch = text.charAt(position)
        if (reduced || !(beat > 0 && beat % text.length === position)) return h('span', { className: 'ss-flap is-static', key: 'idle-' + position }, ch)
        return flapCell({ index: position, prev: ch, next: ch, changed: true, delay: 0 }, 'beat-' + beat)
      }))
    }

    /* 加载态翻牌板（纯渲染函数）：阶段词与 KPI 占位都由 Page 顶层 Hook 驱动。 */
    function LoadingHero(props) {
      var opts = props || {}
      var stageIndex = number(opts.stageIndex)
      var stage = LOADING_FLAP_STAGES[stageIndex % LOADING_FLAP_STAGES.length]
      var beat = stageIndex + 1
      function statCard(label, placeholder, unit) {
        return h('div', { className: 'ss-stat' },
          h('div', { className: 'ss-statlabel' }, label),
          h('div', { className: 'ss-statvalue' }, LoadingFlapPlaceholder({ text: placeholder, beat: beat }), ' ', h('small', null, unit)),
          h('div', { className: 'ss-skeleton', 'aria-hidden': 'true', style: { height: '12px', marginTop: '6px' } }, '占位'))
      }
      return h('section', { className: 'ss-hero ss-loadinghero ss-reveal-enter', style: { '--ss-reveal-delay': '0ms' }, 'aria-label': '正在体检', 'aria-busy': 'true' },
        h('div', { className: 'ss-herobody' },
          h('div', { className: 'ss-eyebrow ss-eyebrow-split' },
            h('span', { className: 'ss-eyebrow-left' }, glyph('spark', 14), '正在静态读取技能目录'),
            h('span', { className: 'ss-flapstage', role: 'status', 'aria-label': '正在加载：' + stage },
              h('span', { className: 'ss-sr-only' }, '正在加载：' + stage),
              renderFlapDisplay(opts.flapStore, 'loading-stage', stage, '正在加载：' + stage, opts.flapSettledSeq, 'ss-flapstage-cells', { skipSr: true }))),
          h('div', { className: 'ss-skeleton ss-skeleton-title' }, '正在生成体检结论'),
          h('div', { className: 'ss-stats' },
            statCard('每轮常驻目录开销', '~-----', 'tokens'),
            statCard('按需正文与附带资源', '~------', 'tokens'),
            statCard('休眠已省与可减负空间', '~-----', 'tokens 已省')),
          h('div', { className: 'ss-loadinglists', 'aria-hidden': 'true' },
            h('div', { className: 'ss-loadinglist' }, h('div', { className: 'ss-skeleton' }, '占位'), h('div', { className: 'ss-skeleton' }, '占位')),
            h('div', { className: 'ss-loadinglist' }, h('div', { className: 'ss-skeleton' }, '占位'), h('div', { className: 'ss-skeleton' }, '占位'))),
          h('div', { className: 'ss-loadingnote' }, '仅读取本地技能元数据与规则引用，常规体检不联网、不调用模型；按需统计只读结构化触发元数据，绝不读取聊天消息正文。')))
    }

    function Hero(props) {
      var report = props.report
      var summary = report.summary || {}
      var selfVersion = reportVersionText(report)
      var manualBlockedHibernated = (Array.isArray(report.skills) ? report.skills : []).some(function (skill) { return Boolean(skill) && skill.status === 'hibernated' && skill.userInvocable === false })
      var conclusion = '当前共有 ' + formatNumber(summary.activeResidentSkills) + ' 个技能常驻在每轮技能目录中，共占约 ' + formatTokens(summary.totalCatalogTokens) + '；另有 ' + formatNumber(summary.hibernatedSkills) + ' 个本地技能已常驻休眠（省下 ' + formatTokens(summary.savedResidentTokens) + '），' + (manualBlockedHibernated ? '支持斜杠命令的休眠技能仍可输入 /技能名 手动唤起，不支持手动唤起的休眠技能需恢复常驻后才能再次触发。' : '仍可随时输入 /技能名 手动唤起。')
      var diagSummary = (props.diagnostics && props.diagnostics.summary) || {}
      var quick = []
      if (number(summary.truncatedDescriptions) > 0) {
        var lostCount = number(diagSummary.triggerLostCount)
        quick.push({ id: 'truncated', tab: lostCount > 0 ? 'budget' : '', text: formatNumber(summary.truncatedDescriptions) + ' 个简介超 500 字' + (lostCount > 0 ? '（含 ' + formatNumber(lostCount) + ' 个丢失触发词）' : '被截断') })
      }
      if (number(summary.shadowedSkills) > 0) quick.push({ id: 'shadowed', tab: number(diagSummary.shadowChainCount) > 0 ? 'shadow' : '', text: formatNumber(summary.shadowedSkills) + ' 个同名技能被遮蔽' })
      if (number(diagSummary.overlapGroupCount) > 0) quick.push({ id: 'overlap', tab: 'overlap', text: formatNumber(diagSummary.overlapGroupCount) + ' 组描述重合' })
      if (number(props.hibernatedFailedCount) > 0) quick.push({ id: 'hibernated-failed', tab: '', text: formatNumber(props.hibernatedFailedCount) + ' 个已休眠技能仍被模型尝试调用' })
      return h('section', { className: 'ss-hero' + (props.reveal ? ' ss-reveal-enter' : ''), style: props.reveal ? { '--ss-reveal-delay': '0ms' } : null, 'aria-labelledby': 'ss-conclusion' },
        h('div', { className: 'ss-herobody' },
          h('div', { className: 'ss-eyebrow' + (props.embedded && selfVersion ? ' ss-eyebrow-split' : '') },
            h('span', { className: 'ss-eyebrow-left' }, glyph('spark', 14), '本次静态体检结论'),
            props.embedded && selfVersion ? h('span', { className: 'ss-selfversion', title: '轻装 · 技能 版本 ' + selfVersion }, '轻装 · 技能 ' + selfVersion) : null),
          h('p', { className: 'ss-conclusion', id: 'ss-conclusion' }, conclusion),
          h('p', { className: 'ss-heronote' }, '常驻体积只统计技能目录行与框架；按需正文平时不进入上下文。所有数字均为字符特征估算，不是模型计费账单。'),
          h('div', { className: 'ss-stats' },
            h('div', { className: 'ss-stat' }, h('div', { className: 'ss-statlabel' }, '每轮常驻目录开销'), h('div', { className: 'ss-statvalue' }, '~' + formatNumber(summary.totalCatalogTokens), ' ', h('small', null, 'tokens')), h('div', { className: 'ss-statnote' }, formatNumber(summary.totalResidentChars) + ' 字符 · 含 <available_skills> 框架 ' + formatTokens(summary.catalogWrapperTokens) + '；仅可模型调用且未遮蔽的技能计入')),
            h('div', { className: 'ss-stat' }, h('div', { className: 'ss-statlabel' }, '按需正文与附带资源'), h('div', { className: 'ss-statvalue' }, '~' + formatNumber(summary.totalBodyTokens), ' ', h('small', null, 'tokens')), h('div', { className: 'ss-statnote' }, formatBytes(summary.totalOnDemandBytes) + ' · 平时不占上下文，模型按需调用、/技能名 或规则引导触发时才加载')),
            h('div', { className: 'ss-stat' }, h('div', { className: 'ss-statlabel' }, '休眠已省与可减负空间'), h('div', { className: 'ss-statvalue' }, '~' + formatNumber(summary.savedResidentTokens), ' ', h('small', null, 'tokens 已省')), h('div', { className: 'ss-statnote' }, '可写常驻技能仍有 ' + formatTokens(summary.writableResidentTokens) + ' 可管理空间；休眠不删除技能，仍可 /技能名 唤起')))),
        quick.length ? h('div', { className: 'ss-quickbar', role: 'note' },
          h('span', null, '异常速览：'),
          quick.map(function (item) {
            return h('button', { key: item.id, type: 'button', className: 'ss-btn ss-btn-small', onClick: function () {
              if (item.tab && typeof props.onOpenDiag === 'function') {
                props.onOpenDiag(item.tab)
                if (item.id === 'truncated' || item.id === 'shadowed') props.onQuickFilter(item.id)
              } else {
                props.onQuickFilter(item.id)
              }
            } }, item.text)
          })) : null,
        props.usageBar ? h('div', { className: 'ss-usagebar', role: 'status' },
          h('span', null, props.usageBar.text),
          props.usageBar.actionLabel ? h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { props.onLoadUsage(props.usageBar.canRefresh) }, disabled: props.usageStatus === 'loading' }, glyph('spark', 13), props.usageBar.actionLabel) : null,
          props.usageError ? h('span', { className: 'ss-usageerror' }, props.usageError) : null) : null)
    }

    function ErrorBanner(props) {
      var error = props.error
      return h('div', { className: 'ss-banner ss-banner-error', role: 'alert', ref: props.bannerRef, tabIndex: -1 },
        h('div', { className: 'ss-banner-body' },
          h('div', { className: 'ss-banner-title' }, errorTitle(error)),
          h('div', { className: 'ss-banner-hint' }, errorHint(error)),
          error.detail ? h('details', null, h('summary', null, '查看技术详情'), h('pre', null, error.detail)) : null,
          error.failedItems ? h('pre', null, JSON.stringify(error.failedItems, null, 2)) : null,
          h('div', { className: 'ss-banner-actions' },
            h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: props.onRefresh, disabled: props.loading || Boolean(props.busy) }, glyph('refresh', 14), '重新体检'),
            isSafeUnchangedWriteError(error.code) ? h('span', { className: 'ss-pill' }, '确定未改动任何技能文件') : h('span', { className: 'ss-pill' }, '结果待确认'))),
        h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: props.onClose }, '知道了'))
    }

    function DescriptionDetail(skill) {
      var description = typeof skill.description === 'string' ? skill.description : ''
      var truncated = skill.footprint && skill.footprint.descriptionTruncated === true
      if (!truncated || description.length <= 500) return h('div', { className: 'ss-description' }, description || '未填写 description。')
      return h('div', { className: 'ss-description' },
        h('span', null, description.slice(0, 500)),
        h('mark', { className: 'ss-cutmark' }, '↑ 前 500 字进入每轮目录；此处之后仅在技能详情中保留，不参与常驻注入 ↓'),
        h('span', null, description.slice(500)))
    }

    function SkillCard(props) {
      var skill = props.skill
      var footprint = skill.footprint || {}
      var manageable = skill.canToggle === true && (skill.status === 'resident' || skill.status === 'hibernated')
      var hibernated = skill.status === 'hibernated'
      var busyThis = props.busy === 'toggle:' + skill.id
      var resident = hibernated ? number(footprint.potentialResidentTokens) : number(footprint.residentTokens)
      var body = number(footprint.bodyTokens)
      var maximum = Math.max(resident, body, 1)
      var hints = Array.isArray(skill.triggerHints) ? skill.triggerHints.slice(0, 3) : []
      var scenario = skillScenarioText(skill)
      var badges = Array.isArray(skill.badges) ? skill.badges.slice(0, 4) : []
      var warnBadges = []
      var evidence = evidenceItems(skill, props.usage)
      var locked = skill.protected === true
      if (Array.isArray(skill.overlapGroupIds) && skill.overlapGroupIds.length > 0) warnBadges.push({ cls: 'ss-warnbadge-overlap', text: '描述重合 ' + skill.overlapGroupIds.length + ' 组' })
      if (skill.triggerLostByTruncation === true) warnBadges.push({ cls: 'ss-warnbadge-trigger', text: '截断丢失触发词' })
      return h('article', { className: 'ss-skill', key: skill.id },
        h('div', { className: 'ss-skillmain' },
          manageable && !locked ? h('label', { className: 'ss-check' }, h('input', { type: 'checkbox', checked: props.selected === true, onChange: function () { props.onSelect(skill.id) }, 'aria-label': '选择 ' + skill.name + ' 进行批量操作', disabled: Boolean(props.busy) })) : null,
          h('div', { className: 'ss-skillbody' },
            h('div', { className: 'ss-topline' },
              h('button', { type: 'button', className: 'ss-name', onClick: function () { props.onOpenDetail(skill.id) }, 'aria-label': '查看 ' + skill.name + ' 详情' }, skill.name),
              officialBadgeNode(skill),
              h('span', { className: 'ss-sourcebadge' }, skill.sourceLabel || skill.source),
              h('span', { className: 'ss-status ss-status-' + skill.status }, statusLabel(skill))),
            h('p', { className: 'ss-purpose' }, skill.purpose || skill.catalogDescription || '这个技能没有填写用途摘要。'),
            scenario ? h('p', { className: 'ss-scenario', title: scenario }, '触发情景：' + scenario) : null,
            badges.length ? h('div', { className: 'ss-badges' }, badges.map(function (badge, index) { return h('span', { className: 'ss-badge', key: index }, badge) })) : null,
            warnBadges.length ? h('div', { className: 'ss-badges' }, warnBadges.map(function (item, index) { return h('span', { className: 'ss-warnbadge ' + item.cls, key: 'w' + index }, item.text) })) : null,
            evidence.length ? h('div', { className: 'ss-evidence' }, evidence.map(function (item, index) {
              return h('span', { key: item.kind + index, className: 'ss-evidence-item' + (item.warn ? ' ss-evidence-warn' : '') }, item.text)
            })) : null,
            h('div', { className: 'ss-footprints' },
              h('div', { className: 'ss-footprint' },
                h('div', { className: 'ss-footprinthead' }, h('span', null, hibernated ? '恢复后的每轮常驻' : '每轮常驻'), h('strong', null, formatTokens(skill.status === 'shadowed' ? 0 : resident))),
                h('div', { className: 'ss-meter' }, h('span', { style: { width: (skill.status === 'shadowed' ? 0 : resident / maximum * 100) + '%' } })),
                h('div', { className: 'ss-footprintnote' }, hibernated ? (skill.userInvocable === false ? '当前严格为 0；' + userInvocableHint(skill) : '当前严格为 0；仍可 /' + skill.name + ' 手动调用') : skill.status === 'shadowed' ? '被 ' + (skill.shadowedBy || '高优先级同名技能') + ' 遮蔽' : formatNumber(footprint.residentChars) + ' 字符目录行')),
              h('div', { className: 'ss-footprint' },
                h('div', { className: 'ss-footprinthead' }, h('span', null, '按需正文'), h('strong', null, footprint.bodyMeasured === false ? '未测得' : formatTokens(body))),
                h('div', { className: 'ss-meter ss-meter-onDemand' }, h('span', { style: { width: (footprint.bodyMeasured === false ? 0 : body / maximum * 100) + '%' } })),
                h('div', { className: 'ss-footprintnote' }, '附带 ' + formatNumber(footprint.extraFileCount) + ' 个文件 / ' + formatBytes(footprint.extraBytes) + ' · 总计 ' + formatBytes(footprint.totalOnDemandBytes)))),
            hints.length ? h('ul', { className: 'ss-triggers' }, hints.map(function (hint, index) { return h('li', { key: index }, hint) })) : null),
          h('div', { className: 'ss-skillactions' },
            manageable ? h('button', { type: 'button', className: 'ss-btn' + (hibernated ? ' ss-btn-primary' : ''), onClick: function () { props.onToggle(skill) }, disabled: Boolean(props.busy) || (locked && !hibernated), 'aria-label': (hibernated ? '恢复常驻 ' : '常驻休眠 ') + skill.name }, busyThis ? '写入中…' : hibernated ? '恢复常驻' : locked ? '已保护防休眠' : '常驻休眠') : null,
            manageable ? h('button', { type: 'button', className: 'ss-btn ss-btn-small ss-lockbtn', 'aria-pressed': locked ? 'true' : 'false', 'aria-label': (locked ? '解除保护 ' : '加锁保护 ') + skill.name, onClick: function () { if (typeof props.onProtect === 'function') props.onProtect(skill) }, disabled: Boolean(props.busy) }, glyph('lock', 13), locked ? '已保护' : '保护') : null,
            manageable && !hibernated ? h('span', { className: 'ss-manualnote' }, skill.userInvocable === false ? userInvocableHint(skill) : '仍可 /' + skill.name + ' 手动调用') : null,
            skill.canToggle !== true && skill.sourceGroup === 'plugin' && props.canManagePlugin ? h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { props.onManagePlugin(skill) }, disabled: Boolean(props.busy) }, '去插件管理停用') : null,
            skill.canToggle !== true && (skill.sourceGroup !== 'plugin' || !props.canManagePlugin) ? h('span', { className: 'ss-manualnote' }, glyph('lock', 13), ' 已锁定防误改') : null,
            h('button', { type: 'button', className: 'ss-btn ss-btn-quiet ss-btn-small', onClick: function () { props.onOpenDetail(skill.id) } }, '详情'))))
    }

    /* 防御式 memo：宿主 React 提供 memo 时包裹，否则原样使用函数组件。
       调用处必须走 h(MemoSkillCard, { key: skill.id, ... })，绝不能直接 SkillCard(...) 调用，否则 memo 完全失效。 */
    var MemoSkillCard = typeof React.memo === 'function' ? React.memo(SkillCard) : SkillCard

    function severityLabel(severity) {
      if (severity === 'high') return '高风险'
      if (severity === 'info') return '仅供参考'
      return '值得留意'
    }

    function roleLabel(member) {
      if (!member) return ''
      if (member.role === 'readonly-anchor' || member.canToggle !== true) return '只读锚点'
      if (member.role === 'local-candidate') return '本地可写候选'
      return '本地可写'
    }

    function contentBadge(chain) {
      if (!chain) return '无法比对'
      if (chain.allSameContent === true) return '内容完全一致'
      if (chain.allSameContent === false) return '内容不同'
      return '无法比对'
    }

    function DiagPanel(props) {
      var diag = props.diagnostics
      if (!hasDiagnostics(diag)) return null
      var summary = diag.summary
      var open = props.open === true
      var tabs = []
      if (summary.overlapGroupCount > 0 || diag.overlapTruncated === true) tabs.push({ id: 'overlap', label: '触发/描述重合 ' + formatNumber(summary.overlapGroupCount) })
      if (summary.truncationRiskCount > 0 || summary.nearLimitCount > 0 || diag.budget.topResident.length > 0) tabs.push({ id: 'budget', label: '常驻大头与截断 ' + formatNumber(summary.truncationRiskCount) })
      if (summary.shadowChainCount > 0) tabs.push({ id: 'shadow', label: '同名遮蔽链 ' + formatNumber(summary.shadowChainCount) })
      var head = h('div', { className: 'ss-diagbar' },
        h('span', { className: 'ss-diagtitle' }, '深度诊断'),
        summary.overlapGroupCount > 0 ? h('span', { className: 'ss-diagcount' }, formatNumber(summary.overlapGroupCount) + ' 组重合') : null,
        diag.overlapTruncated === true && summary.overlapGroupCount === 0 ? h('span', { className: 'ss-diagcount' }, '重合分析已截断') : null,
        summary.truncationRiskCount > 0 ? h('span', { className: 'ss-diagcount' }, formatNumber(summary.truncationRiskCount) + ' 个截断隐患') : null,
        summary.nearLimitCount > 0 && summary.truncationRiskCount === 0 ? h('span', { className: 'ss-diagcount' }, formatNumber(summary.nearLimitCount) + ' 个接近 500 字') : null,
        summary.shadowChainCount > 0 ? h('span', { className: 'ss-diagcount' }, formatNumber(summary.shadowChainCount) + ' 条遮蔽链') : null,
        h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: props.onToggle, 'aria-expanded': open ? 'true' : 'false' }, open ? '收起深度诊断' : '展开深度诊断'))
      if (!open) {
        return h('section', { className: 'ss-diag' + (props.reveal ? ' ss-reveal-enter' : ''), style: props.reveal ? { '--ss-reveal-delay': '50ms' } : null, 'aria-label': '深度诊断总览' }, head,
          h('p', { className: 'ss-diagtext' }, '默认折叠，不占用技能清单首屏；展开后可查看重合组、常驻大头与截断、同名遮蔽链。'))
      }
      var activeTab = tabs.some(function (item) { return item.id === props.tab }) ? props.tab : (tabs[0] ? tabs[0].id : 'overlap')

      function diagTabKeyDown(event, index) {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        if (typeof event.preventDefault === 'function') event.preventDefault()
        if (!tabs.length) return
        var next = (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
        props.onSelectTab(tabs[next].id)
        if (typeof document !== 'undefined') {
          var node = document.getElementById('ss-diagtab-' + tabs[next].id)
          if (node && typeof node.focus === 'function') node.focus()
        }
      }

      function overlapBody() {
        return h('div', { className: 'ss-diagbody', id: 'ss-diagpanel', role: 'tabpanel', 'aria-labelledby': 'ss-diagtab-overlap' },
          diag.overlapTruncated ? h('p', { className: 'ss-diagtext' }, diag.overlapGroups.length ? '技能数量过多，已按常驻开销优先分析前 400 个。' : '技能数量过多，已按常驻开销优先分析前 400 个，当前未发现重合组。') : null,
          diag.overlapGroups.map(function (group) {
            return h('article', { className: 'ss-diagcard', key: group.id },
              h('div', { className: 'ss-diagcardhead' },
                h('span', { className: 'ss-sev ss-sev-' + (group.severity || 'medium') }, severityLabel(group.severity)),
                h('h4', { className: 'ss-diagcardtitle' }, group.title || '描述重合'),
                number(group.potentialSavableTokens) > 0 ? h('span', { className: 'ss-diagcount' }, '保守可省 ~' + formatNumber(group.potentialSavableTokens) + ' tokens') : null),
              h('p', { className: 'ss-diagtext' }, group.reason || ''),
              arrayOf(group.matchedFeatures).length ? h('div', { className: 'ss-chips' }, arrayOf(group.matchedFeatures).map(function (feature, index) { return h('span', { className: 'ss-chip', key: index }, '共享特征：' + feature) })) : null,
              group.keepWhen ? h('p', { className: 'ss-diagkeep' }, '何时建议都保留：' + group.keepWhen) : null,
              h('ul', { className: 'ss-members' }, arrayOf(group.members).map(function (member) {
                return h('li', { className: 'ss-member', key: member.id },
                  h('button', { type: 'button', className: 'ss-membername', onClick: function () { props.onOpenDetail(member.id) } }, member.name || member.id),
                  h('span', { className: 'ss-memberrole' }, roleLabel(member) + ' · ' + (member.sourceLabel || member.source || '') + ' · ' + formatTokens(member.residentTokens)),
                  member.canToggle === true && member.status === 'resident' ? (function () {
                    /* 实时查最新报告里的保护锁状态：受保护技能禁用快捷按钮并显示「已保护」。 */
                    var rows = Array.isArray(props.skills) ? props.skills : []
                    var live = rows.filter(function (row) { return Boolean(row) && row.id === member.id })[0]
                    var locked = Boolean(live && live.protected === true)
                    return h('button', { type: 'button', className: 'ss-btn ss-btn-small', disabled: Boolean(props.busy) || locked, 'aria-label': (locked ? '已保护 ' : '常驻休眠 ') + (member.name || member.id), onClick: function () { if (locked) return; props.onToggleMember(member) } }, locked ? '已保护' : '常驻休眠')
                  })() : null)
              })),
              h('div', { className: 'ss-diagactions' },
                h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { props.onFocusGroup(group.id) } }, '在下方只看本组技能'),
                props.focusGroupId === group.id ? h('button', { type: 'button', className: 'ss-btn ss-btn-quiet ss-btn-small', onClick: props.onClearFocus }, '清除本组筛选') : null))
          }))
      }

      function budgetBody() {
        var budget = diag.budget
        return h('div', { className: 'ss-diagbody', id: 'ss-diagpanel', role: 'tabpanel', 'aria-labelledby': 'ss-diagtab-budget' },
          budget.topResident.length ? h('div', { className: 'ss-diagcard' },
            h('h4', { className: 'ss-diagcardtitle' }, '常驻大头 Top ' + formatNumber(budget.topResident.length) + '（合计占 ' + formatNumber(budget.topResidentSharePercent) + '%）'),
            budget.topResident.map(function (item) {
              return h('div', { className: 'ss-sharebar', key: item.id },
                h('button', { type: 'button', className: 'ss-sharename', onClick: function () { props.onOpenDetail(item.id) } }, item.name || item.id),
                h('div', { className: 'ss-meter' }, h('span', { style: { width: Math.max(2, Math.min(100, number(item.sharePercent))) + '%' } })),
                h('span', { className: 'ss-sharepct' }, formatTokens(item.residentTokens) + ' · ' + formatNumber(item.sharePercent) + '%'))
            })) : null,
          budget.truncationRisks.map(function (risk) {
            return h('article', { className: 'ss-diagcard', key: risk.id },
              h('div', { className: 'ss-diagcardhead' },
                h('span', { className: 'ss-sev ss-sev-' + (risk.severity === 'high' ? 'high' : 'medium') }, risk.triggerLost === true ? '丢失触发词' : '超 500 字'),
                h('button', { type: 'button', className: 'ss-membername', onClick: function () { props.onOpenDetail(risk.id) } }, risk.name || risk.id),
                h('span', { className: 'ss-memberrole' }, '原文 ' + formatNumber(risk.originalChars) + ' 字 · 被砍掉 ' + formatNumber(risk.lostChars) + ' 字')),
              risk.triggerLost === true ? h('div', { className: 'ss-diagdanger' }, '被截断的 500 字之后包含触发条件，模型每轮可能看不到。') : h('div', { className: 'ss-diagwarn' }, '简介超过 500 字，后半段不进入每轮目录。'),
              arrayOf(risk.lostTriggerClauses).length ? h('ul', { className: 'ss-triggers' }, arrayOf(risk.lostTriggerClauses).map(function (clause, index) { return h('li', { key: index }, '丢失短句：' + clause) })) : null)
          }),
          budget.nearLimitSkills.length ? h('div', { className: 'ss-diagwarn' }, '接近 500 字截断线：' + budget.nearLimitSkills.map(function (item) { return (item.name || item.id) + '（还剩 ' + formatNumber(item.remainingChars) + ' 字）' }).join('、') + '。再多写几句就可能被截断。') : null)
      }

      function shadowBody() {
        return h('div', { className: 'ss-diagbody', id: 'ss-diagpanel', role: 'tabpanel', 'aria-labelledby': 'ss-diagtab-shadow' }, diag.shadowChains.map(function (chain, index) {
          var winner = chain.winner || {}
          return h('article', { className: 'ss-diagcard', key: (chain.name || 'chain') + ':' + index },
            h('div', { className: 'ss-diagcardhead' },
              h('h4', { className: 'ss-diagcardtitle' }, chain.name || '同名技能'),
              h('span', { className: 'ss-chip' }, contentBadge(chain))),
            h('div', { className: 'ss-chain' },
              h('button', { type: 'button', className: 'ss-membername', onClick: function () { props.onOpenDetail(winner.id) } }, '胜出：' + (winner.sourceLabel || winner.source || '') + '（rank ' + formatNumber(winner.rank) + '）'),
              h('span', { className: 'ss-chainarrow' }, '▸ 覆盖 ▸'),
              arrayOf(chain.losers).map(function (loser) {
                return h('button', { type: 'button', className: 'ss-membername', key: loser.id, onClick: function () { props.onOpenDetail(loser.id) } }, '被遮蔽：' + (loser.sourceLabel || loser.source || '') + '（rank ' + formatNumber(loser.rank) + '）')
              })),
            h('p', { className: 'ss-diagtext' }, chain.explanation || '同名技能中优先级更高的一方胜出，其余被遮蔽，不进入每轮目录。'))
        }))
      }

      return h('section', { className: 'ss-diag' + (props.reveal ? ' ss-reveal-enter' : ''), style: props.reveal ? { '--ss-reveal-delay': '50ms' } : null, 'aria-label': '深度诊断' }, head,
        h('div', { className: 'ss-diagtabs', role: 'tablist', 'aria-label': '深度诊断子分类' }, tabs.map(function (item, index) {
          return h('button', { key: item.id, id: 'ss-diagtab-' + item.id, type: 'button', className: 'ss-diagtab', role: 'tab', 'aria-selected': activeTab === item.id ? 'true' : 'false', 'aria-controls': 'ss-diagpanel', tabIndex: activeTab === item.id ? 0 : -1, onClick: function () { props.onSelectTab(item.id) }, onKeyDown: function (event) { diagTabKeyDown(event, index) } }, item.label)
        })),
        activeTab === 'overlap' ? overlapBody() : activeTab === 'budget' ? budgetBody() : shadowBody())
    }

    function SkillDetailDrawer(props) {
      var skill = props.skill
      var footprint = skill.footprint || {}
      var structure = skill.structure || {}
      var headings = Array.isArray(structure.headings) ? structure.headings : []
      var hints = Array.isArray(skill.triggerHints) ? skill.triggerHints : []
      var scenario = skillScenarioText(skill)
      var manageable = skill.canToggle === true && (skill.status === 'resident' || skill.status === 'hibernated')
      var hibernated = skill.status === 'hibernated'
      var pluginReadonly = skill.canToggle !== true && skill.sourceGroup === 'plugin' && props.canManagePlugin
      var overlapGroups = props.diagnostics ? overlapGroupsForSkill(props.diagnostics, skill.id) : []
      var shadowChains = props.diagnostics ? shadowChainsForSkill(props.diagnostics, skill.id) : []
      function handleDrawerKeyDown(event) {
        if (event.key === 'Escape') { props.onClose(); return }
        if (event.key !== 'Tab' || !props.drawerRef || !props.drawerRef.current) return
        var nodes = props.drawerRef.current.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])')
        if (!nodes || !nodes.length) return
        var first = nodes[0]
        var last = nodes[nodes.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          if (typeof event.preventDefault === 'function') event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          if (typeof event.preventDefault === 'function') event.preventDefault()
          first.focus()
        }
      }
      return h('div', { className: 'ss-drawerhost', role: 'presentation', onClick: function (event) { if (event.target === event.currentTarget) props.onClose() } },
        h('aside', { className: 'ss-drawer', ref: props.drawerRef, role: 'dialog', 'aria-modal': 'true', 'aria-label': skill.name + ' 详情', onKeyDown: handleDrawerKeyDown },
          h('div', { className: 'ss-drawerhead' },
            h('div', { style: { flex: '1', minWidth: '0' } },
              h('h2', null, skill.name),
              h('div', { className: 'ss-topline', style: { marginTop: '6px' } },
                officialBadgeNode(skill),
                h('span', { className: 'ss-sourcebadge' }, skill.sourceLabel || skill.source),
                h('span', { className: 'ss-status ss-status-' + skill.status }, statusLabel(skill)))),
            h('button', { type: 'button', className: 'ss-btn ss-btn-small', ref: props.closeRef, onClick: props.onClose, 'aria-label': '关闭详情' }, glyph('close', 14), '关闭')),
          h('div', { className: 'ss-drawerbody' },
            skill.triggerLostByTruncation === true ? h('div', { className: 'ss-diagdanger', role: 'alert' }, '被截断的 500 字之后包含触发条件，模型每轮可能看不到；建议把关键触发句挪到简介前 500 字内。') : null,
            overlapGroups.length ? h('section', { className: 'ss-drawersection' },
              h('h3', null, '描述重合'),
              overlapGroups.map(function (group) {
                return h('div', { className: 'ss-diagcard', key: group.id, style: { marginTop: '8px' } },
                  h('div', { className: 'ss-diagcardhead' },
                    h('span', { className: 'ss-sev ss-sev-' + (group.severity || 'medium') }, severityLabel(group.severity)),
                    h('h4', { className: 'ss-diagcardtitle' }, group.title || '描述重合')),
                  h('p', { className: 'ss-diagtext' }, group.reason || ''),
                  group.keepWhen ? h('p', { className: 'ss-diagkeep' }, '何时建议都保留：' + group.keepWhen) : null,
                  h('div', { className: 'ss-chips' }, arrayOf(group.members).filter(function (member) { return member && member.id !== skill.id }).map(function (member) {
                    return h('button', { type: 'button', className: 'ss-btn ss-btn-small', key: member.id, onClick: function () { if (typeof props.onSwitchDetail === 'function') props.onSwitchDetail(member.id) } }, '对比：' + (member.name || member.id))
                  })))
              })) : null,
            shadowChains.length ? h('section', { className: 'ss-drawersection' },
              h('h3', null, '同名遮蔽链'),
              shadowChains.map(function (chain, index) {
                var winner = chain.winner || {}
                return h('div', { className: 'ss-diagcard', key: (chain.name || 'chain') + ':' + index, style: { marginTop: '8px' } },
                  h('div', { className: 'ss-chain' },
                    h('span', null, '胜出：' + (winner.sourceLabel || winner.source || '') + '（rank ' + formatNumber(winner.rank) + '）'),
                    h('span', { className: 'ss-chainarrow' }, '▸ 覆盖 ▸'),
                    arrayOf(chain.losers).map(function (loser) { return h('span', { key: loser.id }, '被遮蔽：' + (loser.sourceLabel || loser.source || '') + '（rank ' + formatNumber(loser.rank) + '）') })),
                  h('span', { className: 'ss-chip' }, contentBadge(chain)),
                  h('p', { className: 'ss-diagtext' }, chain.explanation || '同名技能中优先级更高的一方胜出，其余被遮蔽。'))
              })) : null,
            h('section', { className: 'ss-drawersection' },
              h('details', { className: 'ss-evidencedetails', open: true },
                h('summary', null, '触发记录与规则引用'),
                h('p', { className: 'ss-diagtext' }, drawerUsageText(props.usage, skill)),
                h('dl', { className: 'ss-kv' },
                  h('dt', null, '本机创建时间'), h('dd', { title: skill.createdAt || '' }, formatDateTime(skill.createdAt) || '未知'),
                  h('dt', null, '最近修改时间'), h('dd', { title: skill.modifiedAt || '' }, formatDateTime(skill.modifiedAt) || '未知'),
                  h('dt', null, '本机存在天数'), h('dd', null, hasAge(skill) ? formatNumber(skill.ageDays) + ' 天' : '无本地文件')),
                arrayOf(skill.ruleRefs).length ? h('ul', { className: 'ss-triggers' }, arrayOf(skill.ruleRefs).map(function (ref, index) {
                  return h('li', { key: index }, (ref.displayPath || '规则文件') + ':' + formatNumber(ref.line) + ' · ' + (ref.scope === 'current-workspace' ? '当前工作区' : '全局') + ' · ' + ruleKindText(ref.kind) + '（' + (ref.confidence === 'high' ? '高可信' : '弱证据') + '）')
                })) : h('p', { className: 'ss-diagtext' }, '未在已扫描的规则文件中发现引用。'),
                h('p', { className: 'ss-diagtext' }, usageCoverageNote(props.usage)))),
            h('section', { className: 'ss-drawersection' }, h('h3', null, '完整 description（含 500 字截断点）'), DescriptionDetail(skill)),
            scenario || skill.whenToUse || hints.length ? h('section', { className: 'ss-drawersection' },
              h('h3', null, '何时使用与触发情景'),
              scenario ? h('p', { className: 'ss-scenario-lead' }, scenario) : null,
              skill.whenToUse ? h('p', null, skill.whenToUse) : null,
              hints.length ? h('ul', { className: 'ss-triggers' }, hints.map(function (hint, index) { return h('li', { key: index }, hint) })) : null) : null,
            headings.length ? h('section', { className: 'ss-drawersection' }, h('h3', null, 'SKILL.md 章节大纲'), h('ol', { className: 'ss-headings' }, headings.map(function (heading, index) { return h('li', { key: index }, heading) }))) : null,
            h('section', { className: 'ss-drawersection' },
              h('h3', null, '双体积明细'),
              h('dl', { className: 'ss-kv' },
                h('dt', null, '目录行'), h('dd', null, formatNumber(footprint.residentChars) + ' 字符 / ' + formatTokens(footprint.residentTokens)),
                h('dt', null, '是否截断'), h('dd', null, footprint.descriptionTruncated === true ? '是：简介超过 500 字，超出部分不进入每轮目录' : '否'),
                h('dt', null, '正文字符'), h('dd', null, footprint.bodyMeasured === false ? '未测得（不把未知当成 0）' : formatNumber(footprint.bodyChars) + ' 字符 / ' + formatTokens(footprint.bodyTokens)),
                h('dt', null, '正文字节'), h('dd', null, formatBytes(footprint.bodyBytes)),
                h('dt', null, '附带资源'), h('dd', null, formatNumber(footprint.extraFileCount) + ' 个文件 / ' + formatBytes(footprint.extraBytes)),
                h('dt', null, '按需合计'), h('dd', null, formatBytes(footprint.totalOnDemandBytes) + ' · 平时不占每轮上下文'))),
            h('section', { className: 'ss-drawersection' },
              h('h3', null, '本地路径'),
              h('code', { className: 'ss-path', tabIndex: 0 }, skill.path || '无本地文件路径（虚拟或运行时技能）'),
              h('div', { className: 'ss-sisteractions', style: { marginTop: '8px' } },
                h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { props.onCopy(skill.path || '') } }, glyph('copy', 13), '复制路径'),
                props.copyStatus ? h('span', { className: 'ss-copystatus', role: 'status' }, props.copyStatus) : null)),
            skill.canToggle !== true ? h('section', { className: 'ss-drawersection' },
              h('h3', null, '为什么只读'),
              h('p', { className: 'ss-readonlynote' }, readOnlyText(skill), skill.ownerPlugin ? ' 对应插件：' + skill.ownerPlugin : ''),
              pluginReadonly && skill.ownerPlugin ? h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { props.onManagePlugin(skill) } }, '去插件页管理') : null) : null,
            h('section', { className: 'ss-drawersection' },
              h('h3', null, '元信息'),
              h('dl', { className: 'ss-kv' },
                h('dt', null, '结构形态'), h('dd', null, structure.layout || '未知'),
                skill.isOfficial === true ? h(React.Fragment, null, h('dt', null, '官方归属'), h('dd', null, officialBadgeLabel(skill) || '官方技能')) : null,
                h('dt', null, '优先级 rank'), h('dd', null, String(number(skill.rank))),
                h('dt', null, '文件 SHA-256'), h('dd', null, skill.fileSha256 || '不可用（只读或虚拟技能）'),
                skill.shadowed ? h(React.Fragment, null, h('dt', null, '遮蔽来源'), h('dd', null, skill.shadowedBy || '更高优先级的同名技能')) : null))),
          h('div', { className: 'ss-drawerfoot' },
            manageable ? h('button', { type: 'button', className: 'ss-btn ss-btn-primary', onClick: function () { props.onToggle(skill) }, disabled: Boolean(props.busy) || (skill.protected === true && !hibernated) }, hibernated ? '恢复常驻' : skill.protected === true ? '已保护防休眠' : '常驻休眠') : null,
            manageable ? h('button', { type: 'button', className: 'ss-btn ss-btn-small ss-lockbtn', 'aria-pressed': skill.protected === true ? 'true' : 'false', 'aria-label': (skill.protected === true ? '解除保护 ' : '加锁保护 ') + skill.name, onClick: function () { if (typeof props.onProtect === 'function') props.onProtect(skill) }, disabled: Boolean(props.busy) }, glyph('lock', 13), skill.protected === true ? '已保护 · 点此解保' : '加锁保护') : null,
            manageable && !hibernated ? h('span', { className: 'ss-manualnote', style: { alignSelf: 'center' } }, skill.userInvocable === false ? userInvocableHint(skill) : '休眠后仍可 /' + skill.name + ' 唤起') : null,
            pluginReadonly ? h('button', { type: 'button', className: 'ss-btn ss-btn-primary', onClick: function () { props.onManagePlugin(skill) }, disabled: Boolean(props.busy) }, '去插件管理停用') : null,
            h('button', { type: 'button', className: 'ss-btn', onClick: props.onClose }, '关闭'))))
    }

    /* 方案 A 轻量推荐卡：插件叶 + 双风纹迷你图标，仅单装且未被「不再提示」时展示。 */
    function renderPromoIcon(React, size) {
      var h = React.createElement
      return h('svg', {
        className: 'ss-icon', width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
      h('path', { key: 'leaf', d: 'M4 20c-.4-5.6 2.6-9.6 9.6-11 .6 5.6-2.2 10-9.6 11Z' }),
      h('path', { key: 'wind1', d: 'M13.5 6.5h4.1a2.3 2.3 0 1 0-2.2-3' }),
      h('path', { key: 'wind2', d: 'M15 10.8h4.6a2.2 2.2 0 1 1-2.1 2.9' }))
    }

    function PluginPromoCard(props) {
      var host = (props.report && props.report.host) || {}
      var sister = host.sisterPlugin || {}
      var installed = sister.installed === true
      var command = sister.installCommand || 'dsh plugin --profile <你的profile名> add dsh-plugin-slim'
      var navigation = getHostService(hostCtx, 'pluginNavigation')
      var layout = getHostService(hostCtx, 'layout')
      var canOpenList = Boolean(navigation && typeof navigation.openList === 'function')
      var canSelect = Boolean(layout && typeof layout.selectPanel === 'function')
      var canDirect = sister.canDirectInstall === true
      var state = props.installState || 'idle'
      return h('section', { className: 'ss-pluginpromo' + (props.reveal ? ' ss-reveal-enter' : ''), style: props.reveal ? { '--ss-reveal-delay': '50ms' } : null, role: 'note', 'aria-labelledby': 'ss-promo-title', ref: props.promoRef, tabIndex: -1 },
        h('div', { className: 'ss-promoicon' }, renderPromoIcon(React, 18)),
        h('div', { className: 'ss-promobody' },
          h('p', { className: 'ss-promotitle', id: 'ss-promo-title' }, installed ? '已检测到旧版「轻装 · 插件（dsh-plugin-slim）」' : '想同时管理插件与 Agent 工具开销？搭配「轻装 · 插件（dsh-plugin-slim）」'),
          h('p', { className: 'ss-promotext' }, installed ? '升级到新版后，轻装 · 插件与轻装 · 技能会自动合并进同一个「轻装」顶栏，无需手动配置。' : '当前面板负责 Skill 双体积与常驻休眠；轻装 · 插件负责盘点插件与 Agent 工具常驻开销、一键休眠吃灰插件，安装后自动合并进同一个「轻装」顶栏。'),
          !installed ? h(React.Fragment, null,
            h('code', { className: 'ss-promocommand', tabIndex: 0 }, command),
            h('div', { className: 'ss-promoactions' },
              h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { props.onCopy(command) } }, glyph('copy', 13), '复制命令'),
              canOpenList ? h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { try { navigation.openList() } catch (_) {} } }, '打开 DSH 插件页') : null,
              h('button', { type: 'button', className: 'ss-btn ss-btn-quiet ss-btn-small', onClick: props.onHide }, '不再提示'),
              props.copyStatus ? h('span', { className: 'ss-copystatus', role: 'status' }, props.copyStatus) : null),
            canDirect && state !== 'armed' && state !== 'installing' ? h('div', { className: 'ss-promoactions' },
              h('button', { type: 'button', className: 'ss-btn ss-btn-promo ss-btn-small', onClick: props.onArmInstall }, '一键安装轻装 · 插件')) : null,
            state === 'armed' || state === 'installing' ? h('div', { className: 'ss-promo-confirm', role: 'group', 'aria-label': '确认安装轻装 · 插件' },
              h('p', null, h('strong', null, '确认安装 dsh-plugin-slim？'), ' 将由 DSH 宿主 pluginManager 在当前 profile（' + (host.profile || host.profileName || '当前 profile') + '）联网下载并安装；常规体检本身不联网。'),
              h('div', { className: 'ss-promoactions' },
                h('button', { type: 'button', className: 'ss-btn ss-btn-primary ss-btn-small', onClick: props.onInstall, disabled: state === 'installing' }, state === 'installing' ? '安装中…' : '确认安装'),
                h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: props.onCancelInstall, disabled: state === 'installing' }, '取消'))) : null,
            props.installNote ? h('p', { className: 'ss-promonote', role: 'status' }, props.installNote) : null,
            h('p', { className: 'ss-promonote' }, '常规体检不联网，仅在确认一键安装时调用 DSH 宿主安装姊妹插件。')) : null,
          installed ? h('div', { className: 'ss-promoactions' },
            canSelect ? h('button', { type: 'button', className: 'ss-btn ss-btn-promo ss-btn-small', onClick: function () { try { layout.selectPanel('plugin-slim') } catch (_) {} } }, '打开轻装 · 插件') : null,
            h('button', { type: 'button', className: 'ss-btn ss-btn-quiet ss-btn-small', onClick: props.onHide }, '不再提示')) : null))
    }

    function Footer(props) {
      return h('footer', { className: 'ss-footer' + (props.reveal ? ' ss-reveal-enter' : ''), style: props.reveal ? { '--ss-reveal-delay': '130ms' } : null },
        h('p', null, '常规体检仅读取本地技能元数据与规则引用，按需统计仅读结构化触发元数据、绝不读取聊天消息正文；常规体检不联网，仅在确认一键安装时调用 DSH 宿主安装姊妹插件。休眠只改写 SKILL.md 的 disable-model-invocation；写前快照、冲突保护，支持撤销。tokens 为估算值。'),
        h('div', { className: 'ss-footeractions' },
          h('span', null, '批量写盘共用一个快照，可一次撤销整批操作。'),
          !props.embedded && !props.promoVisible ? h('button', { type: 'button', className: 'ss-btn ss-btn-quiet ss-btn-small', onClick: props.onShowPromo }, '显示插件管理推荐') : null))
    }

    return function Page(ownerProps) {
      var props = ownerProps || {}
      var embedded = props.slimEmbedded === true || props.embedded === true
      var switchTab = typeof props.slimSwitchTab === 'function' ? props.slimSwitchTab : typeof props.switchTab === 'function' ? props.switchTab : null
      var setTopActions = embedded && typeof props.slimSetTopActions === 'function' ? props.slimSetTopActions : null
      var hostRevision = typeof props.slimHostRevision === 'number' && isFinite(props.slimHostRevision) ? props.slimHostRevision : 0
      var syncScanToken = typeof props.slimSyncScanToken === 'number' && isFinite(props.slimSyncScanToken) ? props.slimSyncScanToken : 0
      var scanMode = normalizeScanMode(props.slimScanMode)
      var requestHostRefresh = embedded && typeof props.slimRequestHostRefresh === 'function' ? props.slimRequestHostRefresh : null
      var reportState = useState(null), report = reportState[0], setReport = reportState[1]
      /* 翻牌状态统一提升到 Page 顶层（Rules of Hooks：无条件声明），子块一律是纯渲染函数。 */
      var loadingStageState = useState(0), loadingStage = loadingStageState[0], setLoadingStage = loadingStageState[1]
      var loadingVisibleState = useState(false), loadingVisible = loadingVisibleState[0], setLoadingVisible = loadingVisibleState[1]
      var flapStoreRef = useRef(null)
      if (flapStoreRef.current === null) flapStoreRef.current = { seq: 0, slots: {} }
      var flapTimerRef = useRef(null), flapTimerTargetRef = useRef(0)
      var flapSettledState = useState(0), flapSettledSeq = flapSettledState[0], setFlapSettledSeq = flapSettledState[1]
      var revealState = useState(false), revealing = revealState[0], setRevealing = revealState[1]
      var revealedRef = useRef(false)
      var loadingState = useState(true), loading = loadingState[0], setLoading = loadingState[1]
      var loadErrorState = useState(null), loadError = loadErrorState[0], setLoadError = loadErrorState[1]
      var actionErrorState = useState(null), actionError = actionErrorState[0], setActionError = actionErrorState[1]
      var busyState = useState(''), busy = busyState[0], setBusy = busyState[1]
      var feedbackState = useState(null), feedback = feedbackState[0], setFeedback = feedbackState[1]
      var filterState = useState('all'), filter = filterState[0], setFilter = filterState[1]
      var sourceState = useState('all'), source = sourceState[0], setSource = sourceState[1]
      var sortState = useState('resident'), sortKey = sortState[0], setSortKey = sortState[1]
      var queryState = useState(''), query = queryState[0], setQuery = queryState[1]
      var debouncedQueryState = useState(''), debouncedQuery = debouncedQueryState[0], setDebouncedQuery = debouncedQueryState[1]
      var selectedState = useState({}), selected = selectedState[0], setSelected = selectedState[1]
      var confirmState = useState(''), batchConfirm = confirmState[0], setBatchConfirm = confirmState[1]
      var promoVisibleState = useState(function () {
        try { return localStorage.getItem(HIDE_SISTER_KEY) !== '1' } catch (_) { return true }
      }), promoVisible = promoVisibleState[0], setPromoVisible = promoVisibleState[1]
      var copyState = useState(''), copyStatus = copyState[0], setCopyStatus = copyState[1]
      var usageState = useState(null), usage = usageState[0], setUsage = usageState[1]
      var usageStatusState = useState('idle'), usageStatus = usageStatusState[0], setUsageStatus = usageStatusState[1]
      var usageErrorState = useState(''), usageError = usageErrorState[0], setUsageError = usageErrorState[1]
      var resetArmedState = useState(false), resetArmed = resetArmedState[0], setResetArmed = resetArmedState[1]
      var installStateState = useState('idle'), installState = installStateState[0], setInstallState = installStateState[1]
      var installNoteState = useState(''), installNote = installNoteState[0], setInstallNote = installNoteState[1]
      var drawerState = useState(''), drawerId = drawerState[0], setDrawerId = drawerState[1]
      var diagOpenState = useState(false), diagOpen = diagOpenState[0], setDiagOpen = diagOpenState[1]
      var diagTabState = useState('overlap'), diagTab = diagTabState[0], setDiagTab = diagTabState[1]
      var focusGroupState = useState(''), focusGroupId = focusGroupState[0], setFocusGroupId = focusGroupState[1]
      /* Star 数首帧同步读缓存（无论 fresh 还是 stale 都先显示，0 闪烁）；拉取一律走 Page 顶层 Hook。 */
      var starCountState = useState(function () {
        var cached = readGithubStarsCache(Date.now())
        return cached ? cached.stars : null
      }), starCount = starCountState[0], setStarCount = starCountState[1]
      var alive = useRef(true), requestSerial = useRef(0), feedbackRef = useRef(null), errorRef = useRef(null)
      var retryTimer = useRef(null), registryRetried = useRef(false), drawerCloseRef = useRef(null), drawerRef = useRef(null), drawerTriggerRef = useRef(null)
      var reportRef = useRef(null), busyRef = useRef(''), promoRef = useRef(null), promoTimerRef = useRef(null)
      var queryTimerRef = useRef(null), cardHandlersRef = useRef(null), stableCardHandlersRef = useRef(null)
      var lastHostRevisionRef = useRef(hostRevision), lastSyncScanTokenRef = useRef(syncScanToken)
      var sameTurnScanSourceRef = useRef(''), sameTurnScanTimerRef = useRef(null)
      var setTopActionsRef = useRef(null), topActionsSetterRef = useRef(null), topActionsSignatureRef = useRef('')
      var hostRefreshRef = useRef(null), undoRef = useRef(null), requestHostRefreshRef = useRef(null)
      var stableHostRefreshRef = useRef(null), stableUndoRef = useRef(null)
      if (!stableHostRefreshRef.current) stableHostRefreshRef.current = function () { if (typeof hostRefreshRef.current === 'function') hostRefreshRef.current() }
      if (!stableUndoRef.current) stableUndoRef.current = function () { if (typeof undoRef.current === 'function') undoRef.current() }
      reportRef.current = report
      /* 传给 SkillCard 的回调统一走稳定引用（内部转发到最新闭包），打字或无关状态更新时卡片 props 不变，memo 才真正生效。 */
      if (!stableCardHandlersRef.current) {
        stableCardHandlersRef.current = {
          onSelect: function (id) { if (typeof cardHandlersRef.current.onSelect === 'function') cardHandlersRef.current.onSelect(id) },
          onToggle: function (skill) { if (typeof cardHandlersRef.current.onToggle === 'function') cardHandlersRef.current.onToggle(skill) },
          onProtect: function (skill) { if (typeof cardHandlersRef.current.onProtect === 'function') cardHandlersRef.current.onProtect(skill) },
          onManagePlugin: function (skill) { if (typeof cardHandlersRef.current.onManagePlugin === 'function') cardHandlersRef.current.onManagePlugin(skill) },
          onOpenDetail: function (id) { if (typeof cardHandlersRef.current.onOpenDetail === 'function') cardHandlersRef.current.onOpenDetail(id) },
        }
      }
      cardHandlersRef.current = { onSelect: selectSkill, onToggle: toggleSkill, onProtect: toggleProtect, onManagePlugin: managePlugin, onOpenDetail: openDetail }
      /* busyRef 是同步互斥锁：渲染期绝不用 busy 状态覆盖它，否则同帧双击会重入写操作。 */

      function clearRetry() {
        if (retryTimer.current !== null) {
          clearTimeout(retryTimer.current)
          retryTimer.current = null
        }
      }

      function scheduleRegistryRetry(data) {
        var host = data && data.host
        if (!host || host.registryAvailable === false || host.registryComplete !== false) return
        if (registryRetried.current) return
        registryRetried.current = true
        retryTimer.current = setTimeout(function () {
          retryTimer.current = null
          if (!alive.current) return
          loadReport({ keepSelection: true })
        }, REGISTRY_RETRY_MS)
      }

      function loadReport(options) {
        var opts = options || {}
        var serial = ++requestSerial.current
        /* silent：已有报告时静默重拉，不重置为 loading 骨架，保留筛选 / 勾选 / 抽屉 / 成功反馈。 */
        var silent = opts.silent === true && Boolean(reportRef.current)
        clearRetry()
        if (!silent) { setLoading(true); setLoadError(null) }
        request('report').then(function (data) {
          if (!alive.current || serial !== requestSerial.current) return
          /* 首次拿到报告时同批同步开启 revealing，彻底消除首帧 opacity:1 硬弹出的 1-frame 闪出。 */
          if (!revealedRef.current) {
            revealedRef.current = true
            if (!prefersReducedMotion()) setRevealing(true)
          }
          setReport(data); setLoading(false); setLoadError(null)
          if (!silent) setActionError(null)
          if (!opts.keepSelection) { setSelected({}); setBatchConfirm('') }
          scheduleRegistryRetry(data)
        }).catch(function (error) {
          if (!alive.current || serial !== requestSerial.current) return
          setLoadError(error); setLoading(false)
        })
      }

      /* 方案 B：120ms 延迟出加载板，本机极速返回零闪骨架；超过 120ms 才温和展示翻牌加载板。 */
      useEffect(function () {
        if (!loading || report) { setLoadingVisible(false); return undefined }
        var timer = setTimeout(function () { if (alive.current) setLoadingVisible(true) }, LOADING_REVEAL_DELAY_MS)
        return function () { clearTimeout(timer) }
      }, [loading, report])

      useEffect(function () {
        if (!revealing) return undefined
        var timer = setTimeout(function () { setRevealing(false) }, 460)
        return function () { clearTimeout(timer) }
      }, [revealing])

      /* 加载态阶段词：仅在加载板已显露且未开启减少动态效果时每 520ms 单调递增。 */
      useEffect(function () {
        if (!loading || report || !loadingVisible || prefersReducedMotion()) return undefined
        var timer = setTimeout(function () {
          setLoadingStage(function (previous) { return previous + 1 })
        }, 520)
        return function () { clearTimeout(timer) }
      }, [loading, report, loadingVisible, loadingStage])

      /* 翻牌落定：仅当有新 seq 未调度时才设定时器，避免无关重渲染（搜索/筛选/revealing 结束）取消或延后落定。 */
      useEffect(function () {
        var state = flapStoreRef.current
        if (!state || !state.seq || state.seq <= flapSettledSeq) return undefined
        if (prefersReducedMotion()) {
          if (flapTimerRef.current !== null) { clearTimeout(flapTimerRef.current); flapTimerRef.current = null }
          flapTimerTargetRef.current = state.seq
          setFlapSettledSeq(state.seq)
          return undefined
        }
        if (flapTimerTargetRef.current === state.seq && flapTimerRef.current !== null) return undefined
        if (flapTimerRef.current !== null) { clearTimeout(flapTimerRef.current); flapTimerRef.current = null }
        var maxDelay = 0
        for (var slotKey in state.slots) {
          var slot = state.slots[slotKey]
          if (!slot || slot.seq <= flapSettledSeq || !slot.cells || !slot.cells.length) continue
          maxDelay = Math.max(maxDelay, slot.cells[slot.cells.length - 1].delay)
        }
        var target = state.seq
        flapTimerTargetRef.current = target
        flapTimerRef.current = setTimeout(function () {
          flapTimerRef.current = null
          if (!alive.current) return
          setFlapSettledSeq(target)
        }, FLAP_SETTLE_MS + maxDelay + 40)
        return undefined
      })

      useEffect(function () {
        alive.current = true
        loadReport({})
        return function () {
          alive.current = false
          requestSerial.current += 1
          clearRetry()
          if (flapTimerRef.current !== null) { clearTimeout(flapTimerRef.current); flapTimerRef.current = null }
        }
      }, [])

      useEffect(function () {
        var node = feedback ? feedbackRef.current : actionError ? errorRef.current : null
        if (node && typeof node.focus === 'function') node.focus()
      }, [feedback, actionError])

      function openDetail(id) {
        if (typeof document !== 'undefined' && document.activeElement) drawerTriggerRef.current = document.activeElement
        setCopyStatus('')
        setDrawerId(id)
      }

      function closeDetail() {
        setDrawerId('')
        setCopyStatus('')
        var trigger = drawerTriggerRef.current
        drawerTriggerRef.current = null
        if (trigger && typeof trigger.focus === 'function') {
          try { trigger.focus() } catch (_) {}
        }
      }

      useEffect(function () {
        if (!drawerId) return undefined
        var node = drawerCloseRef.current
        if (node && typeof node.focus === 'function') { try { node.focus() } catch (_) {} }
        function onKey(event) { if (event.key === 'Escape') closeDetail() }
        if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('keydown', onKey)
        return function () { if (typeof document !== 'undefined' && document.removeEventListener) document.removeEventListener('keydown', onKey) }
      }, [drawerId])

      function refresh() {
        if (busyRef.current) return
        registryRetried.current = false
        setFeedback(null); setCopyStatus(''); setActionError(null)
        loadReport({})
        notifyHostRefresh()
      }

      /* 技能页内部主动刷新：仅嵌入态 + 联合体检模式下通知宿主同步刷新插件页。 */
      function notifyHostRefresh() {
        if (!embedded || scanMode !== 'both') return
        var notify = requestHostRefreshRef.current
        if (typeof notify !== 'function') return
        try { notify() } catch (_) {}
      }

      /* 同轮跨源去重：宿主 runFamilyScan('both') 会同轮触发 token 递增与 descriptor.refresh()，120ms 窗口覆盖 React passive effect 调度。 */
      function markScanSource(source) {
        if (sameTurnScanSourceRef.current && sameTurnScanSourceRef.current !== source) {
          sameTurnScanSourceRef.current = ''
          if (sameTurnScanTimerRef.current !== null) { clearTimeout(sameTurnScanTimerRef.current); sameTurnScanTimerRef.current = null }
          return false
        }
        sameTurnScanSourceRef.current = source
        if (sameTurnScanTimerRef.current !== null) clearTimeout(sameTurnScanTimerRef.current)
        sameTurnScanTimerRef.current = setTimeout(function () {
          sameTurnScanTimerRef.current = null
          sameTurnScanSourceRef.current = ''
        }, 120)
        return true
      }

      /* 宿主发起的刷新统一入口（descriptor.refresh / slimSyncScanToken）：busy 保护 + 同轮去重 + 两种顺序语义一致，且绝不反调宿主。 */
      function runHostTriggeredScan(source) {
        if (busyRef.current) return
        if (!markScanSource(source)) return
        registryRetried.current = false
        setCopyStatus(''); setActionError(null)
        loadReport({ keepSelection: true, silent: true })
      }

      function hostRefresh() {
        runHostTriggeredScan('hostRefresh')
      }

      /* 从最新报告里按 id 取实时行：诊断面板快捷按钮与写操作文案都以此为准。 */
      function liveRow(id) {
        var rows = reportRef.current && Array.isArray(reportRef.current.skills) ? reportRef.current.skills : []
        for (var index = 0; index < rows.length; index += 1) {
          if (rows[index] && rows[index].id === id) return rows[index]
        }
        return null
      }

      function manualBlockedCount(ids) {
        var list = Array.isArray(ids) ? ids : []
        var count = 0
        list.forEach(function (id) {
          var row = liveRow(id)
          if (row && row.userInvocable === false) count += 1
        })
        return count
      }

      function operate(kind, payload, busyKey) {
        var lockKey = busyKey || kind
        /* 同步互斥：同帧双击 / 安装期间并发写操作一律在发请求前拦截。 */
        if (busyRef.current) return
        busyRef.current = lockKey
        requestSerial.current += 1
        clearRetry()
        setBusy(busyKey); setActionError(null); setFeedback(null); setLoading(false)
        var pending
        try {
          pending = request(kind, { method: 'POST', body: JSON.stringify(payload) })
        } catch (error) {
          busyRef.current = ''
          throw error
        }
        pending.then(function (data) {
          if (!alive.current) return
          requestSerial.current += 1
          if (data.report) {
            setReport(data.report)
            scheduleRegistryRetry(data.report)
          }
          var message = '操作已完成'
          if (kind === 'toggle' && data.applied) {
            var appliedRow = liveRow(data.applied.id)
            var appliedBlocked = data.applied.hibernated === true && Boolean(appliedRow) && appliedRow.userInvocable === false
            if (appliedBlocked) message = '已常驻休眠「' + data.applied.name + '」（该技能不支持 /技能名 手动唤起，需恢复常驻后再用）'
            else message = data.changed === false ? data.applied.name + ' 本来就是这个状态，无需写入' : data.applied.name + (data.applied.hibernated ? ' 已常驻休眠，仍可 /' + data.applied.name + ' 手动调用' : ' 已恢复每轮常驻')
          }
          else if (kind === 'batch-toggle') {
            var blockedManual = payload.hibernated === true ? manualBlockedCount(payload.ids) : 0
            message = (payload.hibernated ? '已批量常驻休眠 ' : '已批量恢复常驻 ') + formatNumber(data.changedCount) + ' 个技能' + (blockedManual > 0 ? '；其中 ' + formatNumber(blockedManual) + ' 个不支持 /技能名 手动唤起' : '')
          }
          else if (kind === 'undo') message = '已撤销最近一次修改，还原 ' + formatNumber(data.restoredCount) + ' 个技能文件'
          else if (kind === 'protect') message = data.protected === true ? '已加锁保护，休眠写操作将被拒绝' : '已解除保护锁'
          else if (kind === 'protect-reset') message = '已备份并重置保护名单，休眠写操作已恢复'
          setResetArmed(false)
          setFeedback({ message: message, hint: data.hotReloadHint || '', snapshotId: kind === 'undo' ? null : data.snapshotId || null })
          setSelected({}); setBatchConfirm(''); setBusy(''); setLoadError(null)
        }).catch(function (error) {
          if (!alive.current) return
          requestSerial.current += 1
          setActionError(error); setBusy('')
        }).finally(function () {
          if (busyRef.current === lockKey) busyRef.current = ''
        })
      }

      /* 用量统计只允许按需触发：loadReport / slimHostRevision 静默刷新绝不调用它。 */
      function loadUsage(refreshFlag) {
        if (usageStatus === 'loading') return
        setUsageStatus('loading'); setUsageError('')
        request('usage' + (refreshFlag ? '?refresh=1' : '')).then(function (data) {
          if (!alive.current) return
          setUsage(normalizeUsage(data)); setUsageStatus('ready')
        }).catch(function (error) {
          if (!alive.current) return
          setUsageStatus('idle'); setUsageError(readableError(error, '触发统计未完成'))
        })
      }

      function toggleProtect(skill) {
        if (!isProtectable(skill) || busyRef.current) return
        operate('protect', { id: skill.id, protected: skill.protected !== true }, 'protect:' + skill.id)
      }

      function resetProtection() {
        if (busyRef.current) return
        operate('protect-reset', { confirm: true }, 'protect-reset')
      }

      function runInstallSister() {
        /* 安装与所有写操作共用同一把同步互斥锁：安装期间其他写按钮一律被 busy 禁用并在此被拦截。 */
        if (busyRef.current) return
        busyRef.current = 'install-sister'
        setBusy('install-sister')
        setInstallState('installing'); setInstallNote('')
        var pending
        try {
          pending = request('install-sister', { method: 'POST', body: JSON.stringify({}) })
        } catch (error) {
          busyRef.current = ''
          setBusy('')
          throw error
        }
        pending.then(function (data) {
          if (!alive.current) return
          var result = installResultMessage(data)
          setInstallState(result.state === 'done' ? 'done' : 'unknown')
          setInstallNote(result.text)
          if (data && data.report) setReport(data.report)
        }).catch(function (error) {
          if (!alive.current) return
          setInstallState('failed')
          setInstallNote(errorTitle(error) + '。' + errorHint(error))
        }).finally(function () {
          if (busyRef.current === 'install-sister') busyRef.current = ''
          setBusy('')
        })
      }

      function installSister() { runInstallSister() }

      function toggleSkill(skill, nextHibernated) {
        if (!skill || typeof skill.id !== 'string' || !skill.id) return
        var next = typeof nextHibernated === 'boolean' ? nextHibernated : skill.status !== 'hibernated'
        /* 保护锁统一入口拦截：受保护技能休眠一律在此返回，绝不发出 POST（卡片 / 抽屉 / 诊断快捷按钮共用）。 */
        var live = liveRow(skill.id)
        if (next === true && (skill.protected === true || Boolean(live && live.protected === true))) return
        operate('toggle', { id: skill.id, hibernated: next, expectedSha256: skill.fileSha256 }, 'toggle:' + skill.id)
      }

      function undo(snapshotId) {
        operate('undo', snapshotId ? { snapshotId: snapshotId } : {}, 'undo')
      }

      function copyText(text, label) {
        function fallbackCopy() {
          if (typeof document !== 'undefined' && document.body && typeof document.execCommand === 'function') {
            var textarea = document.createElement('textarea')
            textarea.value = text
            textarea.setAttribute('readonly', '')
            textarea.style.position = 'fixed'
            textarea.style.opacity = '0'
            document.body.appendChild(textarea)
            textarea.select()
            var copied = false
            try { copied = document.execCommand('copy') } catch (_) {}
            document.body.removeChild(textarea)
            setCopyStatus(copied ? label + '已复制' : '复制失败，请手动选中复制')
            return
          }
          setCopyStatus('请手动选中上方内容复制')
        }
        if (!text) { setCopyStatus('没有可复制的内容'); return }
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).then(function () { setCopyStatus(label + '已复制') }).catch(fallbackCopy)
        } else fallbackCopy()
      }

      function hidePromo() {
        try { localStorage.setItem(HIDE_SISTER_KEY, '1') } catch (_) {}
        setPromoVisible(false)
      }

      function showPromo() {
        try { localStorage.removeItem(HIDE_SISTER_KEY) } catch (_) {}
        setPromoVisible(true)
      }

      function clearPromoTimer() {
        if (promoTimerRef.current !== null) {
          clearTimeout(promoTimerRef.current)
          promoTimerRef.current = null
        }
      }

      /* 恢复展示后推荐卡要下一帧才挂载，这里做有限次重试，尊重「减少动态效果」，卸载或重入时清理。 */
      function focusPromo() {
        clearPromoTimer()
        var tries = 0
        var attempt = function () {
          promoTimerRef.current = null
          if (!alive.current) return
          var node = promoRef.current
          if (!node) {
            if (tries >= 5) return
            tries += 1
            promoTimerRef.current = setTimeout(attempt, 60)
            return
          }
          var smooth = false
          try {
            smooth = !(typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
          } catch (_) { smooth = false }
          try {
            if (typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest', behavior: smooth ? 'smooth' : 'auto' })
          } catch (_) {
            try { node.scrollIntoView() } catch (__) {}
          }
          if (typeof node.focus === 'function') {
            try { node.focus({ preventScroll: true }) } catch (_) {
              try { node.focus() } catch (__) {}
            }
          }
        }
        attempt()
      }

      /* 跨插件嵌入协议 v1：嵌入态回传 ownerPlugin，独立态按优先级引导。 */
      function managePlugin(skill) {
        var ownerPlugin = skill && skill.ownerPlugin ? skill.ownerPlugin : null
        if (drawerId) closeDetail()
        if (embedded) {
          if (switchTab) {
            try { switchTab('plugins', ownerPlugin ? { ownerPlugin: ownerPlugin } : {}) } catch (_) {}
          }
          return
        }
        var installed = Boolean(report && report.host && report.host.sisterPlugin && report.host.sisterPlugin.installed === true)
        if (installed) {
          var layout = getHostService(hostCtx, 'layout')
          if (layout && typeof layout.selectPanel === 'function') {
            try { layout.selectPanel('plugin-slim'); return } catch (_) {}
          }
        }
        var navigation = getHostService(hostCtx, 'pluginNavigation')
        if (ownerPlugin && navigation && typeof navigation.openBundle === 'function') {
          try { navigation.openBundle(ownerPlugin); return } catch (_) {}
        }
        /* 未装插件版且宿主没有 openBundle：恢复推荐卡并把焦点/视图平滑滚到它，方便复制安装命令。 */
        if (!promoVisible) showPromo()
        focusPromo()
      }

      var skills = useMemo(function () { return report && Array.isArray(report.skills) ? report.skills : [] }, [report])
      var diagnostics = useMemo(function () { return normalizeDiagnostics(report) }, [report])
      var focusGroup = useMemo(function () { return focusGroupId ? overlapGroupById(diagnostics, focusGroupId) : null }, [diagnostics, focusGroupId])
      var focusIds = useMemo(function () { return focusGroup ? focusSkillIdsForGroup(focusGroup) : null }, [focusGroup])
      useEffect(function () {
        if (focusGroupId && !focusGroup) setFocusGroupId('')
      }, [focusGroupId, focusGroup])
      /* 搜索防抖：query 始终受控即时回显（不丢字、不打断中文输入法），筛选/排序只用 debouncedQuery。
         清空搜索框立即同步清空（无延迟）；依赖变化与组件卸载时都必须 clearTimeout，绝不留悬挂定时器。 */
      useEffect(function () {
        if (queryTimerRef.current !== null) {
          clearTimeout(queryTimerRef.current)
          queryTimerRef.current = null
        }
        if (query === '') {
          setDebouncedQuery('')
          return
        }
        queryTimerRef.current = setTimeout(function () {
          queryTimerRef.current = null
          if (!alive.current) return
          setDebouncedQuery(query)
        }, SEARCH_DEBOUNCE_MS)
        return function () {
          if (queryTimerRef.current !== null) {
            clearTimeout(queryTimerRef.current)
            queryTimerRef.current = null
          }
        }
      }, [query])
      var counts = useMemo(function () {
        return {
          all: skills.length,
          resident: skills.filter(function (skill) { return skill.status === 'resident' }).length,
          hibernated: skills.filter(function (skill) { return skill.status === 'hibernated' }).length,
          readonly: skills.filter(function (skill) { return skill.status === 'readonly' }).length,
          truncated: skills.filter(function (skill) { return skill.shadowed !== true && skill.footprint && skill.footprint.descriptionTruncated === true }).length,
          shadowed: skills.filter(function (skill) { return skill.status === 'shadowed' }).length,
          overlap: skills.filter(function (skill) { return Array.isArray(skill.overlapGroupIds) && skill.overlapGroupIds.length > 0 }).length,
          protected: skills.filter(function (skill) { return skill.protected === true }).length,
          excluded: skills.filter(function (skill) { return skill.status === 'excluded' }).length,
          'hibernated-failed': skills.filter(function (skill) { return isHibernatedFailed(skill, usage) }).length,
        }
      }, [skills, usage])
      var filters = useMemo(function () { return visibleFiltersForCounts(counts, filter) }, [counts, filter])
      var effectiveQuery = query === '' ? '' : debouncedQuery
      var visible = useMemo(function () {
        return sortSkills(filterSkills(skills, { filter: filter, source: source, query: effectiveQuery, focusIds: focusIds, usage: usage }), sortKey, usage)
      }, [skills, filter, source, effectiveQuery, sortKey, focusIds, usage])
      var chosen = useMemo(function () {
        return skills.filter(function (skill) { return selected[skill.id] === true && isProtectable(skill) && skill.protected !== true })
      }, [skills, selected])
      var delta = useMemo(function () { return computeSelectionDelta(chosen) }, [chosen])
      var confirmTargets = chosen.filter(function (skill) { return batchConfirm === 'hibernate' ? skill.status === 'resident' : skill.status === 'hibernated' })
      var activeFilter = FILTERS.filter(function (item) { return item.id === filter })[0] || FILTERS[0]
      var initialFailure = !report && !loading && loadError
      var registryPending = Boolean(report && report.host && report.host.registryAvailable !== false && report.host.registryComplete === false)
      var canManagePlugin = !embedded || Boolean(switchTab)
      var drawerSkill = drawerId ? skills.filter(function (skill) { return skill.id === drawerId })[0] || null : null

      function tabKeyDown(event, index) {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        if (typeof event.preventDefault === 'function') event.preventDefault()
        var next = (index + (event.key === 'ArrowRight' ? 1 : -1) + filters.length) % filters.length
        if (!filters[next]) return
        setFilter(filters[next].id); setBatchConfirm('')
        if (typeof document !== 'undefined') {
          var tab = document.getElementById('ss-tab-' + filters[next].id)
          if (tab && typeof tab.focus === 'function') tab.focus()
        }
      }

      function selectSkill(id) {
        var row = skills.filter(function (skill) { return skill.id === id })[0]
        if (row && row.protected === true) return
        var next = Object.assign({}, selected)
        next[id] = next[id] !== true
        setSelected(next); setBatchConfirm('')
      }

      function runBatch() {
        operate('batch-toggle', { ids: confirmTargets.map(function (skill) { return skill.id }), hibernated: batchConfirm === 'hibernate', expectedHashes: buildExpectedHashes(confirmTargets) }, 'batch')
      }

      function quickFilter(id) {
        setFilter(id); setSource('all'); setQuery(''); setBatchConfirm('')
      }

      /* 诊断区按需展开：绝不自动勾选任何技能，只做展示与聚焦筛选。 */
      function openDiag(tab) {
        if (!hasDiagnostics(diagnostics)) return
        setDiagOpen(true)
        if (tab) setDiagTab(tab)
      }

      function focusGroupById(id) {
        setFocusGroupId(id); setFilter('all'); setSource('all'); setQuery(''); setBatchConfirm('')
      }

      function clearFocus() { setFocusGroupId('') }

      function toggleDiagMember(member) {
        var row = skills.filter(function (skill) { return skill.id === member.id })[0]
        if (row && row.canToggle === true) toggleSkill(row, row.status !== 'hibernated')
      }

      function switchDrawer(id) {
        setCopyStatus('')
        setDrawerId(id)
      }

      var batchDeltaText = delta.hibernateCount > 0 && delta.restoreCount === 0
        ? '预计每轮省下 ' + formatTokens(delta.savedTokens)
        : delta.restoreCount > 0 && delta.hibernateCount === 0
          ? '预计每轮增加 ' + formatTokens(delta.addedTokens)
          : '休眠省 ' + formatTokens(delta.savedTokens) + ' · 恢复增 ' + formatTokens(delta.addedTokens)

      var body = h('div', { className: 'ss-shell-body' },
        h('div', { className: 'ss-shell-body-inner' },
          h(React.Fragment, null,
            registryPending ? h('div', { className: 'ss-registry', role: 'status' },
              h('span', null, h('strong', null, '技能注册表仍在初始化'), '，当前清单可能还不完整。轻装会自动重拉一次，也可以立即手动重试。'),
              h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: refresh, disabled: loading || Boolean(busy) }, glyph('refresh', 13), loading ? '重拉中…' : '立即重新体检')) : null,
            report && report.protection && report.protection.corrupted === true ? h('div', { className: 'ss-banner ss-banner-error', role: 'alert' },
              h('div', { className: 'ss-banner-body' },
                h('div', { className: 'ss-banner-title' }, '保护名单文件已损坏，为防止误休眠已锁定所有休眠写操作'),
                h('div', { className: 'ss-banner-hint' }, '轻装不会静默覆盖你的保护名单。可先备份再重置为空名单，然后重新为关键技能加锁。'),
                h('div', { className: 'ss-banner-actions' }, resetArmed ? h(React.Fragment, null,
                  h('button', { type: 'button', className: 'ss-btn ss-btn-primary ss-btn-small', onClick: resetProtection, disabled: Boolean(busy) }, busy === 'protect-reset' ? '重置中…' : '确认备份并重置'),
                  h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { setResetArmed(false) }, disabled: Boolean(busy) }, '取消'))
                  : h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { setResetArmed(true) } }, '备份并重置保护名单')))) : null,
            loadError && report ? h('div', { className: 'ss-banner ss-banner-error', role: 'alert' },
              h('div', { className: 'ss-banner-body' }, h('div', { className: 'ss-banner-title' }, '重新体检失败'), h('div', { className: 'ss-banner-hint' }, readableError(loadError))),
              h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: refresh, disabled: loading || Boolean(busy) }, '重试')) : null,
            actionError ? ErrorBanner({ error: actionError, loading: loading, busy: busy, onRefresh: refresh, onClose: function () { setActionError(null) }, bannerRef: errorRef }) : null,
            feedback ? h('div', { className: 'ss-banner ss-banner-success', role: 'status', ref: feedbackRef, tabIndex: -1 },
              glyph('check', 17),
              h('div', { className: 'ss-banner-body' }, h('div', { className: 'ss-banner-title' }, feedback.message), feedback.hint ? h('div', { className: 'ss-banner-hint' }, feedback.hint) : null),
              feedback.snapshotId ? h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { undo(feedback.snapshotId) }, disabled: Boolean(busy) }, '撤销') : null,
              h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { setFeedback(null) }, 'aria-label': '关闭操作成功提示' }, '关闭')) : null,
            loading && !report ? (loadingVisible ? LoadingHero({ stageIndex: loadingStage, flapStore: flapStoreRef, flapSettledSeq: flapSettledSeq }) : h('section', { className: 'ss-loading-hold', 'aria-label': '正在体检', 'aria-busy': 'true' })) : null,
            initialFailure ? h('section', { className: 'ss-hero' }, h('div', { className: 'ss-herobody' },
              h('div', { className: 'ss-eyebrow' }, '暂时无法完成体检'),
              h('p', { className: 'ss-conclusion' }, '没有拿到技能报告，也未修改任何文件。'),
              h('p', { className: 'ss-heronote' }, readableError(loadError)),
              h('div', { className: 'ss-sisteractions', style: { marginTop: '12px' } }, h('button', { type: 'button', className: 'ss-btn ss-btn-primary', onClick: refresh }, '重新体检')))) : null,
            report ? h(React.Fragment, null,
              Hero({
                report: report, diagnostics: diagnostics, onQuickFilter: quickFilter, onOpenDiag: openDiag,
                embedded: embedded, reveal: revealing, flapStore: flapStoreRef, flapSettledSeq: flapSettledSeq,
                usageBar: usageBarState({ status: usageStatus, usage: usage, ruleScan: report.ruleScan }),
                usageStatus: usageStatus, usageError: usageError, onLoadUsage: loadUsage,
                hibernatedFailedCount: counts['hibernated-failed'],
              }),
              hasDiagnostics(diagnostics) ? DiagPanel({
                diagnostics: diagnostics, open: diagOpen, tab: diagTab, busy: busy, focusGroupId: focusGroupId, skills: skills,
                reveal: revealing,
                onToggle: function () { setDiagOpen(!diagOpen) },
                onSelectTab: function (id) { setDiagTab(id) },
                onOpenDetail: openDetail,
                onToggleMember: toggleDiagMember,
                onFocusGroup: focusGroupById,
                onClearFocus: clearFocus,
              }) : null,
              !embedded && promoVisible ? PluginPromoCard({
                report: report, copyStatus: copyStatus, promoRef: promoRef, reveal: revealing,
                onCopy: function (text) { copyText(text, '安装命令') }, onHide: hidePromo,
                installState: installState, installNote: installNote,
                onArmInstall: function () { setInstallState('armed'); setInstallNote('') },
                onCancelInstall: function () { setInstallState('idle') },
                onInstall: installSister,
              }) : null,
              Array.isArray(report.warnings) && report.warnings.length ? h('details', { className: 'ss-banner' },
                h('summary', null, '体检附带 ' + report.warnings.length + ' 条说明'),
                h('div', { className: 'ss-banner-body' }, h('ul', { className: 'ss-headings' }, report.warnings.map(function (warning, index) { return h('li', { key: index }, String(warning)) })))) : null,
              h('section', { className: 'ss-toolbar' + (revealing ? ' ss-reveal-enter' : ''), style: revealing ? { '--ss-reveal-delay': '90ms' } : null, 'aria-label': '技能清单工具条' },
                h('div', { className: 'ss-toolrow' },
                  h('label', { className: 'ss-search' }, glyph('search', 15),
                    h('input', { type: 'search', value: query, placeholder: '搜索技能、用途、来源或标签', 'aria-label': '搜索技能、用途、来源或标签', onChange: function (event) { setQuery(event.target.value) } })),
                  h('div', { className: 'ss-sorts', role: 'group', 'aria-label': '排序方式' }, SORT_OPTIONS.map(function (item) {
                    return h('button', { key: item.id, type: 'button', className: 'ss-sort', 'aria-pressed': sortKey === item.id ? 'true' : 'false', onClick: function () { setSortKey(item.id) } }, item.label)
                  }))),
                h('div', { className: 'ss-toolrow' },
                  h('div', { className: 'ss-tabs', role: 'tablist', 'aria-label': '按状态筛选技能' }, filters.map(function (item, index) {
                    return h('button', { key: item.id, id: 'ss-tab-' + item.id, type: 'button', className: 'ss-tab', role: 'tab', 'aria-selected': filter === item.id ? 'true' : 'false', 'aria-controls': 'ss-tabpanel', tabIndex: filter === item.id ? 0 : -1, onClick: function () { setFilter(item.id); setBatchConfirm('') }, onKeyDown: function (event) { tabKeyDown(event, index) } }, item.label, h('span', { className: 'ss-count' }, counts[item.id]))
                  }))),
                h('div', { className: 'ss-toolrow' },
                  h('div', { className: 'ss-sources', role: 'group', 'aria-label': '按来源筛选技能' }, SOURCES.map(function (item) {
                    return h('button', { key: item.id, type: 'button', className: 'ss-source', 'aria-pressed': source === item.id ? 'true' : 'false', onClick: function () { setSource(item.id); setBatchConfirm('') } }, item.label)
                  })),
                  h('span', { className: 'ss-pill' }, '共 ' + formatNumber(skills.length) + ' 个 · 显示 ' + formatNumber(visible.length) + ' 个'))),
              focusGroup ? h('div', { className: 'ss-focuschip', role: 'status' },
                h('span', null, '正在查看重合组：' + (focusGroup.title || focusGroup.id)),
                h('button', { type: 'button', className: 'ss-btn ss-btn-quiet ss-btn-small', onClick: clearFocus }, '× 清除')) : null,
              chosen.length ? h('div', { className: 'ss-batch', role: 'region', 'aria-label': '批量减负' },
                h('span', { className: 'ss-batch-label' }, '已选 ' + chosen.length + ' 个本地可写技能 · ', h('span', { className: 'ss-batch-delta' }, batchDeltaText)),
                chosen.some(function (skill) { return skill.status === 'resident' }) ? h('button', { type: 'button', className: 'ss-btn ss-btn-small', disabled: Boolean(busy), onClick: function () { setBatchConfirm('hibernate') } }, '批量常驻休眠') : null,
                chosen.some(function (skill) { return skill.status === 'hibernated' }) ? h('button', { type: 'button', className: 'ss-btn ss-btn-small', disabled: Boolean(busy), onClick: function () { setBatchConfirm('restore') } }, '批量恢复常驻') : null,
                h('button', { type: 'button', className: 'ss-btn ss-btn-quiet ss-btn-small', disabled: Boolean(busy), onClick: function () { setSelected({}); setBatchConfirm('') } }, '清空选择'),
                batchConfirm ? h('div', { className: 'ss-confirm', role: 'group' },
                  h('p', null, h('strong', null, batchConfirm === 'hibernate' ? '确认批量常驻休眠？' : '确认批量恢复常驻？'), ' 将处理 ' + confirmTargets.length + ' 个技能：' + confirmTargets.map(function (skill) { return skill.name }).join('、')),
                  h('p', null, batchConfirm === 'hibernate' ? '休眠后每轮目录开销为 0，仍可用 /技能名 手动唤起；不会删除文件。整批只生成一个快照，可一次撤销。' : '恢复后技能会重新进入每轮技能目录。整批只生成一个快照，可一次撤销。'),
                  batchConfirm === 'hibernate' && confirmTargets.some(function (skill) { return skill.userInvocable === false })
                    ? h('p', { className: 'ss-confirmwarn' }, '注意：其中 ' + formatNumber(confirmTargets.filter(function (skill) { return skill.userInvocable === false }).length) + ' 个技能不支持 /技能名 手动唤起，休眠后在恢复前将彻底无法触发。') : null,
                  h('div', { className: 'ss-confirmactions' },
                    h('button', { type: 'button', className: 'ss-btn ss-btn-primary ss-btn-small', onClick: runBatch, disabled: Boolean(busy) || confirmTargets.length === 0 }, busy === 'batch' ? '写入中…' : '确认执行'),
                    h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { setBatchConfirm('') }, disabled: Boolean(busy) }, '取消'))) : null) : null,
              h('div', { className: 'ss-skills' + (revealing ? ' ss-reveal-enter' : ''), style: revealing ? { '--ss-reveal-delay': '130ms' } : null, id: 'ss-tabpanel', role: 'tabpanel', 'aria-labelledby': 'ss-tab-' + filter }, visible.length ? visible.map(function (skill) {
                return h(MemoSkillCard, { key: skill.id, skill: skill, selected: selected[skill.id] === true, busy: busy, usage: usage, canManagePlugin: canManagePlugin, onSelect: stableCardHandlersRef.current.onSelect, onToggle: stableCardHandlersRef.current.onToggle, onProtect: stableCardHandlersRef.current.onProtect, onManagePlugin: stableCardHandlersRef.current.onManagePlugin, onOpenDetail: stableCardHandlersRef.current.onOpenDetail })
              }) : h('div', { className: 'ss-empty' }, h('strong', null, effectiveQuery.trim() ? '没有找到匹配的技能' : '「' + activeFilter.label + '」分类现在是空的'), effectiveQuery.trim() ? '可清空搜索或切换来源、状态筛选。' : '切到「全部」查看其他技能。')),
              Footer({ promoVisible: promoVisible, embedded: embedded, reveal: revealing, onShowPromo: showPromo })) : null)))

      /* 协议 v1.1：把最新闭包转发给稳定函数，避免宿主顶栏按钮拿到过期闭包。 */
      hostRefreshRef.current = hostRefresh
      undoRef.current = function () { undo(null) }
      requestHostRefreshRef.current = requestHostRefresh
      setTopActionsRef.current = setTopActions
      var relayTopActions = Boolean(setTopActions)

      /* 静默拉取 Star 数：合体态与 fresh 缓存零请求；失败 / 非 2xx / stars 为 null 一律静默忽略，绝不清旧缓存。 */
      useEffect(function () {
        if (embedded === true || relayTopActions === true) return undefined
        var cached = readGithubStarsCache(Date.now())
        if (cached && cached.fresh === true) return undefined
        var cancelled = false
        var timer = setTimeout(function () {
          if (cancelled) return
          var pending
          try {
            pending = fetch(API_BASE + 'github-stars', { method: 'GET', credentials: 'same-origin', headers: { accept: 'application/json' } })
          } catch (_) { return }
          Promise.resolve(pending).then(function (response) {
            if (cancelled || !response || response.ok !== true) return null
            if (typeof response.json === 'function') return response.json()
            if (typeof response.text === 'function') return response.text().then(function (text) { return JSON.parse(text) })
            return null
          }).then(function (payload) {
            if (cancelled || !payload || payload.ok !== true || !isValidStarCount(payload.stars)) return
            var nowTs = Date.now()
            var serverTs = typeof payload.fetchedAt === 'string' ? Date.parse(payload.fetchedAt) : NaN
            var cacheTs = payload.stale === true
              ? (Number.isFinite(serverTs) ? serverTs : 0)
              : (Number.isFinite(serverTs) ? Math.min(serverTs, nowTs) : nowTs)
            setStarCount(payload.stars)
            writeGithubStarsCache(payload.stars, cacheTs)
          }).catch(function () {})
        }, GITHUB_STARS_DELAY_MS)
        return function () { cancelled = true; clearTimeout(timer) }
      }, [embedded, relayTopActions])
      var topActionsDescriptor = useMemo(function () {
        if (!relayTopActions) return null
        return buildEmbeddedTopActionsDescriptor({
          loading: loading, busy: busy, hasReport: Boolean(report), loadError: Boolean(loadError), registryPending: registryPending,
          summary: (report && report.summary) || {}, snapshot: (report && report.latestSnapshot) || null,
          refresh: stableHostRefreshRef.current, undo: stableUndoRef.current,
        })
      }, [relayTopActions, loading, busy, report, loadError, registryPending])

      /* 仅当展示字段或禁用状态真正变化时才上报新描述符；绝不在每次渲染无条件新建对象。 */
      useEffect(function () {
        var setter = setTopActionsRef.current
        if (typeof setter !== 'function') {
          var previous = topActionsSetterRef.current
          if (typeof previous === 'function') {
            topActionsSetterRef.current = null
            topActionsSignatureRef.current = ''
            try { previous(null) } catch (_) {}
          }
          return
        }
        if (!topActionsDescriptor) return
        var signature = embeddedTopActionsSignature(topActionsDescriptor)
        if (topActionsSignatureRef.current === signature) {
          topActionsSetterRef.current = setter
          return
        }
        topActionsSetterRef.current = setter
        topActionsSignatureRef.current = signature
        try { setter(topActionsDescriptor) } catch (_) {}
      }, [topActionsDescriptor])

      /* 仅在组件真正卸载时置 null（绝不在描述符更新 effect 的 cleanup 中置 null）。 */
      useEffect(function () {
        return function () {
          clearPromoTimer()
          if (sameTurnScanTimerRef.current !== null) { clearTimeout(sameTurnScanTimerRef.current); sameTurnScanTimerRef.current = null }
          sameTurnScanSourceRef.current = ''
          var setter = typeof setTopActionsRef.current === 'function' ? setTopActionsRef.current : topActionsSetterRef.current
          topActionsSetterRef.current = null
          topActionsSignatureRef.current = ''
          if (typeof setter === 'function') { try { setter(null) } catch (_) {} }
        }
      }, [])

      /* slimHostRevision：宿主插件页写操作成功后静默重拉，保留筛选 / 勾选 / 抽屉 / 成功反馈。 */
      useEffect(function () {
        if (!embedded || !(hostRevision > 0) || hostRevision === lastHostRevisionRef.current) return
        lastHostRevisionRef.current = hostRevision
        if (busyRef.current) return
        loadReport({ keepSelection: true, silent: true })
      }, [hostRevision])

      /* slimSyncScanToken：宿主联合体检触发静默刷新；同轮与 descriptor.refresh() 去重，且绝不反调宿主。 */
      useEffect(function () {
        if (!embedded || !(syncScanToken > 0) || syncScanToken === lastSyncScanTokenRef.current) return
        lastSyncScanTokenRef.current = syncScanToken
        runHostTriggeredScan('syncToken')
      }, [syncScanToken])

      return h(React.Fragment, null,
        h('main', { className: 'ss-root' + (embedded ? ' ss-embedded' : '') },
          relayTopActions ? null : h('div', { className: 'ss-shell-top' }, ShellTop({
            report: report, loading: loading, busy: busy, embedded: embedded,
            registryPending: registryPending, onRefresh: refresh, onUndo: function () { undo(null) },
            starCount: starCount,
          })),
          body),
        drawerSkill ? SkillDetailDrawer({
          skill: drawerSkill, busy: busy, usage: usage, canManagePlugin: canManagePlugin, closeRef: drawerCloseRef, drawerRef: drawerRef, copyStatus: copyStatus, onProtect: toggleProtect,
          diagnostics: diagnostics, onSwitchDetail: switchDrawer,
          onClose: closeDetail, onToggle: toggleSkill, onManagePlugin: managePlugin,
          onCopy: function (text) { copyText(text, '路径') },
        }) : null)
    }
  }

  function createPanelPlugin(React) {
    var Icon = createIcon(React)
    return {
      name: 'dsh-skill-slim', inject: ['slots'],
      apply: function (ctx) {
        if (!ctx || !ctx.slots || typeof ctx.slots.inject !== 'function' || typeof ctx.slots.register !== 'function') {
          console.warn('[skill-slim] slots service missing')
          return
        }
        ensureStyle()
        var Page = createPage(React, ctx)
        function StandaloneSkillPage(props) { return Page(Object.assign({}, props, { slimEmbedded: false })) }
        function EmbeddedSkillPage(props) { return Page(Object.assign({}, props, { slimEmbedded: true })) }
        var standaloneDisposers = []
        var mergeDisposer = null
        var mergedActive = false
        var stopped = false

        function selectPluginPanelIfViewingSelf() {
          try {
            var layout = getHostService(ctx, 'layout')
            if (!layout || typeof layout.selectPanel !== 'function') return
            var activeId = null
            if (layout.panelInfo && typeof layout.panelInfo.getSnapshot === 'function') {
              var snap = layout.panelInfo.getSnapshot()
              activeId = snap && snap.activePanelId
            } else if (typeof layout.activePanelId === 'string') {
              activeId = layout.activePanelId
            }
            if (activeId === PANEL_ID) layout.selectPanel('plugin-slim')
          } catch (_) {}
        }

        function disposeStandalone() {
          standaloneDisposers.forEach(function (dispose) {
            if (typeof dispose === 'function') {
              try { dispose() } catch (_) {}
            }
          })
          standaloneDisposers.length = 0
        }

        function mountStandalone() {
          if (stopped || mergedActive || standaloneDisposers.length) return
          try {
            standaloneDisposers.push(ctx.slots.inject(SLOT_PANEL_LIST, function () {
              return ctx.slots.register({ name: SLOT_PANEL_LIST, id: PANEL_ID, order: 22, label: function () { return '轻装 · 技能' } }, Icon)
            }))
            standaloneDisposers.push(ctx.slots.inject(SLOT_MAIN, function () {
              return ctx.slots.register({ name: SLOT_MAIN, key: PANEL_ID }, StandaloneSkillPage)
            }))
          } catch (error) {
            disposeStandalone()
            console.warn('[skill-slim] standalone panel registration failed', error)
          }
        }

        try {
          mergeDisposer = ctx.slots.inject(SLOT_SLIM_TABS, function () {
            try {
              var hadStandalone = standaloneDisposers.length > 0
              mergedActive = true
              disposeStandalone()
              var unregister = null
              try {
                unregister = ctx.slots.register({ name: SLOT_SLIM_TABS, id: 'skills', order: 20, label: function () { return '技能' } }, EmbeddedSkillPage)
              } catch (error) {
                mergedActive = false
                mountStandalone()
                console.warn('[skill-slim] merged tab registration failed', error)
                return function () {}
              }
              if (hadStandalone) selectPluginPanelIfViewingSelf()
              return function () {
                if (typeof unregister === 'function') {
                  try { unregister() } catch (_) {}
                }
                mergedActive = false
                mountStandalone()
              }
            } catch (error) {
              mergedActive = false
              console.warn('[skill-slim] merged slot callback failed', error)
              return function () {}
            }
          })
        } catch (error) {
          console.warn('[skill-slim] merged slot subscription failed', error)
        }

        var mergedDeclared = mergedActive
        if (!mergedDeclared && typeof ctx.slots.spec === 'function') {
          try { mergedDeclared = Boolean(ctx.slots.spec(SLOT_SLIM_TABS)) } catch (_) { mergedDeclared = false }
        }
        if (!mergedDeclared) mountStandalone()

        if (typeof ctx.effect === 'function') ctx.effect(function () {
          return function () {
            stopped = true
            if (typeof mergeDisposer === 'function') {
              try { mergeDisposer() } catch (_) {}
            }
            mergeDisposer = null
            disposeStandalone()
          }
        })
      },
    }
  }

  /* 只读纯函数测试钩子：仅当测试沙箱显式置 window.__SKILL_SLIM_TESTING__ === true 时才挂载；
     默认真实浏览器与 DSH 宿主中 window.__skillSlimTestExports 恒为 undefined（零全局污染）。 */
  if (typeof window !== 'undefined' && window.__SKILL_SLIM_TESTING__ === true) {
    try {
      var frozenTheme = Object.freeze({ light: Object.freeze(Object.assign({}, THEME_VARS.light)), dark: Object.freeze(Object.assign({}, THEME_VARS.dark)) })
      var frozenSorts = Object.freeze(SORT_OPTIONS.map(function (item) { return Object.freeze(Object.assign({}, item)) }))
      window.__skillSlimTestExports = Object.freeze({
        THEME_VARS: frozenTheme,
        STYLE_TEXT: STYLE_TEXT,
        SORT_OPTIONS: frozenSorts,
        normalizeSort: normalizeSort,
        normalizeScanMode: normalizeScanMode,
        buildEmbeddedTopActionsDescriptor: buildEmbeddedTopActionsDescriptor,
        classifyHttpFailure: classifyHttpFailure,
        errorTitle: errorTitle,
        errorHint: errorHint,
        isSafeUnchangedWriteError: isSafeUnchangedWriteError,
        filterSkills: filterSkills,
        sortSkills: sortSkills,
        computeSelectionDelta: computeSelectionDelta,
        visibleFiltersForCounts: visibleFiltersForCounts,
        normalizeDiagnostics: normalizeDiagnostics,
        hasDiagnostics: hasDiagnostics,
        hasDiagnosticAnomalies: hasDiagnosticAnomalies,
        overlapGroupsForSkill: overlapGroupsForSkill,
        shadowChainsForSkill: shadowChainsForSkill,
        truncationRiskForSkill: truncationRiskForSkill,
        overlapGroupById: overlapGroupById,
        focusSkillIdsForGroup: focusSkillIdsForGroup,
        normalizeUsage: normalizeUsage,
        usageForSkill: usageForSkill,
        usageBarState: usageBarState,
        buildExpectedHashes: buildExpectedHashes,
        isProtectable: isProtectable,
        isHibernatedFailed: isHibernatedFailed,
        userInvocableHint: userInvocableHint,
        evidenceItems: evidenceItems,
        ruleKindText: ruleKindText,
        usageCoverageNote: usageCoverageNote,
        installResultMessage: installResultMessage,
        FILTERS: Object.freeze(FILTERS.map(function (item) { return Object.freeze(Object.assign({}, item)) })),
        LOADING_FLAP_STAGES: Object.freeze(LOADING_FLAP_STAGES.slice()),
        buildFlapCells: buildFlapCells,
        officialBadgeLabel: officialBadgeLabel,
        fallbackTriggerScenario: fallbackTriggerScenario,
        GITHUB_STARS_STORAGE_KEY: GITHUB_STARS_STORAGE_KEY,
        GITHUB_STARS_TTL_MS: GITHUB_STARS_TTL_MS,
        GITHUB_STARS_DELAY_MS: GITHUB_STARS_DELAY_MS,
        isValidStarCount: isValidStarCount,
        formatStarCount: formatStarCount,
        formatExactStarCount: formatExactStarCount,
        readGithubStarsCache: readGithubStarsCache,
        writeGithubStarsCache: writeGithubStarsCache,
      })
    } catch (_) {}
  }

  if (typeof window !== 'undefined' && window.__ModuleLoader__ && typeof window.__ModuleLoader__.load === 'function') {
    window.__ModuleLoader__.load({ id: 'dsh-skill-slim', factory: function (require) { return createPanelPlugin(require('react')) } })
  }
})()
