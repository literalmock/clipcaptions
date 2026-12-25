import Video from '../models/Video.js';
import { fromStored } from '../../../packages/caption-engine/src/index.js';
import { videoQueue, redisConnection } from '../config/redis.js';
import { serializeVideoForClient } from '../utils/videoUrls.js';
import { incrementExportUsage } from '../middleware/betaLimits.js';
import { recordEvent } from '../lib/usageEvents.js';

// ── Helpers ───────────────────────────────────────────

const formatSrtTime = (seconds) => {
  const safe = Math.max(0, Number(seconds) || 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe % 1) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
};

const cleanSubtitleText = (value) =>
  String(value || '')
    .replace(/\r?\n+/g, ' ')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

const jsonToSrt = (subtitles) =>
  subtitles
    .map((item, index) => {
      const text = cleanSubtitleText(item.text);
      return `${index + 1}\n${formatSrtTime(item.start)} --> ${formatSrtTime(item.end)}\n${text}`;
    })
    .join('\n\n');

const subtitlesToTranscript = (subtitles) =>
  subtitles
    .map((s) => cleanSubtitleText(s.text))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

// ── Save Subtitles (instant — no FFmpeg re-render) ────
export const saveSubtitles = async (req, res, next) => {
  const { videoId, subtitles, ass, srt, captionStyle } = req.body;

  try {
    const video = await Video.findOne({ _id: videoId, userId: req.user._id });
    if (!video) {
      return res.status(404).json({ success: false, message: 'Video not found' });
    }

    video.subtitleSrt = srt || jsonToSrt(subtitles);
    video.subtitleAss = ass || null;
    video.captionsJson = subtitles || null;
    if (captionStyle !== undefined) video.captionStyle = captionStyle || null;
    video.transcription = subtitlesToTranscript(subtitles);

    video.markModified('captionsJson');
    video.markModified('captionStyle');
    video.markModified('transcriptionQuality');

    await video.save();

    const cacheKey = `video:${video._id}:${req.user._id}`;
    await redisConnection.del(cacheKey);

    res.json({ success: true, video: serializeVideoForClient(req, video) });
  } catch (err) {
    next(err);
  }
};

// ── Render Video (queues FFmpeg burn via BullMQ worker) ──
export const renderVideo = async (req, res, next) => {
  const { videoId } = req.body;

  try {
    const video = await Video.findOne({ _id: videoId, userId: req.user._id });
    if (!video) {
      return res.status(404).json({ success: false, message: 'Video not found' });
    }

    if (!video.subtitleSrt && !video.subtitleAss) {
      return res.status(400).json({
        success: false,
        message: 'Save subtitles before rendering',
      });
    }

    // Exporting twice renders the same video twice and the second result simply
    // overwrites the first, so a click while one is in flight is a no-op.
    const inFlight = await videoQueue.getJobs(['waiting', 'active', 'delayed']);
    const already = inFlight.find((job) => job?.data?.videoId === String(video._id));
    if (already) {
      return res.json({
        success: true,
        alreadyRendering: true,
        video: serializeVideoForClient(req, video),
      });
    }

    video.status = 'processing';
    video.renderProgress = 0;
    video.errorMessage = null;
    video.outputUrl = null;
    video.outputPublicId = null;
    await video.save();

    const cacheKey = `video:${video._id}:${req.user._id}`;
    await redisConnection.del(cacheKey);

    // Read the project the way the editor does, so a legacy project exported
    // without being opened renders with the repaired style its preview shows.
    const { captions, style, source } = fromStored(video);
    await videoQueue.add('render-subtitles', {
      videoId: video._id.toString(),
      originalUrl: video.originalUrl,
      ass: video.subtitleAss || null,
      srt: video.subtitleSrt,
      captionsJson: source === 'captions' ? captions : null,
      captionStyle: style,
      email: req.user.email,
    });

    await incrementExportUsage(req.user.email);
    recordEvent({ email: req.user.email, type: 'export.requested', plan: req.betaUser?.tier, videoId: video._id, durationSec: video.durationSec ?? null });
    res.json({ success: true, video: serializeVideoForClient(req, video) });
  } catch (err) {
    next(err);
  }
};
