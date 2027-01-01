import { asLink, changes, isLink, toRow } from './code.js';
import { cardCanvas, contrast, printCodes, qrCanvas, stamp } from './print.js';
import { decodePhoto, setCamera, startCamera, stopCamera } from './scan.js';
import { nfcSupport, readNfc, writeNfc } from './nfc.js';

// QR by TeamBattle: koder til skilte, zoner og playlister. Gear har sine egne koder i GEAR.
// Databasen er facit: alt gemmes dér først, og siden viser kun det, databasen har svaret.

const API = 'https://ilbjytyukicbssqftmma.supabase.co/rest/v1/';
const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlsYmp5dHl1a2ljYnNzcWZ0bW1hIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTQ4MzA0NjEsImV4cCI6MjA3MDQwNjQ2MX0.I_PWByMPcOYhWgeq9MxXgOo-NCZYfEuzYmo35XnBFAY'; // offentlig nøgle; adgangen styres i databasen (x-eventday-sso fra sso.js)
const FIELDS = 'id,type,name,section,data,description,target,size,ecl,fg,bg,scan_count,last_scan,created_at';
const CACHE = 'qr_koder_v2';
const SAVE_MS = 20000;  // så længe må databasen være om at svare
const LOOKUP_MS = 6000; // ved scanning
const sso = window.EventdaySso;
const $ = (id) => document.getElementById(id);
/** Kontoret retter og sletter; instruktører scanner og laver nye. Databasen har samme regel, her skjules kun knapperne. */
const office = () => !!sso.getToken() && sso.role() !== 'crew';

// ── Byggeklodser ────────────────────────────────────────────────────────────────────────────────
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter((x) => x != null && x !== false && x !== ''));
  return e;
}
function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true');
  const u = document.createElementNS(s.namespaceURI, 'use');
  u.setAttribute('href', `#i-${name}`);
  s.append(u);
  return s;
}
const button = (label, onclick, { name, cls = 'btn', ...props } = {}) => h('button', { type: 'button', className: cls, onclick, ...props }, name && icon(name), label);

let toastTimer = 0;
function toast(text, isError = false, ms = isError ? 5000 : 2400) {
  const t = $('toast');
  ([...document.querySelectorAll('dialog[open]')].pop() || document.body).append(t); // et åbent ark ligger over alt andet
  t.textContent = text;
  t.className = `toast${isError ? ' is-error' : ''}`;
  void t.offsetWidth;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

/** Et ark. Lukkes med krydset, Esc eller et tryk udenfor. */
function sheet(title, ...body) {
  const d = h('dialog', { className: 'sheet', 'aria-label': title });
  d.append(h('div', { className: 'sheet-in' },
    h('div', { className: 'sheet-top' }, h('h2', { tabIndex: -1, autofocus: true }, title), button('', () => d.close(), { name: 'x', cls: 'x', ariaLabel: 'Luk' })), ...body));
  d.onclick = (e) => { if (e.target === d) d.close(); };
  d.onclose = () => { if (d.contains($('toast'))) document.body.append($('toast')); d.remove(); d.done?.(); };
  document.body.append(d);
  d.showModal();
  return d;
}

/** Spørg om en tekst (value er sat) eller et ja. Giver teksten eller true, og null ved fortryd. */
const ask = (title, { text, value, ok = 'OK', danger = false }) => new Promise((resolve) => {
  let answer = null;
  const input = value != null && h('input', { value, 'aria-label': title, maxLength: 80 });
  const form = h('form', { className: 'sheet-in', style: 'padding:0', onsubmit: (e) => { e.preventDefault(); answer = input ? input.value.trim() : true; d.close(); } },
    input, h('div', { className: 'btns' }, button('Fortryd', () => d.close()), h('button', { className: `btn ${danger ? 'danger' : 'primary'}` }, ok)));
  const d = sheet(title, text && h('p', {}, text), form);
  d.done = () => resolve(answer);
  if (input) { input.focus(); input.select(); }
});

const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { return; } };
const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
function when(iso) {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? `i dag kl. ${time}` : `${d.toLocaleDateString('da-DK', { day: 'numeric', month: 'short', year: 'numeric' })} kl. ${time}`;
}
function download(canvas, name) {
  const a = h('a', { href: canvas.toDataURL('image/png'), download: `${(name || 'qr').replace(/[^\wæøåÆØÅ -]+/g, '')}.png` });
  document.body.append(a); a.click(); a.remove();
}
const copy = (text) => navigator.clipboard.writeText(text).then(() => toast('Kopieret'), () => toast('Kunne ikke kopiere', true));

// ── Database ────────────────────────────────────────────────────────────────────────────────────
async function rest(path, method = 'GET', body = undefined, prefer = 'return=representation', ms = SAVE_MS) {
  const r = await sso.fetchWithSso(API + path, {
    method, body: body && JSON.stringify(body), signal: AbortSignal.timeout?.(ms),
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Prefer: prefer },
  });
  const text = await r.text();
  if (!r.ok) throw new Error(text || `HTTP ${r.status}`);
  return text ? JSON.parse(text) : null;
}
const rpc = (fn, args) => rest(`rpc/${fn}`, 'POST', args, undefined, LOOKUP_MS);
const is = (v) => `eq.${encodeURIComponent(v)}`;
const NO_ROWS = 'nul rækker';
/** Ret: uden adgang svarer databasen med nul rækker og ingen fejl, så svaret tjekkes. */
async function change(id, body) {
  const rows = await rest(`qr_codes?id=${is(id)}&select=${FIELDS}`, 'PATCH', body);
  if (!rows?.length) throw new Error(NO_ROWS);
  return rows[0];
}
/** Kør en ændring, og vis en fejl, hvis den ikke nåede databasen. */
async function attempt(what, run) {
  try { await run(); return true; } catch (e) { console.warn(what, e); toast(`${what}. ${e.message === NO_ROWS ? 'Den er slettet, eller du har ikke adgang til at rette den.' : 'Tjek nettet, og prøv igen.'}`, true); return false; }
}

let { codes, folders } = load(CACHE, { codes: [], folders: [] });
const picked = new Set(); // valgt til print
const remember = () => save(CACHE, { codes, folders });
let pulling = null;
const pull = () => (pulling ??= fetchAll().finally(() => { pulling = null; }));
async function fetchAll() {
  if (!sso.getToken()) return;
  try {
    const [c, f] = await Promise.all([rest(`qr_codes?select=${FIELDS}&deleted_at=is.null&order=created_at.desc`), rest('qr_sections?select=name&order=created_at')]);
    codes = c; folders = f.map((x) => x.name);
    remember();
    $('load-error').hidden = true;
  } catch (e) { console.warn('hent', e); $('load-error').hidden = false; }
  renderCodes();
}
const keep = (row) => { codes = [row, ...codes.filter((c) => c.id !== row.id)].sort((a, b) => b.created_at.localeCompare(a.created_at)); remember(); renderCodes(); };
const allFolders = () => [...new Set([...folders, ...codes.map((c) => c.section).filter(Boolean)])];
async function addFolder(name) {
  if (!name || folders.includes(name)) return;
  await rest('qr_sections?on_conflict=name', 'POST', { name }, 'resolution=ignore-duplicates');
  folders.push(name); remember();
}
function deviceId() {
  let id = load('qr_device', null);
  if (!id) { id = `dev_${crypto.randomUUID().slice(0, 18)}`; save('qr_device', id); }
  return id;
}

// ── Koder ───────────────────────────────────────────────────────────────────────────────────────
const drawn = new Map(); // koden tegnes én gang pr. udseende
function picture(c, size = 180) {
  const key = [c.data, c.ecl, c.fg, c.bg, size].join('|');
  if (!drawn.has(key)) { try { drawn.set(key, qrCanvas({ ...c, size }).toDataURL()); } catch { drawn.set(key, ''); } }
  return h('img', { src: drawn.get(key), alt: '' });
}
const counted = (c) => c.type === 'activity';
const leadsTo = (c) => (counted(c) ? c.target : c.data);
const tally = (c) => (c.scan_count ? `${c.scan_count} ${c.scan_count === 1 ? 'scanning' : 'scanninger'}${c.last_scan ? `, senest ${when(c.last_scan)}` : ''}` : 'Ikke scannet endnu');

function renderCodes() {
  const q = $('search').value.trim().toLowerCase();
  $('search').hidden = codes.length < 9;
  const shown = q ? codes.filter((c) => [c.name, c.description, c.section, leadsTo(c)].join(' ').toLowerCase().includes(q)) : codes;
  const names = [...(q ? [...new Set(shown.map((c) => c.section).filter(Boolean))] : allFolders()), ''];
  const closed = new Set(load('qr_lukket', []));
  $('gallery').replaceChildren(...(codes.length || folders.length ? names.map((name) => {
    const items = shown.filter((c) => (c.section || '') === name);
    if (!name && !items.length) return null;
    const list = items.length ? h('ul', { className: 'codes' }, items.map(codeRow)) : h('p', { className: 'hint' }, 'Mappen er tom.');
    if (!name && names.length === 1) return list; // ingen mapper endnu
    const box = h('details', { className: 'folder', open: !!q || !closed.has(name) },
      h('summary', {}, icon('right'), h('h2', {}, name || 'Uden mappe'), h('small', {}, String(items.length))), list,
      name && !q && office() && h('div', { className: 'folder-tools' }, button('Omdøb mappen', () => renameFolder(name), { cls: 'linkish' }), !items.length && button('Slet mappen', () => dropFolder(name), { cls: 'linkish' })));
    box.ontoggle = () => { const c = new Set(load('qr_lukket', [])); if (box.open) c.delete(name); else c.add(name); if (!q) save('qr_lukket', [...c]); };
    if (!office()) return box;
    box.ondragover = (e) => { e.preventDefault(); box.classList.add('drop'); };
    box.ondragleave = (e) => { if (!box.contains(e.relatedTarget)) box.classList.remove('drop'); };
    box.ondrop = (e) => { e.preventDefault(); box.classList.remove('drop'); moveTo(e.dataTransfer.getData('text/plain'), name); };
    return box;
  }).filter(Boolean) : [h('div', { className: 'empty' }, h('p', {}, 'Her ligger de koder, du gemmer: til skilte, zoner, playlister og tilbud.'), button('Lav den første kode', () => go('generator'), { name: 'plus', cls: 'btn primary' }))]));
  if (q && !shown.length) $('gallery').append(h('p', { className: 'hint' }, 'Ingen koder passer til søgningen.'));
  $('folders').replaceChildren(...allFolders().map((f) => h('option', { value: f })));
  renderPicked();
}

function codeRow(c) {
  const tick = h('input', { type: 'checkbox', checked: picked.has(c.id), ariaLabel: `Vælg ${c.name} til print`, onchange: () => { if (tick.checked) picked.add(c.id); else picked.delete(c.id); renderPicked(); } });
  return h('li', { className: 'code', draggable: office(), ondragstart: (e) => e.dataTransfer.setData('text/plain', c.id) },
    h('label', {}, tick),
    button([picture(c), h('span', {}, h('b', {}, c.name || 'Uden navn'), h('em', {}, c.description || leadsTo(c) || 'Intet link'), counted(c) && h('small', {}, tally(c)))], () => openCode(c.id), { cls: '' }));
}

function renderPicked() {
  for (const id of picked) if (!codes.some((c) => c.id === id)) picked.delete(id);
  $('selbar').hidden = !picked.size || view !== 'saved';
  $('sel-count').textContent = `${picked.size} valgt`;
}

function openCode(id) {
  const c = codes.find((x) => x.id === id);
  if (!c) return;
  const to = leadsTo(c);
  const row = (name, label, run, cls = '') => button(label, run, { name, cls });
  const next = (run) => () => { d.close(); run(); };
  const d = sheet(c.name || 'Uden navn',
    h('div', { className: 'paper' }, picture(c, 360)),
    c.description && h('p', {}, c.description),
    to && h('p', { className: 'where' }, isLink(to) ? h('a', { href: to, target: '_blank', rel: 'noopener' }, to) : to),
    counted(c) && h('p', { className: 'muted' }, tally(c)),
    h('div', { className: 'rows' },
      row('print', 'Print', next(() => printSetup([c]))),
      row('download', 'Hent billede', () => download(qrCanvas(c), c.name)),
      row('card', 'Lav kort i kreditkortstørrelse', next(() => showCard(c))),
      row('nfc', 'Skriv på et NFC-tag', next(() => writeTag(c))),
      row('copy', isLink(c.data) ? 'Kopiér linket' : 'Kopiér teksten', () => copy(c.data)),
      office() && row('pencil', 'Ret', next(() => edit(c))),
      office() && row('folder', 'Flyt til en mappe', next(() => pickFolder(c))),
      counted(c) && row('list', 'Se scanninger', next(() => showLog(c))),
      office() && counted(c) && c.scan_count > 0 && row('reset', 'Nulstil tælleren', next(() => resetCount(c))),
      office() && row('trash', 'Slet koden', next(() => removeCode(c)), 'is-danger')));
}

async function removeCode(c) {
  if (!await ask(`Slet «${c.name}»?`, { text: counted(c) ? 'Koden holder op med at virke alle steder, hvor den hænger. Den kan hentes tilbage under «Slettede koder» nederst på siden.' : 'Koden forsvinder herfra. Printede koder virker stadig. Den kan hentes tilbage under «Slettede koder» nederst på siden.', ok: 'Slet', danger: true })) return;
  if (await attempt('Koden blev ikke slettet', () => change(c.id, { deleted_at: new Date().toISOString() }))) { codes = codes.filter((x) => x.id !== c.id); remember(); renderCodes(); toast('Slettet'); }
}
async function showDeleted() {
  const box = h('div', { className: 'rows' });
  const text = h('p', { className: 'muted', role: 'status' }, 'Henter …');
  const d = sheet('Slettede koder', text, box);
  try {
    const rows = await rest(`qr_codes?select=${FIELDS}&deleted_at=not.is.null&order=deleted_at.desc`);
    text.textContent = rows.length ? 'Tryk på en kode for at hente den tilbage. Så virker den igen, hvor den hænger.' : 'Der er ingen slettede koder.';
    box.append(...rows.map((c) => button(c.name || 'Uden navn', async () => {
      if (await attempt('Koden blev ikke hentet tilbage', async () => keep(await change(c.id, { deleted_at: null })))) { d.close(); toast(`«${c.name}» er hentet tilbage`); }
    }, { name: 'reset', cls: '' })));
  } catch { text.textContent = 'Kunne ikke hentes. Tjek nettet, og prøv igen.'; }
}
async function resetCount(c) {
  if (!await ask('Nulstil tælleren?', { text: `Alle ${c.scan_count} scanninger af «${c.name}» slettes.`, ok: 'Nulstil', danger: true })) return;
  await attempt('Tælleren blev ikke nulstillet', async () => { await rest(`qr_scans?qr_id=${is(c.id)}`, 'DELETE'); keep(await change(c.id, { scan_count: 0, last_scan: null })); toast('Tælleren er nulstillet'); });
}
async function moveTo(id, name) {
  const c = codes.find((x) => x.id === id);
  if (!c || (c.section || '') === name) return;
  await attempt('Koden blev ikke flyttet', async () => { await addFolder(name); keep(await change(id, { section: name })); toast(name ? `Flyttet til ${name}` : 'Flyttet ud af mappen'); });
}
function pickFolder(c) {
  const row = (label, run) => button(label, () => { d.close(); run(); }, { name: 'folder', cls: '' });
  const d = sheet('Flyt til en mappe', h('div', { className: 'rows' },
    allFolders().filter((f) => f !== c.section).map((f) => row(f, () => moveTo(c.id, f))),
    c.section && row('Uden mappe', () => moveTo(c.id, '')),
    button('Ny mappe …', async () => { d.close(); const n = await ask('Ny mappe', { value: '', ok: 'Flyt' }); if (n) moveTo(c.id, n); }, { name: 'plus', cls: '' })));
}
async function newFolder() {
  const n = await ask('Ny mappe', { value: '', ok: 'Opret' });
  if (n && await attempt('Mappen blev ikke oprettet', () => addFolder(n))) renderCodes();
}
async function renameFolder(old) {
  const n = await ask('Omdøb mappen', { value: old, ok: 'Gem' });
  if (!n || n === old) return;
  await attempt('Mappen blev ikke omdøbt', async () => {
    await addFolder(n);
    await rest(`qr_codes?section=${is(old)}`, 'PATCH', { section: n });
    await rest(`qr_sections?name=${is(old)}`, 'DELETE');
  });
  pull();
}
async function dropFolder(name) {
  if (await attempt('Mappen blev ikke slettet', () => rest(`qr_sections?name=${is(name)}`, 'DELETE'))) { folders = folders.filter((f) => f !== name); remember(); renderCodes(); }
}

async function showLog(c) {
  const list = h('ul', { className: 'log' }, h('li', {}, 'Henter …'));
  sheet('Scanninger', h('p', { className: 'muted' }, `${c.name}: ${tally(c)}`), list);
  try {
    const rows = await rest(`qr_scans?qr_id=${is(c.id)}&select=scanned_at,source,device_id&order=scanned_at.desc&limit=500`);
    list.replaceChildren(...(rows.length ? rows.map((s) => h('li', {}, when(s.scanned_at), h('span', {}, s.device_id === deviceId() ? 'Denne telefon' : s.source === 'scanner' ? 'Scannet her på siden' : 'Telefonens kamera'))) : [h('li', {}, 'Ingen scanninger endnu')]));
  } catch { list.replaceChildren(h('li', {}, 'Kunne ikke hentes. Tjek nettet, og prøv igen.')); }
}

async function showCard(c) {
  const box = h('div', { className: 'paper is-card' }, h('p', {}, 'Tegner kortet …'));
  const get = button('Hent kortet', () => download(canvas, `${c.name} kort`), { name: 'download', cls: 'btn primary', disabled: true });
  sheet('Kort i kreditkortstørrelse', box, h('p', { className: 'muted' }, '85,6 × 54 mm i 600 dpi, klar til en kortprinter eller et trykkeri.'), get);
  const canvas = await cardCanvas(c);
  box.replaceChildren(h('img', { src: canvas.toDataURL(), alt: `Kortet til ${c.name}` }));
  get.disabled = false;
}

/** Skriv kodens link på et NFC-tag, så det virker som QR-koden. Kun Chrome på Android kan skrive tags. */
function writeTag(c) {
  if (!isLink(c.data)) { toast('Kun links kan ligge på et NFC-tag', true); return; }
  if (nfcSupport() !== 'yes') {
    sheet('Skriv på et NFC-tag', h('p', {}, 'Den her telefon kan ikke skrive tags fra browseren. Åbn siden i Chrome på en Android-telefon med NFC, eller kopiér linket, og skriv det med en NFC-app.'), button('Kopiér linket', () => copy(c.data), { name: 'copy', cls: 'btn primary' }));
    return;
  }
  let stop = new AbortController();
  const box = h('div', { className: 'tell', role: 'status', style: 'margin:0 auto' });
  const say = (title, text, ...buttons) => box.replaceChildren(icon('nfc'), h('b', {}, title), text && h('p', {}, text), ...buttons);
  const d = sheet('Skriv på et NFC-tag', box);
  d.done = () => stop.abort();
  const write = (overwrite) => {
    stop.abort(); stop = new AbortController();
    say('Hold telefonen mod tagget', 'Hold den stille, til den vibrerer.');
    writeNfc(c.data, overwrite, stop.signal).then(() => { navigator.vibrate?.(120); say('Tagget er skrevet', 'Det åbner det samme som QR-koden.', button('Skriv et til', () => write(false)), button('Færdig', () => d.close(), { cls: 'btn primary' })); }, (e) => {
      if (e.name === 'AbortError') return;
      if (e.name === 'NotAllowedError' && !overwrite) say('Der er allerede noget på tagget', 'Tag et nyt tag, eller skriv oven i det gamle.', button('Prøv et nyt tag', () => write(false), { cls: 'btn primary' }), button('Skriv oven i', () => write(true)));
      else say('Tagget blev ikke skrevet', 'Tjek, at NFC er slået til i telefonens indstillinger, og hold telefonen stille.', button('Prøv igen', () => write(overwrite), { cls: 'btn primary' }));
    });
  };
  write(false);
}

function printSetup(items) {
  const same = [...new Set(items.map((c) => c.section))];
  const title = h('input', { value: items.length === 1 ? items[0].name : same.length === 1 && same[0] ? same[0] : 'QR-koder' });
  const sub = h('input', { placeholder: 'Fx sommerfest 2027' });
  const per = h('select', {}, [[1, '1, meget stor'], [2, '2, stor'], [4, '4'], [6, '6'], [9, '9, lille']].map(([value, label]) => h('option', { value }, label)));
  per.value = String([1, 2, 4, 6, 9].find((n) => n >= items.length) || 9);
  const text = h('input', { type: 'checkbox', checked: true });
  const field = (label, input) => h('label', { className: 'field' }, h('span', {}, label), input);
  const d = sheet(items.length === 1 ? 'Print koden' : `Print ${items.length} koder`, field('Overskrift', title), field('Under overskriften', sub), field('Koder pr. side', per),
    h('label', { className: 'check' }, text, 'Vis tekst og link under koden'),
    button('Print eller gem som PDF', () => { d.close(); printCodes(items, { perPage: +per.value, title: title.value.trim(), subtitle: sub.value.trim(), withText: text.checked }); }, { name: 'print', cls: 'btn primary' }));
}

// ── Ny kode ─────────────────────────────────────────────────────────────────────────────────────
const form = $('form');
let editing = null;   // koden, der rettes
let draft = '';       // id til en ny kode med tæller (linket indeholder det)
let waiting = false;  // gem, når der er logget ind
const newId = () => `qr_${Date.now().toString(36)}${crypto.randomUUID().slice(0, 5)}`;

function values() {
  return toRow(Object.fromEntries(new FormData(form)), editing, editing?.id || (draft ||= newId()));
}
function preview() {
  const v = values();
  const note = $('form-note');
  let text = '';
  let img = null;
  if (v.data) {
    const unsaved = counted(v) && !(editing && counted(editing)); // linket findes først, når koden er gemt
    try { const c = qrCanvas({ ...v, size: 520 }); img = h('img', { src: (unsaved ? stamp(c, 'Virker først, når den er gemt') : c).toDataURL(), alt: unsaved ? 'QR-koden virker først, når den er gemt' : 'QR-koden' }); } catch { text = 'Teksten er for lang til en QR-kode. Gør den kortere, eller brug et link.'; }
    if (img && contrast(v.fg, v.bg) < 3) text = 'Farverne ligner hinanden for meget. Telefoner kan ikke læse koden.';
  }
  $('preview').replaceChildren(img || h('p', {}, 'Skriv et link, så tegnes koden her'));
  $('preview').style.background = v.bg;
  note.hidden = !text; note.textContent = text; note.className = `note${text ? ' is-error' : ''}`;
  const to = v.target || v.data;
  $('try').hidden = !isLink(to);
  if (isLink(to)) $('try').href = to;
  return !!img;
}
function fill(c) {
  editing = c; draft = '';
  form.reset();
  form.querySelector('[name=type][value=simple]').disabled = !!c && counted(c); // en printet kode med tæller skal blive ved med at være det
  $('type-locked').hidden = !c || !counted(c);
  if (c) for (const [k, v] of Object.entries({ ...c, where: leadsTo(c) })) { const f = form.elements[k]; if (f) f.value = v ?? ''; }
  $('form-title').textContent = c ? `Ret «${c.name}»` : 'Ny kode';
  $('form-title').classList.toggle('sr', !c);
  $('btn-save').textContent = c ? 'Gem ændringer' : 'Gem koden';
  $('btn-cancel').hidden = !c;
  preview();
}
/** Hentes frisk, så der aldrig rettes oven i en gammel udgave. */
const edit = (c) => attempt('Koden kunne ikke åbnes', async () => {
  const [row] = await rest(`qr_codes?id=${is(c.id)}&deleted_at=is.null&select=${FIELDS}`);
  if (!row) throw new Error(NO_ROWS);
  keep(row); fill(row); go('generator');
});
async function storeEdit(v) {
  const diff = changes(v, editing);
  return Object.keys(diff).length ? change(v.id, diff) : editing;
}
/** Gik svaret tabt ved sidste forsøg, ligger koden der allerede: så rettes den i stedet. */
const storeNew = (v) => rest(`qr_codes?select=${FIELDS}`, 'POST', { ...v, device_id: deviceId() }).then((rows) => rows[0], (e) => { if (!e.message.includes('23505')) throw e; return change(v.id, v); });

async function store() {
  const v = values();
  if (!v.data) { toast('Skriv et link eller en tekst først', true); $('qr-data').focus(); return null; }
  if (!preview()) return null;
  if (!sso.getToken()) { waiting = true; go('saved'); return null; } // login-skærmen kommer frem; gemmes bagefter
  $('btn-save').disabled = true;
  let row = null;
  await attempt('Koden blev ikke gemt', async () => {
    await addFolder(v.section);
    row = await (editing ? storeEdit(v) : storeNew(v));
    keep(row);
  });
  $('btn-save').disabled = false;
  return row;
}
async function storeAndShow() {
  const row = await store();
  if (!row) return;
  fill(null); go('saved'); openCode(row.id); toast('Gemt');
}

// ── Scan ────────────────────────────────────────────────────────────────────────────────────────
let mode = load('qr_scan_med', 'qr');
let nfcStop = null;
let busy = false;
let last = { text: '', at: 0 };
const tell = (name, title, text, ...more) => $('stage').replaceChildren(h('div', { className: 'tell', role: 'status' }, icon(name), h('b', {}, title), text && h('p', {}, text), ...more));

function stopScan() {
  stopCamera();
  nfcStop?.abort(); nfcStop = null;
  $('stage').classList.remove('is-live');
  $('cam').hidden = true;
}
async function startScan(m = mode) {
  stopScan();
  mode = m; save('qr_scan_med', m);
  document.querySelectorAll('.modes button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
  if (m === 'photo') {
    tell('image', 'Læs en kode fra et billede', 'Godt til små koder: telefonens kamera stiller skarpere end siden kan.', button('Vælg eller tag et billede', () => $('photo').click(), { cls: 'btn primary' }));
    return;
  }
  if (m === 'nfc') {
    if (nfcSupport() !== 'yes') { tell('nfc', 'NFC på siden kræver Chrome på Android', 'iPhone læser selv tags: hold toppen af telefonen mod tagget, og tryk på beskeden, der dukker op.'); return; }
    tell('nfc', 'Hold telefonen mod tagget');
    nfcStop = new AbortController();
    readNfc((t) => (t ? onScan(t) : toast('Tagget er tomt eller kunne ikke læses', true)), nfcStop.signal)
      .catch((e) => { if (e.name !== 'AbortError') tell('nfc', 'NFC er slået fra', 'Slå NFC til i telefonens indstillinger, og giv siden lov.', button('Prøv igen', () => startScan('nfc'), { cls: 'btn primary' })); });
    return;
  }
  tell('camera', 'Starter kameraet …');
  try {
    const can = await startCamera($('stage'), onScan);
    if (!can) return;
    $('stage').classList.add('is-live');
    $('zoom-box').hidden = !can.zoom;
    if (can.zoom) Object.assign($('zoom'), { min: can.zoom.min, max: can.zoom.max, step: can.zoom.step || 0.1, value: can.zoom.min });
    $('btn-light').hidden = !can.torch;
    $('cam').hidden = !can.zoom && !can.torch;
  } catch (e) {
    const denied = e.name === 'NotAllowedError';
    tell('camera', denied ? 'Siden må ikke bruge kameraet' : 'Kameraet kunne ikke startes', denied ? 'Giv lov i telefonens indstillinger, eller vælg «Billede».' : 'Luk andre apps, der bruger kameraet, eller vælg «Billede».', button('Prøv igen', () => startScan('qr'), { cls: 'btn primary' }));
  }
}

/** Hvad er det, der er scannet? { title, facts, open, label } */
async function understand(raw) {
  const t = raw.trim();
  const lookup = () => toast('Slår op …', false, LOOKUP_MS);
  const gear = t.match(/^https?:\/\/gear\.eventday\.dk\/q\/([A-Z0-9-]+)/i);
  if (gear) {
    lookup();
    const [g] = await rest(`gear_qr_v?qr_code=${is(gear[1].toUpperCase())}&select=label,activity_name,location,out_of_service,out_of_service_reason`, 'GET', undefined, undefined, LOOKUP_MS).catch(() => []);
    return { title: g?.label || 'Gear', open: t, label: 'Åbn i GEAR', facts: [['Kode', gear[1].toUpperCase()], ['Aktivitet', g?.activity_name], ['Lager', g?.location], ['Fejl', g?.out_of_service && (g.out_of_service_reason || 'Ude af drift')]] };
  }
  const id = t.match(/[?&]a=(\w+)/)?.[1];
  if (id) lookup();
  const [act, n] = id ? await Promise.all([rpc('qr_resolve_activity', { p_id: id }), rpc('qr_log_scan', { p_qr_id: id, p_source: 'scanner', p_device_id: deviceId() })].map((p) => p.catch(() => null))) : [];
  if (act) {
    const mine = codes.find((c) => c.id === id);
    if (mine && n != null) keep({ ...mine, scan_count: n, last_scan: new Date().toISOString() });
    return { title: act.name || 'Kode med tæller', open: isLink(act.target) ? act.target : null, facts: [['Tekst', act.description], ['Fører til', act.target], ['Scanninger', String(n ?? act.scan_count)]] };
  }
  if (isLink(t)) return { title: 'Link', open: t, facts: [['Fører til', t]] };
  const line = (re) => t.match(re)?.[1]?.trim();
  if (/^WIFI:/i.test(t)) {
    const f = (k) => t.match(new RegExp(`[:;]${k}:((?:\\\\.|[^;\\\\])*)`, 'i'))?.[1].replace(/\\(.)/g, '$1');
    return { title: 'Wi-Fi', facts: [['Netværk', f('S')], ['Kode', f('P')], ['Sikkerhed', f('T') || 'Åbent']] };
  }
  if (/^BEGIN:VCARD/i.test(t)) return { title: line(/^FN[^:\n]*:(.+)/im) || 'Kontakt', facts: [['Telefon', line(/^TEL[^:\n]*:(.+)/im)], ['Mail', line(/^EMAIL[^:\n]*:(.+)/im)], ['Firma', line(/^ORG[^:\n]*:(.+)/im)]] };
  if (/^BEGIN:V(EVENT|CALENDAR)/i.test(t)) return { title: line(/^SUMMARY[^:\n]*:(.+)/im) || 'Begivenhed', facts: [['Begynder', line(/^DTSTART[^:\n]*:(.+)/im)], ['Sted', line(/^LOCATION[^:\n]*:(.+)/im)]] };
  if (/^tel:/i.test(t)) return { title: 'Telefonnummer', open: t, label: 'Ring op', facts: [['Nummer', t.slice(4)]] };
  if (/^mailto:/i.test(t)) return { title: 'Mailadresse', open: t, label: 'Skriv en mail', facts: [['Til', t.slice(7)]] };
  if (/^sms(to)?:/i.test(t)) { const [to, ...msg] = t.replace(/^sms(to)?:/i, '').split(':'); return { title: 'Sms', open: `sms:${to}`, label: 'Skriv sms', facts: [['Til', to], ['Besked', msg.join(':')]] }; }
  if (/^geo:/i.test(t)) { const c = t.slice(4).split('?')[0]; return { title: 'Sted', open: `https://www.google.com/maps?q=${encodeURIComponent(c)}`, label: 'Vis på kort', facts: [['Koordinater', c]] }; }
  if (/^otpauth:/i.test(t)) return { title: 'Nøgle til totrinslogin', secret: true, facts: [['Indhold', 'Vises ikke her. Scan den i din login-app.']] };
  return { title: 'Tekst', facts: [['Indhold', raw]] };
}

async function onScan(text) {
  if (busy || (text === last.text && Date.now() - last.at < 3000)) { if (!busy) last.at = Date.now(); return; }
  busy = true;
  navigator.vibrate?.(80);
  const x = await understand(text);
  $('toast').classList.remove('show');
  const d = sheet(x.title,
    h('dl', { className: 'facts' }, x.facts.filter(([, v]) => v).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
    x.open && h('a', { className: 'btn primary', href: x.open, target: '_blank', rel: 'noopener' }, x.label || 'Åbn', icon('out')),
    h('div', { className: 'btns' }, !x.secret && button('Kopiér', () => copy(text), { name: 'copy' }),
      !x.secret && button('Gem som kode', () => { d.close(); fill(null); form.elements.where.value = text; preview(); go('generator'); $('qr-name').focus(); }, { name: 'plus' })),
    button('Scan igen', () => d.close(), { name: 'qr' }));
  d.done = () => { busy = false; last = { text, at: Date.now() }; };
}

// ── Backup ──────────────────────────────────────────────────────────────────────────────────────
function backup() {
  const file = h('input', { type: 'file', accept: 'application/json', hidden: true, onchange: () => { const f = file.files[0]; if (f) f.text().then(restore); d.close(); } });
  const d = sheet('Backup', h('p', {}, 'Koderne ligger i den fælles database, så de er ens på alle telefoner og computere. En backup er en ekstra kopi som fil.'),
    button('Hent en backup', () => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(codes, null, 2)], { type: 'application/json' }));
      const a = h('a', { href: url, download: `qr-backup-${new Date().toISOString().slice(0, 10)}.json` });
      a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, { name: 'download', cls: 'btn primary', disabled: !codes.length }),
    button('Læg en backup ind', () => file.click()), file);
}
/** Læg koder fra en fil i databasen. Koder, der allerede findes, røres ikke. Kun kendte felter tages med. */
async function restore(text) {
  let rows;
  try {
    rows = JSON.parse(text).filter((x) => /^[\w-]{1,64}$/.test(x.id) && x.data && !codes.some((c) => c.id === x.id)).map((x) => ({
      id: x.id, type: x.type === 'activity' ? 'activity' : 'simple', name: String(x.name || ''), section: String(x.section || ''), data: String(x.data), description: String(x.description || ''), target: String(x.target || ''),
      size: Number(x.size) || 300, ecl: 'LMQH'.includes(x.ecl) ? x.ecl : 'M', fg: /^#[0-9a-f]{6}$/i.test(x.fg) ? x.fg : '#000000', bg: /^#[0-9a-f]{6}$/i.test(x.bg) ? x.bg : '#ffffff', device_id: deviceId() }));
  } catch { toast('Filen er ikke en backup herfra', true); return; }
  let added = [];
  if (rows.length && !await attempt('Backuppen blev ikke lagt ind', async () => { added = await rest('qr_codes?select=id', 'POST', rows, 'resolution=ignore-duplicates,return=representation'); })) return;
  if (!added.length) { toast('Alle koder i filen findes allerede, eller ligger under «Slettede koder»'); return; }
  await pull(); toast(`${added.length} ${added.length === 1 ? 'kode' : 'koder'} lagt ind`);
}

// ── Sider ───────────────────────────────────────────────────────────────────────────────────────
const VIS = { saved: 'koder', generator: 'ny', scanner: 'scan' };
let view = '';
let checkLogin = null;
function go(name, push = true) {
  if (name === view) return;
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  view = name;
  document.querySelectorAll('.tab').forEach((t) => { const on = t.dataset.tab === name; t.classList.toggle('active', on); if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current'); });
  document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== `panel-${name}`; });
  if (push) history.pushState({}, '', `?vis=${VIS[name]}`);
  window.scrollTo(0, 0);
  if (name === 'scanner' && sso.getToken()) startScan(); else stopScan();
  renderPicked();
  checkLogin?.();
}
const fromUrl = () => { const v = new URLSearchParams(location.search).get('vis'); return Object.keys(VIS).find((k) => VIS[k] === v) || (sso.getToken() ? 'saved' : 'generator'); };

/** Logget ind eller ud. Uden login må telefonen ikke huske koderne: den kan være lånt ud. */
let inside = null;
function syncLogin() {
  const on = !!sso.getToken();
  if (on === inside) return;
  inside = on;
  $('btn-backup').hidden = !on;
  $('btn-deleted').hidden = !office();
  if (!on) {
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    stopScan();
    localStorage.removeItem(CACHE);
    codes = []; folders = []; picked.clear();
    renderCodes();
    return;
  }
  const pulled = pull();
  if (view === 'scanner') startScan();
  if (waiting) { waiting = false; pulled.then(storeAndShow); }
}

function start() {
  document.querySelectorAll('.tab, [data-go]').forEach((b) => { b.onclick = () => { if (b.dataset.go) fill(null); go(b.dataset.tab || b.dataset.go); }; });
  document.querySelectorAll('.modes button').forEach((b) => { b.onclick = () => startScan(b.dataset.mode); });
  window.onpopstate = () => go(fromUrl(), false);
  $('btn-folder').onclick = newFolder;
  $('btn-reload').onclick = pull;
  $('btn-backup').onclick = backup;
  $('btn-deleted').onclick = showDeleted;
  $('search').oninput = renderCodes;
  $('btn-unselect').onclick = () => { picked.clear(); renderCodes(); };
  $('btn-print').onclick = () => printSetup(codes.filter((c) => picked.has(c.id)));
  form.oninput = preview;
  form.onsubmit = (e) => { e.preventDefault(); storeAndShow(); };
  $('btn-cancel').onclick = () => { fill(null); go('saved'); };
  // En kode med tæller virker først, når den er gemt
  $('btn-download').onclick = async () => { const v = values(); if (!v.data) { toast('Skriv et link eller en tekst først', true); return; } if (v.type === 'activity') { const row = await store(); if (row) { download(qrCanvas(row), row.name); fill(row); } } else if (preview()) download(qrCanvas(v), v.name); };
  $('zoom').oninput = (e) => setCamera({ zoom: Number(e.target.value) });
  $('btn-light').onclick = async (e) => { const b = e.currentTarget; const on = b.getAttribute('aria-pressed') !== 'true'; if (await setCamera({ torch: on })) b.setAttribute('aria-pressed', String(on)); else toast('Lygten kan ikke bruges', true); };
  $('photo').onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    toast('Læser billedet …', false, 15000);
    const text = await decodePhoto(f).catch(() => null);
    if (text) { last.text = ''; onScan(text); } else toast('Der er ingen QR-kode på billedet', true);
  };
  document.addEventListener('visibilitychange', () => {
    if (!sso.getToken()) return;
    if (!document.hidden) pull(); // en kollega kan have rettet noget imens
    if (view === 'scanner') { if (document.hidden) stopScan(); else startScan(); }
  });
  window.addEventListener('pagehide', stopScan);

  fill(null);
  renderCodes();
  // «Ny kode» er åben for alle (koden tegnes kun på telefonen). Koder og Scan kræver login.
  const gate = sso.requireLogin(null, { isPublic: () => (view || fromUrl()) === 'generator', backLabel: 'Lav en kode uden at logge ind', onBack: () => { waiting = false; go('generator'); } });
  checkLogin = () => { gate(); syncLogin(); };
  sso.onChange(syncLogin);
  syncLogin();
  go(fromUrl(), false);
}

if (!document.documentElement.classList.contains('visit')) start(); // gæster er på vej til guest.html
