// Shared read models: used by the live server API and by the static (GitHub Pages) build.
import { getDb, getAllSettings, parseJson } from './db.js';
import { config, aiProvider, validIcloudShortcut } from './config.js';
import { currentWallpaper, eventArticles } from './pipeline.js';
import { costSummary } from './costs.js';
import { publicImageUrl } from './storage.js';
import { CATEGORY_LABELS_TR, SOURCES } from './sources.js';

export function imageMeta(image) {
  return {
    source_type: image.source_type || 'ai',
    credit: image.credit || null,
    license: image.license || null,
    license_url: image.license_url || null,
    source_url: image.source_url || null,
    representative: Boolean(image.representative),
  };
}

/** JSON consumed by the iPhone Shortcut. */
export function wallpaperPayload(cur, { imageUrl, downloadUrl } = {}) {
  const articles = eventArticles(cur.event);
  const meta = imageMeta(cur.image);
  return {
    id: cur.image.id,
    sha256: cur.image.sha256,
    image_url: imageUrl || publicImageUrl(cur.image),
    download_url: downloadUrl,
    headline: cur.event.headline_tr,
    summary: cur.event.summary_tr,
    category: CATEGORY_LABELS_TR[cur.event.category] || cur.event.category,
    score: cur.event.final_score,
    sources: [...new Map(articles.map((a) => [a.org, { org: a.org, url: a.url }])).values()],
    updated_at: cur.selection?.selected_at || cur.image.created_at,
    ai_generated: meta.source_type === 'ai',
    image: meta,
    mock: Boolean(cur.image.mock),
  };
}

export function eventDto(e) {
  return e && {
    ...e, article_ids: undefined, orgs: parseJson(e.orgs, []),
    subject_entities: parseJson(e.subject_entities, []), image_terms: parseJson(e.image_terms, []),
    articles: eventArticles(e).map((a) => ({ source: a.source_id, org: a.org, title: a.title, url: a.url, published_at: a.published_at })),
  };
}

export function modeInfo() {
  const p = aiProvider();
  return {
    mock: p === 'none', provider: p, imageSource: config.imageSource,
    analysisModel: p === 'cloudflare' ? config.cloudflare.textModel : p === 'openai' ? config.analysisModel : p === 'github' ? config.githubModels.model : 'sezgisel',
    imageModel: p === 'cloudflare' ? config.cloudflare.imageModel : p === 'openai' ? config.imageModel : 'yok',
    storage: 'Yerel disk', schedule: config.scheduleCron, timezone: config.timezone,
  };
}

export function candidatesData() {
  const db = getDb();
  const run = db.prepare('SELECT * FROM runs WHERE id IN (SELECT run_id FROM run_events) ORDER BY id DESC LIMIT 1').get();
  if (!run) return { run: null, events: [] };
  const rows = db.prepare('SELECT e.* FROM run_events r JOIN events e ON e.id = r.event_id WHERE r.run_id = ? ORDER BY r.rank').all(run.id);
  return { run, events: rows.map(eventDto) };
}

export function historyData(limit = 60) {
  const db = getDb();
  return {
    selections: db.prepare(`SELECT s.*, e.headline_tr, e.category, i.mock, i.source_type FROM selections s
      LEFT JOIN events e ON e.id = s.event_id LEFT JOIN images i ON i.id = s.image_id ORDER BY s.id DESC LIMIT ?`).all(limit),
    images: db.prepare(`SELECT i.id, i.event_id, i.created_at, i.model, i.cost_usd, i.mock, i.source_type, i.credit, i.license, i.license_url, i.source_url, i.representative, e.headline_tr
      FROM images i LEFT JOIN events e ON e.id = i.event_id ORDER BY i.created_at DESC LIMIT ?`).all(limit),
  };
}

/** Everything the static read-only panel needs, in one file. */
export function panelSnapshot({ nextRun = null, repoUrl = null } = {}) {
  const db = getDb();
  const cur = currentWallpaper();
  return {
    generated_at: new Date().toISOString(),
    current: cur && { image: { ...cur.image, local_path: undefined, raw_path: undefined, ...imageMeta(cur.image) }, event: eventDto(cur.event), selection: cur.selection },
    settings: getAllSettings(),
    nextRun,
    repoUrl,
    mode: modeInfo(),
    costs: costSummary(30),
    candidates: candidatesData(),
    history: historyData(30),
    runs: db.prepare('SELECT * FROM runs ORDER BY id DESC LIMIT 20').all(),
    logs: db.prepare("SELECT ts, level, scope, message FROM logs WHERE level IN ('warn','error') ORDER BY id DESC LIMIT 50").all(),
    lastAck: null,
    sources: SOURCES.map((s) => ({ id: s.id, name: s.name, disabled: Boolean(s.disabled), note: s.note || null })),
  };
}

/** Data for the public install page. */
export function installInfo({ previewUrl = null } = {}) {
  const cur = currentWallpaper();
  return {
    shortcutUrl: validIcloudShortcut(config.shortcutIcloudUrl),
    shortcutTopUrl: validIcloudShortcut(config.shortcutTopIcloudUrl),
    pushUrl: /^https:\/\/[a-z0-9.-]+\.workers\.dev$/.test(config.pushUrl) ? config.pushUrl : null,
    previewUrl: cur ? previewUrl : null,
    headline: cur?.event?.headline_tr || null,
  };
}
