// Image storage: local disk (always, also acts as cache) + optional Cloudflare R2 (S3-compatible).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AwsClient } from 'aws4fetch';
import { config, r2Enabled } from './config.js';

export const imagesDir = () => { const d = path.join(config.dataDir, 'images'); fs.mkdirSync(d, { recursive: true }); return d; };
export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

export async function storeImage(id, jpeg, rawPng) {
  const dir = imagesDir();
  const localPath = path.join(dir, `${id}.jpg`);
  fs.writeFileSync(localPath, jpeg);
  let rawPath = null;
  if (rawPng) { rawPath = path.join(dir, `${id}.raw.png`); fs.writeFileSync(rawPath, rawPng); }

  let url = null; // local images: URL is derived at read time (see publicImageUrl)
  if (r2Enabled()) {
    const r = config.r2;
    const aws = new AwsClient({ accessKeyId: r.accessKeyId, secretAccessKey: r.secretAccessKey, service: 's3', region: 'auto' });
    const key = `wallpapers/${id}.jpg`;
    const res = await aws.fetch(`https://${r.accountId}.r2.cloudflarestorage.com/${r.bucket}/${key}`, {
      method: 'PUT', body: jpeg, headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable' },
    });
    if (!res.ok) throw new Error(`R2 yükleme hatası: HTTP ${res.status}`);
    url = `${r.publicBaseUrl}/${key}`;
  }
  return { localPath, rawPath, url, sha256: sha256(jpeg) };
}

/** Public URL of an image: R2 URL if uploaded there, else served by this server under /media. */
export function publicImageUrl(image) {
  return image.url || `${config.publicBaseUrl}/media/${image.id}.jpg`;
}

/** Path of an image on this machine (derived from its id, so a moved DATA_DIR keeps working). */
export const localImagePath = (image) => path.join(imagesDir(), `${image.id}.jpg`);
