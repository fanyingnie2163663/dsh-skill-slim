(function () {
  'use strict'

  var PANEL_ID = 'skill-slim'
  var STYLE_MARKER = 'data-skill-slim-style'
  var API_BASE = 'api/skill-slim/'
  var SLOT_PANEL_LIST = 'sidebar.panellist'
  var SLOT_MAIN = 'main'
  var SLOT_SLIM_TABS = 'plugin-slim.tabs'
  var HIDE_SISTER_KEY = 'dsh-skill-slim:hide-sister-tab'

  var FILTERS = [
    { id: 'all', label: '全部' },
    { id: 'resident', label: '常驻可休眠' },
    { id: 'hibernated', label: '已常驻休眠' },
    { id: 'readonly', label: '只读（插件/内置）' },
    { id: 'truncated', label: '超长截断' },
    { id: 'shadowed', label: '被遮蔽' },
  ]

  var SOURCES = [
    { id: 'all', label: '全部来源' },
    { id: 'workspace', label: '工作区' },
    { id: 'user', label: '用户全局' },
    { id: 'plugin', label: '插件附带' },
    { id: 'builtin', label: '官方内置' },
  ]

  var STYLE_TEXT = `
.ss-root{--ss-f-bg:#f6f8f7;--ss-f-card:#fff;--ss-f-soft:#f0f4f1;--ss-f-text:#1c2923;--ss-f-text2:#5b6b63;--ss-f-text3:#718078;--ss-f-border:#dce4df;--ss-f-accent:#287854;--ss-f-accent2:#1f6244;--ss-f-onaccent:#fff;--ss-f-focus:#3b956d;--ss-f-warn:#945708;--ss-f-warnbg:#fff6e5;--ss-f-warnline:#eed8ae;--ss-f-info:#326c9b;--ss-f-infobg:#eef6fc;--ss-f-success:#23724d;--ss-f-successbg:#edf8f1;--ss-f-danger:#a13f3f;--ss-f-dangerbg:#fff2f1;--ss-f-brandtint:rgba(40,120,84,.12);--ss-bg:var(--bg-primary,var(--dsw-alias-bg-base,var(--ss-f-bg)));--ss-card:var(--bg-secondary,var(--ss-f-card));--ss-soft:var(--bg-tertiary,var(--ss-f-soft));--ss-text:var(--text-primary,var(--dsw-alias-label-primary,var(--ss-f-text)));--ss-text2:var(--text-secondary,var(--dsw-alias-label-secondary,var(--ss-f-text2)));--ss-text3:var(--text-tertiary,var(--dsw-alias-label-tertiary,var(--ss-f-text3)));--ss-border:var(--border-color,var(--dsw-alias-border-l2,var(--ss-f-border)));--ss-accent:var(--accent-color,var(--dsw-alias-state-business-primary,var(--ss-f-accent)));--ss-focus:var(--focus-ring-color,var(--ss-f-focus));display:flex;flex-direction:column;gap:14px;box-sizing:border-box;width:100%;max-width:1180px;min-width:0;min-height:100%;margin:0 auto;padding:24px;color:var(--ss-text);background:var(--ss-bg);font:13px/1.55 var(--font-family,var(--dsw-font-family,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif));container-type:inline-size;container-name:skill-slim;overflow-x:hidden}
:root[data-theme="dark"] .ss-root,:root.dark .ss-root,.ss-root[data-theme="dark"]{--ss-f-bg:#111713;--ss-f-card:#18201b;--ss-f-soft:#202a23;--ss-f-text:#e5ede8;--ss-f-text2:#a8b8ae;--ss-f-text3:#8fa096;--ss-f-border:#344239;--ss-f-accent:#79c9a1;--ss-f-accent2:#9bdcb9;--ss-f-onaccent:#10271b;--ss-f-focus:#8fd7b2;--ss-f-warn:#efbe6a;--ss-f-warnbg:#302719;--ss-f-warnline:#66502a;--ss-f-info:#8abde4;--ss-f-infobg:#1b2a36;--ss-f-success:#8bd2ac;--ss-f-successbg:#1b2d23;--ss-f-danger:#efa3a0;--ss-f-dangerbg:#352220;--ss-f-brandtint:rgba(121,201,161,.14)}
@media(prefers-color-scheme:dark){:root:not([data-theme="light"]):not(.light) .ss-root{--ss-f-bg:#111713;--ss-f-card:#18201b;--ss-f-soft:#202a23;--ss-f-text:#e5ede8;--ss-f-text2:#a8b8ae;--ss-f-text3:#8fa096;--ss-f-border:#344239;--ss-f-accent:#79c9a1;--ss-f-accent2:#9bdcb9;--ss-f-onaccent:#10271b;--ss-f-focus:#8fd7b2;--ss-f-warn:#efbe6a;--ss-f-warnbg:#302719;--ss-f-warnline:#66502a;--ss-f-info:#8abde4;--ss-f-infobg:#1b2a36;--ss-f-success:#8bd2ac;--ss-f-successbg:#1b2d23;--ss-f-danger:#efa3a0;--ss-f-dangerbg:#352220;--ss-f-brandtint:rgba(121,201,161,.14)}}
.ss-root *{box-sizing:border-box}.ss-root button,.ss-root input{font:inherit}.ss-root button{cursor:pointer}.ss-root button:disabled{cursor:not-allowed;opacity:.55}.ss-root button:focus-visible,.ss-root input:focus-visible,.ss-root summary:focus-visible,.ss-root [tabindex]:focus-visible{outline:2px solid var(--ss-focus);outline-offset:2px}.ss-root .ss-icon{display:block;flex:0 0 auto}.ss-root .ss-header{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}.ss-root .ss-brand{display:flex;align-items:flex-start;gap:12px;min-width:0}.ss-root .ss-brandmark{display:grid;place-items:center;width:36px;height:36px;flex:0 0 36px;border-radius:10px;color:var(--ss-f-accent);background:var(--ss-f-brandtint)}.ss-root .ss-titleline{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.ss-root h1{margin:0;font-size:21px;line-height:1.3;letter-spacing:.02em}.ss-root .ss-subtitle{margin:4px 0 0;color:var(--ss-text2);font-size:12px}.ss-root .ss-zerobadge{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;color:var(--ss-f-success);background:var(--ss-f-successbg);font-size:12px;font-weight:650}.ss-root .ss-zerobadge:before{content:"";width:5px;height:5px;border-radius:50%;background:currentColor}.ss-root .ss-headactions{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}.ss-root .ss-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:36px;padding:8px 12px;border:1px solid var(--ss-border);border-radius:9px;color:var(--ss-text);background:var(--ss-card);font-weight:600;line-height:1.35;transition:background .16s ease,border-color .16s ease,transform .16s ease}.ss-root .ss-btn:hover:not(:disabled){background:var(--ss-soft);border-color:var(--ss-f-text3)}.ss-root .ss-btn:active:not(:disabled){transform:translateY(1px)}.ss-root .ss-btn-primary{border-color:var(--ss-accent);color:var(--ss-f-onaccent);background:var(--ss-accent)}.ss-root .ss-btn-primary:hover:not(:disabled){border-color:var(--ss-f-accent2);background:var(--ss-f-accent2)}.ss-root .ss-btn-quiet{border-color:transparent;background:transparent;color:var(--ss-text2)}.ss-root .ss-btn-small{min-height:32px;padding:5px 11px;font-size:12px}.ss-root .ss-sistertabs{display:flex;gap:4px;width:max-content;max-width:100%;padding:4px;border:1px solid var(--ss-border);border-radius:10px;background:var(--ss-soft)}.ss-root .ss-sistertab{min-height:30px;padding:4px 14px;border:0;border-radius:7px;color:var(--ss-text2);background:transparent}.ss-root .ss-sistertab[aria-selected="true"]{color:var(--ss-text);background:var(--ss-card);font-weight:650;box-shadow:0 1px 4px rgba(20,40,28,.08)}.ss-root .ss-hero{overflow:hidden;border:1px solid var(--ss-border);border-radius:16px;background:var(--ss-card);box-shadow:0 8px 26px rgba(24,48,35,.045)}.ss-root .ss-herobody{padding:22px}.ss-root .ss-eyebrow{display:flex;align-items:center;gap:8px;margin-bottom:8px;color:var(--ss-accent);font-size:12px;font-weight:700;letter-spacing:.08em}.ss-root .ss-conclusion{max-width:940px;margin:0;font-size:17px;line-height:1.65;font-weight:650}.ss-root .ss-heronote{margin:8px 0 0;color:var(--ss-text2);font-size:12px}.ss-root .ss-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:18px}.ss-root .ss-stat{min-width:0;padding:13px 15px;border:1px solid var(--ss-border);border-radius:11px;background:var(--ss-soft)}.ss-root .ss-statlabel{color:var(--ss-text2);font-size:12px}.ss-root .ss-statvalue{margin-top:4px;font-size:27px;line-height:1.3;font-weight:720;font-variant-numeric:tabular-nums;letter-spacing:-.02em}.ss-root .ss-statvalue small{font-size:12px;font-weight:550;letter-spacing:0}.ss-root .ss-statnote{margin-top:4px;color:var(--ss-text2);font-size:12px;line-height:1.5;overflow-wrap:anywhere}.ss-root .ss-truncation{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:11px 14px;border-top:1px solid var(--ss-f-warnline);color:var(--ss-f-warn);background:var(--ss-f-warnbg)}.ss-root .ss-truncation span{flex:1;min-width:220px}.ss-root .ss-banner{display:flex;align-items:flex-start;gap:9px;padding:12px 14px;border:1px solid var(--ss-border);border-radius:11px;background:var(--ss-card);color:var(--ss-text2)}.ss-root .ss-banner-success{background:var(--ss-f-successbg)}.ss-root .ss-banner-error{border-color:var(--ss-f-danger);background:var(--ss-f-dangerbg);color:var(--ss-f-danger)}.ss-root .ss-banner-body{flex:1;min-width:0}.ss-root .ss-banner-title{color:var(--ss-text);font-weight:650}.ss-root .ss-banner-error .ss-banner-title{color:var(--ss-f-danger)}.ss-root .ss-banner-hint{margin-top:4px;font-size:12px;overflow-wrap:anywhere}.ss-root .ss-banner-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:9px}.ss-root .ss-banner details{margin-top:6px;font-size:12px}.ss-root .ss-banner summary,.ss-root .ss-details summary{cursor:pointer}.ss-root .ss-banner pre{margin:6px 0 0;white-space:pre-wrap;overflow-wrap:anywhere}.ss-root .ss-listhead{display:flex;align-items:flex-end;justify-content:space-between;gap:12px}.ss-root .ss-sectiontitle{margin:0;font-size:15px}.ss-root .ss-sectionnote{margin:4px 0 0;color:var(--ss-text2);font-size:12px}.ss-root .ss-search{position:relative;flex:0 1 310px;min-width:200px}.ss-root .ss-search .ss-icon{position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--ss-text3);pointer-events:none}.ss-root .ss-search input{width:100%;height:38px;padding:8px 12px 8px 36px;border:1px solid var(--ss-border);border-radius:9px;color:var(--ss-text);background:var(--ss-card)}.ss-root .ss-search input::placeholder{color:var(--ss-text3)}.ss-root .ss-search input:focus{border-color:var(--ss-focus)}.ss-root .ss-tabs{display:flex;gap:5px;flex-wrap:wrap;padding:4px;border:1px solid var(--ss-border);border-radius:11px;background:var(--ss-soft)}.ss-root .ss-tab{min-height:32px;padding:4px 11px;border:0;border-radius:7px;background:transparent;color:var(--ss-text2);font-size:12px}.ss-root .ss-tab:hover{background:var(--ss-card);color:var(--ss-text)}.ss-root .ss-tab[aria-selected="true"]{background:var(--ss-card);color:var(--ss-text);font-weight:650;box-shadow:0 1px 4px rgba(20,40,28,.08)}.ss-root .ss-count{display:inline-block;margin-left:4px;color:var(--ss-text3);font-variant-numeric:tabular-nums}.ss-root .ss-sources{display:flex;gap:7px;flex-wrap:wrap}.ss-root .ss-source{min-height:29px;padding:3px 11px;border:1px solid var(--ss-border);border-radius:999px;color:var(--ss-text2);background:var(--ss-card);font-size:12px}.ss-root .ss-source[aria-pressed="true"]{border-color:var(--ss-accent);color:var(--ss-f-accent);background:var(--ss-f-brandtint);font-weight:650}.ss-root .ss-batch{display:flex;align-items:center;gap:9px;flex-wrap:wrap;padding:11px 13px;border:1px solid var(--ss-border);border-radius:11px;background:var(--ss-card)}.ss-root .ss-batch-label{flex:1;min-width:180px;font-weight:650}.ss-root .ss-confirm{width:100%;padding:12px;border:1px solid var(--ss-f-warnline);border-radius:9px;background:var(--ss-f-warnbg)}.ss-root .ss-confirm p{margin:0 0 7px;color:var(--ss-text2)}.ss-root .ss-confirm strong{color:var(--ss-f-warn)}.ss-root .ss-confirmactions{display:flex;gap:8px;flex-wrap:wrap}.ss-root .ss-skills{display:flex;flex-direction:column;gap:9px}.ss-root .ss-skill{overflow:hidden;border:1px solid var(--ss-border);border-radius:12px;background:var(--ss-card)}.ss-root .ss-skillmain{display:flex;align-items:flex-start;gap:12px;padding:15px 16px}.ss-root .ss-check{padding-top:3px}.ss-root .ss-check input{width:16px;height:16px;margin:0;accent-color:var(--ss-accent)}.ss-root .ss-skillbody{flex:1;min-width:0}.ss-root .ss-topline{display:flex;align-items:center;gap:7px;flex-wrap:wrap}.ss-root .ss-name{margin:0;font-size:15px;font-weight:700;overflow-wrap:anywhere}.ss-root .ss-status,.ss-root .ss-sourcebadge,.ss-root .ss-badge{display:inline-flex;align-items:center;min-height:20px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:620;white-space:nowrap}.ss-root .ss-status-resident{color:var(--ss-f-success);background:var(--ss-f-successbg)}.ss-root .ss-status-hibernated{color:var(--ss-text2);background:var(--ss-soft)}.ss-root .ss-status-readonly{color:var(--ss-f-info);background:var(--ss-f-infobg)}.ss-root .ss-status-shadowed{color:var(--ss-f-warn);background:var(--ss-f-warnbg)}.ss-root .ss-sourcebadge{border:1px solid var(--ss-border);color:var(--ss-text2);background:var(--ss-soft);font-weight:500}.ss-root .ss-purpose{margin:8px 0 0;color:var(--ss-text2);overflow-wrap:anywhere}.ss-root .ss-badges{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}.ss-root .ss-badge{border-radius:6px;color:var(--ss-f-info);background:var(--ss-f-infobg);font-weight:500;white-space:normal}.ss-root .ss-footprints{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:12px}.ss-root .ss-footprint{min-width:0;padding:9px 11px;border-radius:8px;background:var(--ss-soft)}.ss-root .ss-footprinthead{display:flex;justify-content:space-between;gap:8px;color:var(--ss-text2);font-size:12px}.ss-root .ss-footprinthead strong{color:var(--ss-text);font-variant-numeric:tabular-nums;white-space:nowrap}.ss-root .ss-meter{height:5px;margin-top:8px;overflow:hidden;border-radius:99px;background:var(--ss-border)}.ss-root .ss-meter span{display:block;height:100%;border-radius:inherit;background:var(--ss-accent)}.ss-root .ss-meter-onDemand span{background:var(--ss-f-info)}.ss-root .ss-footprintnote{margin-top:5px;color:var(--ss-text2);font-size:11px;overflow-wrap:anywhere}.ss-root .ss-triggers{margin:9px 0 0;padding:0;display:flex;gap:5px 14px;flex-wrap:wrap;list-style:none;color:var(--ss-text2);font-size:12px}.ss-root .ss-triggers li:before{content:"↳";margin-right:4px;color:var(--ss-f-accent)}.ss-root .ss-skillactions{display:flex;flex-direction:column;align-items:stretch;gap:7px;flex:0 0 auto}.ss-root .ss-skillactions .ss-btn{white-space:nowrap}.ss-root .ss-manualnote{color:var(--ss-text3);font-size:11px;text-align:center;max-width:150px}.ss-root .ss-details{border-top:1px solid var(--ss-border);background:var(--ss-soft)}.ss-root .ss-details summary{padding:10px 16px;color:var(--ss-text2);list-style:none}.ss-root .ss-details summary::-webkit-details-marker{display:none}.ss-root .ss-details summary:after{content:"›";float:right;transform:rotate(90deg)}.ss-root .ss-details:not([open]) summary:after{transform:rotate(0)}.ss-root .ss-detailsbody{padding:0 16px 14px;color:var(--ss-text2);font-size:12px}.ss-root .ss-detailsbody h4{margin:12px 0 5px;color:var(--ss-text);font-size:12px}.ss-root .ss-detailsbody p{margin:5px 0;overflow-wrap:anywhere}.ss-root .ss-description{white-space:pre-wrap;overflow-wrap:anywhere;color:var(--ss-text)}.ss-root .ss-cutmark{display:block;margin:8px 0;padding:5px 8px;border-left:2px solid var(--ss-f-warn);color:var(--ss-f-warn);background:var(--ss-f-warnbg);font-weight:650;white-space:normal}.ss-root .ss-path{display:block;margin-top:5px;padding:7px 9px;border-radius:6px;background:var(--ss-card);color:var(--ss-text);font:11px/1.55 var(--font-family-code,ui-monospace,SFMono-Regular,Consolas,monospace);overflow-wrap:anywhere;user-select:text}.ss-root .ss-headings{margin:5px 0;padding-left:20px}.ss-root .ss-readonlynote{padding:8px 10px;border-left:2px solid var(--ss-f-info);color:var(--ss-f-info);background:var(--ss-f-infobg)}.ss-root .ss-empty{padding:32px 16px;border:1px dashed var(--ss-border);border-radius:12px;text-align:center;color:var(--ss-text2);background:var(--ss-card)}.ss-root .ss-empty strong{display:block;margin-bottom:5px;color:var(--ss-text)}.ss-root .ss-footer{padding-top:3px;color:var(--ss-text3);font-size:12px;line-height:1.75}.ss-root .ss-footer p{margin:0}.ss-root .ss-footeractions{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-top:4px}.ss-root .ss-footer .ss-btn{font-size:11px}.ss-root .ss-warninglist{margin:5px 0;padding-left:20px;color:var(--ss-f-warn)}.ss-root .ss-sister{max-width:720px;margin:30px auto;padding:26px;border:1px solid var(--ss-border);border-radius:15px;background:var(--ss-card)}.ss-root .ss-sister h2{margin:12px 0 8px;font-size:19px}.ss-root .ss-sister p{color:var(--ss-text2);overflow-wrap:anywhere}.ss-root .ss-command{display:block;margin:14px 0;padding:12px;border:1px solid var(--ss-border);border-radius:8px;background:var(--ss-soft);color:var(--ss-text);font:12px/1.6 var(--font-family-code,ui-monospace,SFMono-Regular,Consolas,monospace);overflow-wrap:anywhere;user-select:all}.ss-root .ss-sisteractions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.ss-root .ss-copystatus{color:var(--ss-f-success);font-size:12px}.ss-root .ss-skeleton{position:relative;overflow:hidden;background:var(--ss-soft);border-radius:7px;color:transparent!important}.ss-root .ss-skeleton:after{content:"";position:absolute;inset:0;transform:translateX(-100%);background:linear-gradient(90deg,transparent,rgba(255,255,255,.32),transparent);animation:ss-shimmer 1.4s infinite}.ss-root .ss-skeleton-title{width:min(90%,680px);height:52px}.ss-root .ss-skeleton-stat{height:105px}.ss-root .ss-loadingnote{margin-top:16px;color:var(--ss-text2);font-size:12px}@keyframes ss-shimmer{to{transform:translateX(100%)}}
@container skill-slim (max-width: 650px){.ss-root{padding:16px 12px 24px;gap:12px}.ss-root .ss-header{flex-direction:column;gap:12px}.ss-root .ss-headactions{width:100%;justify-content:flex-start}.ss-root .ss-herobody{padding:16px}.ss-root .ss-conclusion{font-size:15px}.ss-root .ss-stats{grid-template-columns:1fr;gap:8px}.ss-root .ss-stat{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;padding:12px}.ss-root .ss-statvalue{grid-row:1/3;grid-column:2;margin:0 0 0 12px;font-size:22px;text-align:right}.ss-root .ss-listhead{align-items:stretch;flex-direction:column}.ss-root .ss-search{flex:auto;min-width:0;width:100%}.ss-root .ss-tabs{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:thin}.ss-root .ss-tab{flex:0 0 auto}.ss-root .ss-skillmain{gap:9px;padding:12px;flex-wrap:wrap}.ss-root .ss-skillbody{flex-basis:calc(100% - 30px)}.ss-root .ss-skillactions{width:100%;flex-direction:row;align-items:center;padding-left:28px}.ss-root .ss-manualnote{text-align:left;max-width:none}.ss-root .ss-footprints{grid-template-columns:1fr}.ss-root .ss-banner{flex-wrap:wrap}.ss-root .ss-sister{margin:10px auto;padding:18px}}
@media(prefers-reduced-motion:reduce){.ss-root *{scroll-behavior:auto!important;animation:none!important;transition:none!important}}
`

  function ensureStyle() {
    if (typeof document === 'undefined' || !document.head) return
    if (document.querySelector('style[' + STYLE_MARKER + ']') !== null) return
    var style = document.createElement('style')
    style.setAttribute(STYLE_MARKER, '')
    style.textContent = STYLE_TEXT
    document.head.appendChild(style)
  }

  function number(value) {
    return typeof value === 'number' && isFinite(value) ? value : 0
  }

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

  function request(path, options) {
    var init = options || {}
    var headers = { Accept: 'application/json' }
    if (init.body) headers['Content-Type'] = 'application/json'
    return fetch(API_BASE + path, {
      method: init.method || 'GET', headers: headers, body: init.body,
      cache: 'no-store', credentials: 'same-origin',
    }).then(function (response) {
      return response.json().catch(function () {
        throw new Error('服务返回了无法识别的内容，请重新体检。')
      }).then(function (data) {
        if (!response.ok || (data && data.ok === false)) {
          var message = data && typeof data.error === 'string' ? data.error : '操作未完成（HTTP ' + response.status + '），请稍后重试。'
          var error = new Error(message)
          if (data) {
            error.code = data.code || ''
            error.detail = typeof data.detail === 'string' ? data.detail : data.detail ? JSON.stringify(data.detail, null, 2) : ''
            error.snapshotId = data.snapshotId || null
            error.failedItems = data.failedItems || data.failures || null
          }
          throw error
        }
        return data
      })
    }, function () {
      throw new Error('无法连接轻装服务，请确认 DSH 正在运行，或稍后重试。')
    })
  }

  function renderBrandIcon(React, size) {
    var h = React.createElement
    return h('svg', {
      className: 'ss-icon', width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
      stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
    },
    h('path', { d: 'M8 18.8C7.8 13 10.6 7 18.5 5.1c1.2-.3 1.8.4 1.6 1.6-1.2 7.9-6.3 11.7-12.1 12.1Z', fill: 'currentColor', fillOpacity: 0.16 }),
    h('path', { d: 'M7.5 19.2c2.6-3.2 5.4-6.3 8.8-9.3' }),
    h('path', { d: 'm3 8 .6 1.8L5.5 10l-1.9.7L3 12.5l-.6-1.8L.5 10l1.9-.2L3 8Z', fill: 'currentColor', strokeWidth: 1.2 }),
    h('path', { d: 'M3.2 15.8h2.6M2.2 18.8h2.6', opacity: 0.6 }))
  }

  function createIcon(React) { return function Icon() { return renderBrandIcon(React, 22) } }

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
      else if (name === 'spark') paths = [h('path', { key: 'a', d: 'm12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z' }), h('path', { key: 'b', d: 'm19 16 .7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7L19 16Z' })]
      else if (name === 'lock') paths = [h('rect', { key: 'a', x: 5, y: 10, width: 14, height: 10, rx: 2 }), h('path', { key: 'b', d: 'M8 10V7a4 4 0 0 1 8 0v3' })]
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

    function Header(report, loading, busy, onRefresh, onUndo) {
      var snapshot = report && report.latestSnapshot
      return h('header', { className: 'ss-header' },
        h('div', { className: 'ss-brand' },
          h('div', { className: 'ss-brandmark' }, renderBrandIcon(React, 23)),
          h('div', null,
            h('div', { className: 'ss-titleline' }, h('h1', null, '轻装 · 技能'), h('span', { className: 'ss-zerobadge' }, '0 Agent 工具 · 不读会话')),
            h('p', { className: 'ss-subtitle' }, '双体积静态体检 · 本地技能免重启常驻休眠'))),
        h('div', { className: 'ss-headactions' },
          h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: onUndo, disabled: loading || Boolean(busy) || !snapshot, title: snapshot ? '撤销：' + (snapshot.summary || '最近一次修改') : '当前没有可撤销的快照' }, glyph('undo', 14), busy === 'undo' ? '撤销中…' : '撤销'),
          h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: onRefresh, disabled: loading || Boolean(busy) }, glyph('refresh', 14), loading ? '体检中…' : '重新体检')))
    }

    function LoadingHero() {
      return h('section', { className: 'ss-hero', 'aria-label': '正在体检', 'aria-busy': 'true' },
        h('div', { className: 'ss-herobody' },
          h('div', { className: 'ss-eyebrow' }, glyph('spark', 14), '正在静态读取技能目录'),
          h('div', { className: 'ss-skeleton ss-skeleton-title' }, '正在生成体检结论'),
          h('div', { className: 'ss-stats' }, h('div', { className: 'ss-skeleton ss-skeleton-stat' }), h('div', { className: 'ss-skeleton ss-skeleton-stat' }), h('div', { className: 'ss-skeleton ss-skeleton-stat' })),
          h('div', { className: 'ss-loadingnote' }, '只读取技能元数据与文件体积，不读取会话正文，不调用模型。')))
    }

    function Hero(report, onShowTruncated) {
      var summary = report.summary || {}
      var conclusion = '当前共有 ' + formatNumber(summary.activeResidentSkills) + ' 个技能常驻在每轮技能目录中，共占约 ' + formatTokens(summary.totalCatalogTokens) + '；另有 ' + formatNumber(summary.hibernatedSkills) + ' 个本地技能已常驻休眠（省下 ' + formatTokens(summary.savedResidentTokens) + '），仍可随时输入 /技能名 手动唤起。'
      return h('section', { className: 'ss-hero', 'aria-labelledby': 'ss-conclusion' },
        h('div', { className: 'ss-herobody' },
          h('div', { className: 'ss-eyebrow' }, glyph('spark', 14), '本次静态体检结论'),
          h('p', { className: 'ss-conclusion', id: 'ss-conclusion' }, conclusion),
          h('p', { className: 'ss-heronote' }, '常驻体积只统计技能目录行与框架；按需正文平时不进入上下文。所有数字均为字符特征估算，不是模型计费账单。'),
          h('div', { className: 'ss-stats' },
            h('div', { className: 'ss-stat' }, h('div', { className: 'ss-statlabel' }, '每轮常驻目录开销'), h('div', { className: 'ss-statvalue' }, '~' + formatNumber(summary.totalCatalogTokens), ' ', h('small', null, 'tokens')), h('div', { className: 'ss-statnote' }, formatNumber(summary.totalResidentChars) + ' 字符 · 含 <available_skills> 框架 ' + formatTokens(summary.catalogWrapperTokens) + '；仅可模型调用且未遮蔽的技能计入')),
            h('div', { className: 'ss-stat' }, h('div', { className: 'ss-statlabel' }, '按需正文与附带资源'), h('div', { className: 'ss-statvalue' }, '~' + formatNumber(summary.totalBodyTokens), ' ', h('small', null, 'tokens')), h('div', { className: 'ss-statnote' }, formatBytes(summary.totalOnDemandBytes) + ' · 平时不占上下文，模型调用或 /技能名 触发时才加载')),
            h('div', { className: 'ss-stat' }, h('div', { className: 'ss-statlabel' }, '已常驻休眠 / 可随时省下'), h('div', { className: 'ss-statvalue' }, '~' + formatNumber(summary.savedResidentTokens), ' ', h('small', null, 'tokens 已省')), h('div', { className: 'ss-statnote' }, '可写常驻技能仍有 ' + formatTokens(summary.writableResidentTokens) + ' 可管理空间；休眠不删除技能')))),
        number(summary.truncatedDescriptions) > 0 ? h('div', { className: 'ss-truncation', role: 'note' },
          h('span', null, formatNumber(summary.truncatedDescriptions) + ' 个技能的简介超过 500 字，超出部分不会进入每轮目录。'),
          h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: onShowTruncated }, '查看超长简介')) : null)
    }

    function errorTitle(error) {
      if (error.code === 'SKILL_CONFLICT') return '技能文件刚被外部修改，本次未写入'
      if (error.code === 'UNDO_CONFLICT') return '撤销已停止，避免覆盖外部改动'
      if (error.code === 'READONLY_SKILL') return '这个技能是只读的'
      if (error.code === 'INVALID_FRONTMATTER') return 'SKILL.md 头部配置不合法'
      return '这次操作没有完成'
    }

    function errorHint(error) {
      if (error.code === 'SKILL_CONFLICT') return '文件哈希与体检时不一致。为防止覆盖你的新编辑，本次没有写入；请重新体检后再操作。'
      if (error.code === 'UNDO_CONFLICT') return '快照写入后文件又被外部编辑，不能强制整文件回滚。请保留当前文件并手动检查，或重新体检。'
      if (error.code === 'READONLY_SKILL') return '插件附带、内置、运行时或符号链接技能不能用本地开关切换；请按卡片中的来源指引进插件页管理。'
      if (error.code === 'INVALID_FRONTMATTER') return '文件缺少合法 YAML frontmatter，或改写后的名称、简介校验失败。本次拒绝写入，请检查 SKILL.md 头部。'
      return readableError(error) + '；可点击「重新体检」确认当前状态。'
    }

    function ErrorBanner(error, loading, busy, onRefresh, onClose, bannerRef) {
      return h('div', { className: 'ss-banner ss-banner-error', role: 'alert', ref: bannerRef, tabIndex: -1 },
        h('div', { className: 'ss-banner-body' },
          h('div', { className: 'ss-banner-title' }, errorTitle(error)),
          h('div', { className: 'ss-banner-hint' }, errorHint(error)),
          error.detail ? h('details', null, h('summary', null, '查看技术详情'), h('pre', null, error.detail)) : null,
          error.failedItems ? h('pre', null, JSON.stringify(error.failedItems, null, 2)) : null,
          h('div', { className: 'ss-banner-actions' }, h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: onRefresh, disabled: loading || Boolean(busy) }, glyph('refresh', 14), '重新体检'))),
        h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: onClose }, '知道了'))
    }

    function DescriptionDetail(skill) {
      var description = typeof skill.description === 'string' ? skill.description : ''
      var truncated = skill.footprint && skill.footprint.descriptionTruncated === true
      if (!truncated || description.length <= 500) return h('div', { className: 'ss-description' }, description || '未填写 description。')
      return h('div', { className: 'ss-description' },
        h('span', null, description.slice(0, 500)),
        h('mark', { className: 'ss-cutmark' }, '↑ 前 500 字进入目录；此处之后仅在技能详情中保留，不参与每轮常驻注入 ↓'),
        h('span', null, description.slice(500)))
    }

    function SkillCard(skill, selected, busy, onSelect, onToggle, onManagePlugin) {
      var footprint = skill.footprint || {}
      var structure = skill.structure || {}
      var manageable = skill.canToggle === true && (skill.status === 'resident' || skill.status === 'hibernated')
      var hibernated = skill.status === 'hibernated'
      var busyThis = busy === 'toggle:' + skill.id
      var resident = hibernated ? number(footprint.potentialResidentTokens) : number(footprint.residentTokens)
      var body = number(footprint.bodyTokens)
      var maximum = Math.max(resident, body, 1)
      var headings = Array.isArray(structure.headings) ? structure.headings : []
      var hints = Array.isArray(skill.triggerHints) ? skill.triggerHints.slice(0, 3) : []
      var badges = Array.isArray(skill.badges) ? skill.badges.slice(0, 4) : []
      return h('article', { className: 'ss-skill', key: skill.id },
        h('div', { className: 'ss-skillmain' },
          manageable ? h('label', { className: 'ss-check' }, h('input', { type: 'checkbox', checked: selected === true, onChange: function () { onSelect(skill.id) }, 'aria-label': '选择 ' + skill.name + ' 进行批量操作', disabled: Boolean(busy) })) : null,
          h('div', { className: 'ss-skillbody' },
            h('div', { className: 'ss-topline' }, h('h3', { className: 'ss-name' }, skill.name), h('span', { className: 'ss-sourcebadge' }, skill.sourceLabel || skill.source), h('span', { className: 'ss-status ss-status-' + skill.status }, statusLabel(skill))),
            h('p', { className: 'ss-purpose' }, skill.purpose || skill.catalogDescription || '这个技能没有填写用途摘要。'),
            badges.length ? h('div', { className: 'ss-badges' }, badges.map(function (badge, index) { return h('span', { className: 'ss-badge', key: index }, badge) })) : null,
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
            manageable ? h('button', { type: 'button', className: 'ss-btn' + (hibernated ? ' ss-btn-primary' : ''), onClick: function () { onToggle(skill) }, disabled: Boolean(busy), 'aria-label': (hibernated ? '恢复常驻 ' : '常驻休眠 ') + skill.name }, busyThis ? '写入中…' : hibernated ? '恢复常驻' : '常驻休眠') : null,
            manageable && !hibernated ? h('span', { className: 'ss-manualnote' }, '仍可 /' + skill.name + ' 手动调用') : null,
            skill.status === 'readonly' && skill.sourceGroup === 'plugin' ? h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { onManagePlugin(skill) }, disabled: Boolean(busy) }, '去插件管理停用') : null,
            skill.status === 'readonly' && skill.sourceGroup !== 'plugin' ? h('span', { className: 'ss-manualnote' }, glyph('lock', 13), ' 已锁定防误改') : null)),
        h('details', { className: 'ss-details' },
          h('summary', null, '用途、完整简介与文件详情'),
          h('div', { className: 'ss-detailsbody' },
            h('h4', null, '完整 description'), DescriptionDetail(skill),
            skill.whenToUse ? h(React.Fragment, null, h('h4', null, '何时使用'), h('p', null, skill.whenToUse)) : null,
            headings.length ? h(React.Fragment, null, h('h4', null, 'SKILL.md 章节大纲'), h('ol', { className: 'ss-headings' }, headings.map(function (heading, index) { return h('li', { key: index }, heading) }))) : null,
            h('h4', null, '本地路径'), h('code', { className: 'ss-path', tabIndex: 0 }, skill.path || '无本地文件路径（虚拟或运行时技能）'),
            skill.canToggle !== true ? h(React.Fragment, null, h('h4', null, '为什么只读'), h('p', { className: 'ss-readonlynote' }, readOnlyText(skill), skill.ownerPlugin ? ' 对应插件：' + skill.ownerPlugin : '')) : null,
            h('p', null, '结构：' + (structure.layout || '未知') + ' · 文件哈希：' + (skill.fileSha256 || '不可用')))))
    }

    function SisterTabs(active, onChange) {
      function keyDown(event) {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        onChange(active === 'skills' ? 'sister' : 'skills')
      }
      return h('div', { className: 'ss-sistertabs', role: 'tablist', 'aria-label': '轻装家族面板', onKeyDown: keyDown },
        h('button', { type: 'button', id: 'ss-main-skills', className: 'ss-sistertab', role: 'tab', 'aria-selected': active === 'skills' ? 'true' : 'false', tabIndex: active === 'skills' ? 0 : -1, onClick: function () { onChange('skills') } }, '技能'),
        h('button', { type: 'button', id: 'ss-main-sister', className: 'ss-sistertab', role: 'tab', 'aria-selected': active === 'sister' ? 'true' : 'false', tabIndex: active === 'sister' ? 0 : -1, onClick: function () { onChange('sister') } }, '插件 · 姊妹版'))
    }

    function SisterPage(report, copyStatus, onCopy, onHide) {
      var host = report && report.host || {}
      var sister = host.sisterPlugin || {}
      var installed = sister.installed === true
      var command = sister.installCommand || 'dsh plugin --profile <你的profile名> add dsh-plugin-slim'
      var canOpenList = hostCtx && hostCtx.pluginNavigation && typeof hostCtx.pluginNavigation.openList === 'function'
      var canSelect = hostCtx && hostCtx.layout && typeof hostCtx.layout.selectPanel === 'function'
      return h('section', { className: 'ss-sister', 'aria-labelledby': 'ss-sister-title' },
        h('div', { className: 'ss-brandmark' }, renderBrandIcon(React, 23)),
        h('h2', { id: 'ss-sister-title' }, installed ? '已检测到轻装 · 插件版' : '再补上轻装 · 插件版'),
        installed ? h('p', null, '当前检测到的是尚未支持合并槽位的旧版。升级后，两款轻装会自动合并到同一个侧栏入口与「插件 | 技能」双 Tab，无需手动配置。') : h('p', null, 'dsh-plugin-slim 可盘点 Agent 工具常驻开销，并提供插件休眠管理。它与本工具互补：一个看插件工具，一个看技能双体积。'),
        !installed ? h(React.Fragment, null,
          h('code', { className: 'ss-command', tabIndex: 0 }, command),
          h('div', { className: 'ss-sisteractions' },
            h('button', { type: 'button', className: 'ss-btn ss-btn-primary', onClick: function () { onCopy(command) } }, '复制安装命令'),
            canOpenList ? h('button', { type: 'button', className: 'ss-btn', onClick: function () { hostCtx.pluginNavigation.openList() } }, '打开 DSH 插件页') : null,
            copyStatus ? h('span', { className: 'ss-copystatus', role: 'status' }, copyStatus) : null),
          h('p', null, '轻装只复制命令，不会替你执行安装，也不会联网。')) : null,
        installed && canSelect ? h('button', { type: 'button', className: 'ss-btn ss-btn-primary', onClick: function () { hostCtx.layout.selectPanel('plugin-slim') } }, '打开轻装 · 插件版') : null,
        h('div', { className: 'ss-footeractions' }, h('button', { type: 'button', className: 'ss-btn ss-btn-quiet ss-btn-small', onClick: onHide }, '隐藏此占位标签')))
    }

    function Footer(sisterTabVisible, embedded, onShowSister) {
      return h('footer', { className: 'ss-footer' },
        h('p', null, '只做静态双体积与用途分析，不读取会话正文，不伪造使用次数。休眠只改写 SKILL.md 的 disable-model-invocation；写前快照、冲突保护，支持撤销。tokens 为估算值。'),
        h('div', { className: 'ss-footeractions' },
          h('span', null, '批量写盘共用一个快照，可一次撤销整批操作。'),
          !embedded && !sisterTabVisible ? h('button', { type: 'button', className: 'ss-btn ss-btn-quiet ss-btn-small', onClick: onShowSister }, '重新显示姊妹标签') : null))
    }

    return function Page(ownerProps) {
      var props = ownerProps || {}
      var embedded = props.embedded === true
      var reportState = useState(null), report = reportState[0], setReport = reportState[1]
      var loadingState = useState(true), loading = loadingState[0], setLoading = loadingState[1]
      var loadErrorState = useState(null), loadError = loadErrorState[0], setLoadError = loadErrorState[1]
      var actionErrorState = useState(null), actionError = actionErrorState[0], setActionError = actionErrorState[1]
      var busyState = useState(''), busy = busyState[0], setBusy = busyState[1]
      var feedbackState = useState(null), feedback = feedbackState[0], setFeedback = feedbackState[1]
      var filterState = useState('all'), filter = filterState[0], setFilter = filterState[1]
      var sourceState = useState('all'), source = sourceState[0], setSource = sourceState[1]
      var queryState = useState(''), query = queryState[0], setQuery = queryState[1]
      var selectedState = useState({}), selected = selectedState[0], setSelected = selectedState[1]
      var confirmState = useState(''), batchConfirm = confirmState[0], setBatchConfirm = confirmState[1]
      var topTabState = useState('skills'), topTab = topTabState[0], setTopTab = topTabState[1]
      var sisterVisibleState = useState(function () {
        try { return localStorage.getItem(HIDE_SISTER_KEY) !== '1' } catch (_) { return true }
      }), sisterTabVisible = sisterVisibleState[0], setSisterTabVisible = sisterVisibleState[1]
      var copyState = useState(''), copyStatus = copyState[0], setCopyStatus = copyState[1]
      var alive = useRef(true), requestSerial = useRef(0), feedbackRef = useRef(null), errorRef = useRef(null)

      function loadReport() {
        var serial = ++requestSerial.current
        setLoading(true); setLoadError(null)
        request('report').then(function (data) {
          if (!alive.current || serial !== requestSerial.current) return
          setReport(data); setLoading(false); setSelected({}); setBatchConfirm(''); setActionError(null)
        }).catch(function (error) {
          if (!alive.current || serial !== requestSerial.current) return
          setLoadError(error); setLoading(false)
        })
      }

      useEffect(function () {
        alive.current = true
        loadReport()
        return function () { alive.current = false; requestSerial.current += 1 }
      }, [])
      useEffect(function () {
        var node = feedback ? feedbackRef.current : actionError ? errorRef.current : null
        if (node && typeof node.focus === 'function') node.focus()
      }, [feedback, actionError])

      function refresh() {
        setFeedback(null); setCopyStatus(''); setActionError(null); loadReport()
      }

      function operate(kind, payload, busyKey) {
        if (busy) return
        requestSerial.current += 1
        setBusy(busyKey); setActionError(null); setFeedback(null); setLoading(false)
        request(kind, { method: 'POST', body: JSON.stringify(payload) }).then(function (data) {
          if (!alive.current) return
          if (data.report) setReport(data.report)
          var message = '操作已完成'
          if (kind === 'toggle' && data.applied) message = data.changed === false ? data.applied.name + ' 本来就是这个状态，无需写入' : data.applied.name + (data.applied.hibernated ? ' 已常驻休眠，仍可 /' + data.applied.name + ' 手动调用' : ' 已恢复每轮常驻')
          else if (kind === 'batch-toggle') message = (payload.hibernated ? '已批量常驻休眠 ' : '已批量恢复常驻 ') + formatNumber(data.changedCount) + ' 个技能'
          else if (kind === 'undo') message = '已撤销最近一次修改，还原 ' + formatNumber(data.restoredCount) + ' 个技能文件'
          setFeedback({ message: message, hint: data.hotReloadHint || '', snapshotId: kind === 'undo' ? null : data.snapshotId || null })
          setSelected({}); setBatchConfirm(''); setBusy(''); setLoadError(null)
        }).catch(function (error) {
          if (!alive.current) return
          setActionError(error); setBusy('')
        })
      }

      function toggleSkill(skill) {
        operate('toggle', { id: skill.id, hibernated: skill.status !== 'hibernated', expectedSha256: skill.fileSha256 }, 'toggle:' + skill.id)
      }

      function undo(snapshotId) {
        operate('undo', snapshotId ? { snapshotId: snapshotId } : {}, 'undo')
      }

      function copyCommand(command) {
        function fallbackCopy() {
          if (typeof document !== 'undefined' && document.body && typeof document.execCommand === 'function') {
            var textarea = document.createElement('textarea')
            textarea.value = command
            textarea.setAttribute('readonly', '')
            textarea.style.position = 'fixed'
            textarea.style.opacity = '0'
            document.body.appendChild(textarea)
            textarea.select()
            var copied = false
            try { copied = document.execCommand('copy') } catch (_) {}
            document.body.removeChild(textarea)
            setCopyStatus(copied ? '安装命令已复制' : '复制失败，请手动选中命令复制')
            return
          }
          setCopyStatus('请手动选中上方命令复制')
        }
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(command).then(function () { setCopyStatus('安装命令已复制') }).catch(fallbackCopy)
        } else fallbackCopy()
      }

      function hideSister() {
        try { localStorage.setItem(HIDE_SISTER_KEY, '1') } catch (_) {}
        setSisterTabVisible(false); setTopTab('skills')
      }

      function showSister() {
        try { localStorage.removeItem(HIDE_SISTER_KEY) } catch (_) {}
        setSisterTabVisible(true)
      }

      function managePlugin() {
        if (embedded && typeof props.switchTab === 'function') {
          props.switchTab('plugins')
          return
        }
        var installed = report && report.host && report.host.sisterPlugin && report.host.sisterPlugin.installed === true
        if (!embedded && installed && hostCtx && hostCtx.layout && typeof hostCtx.layout.selectPanel === 'function') {
          hostCtx.layout.selectPanel('plugin-slim')
          return
        }
        if (!embedded) {
          if (sisterTabVisible) {
            setTopTab('sister')
            return
          }
          if (hostCtx && hostCtx.pluginNavigation && typeof hostCtx.pluginNavigation.openList === 'function') {
            hostCtx.pluginNavigation.openList()
            return
          }
          showSister()
          setTopTab('sister')
        }
      }

      var skills = useMemo(function () { return report && Array.isArray(report.skills) ? report.skills : [] }, [report])
      var counts = useMemo(function () {
        return {
          all: skills.length,
          resident: skills.filter(function (skill) { return skill.status === 'resident' }).length,
          hibernated: skills.filter(function (skill) { return skill.status === 'hibernated' }).length,
          readonly: skills.filter(function (skill) { return skill.status === 'readonly' }).length,
          truncated: skills.filter(function (skill) { return skill.shadowed !== true && skill.footprint && skill.footprint.descriptionTruncated === true }).length,
          shadowed: skills.filter(function (skill) { return skill.status === 'shadowed' }).length,
        }
      }, [skills])
      var visible = useMemo(function () {
        var needle = query.trim().toLocaleLowerCase()
        return skills.filter(function (skill) {
          var filterMatch = filter === 'all' || (filter === 'truncated' ? skill.shadowed !== true && skill.footprint && skill.footprint.descriptionTruncated === true : skill.status === filter)
          var sourceMatch = source === 'all' || skill.sourceGroup === source
          if (!filterMatch || !sourceMatch) return false
          if (!needle) return true
          var haystack = [skill.name, skill.purpose, skill.description, skill.sourceLabel, skill.source].concat(Array.isArray(skill.badges) ? skill.badges : []).join(' ').toLocaleLowerCase()
          return haystack.indexOf(needle) !== -1
        })
      }, [skills, filter, source, query])
      var chosen = useMemo(function () {
        return skills.filter(function (skill) { return selected[skill.id] === true && skill.canToggle === true && (skill.status === 'resident' || skill.status === 'hibernated') })
      }, [skills, selected])
      var confirmTargets = chosen.filter(function (skill) { return batchConfirm === 'hibernate' ? skill.status === 'resident' : skill.status === 'hibernated' })
      var activeFilter = FILTERS.filter(function (item) { return item.id === filter })[0] || FILTERS[0]
      var initialFailure = !report && !loading && loadError

      function tabKeyDown(event, index) {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        var next = (index + (event.key === 'ArrowRight' ? 1 : -1) + FILTERS.length) % FILTERS.length
        setFilter(FILTERS[next].id); setBatchConfirm('')
        if (typeof document !== 'undefined') {
          var tab = document.getElementById('ss-tab-' + FILTERS[next].id)
          if (tab && typeof tab.focus === 'function') tab.focus()
        }
      }

      function selectSkill(id) {
        var next = Object.assign({}, selected)
        next[id] = next[id] !== true
        setSelected(next); setBatchConfirm('')
      }

      function runBatch() {
        var hibernated = batchConfirm === 'hibernate'
        operate('batch-toggle', { ids: confirmTargets.map(function (skill) { return skill.id }), hibernated: hibernated }, 'batch')
      }

      return h('main', { className: 'ss-root' },
        Header(report, loading, busy, refresh, function () { undo(null) }),
        !embedded && sisterTabVisible ? SisterTabs(topTab, function (next) { setTopTab(next); setActionError(null); setFeedback(null) }) : null,
        !embedded && topTab === 'sister' && sisterTabVisible ? h(React.Fragment, null,
          SisterPage(report, copyStatus, copyCommand, hideSister), Footer(sisterTabVisible, embedded, showSister)) : h(React.Fragment, null,
          loadError && report ? h('div', { className: 'ss-banner ss-banner-error', role: 'alert' }, h('div', { className: 'ss-banner-body' }, h('div', { className: 'ss-banner-title' }, '重新体检失败'), h('div', { className: 'ss-banner-hint' }, readableError(loadError))), h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: refresh }, '重试')) : null,
          actionError ? ErrorBanner(actionError, loading, busy, refresh, function () { setActionError(null) }, errorRef) : null,
          feedback ? h('div', { className: 'ss-banner ss-banner-success', role: 'status', ref: feedbackRef, tabIndex: -1 }, glyph('check', 17), h('div', { className: 'ss-banner-body' }, h('div', { className: 'ss-banner-title' }, feedback.message), feedback.hint ? h('div', { className: 'ss-banner-hint' }, feedback.hint) : null), feedback.snapshotId ? h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { undo(feedback.snapshotId) }, disabled: Boolean(busy) }, '撤销') : null, h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { setFeedback(null) }, 'aria-label': '关闭操作成功提示' }, '关闭')) : null,
          loading && !report ? LoadingHero() : null,
          initialFailure ? h('section', { className: 'ss-hero' }, h('div', { className: 'ss-herobody' }, h('div', { className: 'ss-eyebrow' }, '暂时无法完成体检'), h('p', { className: 'ss-conclusion' }, '没有拿到技能报告，也未修改任何文件。'), h('p', { className: 'ss-heronote' }, readableError(loadError)), h('div', { className: 'ss-sisteractions' }, h('button', { type: 'button', className: 'ss-btn ss-btn-primary', onClick: refresh }, '重新体检')))) : null,
          report ? h(React.Fragment, null,
            Hero(report, function () { setFilter('truncated'); setSource('all'); setQuery(''); setTopTab('skills') }),
            Array.isArray(report.warnings) && report.warnings.length ? h('details', { className: 'ss-details' }, h('summary', null, '体检附带 ' + report.warnings.length + ' 条说明'), h('div', { className: 'ss-detailsbody' }, h('ul', { className: 'ss-warninglist' }, report.warnings.map(function (warning, index) { return h('li', { key: index }, String(warning)) })))) : null,
            h('section', { 'aria-labelledby': 'ss-list-title' },
              h('div', { className: 'ss-listhead' }, h('div', null, h('h2', { className: 'ss-sectiontitle', id: 'ss-list-title' }, '技能清单'), h('p', { className: 'ss-sectionnote' }, '共 ' + formatNumber(skills.length) + ' 个 · 当前显示 ' + formatNumber(visible.length) + ' 个 · 点击卡片底部可查看完整静态详情')), h('label', { className: 'ss-search' }, glyph('search', 15), h('input', { type: 'search', value: query, placeholder: '搜索技能、用途、来源或标签', 'aria-label': '搜索技能、用途、来源或标签', onChange: function (event) { setQuery(event.target.value) } }))),
              h('div', { className: 'ss-tabs', role: 'tablist', 'aria-label': '按状态筛选技能' }, FILTERS.map(function (item, index) {
                return h('button', { key: item.id, id: 'ss-tab-' + item.id, type: 'button', className: 'ss-tab', role: 'tab', 'aria-selected': filter === item.id ? 'true' : 'false', 'aria-controls': 'ss-tabpanel', tabIndex: filter === item.id ? 0 : -1, onClick: function () { setFilter(item.id); setBatchConfirm('') }, onKeyDown: function (event) { tabKeyDown(event, index) } }, item.label, h('span', { className: 'ss-count' }, counts[item.id]))
              })),
              h('div', { className: 'ss-sources', 'aria-label': '按来源筛选技能' }, SOURCES.map(function (item) { return h('button', { key: item.id, type: 'button', className: 'ss-source', 'aria-pressed': source === item.id ? 'true' : 'false', onClick: function () { setSource(item.id); setBatchConfirm('') } }, item.label) }))),
            chosen.length ? h('div', { className: 'ss-batch', role: 'region', 'aria-label': '批量操作' },
              h('span', { className: 'ss-batch-label' }, '已选 ' + chosen.length + ' 个本地可写技能'),
              chosen.some(function (skill) { return skill.status === 'resident' }) ? h('button', { type: 'button', className: 'ss-btn ss-btn-small', disabled: Boolean(busy), onClick: function () { setBatchConfirm('hibernate') } }, '批量常驻休眠') : null,
              chosen.some(function (skill) { return skill.status === 'hibernated' }) ? h('button', { type: 'button', className: 'ss-btn ss-btn-small', disabled: Boolean(busy), onClick: function () { setBatchConfirm('restore') } }, '批量恢复常驻') : null,
              h('button', { type: 'button', className: 'ss-btn ss-btn-quiet ss-btn-small', disabled: Boolean(busy), onClick: function () { setSelected({}); setBatchConfirm('') } }, '清空选择'),
              batchConfirm ? h('div', { className: 'ss-confirm', role: 'group' },
                h('p', null, h('strong', null, batchConfirm === 'hibernate' ? '确认批量常驻休眠？' : '确认批量恢复常驻？'), ' 将处理 ' + confirmTargets.length + ' 个技能：' + confirmTargets.map(function (skill) { return skill.name }).join('、')),
                h('p', null, batchConfirm === 'hibernate' ? '休眠后每轮目录开销为 0，仍可用 /技能名 手动唤起；不会删除文件。整批只生成一个快照。' : '恢复后技能会重新进入每轮技能目录。整批只生成一个快照。'),
                h('div', { className: 'ss-confirmactions' }, h('button', { type: 'button', className: 'ss-btn ss-btn-primary ss-btn-small', onClick: runBatch, disabled: Boolean(busy) || confirmTargets.length === 0 }, busy === 'batch' ? '写入中…' : '确认执行'), h('button', { type: 'button', className: 'ss-btn ss-btn-small', onClick: function () { setBatchConfirm('') }, disabled: Boolean(busy) }, '取消'))) : null) : null,
            h('div', { className: 'ss-skills', id: 'ss-tabpanel', role: 'tabpanel', 'aria-labelledby': 'ss-tab-' + filter }, visible.length ? visible.map(function (skill) {
              return SkillCard(skill, selected[skill.id] === true, busy, selectSkill, toggleSkill, managePlugin)
            }) : h('div', { className: 'ss-empty' }, h('strong', null, query.trim() ? '没有找到匹配的技能' : '「' + activeFilter.label + '」分类现在是空的'), query.trim() ? '可清空搜索或切换来源、状态筛选。' : '切到「全部」查看其他技能。')),
            Footer(sisterTabVisible, embedded, showSister)) : null))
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
        function StandaloneSkillPage(props) { return Page(Object.assign({}, props, { embedded: false })) }
        function EmbeddedSkillPage(props) { return Page(Object.assign({}, props, { embedded: true })) }
        var standaloneDisposers = []
        var mergeDisposer = null
        var mergedActive = false
        var stopped = false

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
            return function () {
              if (typeof unregister === 'function') {
                try { unregister() } catch (_) {}
              }
              mergedActive = false
              mountStandalone()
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

  if (typeof window !== 'undefined' && window.__ModuleLoader__ && typeof window.__ModuleLoader__.load === 'function') {
    window.__ModuleLoader__.load({ id: 'dsh-skill-slim', factory: function (require) { return createPanelPlugin(require('react')) } })
  }
})()
