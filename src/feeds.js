// RSS / RDF / Atom collector. Feed content is treated as untrusted data.
import crypto from 'node:crypto';
import { XMLParser } from 'fast-xml-parser';
import { activeSources } from './sources.js';
import { stripHtml, truncate } from './text.js';
import { getDb, nowIso } from './db.js';
import { config } from './config.js';
import { log } from './logger.js';

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', textNodeName: '#text', processEntities: false, htmlEntities: false });
const UA = 'NewsWallpaperAI/1.0 (RSS reader; links back to original articles)';

const arr = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);
const txt = (x) => (x == null ? '' : typeof x === 'object' ? (x['#text'] ?? '') : String(x));

export async function fetchWithRetry(url, { attempts = 3, timeoutMs = 15000 } = {}) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(timeoutMs), redirect: 'follow' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.text();
      if (body.length > 5_000_000) throw new Error('feed too large');
      return body;
    } catch (e) {
      lastErr = e;
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    }
  }
  throw lastErr;
}

/** Parse RSS 2.0, RSS 1.0 (RDF) and Atom into a normalized list. */
export function parseFeed(xml) {
  const doc = parser.parse(xml);
  let items = [];
  if (doc.rss?.channel) items = arr(doc.rss.channel.item);
  else if (doc['rdf:RDF']) items = arr(doc['rdf:RDF'].item);
  else if (doc.feed) items = arr(doc.feed.entry);
  return items.map((it) => {
    let link = txt(it.link);
    if (!link && it.link) {
      const links = arr(it.link);
      const alt = links.find((l) => !l['@rel'] || l['@rel'] === 'alternate') || links[0];
      link = alt?.['@href'] || '';
    }
    if (!link && typeof it.guid === 'string' && /^https?:/.test(it.guid)) link = it.guid;
    const date = txt(it.pubDate) || txt(it['dc:date']) || txt(it.published) || txt(it.updated);
    const summary = txt(it.description) || txt(it.summary) || txt(it.content) || txt(it['content:encoded']);
    return {
      title: truncate(stripHtml(txt(it.title)), 300),
      link: stripHtml(String(link)).trim(), // decodes &amp; etc.
      summary: truncate(stripHtml(summary), 600),
      published: date ? new Date(date) : null,
    };
  }).filter((x) => x.title && /^https?:\/\//.test(x.link));
}

export function articleId(sourceId, link) {
  return crypto.createHash('sha1').update(sourceId + '|' + link).digest('hex').slice(0, 20);
}

/** Fetch all sources, upsert fresh articles, prune old ones. Returns stats. */
export async function collectNews({ sources = activeSources(), fetcher = fetchWithRetry } = {}) {
  const db = getDb();
  const cutoff = Date.now() - config.maxArticleAgeHours * 3600_000;
  const insert = db.prepare(`INSERT INTO articles(id, source_id, org, url, title, summary, lang, region, category_hint, published_at, fetched_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title = excluded.title, summary = excluded.summary`);
  const stats = { sources: 0, failed: [], inserted: 0, seen: 0 };

  const results = await Promise.allSettled(sources.map(async (s) => ({ s, items: parseFeed(await fetcher(s.url)) })));
  for (const r of results) {
    if (r.status === 'rejected') continue;
    const { s, items } = r.value;
    stats.sources++;
    for (const it of items) {
      const pub = it.published && !isNaN(it.published) ? it.published : new Date();
      if (pub.getTime() < cutoff) continue;           // stale
      if (pub.getTime() > Date.now() + 3600_000) continue; // bogus future date
      stats.seen++;
      const id = articleId(s.id, it.link);
      const existed = db.prepare('SELECT 1 FROM articles WHERE id = ?').get(id);
      insert.run(id, s.id, s.org, it.link, it.title, it.summary, s.lang, s.region, s.category, pub.toISOString(), nowIso());
      if (!existed) stats.inserted++;
    }
  }
  results.forEach((r, i) => {
    if (r.status === 'rejected') { stats.failed.push(sources[i].id); log.warn('feeds', `Kaynak alınamadı: ${sources[i].id}`, r.reason?.message); }
  });

  const pruned = db.prepare('DELETE FROM articles WHERE published_at < ?').run(new Date(cutoff).toISOString());
  stats.pruned = Number(pruned.changes);
  log.info('feeds', `Haberler toplandı: ${stats.sources} kaynak, ${stats.seen} güncel haber, ${stats.inserted} yeni, ${stats.pruned} eski silindi`);
  return stats;
}

export function recentArticles() {
  const cutoff = new Date(Date.now() - config.maxArticleAgeHours * 3600_000).toISOString();
  return getDb().prepare('SELECT * FROM articles WHERE published_at >= ? ORDER BY published_at DESC').all(cutoff);
}
