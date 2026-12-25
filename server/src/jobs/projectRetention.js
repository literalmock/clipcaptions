import BetaUser from '../models/BetaUser.js';
import User from '../models/User.js';
import Video from '../models/Video.js';
import { purgeVideoAssets } from '../lib/videoCleanup.js';
import { recordEvent } from '../lib/usageEvents.js';

// Deletes projects older than their account's limits.projectRetentionDays,
// with their R2 files. Accounts without that limit keep projects forever.
// Projects still being worked on (uploading, queued, processing) are left for
// the next sweep so a render in flight never loses its source.

const SWEEP_EVERY_MS = 60 * 60 * 1000; // hourly
const DAY_MS = 24 * 60 * 60 * 1000;
const BUSY = ['uploading', 'queued', 'processing'];

export const sweepExpiredProjects = async ({ now = Date.now() } = {}) => {
  let deleted = 0;
  const accounts = await BetaUser.find(
    { 'limits.projectRetentionDays': { $gt: 0 } },
    { email: 1, tier: 1, 'limits.projectRetentionDays': 1 },
  ).lean();

  for (const account of accounts) {
    const user = await User.findOne({ email: account.email }, { _id: 1 }).lean();
    if (!user) continue;
    const cutoff = new Date(now - account.limits.projectRetentionDays * DAY_MS);
    const expired = await Video.find(
      { userId: user._id, createdAt: { $lt: cutoff }, status: { $nin: BUSY } },
      { _id: 1 },
    ).lean();

    for (const { _id } of expired) {
      // Re-check while deleting: the project may have started a render since the find.
      const video = await Video.findOneAndDelete({ _id, status: { $nin: BUSY } });
      if (!video) continue;
      await purgeVideoAssets(video);
      deleted += 1;
      recordEvent({
        email: account.email, type: 'delete', plan: account.tier, videoId: video._id,
        sizeBytes: video.sizeBytes || 0, durationSec: video.durationSec ?? null,
        detail: { title: video.title, by: 'retention', retentionDays: account.limits.projectRetentionDays },
      });
    }
  }
  if (deleted) console.log(`🧹 Retention sweep deleted ${deleted} expired project${deleted === 1 ? '' : 's'}`);
  return deleted;
};

export const startProjectRetention = () => {
  const run = () => sweepExpiredProjects().catch((err) => console.error('⚠️  Retention sweep failed:', err.message));
  run();
  const timer = setInterval(run, SWEEP_EVERY_MS);
  timer.unref();
  return timer;
};
