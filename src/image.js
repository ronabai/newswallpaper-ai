// Wallpaper composition: the AI image is generated WITHOUT text; headline, date, sources and an
// "AI-generated" disclosure are drawn programmatically (correct Turkish glyphs via bundled Inter font).
import path from 'node:path';
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { ROOT, config } from './config.js';
import { CATEGORY_LABELS_TR } from './sources.js';

const FONT_DIR = path.join(ROOT, 'node_modules', '@expo-google-fonts', 'inter');
GlobalFonts.registerFromPath(path.join(FONT_DIR, '800ExtraBold', 'Inter_800ExtraBold.ttf'), 'InterXB');
GlobalFonts.registerFromPath(path.join(FONT_DIR, '600SemiBold', 'Inter_600SemiBold.ttf'), 'InterSB');
GlobalFonts.registerFromPath(path.join(FONT_DIR, '400Regular', 'Inter_400Regular.ttf'), 'InterR');

const ACCENT = { world: '#7dd3fc', turkey: '#f87171', economy: '#fbbf24', science: '#a78bfa', space: '#93c5fd', politics: '#f472b6', disaster: '#fb923c', historic: '#fde68a' };
const PALETTE = {
  world: ['#020617', '#0c4a6e', '#38bdf8'], turkey: ['#0a0a0a', '#7f1d1d', '#ef4444'], economy: ['#0c0a09', '#713f12', '#f59e0b'],
  science: ['#030014', '#3b0764', '#a855f7'], space: ['#000005', '#172554', '#60a5fa'], politics: ['#0a0a0a', '#500724', '#ec4899'],
  disaster: ['#0c0a09', '#431407', '#f97316'], historic: ['#0a0a0a', '#422006', '#facc15'],
};

/** Fraction of the 9:16 width that an iPhone (≈19.5:9) actually shows when the image is scaled to fill. */
export function safeMarginX(w, h) {
  const visible = Math.min(w, h * (1179 / 2556));
  return Math.round((w - visible) / 2 + w * 0.065);
}

/** Deterministic placeholder art for mock mode (clearly abstract, never photo-like). */
export function mockArt(seedText, category, w = 1152, h = 2048) {
  let seed = [...String(seedText)].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7);
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const [c0, c1, c2] = PALETTE[category] || PALETTE.world;
  const cv = createCanvas(w, h); const g = cv.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, c0); bg.addColorStop(0.55, c1); bg.addColorStop(1, c0);
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(255,255,255,${rnd() * 0.5})`; g.beginPath(); g.arc(rnd() * w, rnd() * h * 0.45, rnd() * 2.2, 0, Math.PI * 2); g.fill(); }
  const cx = w * (0.3 + rnd() * 0.4), cy = h * (0.5 + rnd() * 0.08), r = w * (0.35 + rnd() * 0.15);
  const glow = g.createRadialGradient(cx, cy, 0, cx, cy, r); glow.addColorStop(0, c2 + 'cc'); glow.addColorStop(0.4, c2 + '44'); glow.addColorStop(1, c2 + '00');
  g.fillStyle = glow; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 2;
  for (let i = 0; i < 14; i++) { g.beginPath(); g.arc(cx, cy, r * (0.2 + i * 0.09), 0, Math.PI * 2); g.stroke(); }
  return cv.toBuffer('image/png');
}

function fitText(g, text, maxW) {
  let t = String(text);
  if (g.measureText(t).width <= maxW) return t;
  while (t.length > 4 && g.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t.trimEnd() + '…';
}

/**
 * Real photos / square AI images: show the WHOLE picture (no cropping of faces or subjects) inside the
 * band between the lock-screen clock and the headline, over a blurred, darkened copy of itself.
 */
function drawContained(g, img, w, h) {
  // blurred backdrop: downscale to a tiny canvas, then scale up with smoothing
  const tiny = createCanvas(24, Math.round(24 * h / w));
  const tg = tiny.getContext('2d');
  const s = Math.max(tiny.width / img.width, tiny.height / img.height);
  tg.drawImage(img, (tiny.width - img.width * s) / 2, (tiny.height - img.height * s) / 2, img.width * s, img.height * s);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(tiny, 0, 0, w, h);
  g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(0, 0, w, h);

  // the photo itself, contained in the band [0.23h, 0.70h]
  const top = h * 0.23, boxH = h * 0.47, boxW = w;
  const c = Math.min(boxW / img.width, boxH / img.height);
  const dw = img.width * c, dh = img.height * c;
  const x = (w - dw) / 2, y = top + (boxH - dh) / 2;
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 60 * (w / 1440);
  g.drawImage(img, x, y, dw, dh);
  g.restore();
  // soft fade at the photo's top and bottom edges so it blends with the backdrop
  const fadeH = Math.min(120 * (w / 1440), dh * 0.15);
  let fg = g.createLinearGradient(0, y, 0, y + fadeH); fg.addColorStop(0, 'rgba(0,0,0,0.35)'); fg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = fg; g.fillRect(x, y, dw, fadeH);
  fg = g.createLinearGradient(0, y + dh - fadeH, 0, y + dh); fg.addColorStop(0, 'rgba(0,0,0,0)'); fg.addColorStop(1, 'rgba(0,0,0,0.45)');
  g.fillStyle = fg; g.fillRect(x, y + dh - fadeH, dw, fadeH);
}

function wrap(g, text, maxW) {
  const words = String(text).split(/\s+/).filter(Boolean); const lines = []; let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (g.measureText(t).width <= maxW || !line) line = t; else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  return lines;
}

export function formatDateTr(d = new Date()) {
  return new Intl.DateTimeFormat('tr-TR', { timeZone: config.timezone, day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}

/**
 * @param {Buffer} raw - text-free AI image
 * @param {{headline:string, category:string, sources:string[], date?:Date, claimStatus?:string}} meta
 * @returns {Promise<Buffer>} JPEG
 */
export async function composeWallpaper(raw, meta, w = config.outputWidth, h = config.outputHeight) {
  const img = await loadImage(raw);
  const cv = createCanvas(w, h); const g = cv.getContext('2d');
  const s = Math.max(w / img.width, h / img.height);
  const dw = img.width * s, dh = img.height * s;
  if (meta.fit === 'contain') {
    drawContained(g, img, w, h);
  } else {
    // cover-fit (images generated for 9:16)
    g.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  }

  // legibility gradient, bottom 48%
  const grad = g.createLinearGradient(0, h * 0.52, 0, h);
  grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(0.45, 'rgba(0,0,0,0.55)'); grad.addColorStop(1, 'rgba(0,0,0,0.88)');
  g.fillStyle = grad; g.fillRect(0, h * 0.52, w, h * 0.48);

  const k = w / 1440;
  const mx = safeMarginX(w, h);
  const maxW = w - 2 * mx;
  const bottom = h * 0.865; // stay above flashlight/camera buttons & home indicator
  g.textBaseline = 'alphabetic';

  // disclosure / photo credit + licence
  g.font = `${Math.round(25 * k)}px InterR`; g.fillStyle = 'rgba(255,255,255,0.55)';
  g.fillText(fitText(g, meta.footer || 'Görsel yapay zekâ ile üretilmiştir · Gerçek fotoğraf değildir', maxW), mx, bottom);
  // sources
  let y = bottom - 48 * k;
  g.font = `${Math.round(32 * k)}px InterSB`; g.fillStyle = 'rgba(255,255,255,0.72)';
  g.fillText(`Kaynak: ${meta.sources.slice(0, 4).join(' · ')}`, mx, y);

  // headline (max 3 lines, shrink to fit)
  let size = 78 * k, lines;
  for (; size >= 54 * k; size -= 4 * k) { g.font = `${Math.round(size)}px InterXB`; lines = wrap(g, meta.headline, maxW); if (lines.length <= 3) break; }
  if (lines.length > 3) { lines = lines.slice(0, 3); while (g.measureText(lines[2] + '…').width > maxW && lines[2].includes(' ')) lines[2] = lines[2].replace(/\s+\S+$/, ''); lines[2] += '…'; }
  const lh = size * 1.14;
  y -= 62 * k + (lines.length - 1) * lh;
  g.fillStyle = '#ffffff'; g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 18 * k;
  lines.forEach((l, i) => g.fillText(l, mx, y + i * lh));
  g.shadowBlur = 0;

  // label: ● KATEGORİ · 6 ARALIK 2026
  y -= size + 22 * k;
  const label = `${(CATEGORY_LABELS_TR[meta.category] || 'Gündem').toLocaleUpperCase('tr-TR')}  ·  ${formatDateTr(meta.date).toLocaleUpperCase('tr-TR')}${meta.claimStatus === 'reported' ? '  ·  BİLDİRİLDİ' : ''}`;
  g.font = `${Math.round(28 * k)}px InterSB`;
  g.fillStyle = ACCENT[meta.category] || '#e5e7eb';
  g.beginPath(); g.arc(mx + 9 * k, y - 10 * k, 9 * k, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.fillText(label, mx + 30 * k, y);

  return cv.toBuffer('image/jpeg', 92);
}
