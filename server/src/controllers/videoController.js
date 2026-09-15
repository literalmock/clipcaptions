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
import { incrementVideoUsage } from '../middleware/betaLimits.js';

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
      label: 'Fastest Engine (beta testing)',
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
    });

    await incrementVideoUsage(req.user.email);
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
    });

    await incrementVideoUsage(req.user.email);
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
    });

    // 4. Delete the local temporary file
    try {
      fs.unlinkSync(uploadedFile.path);
      console.log(`✅ uploadLocalVideo: Local temp file deleted: ${uploadedFile.path}`);
    } catch (err) {
      console.warn(`⚠️ uploadLocalVideo: Failed to delete local temp file: ${err.message}`);
    }

    await incrementVideoUsage(req.user.email);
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

    const [videos, total] = await Promise.all([
      Video.find({ userId: req.user._id })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Video.countDocuments({ userId: req.user._id }),
    ]);

    res.json({
      success: true,
      videos: videos.map((video) => serializeVideoForClient(req, video)),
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

    res.json({
      success: true,
      message: `Re-transcription queued (provider: ${chosenProvider}, language: ${chosenLanguage})`,
    });
  } catch (err) {
    next(err);
  }
};

// ── Re-group captions without re-transcribing ──────────
// Pulls stored word timestamps from captionsJson, runs them through
// the smart grouper, and saves the new blocks back.

const _MAX_W = 6, _MIN_W = 2, _MAX_DUR = 3.5, _MAX_CH = 42, _PAUSE = 0.35, _SOFT = 0.15;

const _NO_BREAK = new Set([
  'a', 'an', 'the', 'this', 'that', 'these', 'those', 'my', 'your', 'his', 'her', 'its', 'our', 'their',
  'to', 'for', 'in', 'on', 'at', 'by', 'of', 'with', 'from', 'into', 'onto', 'upon', 'about', 'between',
  'through', 'during', 'before', 'after', 'above', 'below',
  'and', 'but', 'or', 'nor', 'so', 'yet',
  'am', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did',
  'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'must',
  'ka', 'ki', 'ke', 'ko', 'se', 'me', 'ne', 'pe', 'hai', 'hain', 'tha', 'thi', 'the',
  'ye', 'wo', 'jo', 'kya', 'kab', 'kaise', 'aur', 'ya', 'par', 'lekin', 'magar',
  'ek', 'nahi', 'na', 'mat', 'toh', 'bhi', 'hi', 'sirf',
]);

const _regroup = (words) => {
  if (!words || !words.length) return [];
  const SE = /[.!?।॥]+$/;
  const CB = /[,;:—–]+$/;
  const blocks = [];
  let g = [], gc = 0;
  const flush = () => {
    if (!g.length) return;
    blocks.push({
      id: `block_${blocks.length}`, start: g[0].start, end: g[g.length - 1].end,
      text: g.map(w => w.word).join(' ').trim(), words: g.map((w, i) => ({ ...w, index: i }))
    });
    g = []; gc = 0;
  };
  for (let i = 0; i < words.length; i++) {
    const wt = String(words[i].word || '').trim();
    if (!wt) continue;
    const n = { word: wt, start: Number(words[i].start) || 0, end: Number(words[i].end) || 0 };
    g.push(n); gc += wt.length + 1;
    const nx = words[i + 1];
    const gap = nx ? Math.max(0, nx.start - n.end) : 999;
    const dur = n.end - g[0].start;
    const wl = wt.toLowerCase().replace(/[.,!?;:।॥—–]+$/, '');
    if (g.length >= _MAX_W || dur >= _MAX_DUR || gc >= _MAX_CH) { flush(); continue; }
    if (g.length < _MIN_W || _NO_BREAK.has(wl)) continue;
    if (SE.test(wt)) { flush(); continue; }
    if (gap >= _PAUSE) { flush(); continue; }
    if (CB.test(wt) && g.length >= 3) { flush(); continue; }
    if (g.length >= 4 && gap >= _SOFT) { flush(); continue; }
  }
  flush();
  const merged = [];
  for (const b of blocks) {
    const prev = merged[merged.length - 1];
    if (b.words.length === 1 && prev && prev.words.length < _MAX_W && (b.end - prev.start) < _MAX_DUR) {
      prev.words.push({ ...b.words[0], index: prev.words.length });
      prev.text = prev.words.map(w => w.word).join(' ');
      prev.end = b.end;
    } else { merged.push({ ...b }); }
  }
  return merged;
};

const _toSrt = (caps) => {
  const t = s => `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')},${String(Math.round((s % 1) * 1000)).padStart(3, '0')}`;
  return caps.map((c, i) => `${i + 1}\n${t(c.start)} --> ${t(c.end)}\n${c.text}`).join('\n\n');
};

export const regroupCaptions = async (req, res, next) => {
  try {
    const video = await Video.findOne({ _id: req.params.id, userId: req.user._id });
    if (!video) return res.status(404).json({ success: false, message: 'Video not found' });

    const existingBlocks = video.captionsJson;
    if (!Array.isArray(existingBlocks) || !existingBlocks.length) {
      return res.status(400).json({ success: false, message: 'No word-level data. Re-transcribe this video first.' });
    }

    const allWords = [];
    for (const block of existingBlocks) {
      if (Array.isArray(block.words)) allWords.push(...block.words);
    }
    if (!allWords.length) {
      return res.status(400).json({ success: false, message: 'Existing captions have no word-level timestamps to regroup.' });
    }

    allWords.sort((a, b) => a.start - b.start);
    const newBlocks = _regroup(allWords);
    const newSrt = _toSrt(newBlocks);

    await redisConnection.del(`video:${video._id}:${req.user._id}`);
    await video.updateOne({ captionsJson: newBlocks, subtitleSrt: newSrt });

    console.log(`[REGROUP] ${req.params.id}: ${allWords.length} words → ${newBlocks.length} blocks`);
    res.json({ success: true, blockCount: newBlocks.length, captions: newBlocks });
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

    // Clean up local temp files if they still exist (legacy)
    if (video.originalUrl && fs.existsSync(video.originalUrl)) {
      try { fs.unlinkSync(video.originalUrl); } catch { /* best-effort */ }
    }

    // Clean up all cloud assets physically residing in Cloudflare R2
    const keysToPurge = [
      video.originalPublicId,
      video.outputPublicId,
      video.audioPublicId,
      video.previewPublicId,
    ].filter(Boolean);

    for (const key of keysToPurge) {
      try {
        const { deleteFromR2 } = await import('../config/r2.js');
        await deleteFromR2(key);
        console.log(`🗑️ Deleted asset from R2: ${key}`);
      } catch (err) {
        console.warn(`⚠️ Failed to delete R2 asset ${key}:`, err.message);
      }
    }

    // Clean up cache
    await redisConnection.del(`video:${video._id}:${req.user._id}`);

    res.json({ success: true, message: 'Video deleted along with cloud assets' });
  } catch (err) {
    next(err);
  }
};
