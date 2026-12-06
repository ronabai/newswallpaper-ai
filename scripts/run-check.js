// CLI: run one full check (same pipeline as the scheduler) and print the result + top candidates.
import { runCheck, currentWallpaper } from '../src/pipeline.js';
import { getDb } from '../src/db.js';
import { aiProvider, config } from '../src/config.js';
import { publicImageUrl, localImagePath } from '../src/storage.js';

console.log(`AI: ${{ openai: 'OpenAI (ücretli)', cloudflare: 'Cloudflare Workers AI (ücretsiz kota)', none: 'yok — sezgisel analiz' }[aiProvider()]} · görsel kaynağı: ${config.imageSource}`);
const res = await runCheck({ trigger: process.argv[2] || 'manual' });
console.log('\nSonuç:', res);
const rows = getDb().prepare(`SELECT e.id, e.final_score, e.eligible, e.category, e.sensitive_type, e.orgs, e.headline_tr, e.ineligible_reason
  FROM run_events r JOIN events e ON e.id = r.event_id WHERE r.run_id = ? ORDER BY r.rank LIMIT 10`).all(res.runId);
console.log('\nİlk 10 aday:');
for (const r of rows) console.log(`  #${r.id} [${r.final_score}] ${r.eligible ? '✓' : '✗'} ${r.category}/${r.sensitive_type} ${r.orgs} — ${r.headline_tr}${r.ineligible_reason ? '  (' + r.ineligible_reason + ')' : ''}`);
const cur = currentWallpaper();
console.log('\nGüncel duvar kâğıdı:', cur ? `${cur.image.id} -> ${publicImageUrl(cur.image)}
  dosya: ${localImagePath(cur.image)}
  görsel: ${cur.image.source_type} ${cur.image.credit ? '— ' + cur.image.credit + ' · ' + cur.image.license : ''}` : 'yok');
