// Health check: flags missing AI, repeated AI failures, failing sources, stale wallpaper and failed builds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-health-'));
process.env.ADMIN_PASSWORD = 'x';
process.env.SCHEDULER_ENABLED = 'false';
process.env.AI_PROVIDER = 'cloudflare';
process.env.CF_ACCOUNT_ID = 'acc123';
process.env.CF_API_TOKEN = 'cf-test-token';

const { getDb, setSetting } = await import('../src/db.js');
const { config } = await import('../src/config.js');
const { checkHealth, report } = await import('../scripts/health.js');

const NOW = Date.parse('2026-12-08T12:00:00Z');
const iso = (hoursAgo) => new Date(NOW - hoursAgo * 3600_000).toISOString();
const db = getDb();

function reset({ selectedHoursAgo = 2 } = {}) {
  for (const t of ['runs', 'logs', 'selections', 'images']) db.prepare(`DELETE FROM ${t}`).run();
  for (const h of [3, 2, 1, 0]) db.prepare("INSERT INTO runs(started_at, finished_at, trigger, status, message) VALUES(?,?,?,?,?)").run(iso(h), iso(h), 'schedule', 'ok', 'ok');
  db.prepare("INSERT INTO images(id, event_id, created_at) VALUES('img1', 1, ?)").run(iso(selectedHoursAgo));
  db.prepare("INSERT INTO selections(event_id, image_id, selected_at, score, mode) VALUES(1, 'img1', ?, 80, 'auto')").run(iso(selectedHoursAgo));
  setSetting('current_image_id', 'img1');
}
const log = (hoursAgo, message, scope = 'pipeline') => db.prepare('INSERT INTO logs(ts, level, scope, message) VALUES(?,?,?,?)').run(iso(hoursAgo), 'error', scope, message);

test('healthy system', () => {
  reset();
  const h = checkHealth({ now: NOW });
  assert.equal(h.healthy, true, report(h));
});

test('AI failing in the last three checks is reported', () => {
  reset();
  for (const h of [1.9, 0.9, 0]) log(h, 'AI analizi başarısız, sezgisel puanlamaya geçildi: HTTP 401');
  const h = checkHealth({ now: NOW });
  assert.equal(h.healthy, false);
  assert.match(h.problems.join(' '), /3 kontrolde başarısız.*HTTP 401/);
});

test('one AI failure alone is not a problem', () => {
  reset();
  log(0, 'AI analizi başarısız, sezgisel puanlamaya geçildi: timeout');
  assert.equal(checkHealth({ now: NOW }).healthy, true);
});

test('failed build, failing sources and a stale wallpaper are reported', () => {
  reset({ selectedHoursAgo: 120 });
  for (let i = 0; i < 12; i++) log(0, `Kaynak alınamadı: s${i}`, 'feeds');
  const h = checkHealth({ now: NOW, buildOutcome: 'failure' });
  assert.equal(h.healthy, false);
  const all = h.problems.join(' | ');
  assert.match(all, /Kontrol adımı başarısız/);
  assert.match(all, /kaynaklarının çoğu alınamadı/);
  assert.match(all, /5 gündür değişmedi/);
});

test('missing AI configuration is reported', () => {
  reset();
  const old = config.aiProvider; config.aiProvider = 'none';
  try { assert.match(checkHealth({ now: NOW }).problems.join(' '), /Yapay zekâ bağlı değil/); }
  finally { config.aiProvider = old; }
});
