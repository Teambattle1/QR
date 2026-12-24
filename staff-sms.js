/*
 * Fælles SMS-trin for medarbejder-login i alle eventday-apps.
 *
 * Login-funktionerne svarer "sms_required", når en medarbejder-kode bruges på en enhed, der ikke er bekræftet
 * med SMS de sidste 30 dage. Scriptet fanger svaret, viser SMS-vinduet og sender login-kaldet igen bagefter,
 * så apps ikke selv skal kende til SMS. Kunder, venues og deltagere får aldrig "sms_required" og mærker intet.
 *
 * Skal ligge som almindeligt <script src="/staff-sms.js"> FØR appens egne scripts (supabase-js kan gemme fetch).
 * Originalen ligger i SMS/public/staff-sms.js. De andre apps har en kopi – hold dem ens.
 */
(function () {
  if (window.__staffSms) return;
  window.__staffSms = true;

  const FUNCTIONS = 'https://ilbjytyukicbssqftmma.supabase.co/functions/v1/';
  const LOGIN_CALL = /\/(functions\/v1\/(ef-verify-code|ef-verify-session|ef-map-auth|ef-admin-access|ef-access-admin|media-admin-auth)|api\/auth\/login)$/;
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
    const withDevice = () => JSON.stringify({ ...body, device: readDevice() || device });

    const res = await realFetch(input, { ...init, body: withDevice() });
    const code = body.code || body.adminCode;
    if (!code) return res;
    const answer = await res.clone().json().catch(() => null);
    if (!answer || answer.error !== 'sms_required') return res;
    if (!(await confirmDevice(String(code)))) return res;
    // Uden signal: appens egen tidsgrænse kan være udløbet, mens brugeren ventede på SMS'en.
    return realFetch(input, { ...init, signal: undefined, body: withDevice() });
  };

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
    dialog{box-sizing:border-box;width:min(380px,calc(100vw - 32px));padding:28px 24px;border:1px solid #333;border-radius:16px;background:#141414;color:#fff;font:16px/1.45 system-ui,sans-serif;text-align:center}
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
    .msg{min-height:22px;margin:12px 0 0;color:#ffb4a8;font-size:14px}`;

  function askForSms(code) {
    return new Promise((resolve) => {
      const host = document.createElement('div');
      const root = host.attachShadow({ mode: 'open' });
      root.innerHTML = `<style>${CSS}</style>
        <dialog aria-labelledby="t" aria-describedby="d"><form novalidate>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/></svg>
          <h2 id="t">Bekræft med SMS</h2>
          <p id="d" role="status">Sender en kode til din mobil …</p>
          <input aria-label="Kode fra SMS, 6 cifre" inputmode="numeric" autocomplete="one-time-code" maxlength="6">
          <button class="ok" type="submit">Bekræft</button>
          <div class="row"><button class="plain" type="button" data-resend>Send ny kode</button><button class="plain" type="button" data-cancel>Annullér</button></div>
          <div class="msg" role="alert"></div>
        </form></dialog>`;
      const $ = (s) => root.querySelector(s);
      const dialog = $('dialog'), input = $('input'), ok = $('.ok'), resend = $('[data-resend]'), msg = $('.msg'), info = $('#d');
      let challenge = '', busy = false, timer = 0;

      const done = (result) => { clearInterval(timer); if (dialog.open) dialog.close(); host.remove(); resolve(result); };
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
      $('[data-cancel]').addEventListener('click', () => done(false));
      dialog.addEventListener('cancel', (e) => { e.preventDefault(); done(false); });
      // Appens egne genveje og kode-felter må ikke reagere på det, der tastes her.
      ['keydown', 'keyup', 'keypress', 'paste', 'input'].forEach((t) => host.addEventListener(t, (e) => e.stopPropagation()));
      document.body.appendChild(host);
      dialog.showModal();
      send();
    });
  }

  // ── Oprydning: gemte logins, som serveren ikke længere godkender ─────────
  function payloadOf(token) {
    if (typeof token !== 'string' || !/^[\w-]+\.[\w-]+$/.test(token)) return null;
    try {
      const p = JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')));
      return p && p.exp && p.iat && p.role && 'sub' in p ? p : null;
    } catch { return null; }
  }
  function storedLogins() {
    const list = [];
    const add = (token, remove) => { if (payloadOf(token)) list.push({ token, remove }); };
    add(readCookie(SSO_COOKIE), () => { document.cookie = SSO_COOKIE + '=' + cookieTail(0); });
    for (const store of [localStorage, sessionStorage]) {
      for (const key of Object.keys(store)) {
        const value = store.getItem(key);
        let obj = null;
        if (value && value[0] === '{') { try { obj = JSON.parse(value); } catch { /* ikke JSON */ } }
        add(obj ? obj.token || obj.sessionToken : value, () => store.removeItem(key));
      }
    }
    return list;
  }
  async function dropInvalidLogins() {
    const logins = storedLogins();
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
