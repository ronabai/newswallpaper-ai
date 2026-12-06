// Importance scoring. Weights: global impact 30%, news value 25%, source credibility 20%,
// historical significance 15%, recency 10%. Credibility and recency are computed deterministically
// from metadata (never by the LLM) so injected text in an article cannot inflate them.
import { sourceById } from './sources.js';
import { signalHits, extractEntities, DEFAULT_IMAGE_TERMS } from './text.js';

export const WEIGHTS = { global_impact: 0.30, news_value: 0.25, credibility: 0.20, historical: 0.15, recency: 0.10 };

const clamp = (x, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, x));

export function orgsOf(articles) { return [...new Set(articles.map((a) => a.org))]; }
export function hasOfficial(articles) { return articles.some((a) => sourceById(a.source_id)?.official); }

/** Credibility: best source weight, boosted by number of *independent organisations* (not article count). */
export function credibilityScore(articles) {
  const best = Math.max(...articles.map((a) => sourceById(a.source_id)?.credibility ?? 50));
  const orgs = orgsOf(articles).length;
  const bonus = [0, 0, 15, 25, 30][Math.min(orgs, 4)];
  return clamp(Math.round(best * 0.7 + bonus + (hasOfficial(articles) ? 5 : 0)));
}

/** Recency: 100 when the event first appeared just now, linearly to 0 at 40h. */
export function recencyScore(articles, now = Date.now()) {
  const first = Math.min(...articles.map((a) => new Date(a.published_at).getTime()));
  const hours = Math.max(0, (now - first) / 3600_000);
  return clamp(Math.round(100 - 2.5 * hours));
}

/** Cheap pre-score (no API) used to pick which events go to the LLM. */
export function preScore(articles, now = Date.now()) {
  const text = articles.map((a) => a.title + ' ' + (a.summary || '')).join(' ');
  const hits = signalHits(text);
  const signal = Object.values(hits).reduce((s, n) => s + Math.min(n, 3), 0);
  const orgs = orgsOf(articles).length;
  return Math.round(orgs * 18 + Math.min(articles.length, 8) * 3 + signal * 6 + credibilityScore(articles) * 0.2 + recencyScore(articles, now) * 0.2);
}

export function finalScore(p) {
  return Math.round(
    WEIGHTS.global_impact * p.global_impact +
    WEIGHTS.news_value * p.news_value +
    WEIGHTS.credibility * p.credibility +
    WEIGHTS.historical * p.historical +
    WEIGHTS.recency * p.recency,
  );
}

/**
 * Verification policy. Returns { eligible, reason }.
 * - Claims the AI flags as unverified are never published.
 * - Deaths, wars, disasters and major political events need an official source
 *   OR at least 2 independent organisations.
 * - Stories the AI says are not new developments are skipped.
 */
export function verificationCheck(articles, analysis) {
  if (analysis.claim_status === 'unverified') return { eligible: false, reason: 'Doğrulanmamış iddia' };
  const sensitive = analysis.sensitive_type && analysis.sensitive_type !== 'none';
  const orgs = orgsOf(articles).length;
  if (sensitive && !hasOfficial(articles) && orgs < 2) {
    return { eligible: false, reason: `Hassas konu (${analysis.sensitive_type}): resmî kaynak veya en az 2 bağımsız kuruluş gerekli (şu an ${orgs})` };
  }
  if (analysis.is_new === false) return { eligible: false, reason: 'Yeni bir gelişme değil' };
  return { eligible: true, reason: null };
}

/** Heuristic analysis used in mock mode (no API key). Deterministic, transparent, conservative. */
export function heuristicAnalysis(articles) {
  const text = articles.map((a) => a.title + ' ' + (a.summary || '')).join(' ');
  const h = signalHits(text);
  const orgs = orgsOf(articles).length;
  const sig = (k) => Math.min(h[k] || 0, 3);
  const global = clamp(25 + orgs * 12 + (sig('war') + sig('disaster') + sig('death') + sig('economy')) * 7 + (articles.some((a) => a.region === 'world') ? 5 : 0));
  const newsValue = clamp(30 + orgs * 10 + Math.min(articles.length, 6) * 4 + (sig('death') + sig('disaster') + sig('historic')) * 6);
  const historical = clamp(15 + sig('historic') * 18 + sig('space') * 6 + sig('science') * 5 + (orgs >= 3 ? 10 : 0));
  const sensitive = h.death ? 'death' : h.war ? 'war' : h.disaster ? 'disaster' : h.politics ? 'politics' : 'none';
  // strongest topical signal (needs >= 2 hits), otherwise the feeds' own category hint
  const topical = ['disaster', 'space', 'science', 'economy', 'politics'].map((k) => [k, h[k] || 0]).sort((a, b) => b[1] - a[1])[0];
  const hints = articles.map((a) => a.category_hint).filter(Boolean);
  const hint = hints.sort((a, b) => hints.filter((x) => x === b).length - hints.filter((x) => x === a).length)[0];
  const category = topical[1] >= 2 ? topical[0] : hint && hint !== 'turkey' ? hint : articles.every((a) => a.region === 'tr') ? 'turkey' : 'world';
  const rep = articles[0];
  return {
    category,
    global_impact: global,
    news_value: newsValue,
    historical,
    lasting: historical,
    claim_status: hasOfficial(articles) || orgs >= 2 ? 'confirmed' : 'reported',
    sensitive_type: sensitive,
    is_new: true,
    headline_tr: (articles.find((a) => a.lang === 'tr') || rep).title,
    summary_tr: (articles.find((a) => a.lang === 'tr') || rep).summary || '',
    image_prompt: `Symbolic editorial illustration representing: ${category} news event`,
    subject_entities: extractEntities(articles),
    // Without AI we cannot judge context (victim? perpetrator?), so no portraits for sensitive stories.
    portrait_ok: sensitive === 'none' || sensitive === 'politics',
    image_terms: DEFAULT_IMAGE_TERMS[category] || DEFAULT_IMAGE_TERMS.world,
  };
}
