// Central configuration. All secrets come from environment variables (.env), never from frontend code.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Load .env if present (Node >= 20.12 has process.loadEnvFile). Existing env vars win.
const envFile = process.env.ENV_FILE || path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
  try { process.loadEnvFile(envFile); } catch (e) { console.warn('[config] .env could not be loaded:', e.message); }
}

const str = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);
const num = (k, d) => { const v = Number(str(k, d)); return Number.isFinite(v) ? v : d; };
const bool = (k, d) => { const v = str(k, String(d)); return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()); };

const nodeEnv = str('NODE_ENV', 'development');

let adminPassword = str('ADMIN_PASSWORD', '');
let adminPasswordGenerated = false;
if (!adminPassword) {
  if (nodeEnv === 'production') throw new Error('ADMIN_PASSWORD must be set in production');
  adminPassword = crypto.randomBytes(9).toString('base64url');
  adminPasswordGenerated = true;
}

export const config = {
  nodeEnv,
  port: num('PORT', 8080),
  host: str('HOST', '0.0.0.0'),
  publicBaseUrl: str('PUBLIC_BASE_URL', 'http://localhost:8080').replace(/\/$/, ''),
  dataDir: path.resolve(ROOT, str('DATA_DIR', './data')),
  timezone: str('TZ_NAME', 'Europe/Istanbul'),
  scheduleCron: str('SCHEDULE_CRON', '0 7,12,18 * * *'),
  schedulerEnabled: bool('SCHEDULER_ENABLED', true),

  adminPassword,
  adminPasswordGenerated,
  sessionSecret: str('SESSION_SECRET', '') || crypto.randomBytes(32).toString('hex'),
  shortcutToken: str('SHORTCUT_TOKEN', ''),
  // iCloud link of the shared Shortcut (Shortcuts → Share → Copy iCloud Link). Shown on the install page.
  shortcutIcloudUrl: str('SHORTCUT_ICLOUD_URL', 'https://www.icloud.com/shortcuts/0e6159f121814a8480bc8dc07936fd8b'),
  // "Günün 5 haberi" shortcut (Photo Shuffle album). Empty until the shared shortcut exists.
  shortcutTopIcloudUrl: str('SHORTCUT_TOP_ICLOUD_URL', ''),
  topCount: num('TOP_COUNT', 5),
  // Push notification service (workers/push). Empty = no notification option on the install page.
  pushUrl: str('PUSH_URL', 'https://newswallpaper-push.ronabai.workers.dev').replace(/\/$/, ''),
  topMinScore: num('TOP_MIN_SCORE', 50),

  openaiApiKey: str('OPENAI_API_KEY', ''),
  // MOCK_MODE=auto -> mock when no API key. true -> always mock. false -> require key.
  mockMode: str('MOCK_MODE', 'auto'),
  analysisModel: str('OPENAI_ANALYSIS_MODEL', 'gpt-5-mini'),
  embeddingModel: str('OPENAI_EMBEDDING_MODEL', 'text-embedding-3-small'),
  embeddingsEnabled: bool('EMBEDDINGS_ENABLED', true),
  imageModel: str('OPENAI_IMAGE_MODEL', 'gpt-image-2.6-sunburst'),
  imageGenSize: str('IMAGE_GEN_SIZE', '1152x2048'), // 9:16, both edges multiples of 16
  imageQuality: str('IMAGE_QUALITY', 'medium'),

  // GitHub Models (free, rate-limited): inside GitHub Actions the workflow's own GITHUB_TOKEN works (permissions: models: read).
  githubModels: {
    token: str('GITHUB_MODELS_TOKEN', ''),
    model: str('GITHUB_MODELS_MODEL', 'openai/gpt-4.1-mini'),
    endpoint: str('GITHUB_MODELS_ENDPOINT', 'https://models.github.ai/inference/chat/completions'),
    batchSize: num('GITHUB_MODELS_BATCH', 5), // free tier: ~8k input tokens per request
  },
  // AI provider: auto | openai | cloudflare | github | none
  aiProvider: str('AI_PROVIDER', 'auto'),
  cloudflare: {
    accountId: str('CF_ACCOUNT_ID', ''),
    apiToken: str('CF_API_TOKEN', ''),
    textModel: str('CF_TEXT_MODEL', '@cf/meta/llama-3.3-70b-instruct-fp8-fast'),
    analysisBatch: num('CF_ANALYSIS_BATCH', 3), // larger batches sometimes come back empty
    embeddingModel: str('CF_EMBEDDING_MODEL', '@cf/baai/bge-m3'),
    imageModel: str('CF_IMAGE_MODEL', '@cf/black-forest-labs/flux-1-schnell'),
    imageSteps: num('CF_IMAGE_STEPS', 8),
    // Stay under the 10,000 neurons/day free allocation (resets 00:00 UTC).
    dailyNeuronLimit: num('CF_DAILY_NEURON_LIMIT', 9000),
  },

  // Wallpaper picture source: stock (free licensed photos) | ai | hybrid (photos, AI/abstract for disasters & wars)
  imageSource: str('IMAGE_SOURCE', 'hybrid'),
  keepRawImages: bool('KEEP_RAW_IMAGES', false),
  // Wikimedia asks automated clients to send a descriptive User-Agent with a way to contact the operator.
  httpUserAgent: str('HTTP_USER_AGENT', 'NewsWallpaperAI/1.0 (self-hosted news wallpaper app)'),

  outputWidth: num('OUTPUT_WIDTH', 1440),
  outputHeight: num('OUTPUT_HEIGHT', 2560),

  // Defaults for runtime-editable settings (stored in DB once changed from the panel)
  defaults: {
    auto_select_enabled: bool('AUTO_SELECT_ENABLED', true),
    importance_threshold: num('IMPORTANCE_THRESHOLD', 70),
    daily_budget_usd: num('DAILY_BUDGET_USD', 1.0),
    replace_margin: num('REPLACE_MARGIN', 5),
    score_decay_per_hour: num('SCORE_DECAY_PER_HOUR', 1.0),
  },

  maxArticleAgeHours: num('MAX_ARTICLE_AGE_HOURS', 48),
  maxCandidatesForAI: num('MAX_CANDIDATES_FOR_AI', 10),
  embedClusterThreshold: num('EMBED_CLUSTER_THRESHOLD', 0.62),
  sameEventSimilarity: num('SAME_EVENT_SIMILARITY', 0.85),

  // Estimates used for the pre-call budget guard; real cost is computed from returned usage.
  imageCostEstimateUsd: num('IMAGE_COST_ESTIMATE_USD', 0.12),
  analysisCostEstimateUsd: num('ANALYSIS_COST_ESTIMATE_USD', 0.02),

  // Optional Cloudflare R2 (S3 compatible) storage
  r2: {
    accountId: str('R2_ACCOUNT_ID', ''),
    accessKeyId: str('R2_ACCESS_KEY_ID', ''),
    secretAccessKey: str('R2_SECRET_ACCESS_KEY', ''),
    bucket: str('R2_BUCKET', ''),
    publicBaseUrl: str('R2_PUBLIC_BASE_URL', '').replace(/\/$/, ''),
  },
};

const cfReady = () => Boolean(config.cloudflare.accountId && config.cloudflare.apiToken);

/** Which AI backend is active: 'openai' | 'cloudflare' | 'github' | 'none' (heuristic analysis, no generated images). */
export function aiProvider() {
  if (config.mockMode === 'true') return 'none';
  const p = config.aiProvider;
  if (p === 'openai' || p === 'cloudflare' || p === 'github' || p === 'none') return p;
  if (config.mockMode === 'false') return config.openaiApiKey ? 'openai' : 'cloudflare';
  if (config.openaiApiKey) return 'openai';
  if (cfReady()) return 'cloudflare';
  // GitHub Models is opt-in only (AI_PROVIDER=github): on 2026-12-07 models.github.ai answered every request with a plain "OK".
  return 'none';
}

/** True when no AI provider is configured (heuristic scoring, no AI images). */
export function isMock() { return aiProvider() === 'none'; }

export function r2Enabled() {
  const r = config.r2;
  return Boolean(r.accountId && r.accessKeyId && r.secretAccessKey && r.bucket && r.publicBaseUrl);
}

/** Only genuine iCloud Shortcut links are published (never an arbitrary URL). */
export function validIcloudShortcut(u) {
  const s = String(u || '').trim();
  return /^https:\/\/www\.icloud\.com\/shortcuts\/[A-Za-z0-9]{20,64}\/?$/.test(s) ? s : null;
}
