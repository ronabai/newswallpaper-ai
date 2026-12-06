-- NewsWallpaper AI database schema (SQLite; portable to PostgreSQL with minor type changes)

CREATE TABLE IF NOT EXISTS articles (
  id            TEXT PRIMARY KEY,          -- sha1(source_id + link)
  source_id     TEXT NOT NULL,
  org           TEXT NOT NULL,             -- organisation (independence unit: BBC World & BBC Türkçe = 1 org)
  url           TEXT NOT NULL,
  title         TEXT NOT NULL,
  summary       TEXT,
  lang          TEXT,
  region        TEXT,                      -- world | tr
  category_hint TEXT,
  published_at  TEXT NOT NULL,             -- ISO UTC
  fetched_at    TEXT NOT NULL,
  embedding     TEXT                       -- JSON float array (optional)
);
CREATE INDEX IF NOT EXISTS idx_articles_published ON articles(published_at);

CREATE TABLE IF NOT EXISTS events (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  title            TEXT NOT NULL,          -- representative source title
  article_ids      TEXT NOT NULL,          -- JSON array
  orgs             TEXT NOT NULL,          -- JSON array of distinct organisations
  first_published  TEXT,
  last_published   TEXT,
  prescore         REAL,
  -- AI analysis (cached; re-run only when article set changes)
  analysis_sig     TEXT,
  analyzed_at      TEXT,
  analysis_mode    TEXT,                   -- openai | heuristic
  category         TEXT,
  global_impact    REAL,
  news_value       REAL,
  historical       REAL,
  lasting          REAL,
  credibility      REAL,
  recency          REAL,
  final_score      REAL,
  claim_status     TEXT,                   -- confirmed | reported | unverified
  sensitive_type   TEXT,                   -- none | death | war | disaster | politics
  is_new           INTEGER,
  eligible         INTEGER,
  ineligible_reason TEXT,
  headline_tr      TEXT,
  summary_tr       TEXT,
  image_prompt     TEXT,
  merged_into      INTEGER                 -- set when AI marks it duplicate of another event
);

CREATE TABLE IF NOT EXISTS runs (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at       TEXT NOT NULL,
  finished_at      TEXT,
  trigger          TEXT NOT NULL,          -- schedule | manual | startup | test
  status           TEXT NOT NULL,          -- running | ok | error
  message          TEXT,
  articles_fetched INTEGER DEFAULT 0,
  events_count     INTEGER DEFAULT 0,
  selected_event_id INTEGER,
  image_generated  INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS run_events (
  run_id    INTEGER NOT NULL,
  event_id  INTEGER NOT NULL,
  rank      INTEGER,
  PRIMARY KEY (run_id, event_id)
);

CREATE TABLE IF NOT EXISTS images (
  id          TEXT PRIMARY KEY,
  event_id    INTEGER NOT NULL,
  created_at  TEXT NOT NULL,
  model       TEXT,
  prompt      TEXT,
  local_path  TEXT,
  raw_path    TEXT,                        -- textless AI image (for re-composition)
  url         TEXT,
  sha256      TEXT,
  width       INTEGER,
  height      INTEGER,
  cost_usd    REAL DEFAULT 0,
  mock        INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS selections (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id    INTEGER NOT NULL,
  image_id    TEXT,
  selected_at TEXT NOT NULL,
  score       REAL,
  mode        TEXT NOT NULL                -- auto | manual
);

CREATE TABLE IF NOT EXISTS api_usage (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  ts            TEXT NOT NULL,
  day           TEXT NOT NULL,             -- YYYY-MM-DD in Europe/Istanbul
  kind          TEXT NOT NULL,             -- analysis | embedding | image
  model         TEXT,
  input_tokens  INTEGER DEFAULT 0,
  output_tokens INTEGER DEFAULT 0,
  cost_usd      REAL DEFAULT 0,
  ok            INTEGER DEFAULT 1,
  error         TEXT
);
CREATE INDEX IF NOT EXISTS idx_usage_day ON api_usage(day);

CREATE TABLE IF NOT EXISTS device_acks (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  ts        TEXT NOT NULL,
  image_id  TEXT,
  device    TEXT
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Columns added after v1 are applied by db.js migrations (ALTER TABLE ... ADD COLUMN):
--   events.subject_entities  TEXT  JSON array of names (people/places/orgs) for photo lookup
--   events.image_terms       TEXT  English search keywords for representative photos
--   events.portrait_ok       INTEGER 1 = a portrait of the main person is appropriate (never for victims/perpetrators)
--   images.source_type       TEXT  stock | ai | abstract
--   images.credit            TEXT  e.g. "Mark Hirschey / Wikimedia Commons"
--   images.license           TEXT  e.g. "CC BY-SA 2.0"
--   images.license_url       TEXT
--   images.source_url        TEXT  page of the original photo
--   images.representative    INTEGER 1 = generic/representative photo, not of this exact event
--   api_usage.units          REAL  provider units (Cloudflare neurons)

CREATE TABLE IF NOT EXISTS logs (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  ts      TEXT NOT NULL,
  level   TEXT NOT NULL,
  scope   TEXT,
  message TEXT NOT NULL,
  detail  TEXT
);
