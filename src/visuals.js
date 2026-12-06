// Decides where a wallpaper's picture comes from (IMAGE_SOURCE):
//   stock  — licence-checked free photos; abstract design if none found. Never AI.
//   ai     — AI-generated image (OpenAI or Cloudflare); abstract design without a provider.
//   hybrid — photos first; for wars/disasters NEVER a real photo (it would be misleading or graphic):
//            AI symbolic image if a provider is configured, else abstract design.
import { config } from './config.js';
import { findStockPhoto } from './stockimages.js';
import { generateImage, canGenerateImages, buildImagePrompt } from './ai.js';
import { mockArt } from './image.js';
import { BudgetExceededError } from './costs.js';
import { log } from './logger.js';

const NO_REAL_PHOTO = new Set(['war', 'disaster']);

function abstract(ev, reason) {
  log.info('visuals', `Soyut tasarım kullanılıyor (${reason})`);
  return {
    buffer: mockArt(ev.title, ev.category), fit: 'cover', source_type: 'abstract', model: 'abstract', prompt: null, cost: 0, units: 0,
    footer: 'Soyut tasarım · Gerçek fotoğraf değildir',
  };
}

async function ai(ev, { fallback }) {
  if (!canGenerateImages()) return abstract(ev, 'AI sağlayıcı yok');
  try {
    const g = await generateImage(ev);
    return { ...g, source_type: 'ai', footer: 'Görsel yapay zekâ ile üretilmiştir · Gerçek fotoğraf değildir' };
  } catch (e) {
    if (!fallback) throw e;
    log.warn('visuals', e instanceof BudgetExceededError ? e.message : 'AI görsel üretilemedi', e instanceof BudgetExceededError ? undefined : e.message);
    return abstract(ev, 'AI görsel kullanılamadı');
  }
}

function stock(p) {
  return {
    buffer: p.buffer, fit: 'contain', source_type: 'stock', model: p.provider, prompt: null, cost: 0, units: 0,
    credit: p.credit, license: p.license, license_url: p.license_url, source_url: p.source_url, representative: p.representative,
    // licence first: if the line must be shortened, the end of the credit is cut, never the licence
    footer: `${p.kind === 'illustration' ? 'Temsilî çizim' : p.representative ? 'Temsilî görsel' : 'Arşiv fotoğrafı'} · ${p.license} · ${p.credit}`,
  };
}

/** @returns {Promise<{buffer:Buffer, fit:string, source_type:string, footer:string, credit?, license?, license_url?, source_url?, representative?, model, prompt, cost, units}>} */
export async function chooseVisual(ev) {
  const mode = config.imageSource;
  if (mode === 'ai') return ai(ev, { fallback: false });

  if (NO_REAL_PHOTO.has(ev.sensitive_type)) {
    return mode === 'hybrid' ? ai(ev, { fallback: true }) : abstract(ev, 'savaş/afet haberinde gerçek fotoğraf kullanılmaz');
  }
  const photo = await findStockPhoto(ev);
  if (photo) return stock(photo);
  return mode === 'hybrid' ? ai(ev, { fallback: true }) : abstract(ev, 'uygun lisanslı fotoğraf bulunamadı');
}

export { buildImagePrompt };
