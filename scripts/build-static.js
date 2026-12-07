// Serverless mode (GitHub Actions + GitHub Pages): perform one action, then write a static site.
//
//   NW_ACTION = check (default) | select | activate | auto_on | auto_off
//   NW_TARGET = event id (select) or image id (activate)
//   DATA_DIR  = persistent state folder (DB + images), e.g. ./state — kept on the `state` branch by the workflow
//   SITE_DIR  = output folder (default ./site) — published to GitHub Pages
//   PUBLIC_BASE_URL = https://<user>.github.io/<repo>
//
// Output: latest.json (for the iPhone Shortcut), latest.jpg, images/<id>.jpg, data.json + read-only panel.
import fs from 'node:fs';
import path from 'node:path';
import { Cron } from 'croner';

process.env.SCHEDULER_ENABLED = 'false';
const { config, ROOT, aiProvider } = await import('../src/config.js');
const { getDb, closeDb, setSetting } = await import('../src/db.js');
const { runCheck, currentWallpaper, createWallpaperForEvent, activateImage, refreshTopEvents } = await import('../src/pipeline.js');
const { wallpaperPayload, panelSnapshot, installInfo } = await import('../src/exportdata.js');
const { localImagePath, imagesDir } = await import('../src/storage.js');
const { log } = await import('../src/logger.js');

const action = (process.env.NW_ACTION || 'check').trim();
const target = (process.env.NW_TARGET || '').trim();
const siteDir = path.resolve(process.env.SITE_DIR || path.join(ROOT, 'site'));
const base = config.publicBaseUrl;
const KEEP_IMAGES = Number(process.env.KEEP_IMAGES || 40);

console.log(`Eylem: ${action}${target ? ' ' + target : ''} · AI: ${aiProvider()} · görsel kaynağı: ${config.imageSource} · site: ${base}`);
let exitCode = 0;
try {
  if (action === 'check') {
    const r = await runCheck({ trigger: process.env.GITHUB_EVENT_NAME === 'schedule' ? 'schedule' : 'manual' });
    console.log(`Sonuç: ${r.status} — ${r.message}`);
    if (r.status === 'error') exitCode = 1;
  } else if (action === 'select') {
    if (!/^\d+$/.test(target)) throw new Error('select için olay numarası (target) gerekli');
    const r = await createWallpaperForEvent(Number(target), { mode: 'manual' });
    console.log(`Manuel seçim: olay #${target} -> ${r.image.id}${r.generated ? ' (yeni)' : ''}`);
  } else if (action === 'activate') {
    if (!/^[\w-]+$/.test(target)) throw new Error('activate için görsel id (target) gerekli');
    activateImage(target);
    console.log(`Etkinleştirildi: ${target}`);
  } else if (action === 'auto_on' || action === 'auto_off') {
    setSetting('auto_select_enabled', action === 'auto_on');
    console.log(`Otomatik seçim: ${action === 'auto_on' ? 'açık' : 'kapalı'}`);
  } else {
    throw new Error(`Bilinmeyen eylem: ${action}`);
  }
} catch (e) {
  log.error('static', 'Eylem başarısız', e);
  exitCode = 1;
}

// ---- "Günün 5 haberi" (Photo Shuffle shortcut)
let top = [];
try { top = await refreshTopEvents(); console.log(`Günün haberleri: ${top.length}`); }
catch (e) { log.error('static', 'Günün haberleri hazırlanamadı', e); }

// ---- prune old image files in the state folder (DB rows stay; a pruned image is regenerated if ever needed)
const db = getDb();
const keep = new Set(db.prepare('SELECT id FROM images ORDER BY created_at DESC LIMIT ?').all(KEEP_IMAGES).map((r) => r.id));
const cur = currentWallpaper();
if (cur) keep.add(cur.image.id);
for (const t of top) keep.add(t.image.id);
for (const f of fs.readdirSync(imagesDir())) {
  const id = f.replace(/(\.raw)?\.(jpg|png)$/, '');
  if (!keep.has(id)) fs.rmSync(path.join(imagesDir(), f));
}

// ---- write the static site
fs.rmSync(siteDir, { recursive: true, force: true });
fs.mkdirSync(path.join(siteDir, 'images'), { recursive: true });
for (const f of ['app.js', 'styles.css', 'icon.svg', 'install.html', 'install.css', 'install.js', 'sw.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png']) fs.copyFileSync(path.join(ROOT, 'public', f), path.join(siteDir, f));
const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8').replace('<html lang="tr">', '<html lang="tr" data-mode="static">');
fs.writeFileSync(path.join(siteDir, 'index.html'), html);
fs.writeFileSync(path.join(siteDir, '.nojekyll'), '');

const historyIds = db.prepare('SELECT id FROM images ORDER BY created_at DESC LIMIT 30').all().map((r) => r.id);
for (const id of new Set([...historyIds, ...(cur ? [cur.image.id] : [])])) {
  const src = localImagePath({ id });
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(siteDir, 'images', `${id}.jpg`));
}

if (cur && fs.existsSync(localImagePath(cur.image))) {
  fs.copyFileSync(localImagePath(cur.image), path.join(siteDir, 'latest.jpg'));
  const payload = wallpaperPayload(cur, { imageUrl: `${base}/images/${cur.image.id}.jpg`, downloadUrl: `${base}/latest.jpg?v=${cur.image.id}` });
  fs.writeFileSync(path.join(siteDir, 'latest.json'), JSON.stringify(payload, null, 2));
} else {
  fs.writeFileSync(path.join(siteDir, 'latest.json'), JSON.stringify({ id: null, error: 'Henüz duvar kâğıdı yok' }));
}

const nextRun = new Cron(config.scheduleCron, { timezone: config.timezone, paused: true }).nextRun()?.toISOString() ?? null;
const repoUrl = process.env.GITHUB_REPOSITORY ? `${process.env.GITHUB_SERVER_URL || 'https://github.com'}/${process.env.GITHUB_REPOSITORY}` : null;
fs.writeFileSync(path.join(siteDir, 'data.json'), JSON.stringify(panelSnapshot({ nextRun, repoUrl })));
fs.writeFileSync(path.join(siteDir, 'install.json'), JSON.stringify(installInfo({ previewUrl: cur ? `latest.jpg?v=${cur.image.id}` : null })));
// Günün haberleri: always top/1..TOP_COUNT.jpg (fewer events -> the list repeats) so the shortcut never gets a 404.
const topReady = top.filter((t) => fs.existsSync(localImagePath(t.image)));
fs.mkdirSync(path.join(siteDir, 'top'), { recursive: true });
if (topReady.length) {
  for (let i = 0; i < config.topCount; i++) fs.copyFileSync(localImagePath(topReady[i % topReady.length].image), path.join(siteDir, 'top', `${i + 1}.jpg`));
}
fs.writeFileSync(path.join(siteDir, 'top.json'), JSON.stringify({
  generated_at: new Date().toISOString(),
  items: topReady.map((t, i) => ({ rank: i + 1, id: t.image.id, headline: t.event.headline_tr, score: t.event.final_score, category: t.event.category, url: `${base}/top/${i + 1}.jpg` })),
}, null, 2));

// Push service input (workers/push reads this every 5 minutes): the current wallpaper and breaking (80+) stories.
{
  const since = new Date(Date.now() - 6 * 3600_000).toISOString();
  const breaking = db.prepare(`SELECT id, headline_tr, final_score, analysis_mode, article_ids FROM events WHERE eligible = 1 AND merged_into IS NULL
    AND headline_tr IS NOT NULL AND final_score >= 80 AND last_published >= ? AND analysis_mode != 'heuristic' ORDER BY final_score DESC LIMIT 5`).all(since);
  fs.writeFileSync(path.join(siteDir, 'notify.json'), JSON.stringify({
    generated_at: new Date().toISOString(),
    url: `${base}/`,
    wallpaper: cur ? { id: cur.image.id, event_id: cur.event?.id ?? null, headline: cur.event?.headline_tr ?? null } : null,
    breaking: breaking.map((e) => ({ id: e.id, headline: e.headline_tr, score: e.final_score })),
  }, null, 2));
}

// short, easy-to-type address: <site>/kur/
fs.mkdirSync(path.join(siteDir, 'kur'), { recursive: true });
fs.writeFileSync(path.join(siteDir, 'kur', 'index.html'), '<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=../install.html"><title>NewsWallpaper AI</title><a href="../install.html">iPhone’a Ekle</a>');

closeDb(); // checkpoints the WAL so the state branch holds a single consistent .db file
for (const f of ['newswallpaper.db-wal', 'newswallpaper.db-shm']) fs.rmSync(path.join(config.dataDir, f), { force: true });
console.log(`Statik site yazıldı: ${siteDir}${cur ? ` (güncel: ${cur.image.id})` : ''}`);
process.exitCode = exitCode;
