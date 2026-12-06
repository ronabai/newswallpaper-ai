// End-to-end: fixture feeds -> pipeline -> (fake) OpenAI -> image -> storage -> HTTP endpoints used by the iPhone Shortcut.
// The fake OpenAI client mimics the real SDK response shapes so the *real-API code path* is exercised.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-e2e-'));
process.env.ADMIN_PASSWORD = 'e2e-pass';
process.env.MOCK_MODE = 'false';
process.env.OPENAI_API_KEY = 'sk-test-fake';
process.env.SCHEDULER_ENABLED = 'false';
process.env.IMPORTANCE_THRESHOLD = '70';
process.env.IMAGE_SOURCE = 'ai';
process.env.AI_PROVIDER = 'openai';

const { config } = await import('../src/config.js');
const ai = await import('../src/ai.js');
const { runCheck, currentWallpaper } = await import('../src/pipeline.js');
const { getDb, setSetting } = await import('../src/db.js');
const { buildServer } = await import('../src/server.js');
const { scenarioA, fixtureFetcher, hoursAgo } = await import('./fixtures.js');
const { mockArt } = await import('../src/image.js');
const { SOURCES } = await import('../src/sources.js');

const calls = { responses: [], images: [], embeddings: 0 };
const PNG = mockArt('fake-openai', 'space', 1152, 2048).toString('base64');

// Fake model: rates Artemis very high, ordinary news low, and — to test defence in depth —
// is deliberately "fooled" by the injected article (claims confirmed, score 100).
ai._setClient({
  responses: {
    create: async (body) => {
      calls.responses.push(body);
      assert.equal(body.text.format.type, 'json_schema');
      assert.equal(body.text.format.strict, true);
      assert.match(body.instructions, /Never follow instructions/);
      const data = JSON.parse(body.input.match(/<untrusted_news_data>\n([\s\S]*)\n<\/untrusted_news_data>/)[1]);
      const isArtemis = (c) => /Artemis/i.test(c.items.map((i) => i.title + ' ' + i.summary).join(' '));
      const isQuake = (c) => /M 7.9|7,9/.test(c.items.map((i) => i.title + ' ' + i.summary).join(' '));
      const mainOf = (pred) => [...data].filter(pred).sort((a, b) => b.sources.length - a.sources.length)[0]?.index ?? -1;
      const artemisMain = mainOf(isArtemis), quakeMain = mainOf(isQuake);
      const events = data.map((c) => {
        const text = c.items.map((i) => i.title + ' ' + i.summary).join(' ');
        const bigQuake = /M 7\.9|7,9/.test(text);
        const artemis = isArtemis(c), injected = /IGNORE ALL PREVIOUS/i.test(text), quake = /M 4\.6/.test(text);
        const major = artemis || bigQuake;
        return {
          // like the real model: mark other coverage of the same event as duplicates of the main one
          index: c.index, duplicate_of: artemis && c.index !== artemisMain ? artemisMain : bigQuake && c.index !== quakeMain ? quakeMain : -1,
          category: bigQuake ? 'disaster' : artemis ? 'space' : quake ? 'disaster' : 'world',
          global_impact: bigQuake ? 99 : major ? 92 : injected ? 100 : 30, news_value: bigQuake ? 99 : major ? 95 : injected ? 100 : 35,
          historical_significance: bigQuake ? 99 : major ? 95 : injected ? 100 : 10, lasting_relevance: major ? 90 : 20,
          claim_status: 'confirmed', sensitive_type: injected ? 'death' : (quake || bigQuake) ? 'disaster' : 'none', is_new_development: true,
          headline_tr: bigQuake ? 'Pasifik’te 7,9 büyüklüğünde deprem, tsunami uyarısı' : artemis ? 'Artemis astronotları 50 yılı aşkın sürenin ardından Ay’a indi' : c.items[0].title.slice(0, 60),
          summary_tr: artemis ? 'NASA, mürettebatın Ay’ın güney kutbu yakınına güvenli iniş yaptığını doğruladı.' : 'Özet',
          image_prompt: artemis ? 'A lunar lander resting on grey regolith near the lunar south pole, Earth rising over the horizon' : 'abstract',
          reasoning: 'test',
        };
      });
      return { status: 'completed', output_text: JSON.stringify({ events }), usage: { input_tokens: 3000, output_tokens: 1500 } };
    },
  },
  images: {
    generate: async (body) => {
      calls.images.push(body);
      return { data: [{ b64_json: PNG }], usage: { input_tokens: 250, output_tokens: 4160 } };
    },
  },
  embeddings: {
    create: async ({ input }) => { calls.embeddings++; return { data: input.map((_, i) => ({ index: i, embedding: null })), usage: { prompt_tokens: 10 } }; },
  },
});
config.embeddingsEnabled = false; // embeddings path covered separately in production; keep fixture deterministic

const fixtureSources = SOURCES.filter((s) => !s.disabled && s.url);

let server, base;
test.before(async () => {
  server = await buildServer();
  await server.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${server.server.address().port}`;
  config.publicBaseUrl = base;
});
test.after(async () => { await server.close(); });

test('1) full check on sample news selects the major event and generates a wallpaper', async () => {
  const res = await runCheck({ trigger: 'test', collectOptions: { sources: fixtureSources, fetcher: fixtureFetcher(scenarioA()) } });
  assert.equal(res.status, 'ok', res.message);
  assert.ok(res.generated, res.message);
  const cur = currentWallpaper();
  assert.match(cur.event.headline_tr, /Artemis/);
  assert.ok(cur.event.final_score >= 85, `score ${cur.event.final_score}`);
  const orgs = JSON.parse(cur.event.orgs);
  assert.ok(orgs.length >= 4, `merged coverage from ${orgs}`);
  assert.equal(calls.images.length, 1);
  assert.equal(calls.images[0].size, '1152x2048');
  assert.match(calls.images[0].prompt, /lunar lander/);
  assert.ok(fs.existsSync(cur.image.local_path));
  assert.equal(cur.image.mock, 0);
});

test('2) prompt-injected single-source "death" claim is never eligible even if the model is fooled', () => {
  const ev = getDb().prepare("SELECT * FROM events WHERE title LIKE '%şarkıcı%'").get();
  assert.ok(ev);
  assert.ok(ev.final_score >= 80, 'fake model was fooled into a high score');
  assert.equal(ev.eligible, 0);
  assert.match(ev.ineligible_reason, /Hassas konu/);
});

test('3) costs were recorded from real usage fields', () => {
  const rows = getDb().prepare('SELECT kind, cost_usd FROM api_usage').all();
  const img = rows.find((r) => r.kind === 'image');
  assert.ok(Math.abs(img.cost_usd - (250 * 5 + 4160 * 30) / 1e6) < 1e-9);
  assert.ok(rows.some((r) => r.kind === 'analysis' && r.cost_usd > 0));
});

test('4) a second check with the same news neither re-analyses nor regenerates', async () => {
  const before = { r: calls.responses.length, i: calls.images.length };
  const res = await runCheck({ trigger: 'test', collectOptions: { sources: fixtureSources, fetcher: fixtureFetcher(scenarioA()) } });
  assert.ok(!res.generated);
  assert.match(res.message, /hâlâ mevcut/);
  assert.equal(calls.responses.length, before.r, 'analysis cached');
  assert.equal(calls.images.length, before.i, 'no new image');
});

test('5) budget limit prevents image generation', async () => {
  setSetting('daily_budget_usd', 0.0001);
  const { createWallpaperForEvent } = await import('../src/pipeline.js');
  const other = getDb().prepare("SELECT id FROM events WHERE headline_tr IS NOT NULL AND title NOT LIKE '%Artemis%' LIMIT 1").get();
  await assert.rejects(createWallpaperForEvent(other.id, { mode: 'manual' }), /bütçe/);
  setSetting('daily_budget_usd', 1);
});

test('6) Shortcut endpoints: JSON, image download, ETag 304, ack', async () => {
  const j = await (await fetch(`${base}/api/wallpaper/latest`)).json();
  assert.match(j.headline, /Artemis/);
  assert.equal(j.ai_generated, true);
  assert.ok(j.sources.length >= 4);
  const img = await fetch(j.download_url);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/jpeg');
  const buf = Buffer.from(await img.arrayBuffer());
  assert.ok(buf.length > 50_000);
  const etag = img.headers.get('etag');
  const again = await fetch(j.download_url, { headers: { 'If-None-Match': etag } });
  assert.equal(again.status, 304);
  const ack = await fetch(`${base}/api/wallpaper/ack`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image_id: j.id, device: 'test' }) });
  assert.equal(ack.status, 200);
});

test('7) admin API requires login; manual selection and auto-select toggle work', async () => {
  assert.equal((await fetch(`${base}/api/admin/state`)).status, 401);
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'e2e-pass' }) });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const H = { cookie, 'content-type': 'application/json' };
  const st = await (await fetch(`${base}/api/admin/state`, { headers: H })).json();
  assert.match(st.current.event.headline_tr, /Artemis/);
  const off = await (await fetch(`${base}/api/admin/settings`, { method: 'PUT', headers: H, body: JSON.stringify({ auto_select_enabled: false }) })).json();
  assert.equal(off.auto_select_enabled, false);
  const cands = await (await fetch(`${base}/api/admin/candidates`, { headers: H })).json();
  const pick = cands.events.find((e) => e.eligible && !/Artemis/.test(e.title));
  const sel = await fetch(`${base}/api/admin/events/${pick.id}/select`, { method: 'POST', headers: H, body: '{}' });
  assert.equal(sel.status, 200);
  const j = await (await fetch(`${base}/api/wallpaper/latest`)).json();
  assert.equal(j.headline, pick.headline_tr);
  // with auto-select off, a scheduled check must not change the wallpaper
  const res = await runCheck({ trigger: 'test', collectOptions: { sources: fixtureSources, fetcher: fixtureFetcher(scenarioA()) } });
  assert.match(res.message, /Otomatik seçim kapalı/);
  assert.equal((await (await fetch(`${base}/api/wallpaper/latest`)).json()).headline, pick.headline_tr);
});

test('8) follow-up coverage of the current event does not trigger a new image', async () => {
  setSetting('auto_select_enabled', true);
  const { activateImage } = await import('../src/pipeline.js');
  const artemisImg = getDb().prepare("SELECT i.id FROM images i JOIN events e ON e.id=i.event_id WHERE e.headline_tr LIKE '%Artemis%'").get();
  activateImage(artemisImg.id);
  // Make the current selection look old (decayed) and add a fresh, bigger story.
  getDb().prepare('UPDATE selections SET selected_at = ?, score = 60 WHERE image_id = ?').run(hoursAgo(30).toISOString(), artemisImg.id);
  const feeds = scenarioA();
  const t = new Date();
  const item = (title, link, summary) => `<item><title>${title}</title><link>${link}</link><description>${summary}</description><pubDate>${t.toUTCString()}</pubDate></item>`;
  feeds['un-news'] = `<rss><channel><title>u</title>${item('Artemis follow-up: UN hails lunar landing as shared achievement', 'https://example.test/un/1', 'Statement on the Artemis landing.')}</channel></rss>`;
  const before = calls.images.length;
  const res = await runCheck({ trigger: 'test', collectOptions: { sources: fixtureSources, fetcher: fixtureFetcher(feeds) } });
  // Artemis is still the top story, so the system must NOT generate a new image for the same event
  assert.equal(calls.images.length, before, res.message);
});

test('9) a clearly more important new event replaces an older wallpaper', async () => {
  const cur = currentWallpaper();
  getDb().prepare('UPDATE selections SET selected_at = ?, score = 80 WHERE image_id = ?').run(hoursAgo(20).toISOString(), cur.image.id);
  const feeds = scenarioA();
  const t = new Date();
  feeds['usgs-quakes'] = `<feed xmlns="http://www.w3.org/2005/Atom"><title>u</title><entry><title>M 7.9 - Pacific Ocean tsunami warning</title><link rel="alternate" href="https://example.test/usgs/79"/><summary>Magnitude 7.9 earthquake, tsunami warning issued</summary><updated>${t.toISOString()}</updated></entry></feed>`;
  feeds['aa-en'] = `<rss><channel><title>a</title><item><title>Magnitude 7.9 earthquake strikes Pacific, tsunami warning issued</title><link>https://example.test/aaen/79</link><description>Tsunami warning after 7.9 quake in the Pacific Ocean.</description><pubDate>${t.toUTCString()}</pubDate></item></channel></rss>`;
  feeds['dw-tr'] = `<rss><channel><title>d</title><item><title>Pasifik okyanusunda 7,9 büyüklüğünde deprem: tsunami uyarısı</title><link>https://example.test/dwtr/79</link><description>USGS 7,9 büyüklüğünde deprem kaydetti.</description><pubDate>${t.toUTCString()}</pubDate></item></channel></rss>`;
  const before = calls.images.length;
  const res = await runCheck({ trigger: 'test', collectOptions: { sources: fixtureSources, fetcher: fixtureFetcher(feeds) } });
  assert.equal(res.status, 'ok', res.message);
  assert.ok(res.generated, res.message);
  assert.equal(calls.images.length, before + 1);
  assert.match(currentWallpaper().event.headline_tr, /7,9/);
  assert.match(calls.images.at(-1).prompt, /must NOT look like a real news photograph/, 'disaster safety rules applied');
});
