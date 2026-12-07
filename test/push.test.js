// Push worker: RFC 8291 payload encryption round-trips with an independent receiver-side decryption,
// the VAPID JWT verifies with the published key, subscriptions are validated, and notification decisions are right.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { encryptPayload, decide } from '../workers/push/worker.js';

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => new Uint8Array(Buffer.from(s, 'base64url'));
const hmac = async (key, data) => new Uint8Array(await subtle.sign('HMAC', await subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), data));
const expand = async (prk, info, len) => (await hmac(prk, Buffer.concat([info, Buffer.from([1])]))).slice(0, len);

async function makeBrowserSubscription(endpoint = 'https://web.push.apple.com/QabcDEF123') {
  const ua = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const auth = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const p256dh = new Uint8Array(await subtle.exportKey('raw', ua.publicKey));
  return { ua, sub: { endpoint, keys: { p256dh: b64u(p256dh), auth: b64u(auth) } } };
}

/** Receiver side of RFC 8291, written independently from the worker. */
async function decrypt(ua, sub, body) {
  const salt = body.slice(0, 16);
  const idlen = body[20];
  const asPublic = body.slice(21, 21 + idlen);
  const ciphertext = body.slice(21 + idlen);
  const asKey = await subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: asKey }, ua.privateKey, 256));
  const uaPublic = unb64u(sub.keys.p256dh);
  const ikm = await expand(await hmac(unb64u(sub.keys.auth), secret), Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32);
  const prk = await hmac(salt, ikm);
  const cek = await expand(prk, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await expand(prk, Buffer.from('Content-Encoding: nonce\0'), 12);
  const plain = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: nonce }, await subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), ciphertext));
  assert.equal(plain.at(-1), 2, 'last-record delimiter');
  assert.equal(new DataView(body.buffer, body.byteOffset + 16, 4).getUint32(0), 4096, 'record size');
  return new TextDecoder().decode(plain.slice(0, -1));
}

function memoryKV() {
  const m = new Map();
  return {
    m,
    async get(k, type) { const v = m.get(k); return v == null ? null : type === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { m.set(k, v); },
    async delete(k) { m.delete(k); },
    async list({ prefix }) { return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; },
  };
}
const env = () => ({ KV: memoryKV(), SITE: 'https://ronabai.github.io/newswallpaper-ai', ORIGIN: 'https://ronabai.github.io' });
const post = (path, body) => new Request(`https://push.example${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

test('payload encryption round-trips (RFC 8291 aes128gcm)', async () => {
  const { ua, sub } = await makeBrowserSubscription();
  const msg = JSON.stringify({ title: 'Son dakika', body: 'Türkçe karakterler: çğıöşü İ' });
  assert.equal(await decrypt(ua, sub, await encryptPayload(sub, msg)), msg);
});

test('subscribe validates the push service, test push carries a valid VAPID JWT and decryptable body', async () => {
  const e = env();
  assert.equal((await worker.fetch(post('/subscribe', { endpoint: 'https://evil.example/x', keys: { p256dh: 'a', auth: 'b' } }), e)).status, 400);
  const { ua, sub } = await makeBrowserSubscription();
  assert.equal((await worker.fetch(post('/subscribe', sub), e)).status, 200);
  const { publicKey } = await (await worker.fetch(new Request('https://push.example/vapid'), e)).json();

  const realFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, opts) => { captured = { url, opts }; return new Response(null, { status: 201 }); };
  try {
    const r = await worker.fetch(post('/test', { endpoint: sub.endpoint }), e);
    assert.deepEqual(await r.json(), { ok: true, status: 201 });
    assert.equal((await worker.fetch(post('/test', { endpoint: sub.endpoint }), e)).status, 429, 'rate limited');
  } finally { globalThis.fetch = realFetch; }

  assert.equal(captured.url, sub.endpoint);
  const [, jwt, k] = captured.opts.headers.authorization.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.equal(k, publicKey);
  const [h, c, s] = jwt.split('.');
  const claims = JSON.parse(Buffer.from(c, 'base64url'));
  assert.equal(claims.aud, 'https://web.push.apple.com');
  assert.ok(claims.exp > Date.now() / 1000);
  const verifyKey = await subtle.importKey('raw', unb64u(publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verifyKey, unb64u(s), enc.encode(`${h}.${c}`)), 'JWT signature verifies');
  const msg = JSON.parse(await decrypt(ua, sub, new Uint8Array(captured.opts.body)));
  assert.equal(msg.tag, 'test');
});

test('notification decisions: silent first run, wallpaper change, breaking once', () => {
  const n = (wp, breaking = []) => ({ url: 'https://site/', wallpaper: { id: wp, event_id: 1, headline: `H ${wp}` }, breaking });
  let { messages, state } = decide(n('w1', [{ id: 5, headline: 'B5', score: 85 }]), null);
  assert.equal(messages.length, 0, 'first run only records state');
  ({ messages, state } = decide(n('w1', [{ id: 5, headline: 'B5', score: 85 }]), state));
  assert.equal(messages.length, 0, 'nothing new');
  ({ messages, state } = decide(n('w2', [{ id: 5, headline: 'B5', score: 85 }, { id: 6, headline: 'B6', score: 82 }, { id: 7, headline: 'low', score: 70 }]), state));
  assert.deepEqual(messages.map((m) => m.body), ['B6', 'H w2']);
  ({ messages } = decide(n('w2', [{ id: 6, headline: 'B6', score: 82 }]), state));
  assert.equal(messages.length, 0, 'breaking story is sent once');
});
