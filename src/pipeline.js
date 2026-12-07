// The check pipeline: collect -> prune -> cluster -> pre-score -> AI analysis -> verify -> select -> image -> publish.
import crypto from 'node:crypto';
import { config, isMock } from './config.js';
import { getDb, nowIso, getSetting, setSetting, parseJson } from './db.js';
import { collectNews, recentArticles } from './feeds.js';
import { clusterArticles, centroid, cosine } from './cluster.js';
import { preScore, credibilityScore, recencyScore, finalScore, verificationCheck, heuristicAnalysis, orgsOf } from './scoring.js';
import { analyzeCandidates, embedTexts } from './ai.js';
import { chooseVisual } from './visuals.js';
import { BudgetExceededError, istanbulDay } from './costs.js';
import { composeWallpaper } from './image.js';
import fs from 'node:fs';
import { storeImage, localImagePath } from './storage.js';
import { log } from './logger.js';

let running = null;
export const isRunning = () => Boolean(running);

// ---------------------------------------------------------------- helpers
function articlesByIds(ids) {
  if (!ids.length) return [];
  const db = getDb();
  return db.prepare(`SELECT * FROM articles WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY published_at`).all(...ids);
}

export function eventArticles(ev) { return articlesByIds(parseJson(ev.article_ids, [])); }

function analysisSig(articles) {
  return orgsOf(articles).sort().join(',') + '|' + Math.floor(Math.log2(articles.length + 1));
}

function representative(articles) {
  // Prefer the most credible outlet's earliest article as the event's display title.
  return [...articles].sort((a, b) => (b.org === 'BBC') - (a.org === 'BBC') || a.published_at.localeCompare(b.published_at))[0];
}

async function ensureEmbeddings(articles) {
  if (isMock() || !config.embeddingsEnabled) return;
  const missing = articles.filter((a) => !a.embedding);
  const db = getDb(); const upd = db.prepare('UPDATE articles SET embedding = ? WHERE id = ?');
  for (let i = 0; i < missing.length; i += 200) {
    const batch = missing.slice(i, i + 200);
    const embs = await embedTexts(batch.map((a) => `${a.title}. ${a.summary || ''}`));
    if (!embs) return;
    batch.forEach((a, j) => { a.embedding = JSON.stringify(embs[j]); upd.run(a.embedding, a.id); });
  }
}

/** Map fresh clusters onto persistent events (so an event keeps its id, analysis cache and image across runs). */
function upsertEvents(clusters) {
  const db = getDb();
  const since = new Date(Date.now() - (config.maxArticleAgeHours + 24) * 3600_000).toISOString();
  const existing = db.prepare('SELECT * FROM events WHERE updated_at >= ? AND merged_into IS NULL').all(since);
  const owner = new Map(); // article id -> event id
  for (const ev of existing) for (const id of parseJson(ev.article_ids, [])) owner.set(id, ev.id);

  const result = new Map(); // event id -> article list
  for (const cl of clusters) {
    const votes = new Map();
    for (const a of cl) if (owner.has(a.id)) votes.set(owner.get(a.id), (votes.get(owner.get(a.id)) || 0) + 1);
    let eventId = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (eventId == null) {
      const r = representative(cl);
      eventId = Number(db.prepare(`INSERT INTO events(created_at, updated_at, title, article_ids, orgs) VALUES(?,?,?,?,?)`)
        .run(nowIso(), nowIso(), r.title, '[]', '[]').lastInsertRowid);
    }
    const prev = result.get(eventId) || [];
    const merged = new Map([...prev, ...cl].map((a) => [a.id, a]));
    result.set(eventId, [...merged.values()]);
  }
  // keep previously attached (still recent) articles that AI-merge or earlier clustering added
  const recentIds = new Set(clusters.flat().map((a) => a.id));
  for (const [eventId, arts] of result) {
    const ev = existing.find((e) => e.id === eventId);
    if (ev) {
      const extra = parseJson(ev.article_ids, []).filter((id) => recentIds.has(id) && !arts.some((a) => a.id === id));
      if (extra.length) arts.push(...clusters.flat().filter((a) => extra.includes(a.id)));
    }
    // An article must belong to exactly one event this run
  }
  const seen = new Set();
  for (const [eventId, arts] of result) {
    const uniq = arts.filter((a) => !seen.has(a.id)); uniq.forEach((a) => seen.add(a.id));
    if (!uniq.length) { result.delete(eventId); continue; }
    uniq.sort((a, b) => a.published_at.localeCompare(b.published_at));
    const r = representative(uniq);
    db.prepare(`UPDATE events SET updated_at=?, title=?, article_ids=?, orgs=?, first_published=?, last_published=?, prescore=? WHERE id=?`)
      .run(nowIso(), r.title, JSON.stringify(uniq.map((a) => a.id)), JSON.stringify(orgsOf(uniq)), uniq[0].published_at, uniq.at(-1).published_at, preScore(uniq), eventId);
    result.set(eventId, uniq);
  }
  return result;
}

function saveAnalysis(eventId, articles, a, mode) {
  const credibility = credibilityScore(articles);
  const recency = recencyScore(articles);
  const score = finalScore({ ...a, credibility, recency });
  const v = verificationCheck(articles, a);
  getDb().prepare(`UPDATE events SET analysis_sig=?, analyzed_at=?, analysis_mode=?, category=?, global_impact=?, news_value=?, historical=?, lasting=?,
      credibility=?, recency=?, final_score=?, claim_status=?, sensitive_type=?, is_new=?, eligible=?, ineligible_reason=?, headline_tr=?, summary_tr=?, image_prompt=?, subject_entities=?, image_terms=?, portrait_ok=?
      WHERE id=?`).run(analysisSig(articles), nowIso(), mode, a.category, a.global_impact, a.news_value, a.historical, a.lasting,
    credibility, recency, score, a.claim_status, a.sensitive_type, a.is_new ? 1 : 0, v.eligible ? 1 : 0, v.reason, a.headline_tr, a.summary_tr, a.image_prompt,
    JSON.stringify(parseJson(a.subject_entities, a.subject_entities) || []), JSON.stringify(parseJson(a.image_terms, a.image_terms) || []), a.portrait_ok ? 1 : 0, eventId);
}

/** Re-score a cached analysis (recency/credibility change over time without new AI calls). */
function rescore(eventId, articles) {
  const ev = getDb().prepare('SELECT * FROM events WHERE id = ?').get(eventId);
  const a = { ...ev, is_new: ev.is_new === 1 };
  saveAnalysis(eventId, articles, a, ev.analysis_mode);
}

export function getEvent(id) { return getDb().prepare('SELECT * FROM events WHERE id = ?').get(id); }

export function currentWallpaper() {
  const id = getSetting('current_image_id');
  if (!id) return null;
  const db = getDb();
  const image = db.prepare('SELECT * FROM images WHERE id = ?').get(id);
  if (!image) return null;
  const event = getEvent(image.event_id);
  const sel = db.prepare('SELECT * FROM selections WHERE image_id = ? ORDER BY id DESC LIMIT 1').get(id);
  return { image, event, selection: sel };
}

function sameEvent(evA, evB) {
  if (!evA || !evB) return false;
  if (evA.id === evB.id) return true;
  if (evA.merged_into === evB.id || evB.merged_into === evA.id) return true;
  const a = new Set(parseJson(evA.article_ids, [])); if (parseJson(evB.article_ids, []).some((id) => a.has(id))) return true;
  const ca = centroid(eventArticles(evA)), cb = centroid(eventArticles(evB));
  return Boolean(ca && cb && cosine(ca, cb) >= config.sameEventSimilarity);
}

// ---------------------------------------------------------------- wallpaper creation
export async function createWallpaperForEvent(eventId, { mode = 'auto', force = false } = {}) {
  const db = getDb();
  const ev = getEvent(eventId);
  const { image, generated } = await ensureImageForEvent(eventId, { force });
  db.prepare('INSERT INTO selections(event_id, image_id, selected_at, score, mode) VALUES(?,?,?,?,?)').run(eventId, image.id, nowIso(), ev.final_score, mode);
  setSetting('current_image_id', image.id);
  return { image, generated };
}

/** The wallpaper image for an event: reused if it exists, otherwise made once. Does not change the current wallpaper. */
export async function ensureImageForEvent(eventId, { force = false } = {}) {
  const db = getDb();
  const ev = getEvent(eventId);
  if (!ev) throw new Error(`Olay bulunamadı: ${eventId}`);
  if (!ev.headline_tr) throw new Error('Olay henüz analiz edilmedi');

  let image = !force && db.prepare('SELECT * FROM images WHERE event_id = ? ORDER BY created_at DESC LIMIT 1').get(eventId);
  if (image && !fs.existsSync(localImagePath(image))) image = null; // file pruned -> make a new one
  let generated = false;
  if (image) {
    log.info('pipeline', `Olay #${eventId} için mevcut görsel yeniden kullanıldı (yeni API maliyeti yok)`);
  } else {
    const vis = await chooseVisual(ev);
    const articles = eventArticles(ev);
    const jpeg = await composeWallpaper(vis.buffer, {
      headline: ev.headline_tr, category: ev.category, sources: orgsOf(articles), date: new Date(), claimStatus: ev.claim_status,
      fit: vis.fit, footer: vis.footer,
    });
    const id = `${istanbulDay()}-${eventId}-${crypto.randomBytes(3).toString('hex')}`;
    const stored = await storeImage(id, jpeg, config.keepRawImages ? vis.buffer : null);
    db.prepare(`INSERT INTO images(id, event_id, created_at, model, prompt, local_path, raw_path, url, sha256, width, height, cost_usd, mock,
        source_type, credit, license, license_url, source_url, representative)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, eventId, nowIso(), vis.model, vis.prompt, stored.localPath, stored.rawPath, stored.url, stored.sha256,
      config.outputWidth, config.outputHeight, vis.cost || 0, vis.source_type === 'abstract' ? 1 : 0,
      vis.source_type, vis.credit || null, vis.license || null, vis.license_url || null, vis.source_url || null, vis.representative ? 1 : 0);
    image = db.prepare('SELECT * FROM images WHERE id = ?').get(id);
    generated = true;
    log.info('pipeline', `Yeni duvar kâğıdı üretildi: ${id} (${vis.source_type}: ${vis.credit || vis.model}, ${(vis.cost || 0).toFixed(4)})`);
  }
  return { image, generated };
}

/**
 * "Günün 5 haberi" for the Photo Shuffle shortcut: the current wallpaper first, then the highest-scoring other
 * eligible events of the last 36 hours (score >= TOP_MIN_SCORE). Without AI only events with Turkish coverage count.
 * Stores the image ids in the setting top_image_ids and returns [{ event, image }].
 */
export async function refreshTopEvents(n = config.topCount) {
  const db = getDb();
  const since = new Date(Date.now() - 36 * 3600_000).toISOString();
  const cur = currentWallpaper();
  const rows = db.prepare(`SELECT id FROM events WHERE eligible = 1 AND merged_into IS NULL AND headline_tr IS NOT NULL
    AND last_published >= ? AND final_score >= ? ORDER BY final_score DESC LIMIT 40`).all(since, config.topMinScore);
  const picked = [];
  if (cur?.event) picked.push(cur.event.id);
  for (const { id } of rows) {
    if (picked.length >= n) break;
    const ev = getEvent(id);
    if (picked.includes(id) || picked.some((p) => sameEvent(getEvent(p), ev))) continue;
    if (ev.analysis_mode === 'heuristic' && !eventArticles(ev).some((a) => a.lang === 'tr')) continue;
    picked.push(id);
  }
  const out = [];
  for (const id of picked) {
    try {
      const image = cur?.event?.id === id ? cur.image : (await ensureImageForEvent(id)).image;
      out.push({ event: getEvent(id), image });
    } catch (e) {
      log.warn('pipeline', `Günün haberleri: olay #${id} için görsel üretilemedi: ${e.message}`);
    }
  }
  setSetting('top_image_ids', JSON.stringify(out.map((x) => x.image.id)));
  return out;
}

export function activateImage(imageId) {
  const db = getDb();
  const image = db.prepare('SELECT * FROM images WHERE id = ?').get(imageId);
  if (!image) throw new Error('Görsel bulunamadı');
  const ev = getEvent(image.event_id);
  db.prepare('INSERT INTO selections(event_id, image_id, selected_at, score, mode) VALUES(?,?,?,?,?)').run(image.event_id, image.id, nowIso(), ev?.final_score, 'manual');
  setSetting('current_image_id', image.id);
  return image;
}

// ---------------------------------------------------------------- main check
export async function runCheck({ trigger = 'manual', collect = true, collectOptions = {} } = {}) {
  if (running) throw new Error('Bir kontrol zaten çalışıyor');
  running = (async () => {
    const db = getDb();
    const runId = Number(db.prepare('INSERT INTO runs(started_at, trigger, status) VALUES(?,?,?)').run(nowIso(), trigger, 'running').lastInsertRowid);
    const finish = (status, message, extra = {}) => {
      db.prepare('UPDATE runs SET finished_at=?, status=?, message=?, articles_fetched=?, events_count=?, selected_event_id=?, image_generated=? WHERE id=?')
        .run(nowIso(), status, message, extra.articles ?? 0, extra.events ?? 0, extra.selected ?? null, extra.generated ? 1 : 0, runId);
      log.info('pipeline', `Kontrol #${runId} bitti [${status}]: ${message}`);
      return { runId, status, message, ...extra };
    };
    try {
      // 1-2. collect + prune stale
      if (collect) await collectNews(collectOptions);
      const articles = recentArticles();
      if (!articles.length) return finish('ok', 'Güncel haber yok', {});

      // 3. merge same-event coverage
      await ensureEmbeddings(articles);
      const clusters = clusterArticles(articles, { embedThreshold: config.embedClusterThreshold });
      const events = upsertEvents(clusters);

      // 4. cheap pre-score, then AI analysis only for the top candidates
      const ranked = [...events.entries()].map(([id, arts]) => ({ id, arts, pre: preScore(arts) })).sort((a, b) => b.pre - a.pre);
      const top = ranked.slice(0, config.maxCandidatesForAI);
      // Re-analyse when coverage changed, or when an AI provider is now available for a heuristic-only analysis.
      const needAnalysis = top.filter(({ id, arts }) => { const ev = getEvent(id); return !ev.analyzed_at || ev.analysis_sig !== analysisSig(arts) || (ev.analysis_mode === 'heuristic' && !isMock()); });

      let ai = { mode: 'heuristic', results: null };
      if (needAnalysis.length) {
        try { ai = await analyzeCandidates(needAnalysis.map(({ id, arts }) => ({ index: id, articles: arts }))); }
        catch (e) {
          if (e instanceof BudgetExceededError) log.warn('pipeline', e.message); else log.error('pipeline', `AI analizi başarısız, sezgisel puanlamaya geçildi: ${String(e.message).slice(0, 300)}`, e);
        }
      }
      for (const { id, arts } of top) {
        const fresh = needAnalysis.some((n) => n.id === id);
        if (!fresh) { rescore(id, arts); continue; }
        const a = ai.results?.get(id);
        saveAnalysis(id, arts, a || heuristicAnalysis(arts), a ? ai.mode : 'heuristic');
      }
      // AI-detected duplicates (e.g. Turkish + English coverage the clustering missed)
      if (ai.results) {
        for (const [id, a] of ai.results) {
          if (a.duplicate_of == null || !events.has(a.duplicate_of) || !events.has(id)) continue;
          const target = a.duplicate_of; const union = [...events.get(target), ...events.get(id)];
          db.prepare('UPDATE events SET merged_into=? WHERE id=?').run(target, id);
          db.prepare('UPDATE events SET article_ids=?, orgs=? WHERE id=?').run(JSON.stringify(union.map((x) => x.id)), JSON.stringify(orgsOf(union)), target);
          events.set(target, union); events.delete(id);
          rescore(target, union);
          log.info('pipeline', `AI birleştirme: olay #${id} -> #${target}`);
        }
      }
      const scored = top.map(({ id }) => getEvent(id)).filter((e) => e && e.merged_into == null).sort((a, b) => b.final_score - a.final_score);
      const ins = db.prepare('INSERT OR REPLACE INTO run_events(run_id, event_id, rank) VALUES(?,?,?)');
      scored.forEach((e, i) => ins.run(runId, e.id, i + 1));
      const base = { articles: articles.length, events: events.size };

      // 5. compare with current selection
      if (!getSetting('auto_select_enabled')) return finish('ok', 'Otomatik seçim kapalı; adaylar güncellendi', base);
      const threshold = Number(getSetting('importance_threshold'));
      // Without AI nothing is translated: only pick events that have Turkish coverage (Turkish headline).
      const turkishOk = (e) => e.analysis_mode !== 'heuristic' || !events.has(e.id) || events.get(e.id).some((a) => a.lang === 'tr');
      const best = scored.find((e) => e.eligible === 1 && turkishOk(e));
      if (!best) return finish('ok', 'Doğrulama şartlarını sağlayan (ve Türkçe başlıklı) aday yok', base);
      const cur = currentWallpaper();
      const curUntranslated = cur?.event && !turkishOk(cur.event);
      if (best.final_score < threshold && !curUntranslated) return finish('ok', `En iyi aday (${best.final_score}) eşiğin (${threshold}) altında; duvar kâğıdı değişmedi`, base);

      if (cur?.event && sameEvent(best, cur.event)) return finish('ok', `En önemli olay hâlâ mevcut duvar kâğıdı (#${cur.event.id}); yeniden üretilmedi`, base);
      // A current wallpaper with an untranslated (English) headline is replaced by any eligible Turkish one.
      if (cur?.selection && !curUntranslated) {
        const hours = (Date.now() - new Date(cur.selection.selected_at).getTime()) / 3600_000;
        // If the current event was re-scored since (e.g. heuristic -> AI), its newer, lower score counts.
        const curScore = Math.min(cur.selection.score ?? 0, getEvent(cur.event.id)?.final_score ?? Infinity);
        const effective = curScore - Number(getSetting('score_decay_per_hour')) * hours;
        const margin = Number(getSetting('replace_margin'));
        if (best.final_score < effective + margin) {
          return finish('ok', `Yeni aday (${best.final_score}) mevcut olaydan (${effective.toFixed(1)} + ${margin} marj) yeterince önemli değil`, base);
        }
      }
      // 6-8. image -> store -> publish
      try {
        const { image, generated } = await createWallpaperForEvent(best.id, { mode: 'auto' });
        return finish('ok', `Yeni duvar kâğıdı: "${best.headline_tr}" (puan ${best.final_score}) -> ${image.id}`, { ...base, selected: best.id, generated });
      } catch (e) {
        if (e instanceof BudgetExceededError) { log.warn('pipeline', e.message); return finish('ok', e.message, base); }
        throw e;
      }
    } catch (e) {
      log.error('pipeline', 'Kontrol başarısız', e);
      return finish('error', e.message, {});
    }
  })();
  try { return await running; } finally { running = null; }
}
