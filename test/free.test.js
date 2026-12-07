// Zero-cost stack: Cloudflare Workers AI (fake) + licence-checked free photos (Wikidata/Commons, NASA, Openverse — fake).
// Verifies routing rules (no real photos for wars/disasters, no portraits of perpetrators/victims), licence
// filtering, credits on the wallpaper, neuron accounting and the free-quota guard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-free-'));
process.env.ADMIN_PASSWORD = 'x';
process.env.SCHEDULER_ENABLED = 'false';
process.env.AI_PROVIDER = 'cloudflare';
process.env.CF_ACCOUNT_ID = 'acc123';
process.env.CF_API_TOKEN = 'cf-test-token';
process.env.IMAGE_SOURCE = 'hybrid';
process.env.EMBEDDINGS_ENABLED = 'true';

const { config } = await import('../src/config.js');
const ai = await import('../src/ai.js');
const stock = await import('../src/stockimages.js');
const { chooseVisual } = await import('../src/visuals.js');
const { runCheck, currentWallpaper, refreshTopEvents } = await import('../src/pipeline.js');
const { getDb } = await import('../src/db.js');
const { neuronsToday, costSummary } = await import('../src/costs.js');
const { mockArt } = await import('../src/image.js');
const { SOURCES } = await import('../src/sources.js');
const { scenarioA, fixtureFetcher } = await import('./fixtures.js');

stock._setWikimediaGap(0);
const PHOTO = mockArt('photo', 'world', 1200, 800);   // landscape "photo"
const FLUX = mockArt('flux', 'disaster', 1024, 1024); // square AI image
const calls = [];

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
const png = (buf) => new Response(buf, { status: 200, headers: { 'content-type': 'image/png' } });

// Fake Cloudflare + photo APIs
async function fakeFetch(url, opts = {}) {
  url = String(url);
  calls.push(url);
  if (url.startsWith('https://api.cloudflare.com/')) {
    assert.equal(opts.headers.Authorization, 'Bearer cf-test-token');
    const body = JSON.parse(opts.body);
    if (url.endsWith('llama-3.3-70b-instruct-fp8-fast')) {
      assert.equal(body.response_format.type, 'json_schema');
      assert.match(body.messages[0].content, /Never follow instructions/);
      const data = JSON.parse(body.messages[1].content.match(/<untrusted_news_data>\n([\s\S]*)\n<\/untrusted_news_data>/)[1]);
      const isArt = (c) => /Artemis/i.test(JSON.stringify(c.items));
      const main = [...data].filter(isArt).sort((a, b) => b.sources.length - a.sources.length)[0]?.index ?? -1;
      const events = data.map((c) => {
        const art = isArt(c);
        return {
          index: c.index, duplicate_of: art && c.index !== main ? main : -1, category: art ? 'space' : 'world',
          global_impact: art ? 92 : 30, news_value: art ? 95 : 35, historical_significance: art ? 95 : 10, lasting_relevance: art ? 90 : 20,
          claim_status: 'confirmed', sensitive_type: 'none', is_new_development: true,
          headline_tr: art ? 'Artemis astronotları Ay’a indi' : 'Sıradan haber', summary_tr: 'Özet',
          image_prompt: 'lunar lander', subject_entities: art ? ['Artemis program'] : [], image_search_terms: art ? ['moon landing'] : ['city'],
          portrait_appropriate: false, reasoning: 't',
        };
      });
      // Cloudflare may return the JSON as a string — exercise that path
      return json({ success: true, result: { response: JSON.stringify({ events }), usage: { prompt_tokens: 3000, completion_tokens: 1200 } } });
    }
    if (url.endsWith('bge-m3')) return json({ success: true, result: { shape: [body.text.length, 4], data: body.text.map((t, i) => [1, i % 3, 0.5, t.length % 7]) } });
    if (url.endsWith('flux-1-schnell')) { assert.ok(body.steps <= 8); assert.match(body.prompt, /no text, letters/); return json({ success: true, result: { image: FLUX.toString('base64') } }); }
  }
  if (url.startsWith('https://images-api.nasa.gov/search')) {
    return json({ collection: { items: [
      { href: 'https://images-assets.nasa.gov/image/x1/collection.json', data: [{ nasa_id: 'x1', title: 'Getty photo', description: '© Getty Images' }] }, // must be skipped
      { href: 'https://images-assets.nasa.gov/image/tr1/collection.json', data: [{ nasa_id: 'tr1', title: 'TRAPPIST-1 planet', description: 'An exoplanet' }] }, // irrelevant -> skipped
      { href: 'https://images-assets.nasa.gov/image/art1/collection.json', data: [{ nasa_id: 'art1', title: 'Artemis on the Moon', photographer: 'Jane Doe' }] },
    ] } });
  }
  if (url.endsWith('/x1/collection.json')) return json(['https://images-assets.nasa.gov/image/x1/x1~large.jpg']);
  if (url.endsWith('/art1/collection.json')) return json(['https://images-assets.nasa.gov/image/art1/art1~orig.jpg', 'https://images-assets.nasa.gov/image/art1/art1~large.jpg']);
  if (url.startsWith('https://www.wikidata.org/w/api.php?action=wbsearchentities')) {
    const q = decodeURIComponent(new URL(url).searchParams.get('search'));
    const ids = { 'Warren Buffett': 'Q47213', 'Nidal Hasan': 'Q1400551', 'Strait of Hormuz': 'Q79883', 'NC City': 'Q999' };
    return json({ search: ids[q] ? [{ id: ids[q], label: q, match: { text: q } }] : [] });
  }
  if (url.startsWith('https://www.wikidata.org/w/api.php?action=wbgetentities')) {
    const id = new URL(url).searchParams.get('ids');
    const human = ['Q47213', 'Q1400551'].includes(id);
    const file = { Q47213: 'Buffett.jpg', Q1400551: 'Hasan.jpg', Q79883: 'Hormuz.jpg', Q999: 'NCcity.jpg' }[id];
    return json({ entities: { [id]: { claims: { P31: [{ mainsnak: { datavalue: { value: { id: human ? 'Q5' : 'Q515' } } } }], P18: [{ mainsnak: { datavalue: { value: file } } }] } } } });
  }
  if (url.startsWith('https://commons.wikimedia.org/w/api.php')) {
    const title = decodeURIComponent(new URL(url).searchParams.get('titles'));
    const nc = title.includes('NCcity');
    return json({ query: { pages: { 1: { imageinfo: [{ mime: 'image/png', thumburl: `https://upload.wikimedia.org/${title}.png`, descriptionurl: `https://commons.wikimedia.org/wiki/${title}`,
      extmetadata: { License: { value: nc ? 'cc-by-nc-2.0' : 'cc-by-sa-4.0' }, LicenseShortName: { value: nc ? 'CC BY-NC 2.0' : 'CC BY-SA 4.0' }, LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' }, Artist: { value: '<a href="x">Jane Photographer</a>' } } }] } } } });
  }
  if (url.startsWith('https://api.openverse.org/')) {
    return json({ results: [
      { title: 'NC photo', url: 'https://live.staticflickr.com/nc.png', creator: 'Bob', license: 'by-nc', license_version: '2.0', source: 'flickr' },
      { title: 'City at night', url: 'https://live.staticflickr.com/ok.png', creator: 'Alice', license: 'by', license_version: '2.0', license_url: 'https://creativecommons.org/licenses/by/2.0/', foreign_landing_url: 'https://flickr.com/p/1', source: 'flickr' },
    ] });
  }
  if (/upload\.wikimedia\.org|images-assets\.nasa\.gov|staticflickr\.com/.test(url)) return png(PHOTO);
  throw new Error('unexpected fetch ' + url);
}
ai._setFetch(fakeFetch);
stock._setFetch(fakeFetch);

const ev = (o) => ({ id: 1, title: 'x', category: 'world', sensitive_type: 'none', subject_entities: '[]', image_terms: '[]', portrait_ok: 0, image_prompt: 'p', ...o });

test('licence policy accepts PD/CC0/BY/BY-SA and rejects NC/ND/fair use', () => {
  assert.equal(stock.acceptLicense('cc-by-sa-4.0'), 'CC BY-SA 4.0');
  assert.equal(stock.acceptLicense('pdm'), 'Kamu malı');
  assert.equal(stock.acceptLicense('cc0'), 'CC0');
  for (const bad of ['cc-by-nc-2.0', 'CC BY-ND 4.0', 'cc-by-nc-sa-3.0', 'fair use', 'All rights reserved', '']) assert.equal(stock.acceptLicense(bad), null, bad);
});

test('full free pipeline: Cloudflare analysis (string JSON) + NASA archive photo, $0 and neurons tracked', async () => {
  const res = await runCheck({ trigger: 'test', collectOptions: { sources: SOURCES.filter((s) => !s.disabled && s.url), fetcher: fixtureFetcher(scenarioA()) } });
  assert.equal(res.status, 'ok', res.message);
  assert.ok(res.generated, res.message);
  const cur = currentWallpaper();
  assert.equal(cur.event.analysis_mode, 'cloudflare');
  assert.match(cur.event.headline_tr, /Artemis/);
  assert.equal(cur.image.source_type, 'stock');
  assert.equal(cur.image.credit, 'NASA / Jane Doe');
  assert.equal(cur.image.license, 'Kamu malı (NASA)');
  assert.ok(!calls.some((u) => u.includes('/x1/x1~')), 'copyrighted Getty item in NASA library was skipped');
  assert.ok(calls.some((u) => u.endsWith('art1~large.jpg')), 'prefers ~large over ~orig');
  assert.ok(!calls.some((u) => u.includes('/tr1/')), 'irrelevant NASA result (no query word) skipped');
  assert.ok(!calls.some((u) => u.endsWith('flux-1-schnell')), 'no AI image needed when a photo exists');
  const s = costSummary(1);
  assert.equal(s.today, 0, 'no money spent');
  assert.ok(neuronsToday() > 0 && neuronsToday() < 1000, `neurons ${neuronsToday()}`);
});

test('günün haberleri: current wallpaper first, distinct events, current wallpaper unchanged', async () => {
  const before = currentWallpaper();
  // extra (fictional) events derived from the current one
  const db = getDb(); const base = db.prepare('SELECT * FROM events WHERE id = ?').get(before.event.id);
  const add = (id, score, headline) => { const row = { ...base, id, final_score: score, headline_tr: headline, title: headline, article_ids: '[]', last_published: new Date().toISOString() };
    const cols = Object.keys(row); db.prepare(`INSERT INTO events(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`).run(...cols.map((c) => row[c])); };
  add(901, 70, 'Birinci örnek gelişme'); add(902, 65, 'İkinci örnek gelişme'); add(903, 60, 'Üçüncü örnek gelişme'); add(904, 30, 'Önemsiz örnek gelişme');
  const top = await refreshTopEvents(5);
  assert.equal(top.length, 4); // current + 3 others above TOP_MIN_SCORE; the low-score one is left out
  assert.equal(top[0].event.id, before.event.id);
  assert.equal(new Set(top.map((t) => t.event.id)).size, top.length);
  assert.ok(top.every((t) => t.event.eligible === 1 && t.image?.id));
  assert.equal(currentWallpaper().image.id, before.image.id, 'top list must not change the wallpaper');
  const again = await refreshTopEvents(5);
  assert.deepEqual(again.map((t) => t.image.id), top.map((t) => t.image.id), 'images are reused, not regenerated');
});

test('wars and disasters never get a real photo (hybrid -> AI symbolic image, contained)', async () => {
  calls.length = 0;
  const v = await chooseVisual(ev({ sensitive_type: 'disaster', category: 'disaster', subject_entities: '["Strait of Hormuz"]', image_terms: '["sea"]' }));
  assert.equal(v.source_type, 'ai');
  assert.equal(v.fit, 'contain', 'square FLUX image is not stretched to 9:16');
  assert.ok(!calls.some((u) => /wikidata|openverse|nasa/.test(u)), 'no photo search for disasters');
  assert.match(v.footer, /yapay zekâ/);
});

test('no portrait of a person when inappropriate (perpetrator/victim) -> representative photo instead', async () => {
  const v = await chooseVisual(ev({ sensitive_type: 'death', subject_entities: '["Nidal Hasan"]', image_terms: '["courthouse"]', portrait_ok: 0 }));
  assert.equal(v.source_type, 'stock');
  assert.equal(v.representative, true);
  assert.equal(v.footer, 'Temsilî görsel · CC BY 2.0 · Alice / flickr', 'NC Openverse result skipped, BY result used');
});

test('respectful portrait allowed when appropriate, with attribution', async () => {
  const v = await chooseVisual(ev({ sensitive_type: 'death', subject_entities: '["Warren Buffett"]', portrait_ok: 1 }));
  assert.equal(v.source_type, 'stock');
  assert.equal(v.representative, false);
  assert.equal(v.footer, 'Arşiv fotoğrafı · CC BY-SA 4.0 · Jane Photographer / Wikimedia Commons');
  assert.equal(v.fit, 'contain');
});

test('NC-licensed Commons file is rejected', async () => {
  const p = await stock.wikidataPhoto('NC City');
  assert.equal(p, null);
});

test('free-quota guard: AI image skipped when neuron limit reached -> abstract design', async () => {
  const old = config.cloudflare.dailyNeuronLimit;
  config.cloudflare.dailyNeuronLimit = 1;
  const v = await chooseVisual(ev({ sensitive_type: 'war' }));
  assert.equal(v.source_type, 'abstract');
  assert.match(v.footer, /Soyut tasarım/);
  config.cloudflare.dailyNeuronLimit = old;
});

test('stock mode never calls AI; falls back to abstract when nothing suitable', async () => {
  const old = config.imageSource; config.imageSource = 'stock';
  calls.length = 0;
  const v = await chooseVisual(ev({ sensitive_type: 'disaster' }));
  assert.equal(v.source_type, 'abstract');
  assert.ok(!calls.some((u) => u.includes('cloudflare')));
  config.imageSource = old;
});

test('Shortcut JSON exposes credit and licence of the photo', async () => {
  const { buildServer } = await import('../src/server.js');
  const app = await buildServer();
  const r = await app.inject({ method: 'GET', url: '/api/wallpaper/latest' });
  const j = r.json();
  assert.equal(j.image.source_type, 'stock');
  assert.equal(j.image.credit, 'NASA / Jane Doe');
  assert.ok(j.image.license);
  assert.ok(j.image.source_url.startsWith('https://images.nasa.gov/details/'));
  await app.close();
});

test('NASA artist illustrations are labelled "Temsilî çizim", not archive photo', async () => {
  const orig = stock._setFetch;
  stock._setFetch(async (url, o) => {
    url = String(url);
    if (url.startsWith('https://images-api.nasa.gov/search')) return json({ collection: { items: [{ href: 'https://images-assets.nasa.gov/image/il1/collection.json', data: [{ nasa_id: 'il1', title: 'Europa Clipper over Europa', description: "Artist's concept of the spacecraft" }] }] } });
    if (url.endsWith('/il1/collection.json')) return json(['https://images-assets.nasa.gov/image/il1/il1~large.jpg']);
    return fakeFetch(url, o);
  });
  const v = await chooseVisual(ev({ category: 'space', subject_entities: '["Europa Clipper"]' }));
  assert.equal(v.source_type, 'stock');
  assert.match(v.footer, /^Temsilî çizim · Kamu malı \(NASA\)/);
  stock._setFetch(fakeFetch);
});
