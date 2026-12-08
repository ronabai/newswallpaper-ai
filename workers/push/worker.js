// NewsWallpaper push service (Cloudflare Worker, free plan).
//
//   GET  /vapid        -> { publicKey }             VAPID public key for PushManager.subscribe
//   POST /subscribe    <- PushSubscription JSON     stores it in KV
//   POST /unsubscribe  <- { endpoint }
//   POST /test         <- { endpoint }              sends one test notification to that (subscribed) endpoint
//   cron (every 5 min)                              reads the public site's notify.json and notifies all
//                                                   subscribers when the wallpaper changes or a breaking (80+) story appears
//
// Web Push is implemented with WebCrypto only: VAPID (RFC 8292, ES256 JWT) and aes128gcm payload encryption (RFC 8291).
// The VAPID key pair is generated on first use and kept in KV (never in the public repository).
//
// Bindings: KV (KV namespace). Vars: SITE (site base URL), ORIGIN (allowed CORS origin).

const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /^push\.services\.mozilla\.com$/];
const enc = new TextEncoder();

// ------------------------------------------------------------------ small helpers
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const concat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const sha256hex = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}
const hkdfExtract = (salt, ikm) => hmac(salt, ikm);
async function hkdfExpand(prk, info, length) { // length <= 32
  return (await hmac(prk, concat(info, new Uint8Array([1])))).slice(0, length);
}

// ------------------------------------------------------------------ VAPID
async function vapidKeys(env) {
  const stored = await env.KV.get('vapid', 'json');
  if (stored) return stored;
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const keys = { publicKey: b64u(await crypto.subtle.exportKey('raw', pair.publicKey)), privateJwk: await crypto.subtle.exportKey('jwk', pair.privateKey) };
  await env.KV.put('vapid', JSON.stringify(keys));
  return keys;
}

async function vapidHeader(env, endpoint) {
  const keys = await vapidKeys(env);
  const header = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.SITE })));
  const key = await crypto.subtle.importKey('jwk', keys.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${claims}`)); // raw r||s = JOSE format
  return `vapid t=${header}.${claims}.${b64u(sig)}, k=${keys.publicKey}`;
}

// ------------------------------------------------------------------ RFC 8291 aes128gcm
export async function encryptPayload(sub, plaintext) {
  const uaPublic = unb64u(sub.keys.p256dh);
  const authSecret = unb64u(sub.keys.auth);
  const local = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256));

  const prkKey = await hkdfExtract(authSecret, ecdhSecret);
  const ikm = await hkdfExpand(prkKey, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hkdfExtract(salt, ikm);
  const cek = await hkdfExpand(prk, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdfExpand(prk, enc.encode('Content-Encoding: nonce\0'), 12);

  const aes = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const record = concat(enc.encode(plaintext), new Uint8Array([2])); // 0x02 = last record, no padding
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, record));
  const rs = new Uint8Array([0, 0, 0x10, 0]); // record size 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, ciphertext);
}

async function sendPush(env, sub, message) {
  const body = await encryptPayload(sub, JSON.stringify(message));
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      authorization: await vapidHeader(env, sub.endpoint),
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: '86400',
      urgency: 'high',
      // No Topic header: Apple rejects topics it cannot base64url-decode ("wallpaper" -> 400 BadWebPushTopic).
    },
    body,
  });
  return res.status;
}

async function broadcast(env, message) {
  let cursor, sent = 0, removed = 0; const failed = [];
  do {
    const page = await env.KV.list({ prefix: 'sub:', cursor });
    for (const { name } of page.keys) {
      const sub = await env.KV.get(name, 'json');
      if (!sub) continue;
      try {
        const status = await sendPush(env, sub, message);
        if (status === 404 || status === 410) { await env.KV.delete(name); removed++; } else if (status < 300) sent++;
        else { failed.push(status); console.log('push', status, new URL(sub.endpoint).host); }
      } catch (e) { failed.push(e.message); console.log('push error', e.message); }
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  console.log(`bildirim: "${message.title}" -> ${sent} gönderildi, ${removed} silindi`);
  // Delivery log for diagnosis (last 20 broadcasts; no endpoints stored).
  const log = (await env.KV.get('log', 'json')) || [];
  log.push({ at: new Date().toISOString(), title: message.title, body: message.body, sent, removed, failed });
  await env.KV.put('log', JSON.stringify(log.slice(-20)));
}

// ------------------------------------------------------------------ what to notify
/** Pure decision logic (tested): returns { messages, state }. First run only records the state. */
export function decide(notify, state) {
  const wp = notify?.wallpaper;
  const breaking = (notify?.breaking || []).filter((b) => b && b.score >= 80);
  if (!state) return { messages: [], state: { wallpaperId: wp?.id || null, seen: breaking.map((b) => b.id) } };
  const messages = [];
  const seen = new Set(state.seen || []);
  for (const b of breaking) {
    if (seen.has(b.id) || b.id === wp?.event_id) continue;
    messages.push({ title: 'Son dakika', body: b.headline, url: notify.url, tag: `b${b.id}` });
  }
  if (wp?.id && wp.id !== state.wallpaperId) {
    messages.push({ title: 'Gündem değişti', body: wp.headline, url: notify.url, tag: 'wallpaper' });
  }
  return { messages: messages.slice(0, 3), state: { wallpaperId: wp?.id || state.wallpaperId, seen: [...new Set([...seen, ...breaking.map((b) => b.id)])].slice(-200) } };
}

async function checkAndNotify(env) {
  const res = await fetch(`${env.SITE}/notify.json?t=${Date.now()}`, { cf: { cacheTtl: 0 } });
  if (!res.ok) { console.log('notify.json', res.status); return; }
  const notify = await res.json();
  const state = await env.KV.get('state', 'json');
  const { messages, state: next } = decide(notify, state);
  for (const m of messages) await broadcast(env, m);
  if (JSON.stringify(next) !== JSON.stringify(state)) await env.KV.put('state', JSON.stringify(next));
}

// ------------------------------------------------------------------ HTTP
function validSubscription(s) {
  try {
    const u = new URL(s.endpoint);
    return u.protocol === 'https:' && PUSH_HOSTS.some((r) => r.test(u.hostname)) && unb64u(s.keys.p256dh).length === 65 && unb64u(s.keys.auth).length === 16;
  } catch { return false; }
}

export default {
  async fetch(req, env) {
    const cors = { 'access-control-allow-origin': env.ORIGIN, 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', vary: 'origin' };
    const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'content-type': 'application/json' } });
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const { pathname } = new URL(req.url);
    try {
      if (req.method === 'GET' && pathname === '/vapid') return json({ publicKey: (await vapidKeys(env)).publicKey });
      if (req.method !== 'POST') return json({ error: 'not found' }, 404);
      const body = await req.json();
      if (JSON.stringify(body).length > 4000) return json({ error: 'too large' }, 413);
      if (pathname === '/subscribe') {
        if (!validSubscription(body)) return json({ error: 'invalid subscription' }, 400);
        const sub = { endpoint: body.endpoint, keys: { p256dh: body.keys.p256dh, auth: body.keys.auth }, created: new Date().toISOString() };
        await env.KV.put(`sub:${await sha256hex(body.endpoint)}`, JSON.stringify(sub));
        return json({ ok: true });
      }
      if (pathname === '/unsubscribe') {
        await env.KV.delete(`sub:${await sha256hex(String(body.endpoint || ''))}`);
        return json({ ok: true });
      }
      if (pathname === '/test') {
        const key = `sub:${await sha256hex(String(body.endpoint || ''))}`;
        const sub = await env.KV.get(key, 'json');
        if (!sub) return json({ error: 'not subscribed' }, 404);
        const limitKey = `test:${key.slice(4, 20)}`;
        if (await env.KV.get(limitKey)) return json({ error: 'wait a minute' }, 429);
        await env.KV.put(limitKey, '1', { expirationTtl: 60 });
        const status = await sendPush(env, sub, { title: 'NewsWallpaper', body: 'Bildirimler açık. Önemli bir gelişme olduğunda haber vereceğiz.', url: `${env.SITE}/`, tag: 'test' });
        return json({ ok: status < 300, status });
      }
      return json({ error: 'not found' }, 404);
    } catch (e) {
      return json({ error: e.message }, 500);
    }
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(checkAndNotify(env));
  },
};
