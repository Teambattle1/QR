// Passer på de printede koder. Kør: node --test tests/*.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { asLink, changes, toRow } from '../code.js';

const form = (more) => ({ type: 'simple', where: 'https://a.dk', name: 'Zone 1', section: '', description: '', size: '300', ecl: 'M', fg: '#000000', bg: '#ffffff', ...more });
const printed = { id: 'qr_1', type: 'activity', name: 'Zone 1', section: null, description: '', target: 'https://a.dk', data: 'https://games.eventday.dk/qrcode?a=qr_1&to=https%3A%2F%2Fa.dk', size: 300, ecl: 'M', fg: '#000000', bg: '#ffffff', scan_count: 7 };

test('en rettet kode med tæller beholder type og adresse', () => {
  const row = toRow(form({ type: 'simple', where: 'b.dk' }), printed, 'qr_1');
  assert.deepEqual(changes(row, printed), { target: 'https://b.dk' });
});

test('kun ændrede felter gemmes', () => {
  assert.deepEqual(changes(toRow(form({ type: 'activity', name: 'Zone 2' }), printed, 'qr_1'), printed), { name: 'Zone 2' });
});

test('en ny kode med tæller peger på qr.eventday.dk', () => {
  assert.equal(toRow(form({ type: 'activity' }), null, 'qr_2').data, 'https://qr.eventday.dk/?a=qr_2');
  assert.equal(toRow(form({ type: 'activity', where: '' }), null, 'qr_2').data, '');
});

/** Kør gæstesiden med en falsk database. `answer` er svaret på opslaget, eller en fejl. */
async function scan(search, answer) {
  const el = () => ({ textContent: '', hidden: false });
  const page = { name: el(), desc: el(), text: el(), again: el() };
  const out = { page, calls: [], to: '' };
  const script = readFileSync(new URL('../guest.html', import.meta.url), 'utf8').match(/<script>([\s\S]*)<\/script>/)[1];
  vm.runInNewContext(script, {
    URL, URLSearchParams, AbortController, clearTimeout,
    setTimeout: (run, ms) => setTimeout(run, ms === 1000 ? 0 : ms).unref?.(), // ingen pause mellem forsøgene
    document: { getElementById: (id) => page[id] },
    location: { search, replace: (to) => { out.to = to; } },
    localStorage: { getItem: () => null, setItem() {} },
    fetch: async (url) => {
      const fn = url.split('/').pop();
      out.calls.push(fn);
      const value = fn === 'qr_log_scan' ? 1 : answer(out.calls.filter((c) => c === fn).length);
      return { ok: true, json: async () => value };
    },
  });
  for (let i = 0; i < 100 && !out.to && page.name.textContent === 'Åbner …'; i++) await new Promise((r) => { setTimeout(r, 5); });
  return out;
}
const down = () => { throw new Error('net'); };
const code = (target) => () => ({ id: 'qr_1', name: 'Zone 1', description: '', target });

test('en gæst sendes til linket i databasen, også fra en gammel printet kode', async () => {
  const r = await scan('?a=qr_1&to=https%3A%2F%2Fold.eventday.dk%2F', code('https://ny.dk/x'));
  assert.equal(r.to, 'https://ny.dk/x');
  assert.deepEqual(r.calls, ['qr_log_scan', 'qr_resolve_activity']);
});

test('dårligt net prøves igen og siger aldrig «ikke i brug»', async () => {
  assert.equal((await scan('?a=qr_1', (n) => (n < 3 ? down() : code('https://ny.dk')()))).to, 'https://ny.dk');
  const r = await scan('?a=qr_1', down);
  assert.equal(r.to, '');
  assert.equal(r.page.name.textContent, 'Dårligt net');
  assert.equal(r.page.again.hidden, false);
});

test('en kode, der ikke findes, siger det', async () => {
  assert.equal((await scan('?a=qr_x', () => null)).page.name.textContent, 'Koden er ikke i brug længere');
});

test('to= fører kun til vores egne sider', async () => {
  assert.equal((await scan('?a=qr_x&to=https%3A%2F%2Ftrack.eventday.dk%2Fa', () => null)).to, 'https://track.eventday.dk/a');
  for (const bad of ['https://evil.dk', 'https://eventday.dk.evil.dk', 'https://eventday.dk@evil.dk', 'javascript:alert(1)', 'http://eventday.dk']) {
    assert.equal((await scan(`?a=qr_x&to=${encodeURIComponent(bad)}`, () => null)).to, '', bad);
  }
});

test('links uden https forstås ens i værktøjet og på gæstesiden', async () => {
  for (const s of ['www.dr.dk', 'side.dk?x=1', 'smørrebrød.dk/menu', 'Kom ind', '12.50', 'a@b.dk']) {
    const r = await scan('?a=qr_1', code(s));
    assert.equal(r.to || r.page.text.textContent, asLink(s), s);
  }
  assert.equal(asLink('side.dk?x=1'), 'https://side.dk?x=1');
  assert.equal(asLink('12.50'), '12.50');
});
