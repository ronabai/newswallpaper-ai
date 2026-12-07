// GitHub Models provider (free, used inside GitHub Actions with the workflow's own token):
// small batches, bearer auth, json_schema with json_object fallback, no embeddings, no AI images.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-gh-'));
process.env.ADMIN_PASSWORD = 'x';
process.env.SCHEDULER_ENABLED = 'false';
delete process.env.AI_PROVIDER;
delete process.env.OPENAI_API_KEY;
delete process.env.CF_ACCOUNT_ID;
delete process.env.CF_API_TOKEN;
process.env.GITHUB_MODELS_TOKEN = 'gh-test-token';

const { aiProvider } = await import('../src/config.js');
const ai = await import('../src/ai.js');

const cand = (i) => ({
  index: i,
  articles: [{ org: 'BBC', source_id: 'bbc-world', lang: 'en', published_at: '2026-12-07T05:00:00Z', title: `Event ${i}`, summary: 'Summary' }],
});

function fakeModels({ rejectSchema = false } = {}) {
  const calls = [];
  ai._setFetch(async (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push({ url: String(url), auth: opts.headers.authorization, format: body.response_format.type });
    if (rejectSchema && body.response_format.type === 'json_schema') return new Response('{"error":"unsupported"}', { status: 400 });
    const idx = [...body.messages[1].content.matchAll(/"index":(\d+)/g)].map((m) => Number(m[1]));
    const events = idx.map((index) => ({
      index, duplicate_of: -1, category: 'world', global_impact: 85, news_value: 90, historical_significance: 60, lasting_relevance: 60,
      is_new_development: true, claim_status: 'confirmed', sensitive_type: 'none', headline_tr: `Olay ${index} yaşandı`, summary_tr: 'Özet',
      image_prompt: 'calm sky', subject_entities: [], image_search_terms: ['sky'], portrait_appropriate: false, reasoning: 'r',
    }));
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ events }) } }], usage: { prompt_tokens: 100, completion_tokens: 50 } }), { status: 200 });
  });
  return calls;
}

test('GitHub Models is chosen automatically when only its token is set', () => {
  assert.equal(aiProvider(), 'github');
  assert.equal(ai.canGenerateImages(), false);
});

test('analysis is sent in small batches with the bearer token and returns Turkish headlines', async () => {
  const calls = fakeModels();
  const out = await ai.analyzeCandidates([1, 2, 3, 4, 5, 6, 7].map(cand));
  assert.equal(out.mode, 'github');
  assert.equal(calls.length, 2); // 5 + 2
  assert.ok(calls.every((c) => c.auth === 'Bearer gh-test-token' && c.url.startsWith('https://models.github.ai/')));
  assert.equal(out.results.size, 7);
  assert.equal(out.results.get(7).headline_tr, 'Olay 7 yaşandı');
});

test('falls back to json_object when the model rejects json_schema', async () => {
  const calls = fakeModels({ rejectSchema: true });
  const out = await ai.analyzeCandidates([cand(1)]);
  assert.deepEqual(calls.map((c) => c.format), ['json_schema', 'json_object']);
  assert.equal(out.results.get(1).headline_tr, 'Olay 1 yaşandı');
});

test('no embeddings and no AI images with GitHub Models', async () => {
  assert.equal(await ai.embedTexts(['a']), null);
  const g = await ai.generateImage({ title: 't', sensitive_type: 'war' });
  assert.equal(g.mock, true);
  assert.equal(g.buffer, null);
});
