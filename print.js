import { create } from './vendor/qrcode.js';

// Tegning af koder: billede, kort i kreditkortstørrelse og A4-ark.

const ORANGE = '#c63c0b'; // hvid tekst kan læses på den
const mm = (v) => Math.round((v * 600) / 25.4); // kortet tegnes i 600 dpi

/** QR-koden med den hvide kant, en scanner har brug for. Hele moduler, så den er skarp på print. */
export function qrCanvas({ data, size = 300, ecl = 'M', fg = '#000000', bg = '#ffffff' }) {
  const { modules } = create(data, { errorCorrectionLevel: ecl });
  const n = modules.size;
  const step = Math.max(1, Math.ceil(size / (n + 8)));
  const c = document.createElement('canvas');
  c.width = c.height = step * (n + 8);
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = fg;
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (modules.get(r, k)) x.fillRect((k + 4) * step, (r + 4) * step, step, step);
  return c;
}

/** Skriv hen over en kode, der ikke virker endnu, så hverken et skærmbillede eller en kopi af billedet kan bruges. */
export function stamp(canvas, text) {
  const x = canvas.getContext('2d');
  const w = canvas.width;
  x.fillStyle = ORANGE; x.fillRect(0, w * 0.33, w, w * 0.34);
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  const t = fit(x, text, (s) => `800 ${s}px Archivo, sans-serif`, w * 0.1, w * 0.04, w * 0.9, w * 0.3, 1.2);
  t.lines.forEach((l, i) => x.fillText(l, w / 2, w / 2 - t.height / 2 + (i + 0.5) * t.size * 1.2));
  return canvas;
}

/** Forskel i lyshed mellem de to farver (1-21). Under 3 kan de fleste telefoner ikke læse koden. */
export function contrast(a, b) {
  const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [hi, lo] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

const image = (src) => new Promise((done) => { const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = src; });

/** Den største skrift (ned til min), hvor teksten passer i bredde og højde. */
function fit(x, text, font, max, min, w, h, line) {
  for (let size = max; ; size -= mm(0.2)) {
    x.font = font(size);
    const lines = [];
    for (const word of text.split(/\s+/)) {
      const last = lines[lines.length - 1];
      if (last != null && x.measureText(`${last} ${word}`).width <= w) lines[lines.length - 1] = `${last} ${word}`;
      else lines.push(word);
    }
    const ok = lines.length * size * line <= h && lines.every((l) => x.measureText(l).width <= w);
    if (ok || size <= min) return { size, lines, height: lines.length * size * line };
  }
}

/** Kort i kreditkortstørrelse (CR80, 85,6 × 54 mm): navn øverst, koden til venstre, tekst og logo til højre. */
export async function cardCanvas(item) {
  await Promise.all(['800 40px Archivo', '500 40px Outfit'].map((f) => document.fonts?.load(f).catch(() => null)));
  const logo = await image('teambattle-logo.png');
  const c = document.createElement('canvas');
  c.width = mm(85.6); c.height = mm(53.98);
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.textAlign = 'center'; x.textBaseline = 'middle';

  const pad = mm(4);
  const name = fit(x, item.name || 'QR', (s) => `800 ${s}px Archivo, sans-serif`, mm(6.5), mm(2.8), c.width - pad * 2, mm(15), 1.15);
  const bar = name.height + mm(5);
  x.fillStyle = ORANGE; x.fillRect(0, 0, c.width, bar);
  x.fillStyle = '#fff';
  name.lines.forEach((l, i) => x.fillText(l, c.width / 2, mm(2.5) + (i + 0.5) * name.size * 1.15));

  const qr = qrCanvas({ data: item.data, ecl: item.ecl, size: 900 });
  const side = Math.min(c.height - bar - mm(3), mm(40));
  const top = bar + (c.height - bar - side) / 2;
  x.imageSmoothingEnabled = false;
  x.drawImage(qr, mm(2), top, side, side);
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';

  const left = mm(2) + side + mm(1);
  const w = c.width - left - pad;
  const logoH = logo ? mm(9) : 0;
  if (logo) { const lw = (logo.width / logo.height) * logoH; x.drawImage(logo, left + (w - lw) / 2, c.height - mm(3) - logoH, lw, logoH); }
  if (item.description) {
    const room = c.height - bar - logoH - mm(8);
    const text = fit(x, item.description, (s) => `500 ${s}px Outfit, sans-serif`, mm(4.4), mm(2.2), w, room, 1.3);
    x.fillStyle = '#121212';
    text.lines.forEach((l, i) => x.fillText(l, left + w / 2, bar + mm(3) + (room - text.height) / 2 + (i + 0.5) * text.size * 1.3));
  }
  return c;
}

/** A4-ark med 1, 2, 4, 6 eller 9 koder pr. side. */
export function printCodes(items, { perPage, title, subtitle, withText }) {
  const view = document.getElementById('print-view');
  const div = (cls, text) => { const d = document.createElement('div'); d.className = cls; if (text) d.textContent = text; return d; };
  view.replaceChildren();
  if (title) { const head = div('print-header', title); if (subtitle) head.append(div('sub', subtitle)); view.append(head); }
  for (let i = 0; i < items.length; i += perPage) {
    const page = div('print-page');
    page.dataset.count = perPage;
    for (const item of items.slice(i, i + perPage)) {
      const cell = div('print-cell');
      const img = new Image();
      img.src = qrCanvas({ ...item, size: 1000 }).toDataURL();
      img.alt = '';
      const box = div('print-qr'); box.append(img);
      cell.append(box, div('print-name', item.name));
      if (withText && item.description) cell.append(div('print-desc', item.description));
      if (withText && (item.type === 'activity' ? item.target : item.data)) cell.append(div('print-target', item.type === 'activity' ? item.target : item.data));
      page.append(cell);
    }
    view.append(page);
  }
  // Billederne skal være tegnet, før siden printes
  Promise.all([...view.querySelectorAll('img')].map((i) => i.decode().catch(() => null))).then(() => window.print());
}
