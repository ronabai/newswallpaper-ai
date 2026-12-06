import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config, ROOT } from './config.js';

let db;

export function getDb() {
  if (db) return db;
  fs.mkdirSync(config.dataDir, { recursive: true });
  const file = process.env.DB_FILE || path.join(config.dataDir, 'newswallpaper.db');
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(fs.readFileSync(path.join(ROOT, 'src', 'schema.sql'), 'utf8'));
  migrate(db);
  return db;
}

const MIGRATIONS = [
  ['events', 'subject_entities', 'TEXT'],
  ['events', 'image_terms', 'TEXT'],
  ['events', 'portrait_ok', 'INTEGER DEFAULT 0'],
  ['images', 'source_type', "TEXT DEFAULT 'ai'"],
  ['images', 'credit', 'TEXT'],
  ['images', 'license', 'TEXT'],
  ['images', 'license_url', 'TEXT'],
  ['images', 'source_url', 'TEXT'],
  ['images', 'representative', 'INTEGER DEFAULT 0'],
  ['api_usage', 'units', 'REAL DEFAULT 0'],
];
function migrate(d) {
  for (const [table, col, type] of MIGRATIONS) {
    const cols = d.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(col)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  }
}

export function closeDb() { if (db) { db.close(); db = undefined; } }

export const nowIso = () => new Date().toISOString();

// ---- settings ----
export function getSetting(key) {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (row) return JSON.parse(row.value);
  return config.defaults[key];
}
export function setSetting(key, value) {
  getDb().prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value));
}
export function getAllSettings() {
  const out = { ...config.defaults };
  for (const k of Object.keys(out)) out[k] = getSetting(k);
  return out;
}

export function parseJson(v, d = null) { try { return v == null ? d : JSON.parse(v); } catch { return d; } }
