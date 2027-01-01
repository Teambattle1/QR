/*
 * Checklist mode + admin-login — QR's egen opsætning.
 *
 * Kilden er Checklist-kittet (teambattle-workspace/checklist-kit, udgaven uden
 * React). checklist-loader.js og checklist-mode.js er kopier derfra og må IKKE
 * rettes her — ret i kittet og kopiér dist/ ud igen.
 *
 * Login er appens almindelige login (sso.js). Checklist mode vises, når login'et har
 * rollen admin/ef_admin. Knapperne sidder nederst på siden (#admin-slot).
 * Ny fane i appen = én række i SCREENS (nøglen er '/' + fanens data-tab).
 */
(function () {
  function isAdmin() { return ['admin', 'ef_admin'].indexOf(window.EventdaySso.role()) !== -1; }

  // ── Skærm → fil (én side; fanerne er skærmene) ─────────────────────
  function routeKey() {
    var tab = document.querySelector('.tab.active');
    return '/' + ((tab && tab.getAttribute('data-tab')) || 'generator');
  }
  var SCREENS = [
    { path: '/saved', label: 'Koder (arkiv)', file: 'qr.js' },
    { path: '/generator', label: 'Ny kode', file: 'qr.js' },
    { path: '/scanner', label: 'Scan', file: 'scan.js' },
  ];

  function appVersion() {
    var b = document.querySelector('.version-badge');
    return b ? b.textContent.trim().replace(/^v/i, '') : '';
  }

  window.CHECKLIST_KIT = {
    app: 'qr',
    appName: 'QR',
    src: 'checklist/checklist-mode.js',
    isAdmin: isAdmin,
    routeKey: routeKey,
    screens: SCREENS,
    get version() { return appVersion(); },
    // Staff-token til cm_* (RLS)
    ssoToken: window.EventdaySso.getToken,
  };

  // ── UI ─────────────────────────────────────────────────────────────
  var LOCK_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" style="width:16px;height:16px;flex:none" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
  var CHECK_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" style="width:16px;height:16px;flex:none" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>';

  var CSS = [
    '.qr-admin-bar{display:inline-flex;flex-wrap:wrap;gap:0 24px;align-items:center}',
    '.qr-admin-btn{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0;border:0;background:none;color:inherit;font:inherit;font-weight:600;cursor:pointer}',
    '.qr-admin-btn:hover{text-decoration:underline}',
  ].join('\n');

  var bar;
  var shown = null;

  function el(tag, attrs, html) {
    var e = document.createElement(tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (html != null) e.innerHTML = html;
    return e;
  }

  function addButton(testid, svg, label, onclick, title) {
    var b = el('button', { type: 'button', class: 'qr-admin-btn', 'data-testid': testid, title: title || '' }, svg + '<span>' + label + '</span>');
    b.onclick = onclick;
    bar.appendChild(b);
  }

  function renderBar() {
    var staff = window.EventdaySso.isStaff();
    var state = staff + '/' + isAdmin();
    if (state === shown) return;
    shown = state;
    bar.innerHTML = '';
    if (isAdmin()) addButton('qr-checklist', CHECK_SVG, 'Checklist mode', function () { if (window.ChecklistKit) window.ChecklistKit.openPanel(); });
    if (staff) addButton('qr-logout', LOCK_SVG, 'Log ud', window.EventdaySso.logout, 'Logger ud af alle EventDay-apps på enheden');
    else addButton('qr-login', LOCK_SVG, 'Log ind', function () { document.querySelector('.tab[data-tab="saved"]').click(); });
  }

  function boot() {
    document.head.appendChild(el('style', {}, CSS));
    bar = el('div', { class: 'qr-admin-bar', 'data-testid': 'qr-admin-bar' });
    document.getElementById('admin-slot').appendChild(bar);
    renderBar();
    window.EventdaySso.onChange(renderBar);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
