import cloudinary from '../config/cloudinary.js';
import { videoQueue, redisConnection } from '../config/redis.js';
import Video from '../models/Video.js';
import fs from 'fs';
import path from 'path';
import axios from 'axios';
import { serializeVideoForClient } from '../utils/videoUrls.js';
import {
  abortOriginalMultipartUpload,
  completeOriginalMultipartUpload,
  createOriginalMultipartUpload,
  getOriginalUploadPartUrl,
  uploadOriginalToR2,
} from '../config/r2.js';
import { incrementVideoUsage, transcriptionBlockReason } from '../middleware/betaLimits.js';
import { recordEvent } from '../lib/usageEvents.js';
import { purgeVideoAssets, projectExpiresAt } from '../lib/videoCleanup.js';
import BetaUser from '../models/BetaUser.js';
import { fromStored, regroupCaptions as regroupDocument, groupingFor, captionsToSrt } from '../../../packages/caption-engine/src/index.js';

const VALID_LANGUAGES = ['english', 'hindi', 'hinglish'];
const VALID_PROVIDERS = ['sarvam', 'groq', 'openai', 'hinglish'];
const MAX_R2_UPLOAD_PARTS = 10000;

// ── List available transcription providers ──
export const getTranscriptionProviders = (_req, res) => {
  const providers = [
    {
      id: 'sarvam',
      label: 'Engine 1(high accuracy)',
      emoji: '🇮🇳',
      hasKey: Boolean(process.env.SARVAM_API_KEY),
      languages: ['hinglish', 'hindi', 'english', 'bn', 'gu', 'kn', 'ml', 'mr', 'pa', 'ta', 'te'],
    },
    {
      id: 'groq',
      label: 'Fastest Engine (experimental)',
      emoji: '⚡',
      hasKey: Boolean(process.env.GROQ_API_KEY),
      languages: ['en', 'hi', 'hinglish', 'hindi', 'english', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'ko', 'zh'],
    },
    {
      id: 'openai',
      label: 'OpenAI Whisper (Most Accurate)',
      emoji: '🎯',
      hasKey: Boolean(process.env.OPENAI_API_KEY),
      languages: ['en', 'hi', 'hinglish', 'hindi', 'english', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'ko', 'zh'],
    },
    {
      id: 'hinglish',
      label: 'Hinglish Mode',
      emoji: '🔥',
      // Requires Groq key; Sarvam key strongly improves quality
      hasKey: Boolean(process.env.GROQ_API_KEY),
      hasBothKeys: Boolean(process.env.GROQ_API_KEY && process.env.SARVAM_API_KEY),
      languages: ['hinglish', 'hindi', 'hi', 'bn', 'gu', 'ta', 'te', 'kn', 'ml', 'mr', 'pa'],
    },
  ];
  res.json({ success: true, providers });
};

// ── Signed upload params for direct Cloudinary upload ──
export const getUploadSignature = (req, res, next) => {
  try {
    const timestamp = Math.round(Date.now() / 1000);
    const folder = 'clipcaptions/originals';
    const signature = cloudinary.utils.api_sign_request(
      { timestamp, folder },
      process.env.CLOUDINARY_API_SECRET,
    );

    res.json({
      success: true,
      timestamp,
      signature,
      folder,
      apiKey: process.env.CLOUDINARY_API_KEY,
      cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    });
  } catch (err) {
    next(err);
  }
};

// ── Direct browser-to-R2 multipart upload ─────────────
export const createR2MultipartUpload = async (req, res, next) => {
  try {
    const { fileName, mimeType, sizeBytes } = req.body || {};

    if (!fileName) {
      return res.status(400).json({ success: false, message: 'fileName is required' });
    }

    const parsedSize = parseInt(sizeBytes || '0', 10);
    if (!Number.isFinite(parsedSize) || parsedSize <= 0) {
      return res.status(400).json({ success: false, message: 'sizeBytes is required' });
    }

    const upload = await createOriginalMultipartUpload({
      originalName: fileName,
      mimeType: mimeType || 'video/mp4',
    });

    res.json({ success: true, ...upload });
  } catch (err) {
    next(err);
  }
};

export const getR2MultipartPartUrl = async (req, res, next) => {
  try {
    const { key, uploadId, partNumber } = req.body || {};
    const parsedPartNumber = Number(partNumber);

    if (!key || !uploadId || !Number.isInteger(parsedPartNumber) || parsedPartNumber < 1 || parsedPartNumber > MAX_R2_UPLOAD_PARTS) {
      return res.status(400).json({ success: false, message: 'Invalid multipart upload part request' });
    }

    const url = await getOriginalUploadPartUrl({
      key,
      uploadId,
      partNumber: parsedPartNumber,
    });

    res.json({ success: true, url });
  } catch (err) {
    next(err);
  }
};

export const completeR2MultipartUpload = async (req, res, next) => {
  try {
    const {
      key,
      uploadId,
      parts,
      title,
      language: rawLang,
      provider: rawProvider,
      sizeBytes,
    } = req.body || {};

    if (!key || !uploadId || !Array.isArray(parts) || parts.length === 0) {
      return res.status(400).json({ success: false, message: 'Missing multipart upload completion details' });
    }

    const language = VALID_LANGUAGES.includes(rawLang) ? rawLang : 'hinglish';
    const provider = VALID_PROVIDERS.includes(rawProvider) ? rawProvider : (process.env.DEFAULT_TRANSCRIBER || 'sarvam');
    const r2Result = await completeOriginalMultipartUpload({ key, uploadId, parts });

    const video = await Video.create({
      userId: req.user._id,
      title: title || 'Untitled Video',
      language,
      originalUrl: r2Result.url,
      originalPublicId: r2Result.key,
      sizeBytes: parseInt(sizeBytes || '0', 10),
      status: 'queued',
    });

    await videoQueue.add('process-video', {
      videoId: video._id.toString(),
      originalUrl: r2Result.url,
      originalPublicId: r2Result.key,
      language,
      provider,
      email: req.user.email,
    });

    await incrementVideoUsage(req.user.email);
    recordEvent({
      email: req.user.email, type: 'upload', plan: req.betaUser?.tier, videoId: video._id,
      sizeBytes: video.sizeBytes, durationSec: req.videoDurationSec ?? null, detail: { language, provider },
    });
    res.status(201).json({ success: true, video: serializeVideoForClient(req, video) });
  } catch (err) {
    next(err);
  }
};

export const abortR2MultipartUpload = async (req, res, next) => {
  try {
    const { key, uploadId } = req.body || {};
    await abortOriginalMultipartUpload({ key, uploadId });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
};

// ── Register video after direct Cloudinary upload ─────
export const registerVideo = async (req, res, next) => {
  try {
    const { cloudinaryUrl, cloudinaryPublicId, title, language: rawLang, provider: rawProvider } = req.body;

    if (!cloudinaryUrl || !cloudinaryPublicId) {
      return res.status(400).json({ success: false, message: 'Missing Cloudinary upload details' });
    }

    const language = VALID_LANGUAGES.includes(rawLang) ? rawLang : 'hinglish';
    const provider = VALID_PROVIDERS.includes(rawProvider) ? rawProvider : (process.env.DEFAULT_TRANSCRIBER || 'sarvam');

    const video = await Video.create({
      userId: req.user._id,
      title: title || 'Untitled Video',
      language,
      originalUrl: cloudinaryUrl,
      originalPublicId: cloudinaryPublicId,
      sizeBytes: parseInt(req.body.sizeBytes || '0', 10),
      status: 'queued',
    });

    await videoQueue.add('process-video', {
      videoId: video._id.toString(),
      originalUrl: cloudinaryUrl,
      originalPublicId: cloudinaryPublicId,
      language,
      provider,
      email: req.user.email,
    });

    await incrementVideoUsage(req.user.email);
    recordEvent({
      email: req.user.email, type: 'upload', plan: req.betaUser?.tier, videoId: video._id,
      sizeBytes: video.sizeBytes, durationSec: req.videoDurationSec ?? null, detail: { language, provider },
    });
    res.status(201).json({ success: true, video: serializeVideoForClient(req, video) });
  } catch (err) {
    next(err);
  }
};

// ── Upload video to local storage ──
export const uploadLocalVideo = async (req, res, next) => {
  try {
    const { title, language: rawLang, provider: rawProvider } = req.body;
    const uploadedFile = req.file;

    if (!uploadedFile) {
      return res.status(400).json({ success: false, message: 'Video file is required' });
    }

    const language = VALID_LANGUAGES.includes(rawLang) ? rawLang : 'hinglish';
    const provider = VALID_PROVIDERS.includes(rawProvider) ? rawProvider : (process.env.DEFAULT_TRANSCRIBER || 'sarvam');

    // 1. Upload the local file to R2
    console.log(`📦 uploadLocalVideo: Moving large file to Cloudflare R2: ${uploadedFile.originalname} (${uploadedFile.size} bytes)`);
    const r2Result = await uploadOriginalToR2({
      filePath: uploadedFile.path,
      originalName: uploadedFile.originalname,
      mimeType: uploadedFile.mimetype,
    });

    // 2. Register the video with the R2 URL
    const video = await Video.create({
      userId: req.user._id,
      title: title || uploadedFile.originalname || 'Untitled Video',
      language,
      originalUrl: r2Result.url,
      originalPublicId: r2Result.key, // Store R2 key for potential deletion later
      sizeBytes: uploadedFile.size || 0,
      status: 'queued',
    });

    // 3. Queue the job
    await videoQueue.add('process-video', {
      videoId: video._id.toString(),
      originalUrl: r2Result.url,
      originalPublicId: r2Result.key,
      language,
      provider,
      email: req.user.email,
    });

    // 4. Delete the local temporary file
    try {
      fs.unlinkSync(uploadedFile.path);
      console.log(`✅ uploadLocalVideo: Local temp file deleted: ${uploadedFile.path}`);
    } catch (err) {
      console.warn(`⚠️ uploadLocalVideo: Failed to delete local temp file: ${err.message}`);
    }

    await incrementVideoUsage(req.user.email);
    recordEvent({
      email: req.user.email, type: 'upload', plan: req.betaUser?.tier, videoId: video._id,
      sizeBytes: video.sizeBytes, durationSec: req.videoDurationSec ?? null, detail: { language, provider },
    });
    res.status(201).json({ success: true, video: serializeVideoForClient(req, video) });
  } catch (err) {
    next(err);
  }
};

// ── List User Videos (paginated) ──────────────────────
export const listVideos = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(50, parseInt(req.query.limit) || 20);
    const skip = (page - 1) * limit;

    const [videos, total, account] = await Promise.all([
      Video.find({ userId: req.user._id })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Video.countDocuments({ userId: req.user._id }),
      BetaUser.findOne({ email: req.user.email }, { 'limits.projectRetentionDays': 1 }).lean(),
    ]);
    const retentionDays = account?.limits?.projectRetentionDays;

    res.json({
      success: true,
      videos: videos.map((video) => ({
        ...serializeVideoForClient(req, video),
        expiresAt: projectExpiresAt(video.createdAt, retentionDays),
      })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (err) {
    next(err);
  }
};

// ── Get Video Status (Redis-cached) ───────────────────
export const getVideoStatus = async (req, res, next) => {
  try {
    const cacheKey = `video:${req.params.id}:${req.user._id}`;
    const cached = await redisConnection.get(cacheKey);

    if (cached) {
      const video = JSON.parse(cached);
      if (video.status === 'completed' || video.status === 'failed') {
        return res.json({ success: true, video: serializeVideoForClient(req, video) });
      }
    }

    const video = await Video.findOne({
      _id: req.params.id,
      userId: req.user._id,
    }).lean();

    if (!video) {
      return res.status(404).json({ success: false, message: 'Video not found' });
    }

    if ((video.status === 'completed' && video.outputUrl) || video.status === 'failed') {
      await redisConnection.set(cacheKey, JSON.stringify(video), 'EX', 300);
    }

    res.json({ success: true, video: serializeVideoForClient(req, video) });
  } catch (err) {
    next(err);
  }
};

// ── Stream preview/original video via API (restored same-origin playback) ──
export const streamVideoSource = async (req, res, next) => {
  try {
    const video = await Video.findById(req.params.id).lean();

    if (!video) {
      return res.status(404).json({ success: false, message: 'Video not found' });
    }

    const variant = req.query.variant === 'preview' ? 'preview' : 'original';
    const sourceUrl = variant === 'preview' ? (video?.previewUrl || video?.originalUrl) : video?.originalUrl;

    if (!sourceUrl) {
      return res.status(404).json({ success: false, message: 'Video source not found' });
    }

    if (sourceUrl.startsWith('http')) {
      const upstream = await axios.get(sourceUrl, {
        responseType: 'stream',
        headers: req.headers.range ? { Range: req.headers.range } : {},
        validateStatus: () => true,
      });

      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
      res.setHeader('Access-Control-Allow-Credentials', 'true');

      const passthroughHeaders = [
        'content-type',
        'content-length',
        'content-range',
        'accept-ranges',
        'cache-control',
        'etag',
        'last-modified',
      ];

      res.status(upstream.status);
      passthroughHeaders.forEach((name) => {
        const value = upstream.headers[name];
        if (value) res.setHeader(name, value);
      });

      upstream.data.pipe(res);
      return;
    }

    const fullPath = path.resolve(sourceUrl);
    if (fs.existsSync(fullPath)) {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      return res.sendFile(fullPath);
    }

    return res.status(404).json({ success: false, message: 'Video source not found' });
  } catch (err) {
    next(err);
  }
};

// ── Re-run transcription on an existing video ─────────
export const retranscribeVideo = async (req, res, next) => {
  try {
    const video = await Video.findOne({ _id: req.params.id, userId: req.user._id });
    if (!video) {
      return res.status(404).json({ success: false, message: 'Video not found' });
    }

    // Re-transcribing runs the engine again, so it counts against the plan too.
    const blocked = transcriptionBlockReason(req.betaUser, video.durationSec ?? null);
    if (blocked) {
      recordEvent({ email: req.user.email, type: 'limit.blocked', plan: req.betaUser?.tier, videoId: video._id, durationSec: video.durationSec ?? null, detail: { limit: 'transcription', reason: blocked, on: 'retranscribe' } });
      return res.status(403).json({ success: false, code: 'PLAN_LIMIT', message: blocked });
    }

    const { language, provider: rawProvider } = req.body || {};
    const chosenLanguage = VALID_LANGUAGES.includes(language)
      ? language
      : video.language || 'hinglish';
    const chosenProvider = VALID_PROVIDERS.includes(rawProvider)
      ? rawProvider
      : (process.env.DEFAULT_RETRANSCRIBER || process.env.DEFAULT_TRANSCRIBER || 'sarvam');

    const cacheKey = `video:${video._id}:${req.user._id}`;
    await redisConnection.del(cacheKey);

    await video.updateOne({
      status: 'queued',
      subtitleSrt: '',
      transcription: '',
      language: chosenLanguage,
      errorMessage: null,
      failureCount: 0,
    });

    await videoQueue.add('process-video', {
      email: req.user.email,
      videoId: video._id.toString(),
      originalUrl: video.originalUrl,
      originalPublicId: video.originalPublicId,
      language: chosenLanguage,
      provider: chosenProvider,
      // Reuse cached audio/preview for faster re-transcription
      audioUrl: video.audioUrl || null,
      audioPublicId: video.audioPublicId || null,
      previewUrl: video.previewUrl || null,
      previewPublicId: video.previewPublicId || null,
    });

    recordEvent({
      email: req.user.email, type: 'retranscribe', plan: req.betaUser?.tier, videoId: video._id,
      durationSec: video.durationSec ?? null, detail: { language: chosenLanguage, provider: chosenProvider },
    });

    res.json({
      success: true,
      message: `Re-transcription queued (provider: ${chosenProvider}, language: ${chosenLanguage})`,
    });
  } catch (err) {
    next(err);
  }
};

// ── Re-group captions without re-transcribing ──────────
// Loads the project the way the editor does (fromStored), regroups its
// words for the project's template, and saves the new captions back.

export const regroupCaptions = async (req, res, next) => {
  try {
    const video = await Video.findOne({ _id: req.params.id, userId: req.user._id });
    if (!video) return res.status(404).json({ success: false, message: 'Video not found' });

    const { captions, style, source } = fromStored(video);
    if (source !== 'captions') {
      return res.status(400).json({ success: false, message: 'No word-level data. Re-transcribe this video first.' });
    }
    const wordCount = captions.reduce((n, c) => n + (c.words?.length || 0), 0);
    if (!wordCount) {
      return res.status(400).json({ success: false, message: 'Existing captions have no word-level timestamps to regroup.' });
    }

    // The template's grouping is the default; explicit options win.
    const newCaptions = regroupDocument(captions, { ...groupingFor(style), ...(req.body?.options || {}) });
    const newSrt = captionsToSrt(newCaptions);

    await redisConnection.del(`video:${video._id}:${req.user._id}`);
    await video.updateOne({ captionsJson: newCaptions, subtitleSrt: newSrt });

    console.log(`[REGROUP] ${req.params.id}: ${wordCount} words → ${newCaptions.length} captions`);
    // blockCount is the response's existing name; clients read it.
    res.json({ success: true, blockCount: newCaptions.length, captions: newCaptions });
  } catch (err) {
    next(err);
  }
};

// ── Waveform peaks ────────────────────────────────────────────────────────
export const getWaveform = async (req, res, next) => {
  try {
    const video = await Video.findOne({ _id: req.params.id, userId: req.user._id })
      .select('waveformPeaks')
      .lean();
    if (!video) return res.status(404).json({ success: false, message: 'Video not found' });
    res.json({ success: true, peaks: video.waveformPeaks || [] });
  } catch (err) {
    next(err);
  }
};

// ── Delete Video ──────────────────────────────────────
export const deleteVideo = async (req, res, next) => {
  try {
    const video = await Video.findOneAndDelete({
      _id: req.params.id,
      userId: req.user._id,
    });

    if (!video) {
      return res.status(404).json({ success: false, message: 'Video not found' });
    }

    recordEvent({
      email: req.user.email, type: 'delete', videoId: video._id,
      sizeBytes: video.sizeBytes || 0, durationSec: video.durationSec ?? null, detail: { title: video.title },
    });

    await purgeVideoAssets(video);

    res.json({ success: true, message: 'Video deleted along with cloud assets' });
  } catch (err) {
    next(err);
  }
};
