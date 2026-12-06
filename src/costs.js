// API cost tracking and daily budget guard.
import { getDb, nowIso, getSetting } from './db.js';
import { config } from './config.js';

// USD per 1M tokens (OpenAI pricing page, Standard tier, checked 2026-12-06). Override with PRICING_JSON.
const DEFAULT_PRICING = {
  'gpt-5-mini': { input: 0.25, output: 2.0 },
  'gpt-5-nano': { input: 0.05, output: 0.4 },
  'gpt-5.4-mini': { input: 0.75, output: 4.5 },
  'gpt-5.4-nano': { input: 0.2, output: 1.25 },
  'gpt-6-luna': { input: 0.1, output: 0.5 },
  'text-embedding-3-small': { input: 0.02, output: 0 },
  'text-embedding-3-large': { input: 0.13, output: 0 },
  // image models: text input $5/1M, image output $30/1M
  'gpt-image-2': { input: 5.0, output: 30.0 },
  'gpt-image-2.5-sunburst': { input: 5.0, output: 30.0 },
  'gpt-image-2.5-flare': { input: 5.0, output: 30.0 },
  'gpt-image-2.6-sunburst': { input: 5.0, output: 30.0 },
  'gpt-image-2.6-flare': { input: 5.0, output: 30.0 },
};
let PRICING = DEFAULT_PRICING;
try { if (process.env.PRICING_JSON) PRICING = { ...DEFAULT_PRICING, ...JSON.parse(process.env.PRICING_JSON) }; } catch { /* keep defaults */ }

export function priceFor(model, inTok = 0, outTok = 0) {
  const p = PRICING[model];
  if (!p) return null;
  return (inTok * p.input + outTok * p.output) / 1_000_000;
}

export function istanbulDay(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export function recordUsage({ kind, model, input_tokens = 0, output_tokens = 0, cost_usd, units = 0, ok = true, error = null }) {
  const cost = cost_usd ?? priceFor(model, input_tokens, output_tokens) ?? 0;
  getDb().prepare('INSERT INTO api_usage(ts, day, kind, model, input_tokens, output_tokens, cost_usd, units, ok, error) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(nowIso(), istanbulDay(), kind, model, input_tokens, output_tokens, cost, units, ok ? 1 : 0, error ? String(error).slice(0, 500) : null);
  return cost;
}

// ---- Cloudflare Workers AI free allocation (neurons). Pricing page, checked 2026-12-06.
const NEURONS = {
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast': { input: 26668, output: 204805 }, // per 1M tokens
  '@cf/meta/llama-3.1-8b-instruct': { input: 25608, output: 75147 },
  '@cf/baai/bge-m3': { input: 1075, output: 0 },
};
export function neuronsFor(model, inTok = 0, outTok = 0) {
  const p = NEURONS[model];
  return p ? (inTok * p.input + outTok * p.output) / 1_000_000 : 0;
}
/** flux-1-schnell: 4.80 neurons per 512x512 tile + 9.60 per step. */
export const fluxNeurons = (steps, w = 1024, h = 1024) => Math.ceil(w / 512) * Math.ceil(h / 512) * 4.8 + steps * 9.6;

/** Cloudflare's allocation resets at 00:00 UTC, so count by UTC day. */
export function neuronsToday() {
  const utcStart = new Date(); utcStart.setUTCHours(0, 0, 0, 0);
  return getDb().prepare('SELECT COALESCE(SUM(units),0) AS n FROM api_usage WHERE ts >= ?').get(utcStart.toISOString()).n;
}
export function assertNeurons(estimate, what, reserve = 0) {
  const limit = config.cloudflare.dailyNeuronLimit - reserve;
  const used = neuronsToday();
  if (used + estimate > limit) {
    throw new BudgetExceededError(`Ücretsiz Cloudflare kotası korunuyor (${what}): bugün ${Math.round(used)} + tahmini ${Math.round(estimate)} > ${limit} neuron`);
  }
}

export function spentToday() {
  return getDb().prepare('SELECT COALESCE(SUM(cost_usd),0) AS s FROM api_usage WHERE day = ?').get(istanbulDay()).s;
}

export class BudgetExceededError extends Error {}

/** Throws if spending `estimate` more would exceed today's budget. */
export function assertBudget(estimate, what) {
  const budget = Number(getSetting('daily_budget_usd'));
  const spent = spentToday();
  if (spent + estimate > budget) {
    throw new BudgetExceededError(`Günlük bütçe aşılacak (${what}): harcanan $${spent.toFixed(4)} + tahmini $${estimate.toFixed(4)} > limit $${budget.toFixed(2)}`);
  }
}

export function costSummary(days = 30) {
  const db = getDb();
  const since = istanbulDay(new Date(Date.now() - days * 86400_000));
  return {
    today: spentToday(),
    neuronsToday: neuronsToday(),
    neuronLimit: config.cloudflare.dailyNeuronLimit,
    budget: Number(getSetting('daily_budget_usd')),
    byDay: db.prepare(`SELECT day, ROUND(SUM(cost_usd),5) AS cost, COUNT(*) AS calls,
        SUM(CASE WHEN kind='image' THEN 1 ELSE 0 END) AS images, SUM(CASE WHEN ok=0 THEN 1 ELSE 0 END) AS errors
      FROM api_usage WHERE day >= ? GROUP BY day ORDER BY day DESC`).all(since),
    byKind: db.prepare(`SELECT kind, model, COUNT(*) AS calls, SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens, ROUND(SUM(units),1) AS units, ROUND(SUM(cost_usd),5) AS cost
      FROM api_usage WHERE day >= ? GROUP BY kind, model ORDER BY cost DESC`).all(since),
  };
}
