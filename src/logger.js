import { getDb, nowIso } from './db.js';

function write(level, scope, message, detail) {
  const line = `[${new Date().toISOString()}] ${level.toUpperCase()} [${scope}] ${message}`;
  (level === 'error' ? console.error : level === 'warn' ? console.warn : console.log)(line, detail ?? '');
  if (level === 'debug') return;
  try {
    const d = detail instanceof Error ? (detail.stack || detail.message) : detail == null ? null : typeof detail === 'string' ? detail : JSON.stringify(detail);
    getDb().prepare('INSERT INTO logs(ts, level, scope, message, detail) VALUES(?,?,?,?,?)')
      .run(nowIso(), level, scope, String(message).slice(0, 1000), d ? d.slice(0, 4000) : null);
  } catch { /* never let logging crash the app */ }
}

export const log = {
  info: (scope, msg, d) => write('info', scope, msg, d),
  warn: (scope, msg, d) => write('warn', scope, msg, d),
  error: (scope, msg, d) => write('error', scope, msg, d),
  debug: (scope, msg, d) => { if (process.env.DEBUG) write('debug', scope, msg, d); },
};
