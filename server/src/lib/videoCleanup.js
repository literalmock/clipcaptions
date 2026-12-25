import fs from 'fs';
import { redisConnection } from '../config/redis.js';

/**
 * Removes a deleted video's files: a legacy local original, every R2 object it
 * owns, and its cached status. Best-effort: a file that fails to delete is
 * logged, not thrown, so the database delete that came first still stands.
 */
export const purgeVideoAssets = async (video) => {
  if (video.originalUrl && fs.existsSync(video.originalUrl)) {
    try { fs.unlinkSync(video.originalUrl); } catch { /* best-effort */ }
  }

  const keys = [
    video.originalPublicId,
    video.outputPublicId,
    video.audioPublicId,
    video.previewPublicId,
  ].filter(Boolean);

  if (keys.length) {
    const { deleteFromR2 } = await import('../config/r2.js');
    for (const key of keys) {
      try {
        await deleteFromR2(key);
        console.log(`🗑️ Deleted asset from R2: ${key}`);
      } catch (err) {
        console.warn(`⚠️ Failed to delete R2 asset ${key}:`, err.message);
      }
    }
  }

  try {
    await redisConnection.del(`video:${video._id}:${video.userId}`);
  } catch { /* cache invalidation is best-effort */ }
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** When a project made at createdAt is deleted under retentionDays, or null if it is kept. */
export const projectExpiresAt = (createdAt, retentionDays) => {
  if (!retentionDays || !createdAt) return null;
  return new Date(new Date(createdAt).getTime() + retentionDays * DAY_MS);
};
