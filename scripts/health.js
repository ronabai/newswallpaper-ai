// System health check, run by the workflow after every check.
// Prints a Turkish markdown report and writes `unhealthy=true|false` to $GITHUB_OUTPUT.
// The workflow opens a GitHub issue (the owner is notified by e-mail) while unhealthy and closes it when healthy again.
//
//   BUILD_OUTCOME = outcome of the build step (success | failure | cancelled)
import fs from 'node:fs';

process.env.SCHEDULER_ENABLED = 'false';
const { aiProvider } = await import('../src/config.js');
const { getDb, getSetting, closeDb } = await import('../src/db.js');
const { activeSources } = await import('../src/sources.js');

export function checkHealth({ now = Date.now(), buildOutcome = 'success' } = {}) {
  const db = getDb();
  const problems = [];
  const notes = [];
  const hoursAgo = (iso) => (now - new Date(iso).getTime()) / 3600_000;

  if (buildOutcome && buildOutcome !== 'success') problems.push(`Kontrol adımı başarısız oldu (${buildOutcome}). Actions sayfasındaki son çalışmanın kaydına bakın.`);

  const runs = db.prepare('SELECT * FROM runs ORDER BY id DESC LIMIT 4').all();
  const last = runs[0];
  if (!last) problems.push('Hiç kontrol kaydı yok.');
  else {
    if (last.status === 'error') problems.push(`Son kontrol hata verdi: ${last.message || 'bilinmeyen hata'}`);
    if (runs[1] && hoursAgo(runs[1].started_at) - hoursAgo(last.started_at) > 3) {
      notes.push(`Önceki kontrolle bu kontrol arasında ${Math.round(hoursAgo(runs[1].started_at) - hoursAgo(last.started_at))} saat boşluk var (saatlik zincir kopmuş, yedek zamanlayıcı yeniden başlattı).`);
    }
  }

  // AI: must be configured, and must not fail in three checks in a row.
  if (aiProvider() === 'none') problems.push('Yapay zekâ bağlı değil (CF_ACCOUNT_ID / CF_API_TOKEN). Başlıklar çevrilmiyor, puanlama basit kurallarla yapılıyor.');
  else if (runs.length >= 3) {
    const since = runs[2].started_at;
    const fails = db.prepare("SELECT COUNT(*) AS n FROM logs WHERE ts >= ? AND scope = 'pipeline' AND message LIKE 'AI analizi başarısız%'").get(since).n;
    const lastErr = db.prepare("SELECT message FROM logs WHERE ts >= ? AND scope = 'pipeline' AND message LIKE 'AI analizi başarısız%' ORDER BY id DESC LIMIT 1").get(since);
    if (fails >= 3) problems.push(`Yapay zekâ analizi son 3 kontrolde başarısız oldu. Son hata: ${lastErr?.message || '-'}`);
  }

  // News sources: more than half failing in the last check.
  if (last) {
    const failed = db.prepare("SELECT COUNT(*) AS n FROM logs WHERE ts >= ? AND message LIKE 'Kaynak alınamadı%'").get(last.started_at).n;
    const total = activeSources().length;
    if (failed > total / 2) problems.push(`Haber kaynaklarının çoğu alınamadı (${failed}/${total}).`);
    else if (failed) notes.push(`${failed} kaynak alınamadı.`);
  }

  // Wallpaper not changed for 4 days: possible, but suspicious with hourly checks.
  const curId = getSetting('current_image_id');
  const sel = curId ? db.prepare('SELECT selected_at FROM selections WHERE image_id = ? ORDER BY id DESC LIMIT 1').get(curId) : null;
  if (!sel) problems.push('Yayında duvar kâğıdı yok.');
  else if (hoursAgo(sel.selected_at) > 96) problems.push(`Duvar kâğıdı ${Math.round(hoursAgo(sel.selected_at) / 24)} gündür değişmedi.`);

  return { healthy: problems.length === 0, problems, notes, lastRun: last?.started_at || null };
}

export function report(h) {
  const lines = [h.healthy ? '## ✅ Sistem sağlıklı' : '## ⚠️ Sistemde sorun var'];
  if (h.problems.length) lines.push('', '**Sorunlar:**', ...h.problems.map((p) => `- ${p}`));
  if (h.notes.length) lines.push('', '**Notlar:**', ...h.notes.map((p) => `- ${p}`));
  lines.push('', `Son kontrol: ${h.lastRun || '-'}`);
  return lines.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('health.js')) {
  let h;
  try { h = checkHealth({ buildOutcome: process.env.BUILD_OUTCOME || 'success' }); }
  catch (e) { h = { healthy: false, problems: [`Sağlık kontrolü çalışamadı: ${e.message}`], notes: [], lastRun: null }; }
  console.log(report(h));
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `unhealthy=${!h.healthy}\n`);
  try { closeDb(); } catch {}
}
