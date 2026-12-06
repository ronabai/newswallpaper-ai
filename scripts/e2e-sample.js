// Uçtan uca örnek: KURGUSAL örnek haber setiyle (test/fixtures.js) tüm hattı çalıştırır ve üretilen
// duvar kâğıdının yolunu yazdırır. Ayrı bir veri klasörü kullanır, gerçek veritabanınıza dokunmaz.
//   npm run e2e                      -> anahtar yoksa sezgisel mod + ücretsiz fotoğraf
//   CF_ACCOUNT_ID=.. CF_API_TOKEN=.. npm run e2e -> Cloudflare ücretsiz kota ile gerçek AI
//   OPENAI_API_KEY=sk-... npm run e2e -> GERÇEK OpenAI analiz + görsel (≈ $0.10-0.20)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-sample-'));
process.env.SCHEDULER_ENABLED = 'false';
process.env.ADMIN_PASSWORD ||= 'sample';

const { aiProvider, config } = await import('../src/config.js');
const { runCheck, currentWallpaper } = await import('../src/pipeline.js');
const { SOURCES } = await import('../src/sources.js');
const { costSummary } = await import('../src/costs.js');
const { scenarioA, fixtureFetcher } = await import('../test/fixtures.js');

console.log(`AI: ${aiProvider()} · görsel kaynağı: ${config.imageSource}`);
console.log(`Veri klasörü: ${config.dataDir}\n`);

const res = await runCheck({
  trigger: 'test',
  collectOptions: { sources: SOURCES.filter((s) => !s.disabled && s.url), fetcher: fixtureFetcher(scenarioA()) },
});
console.log('\nSonuç:', res.status, '-', res.message);
if (!currentWallpaper() && res.status === 'ok') {
  // Same as pressing "Seç ve üret" in the panel: an explicit, labelled manual override.
  const { getDb } = await import('../src/db.js');
  const { createWallpaperForEvent } = await import('../src/pipeline.js');
  const top = getDb().prepare('SELECT e.id, e.final_score FROM run_events r JOIN events e ON e.id = r.event_id WHERE r.run_id = ? AND e.eligible = 1 ORDER BY r.rank LIMIT 1').get(res.runId);
  if (top) {
    console.log(`Otomatik eşik geçilmedi -> en yüksek uygun aday (#${top.id}, puan ${top.final_score}) MANUEL seçiliyor.`);
    await createWallpaperForEvent(top.id, { mode: 'manual' });
  }
}
const cur = currentWallpaper();
if (cur) {
  console.log('\nSeçilen olay   :', cur.event.headline_tr);
  console.log('Özet           :', cur.event.summary_tr);
  console.log('Önem puanı     :', cur.event.final_score, `(küresel ${cur.event.global_impact}, haber ${cur.event.news_value}, güvenilirlik ${cur.event.credibility}, tarihsel ${cur.event.historical}, güncellik ${cur.event.recency})`);
  console.log('Kaynaklar      :', JSON.parse(cur.event.orgs).join(', '));
  console.log('Duvar kâğıdı   :', (await import('../src/storage.js')).localImagePath(cur.image));
  console.log('Maliyet (bugün): $' + costSummary(1).today.toFixed(4));
} else {
  console.log('Duvar kâğıdı üretilmedi.');
  process.exitCode = 1;
}
