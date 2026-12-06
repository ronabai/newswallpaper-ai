// Minimal, dependency-free admin session: HMAC-signed, httpOnly, SameSite=Strict cookie.
import crypto from 'node:crypto';
import { config } from './config.js';

const COOKIE = 'nw_session';
const TTL_MS = 7 * 24 * 3600_000;

const hmac = (s) => crypto.createHmac('sha256', config.sessionSecret).update(s).digest('base64url');
const h = (s) => crypto.createHash('sha256').update(String(s)).digest();

export function checkPassword(pw) {
  return crypto.timingSafeEqual(h(pw), h(config.adminPassword));
}

export function issue(reply) {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + TTL_MS, n: crypto.randomBytes(8).toString('hex') })).toString('base64url');
  reply.setCookie(COOKIE, `${payload}.${hmac(payload)}`, {
    httpOnly: true, sameSite: 'strict', path: '/', secure: config.publicBaseUrl.startsWith('https://'), maxAge: TTL_MS / 1000,
  });
}

export function clear(reply) { reply.clearCookie(COOKIE, { path: '/' }); }

export function isAuthed(req) {
  const v = req.cookies?.[COOKIE];
  if (!v || !v.includes('.')) return false;
  const [payload, sig] = v.split('.');
  const expect = hmac(payload);
  if (sig.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return false;
  try { return JSON.parse(Buffer.from(payload, 'base64url').toString()).exp > Date.now(); } catch { return false; }
}

export async function requireAdmin(req, reply) {
  if (!isAuthed(req)) return reply.code(401).send({ error: 'Giriş gerekli' });
}

export function shortcutAuthorized(req) {
  if (!config.shortcutToken) return true;
  const t = req.query?.token || req.headers['x-shortcut-token'] || '';
  const a = h(t), b = h(config.shortcutToken);
  return crypto.timingSafeEqual(a, b);
}
