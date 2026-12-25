import mongoose from 'mongoose';

const betaUserSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      index: true,
    },
    inviteCode: {
      type: String,
    },
    // Plan id: free | editor | creator (see config/plans.js). Older accounts may
    // still carry beta, founder or vip from invite codes.
    tier: {
      type: String,
      default: 'beta',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    usage: {
      videosToday: { type: Number, default: 0 },
      exportsToday: { type: Number, default: 0 },
      totalVideos: { type: Number, default: 0 },
      totalExports: { type: Number, default: 0 },
      lastUsageReset: { type: Date, default: Date.now },
      // Transcription time used in the current period (seconds of source audio).
      transcriptionSecondsUsed: { type: Number, default: 0 },
      transcriptionPeriodStart: { type: Date, default: Date.now },
    },
    limits: {
      // null = unmetered (accounts from before plans existed).
      transcriptionSeconds: { type: Number, default: null },
      transcriptionPeriod: { type: String, enum: ['lifetime', 'month', null], default: null },
      maxVideosPerDay: { type: Number, default: 5 },
      maxExportsPerDay: { type: Number, default: 10 },
      maxVideoDurationSec: { type: Number, default: 180 }, // 3 min
      maxFileSizeMB: { type: Number, default: 250 },
      maxStoredProjects: { type: Number, default: 20 },
      maxStorageBytes: { type: Number, default: 2 * 1024 * 1024 * 1024 }, // 2GB
      // Days a project is kept before it is deleted with its files. null = forever.
      projectRetentionDays: { type: Number, default: null },
    },
    lastActiveAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

// Resets daily counters if it's a new calendar day
betaUserSchema.methods.resetDailyUsageIfNeeded = function () {
  const now = new Date();
  const lastReset = this.usage.lastUsageReset || new Date(0);

  // Check if dates are different (ignoring time)
  if (
    now.getFullYear() !== lastReset.getFullYear() ||
    now.getMonth() !== lastReset.getMonth() ||
    now.getDate() !== lastReset.getDate()
  ) {
    this.usage.videosToday = 0;
    this.usage.exportsToday = 0;
    this.usage.lastUsageReset = now;
    this.markModified('usage');
    return true; // indicates a reset occurred
  }
  return false;
};

const BetaUser = mongoose.model('BetaUser', betaUserSchema);

export default BetaUser;
