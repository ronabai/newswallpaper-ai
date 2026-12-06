// Free, licence-checked photos for wallpapers.
//   1. NASA Image and Video Library  — space/science (NASA-produced media is generally not copyrighted)
//   2. Wikidata "image" (P18) -> Wikimedia Commons — the person/place/organisation the story is about
//   3. Openverse — generic representative photo (CC0 / PDM / CC BY / CC BY-SA only)
// Rejected on purpose: NC (non-commercial) and ND (no derivatives — adding a headline is a derivative),
// "fair use"/non-free files, and Pexels (its API guidelines forbid wallpaper apps).
// Every accepted photo carries credit + licence, which are printed on the wallpaper and returned by the API.
import { loadImage } from '@napi-rs/canvas';
import { config } from './config.js';
import { fold, stripHtml, truncate, tokens } from './text.js';
import { parseJson } from './db.js';
import { log } from './logger.js';

let httpFetch = (...a) => fetch(...a);
export function _setFetch(f) { httpFetch = f; }

const MIN_WIDTH = 700;
const MAX_BYTES = 15 * 1024 * 1024;

// Be polite to Wikimedia: serialise requests with a minimum gap and honour Retry-After on 429.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let wmQueue = Promise.resolve();
let wmLast = 0;
export let WIKIMEDIA_GAP_MS = 1200;
export function _setWikimediaGap(ms) { WIKIMEDIA_GAP_MS = ms; }

async function rawGetJson(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await httpFetch(url, { headers: { 'User-Agent': config.httpUserAgent, Accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
    if (res.status === 429 && attempt === 0) {
      const wait = Math.min(15, Number(res.headers.get('retry-after')) || 5) * 1000;
      await sleep(wait);
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} ${url.split('?')[0]}`);
    return res.json();
  }
}

function getJson(url) {
  if (!/wikimedia\.org|wikidata\.org/.test(url)) return rawGetJson(url);
  const run = wmQueue.then(async () => {
    const wait = wmLast + WIKIMEDIA_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    try { return await rawGetJson(url); } finally { wmLast = Date.now(); }
  });
  wmQueue = run.catch(() => {});
  return run;
}

/** Download an image and verify it decodes and is large enough. */
export async function downloadImage(url) {
  const res = await httpFetch(url, { headers: { 'User-Agent': config.httpUserAgent }, signal: AbortSignal.timeout(25_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get('content-type') || '';
  if (!/^image\/(jpeg|png|webp)/.test(type)) throw new Error(`desteklenmeyen tür: ${type}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new Error('görsel çok büyük');
  const img = await loadImage(buf);
  if (img.width < MIN_WIDTH) throw new Error(`çözünürlük düşük (${img.width}px)`);
  return { buffer: buf, width: img.width, height: img.height };
}

// ------------------------------------------------------------------ licence policy
/** Returns a normalised licence label if usable (modification + redistribution allowed), else null. */
export function acceptLicense(raw) {
  const s = String(raw || '').toLowerCase();
  if (!s.trim()) return null;
  if (/(^|[\s-])(nc|nd)([\s-]|$)|noncommercial|non-commercial|noderiv|no deriv|fair use|non-free|all rights reserved/.test(s)) return null;
  if (/cc0|cc-zero|public domain|^pd\b|^pd-|\bpdm\b/.test(s)) return /cc0|cc-zero/.test(s) ? 'CC0' : 'Kamu malı';
  const m = s.match(/cc[\s-]by(-sa)?[\s-]?(\d\.\d)?/);
  if (m) return `CC BY${m[1] ? '-SA' : ''}${m[2] ? ' ' + m[2] : ''}`;
  return null;
}

// ------------------------------------------------------------------ Wikidata + Commons
async function commonsFile(fileName) {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1600&titles=${encodeURIComponent('File:' + fileName)}`;
  const page = Object.values((await getJson(url)).query?.pages || {})[0];
  const info = page?.imageinfo?.[0];
  if (!info) return null;
  const m = info.extmetadata || {};
  if (m.NonFree?.value === 'true') return null;
  const license = acceptLicense(`${m.License?.value || ''} ${m.LicenseShortName?.value || ''}`.trim());
  if (!license) { log.info('stock', `Commons dosyası lisans nedeniyle atlandı: ${fileName} (${m.LicenseShortName?.value || '?'})`); return null; }
  if (!/^image\/(jpeg|png|webp)$/.test(info.mime || '')) return null;
  const artist = truncate(stripHtml(m.Artist?.value || '') || 'Bilinmiyor', 60);
  return {
    url: info.thumburl || info.url,
    credit: `${artist} / Wikimedia Commons`,
    license,
    license_url: m.LicenseUrl?.value || null,
    source_url: info.descriptionurl || `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(fileName)}`,
  };
}

/** Find the Wikidata item whose English label/alias exactly matches `name` and return its P18 image. */
export async function wikidataPhoto(name, { allowPeople = true } = {}) {
  const search = await getJson(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&uselang=en&type=item&limit=5&search=${encodeURIComponent(name)}`);
  const target = fold(name);
  const hit = (search.search || []).find((h) => fold(h.match?.text || h.label || '') === target && !/disambiguation|wikimedia list/i.test(h.description || ''));
  if (!hit) return null;
  const ent = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids=${hit.id}`);
  const claims = ent.entities?.[hit.id]?.claims || {};
  const isHuman = (claims.P31 || []).some((c) => c.mainsnak?.datavalue?.value?.id === 'Q5');
  if (isHuman && !allowPeople) { log.info('stock', `Kişi fotoğrafı bu bağlamda uygun değil, atlandı: ${hit.label}`); return null; }
  const file = claims.P18?.[0]?.mainsnak?.datavalue?.value;
  if (!file) return null;
  const c = await commonsFile(file);
  return c && { ...c, provider: 'wikimedia', subject: `${hit.label} (${hit.id})`, representative: false, isHuman };
}

// ------------------------------------------------------------------ NASA
const GENERIC = new Set(['nasa', 'space', 'image', 'photo', 'night', 'stars', 'science', 'program', 'mission']);

export async function nasaPhoto(query) {
  const j = await getJson(`https://images-api.nasa.gov/search?media_type=image&page_size=15&q=${encodeURIComponent(query)}`);
  // relevance: at least one specific query word must appear in the item
  const must = fold(query).split(/[^a-z0-9]+/).filter((t) => t.length >= 4 && !GENERIC.has(t));
  for (const item of j.collection?.items || []) {
    const d = item.data?.[0] || {};
    const text = `${d.description || ''} ${d.title || ''} ${d.secondary_creator || ''}`;
    const keywords = (d.keywords || []).join(' ');
    const hay = fold(`${text} ${keywords}`);
    if (must.length && !must.some((t) => hay.includes(t))) continue;
    const illustration = /artist'?s? (concept|impression|illustration|rendering)|illustration|rendering|concept art|computer[- ]generated|animation still|visuali[sz]ation/i.test(`${text} ${keywords}`);
    // Third-party material in the library may be copyrighted.
    if (/©|copyright|courtesy of|getty|reuters|associated press|\bAP Photo\b/i.test(text)) continue;
    let urls = [];
    try { urls = await getJson(item.href); } catch { continue; }
    const pick = ['~large.jpg', '~orig.jpg', '~medium.jpg'].map((s) => urls.find((u) => u.endsWith(s))).find(Boolean);
    if (!pick) continue;
    const who = truncate(stripHtml(d.photographer || d.secondary_creator || ''), 40);
    return {
      url: pick.replace(/^http:/, 'https:'),
      credit: who ? (/^NASA\b/.test(who) ? who : `NASA / ${who}`) : 'NASA',
      license: 'Kamu malı (NASA)',
      license_url: 'https://www.nasa.gov/nasa-brand-center/images-and-media/',
      source_url: `https://images.nasa.gov/details/${encodeURIComponent(d.nasa_id)}`,
      provider: 'nasa',
      subject: truncate(d.title || query, 80),
      representative: illustration,
      kind: illustration ? 'illustration' : 'photo',
    };
  }
  return null;
}

// ------------------------------------------------------------------ Openverse
export async function openversePhotos(query) {
  const base = `https://api.openverse.org/v1/images/?license=cc0,pdm,by,by-sa&mature=false&page_size=10&q=${encodeURIComponent(query)}`;
  const out = [];
  for (const extra of ['&aspect_ratio=tall&size=large', '&size=large']) {
    const j = await getJson(base + extra);
    for (const r of j.results || []) {
      const license = acceptLicense(r.license === 'pdm' ? 'pdm' : r.license === 'cc0' ? 'cc0' : `cc-${r.license}-${r.license_version || ''}`);
      if (!license || !r.url || r.mature) continue;
      out.push({
        url: r.url,
        credit: `${truncate(r.creator || 'Bilinmiyor', 40)} / ${r.source || r.provider || 'Openverse'}`,
        license,
        license_url: r.license_url || null,
        source_url: r.foreign_landing_url || r.url,
        provider: 'openverse',
        subject: truncate(r.title || query, 80),
        representative: true,
      });
    }
    if (out.length) break;
  }
  return out;
}

// ------------------------------------------------------------------ orchestration
/**
 * Find a usable photo for an event. Returns { buffer, width, height, credit, license, license_url,
 * source_url, provider, subject, representative } or null.
 */
export async function findStockPhoto(ev) {
  const entities = parseJson(ev.subject_entities, []);
  const terms = parseJson(ev.image_terms, []);
  const attempts = [];
  if (['space', 'science'].includes(ev.category)) {
    // Without named entities use the headline's content words (never generic filler like "night sky stars")
    const q = entities.length ? entities.slice(0, 2).join(' ') : tokens(ev.title).slice(0, 4).join(' ') || terms[0] || ev.title;
    attempts.push([`NASA "${q}"`, () => nasaPhoto(q)]);
  }
  const allowPeople = ev.portrait_ok === 1;
  for (const e of entities) attempts.push([`Wikidata "${e}"`, () => wikidataPhoto(e, { allowPeople })]);
  for (const t of terms.slice(0, 2)) attempts.push([`Openverse "${t}"`, () => openversePhotos(t)]);

  for (const [label, fn] of attempts) {
    let candidates;
    try { candidates = await fn(); } catch (e) { log.warn('stock', `${label} sorgusu başarısız`, e.message); continue; }
    for (const c of [].concat(candidates || []).slice(0, 4)) {
      try {
        const img = await downloadImage(c.url);
        log.info('stock', `Fotoğraf bulundu (${label}): ${c.subject} — ${c.credit}, ${c.license}`);
        return { ...c, ...img };
      } catch (e) { log.info('stock', `Fotoğraf indirilemedi (${label})`, e.message); }
    }
  }
  return null;
}
