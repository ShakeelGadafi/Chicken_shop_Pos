import { randomUUID } from 'node:crypto';
import { AwsClient } from 'aws4fetch';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { prisma } from '../config/prisma.js';
import { AppError } from '../middleware/error.js';

// Photos live in Cloudflare R2. The database keeps only their key, like "bills/<uuid>.jpg".
// The bucket is shared with other apps, so all of ours is under R2_FOLDER and nothing outside it is ever touched.
let r2;
const call = async (method, key, body) => {
  if (!env.R2_BUCKET || !env.R2_FOLDER) throw new AppError(503, 'NO_PHOTO_STORE', 'Photos are not set up yet: the R2 settings are missing on the server.');
  r2 ??= new AwsClient({ accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY, service: 's3', region: 'auto', retries: 2 });
  const base = env.R2_ENDPOINT || `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  let problem;
  try {
    const res = await r2.fetch(`${base}/${env.R2_BUCKET}/${env.R2_FOLDER}/${key}`, {
      method,
      body,
      headers: body && { 'Content-Type': 'image/jpeg' },
      signal: AbortSignal.timeout(20_000),
    });
    if (res.ok) return res;
    if (res.status === 404 && method !== 'PUT') return null; // not there, or already deleted
    problem = `${res.status} ${(await res.text()).slice(0, 300)}`;
  } catch (err) {
    problem = err.message;
  }
  logger.error('R2 failed', { method, key, problem });
  throw new AppError(502, 'PHOTO_STORE', 'The photo store did not answer. Try again in a minute.');
};
export const files = {
  put: async (key, data) => void (await call('PUT', key, data)),
  /** null when it is not there */
  get: async (key) => {
    const res = await call('GET', key);
    return res && Buffer.from(await res.arrayBuffer());
  },
  delete: async (key) => void (await call('DELETE', key)),
};

const HOUR = 60 * 60_000;
/**
 * Sends a new photo to R2 and gives its key. It starts in the bin, so if what should use it fails, it is deleted later
 * instead of staying in R2 for ever. keepPhoto takes it out.
 */
export const putPhoto = async (folder, data) => {
  const key = `${folder}/${randomUUID()}.jpg`;
  await prisma.photoBin.create({ data: { key, delete_after: new Date(Date.now() + HOUR) } });
  await files.put(key, data);
  return key;
};
/** In the transaction that writes `key` to the database. The photo it takes the place of goes to the bin. */
export const keepPhoto = async (tx, key, oldKey) => {
  await tx.photoBin.delete({ where: { key } });
  if (oldKey) await binPhoto(tx, oldKey);
};
// The time is Node's, as in emptyBin: the database's own can be some milliseconds ahead, and then the photo is not due yet.
export const binPhoto = (tx, key) => tx.photoBin.create({ data: { key, delete_after: new Date() } });

/** Deletes from R2 what is in the bin. If R2 does not answer it stays there, and the next call tries again. */
export const emptyBin = async () => {
  try {
    for (const { key } of await prisma.photoBin.findMany({ where: { delete_after: { lte: new Date() } }, take: 100 })) {
      await files.delete(key);
      await prisma.photoBin.deleteMany({ where: { key } });
    }
  } catch (err) {
    logger.error('Deleted photos are still in R2. The next photo change tries again.', { message: err.message });
  }
};

/** A photo row of an item or a purchase. One from before R2 still has its picture in the database. */
export const readStored = async (row) => (row?.key ? files.get(row.key) : (row?.data ?? null));
