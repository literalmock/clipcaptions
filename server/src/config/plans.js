import BetaUser from '../models/BetaUser.js';
import UsageEvent from '../models/UsageEvent.js';

// ─────────────────────────────────────────────────────────────────────────────
// Plans. The single source of truth for what each plan allows; the landing page
// (landing/src/data/site.ts) describes the same numbers.
//
// transcriptionSeconds: total transcription time the plan allows per period.
// transcriptionPeriod:  'lifetime' (never resets) or 'month' (resets 30 days after it starts).
// projectRetentionDays: projects older than this are deleted with their files
//                       (jobs/projectRetention.js). Absent or null keeps them.
// A null transcriptionSeconds means unmetered: accounts created before plans existed
// (tier beta, founder, vip) stay unmetered until an admin moves them onto a plan.
// ─────────────────────────────────────────────────────────────────────────────

const GB = 1024 * 1024 * 1024;

export const PLANS = {
  // Sized for free servers and the R2 free tier. Accounts keep the limits they
  // were created with, so changing these only affects new signups.
  free: {
    name: 'Free',
    limits: {
      transcriptionSeconds: 10 * 60,
      transcriptionPeriod: 'month',
      maxVideoDurationSec: 2 * 60,
      maxFileSizeMB: 150,
      maxStorageBytes: 1 * GB,
      maxStoredProjects: 3,
      maxVideosPerDay: 3,
      maxExportsPerDay: 3,
      projectRetentionDays: 7,
    },
  },
  editor: {
    name: 'Editor',
    limits: {
      transcriptionSeconds: 2 * 60 * 60,
      transcriptionPeriod: 'month',
      maxVideoDurationSec: 5 * 60,
      maxFileSizeMB: 500,
      maxStorageBytes: 20 * GB,
      maxStoredProjects: 200,
      maxVideosPerDay: 50,
      maxExportsPerDay: 100,
    },
  },
  creator: {
    name: 'Creator',
    limits: {
      transcriptionSeconds: 5 * 60 * 60,
      transcriptionPeriod: 'month',
      maxVideoDurationSec: 10 * 60,
      maxFileSizeMB: 1024,
      maxStorageBytes: 50 * GB,
      maxStoredProjects: 500,
      maxVideosPerDay: 100,
      maxExportsPerDay: 200,
    },
  },
};

export const PLAN_IDS = Object.keys(PLANS);

// Invite codes made before plans existed carry old tier names.
export const planForInviteTier = (tier) => {
  if (PLANS[tier]) return tier;
  if (tier === 'founder' || tier === 'vip') return 'creator';
  return 'free';
};

export const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Starts a fresh monthly transcription period when the current one has run out.
 * Mutates the document; returns true when it changed something (caller saves).
 */
export const resetTranscriptionPeriodIfNeeded = (betaUser) => {
  if (betaUser.limits?.transcriptionPeriod !== 'month') return false;
  const start = betaUser.usage?.transcriptionPeriodStart;
  if (start && Date.now() - new Date(start).getTime() < MONTH_MS) return false;
  betaUser.usage.transcriptionSecondsUsed = 0;
  betaUser.usage.transcriptionPeriodStart = new Date();
  betaUser.markModified('usage');
  return true;
};

/** Seconds of transcription left, or Infinity for unmetered accounts. */
export const transcriptionSecondsLeft = (betaUser) => {
  const allowance = betaUser.limits?.transcriptionSeconds;
  if (allowance == null) return Infinity;
  return Math.max(0, allowance - (betaUser.usage?.transcriptionSecondsUsed || 0));
};

/**
 * Moves an account onto a plan: new limits, and a fresh transcription period.
 * `by` names who did it (admin email, "cli", "plan-code") for the audit log.
 */
export const applyPlan = async (email, planId, { by = null } = {}) => {
  const plan = PLANS[planId];
  if (!plan) throw new Error(`Unknown plan "${planId}". Use one of: ${PLAN_IDS.join(', ')}`);
  const clean = email.toLowerCase().trim();
  const before = await BetaUser.findOne({ email: clean }, { tier: 1 }).lean();
  const updated = await BetaUser.findOneAndUpdate(
    { email: clean },
    {
      $set: {
        tier: planId,
        isActive: true,
        limits: plan.limits,
        'usage.transcriptionSecondsUsed': 0,
        'usage.transcriptionPeriodStart': new Date(),
      },
      $setOnInsert: { email: clean },
    },
    { upsert: true, new: true },
  );
  try {
    await UsageEvent.create({ email: clean, type: 'plan.changed', plan: planId, detail: { from: before?.tier ?? null, to: planId, by } });
  } catch (err) {
    console.error('⚠️  Failed to record plan change:', err.message);
  }
  return updated;
};

// Gives an account Free plan access if it has none yet. Safe to call repeatedly:
// an existing record (invite-based or paid) is returned untouched.
export const ensureFreeAccount = async (email) => {
  const clean = email.toLowerCase().trim();
  return BetaUser.findOneAndUpdate(
    { email: clean },
    {
      $setOnInsert: {
        email: clean,
        tier: 'free',
        isActive: true,
        limits: PLANS.free.limits,
        'usage.transcriptionSecondsUsed': 0,
        'usage.transcriptionPeriodStart': new Date(),
      },
    },
    { upsert: true, new: true },
  );
};

// Kept for callers that only need the Free numbers.
export const FREE_LIMITS = PLANS.free.limits;
