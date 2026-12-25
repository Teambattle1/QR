// Kamera og aflæsning. Bruger telefonens egen QR-læser, når den findes (Android), ellers jsQR og ZXing:
// farvede kort (fx hvid kode på orange) og skævt lys læses først, når kontrasten er strakt ud, og ZXing
// klarer de billeder, jsQR ikke kan. Derfor to motorer.

const ZXING = ['https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js', 'https://unpkg.com/@zxing/library@0.21.3/umd/index.min.js'];
const MAX_SIDE = 800;

let detector = null;
let jsQR = null;
let zxing = null;
let live = null; // { stream, track, video, timer }

const loadScript = (src) => new Promise((done) => {
  const s = document.createElement('script');
  s.src = src; s.onload = s.onerror = done;
  document.head.append(s);
});

/** Hentes i baggrunden: scanningen begynder med jsQR og tager ZXing med, når den er landet. */
function loadZXing() {
  zxing ??= (async () => { for (const src of ZXING) { if (!window.ZXing) await loadScript(src); } })();
  return zxing;
}

async function loadDecoder() {
  if (detector || jsQR) return;
  const formats = await window.BarcodeDetector?.getSupportedFormats?.().catch(() => []);
  if (formats?.includes('qr_code')) { detector = new window.BarcodeDetector({ formats: ['qr_code'] }); return; }
  jsQR = (await import('./vendor/jsqr.js')).default;
  loadZXing();
}

/** Gråtoner med fuld kontrast. 2. og 98. percentil, så et genskær eller en mørk kant ikke flader billedet ud. */
function stretchContrast(data) {
  const n = data.length / 4;
  const hist = new Uint32Array(256);
  const lum = new Uint8ClampedArray(n);
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    lum[j] = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
    hist[lum[j]]++;
  }
  const clip = Math.max(1, Math.round(n * 0.02));
  let lo = 0, hi = 255;
  for (let v = 0, sum = 0; v < 256; v++) { sum += hist[v]; if (sum > clip) { lo = v; break; } }
  for (let v = 255, sum = 0; v >= 0; v--) { sum += hist[v]; if (sum > clip) { hi = v; break; } }
  const range = Math.max(1, hi - lo);
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    data[i] = data[i + 1] = data[i + 2] = Math.max(0, Math.min(255, ((lum[j] - lo) * 255) / range));
    data[i + 3] = 255;
  }
}

// 'onlyInvert' får jsQR til at fejle (fejl i biblioteket), så der bruges kun 'attemptBoth'
const readJsQR = (img) => { try { return jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })?.data || null; } catch { return null; } };

function readZXing(img, inverted) {
  const Z = window.ZXing;
  if (!Z) return null;
  try {
    let src = new Z.RGBLuminanceSource(img.data, img.width, img.height);
    if (inverted) src = src.invert();
    const hints = new Map([[Z.DecodeHintType.TRY_HARDER, true]]);
    return new Z.QRCodeReader().decode(new Z.BinaryBitmap(new Z.HybridBinarizer(src)), hints)?.getText() || null;
  } catch { return null; }
}

function decode(img, tryRaw) {
  const raw = tryRaw && readJsQR(img);
  if (raw) return raw;
  stretchContrast(img.data);
  return readJsQR(img) || readZXing(img, false) || readZXing(img, true);
}

/** Hele billedet skaleret ned (store koder) og midten i fuld opløsning (små koder), på skift. */
function crops(w, h, sizes, center) {
  const side = Math.round(Math.min(w, h) * 0.7);
  return [
    ...sizes.map((max) => { const s = Math.min(1, max / Math.max(w, h)); return [0, 0, w, h, Math.round(w * s), Math.round(h * s)]; }),
    [Math.round((w - side) / 2), Math.round((h - side) / 2), side, side, Math.min(side, center), Math.min(side, center)],
  ];
}

/** Start kameraet i `box`, og kald onText for hver aflæsning. Kaster ved afvist eller manglende kamera. */
export async function startCamera(box, onText) {
  stopCamera();
  const video = document.createElement('video');
  video.muted = video.autoplay = video.playsInline = true; // iPhone viser kun kameraet, når det er lydløst og på siden
  const me = live = { video, stream: null, track: null, timer: 0 };
  await loadDecoder();
  const rear = { facingMode: { ideal: 'environment' } };
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...rear, width: { ideal: 1920 }, height: { ideal: 1080 } } })
    .catch((e) => { if (e.name === 'NotAllowedError') throw e; return navigator.mediaDevices.getUserMedia({ audio: false, video: true }); });
  if (live !== me) { stream.getTracks().forEach((t) => t.stop()); return null; } // brugeren nåede videre
  me.stream = stream;
  me.track = stream.getVideoTracks()[0];
  video.srcObject = stream;
  box.replaceChildren(video);
  await video.play().catch(() => {});
  focus('continuous');
  video.onclick = () => focus('single-shot') && setTimeout(() => focus('continuous'), 1200);

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let n = 0;
  const tick = async () => {
    if (live !== me) return;
    if (video.readyState >= 2 && video.videoWidth) {
      let text = null;
      if (detector) text = (await detector.detect(video).catch(() => []))[0]?.rawValue;
      else {
        const c = crops(video.videoWidth, video.videoHeight, [MAX_SIDE], MAX_SIDE)[n++ % 2];
        canvas.width = c[4]; canvas.height = c[5];
        ctx.drawImage(video, c[0], c[1], c[2], c[3], 0, 0, c[4], c[5]);
        text = decode(ctx.getImageData(0, 0, c[4], c[5]), n % 3 === 0);
      }
      if (text && live === me) onText(text);
    }
    me.timer = setTimeout(tick, 90);
  };
  if (live !== me) return null;
  tick();
  return me.track.getCapabilities?.() ?? {};
}

export function stopCamera() {
  if (!live) return;
  clearTimeout(live.timer);
  live.stream?.getTracks().forEach((t) => t.stop());
  live.video.remove();
  live = null;
}

/** Zoom, lygte og fokus på kameraet. Falsk, når telefonen ikke kan. */
export const setCamera = (constraint) => live?.track?.applyConstraints({ advanced: [constraint] }).then(() => true, () => false) ?? Promise.resolve(false);

function focus(mode) {
  const can = live?.track?.getCapabilities?.().focusMode?.includes(mode);
  if (can) setCamera({ focusMode: mode });
  return can;
}

/** Læs en kode fra et billede. Kameraets egen app stiller skarpt på små koder, som siden ikke kan. */
export async function decodePhoto(file) {
  await loadDecoder();
  if (!detector) await loadZXing();
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  for (const c of crops(bitmap.width, bitmap.height, [1600, 1000, 640], 1200)) {
    canvas.width = c[4]; canvas.height = c[5];
    ctx.drawImage(bitmap, c[0], c[1], c[2], c[3], 0, 0, c[4], c[5]);
    const text = detector ? (await detector.detect(canvas).catch(() => []))[0]?.rawValue : decode(ctx.getImageData(0, 0, c[4], c[5]), true);
    if (text) return text;
  }
  return null;
}
