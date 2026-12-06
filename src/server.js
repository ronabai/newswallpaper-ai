import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyCookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { config, isMock, r2Enabled, ROOT } from './config.js';
import { getDb, getAllSettings, setSetting, nowIso } from './db.js';
import { checkPassword, issue, clear, isAuthed, requireAdmin, shortcutAuthorized } from './auth.js';
import { runCheck, isRunning, currentWallpaper, createWallpaperForEvent, activateImage, getEvent } from './pipeline.js';
import { costSummary } from './costs.js';
import { startScheduler, nextRun } from './scheduler.js';
import { imagesDir, localImagePath } from './storage.js';
import { SOURCES } from './sources.js';
import { wallpaperPayload, eventDto, candidatesData, historyData, modeInfo, installInfo } from './exportdata.js';
import { log } from './logger.js';

export async function buildServer() {
  getDb();
  const app = Fastify({ logger: false, trustProxy: true, bodyLimit: 64 * 1024 });
  await app.register(fastifyCookie);
  await app.register(rateLimit, { global: true, max: 120, timeWindow: '1 minute' });

  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'same-origin');
    reply.header('Content-Security-Policy', "default-src 'self'; img-src 'self' data: https:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'");
    return payload;
  });
  app.setErrorHandler((err, req, reply) => {
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.message });
    log.error('http', `${req.method} ${req.url}`, err);
    reply.code(500).send({ error: 'Sunucu hatası' });
  });

  await app.register(fastifyStatic, { root: path.join(ROOT, 'public'), prefix: '/' });
  await app.register(fastifyStatic, { root: imagesDir(), prefix: '/media/', decorateReply: false, immutable: true, maxAge: '365d',
    allowedPath: (p) => /^\/[\w-]+\.jpg$/.test(p) });

  app.get('/health', async () => ({ ok: true, mock: isMock(), running: isRunning() }));

  // public install page data (preview only when the wallpaper endpoint is not token-protected)
  app.get('/install.json', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    return installInfo({ previewUrl: config.shortcutToken ? null : '/api/wallpaper/latest.jpg' });
  });
  app.get('/kur', async (req, reply) => reply.redirect('/install.html'));

  // ------------------------------------------------------------ public: iPhone Shortcut
  const wallpaperJson = (cur) => wallpaperPayload(cur, {
    downloadUrl: `${config.publicBaseUrl}/api/wallpaper/latest.jpg${config.shortcutToken ? '?token=' + encodeURIComponent(config.shortcutToken) : ''}`,
  });

  app.get('/api/wallpaper/latest', async (req, reply) => {
    if (!shortcutAuthorized(req)) return reply.code(401).send({ error: 'Geçersiz token' });
    const cur = currentWallpaper();
    if (!cur) return reply.code(404).send({ error: 'Henüz duvar kâğıdı yok' });
    reply.header('Cache-Control', 'no-store');
    return wallpaperJson(cur);
  });

  app.get('/api/wallpaper/latest.jpg', async (req, reply) => {
    if (!shortcutAuthorized(req)) return reply.code(401).send({ error: 'Geçersiz token' });
    const cur = currentWallpaper();
    if (!cur || !fs.existsSync(localImagePath(cur.image))) return reply.code(404).send({ error: 'Henüz duvar kâğıdı yok' });
    const etag = `"${cur.image.sha256}"`;
    reply.header('ETag', etag).header('Cache-Control', 'no-cache').header('X-Wallpaper-Id', cur.image.id);
    if (req.headers['if-none-match'] === etag) return reply.code(304).send();
    return reply.type('image/jpeg').send(fs.createReadStream(localImagePath(cur.image)));
  });

  app.post('/api/wallpaper/ack', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (!shortcutAuthorized(req)) return reply.code(401).send({ error: 'Geçersiz token' });
    const b = req.body || {};
    getDb().prepare('INSERT INTO device_acks(ts, image_id, device) VALUES(?,?,?)').run(nowIso(), String(b.image_id || '').slice(0, 80), String(b.device || 'iPhone').slice(0, 80));
    return { ok: true };
  });

  // ------------------------------------------------------------ auth
  app.post('/api/auth/login', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req, reply) => {
    const pw = String(req.body?.password || '');
    if (!pw || !checkPassword(pw)) { log.warn('auth', `Başarısız giriş denemesi (${req.ip})`); return reply.code(401).send({ error: 'Hatalı parola' }); }
    issue(reply);
    return { ok: true };
  });
  app.post('/api/auth/logout', async (req, reply) => { clear(reply); return { ok: true }; });
  app.get('/api/auth/me', async (req) => ({ authed: isAuthed(req) }));

  // ------------------------------------------------------------ admin
  app.register(async (admin) => {
    admin.addHook('preHandler', requireAdmin);
    const db = getDb();

    admin.get('/api/admin/state', async () => {
      const cur = currentWallpaper();
      const lastRun = db.prepare('SELECT * FROM runs ORDER BY id DESC LIMIT 1').get();
      const lastAck = db.prepare('SELECT * FROM device_acks ORDER BY id DESC LIMIT 1').get();
      return {
        current: cur && { image: cur.image, event: eventDto(cur.event), selection: cur.selection },
        settings: getAllSettings(), running: isRunning(), nextRun: nextRun(), lastRun, lastAck,
        mode: { ...modeInfo(), storage: r2Enabled() ? 'Cloudflare R2' : 'Yerel disk' },
        costs: (({ today, budget, neuronsToday, neuronLimit }) => ({ today, budget, neuronsToday, neuronLimit }))(costSummary(1)),
        sources: SOURCES.map((s) => ({ id: s.id, name: s.name, disabled: Boolean(s.disabled), note: s.note || null })),
        shortcut: { endpoint: `${config.publicBaseUrl}/api/wallpaper/latest`, tokenRequired: Boolean(config.shortcutToken) },
      };
    });

    admin.get('/api/admin/candidates', async () => candidatesData());
    admin.get('/api/admin/history', async () => historyData(60));
    admin.get('/api/admin/costs', async () => costSummary(30));
    admin.get('/api/admin/runs', async () => db.prepare('SELECT * FROM runs ORDER BY id DESC LIMIT 30').all());
    admin.get('/api/admin/logs', async () => db.prepare("SELECT * FROM logs WHERE level IN ('warn','error') ORDER BY id DESC LIMIT 100").all());

    admin.put('/api/admin/settings', async (req, reply) => {
      const b = req.body || {};
      const rules = {
        auto_select_enabled: (v) => typeof v === 'boolean',
        importance_threshold: (v) => Number.isFinite(v) && v >= 0 && v <= 100,
        daily_budget_usd: (v) => Number.isFinite(v) && v >= 0 && v <= 100,
        replace_margin: (v) => Number.isFinite(v) && v >= 0 && v <= 50,
        score_decay_per_hour: (v) => Number.isFinite(v) && v >= 0 && v <= 20,
      };
      for (const [k, v] of Object.entries(b)) {
        if (!rules[k]) return reply.code(400).send({ error: `Bilinmeyen ayar: ${k}` });
        if (!rules[k](v)) return reply.code(400).send({ error: `Geçersiz değer: ${k}` });
      }
      for (const [k, v] of Object.entries(b)) setSetting(k, v);
      log.info('admin', 'Ayarlar güncellendi', b);
      return getAllSettings();
    });

    admin.post('/api/admin/run', { config: { rateLimit: { max: 6, timeWindow: '1 minute' } } }, async (req, reply) => {
      if (isRunning()) return reply.code(409).send({ error: 'Bir kontrol zaten çalışıyor' });
      runCheck({ trigger: 'manual' }).catch((e) => log.error('admin', 'Manuel kontrol hatası', e));
      return reply.code(202).send({ started: true });
    });

    admin.post('/api/admin/events/:id/select', { config: { rateLimit: { max: 6, timeWindow: '1 minute' } } }, async (req, reply) => {
      const ev = getEvent(Number(req.params.id));
      if (!ev) return reply.code(404).send({ error: 'Olay bulunamadı' });
      try {
        const r = await createWallpaperForEvent(ev.id, { mode: 'manual', force: Boolean(req.body?.force) });
        log.info('admin', `Manuel seçim: olay #${ev.id}${r.generated ? ' (yeni görsel)' : ' (mevcut görsel)'}`);
        return { image: r.image, generated: r.generated };
      } catch (e) {
        return reply.code(e.name === 'BudgetExceededError' ? 402 : 400).send({ error: e.message });
      }
    });

    admin.post('/api/admin/images/:id/activate', async (req, reply) => {
      try { return { image: activateImage(String(req.params.id)) }; } catch (e) { return reply.code(404).send({ error: e.message }); }
    });
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(ROOT, 'src', 'server.js');
if (isMain) {
  const app = await buildServer();
  await app.listen({ port: config.port, host: config.host });
  console.log(`\nNewsWallpaper AI çalışıyor: ${config.publicBaseUrl}  (dinlenen: ${config.host}:${config.port})`);
  const m = modeInfo();
  console.log(`AI: ${{ openai: 'OpenAI (ücretli)', cloudflare: 'Cloudflare Workers AI (ücretsiz kota)', none: 'yok — sezgisel analiz' }[m.provider]} · Görsel kaynağı: ${m.imageSource} · Depolama: ${r2Enabled() ? 'R2' : 'yerel'}`);
  if (config.adminPasswordGenerated) console.log(`\n⚠  ADMIN_PASSWORD ayarlanmamış. Bu oturum için geçici parola: ${config.adminPassword}\n`);
  startScheduler();
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await app.close(); process.exit(0); });
}
