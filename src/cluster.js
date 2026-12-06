// Event clustering: groups articles from different outlets that describe the same event.
// Stage 1 (free): title-token overlap, Turkish/English folded (proper nouns match across languages).
// Stage 2 (optional, cheap): embedding cosine similarity, catches cross-language paraphrases.
// Stage 3 (in analysis): the LLM can mark two candidate events as duplicates (merged_into).
import { tokenSet } from './text.js';

export function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}


/**
 * @param {Array<{id,title,summary,org,published_at,embedding?}>} articles
 * @param {{embedThreshold?:number, maxGapHours?:number}} opts
 * @returns {Array<Array<article>>} clusters
 */
// F5 stemming (first 5 characters) is a well-known, effective stemmer for agglutinative Turkish
// ("mürettebatı" / "mürettebatının" -> "muret") and is harmless for English proper nouns.
export const stemSet = (s) => new Set([...tokenSet(s)].map((t) => t.slice(0, 5)));

export function clusterArticles(articles, { embedThreshold = 0.62, maxGapHours = 36 } = {}) {
  const n = articles.length;
  const titles = articles.map((a) => stemSet(a.title));
  const fulls = articles.map((a) => stemSet(`${a.title} ${a.summary || ''}`));
  const embs = articles.map((a) => (typeof a.embedding === 'string' ? JSON.parse(a.embedding) : a.embedding) || null);
  const times = articles.map((a) => new Date(a.published_at).getTime());

  // document frequency: a shared term is "strong" (entity-like) only if it is rare across today's news
  const df = new Map();
  for (const f of fulls) for (const t of f) df.set(t, (df.get(t) || 0) + 1);
  // Precision first: a false merge would inflate the "independent sources" count used for verification.
  // Recall for big stories (whose key terms become frequent) comes from embeddings + the LLM duplicate check.
  const strongLimit = Math.max(4, Math.ceil(n * 0.03));

  const match = (i, j) => {
      if (Math.abs(times[i] - times[j]) > maxGapHours * 3600_000) return false;
      // 1) title overlap
      const A = titles[i], B = titles[j];
      let shared = 0;
      for (const t of A) if (B.has(t)) shared++;
      const overlap = shared / Math.max(1, Math.min(A.size, B.size));
      let same = shared >= 3 ? overlap >= 0.4 : shared >= 2 && overlap >= 0.6;
      // 2) at least two rare terms shared across title+summary — only between DIFFERENT outlets
      //    (one feed lists different events, e.g. USGS quakes share a summary template)
      if (!same && articles[i].source_id !== articles[j].source_id) {
        const FA = fulls[i], FB = fulls[j];
        let strong = 0, all = 0, strongInTitles = 0;
        for (const t of FA) if (FB.has(t)) {
          all++;
          if (df.get(t) <= strongLimit) { strong++; if (A.has(t) && B.has(t)) strongInTitles++; }
        }
        same = strong >= 2 && strongInTitles >= 1 && all / Math.max(1, Math.min(FA.size, FB.size)) >= 0.15;
      }
      // 3) embeddings (cross-language paraphrase)
      if (!same && embs[i] && embs[j]) same = cosine(embs[i], embs[j]) >= embedThreshold;
      return same;
  };

  // Majority linkage (avoids single-link chaining A~B~C where A and C are unrelated):
  // an article joins the cluster where it matches the largest share of members, if that share >= 50%.
  const order = [...Array(n).keys()].sort((a, b) => times[a] - times[b]);
  const clusters = [];
  for (const i of order) {
    let best = null, bestFrac = 0;
    for (const c of clusters) {
      let hits = 0;
      for (const j of c) if (match(i, j)) hits++;
      const frac = hits / c.length;
      if (hits && frac > bestFrac) { best = c; bestFrac = frac; }
    }
    if (best && bestFrac >= 0.5) best.push(i); else clusters.push([i]);
  }
  return clusters.map((c) => c.map((i) => articles[i]).sort((a, b) => a.published_at.localeCompare(b.published_at)));
}

export function centroid(articles) {
  const embs = articles.map((a) => (typeof a.embedding === 'string' ? JSON.parse(a.embedding) : a.embedding)).filter(Boolean);
  if (!embs.length) return null;
  const c = new Array(embs[0].length).fill(0);
  for (const e of embs) for (let i = 0; i < e.length; i++) c[i] += e[i] / embs.length;
  return c;
}
