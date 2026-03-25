import { uploadVideoAssetToR2 } from '../config/r2.js';

/**
 * Uploads the processed video to Cloudflare R2 (handles >100MB chunking natively).
 * @param {string} filePath – local path to the captioned video
 * @returns {Promise<{ url: string, publicId: string }>}
 */
export const uploadProcessed = async (filePath) => {
  console.log('☁️  Uploading processed video to Cloudflare R2...');

  const result = await uploadVideoAssetToR2({
    filePath,
    prefix: 'processed',
    mimeType: 'video/mp4',
    contentDisposition: 'attachment; filename="ClipCaptions-Export.mp4"',
  });

  console.log('✅ Upload complete (R2):', result.url);
  return { url: result.url, publicId: result.key };
};
