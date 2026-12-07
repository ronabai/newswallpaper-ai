// Workers AI sometimes answers a whole batch with {"events":[]}: analysis runs in small batches and
// re-asks missing candidates one by one. Leaked foreign-script words are stripped from Turkish text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-cfb-'));
process.env.ADMIN_PASSWORD = 'x';
process.env.SCHEDULER_ENABLED = 'false';
process.env.AI_PROVIDER = 'cloudflare';
process.env.CF_ACCOUNT_ID = 'acc123';
process.env.CF_API_TOKEN = 'cf-test-token';

const ai = await import('../src/ai.js');

const cand = (i) => ({
  index: i,
  articles: [{ org: 'BBC', source_id: 'bbc-world', lang: 'en', published_at: '2026-12-07T05:00:00Z', title: `Event ${i}`, summary: 'Summary' }],
});

test('empty batch answers are retried one candidate at a time; foreign script is stripped', async () => {
  const sizes = [];
  ai._setFetch(async (url, opts) => {
    const body = JSON.parse(opts.body);
    const idx = [...body.messages[1].content.matchAll(/"index":(\d+)/g)].map((m) => Number(m[1]));
    sizes.push(idx.length);
    // Any batch containing event 2 comes back empty, like the real model did.
    const events = idx.length > 1 && idx.includes(2) ? [] : idx.map((index) => ({
      index, duplicate_of: -1, category: 'world', global_impact: 80, news_value: 80, historical_significance: 50, lasting_relevance: 50,
      is_new_development: true, claim_status: 'confirmed', sensitive_type: 'none',
      headline_tr: index === 4 ? "Rusya'nın金融 piyasalarına saldırı" : `Olay ${index}`, summary_tr: 'Özet',
      image_prompt: 'sky', subject_entities: [], image_search_terms: ['sky'], portrait_appropriate: false, reasoning: 'r',
    }));
    return new Response(JSON.stringify({ success: true, result: { response: { events }, usage: { prompt_tokens: 100, completion_tokens: 50 } } }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  const out = await ai.analyzeCandidates([1, 2, 3, 4, 5].map(cand));
  assert.equal(out.mode, 'cloudflare');
  assert.deepEqual(sizes, [3, 1, 1, 1, 2]); // [1,2,3] empty -> 1,2,3 alone; then [4,5]
  assert.equal(out.results.size, 5);
  assert.equal(out.results.get(4).headline_tr, "Rusya'nın piyasalarına saldırı");
});
