(function () {
  'use strict'

  var PANEL_ID = 'skill-slim'
  var STYLE_MARKER = 'data-skill-slim-style'
  var API_BASE = 'api/skill-slim/'
  var SLOT_PANEL_LIST = 'sidebar.panellist'
  var SLOT_MAIN = 'main'
  var SLOT_SLIM_TABS = 'plugin-slim.tabs'
  var HIDE_SISTER_KEY = 'dsh-skill-slim:hide-sister-tab'
  var REGISTRY_RETRY_MS = 2200

  var FILTERS = [
    { id: 'all', label: '全部' },
    { id: 'resident', label: '常驻可休眠' },
    { id: 'hibernated', label: '已常驻休眠' },
    { id: 'readonly', label: '只读（插件/内置）' },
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
    ':root[data-theme="dark"] .ss-root,:root.dark .ss-root,.ss-root[data-theme="dark"],:root[data-theme="dark"] .ss-drawerhost,:root.dark .ss-drawerhost,.ss-drawerhost[data-theme="dark"]{' + themeVarsText('dark') + '}',
    '@media(prefers-color-scheme:dark){:root:not([data-theme="light"]):not(.light) .ss-root,:root:not([data-theme="light"]):not(.light) .ss-drawerhost{' + themeVarsText('dark') + '}}',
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
    '',
  ].join('\n')

  function ensureStyle() {
    if (typeof document === 'undefined' || !document.head) return
    if (document.querySelector('style[' + STYLE_MARKER + ']') !== null) return
    var style = document.createElement('style')
    style.setAttribute(STYLE_MARKER, '')
    style.textContent = STYLE_TEXT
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
    return readableError(error) + '；本次操作结果待确认，请点击「重新体检」核对最新状态。'
  }

  function normalizeSort(value) {
    for (var index = 0; index < SORT_OPTIONS.length; index += 1) {
      if (SORT_OPTIONS[index].id === value) return value
    }
    return 'resident'
  }

  function visibleFiltersForCounts(counts, activeFilter) {
    var current = counts || {}
    return FILTERS.filter(function (item) {
      if (item.id === 'truncated') return number(current.truncated) > 0 || activeFilter === 'truncated'
      if (item.id === 'shadowed') return number(current.shadowed) > 0 || activeFilter === 'shadowed'
      if (item.id === 'overlap') return number(current.overlap) > 0 || activeFilter === 'overlap'
      return true
    })
  }

  function filterSkills(skills, options) {
    var list = Array.isArray(skills) ? skills : []
    var opts = options || {}
    var filter = opts.filter || 'all'
    var source = opts.source || 'all'
    var needle = String(opts.query || '').trim().toLocaleLowerCase()
    return list.filter(function (skill) {
      var footprint = skill.footprint || {}
      var filterMatch = filter === 'all'
        || (filter === 'truncated' ? skill.shadowed !== true && footprint.descriptionTruncated === true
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

  function sortSkills(skills, sortKey) {
    var list = (Array.isArray(skills) ? skills : []).slice()
    var key = normalizeSort(sortKey)
    if (key === 'body') {
      return list.sort(function (left, right) {
        return number(right.footprint && right.footprint.bodyTokens) - number(left.footprint && left.footprint.bodyTokens)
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

    function glyph(name, size) {
      var paths = []
      if (name === 'refresh') paths = [h('path', { key: 'a', d: 'M19 12a7 7 0 1 1-2.05-4.95' }), h('path', { key: 'b', d: 'M19 4v5h-5' })]
      else if (name === 'undo') paths = [h('path', { key: 'a', d: 'M9 7 4 12l5 5' }), h('path', { key: 'b', d: 'M5 12h8a6 6 0 0 1 6 6v1' })]
      else if (name === 'search') paths = [h('circle', { key: 'a', cx: 10.5, cy: 10.5, r: 6.5 }), h('path', { key: 'b', d: 'm16 16 4 4' })]
      else if (name === 'check') paths = [h('path', { key: 'a', d: 'm5 12 4 4L19 6' })]
      else if (name === 'spark') paths = [h('path', { key: 'a', d: 'm12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z' })]
      else if (name === 'lock') paths = [h('rect', { key: 'a', x: 5, y: 10, width: 14, height: 10, rx: 2 }), h('path', { key: 'b', d: 'M8 10V7a4 4 0 0 1 8 0v3' })]
      else if (name === 'close') paths = [h('path', { key: 'a', d: 'M6 6l12 12M18 6 6 18' })]
      else if (name === 'copy') paths = [h('rect', { key: 'a', x: 9, y: 9, width: 11, height: 11, rx: 2 }), h('path', { key: 'b', d: 'M5 15V5a2 2 0 0 1 2-2h8' })]
      return h('svg', { className: 'ss-icon', width: size || 15, height: size || 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' }, paths)
    }

    function statusLabel(skill) {
      if (skill.status === 'hibernated') return '已休眠 · 可 /' + skill.name + ' 调用'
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
      var snapshot = report && report.latestSnapshot
      var summary = (report && report.summary) || {}
      var actions = h('div', { className: 'ss-headactions' },
        h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: props.onUndo, disabled: props.loading || Boolean(props.busy) || !snapshot, title: snapshot ? '撤销：' + (snapshot.summary || '最近一次修改') : '当前没有可撤销的快照' }, glyph('undo', 14), props.busy === 'undo' ? '撤销中…' : '撤销'),
        h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: props.onRefresh, disabled: props.loading || Boolean(props.busy) }, glyph('refresh', 14), props.loading ? '体检中…' : '重新体检'))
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
            h('div', { className: 'ss-titleline' }, h('h1', null, '轻装 · 技能'), h('span', { className: 'ss-zerobadge' }, '0 Agent 工具 · 不读会话')),
            h('p', { className: 'ss-subtitle' }, '双体积静态体检 · 本地技能免重启常驻休眠'))),
        actions)
    }

    function LoadingHero() {
      return h('section', { className: 'ss-hero', 'aria-label': '正在体检', 'aria-busy': 'true' },
        h('div', { className: 'ss-herobody' },
          h('div', { className: 'ss-eyebrow' }, glyph('spark', 14), '正在静态读取技能目录'),
          h('div', { className: 'ss-skeleton ss-skeleton-title' }, '正在生成体检结论'),
          h('div', { className: 'ss-stats' }, h('div', { className: 'ss-skeleton ss-skeleton-stat' }), h('div', { className: 'ss-skeleton ss-skeleton-stat' }), h('div', { className: 'ss-skeleton ss-skeleton-stat' })),
          h('div', { className: 'ss-loadingnote' }, '只读取技能元数据与文件体积，不读取会话正文，不调用模型。')))
    }

    function Hero(props) {
      var report = props.report
      var summary = report.summary || {}
      var conclusion = '当前共有 ' + formatNumber(summary.activeResidentSkills) + ' 个技能常驻在每轮技能目录中，共占约 ' + formatTokens(summary.totalCatalogTokens) + '；另有 ' + formatNumber(summary.hibernatedSkills) + ' 个本地技能已常驻休眠（省下 ' + formatTokens(summary.savedResidentTokens) + '），仍可随时输入 /技能名 手动唤起。'
      var diagSummary = (props.diagnostics && props.diagnostics.summary) || {}
      var quick = []
      if (number(summary.truncatedDescriptions) > 0) {
        var lostCount = number(diagSummary.triggerLostCount)
        quick.push({ id: 'truncated', tab: lostCount > 0 ? 'budget' : '', text: formatNumber(summary.truncatedDescriptions) + ' 个简介超 500 字' + (lostCount > 0 ? '（含 ' + formatNumber(lostCount) + ' 个丢失触发词）' : '被截断') })
      }
      if (number(summary.shadowedSkills) > 0) quick.push({ id: 'shadowed', tab: number(diagSummary.shadowChainCount) > 0 ? 'shadow' : '', text: formatNumber(summary.shadowedSkills) + ' 个同名技能被遮蔽' })
      if (number(diagSummary.overlapGroupCount) > 0) quick.push({ id: 'overlap', tab: 'overlap', text: formatNumber(diagSummary.overlapGroupCount) + ' 组描述重合' })
      return h('section', { className: 'ss-hero', 'aria-labelledby': 'ss-conclusion' },
        h('div', { className: 'ss-herobody' },
          h('div', { className: 'ss-eyebrow' }, glyph('spark', 14), '本次静态体检结论'),
          h('p', { className: 'ss-conclusion', id: 'ss-conclusion' }, conclusion),
          h('p', { className: 'ss-heronote' }, '常驻体积只统计技能目录行与框架；按需正文平时不进入上下文。所有数字均为字符特征估算，不是模型计费账单。'),
          h('div', { className: 'ss-stats' },
            h('div', { className: 'ss-stat' }, h('div', { className: 'ss-statlabel' }, '每轮常驻目录开销'), h('div', { className: 'ss-statvalue' }, '~' + formatNumber(summary.totalCatalogTokens), ' ', h('small', null, 'tokens')), h('div', { className: 'ss-statnote' }, formatNumber(summary.totalResidentChars) + ' 字符 · 含 <available_skills> 框架 ' + formatTokens(summary.catalogWrapperTokens) + '；仅可模型调用且未遮蔽的技能计入')),
            h('div', { className: 'ss-stat' }, h('div', { className: 'ss-statlabel' }, '按需正文与附带资源'), h('div', { className: 'ss-statvalue' }, '~' + formatNumber(summary.totalBodyTokens), ' ', h('small', null, 'tokens')), h('div', { className: 'ss-statnote' }, formatBytes(summary.totalOnDemandBytes) + ' · 平时不占上下文，模型调用或 /技能名 触发时才加载')),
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
          })) : null)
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
      var badges = Array.isArray(skill.badges) ? skill.badges.slice(0, 4) : []
      var warnBadges = []
      if (Array.isArray(skill.overlapGroupIds) && skill.overlapGroupIds.length > 0) warnBadges.push({ cls: 'ss-warnbadge-overlap', text: '描述重合 ' + skill.overlapGroupIds.length + ' 组' })
      if (skill.triggerLostByTruncation === true) warnBadges.push({ cls: 'ss-warnbadge-trigger', text: '截断丢失触发词' })
      return h('article', { className: 'ss-skill', key: skill.id },
        h('div', { className: 'ss-skillmain' },
          manageable ? h('label', { className: 'ss-check' }, h('input', { type: 'checkbox', checked: props.selected === true, onChange: function () { props.onSelect(skill.id) }, 'aria-label': '选择 ' + skill.name + ' 进行批量操作', disabled: Boolean(props.busy) })) : null,
          h('div', { className: 'ss-skillbody' },
            h('div', { className: 'ss-topline' },
              h('button', { type: 'button', className: 'ss-name', onClick: function () { props.onOpenDetail(skill.id) }, 'aria-label': '查看 ' + skill.name + ' 详情' }, skill.name),
              h('span', { className: 'ss-sourcebadge' }, skill.sourceLabel || skill.source),
              h('span', { className: 'ss-status ss-status-' + skill.status }, statusLabel(skill))),
            h('p', { className: 'ss-purpose' }, skill.purpose || skill.catalogDescription || '这个技能没有填写用途摘要。'),
            badges.length ? h('div', { className: 'ss-badges' }, badges.map(function (badge, index) { return h('span', { className: 'ss-badge', key: index }, badge) })) : null,
            warnBadges.length ? h('div', { className: 'ss-badges' }, warnBadges.map(function (item, index) { return h('span', { className: 'ss-warnbadge ' + item.cls, key: 'w' + index }, item.text) })) : null,
            h('div', { className: 'ss-footprints' },
              h('div', { className: 'ss-footprint' },
                h('div', { className: 'ss-footprinthead' }, h('span', null, hibernated ? '恢复后的每轮常驻' : '每轮常驻'), h('strong', null, formatTokens(skill.status === 'shadowed' ? 0 : resident))),
                h('div', { className: 'ss-meter' }, h('span', { style: { width: (skill.status === 'shadowed' ? 0 : resident / maximum * 100) + '%' } })),
                h('div', { className: 'ss-footprintnote' }, hibernated ? '当前严格为 0；仍可 /' + skill.name + ' 手动调用' : skill.status === 'shadowed' ? '被 ' + (skill.shadowedBy || '高优先级同名技能') + ' 遮蔽' : formatNumber(footprint.residentChars) + ' 字符目录行')),
              h('div', { className: 'ss-footprint' },
                h('div', { className: 'ss-footprinthead' }, h('span', null, '按需正文'), h('strong', null, footprint.bodyMeasured === false ? '未测得' : formatTokens(body))),
                h('div', { className: 'ss-meter ss-meter-onDemand' }, h('span', { style: { width: (footprint.bodyMeasured === false ? 0 : body / maximum * 100) + '%' } })),
                h('div', { className: 'ss-footprintnote' }, '附带 ' + formatNumber(footprint.extraFileCount) + ' 个文件 / ' + formatBytes(footprint.extraBytes) + ' · 总计 ' + formatBytes(footprint.totalOnDemandBytes)))),
            hints.length ? h('ul', { className: 'ss-triggers' }, hints.map(function (hint, index) { return h('li', { key: index }, hint) })) : null),
          h('div', { className: 'ss-skillactions' },
            manageable ? h('button', { type: 'button', className: 'ss-btn' + (hibernated ? ' ss-btn-primary' : ''), onClick: function () { props.onToggle(skill) }, disabled: Boolean(props.busy), 'aria-label': (hibernated ? '恢复常驻 ' : '常驻休眠 ') + skill.name }, busyThis ? '写入中…' : hibernated ? '恢复常驻' : '常驻休眠') : null,
            manageable && !hibernated ? h('span', { className: 'ss-manualnote' }, '仍可 /' + skill.name + ' 手动调用') : null,
            skill.canToggle !== true && skill.sourceGroup === 'plugin' && props.canManagePlugin ? h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { props.onManagePlugin(skill) }, disabled: Boolean(props.busy) }, '去插件管理停用') : null,
            skill.canToggle !== true && (skill.sourceGroup !== 'plugin' || !props.canManagePlugin) ? h('span', { className: 'ss-manualnote' }, glyph('lock', 13), ' 已锁定防误改') : null,
            h('button', { type: 'button', className: 'ss-btn ss-btn-quiet ss-btn-small', onClick: function () { props.onOpenDetail(skill.id) } }, '详情'))))
    }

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
        return h('section', { className: 'ss-diag', 'aria-label': '深度诊断总览' }, head,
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
                  member.canToggle === true && member.status === 'resident' ? h('button', { type: 'button', className: 'ss-btn ss-btn-small', disabled: Boolean(props.busy), onClick: function () { props.onToggleMember(member) } }, '常驻休眠') : null)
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

      return h('section', { className: 'ss-diag', 'aria-label': '深度诊断' }, head,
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
            h('section', { className: 'ss-drawersection' }, h('h3', null, '完整 description（含 500 字截断点）'), DescriptionDetail(skill)),
            skill.whenToUse || hints.length ? h('section', { className: 'ss-drawersection' },
              h('h3', null, '何时使用与触发提示'),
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
                h('dt', null, '优先级 rank'), h('dd', null, String(number(skill.rank))),
                h('dt', null, '文件 SHA-256'), h('dd', null, skill.fileSha256 || '不可用（只读或虚拟技能）'),
                skill.shadowed ? h(React.Fragment, null, h('dt', null, '遮蔽来源'), h('dd', null, skill.shadowedBy || '更高优先级的同名技能')) : null))),
          h('div', { className: 'ss-drawerfoot' },
            manageable ? h('button', { type: 'button', className: 'ss-btn ss-btn-primary', onClick: function () { props.onToggle(skill) }, disabled: Boolean(props.busy) }, hibernated ? '恢复常驻' : '常驻休眠') : null,
            manageable && !hibernated ? h('span', { className: 'ss-manualnote', style: { alignSelf: 'center' } }, '休眠后仍可 /' + skill.name + ' 唤起') : null,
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
      return h('section', { className: 'ss-pluginpromo', role: 'note', 'aria-labelledby': 'ss-promo-title', ref: props.promoRef, tabIndex: -1 },
        h('div', { className: 'ss-promoicon' }, renderPromoIcon(React, 18)),
        h('div', { className: 'ss-promobody' },
          h('p', { className: 'ss-promotitle', id: 'ss-promo-title' }, installed ? '已检测到旧版「轻装 · 插件（dsh-plugin-slim）」' : '想同时管理插件与 Agent 工具开销？搭配「轻装 · 插件（dsh-plugin-slim）」'),
          h('p', { className: 'ss-promotext' }, installed ? '升级到新版后，轻装 · 插件与轻装 · 技能会自动合并进同一个「轻装」顶栏，无需手动配置。' : '当前面板负责 Skill 双体积与常驻休眠；轻装 · 插件负责盘点插件与 Agent 工具常驻开销、一键休眠吃灰插件，安装后自动合并进同一个「轻装」顶栏。'),
          !installed ? h(React.Fragment, null,
            h('code', { className: 'ss-promocommand', tabIndex: 0 }, command),
            h('div', { className: 'ss-promoactions' },
              h('button', { type: 'button', className: 'ss-btn ss-btn-promo ss-btn-small', onClick: function () { props.onCopy(command) } }, glyph('copy', 13), '复制安装命令'),
              canOpenList ? h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { try { navigation.openList() } catch (_) {} } }, '打开 DSH 插件页') : null,
              h('button', { type: 'button', className: 'ss-btn ss-btn-quiet ss-btn-small', onClick: props.onHide }, '不再提示'),
              props.copyStatus ? h('span', { className: 'ss-copystatus', role: 'status' }, props.copyStatus) : null),
            h('p', { className: 'ss-promonote' }, '轻装只复制命令，不会替你执行安装，也不会联网。')) : null,
          installed ? h('div', { className: 'ss-promoactions' },
            canSelect ? h('button', { type: 'button', className: 'ss-btn ss-btn-promo ss-btn-small', onClick: function () { try { layout.selectPanel('plugin-slim') } catch (_) {} } }, '打开轻装 · 插件') : null,
            h('button', { type: 'button', className: 'ss-btn ss-btn-quiet ss-btn-small', onClick: props.onHide }, '不再提示')) : null))
    }

    function Footer(props) {
      return h('footer', { className: 'ss-footer' },
        h('p', null, '只做静态双体积与用途分析，不读取会话正文，不伪造使用次数。休眠只改写 SKILL.md 的 disable-model-invocation；写前快照、冲突保护，支持撤销。tokens 为估算值。'),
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
      var loadingState = useState(true), loading = loadingState[0], setLoading = loadingState[1]
      var loadErrorState = useState(null), loadError = loadErrorState[0], setLoadError = loadErrorState[1]
      var actionErrorState = useState(null), actionError = actionErrorState[0], setActionError = actionErrorState[1]
      var busyState = useState(''), busy = busyState[0], setBusy = busyState[1]
      var feedbackState = useState(null), feedback = feedbackState[0], setFeedback = feedbackState[1]
      var filterState = useState('all'), filter = filterState[0], setFilter = filterState[1]
      var sourceState = useState('all'), source = sourceState[0], setSource = sourceState[1]
      var sortState = useState('resident'), sortKey = sortState[0], setSortKey = sortState[1]
      var queryState = useState(''), query = queryState[0], setQuery = queryState[1]
      var selectedState = useState({}), selected = selectedState[0], setSelected = selectedState[1]
      var confirmState = useState(''), batchConfirm = confirmState[0], setBatchConfirm = confirmState[1]
      var promoVisibleState = useState(function () {
        try { return localStorage.getItem(HIDE_SISTER_KEY) !== '1' } catch (_) { return true }
      }), promoVisible = promoVisibleState[0], setPromoVisible = promoVisibleState[1]
      var copyState = useState(''), copyStatus = copyState[0], setCopyStatus = copyState[1]
      var drawerState = useState(''), drawerId = drawerState[0], setDrawerId = drawerState[1]
      var diagOpenState = useState(false), diagOpen = diagOpenState[0], setDiagOpen = diagOpenState[1]
      var diagTabState = useState('overlap'), diagTab = diagTabState[0], setDiagTab = diagTabState[1]
      var focusGroupState = useState(''), focusGroupId = focusGroupState[0], setFocusGroupId = focusGroupState[1]
      var alive = useRef(true), requestSerial = useRef(0), feedbackRef = useRef(null), errorRef = useRef(null)
      var retryTimer = useRef(null), registryRetried = useRef(false), drawerCloseRef = useRef(null), drawerRef = useRef(null), drawerTriggerRef = useRef(null)
      var reportRef = useRef(null), busyRef = useRef(''), promoRef = useRef(null), promoTimerRef = useRef(null)
      var lastHostRevisionRef = useRef(hostRevision), lastSyncScanTokenRef = useRef(syncScanToken)
      var sameTurnScanSourceRef = useRef(''), sameTurnScanTimerRef = useRef(null)
      var setTopActionsRef = useRef(null), topActionsSetterRef = useRef(null), topActionsSignatureRef = useRef('')
      var hostRefreshRef = useRef(null), undoRef = useRef(null), requestHostRefreshRef = useRef(null)
      var stableHostRefreshRef = useRef(null), stableUndoRef = useRef(null)
      if (!stableHostRefreshRef.current) stableHostRefreshRef.current = function () { if (typeof hostRefreshRef.current === 'function') hostRefreshRef.current() }
      if (!stableUndoRef.current) stableUndoRef.current = function () { if (typeof undoRef.current === 'function') undoRef.current() }
      reportRef.current = report
      busyRef.current = busy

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
          setReport(data); setLoading(false); setLoadError(null)
          if (!silent) setActionError(null)
          if (!opts.keepSelection) { setSelected({}); setBatchConfirm('') }
          scheduleRegistryRetry(data)
        }).catch(function (error) {
          if (!alive.current || serial !== requestSerial.current) return
          setLoadError(error); setLoading(false)
        })
      }

      useEffect(function () {
        alive.current = true
        loadReport({})
        return function () {
          alive.current = false
          requestSerial.current += 1
          clearRetry()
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

      function operate(kind, payload, busyKey) {
        if (busy) return
        requestSerial.current += 1
        clearRetry()
        setBusy(busyKey); setActionError(null); setFeedback(null); setLoading(false)
        request(kind, { method: 'POST', body: JSON.stringify(payload) }).then(function (data) {
          if (!alive.current) return
          requestSerial.current += 1
          if (data.report) {
            setReport(data.report)
            scheduleRegistryRetry(data.report)
          }
          var message = '操作已完成'
          if (kind === 'toggle' && data.applied) message = data.changed === false ? data.applied.name + ' 本来就是这个状态，无需写入' : data.applied.name + (data.applied.hibernated ? ' 已常驻休眠，仍可 /' + data.applied.name + ' 手动调用' : ' 已恢复每轮常驻')
          else if (kind === 'batch-toggle') message = (payload.hibernated ? '已批量常驻休眠 ' : '已批量恢复常驻 ') + formatNumber(data.changedCount) + ' 个技能'
          else if (kind === 'undo') message = '已撤销最近一次修改，还原 ' + formatNumber(data.restoredCount) + ' 个技能文件'
          setFeedback({ message: message, hint: data.hotReloadHint || '', snapshotId: kind === 'undo' ? null : data.snapshotId || null })
          setSelected({}); setBatchConfirm(''); setBusy(''); setLoadError(null)
        }).catch(function (error) {
          if (!alive.current) return
          requestSerial.current += 1
          setActionError(error); setBusy('')
        })
      }

      function toggleSkill(skill) {
        operate('toggle', { id: skill.id, hibernated: skill.status !== 'hibernated', expectedSha256: skill.fileSha256 }, 'toggle:' + skill.id)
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
      var counts = useMemo(function () {
        return {
          all: skills.length,
          resident: skills.filter(function (skill) { return skill.status === 'resident' }).length,
          hibernated: skills.filter(function (skill) { return skill.status === 'hibernated' }).length,
          readonly: skills.filter(function (skill) { return skill.status === 'readonly' }).length,
          truncated: skills.filter(function (skill) { return skill.shadowed !== true && skill.footprint && skill.footprint.descriptionTruncated === true }).length,
          shadowed: skills.filter(function (skill) { return skill.status === 'shadowed' }).length,
          overlap: skills.filter(function (skill) { return Array.isArray(skill.overlapGroupIds) && skill.overlapGroupIds.length > 0 }).length,
        }
      }, [skills])
      var filters = useMemo(function () { return visibleFiltersForCounts(counts, filter) }, [counts, filter])
      var visible = useMemo(function () {
        return sortSkills(filterSkills(skills, { filter: filter, source: source, query: query, focusIds: focusIds }), sortKey)
      }, [skills, filter, source, query, sortKey, focusIds])
      var chosen = useMemo(function () {
        return skills.filter(function (skill) { return selected[skill.id] === true && skill.canToggle === true && (skill.status === 'resident' || skill.status === 'hibernated') })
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
        var next = Object.assign({}, selected)
        next[id] = next[id] !== true
        setSelected(next); setBatchConfirm('')
      }

      function runBatch() {
        operate('batch-toggle', { ids: confirmTargets.map(function (skill) { return skill.id }), hibernated: batchConfirm === 'hibernate' }, 'batch')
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
        if (row && row.canToggle === true) toggleSkill(row)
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
            loadError && report ? h('div', { className: 'ss-banner ss-banner-error', role: 'alert' },
              h('div', { className: 'ss-banner-body' }, h('div', { className: 'ss-banner-title' }, '重新体检失败'), h('div', { className: 'ss-banner-hint' }, readableError(loadError))),
              h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: refresh, disabled: loading || Boolean(busy) }, '重试')) : null,
            actionError ? ErrorBanner({ error: actionError, loading: loading, busy: busy, onRefresh: refresh, onClose: function () { setActionError(null) }, bannerRef: errorRef }) : null,
            feedback ? h('div', { className: 'ss-banner ss-banner-success', role: 'status', ref: feedbackRef, tabIndex: -1 },
              glyph('check', 17),
              h('div', { className: 'ss-banner-body' }, h('div', { className: 'ss-banner-title' }, feedback.message), feedback.hint ? h('div', { className: 'ss-banner-hint' }, feedback.hint) : null),
              feedback.snapshotId ? h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { undo(feedback.snapshotId) }, disabled: Boolean(busy) }, '撤销') : null,
              h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { setFeedback(null) }, 'aria-label': '关闭操作成功提示' }, '关闭')) : null,
            loading && !report ? LoadingHero() : null,
            initialFailure ? h('section', { className: 'ss-hero' }, h('div', { className: 'ss-herobody' },
              h('div', { className: 'ss-eyebrow' }, '暂时无法完成体检'),
              h('p', { className: 'ss-conclusion' }, '没有拿到技能报告，也未修改任何文件。'),
              h('p', { className: 'ss-heronote' }, readableError(loadError)),
              h('div', { className: 'ss-sisteractions', style: { marginTop: '12px' } }, h('button', { type: 'button', className: 'ss-btn ss-btn-primary', onClick: refresh }, '重新体检')))) : null,
            report ? h(React.Fragment, null,
              Hero({ report: report, diagnostics: diagnostics, onQuickFilter: quickFilter, onOpenDiag: openDiag }),
              hasDiagnostics(diagnostics) ? DiagPanel({
                diagnostics: diagnostics, open: diagOpen, tab: diagTab, busy: busy, focusGroupId: focusGroupId,
                onToggle: function () { setDiagOpen(!diagOpen) },
                onSelectTab: function (id) { setDiagTab(id) },
                onOpenDetail: openDetail,
                onToggleMember: toggleDiagMember,
                onFocusGroup: focusGroupById,
                onClearFocus: clearFocus,
              }) : null,
              !embedded && promoVisible ? PluginPromoCard({
                report: report, copyStatus: copyStatus, promoRef: promoRef,
                onCopy: function (text) { copyText(text, '安装命令') }, onHide: hidePromo,
              }) : null,
              Array.isArray(report.warnings) && report.warnings.length ? h('details', { className: 'ss-banner' },
                h('summary', null, '体检附带 ' + report.warnings.length + ' 条说明'),
                h('div', { className: 'ss-banner-body' }, h('ul', { className: 'ss-headings' }, report.warnings.map(function (warning, index) { return h('li', { key: index }, String(warning)) })))) : null,
              h('section', { className: 'ss-toolbar', 'aria-label': '技能清单工具条' },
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
                  h('div', { className: 'ss-confirmactions' },
                    h('button', { type: 'button', className: 'ss-btn ss-btn-primary ss-btn-small', onClick: runBatch, disabled: Boolean(busy) || confirmTargets.length === 0 }, busy === 'batch' ? '写入中…' : '确认执行'),
                    h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { setBatchConfirm('') }, disabled: Boolean(busy) }, '取消'))) : null) : null,
              h('div', { className: 'ss-skills', id: 'ss-tabpanel', role: 'tabpanel', 'aria-labelledby': 'ss-tab-' + filter }, visible.length ? visible.map(function (skill) {
                return SkillCard({ skill: skill, selected: selected[skill.id] === true, busy: busy, canManagePlugin: canManagePlugin, onSelect: selectSkill, onToggle: toggleSkill, onManagePlugin: managePlugin, onOpenDetail: openDetail })
              }) : h('div', { className: 'ss-empty' }, h('strong', null, query.trim() ? '没有找到匹配的技能' : '「' + activeFilter.label + '」分类现在是空的'), query.trim() ? '可清空搜索或切换来源、状态筛选。' : '切到「全部」查看其他技能。')),
              Footer({ promoVisible: promoVisible, embedded: embedded, onShowPromo: showPromo })) : null)))

      /* 协议 v1.1：把最新闭包转发给稳定函数，避免宿主顶栏按钮拿到过期闭包。 */
      hostRefreshRef.current = hostRefresh
      undoRef.current = function () { undo(null) }
      requestHostRefreshRef.current = requestHostRefresh
      setTopActionsRef.current = setTopActions
      var relayTopActions = Boolean(setTopActions)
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
          })),
          body),
        drawerSkill ? SkillDetailDrawer({
          skill: drawerSkill, busy: busy, canManagePlugin: canManagePlugin, closeRef: drawerCloseRef, drawerRef: drawerRef, copyStatus: copyStatus,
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

  if (typeof window !== 'undefined') {
    /* 只读纯函数测试钩子：不暴露任何写盘或改宿主状态的能力。 */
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
      })
    } catch (_) {}
  }

  if (typeof window !== 'undefined' && window.__ModuleLoader__ && typeof window.__ModuleLoader__.load === 'function') {
    window.__ModuleLoader__.load({ id: 'dsh-skill-slim', factory: function (require) { return createPanelPlugin(require('react')) } })
  }
})()
