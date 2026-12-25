import BetaUser from '../models/BetaUser.js';
import {
  PLANS,
  ensureFreeAccount,
  resetTranscriptionPeriodIfNeeded,
  transcriptionSecondsLeft,
} from '../config/plans.js';
import { recordEvent } from '../lib/usageEvents.js';

const blocked = (req, limit, reason) =>
  recordEvent({ email: req.user?.email, type: 'limit.blocked', plan: req.betaUser?.tier, detail: { limit, reason, on: `${req.method} ${req.baseUrl}${req.path}` } });

const planName = (betaUser) => PLANS[betaUser.tier]?.name || 'current';

/** 65 → "1 min 5 sec", 7200 → "2 hr" */
export const formatSeconds = (total) => {
  const s = Math.max(0, Math.round(total));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h && `${h} hr`, m && `${m} min`, (!h && sec) && `${sec} sec`].filter(Boolean).join(' ') || '0 sec';
};

/**
 * Middleware: load the signed-in account's plan record (creating a Free one if
 * it has none) and roll over daily counters and monthly transcription periods.
 * Requires protect to run first: only the session decides who the user is.
 */
export const requireBetaAccess = async (req, res, next) => {
  try {
    const email = req.user?.email?.toLowerCase()?.trim();

    if (!email) {
      return res.status(401).json({ success: false, message: 'Please sign in to continue.' });
    }

    // Signup is open: an account without a record starts on the Free plan.
    let betaUser = await BetaUser.findOne({ email });
    if (!betaUser) betaUser = await ensureFreeAccount(email);

    if (!betaUser.isActive) {
      return res.status(403).json({ success: false, message: 'Your account has been suspended. Contact hello@clipcaptions.video for help.' });
    }

    betaUser.resetDailyUsageIfNeeded();
    resetTranscriptionPeriodIfNeeded(betaUser);
    betaUser.lastActiveAt = new Date();
    await betaUser.save();

    req.betaUser = betaUser;
    next();
  } catch (err) {
    console.error('requireBetaAccess error:', err);
    res.status(500).json({ success: false, message: 'Error checking your plan' });
  }
};

/**
 * Checks one video against the plan: its length, and the transcription time left.
 * Returns an error message, or null when the video is allowed.
 * durationSec may be unknown (null); the worker measures it and enforces again.
 */
export const transcriptionBlockReason = (betaUser, durationSec) => {
  const { limits } = betaUser;
  const name = planName(betaUser);
  const left = transcriptionSecondsLeft(betaUser);
  const upsell = betaUser.tier === 'free' ? ' Editor and Creator plans with more time are coming soon.' : '';

  if (Number.isFinite(durationSec) && limits.maxVideoDurationSec && durationSec > limits.maxVideoDurationSec + 1) {
    return `Videos on the ${name} plan can be up to ${formatSeconds(limits.maxVideoDurationSec)} long. This one is ${formatSeconds(durationSec)}.`;
  }
  if (left <= 0) {
    return `You have used all the transcription time on the ${name} plan.${upsell}`;
  }
  if (Number.isFinite(durationSec) && durationSec > left + 1) {
    return `This video needs ${formatSeconds(durationSec)} of transcription and you have ${formatSeconds(left)} left on the ${name} plan.${upsell}`;
  }
  return null;
};

/**
 * Middleware: refuse an upload before any bytes move when it is too long for the
 * plan or would go over the transcription time left. The browser sends the
 * video's length as durationSec (body or query) or the x-video-duration header.
 * Requires requireBetaAccess to run first.
 */
export const checkTranscriptionAllowance = (req, res, next) => {
  const raw = req.body?.durationSec ?? req.query?.durationSec ?? req.headers['x-video-duration'];
  const durationSec = raw == null || raw === '' ? null : Number(raw);
  const reason = transcriptionBlockReason(req.betaUser, Number.isFinite(durationSec) ? durationSec : null);
  if (reason) {
    blocked(req, 'transcription', reason);
    return res.status(403).json({ success: false, code: 'PLAN_LIMIT', message: reason });
  }
  req.videoDurationSec = Number.isFinite(durationSec) ? durationSec : null;
  next();
};

/**
 * Middleware: Check if the user has reached their daily video upload limit
 * Requires requireBetaAccess to run first
 */
export const checkVideoLimit = (req, res, next) => {
  const { usage, limits } = req.betaUser;

  if (usage.videosToday >= limits.maxVideosPerDay) {
    blocked(req, 'uploads_per_day', `${usage.videosToday}/${limits.maxVideosPerDay}`);
    return res.status(429).json({
      success: false,
      message: `Daily video limit reached (${limits.maxVideosPerDay}/${limits.maxVideosPerDay}). Please try again tomorrow.`,
    });
  }

  next();
};

/**
 * Middleware: Check if the user has reached their daily export limit
 * Requires requireBetaAccess to run first
 */
export const checkExportLimit = (req, res, next) => {
  const { usage, limits } = req.betaUser;

  if (usage.exportsToday >= limits.maxExportsPerDay) {
    blocked(req, 'exports_per_day', `${usage.exportsToday}/${limits.maxExportsPerDay}`);
    return res.status(429).json({
      success: false,
      message: `Daily export limit reached (${limits.maxExportsPerDay}/${limits.maxExportsPerDay}). Please try again tomorrow.`,
    });
  }

  next();
};

/**
 * Middleware: refuse a new project when the account already holds as many as
 * its plan allows. Requires requireBetaAccess to run first.
 */
export const checkProjectLimit = async (req, res, next) => {
  try {
    const max = req.betaUser.limits?.maxStoredProjects;
    if (!max) return next();
    const Video = (await import('../models/Video.js')).default;
    const count = await Video.countDocuments({ userId: req.user._id });
    if (count >= max) {
      blocked(req, 'stored_projects', `${count}/${max}`);
      return res.status(403).json({
        success: false,
        code: 'PLAN_LIMIT',
        message: `The ${planName(req.betaUser)} plan keeps up to ${max} project${max === 1 ? '' : 's'}. Delete one to upload another.`,
      });
    }
    next();
  } catch (err) {
    console.error('checkProjectLimit error:', err);
    res.status(500).json({ success: false, message: 'Error checking project limits' });
  }
};

/**
 * Middleware: Check if the uploaded file exceeds the user's tier limit.
 * The size comes from the upload request (sizeBytes) or its headers.
 * Requires requireBetaAccess to run first
 */
export const checkFileSize = (req, res, next) => {
  const fileBytes = parseInt(req.body?.sizeBytes || req.query?.sizeBytes || req.headers['x-file-size'] || req.headers['content-length'] || '0', 10);
  const maxBytes = req.betaUser.limits.maxFileSizeMB * 1024 * 1024;

  if (req.betaUser.limits.maxFileSizeMB && fileBytes > maxBytes) {
    blocked(req, 'file_size', `${fileBytes}/${maxBytes} bytes`);
    return res.status(413).json({
      success: false,
      message: `File too large. Your plan allows up to ${req.betaUser.limits.maxFileSizeMB} MB.`,
    });
  }

  next();
};

/**
 * Helper: Increment video usage asynchronously
 */
export const incrementVideoUsage = async (email) => {
  if (!email) return;
  try {
    await BetaUser.updateOne(
      { email: email.toLowerCase().trim() },
      { $inc: { 'usage.videosToday': 1, 'usage.totalVideos': 1 } }
    );
  } catch (err) {
    console.error('Failed to increment video usage:', err);
  }
};

/**
 * Helper: Increment export usage asynchronously
 */
export const incrementExportUsage = async (email) => {
  if (!email) return;
  try {
    await BetaUser.updateOne(
      { email: email.toLowerCase().trim() },
      { $inc: { 'usage.exportsToday': 1, 'usage.totalExports': 1 } }
    );
  } catch (err) {
    console.error('Failed to increment export usage:', err);
  }
};

/**
 * Middleware: Check if the user has reached their maximum storage capacity (e.g. 2GB)
 * Requires requireBetaAccess to run first
 */
export const checkStorageLimit = async (req, res, next) => {
  try {
    const Video = (await import('../models/Video.js')).default;
    
    // Natively aggregate the bytes of all stored videos
    const storageQuery = await Video.aggregate([
      { $match: { userId: req.user._id } },
      { $group: { _id: null, total: { $sum: "$sizeBytes" } } }
    ]);
    const usedBytes = storageQuery[0]?.total || 0;
    
    // File size can arrive from multi-part size estimate or direct headers 
    const fileBytes = parseInt(req.headers['content-length'] || req.headers['x-file-size'] || req.body.sizeBytes || req.query.sizeBytes || '0', 10);
    const maxBytes = req.betaUser.limits.maxStorageBytes || (2 * 1024 * 1024 * 1024);

    if (usedBytes + fileBytes > maxBytes) {
      blocked(req, 'storage', `${usedBytes + fileBytes}/${maxBytes} bytes`);
      const gbs = Math.round(maxBytes / (1024 * 1024 * 1024)) || (maxBytes / (1024 * 1024)).toFixed(1).replace('.0', '');
      return res.status(413).json({
        success: false,
        message: `Storage capacity exceeded. You have reached your ${gbs}GB limit. Delete old videos to free up space.`,
      });
    }

    next();
  } catch (err) {
    console.error('checkStorageLimit error:', err);
    res.status(500).json({ success: false, message: 'Error checking storage limits' });
  }
};
