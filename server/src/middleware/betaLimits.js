import BetaUser from '../models/BetaUser.js';

/**
 * Middleware: Verify the user has active beta access
 * Looks for 'x-user-email' header (set by frontend).
 */
export const requireBetaAccess = async (req, res, next) => {
  try {
    const email = (req.user?.email || req.headers['x-user-email'])?.toLowerCase()?.trim();

    if (!email) {
      return res.status(401).json({ success: false, message: 'Email missing. Ensure user is authenticated.' });
    }

    const betaUser = await BetaUser.findOne({ email });

    if (!betaUser) {
      return res.status(403).json({ success: false, message: 'Beta access required. Please join the waitlist.' });
    }

    if (!betaUser.isActive) {
      return res.status(403).json({ success: false, message: 'Your beta access has been suspended.' });
    }

    // Reset daily counters if needed
    if (betaUser.resetDailyUsageIfNeeded()) {
      await betaUser.save();
    }

    // Update last active
    betaUser.lastActiveAt = new Date();
    await betaUser.save();

    // Attach to request
    req.betaUser = betaUser;
    next();
  } catch (err) {
    console.error('requireBetaAccess error:', err);
    res.status(500).json({ success: false, message: 'Error verifying beta access' });
  }
};

/**
 * Middleware: Check if the user has reached their daily video upload limit
 * Requires requireBetaAccess to run first
 */
export const checkVideoLimit = (req, res, next) => {
  const { usage, limits } = req.betaUser;

  if (usage.videosToday >= limits.maxVideosPerDay) {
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
    return res.status(429).json({
      success: false,
      message: `Daily export limit reached (${limits.maxExportsPerDay}/${limits.maxExportsPerDay}). Please try again tomorrow.`,
    });
  }

  next();
};

/**
 * Middleware: Check if the uploaded file exceeds the user's tier limit
 * Requires requireBetaAccess to run first
 */
export const checkFileSize = (req, res, next) => {
  const fileBytes = parseInt(req.headers['content-length'] || req.headers['x-file-size'] || '0', 10);
  const maxBytes = req.betaUser.limits.maxFileSizeMB * 1024 * 1024;

  if (fileBytes > maxBytes) {
    return res.status(413).json({
      success: false,
      message: `File too large. Your tier allows up to ${req.betaUser.limits.maxFileSizeMB} MB.`,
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
    const mongoose = (await import('mongoose')).default;
    const Video = mongoose.model('Video');
    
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
