import fs from 'fs';
import path from 'path';
import { createCanvas } from 'canvas';
import ffmpegStatic from 'ffmpeg-static';
import ffmpeg from 'fluent-ffmpeg';
import Video from '../models/Video.js';
import { downloadVideo } from '../pipeline/download.js';
import { burnSubtitles } from '../pipeline/burnSubtitles.js';
import { burnSubtitlesCanvas } from '../pipeline/burnSubtitlesCanvas.js';
import { uploadProcessed } from '../pipeline/upload.js';
import { cleanup } from '../utils/cleanup.js';

ffmpeg.setFfmpegPath(ffmpegStatic);

/**
 * Get the native video dimensions using ffprobe.
 */
const getVideoDimensions = (videoPath) =>
  new Promise((resolve, reject) => {
    ffmpeg.ffprobe(videoPath, (err, meta) => {
      if (err) return reject(err);
      const stream = meta.streams.find((s) => s.codec_type === 'video');
      if (!stream) return resolve({ width: 1920, height: 1080 });
      resolve({ width: stream.width || 1920, height: stream.height || 1080 });
    });
  });

/**
 * Render-only pipeline (editor export):
 * download → probe dimensions → burn canvas captions → upload
 *
 * Prefers canvas-based rendering (identical to browser preview).
 * Falls back to ASS/SRT if captionsJson is absent.
 */
export const processRenderJob = async (job) => {
  const { videoId, originalUrl, ass, srt, captionsJson } = job.data;
  console.log(`\n🎬 Render job ${job.id} | videoId: ${videoId}`);

  let inputPath, subPath, outputPath;

  try {
    await Video.findByIdAndUpdate(videoId, { status: 'processing' });
    await job.updateProgress(10);

    // 1. Download original video
    console.log('⬇️  Downloading original video…');
    inputPath = await downloadVideo(originalUrl);
    await job.updateProgress(30);

    // 2. Choose rendering path
    const useCanvasRenderer = Array.isArray(captionsJson) && captionsJson.length > 0;

    if (useCanvasRenderer) {
      // ── Canvas path: pixel-perfect, identical to browser preview ──────────
      console.log(`🖼️  Canvas renderer: ${captionsJson.length} subtitle blocks`);

      // Probe video dimensions so the canvas is the right size
      const videoDimensions = await getVideoDimensions(inputPath);
      console.log(`📐 Video: ${videoDimensions.width}×${videoDimensions.height}`);
      await job.updateProgress(40);

      outputPath = await burnSubtitlesCanvas(inputPath, captionsJson, videoDimensions);
    } else {
      // ── ASS/SRT fallback (legacy, no canvas renderer data) ────────────────
      console.log('📝 ASS/SRT fallback renderer');
      const tmpDir = path.dirname(inputPath);
      const stamp  = `${Date.now()}_${videoId}`;

      if (ass) {
        subPath = path.join(tmpDir, `subs_${stamp}.ass`);
        fs.writeFileSync(subPath, ass, 'utf-8');
      } else {
        subPath = path.join(tmpDir, `subs_${stamp}.srt`);
        fs.writeFileSync(subPath, srt, 'utf-8');
      }
      await job.updateProgress(40);

      outputPath = await burnSubtitles(inputPath, subPath);
    }

    await job.updateProgress(75);

    // 3. Upload rendered video
    console.log('☁️  Uploading rendered video…');
    const { url, publicId } = await uploadProcessed(outputPath);
    await job.updateProgress(95);

    // 4. Update DB + invalidate Redis cache
    await Video.findByIdAndUpdate(videoId, {
      status: 'completed',
      outputUrl: url,
      outputPublicId: publicId,
    });

    try {
      const { redisConnection } = await import('../config/redis.js');
      const video = await Video.findById(videoId).lean();
      if (video?.userId) {
        await redisConnection.del(`video:${videoId}:${video.userId}`);
      }
    } catch { /* cache invalidation is best-effort */ }

    await job.updateProgress(100);
    console.log(`✅ Render job ${job.id} completed → ${url}`);
    return { success: true, outputUrl: url };
  } catch (err) {
    console.error(`❌ Render job ${job.id} failed:`, err.message);
    await Video.findByIdAndUpdate(videoId, {
      status: 'failed',
      errorMessage: err.message,
    });
    throw err;
  } finally {
    cleanup(inputPath, subPath, outputPath);
  }
};
