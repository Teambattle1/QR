/*
 * Fælles SMS-trin for medarbejder-login i alle eventday-apps.
 *
 * Login-funktionerne svarer "sms_required", når en medarbejder-kode bruges på en enhed, der ikke er bekræftet
 * med SMS de sidste 30 dage. Scriptet fanger svaret, viser SMS-vinduet og sender login-kaldet igen bagefter,
 * så apps ikke selv skal kende til SMS. Kunder, venues og deltagere får aldrig "sms_required" og mærker intet.
 *
 * Vinduet har også «ny kode på SMS»: sæt data-new-code på en knap, så åbner den det. Og window.eventdayStaffCode()
 * spørger om en instruktørs kode uden at logge ind (PLAY, TASTE, MEET, LOQUIZ) → { name, ticket } eller null.
 * Med { login: true } springes spørgsmålet over, når enheden allerede er logget ind i en intern app (nulstilling spørger altid).
 *
 * Fælles login: ét login gælder i alle interne apps. Scriptet gemmer login-svarets token i cookien eventday_sso, springer
 * intro over for medarbejdere og lægger appens egen session klar (seedSession). window.eventdaySso() giver login'et, og
 * window.eventdayLogout() logger ud i alle apps på enheden – kun når brugeren selv trykker «Log ud» (eller data-logout-all på knappen).
 * data-app på script-linjen er appens navn (forstavelsen i «<navn>_intro_seen»).
 *
 * Skal ligge som almindeligt <script src="/staff-sms.js"> FØR appens egne scripts (supabase-js kan gemme fetch).
 * Originalen ligger i SMS/public/staff-sms.js. De andre apps har en kopi – hold dem ens.
 */
(function () {
  if (window.__staffSms) return;
  window.__staffSms = true;

  const FUNCTIONS = 'https://ilbjytyukicbssqftmma.supabase.co/functions/v1/';
  const APP = document.currentScript?.dataset.app || '';
  // Her kan en deltager få tabletten bagefter, så en kode tastet i disse apps logger ikke ind i de andre.
  const GAME_APPS = ['play', 'taste', 'meet', 'loquiz', 'track', 'games', 'qr'];
  const STAFF_ROLES = ['admin', 'ef_admin', 'crew'];
  const LOGIN_CALL = /\/(functions\/v1\/(crm-login|ef-verify-code|ef-verify-session|ef-map-auth|ef-admin-access|ef-access-admin|media-admin-auth)|api\/auth\/login)$/;
  const DEVICE = 'eventday_device';
  const SSO_COOKIE = 'eventday_sso';
  const DEVICE_COOKIE_DAYS = 400; // browserens maksimum; de 30 dage styres af serveren
  const RESEND_WAIT_S = 30;
  const TOKEN_CHECK_MS = 60 * 60 * 1000;
  const REUSE_ANSWER_MS = 1500; // flere login-kald lige efter hinanden deler ét SMS-vindue
  const realFetch = window.fetch.bind(window);

  // ── Enhed ────────────────────────────────────────────────────────────────
  const cookieTail = (maxAge) =>
    '; Path=/; Max-Age=' + maxAge + '; SameSite=Lax' +
    (/(^|\.)eventday\.dk$/.test(location.hostname) ? '; Domain=.eventday.dk' : '') +
    (location.protocol === 'https:' ? '; Secure' : '');
  const readCookie = (name) => {
    const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    try { return m ? decodeURIComponent(m[1]) : ''; } catch { return ''; }
  };
  const isDevice = (v) => /^[0-9a-f]{64}$/.test(v || '');
  function saveDevice(id) {
    try { localStorage.setItem(DEVICE, id); } catch { /* privat vindue */ }
    document.cookie = DEVICE + '=' + id + cookieTail(DEVICE_COOKIE_DAYS * 86400);
  }
  function readDevice() {
    let id = readCookie(DEVICE);
    if (!isDevice(id)) { try { id = localStorage.getItem(DEVICE); } catch { id = ''; } }
    return isDevice(id) ? id : '';
  }
  // Laves først, når en medarbejder skal bekræftes – kunder får ingen cookie.
  let device = readDevice();
  if (device) saveDevice(device);
  function ensureDevice() {
    device = readDevice() || device;
    if (!device) device = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
    saveDevice(device);
    return device;
  }

  // ── Login-kald ───────────────────────────────────────────────────────────
  window.fetch = async function (input, init) {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : '';
    if (!url || !init || typeof init.body !== 'string' || !LOGIN_CALL.test(url.split('?')[0])) return realFetch(input, init);
    let body;
    try { body = JSON.parse(init.body); } catch { return realFetch(input, init); }
    if (!body || typeof body !== 'object') return realFetch(input, init);
    // CRM har sit eget enheds-id i «device».
    const field = /crm-login$/.test(url.split('?')[0]) ? 'shared_device' : 'device';
    const withDevice = () => JSON.stringify({ ...body, [field]: readDevice() || device });
    const done = async (r) => { rememberLogin(await r.clone().json().catch(() => null), body); return r; };

    const res = await realFetch(input, { ...init, body: withDevice() });
    const code = body.code || body.adminCode;
    if (!code) return done(res);
    const answer = await res.clone().json().catch(() => null);
    if (!answer || answer.error !== 'sms_required') return done(res);
    if (!(await confirmDevice(String(code)))) return res;
    // Uden signal: appens egen tidsgrænse kan være udløbet, mens brugeren ventede på SMS'en.
    return done(await realFetch(input, { ...init, signal: undefined, body: withDevice() }));
  };

  // ── Fælles login ─────────────────────────────────────────────────────────
  function payloadOf(token) {
    if (typeof token !== 'string' || !/^[\w-]+\.[\w-]+$/.test(token)) return null;
    try {
      const bytes = Uint8Array.from(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
      const p = JSON.parse(new TextDecoder().decode(bytes));
      return p && p.exp && p.iat && p.role && 'sub' in p ? p : null;
    } catch { return null; }
  }
  // Kun til visning og valg af skærm. Serveren tjekker selv underskriften på alle kald.
  function sso() {
    const token = readCookie(SSO_COOKIE), p = payloadOf(token);
    if (!p || !STAFF_ROLES.includes(p.role) || p.exp * 1000 <= Date.now()) return null;
    return { token, name: p.sub || 'Bruger', role: p.role, employeeId: p.eid || null, isAdmin: p.role !== 'crew', expiresAt: p.exp * 1000 };
  }
  window.eventdaySso = sso;

  function saveLogin(token) {
    const p = payloadOf(token);
    if (!p || !STAFF_ROLES.includes(p.role)) return;
    document.cookie = SSO_COOKIE + '=' + encodeURIComponent(token) + cookieTail(Math.max(0, Math.floor(p.exp - Date.now() / 1000)));
  }
  let issuing = false;
  function rememberLogin(answer, body) {
    if (!answer || answer.error || GAME_APPS.includes(APP)) return;
    const token = [answer.sessionToken, answer.ssoToken, answer.token].find(payloadOf);
    if (token) return saveLogin(token);
    // Toolbox og access-admin logger ind med koden på hvert kald og får intet token.
    if (!body.adminCode || payloadOf(body.adminCode) || sso() || issuing) return;
    issuing = true;
    call('ef-verify-session', { action: 'issue', code: String(body.adminCode), device: readDevice() }).then((r) => saveLogin(r.token));
  }

  // Appens egen session, når man allerede er logget ind et andet sted. De apps, der ikke står her, læser selv cookien.
  function seedSession(login) {
    const { token, name, expiresAt } = login;
    const put = (key, value) => localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
    if (!login.isAdmin) return;
    if (['check', 'todo', 'gear', 'ideas', 'venue'].includes(APP)) put(APP + '_admin_session', { name, token, expiresAt });
    if (APP === 'dash' || APP === 'ef') { put(APP === 'dash' ? 'dash_admin' : 'ef_admin', { name, expiresAt }); put(APP + '_sso', token); }
    if (APP === 'sms' && login.employeeId) put('sms_session', { employee: { id: login.employeeId, navn: name, is_admin: true }, isAdmin: true, loggedInAt: Date.now(), token });
  }

  // ── Log ud i alle apps ───────────────────────────────────────────────────
  // Hvert «Log ud» får et nyt nummer i en fælles cookie. En app, der ikke har set nummeret, rydder sit eget login.
  const LOGOUT = 'eventday_logout';
  const LOGIN_KEYS = ['dash_admin', 'ef_admin', 'tool_admin_session', 'ef_admin_access', 'admin_employee_id', 'admin_email', 'admin_is_admin', 'admin_token',
    'crm_session', 'media_admin_session', 'media_admin_token', 'music_admin_token', 'play_staff_login', 'loquiz_staff_login', 'teamtaste_admin_authorized', 'meet_admin', 'meet_admin_code'];
  function clearLogins(store) {
    let cleared = false;
    storedLogins([store]).forEach((l) => { l.remove(); cleared = true; });
    for (const key of Object.keys(store)) {
      if (LOGIN_KEYS.includes(key) || key.startsWith('my_eventday_jobs') || (APP === 'crm' && /^sb-.+-auth-token$/.test(key))) { store.removeItem(key); cleared = true; }
    }
    return cleared;
  }
  function followLogout() {
    const id = readCookie(LOGOUT);
    let cleared = false;
    if (!id) return false;
    // Hvert lager husker selv, hvad det har set: en ny fane har tomt sessionStorage, men et login, der stadig gælder.
    for (const store of [localStorage, sessionStorage]) {
      if (store.getItem(LOGOUT) === id) continue;
      cleared = clearLogins(store) || cleared;
      if (store === localStorage) cleared = dropAppList() || cleared;
      store.setItem(LOGOUT, id);
    }
    return cleared;
  }
  window.eventdayLogout = () => {
    try {
      document.cookie = LOGOUT + '=' + crypto.randomUUID() + cookieTail(DEVICE_COOKIE_DAYS * 86400);
      document.cookie = SSO_COOKIE + '=' + cookieTail(0);
      followLogout();
    } catch { /* blokeret lager */ }
  };
  document.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('[data-logout-all]')) window.eventdayLogout();
  }, true);
  document.addEventListener('visibilitychange', () => {
    // Et spil i gang må ikke genindlæses; dér gælder det fra næste indlæsning.
    try { if (!document.hidden && followLogout() && !GAME_APPS.includes(APP)) location.reload(); } catch { /* blokeret lager */ }
  });
  try {
    followLogout();
    const login = sso();
    if (login) {
      if (APP) sessionStorage.setItem(APP + '_intro_seen', '1');
      seedSession(login);
    }
  } catch { /* blokeret lager */ }

  async function call(name, body) {
    try {
      const res = await realFetch(FUNCTIONS + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return await res.json();
    } catch { return { error: 'Ingen forbindelse – prøv igen' }; }
  }

  const pending = new Map();
  function confirmDevice(code) {
    if (!pending.has(code)) {
      const p = askForSms(code);
      pending.set(code, p);
      p.then(() => setTimeout(() => pending.delete(code), REUSE_ANSWER_MS));
    }
    return pending.get(code);
  }

  // ── SMS-vinduet ──────────────────────────────────────────────────────────
  const CSS = `
    dialog{pointer-events:auto;box-sizing:border-box;width:min(380px,calc(100vw - 32px));padding:28px 24px;border:1px solid #333;border-radius:16px;background:#141414;color:#fff;font:16px/1.45 system-ui,sans-serif;text-align:center}
    dialog::backdrop{background:rgba(0,0,0,.8)}
    svg{width:36px;height:36px;stroke:#fff;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
    h2{margin:10px 0 6px;font-size:20px}
    p{margin:0 0 16px;color:#c9c9c9;font-size:15px}
    input{box-sizing:border-box;width:100%;height:56px;border:1px solid #555;border-radius:10px;background:#000;color:#fff;font-size:26px;letter-spacing:.35em;text-align:center}
    input:focus-visible,button:focus-visible{outline:3px solid #ff6600;outline-offset:2px}
    button{width:100%;min-height:48px;margin-top:12px;border:0;border-radius:10px;font:600 16px system-ui,sans-serif;cursor:pointer}
    button:disabled{opacity:.5;cursor:default}
    .ok{background:#ff6600;color:#000}
    .row{display:flex;gap:10px}
    .plain{background:#262626;color:#fff;font-size:14px}
    .link{min-height:44px;margin-top:4px;background:none;color:#fff;font-weight:400;font-size:14px;text-decoration:underline}
    input[type=tel].phone{font-size:20px;letter-spacing:.05em}
    .msg{min-height:22px;margin:12px 0 0;color:#ffb4a8;font-size:14px}`;

  const PHONE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/></svg>';
  const LOCK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  function openDialog(content, onClose) {
    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${CSS}</style><dialog aria-labelledby="t" aria-describedby="d"><form novalidate>${content}</form></dialog>`;
    const dialog = root.querySelector('dialog');
    const done = (result) => { if (dialog.open) dialog.close(); host.remove(); onClose(result); };
    root.querySelector('[data-cancel]').addEventListener('click', () => done(null));
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); done(null); });
    // Appens egne genveje og kode-felter må ikke reagere på det, der tastes her.
    ['keydown', 'keyup', 'keypress', 'paste', 'input', 'pointerdown', 'mousedown', 'focusin'].forEach((t) => host.addEventListener(t, (e) => e.stopPropagation()));
    document.body.appendChild(host);
    dialog.showModal();
    return { $: (s) => root.querySelector(s), done };
  }

  function askForSms(code) {
    return new Promise((resolve) => {
      let timer = 0;
      const { $, done } = openDialog(`
          ${PHONE_ICON}
          <h2 id="t">Bekræft med SMS</h2>
          <p id="d" role="status">Sender en kode til din mobil …</p>
          <input aria-label="Kode fra SMS, 6 cifre" inputmode="numeric" autocomplete="one-time-code" maxlength="6">
          <button class="ok" type="submit">Bekræft</button>
          <div class="row"><button class="plain" type="button" data-resend>Send ny kode</button><button class="plain" type="button" data-cancel>Annullér</button></div>
          <div class="msg" role="alert"></div>`, (result) => { clearInterval(timer); resolve(Boolean(result)); });
      const input = $('input'), ok = $('.ok'), resend = $('[data-resend]'), msg = $('.msg'), info = $('#d');
      let challenge = '', busy = false;

      function waitForResend() {
        let left = RESEND_WAIT_S;
        const tick = () => {
          resend.disabled = left > 0;
          resend.textContent = left > 0 ? `Send ny kode (${left})` : 'Send ny kode';
          if (left-- <= 0) clearInterval(timer);
        };
        clearInterval(timer); timer = setInterval(tick, 1000); tick();
      }
      async function send() {
        msg.textContent = ''; resend.disabled = true;
        const r = await call('ef-staff-sms', { action: 'send', code, device: ensureDevice(), app: location.hostname });
        if (r.ok) {
          challenge = r.challenge; input.value = '';
          info.textContent = `Vi har sendt en kode til din mobil (${r.phone}). Enheden huskes i 30 dage.`;
          waitForResend();
        } else {
          if (!challenge) info.textContent = 'Koden blev ikke sendt.';
          msg.textContent = r.error || 'Koden kunne ikke sendes – prøv igen'; resend.disabled = false;
        }
        input.focus();
      }
      async function verify() {
        const sms = input.value.replace(/\D/g, '');
        if (busy) return;
        if (!challenge || sms.length !== 6) { msg.textContent = 'Skriv de 6 cifre fra SMS\'en'; return; }
        busy = ok.disabled = true; msg.textContent = '';
        const r = await call('ef-staff-sms', { action: 'verify', challenge, sms, device: ensureDevice() });
        busy = ok.disabled = false;
        if (r.ok) return done(true);
        msg.textContent = r.error || 'Koden er forkert eller udløbet'; input.select();
      }
      $('form').addEventListener('submit', (e) => { e.preventDefault(); verify(); });
      input.addEventListener('input', () => { if (input.value.replace(/\D/g, '').length === 6) verify(); });
      resend.addEventListener('click', send);
      send();
    });
  }

  // ── Ny 6-cifret kode på SMS ──────────────────────────────────────────────
  function newCode() {
    return new Promise((resolve) => {
      const { $, done } = openDialog(`
          ${PHONE_ICON}
          <h2 id="t">Få en ny kode</h2>
          <p id="d" role="status">Skriv dit mobilnummer, så sender vi en ny 6-cifret kode på SMS. Den afløser din gamle kode.</p>
          <input class="phone" type="tel" aria-label="Mobilnummer" autocomplete="tel" placeholder="12 34 56 78">
          <button class="ok" type="submit">Send ny kode</button>
          <button class="plain" type="button" data-cancel>Annullér</button>
          <div class="msg" role="alert"></div>`, resolve);
      const input = $('input'), ok = $('.ok'), msg = $('.msg');
      let challenge = '', finished = false, busy = false;
      async function submit() {
        if (finished) return done(true);
        if (busy) return;
        const digits = input.value.replace(/\D/g, '');
        if (!challenge && digits.length < 8) { msg.textContent = 'Skriv dit mobilnummer'; return; }
        if (challenge && digits.length !== 6) { msg.textContent = 'Skriv de 6 cifre fra SMS\'en'; return; }
        busy = ok.disabled = true; msg.textContent = '';
        const r = await call('ef-staff-sms', challenge
          ? { action: 'newcode_verify', challenge, sms: digits, device: ensureDevice() }
          : { action: 'newcode', phone: input.value, device: ensureDevice(), app: location.hostname });
        busy = ok.disabled = false;
        if (!r.ok) { msg.textContent = r.error || 'Noget gik galt – prøv igen'; input.select(); return; }
        if (!challenge) {
          challenge = r.challenge;
          $('#t').textContent = 'Skriv den nye kode';
          $('#d').textContent = 'Er nummeret registreret hos os, har du nu fået en SMS. Skriv de 6 cifre her for at tage koden i brug. Får du ingen SMS, så kontakt kontoret.';
          input.className = ''; input.type = 'text'; input.inputMode = 'numeric'; input.maxLength = 6; input.autocomplete = 'one-time-code'; input.placeholder = '';
          input.setAttribute('aria-label', 'Ny kode fra SMS, 6 cifre');
          input.value = ''; ok.textContent = 'Brug den nye kode'; input.focus();
          return;
        }
        finished = true; input.remove(); $('[data-cancel]').remove();
        $('#t').textContent = 'Din nye kode virker nu';
        $('#d').textContent = 'Den gamle kode er slettet. Brug den nye kode i alle apps fra nu af.';
        ok.textContent = 'OK'; ok.focus();
      }
      $('form').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
      input.focus();
    });
  }
  document.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('[data-new-code]')) { e.preventDefault(); newCode(); }
  }, true); // capture: nogle login-vinduer stopper klikket, før det når hertil

  // ── Instruktørens kode i spil-apps ───────────────────────────────────────
  // Gemmer intet: tabletten kan være i hænderne på en deltager lige efter.
  let asking = null; // ét vindue ad gangen
  window.eventdayStaffCode = async ({ login = false } = {}) => {
    const shared = login && sso();
    if (shared) {
      const r = await call('ef-staff-sms', { action: 'check', token: shared.token, app: location.hostname });
      if (r.ok) return { name: r.name, ticket: r.ticket };
    }
    return askStaffCode();
  };
  const askStaffCode = () => asking || (asking = new Promise((resolve) => {
    const { $, done } = openDialog(`
          ${LOCK_ICON}
          <h2 id="t">Instruktør</h2>
          <p id="d">Skriv din personlige 6-cifrede kode</p>
          <input type="password" aria-label="Din kode" inputmode="numeric" autocomplete="off" maxlength="6">
          <button class="ok" type="submit">Fortsæt</button>
          <button class="plain" type="button" data-cancel>Annullér</button>
          <button class="link" type="button" data-forgot>Glemt eller skift kode?</button>
          <div class="msg" role="alert"></div>`, resolve);
    const input = $('input'), ok = $('.ok'), msg = $('.msg');
    let busy = false;
    async function submit() {
      const code = input.value.trim();
      if (busy) return;
      if (code.length !== 4 && code.length !== 6) { msg.textContent = 'Skriv din kode på 6 cifre'; return; }
      busy = ok.disabled = true; msg.textContent = '';
      const r = await call('ef-staff-sms', { action: 'check', code, app: location.hostname });
      busy = ok.disabled = false;
      if (r.ok) return done({ name: r.name, ticket: r.ticket });
      msg.textContent = r.error || 'Forkert kode'; input.value = ''; input.focus();
    }
    $('form').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    input.addEventListener('input', () => { msg.textContent = ''; if (input.value.trim().length === 6) submit(); });
    $('[data-forgot]').addEventListener('click', () => newCode().then(() => input.focus()));
    input.focus();
  }).finally(() => { asking = null; }));

  // ── Oprydning: gemte logins, som serveren ikke længere godkender ─────────
  function storedLogins(stores) {
    const list = [];
    const add = (token, remove) => { if (payloadOf(token)) list.push({ token, remove }); };
    for (const store of stores) {
      for (const key of Object.keys(store)) {
        const value = store.getItem(key);
        let obj = null;
        if (value && value[0] === '{') { try { obj = JSON.parse(value); } catch { /* ikke JSON */ } }
        add(obj ? obj.token || obj.sessionToken || obj.ssoToken || obj.code : value, () => store.removeItem(key));
      }
    }
    return list;
  }
  async function dropInvalidLogins() {
    const logins = storedLogins([localStorage, sessionStorage]);
    const shared = readCookie(SSO_COOKIE);
    if (payloadOf(shared)) logins.push({ token: shared, remove: () => { document.cookie = SSO_COOKIE + '=' + cookieTail(0); } });
    const tokens = [...new Set(logins.map((l) => l.token))];
    const seen = tokens.map((t) => t.slice(-12)).join();
    const last = JSON.parse(sessionStorage.getItem('eventday_token_check') || 'null');
    if (!(last && last.seen === seen && Date.now() - last.at < TOKEN_CHECK_MS)) {
      const bad = new Set();
      await Promise.all(tokens.map(async (token) => {
        if (payloadOf(token).exp * 1000 <= Date.now()) return bad.add(token);
        const r = await call('ef-verify-session', { token });
        if (r.valid === false && !r.error) bad.add(token); // netværks- og serverfejl logger aldrig nogen ud
      }));
      const drop = logins.filter((l) => bad.has(l.token));
      if (drop.length) { drop.forEach((l) => l.remove()); dropAppList(); location.reload(); return; }
      sessionStorage.setItem('eventday_token_check', JSON.stringify({ seen, at: Date.now() }));
    }
    if (!tokens.length && dropAppList()) location.reload();
  }
  // access.eventday.dk gemmer medarbejderens app-liste uden token; den følger det fælles login.
  function dropAppList() {
    const s = JSON.parse(localStorage.getItem('ed_user_session') || 'null');
    if (!s || s.userType !== 'employee') return false;
    localStorage.removeItem('ed_user_session');
    return true;
  }
  dropInvalidLogins().catch(() => { /* blokeret lager */ });
})();
