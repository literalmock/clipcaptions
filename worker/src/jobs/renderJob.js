import fs from 'fs';
import path from 'path';
import Video from '../models/Video.js';
import { downloadVideo } from '../pipeline/download.js';
import { burnSubtitles } from '../pipeline/burnSubtitles.js';
import { renderCaptionsWithFallback, probeVideo } from '../pipeline/renderCaptions.js';
import { uploadProcessed } from '../pipeline/upload.js';
import { cleanup } from '../utils/cleanup.js';
import { recordEvent } from '../utils/usageEvents.js';
import { fromStored } from '../../../packages/caption-engine/src/index.js';

const PROGRESS_INTERVAL_MS = 600;

// Editor export: download → burn captions with the shared engine → upload.
// Falls back to an SRT burn only for videos saved before word data existed.
export const processRenderJob = async (job) => {
  const { videoId, originalUrl, srt, captionsJson, captionStyle, email = null } = job.data;
  // Jobs queued by an older server carry the project as stored, so read it
  // the way the editor does: source precedence, hoisting and style repair.
  const stored = fromStored({ captionsJson, captionStyle, subtitleSrt: srt });
  const wordLevel = stored.source === 'captions';
  const startedAt = Date.now();
  console.log(`\n🎬 Render job ${job.id} | videoId: ${videoId}`);

  let inputPath, subPath, outputPath;
  let lastProgressWrite = 0;
  const report = async (pct) => {
    await job.updateProgress(pct);
    const now = Date.now();
    if (now - lastProgressWrite < PROGRESS_INTERVAL_MS && pct < 100) return;
    lastProgressWrite = now;
    await Video.findByIdAndUpdate(videoId, { renderProgress: pct }).catch(() => {});
  };

  try {
    await Video.findByIdAndUpdate(videoId, { status: 'processing', renderProgress: 0 });
    await report(2);

    console.log('⬇️  Downloading original video…');
    inputPath = await downloadVideo(originalUrl);
    await report(8);

    if (wordLevel) {
      const probe = await probeVideo(inputPath);
      console.log(`📐 Video: ${probe.width}×${probe.height} @ ${probe.fps.toFixed(2)}fps, ${probe.duration.toFixed(1)}s`);
      outputPath = await renderCaptionsWithFallback({
        inputPath,
        captions: stored.captions,
        captionStyle: stored.style,
        probe,
        onProgress: (pct) => report(8 + Math.round(pct * 0.8)),
      });
    } else {
      console.log('📝 SRT fallback renderer (no word-level captions saved)');
      subPath = path.join(path.dirname(inputPath), `subs_${Date.now()}_${videoId}.srt`);
      fs.writeFileSync(subPath, srt || '', 'utf-8');
      outputPath = await burnSubtitles(inputPath, subPath);
    }
    await report(90);

    console.log('☁️  Uploading rendered video…');
    const { url, publicId } = await uploadProcessed(outputPath);
    await report(98);

    await Video.findByIdAndUpdate(videoId, {
      status: 'completed',
      outputUrl: url,
      outputPublicId: publicId,
      renderProgress: 100,
    });

    try {
      const { redisConnection } = await import('../config/redis.js');
      const video = await Video.findById(videoId).lean();
      if (video?.userId) await redisConnection.del(`video:${videoId}:${video.userId}`);
    } catch { /* cache invalidation is best-effort */ }

    await job.updateProgress(100);
    console.log(`✅ Render job ${job.id} completed → ${url}`);
    await recordEvent({ email, type: 'export.completed', videoId, detail: { outputUrl: url, renderMs: Date.now() - startedAt, renderer: wordLevel ? 'captions' : 'srt' } });
    return { success: true, outputUrl: url };
  } catch (err) {
    console.error(`❌ Render job ${job.id} failed:`, err.message);
    await Video.findByIdAndUpdate(videoId, { status: 'failed', errorMessage: err.message, renderProgress: 0 });
    await recordEvent({ email, type: 'export.failed', videoId, detail: { error: err.message, renderMs: Date.now() - startedAt } });
    throw err;
  } finally {
    cleanup(inputPath, subPath, outputPath);
  }
};
