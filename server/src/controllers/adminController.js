// Admin dashboard API. Every handler runs behind requireAdmin (routes/admin.js).
//
// Accounts live in three places, joined by email:
//   betausers  plan, limits, usage counters          (BetaUser)
//   users      name, and the _id that Video.userId uses (User)
//   user       Better Auth: role, banned, sign-in data (raw collection)

import mongoose from 'mongoose';
import BetaUser from '../models/BetaUser.js';
import User from '../models/User.js';
import Video from '../models/Video.js';
import Feedback from '../models/Feedback.js';
import UsageEvent from '../models/UsageEvent.js';
import { PLANS, PLAN_IDS, applyPlan, transcriptionSecondsLeft, resetTranscriptionPeriodIfNeeded } from '../config/plans.js';

const TZ = 'Asia/Kolkata';
const DAY_MS = 24 * 60 * 60 * 1000;
const authUsers = () => mongoose.connection.db.collection('user');
const clean = (email) => String(email || '').toLowerCase().trim();
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The stored daily counters only reset when the user next makes a request, so a
// user last seen yesterday still carries yesterday's numbers. Report today's truth.
const isToday = (d) => d && new Date(d).toDateString() === new Date().toDateString();
const todayUsage = (u) => ({
  videosToday: isToday(u.usage?.lastUsageReset) ? u.usage?.videosToday || 0 : 0,
  exportsToday: isToday(u.usage?.lastUsageReset) ? u.usage?.exportsToday || 0 : 0,
});

const storageByEmail = async (emails) => {
  const users = await User.find({ email: { $in: emails } }, { email: 1, name: 1 }).lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  const rows = await Video.aggregate([
    { $match: { userId: { $in: users.map((u) => u._id) } } },
    { $group: { _id: '$userId', bytes: { $sum: '$sizeBytes' }, videos: { $sum: 1 } } },
  ]);
  const out = new Map(users.map((u) => [u.email, { name: u.name, userId: u._id, bytes: 0, videos: 0 }]));
  for (const r of rows) {
    const u = byId.get(String(r._id));
    if (u) Object.assign(out.get(u.email), { bytes: r.bytes, videos: r.videos });
  }
  return out;
};

const authByEmail = async (emails) => {
  const rows = await authUsers()
    .find({ email: { $in: emails } }, { projection: { email: 1, role: 1, banned: 1, emailVerified: 1, createdAt: 1 } })
    .toArray();
  return new Map(rows.map((r) => [r.email, r]));
};

const summarize = (b, storage, authRow) => {
  const left = transcriptionSecondsLeft(b);
  const allowance = b.limits?.transcriptionSeconds ?? null;
  const used = b.usage?.transcriptionSecondsUsed || 0;
  return {
    email: b.email,
    name: storage?.name || null,
    plan: b.tier,
    planName: PLANS[b.tier]?.name || b.tier,
    isActive: b.isActive,
    role: authRow?.role || 'user',
    banned: Boolean(authRow?.banned),
    createdAt: b.createdAt,
    lastActiveAt: b.lastActiveAt,
    limits: b.limits,
    usage: { ...todayUsage(b), totalVideos: b.usage?.totalVideos || 0, totalExports: b.usage?.totalExports || 0 },
    transcription: {
      usedSec: used,
      allowanceSec: allowance,
      leftSec: Number.isFinite(left) ? left : null,
      period: b.limits?.transcriptionPeriod || null,
      periodStart: b.usage?.transcriptionPeriodStart || null,
      pct: allowance ? Math.min(1, used / allowance) : null,
    },
    storage: { usedBytes: storage?.bytes || 0, limitBytes: b.limits?.maxStorageBytes || null, videos: storage?.videos || 0 },
  };
};

/** GET /api/admin/overview?days=30 */
export const getOverview = async (req, res, next) => {
  try {
    const days = Math.min(90, Math.max(7, parseInt(req.query.days, 10) || 30));
    const since = new Date(Date.now() - (days - 1) * DAY_MS);
    since.setHours(0, 0, 0, 0);
    const dayKey = (field) => ({ $dateToString: { format: '%Y-%m-%d', date: field, timezone: TZ } });

    const [
      totalUsers, activeUsers, suspended, byPlanRows, newThisWeek, activeToday, newFeedback,
      uploadsByDay, signupsByDay, eventsByDay, failedVideos, nearLimit,
    ] = await Promise.all([
      BetaUser.countDocuments(),
      BetaUser.countDocuments({ isActive: true }),
      BetaUser.countDocuments({ isActive: false }),
      BetaUser.aggregate([{ $group: { _id: '$tier', n: { $sum: 1 } } }]),
      BetaUser.countDocuments({ createdAt: { $gte: new Date(Date.now() - 7 * DAY_MS) } }),
      BetaUser.countDocuments({ lastActiveAt: { $gte: new Date(new Date().setHours(0, 0, 0, 0)) } }),
      Feedback.countDocuments({ status: 'new' }),
      // Uploads and signups come from the source collections, so they have history
      // from before the event log existed.
      Video.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: dayKey('$createdAt'), n: { $sum: 1 } } }]),
      BetaUser.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: dayKey('$createdAt'), n: { $sum: 1 } } }]),
      UsageEvent.aggregate([
        { $match: { createdAt: { $gte: since }, type: { $in: ['transcribe.completed', 'transcribe.failed', 'export.completed', 'export.failed', 'limit.blocked', 'transcribe.blocked'] } } },
        { $group: { _id: { day: dayKey('$createdAt'), type: '$type' }, n: { $sum: 1 }, sec: { $sum: { $ifNull: ['$chargedSec', 0] } } } },
      ]),
      Video.find({ status: 'failed' }).sort({ updatedAt: -1 }).limit(8).select('title userId errorMessage updatedAt').lean(),
      BetaUser.find({ 'limits.transcriptionSeconds': { $gt: 0 } }).lean(),
    ]);

    // One row per day, zero-filled
    const series = [];
    for (let d = new Date(since); d <= new Date(); d = new Date(d.getTime() + DAY_MS)) {
      const key = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
      if (series.some((r) => r.day === key)) continue;
      series.push({ day: key, uploads: 0, signups: 0, transcriptionMin: 0, exports: 0, failures: 0, blocked: 0 });
    }
    const at = new Map(series.map((r) => [r.day, r]));
    uploadsByDay.forEach((r) => { if (at.has(r._id)) at.get(r._id).uploads = r.n; });
    signupsByDay.forEach((r) => { if (at.has(r._id)) at.get(r._id).signups = r.n; });
    eventsByDay.forEach(({ _id, n, sec }) => {
      const row = at.get(_id.day);
      if (!row) return;
      if (_id.type === 'transcribe.completed') row.transcriptionMin += Math.round((sec / 60) * 10) / 10;
      if (_id.type === 'export.completed') row.exports += n;
      if (_id.type.endsWith('.failed')) row.failures += n;
      if (_id.type.endsWith('.blocked')) row.blocked += n;
    });

    // Failed videos with their owner's email
    const owners = await User.find({ _id: { $in: failedVideos.map((v) => v.userId) } }, { email: 1 }).lean();
    const ownerEmail = new Map(owners.map((o) => [String(o._id), o.email]));

    const near = nearLimit
      .map((b) => ({ email: b.email, plan: b.tier, usedSec: b.usage?.transcriptionSecondsUsed || 0, allowanceSec: b.limits.transcriptionSeconds }))
      .map((r) => ({ ...r, pct: r.usedSec / r.allowanceSec }))
      .filter((r) => r.pct >= 0.8)
      .sort((a, b) => b.pct - a.pct)
      .slice(0, 8);

    res.json({
      success: true,
      days,
      totals: {
        users: totalUsers, active: activeUsers, suspended, newThisWeek, activeToday, newFeedback,
        byPlan: Object.fromEntries(byPlanRows.map((r) => [r._id || 'unknown', r.n])),
      },
      series,
      nearLimit: near,
      recentFailures: failedVideos.map((v) => ({
        videoId: v._id, title: v.title, error: v.errorMessage, at: v.updatedAt, email: ownerEmail.get(String(v.userId)) || null,
      })),
    });
  } catch (err) {
    next(err);
  }
};

/** GET /api/admin/users?q=&plan=&status=active|suspended|near-limit&sort=recent|newest|usage&page=1&limit=25 */
export const listUsers = async (req, res, next) => {
  try {
    const { q, plan, status } = req.query;
    const sort = { recent: { lastActiveAt: -1 }, newest: { createdAt: -1 }, usage: { 'usage.transcriptionSecondsUsed': -1 } }[req.query.sort] || { lastActiveAt: -1 };
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);

    const match = {};
    if (q) {
      // Search names too: they live on User, so find those emails first.
      const rx = new RegExp(escapeRegex(String(q).trim()), 'i');
      const byName = await User.find({ name: rx }, { email: 1 }).limit(200).lean();
      match.$or = [{ email: rx }, { email: { $in: byName.map((u) => u.email) } }];
    }
    if (plan) match.tier = plan;
    if (status === 'active') match.isActive = true;
    if (status === 'suspended') match.isActive = false;
    if (status === 'near-limit') {
      match['limits.transcriptionSeconds'] = { $gt: 0 };
      match.$expr = { $gte: [{ $ifNull: ['$usage.transcriptionSecondsUsed', 0] }, { $multiply: ['$limits.transcriptionSeconds', 0.8] }] };
    }

    const [total, rows] = await Promise.all([
      BetaUser.countDocuments(match),
      BetaUser.find(match).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
    ]);
    const emails = rows.map((r) => r.email);
    const [storage, auth] = await Promise.all([storageByEmail(emails), authByEmail(emails)]);

    res.json({
      success: true,
      page, limit, total, pages: Math.max(1, Math.ceil(total / limit)),
      users: rows.map((b) => summarize(b, storage.get(b.email), auth.get(b.email))),
    });
  } catch (err) {
    next(err);
  }
};

/** GET /api/admin/users/:email */
export const getUser = async (req, res, next) => {
  try {
    const email = clean(req.params.email);
    const b = await BetaUser.findOne({ email });
    if (!b) return res.status(404).json({ success: false, message: 'No account with that email.' });
    if (resetTranscriptionPeriodIfNeeded(b)) await b.save();

    const [storage, auth, user] = await Promise.all([
      storageByEmail([email]), authByEmail([email]), User.findOne({ email }, { _id: 1 }).lean(),
    ]);
    const [videos, events, feedback] = await Promise.all([
      user
        ? Video.find({ userId: user._id }).sort({ createdAt: -1 }).limit(50)
          .select('title status language sizeBytes durationSec errorMessage transcriptionEngine outputUrl createdAt updatedAt').lean()
        : [],
      UsageEvent.find({ email }).sort({ createdAt: -1 }).limit(100).lean(),
      Feedback.find({ email }).sort({ createdAt: -1 }).limit(50).lean(),
    ]);

    res.json({
      success: true,
      user: { ...summarize(b.toObject(), storage.get(email), auth.get(email)), inviteCode: b.inviteCode || null },
      plans: Object.fromEntries(PLAN_IDS.map((id) => [id, PLANS[id]])),
      videos, events, feedback,
    });
  } catch (err) {
    next(err);
  }
};

const EDITABLE_LIMITS = [
  'transcriptionSeconds', 'maxVideoDurationSec', 'maxFileSizeMB', 'maxStorageBytes',
  'maxStoredProjects', 'maxVideosPerDay', 'maxExportsPerDay', 'projectRetentionDays',
];
// Limits where empty (null) is meaningful: unmetered, or kept forever.
const NULLABLE_LIMITS = ['transcriptionSeconds', 'projectRetentionDays'];

/**
 * PATCH /api/admin/users/:email
 * body: { limits?: { <name>: number|null }, isActive?: boolean,
 *         reset?: "daily" | "transcription" }
 * Every change is written to the event log as account.updated with who made it.
 */
export const updateUser = async (req, res, next) => {
  try {
    const email = clean(req.params.email);
    const b = await BetaUser.findOne({ email });
    if (!b) return res.status(404).json({ success: false, message: 'No account with that email.' });

    const { limits = {}, isActive, reset } = req.body || {};
    const changes = {};

    for (const [key, value] of Object.entries(limits)) {
      if (!EDITABLE_LIMITS.includes(key)) {
        return res.status(400).json({ success: false, message: `"${key}" is not an editable limit.` });
      }
      const next = value === null || value === '' ? null : Number(value);
      if (next !== null && (!Number.isFinite(next) || next < 0)) {
        return res.status(400).json({ success: false, message: `"${key}" must be a positive number or empty.` });
      }
      if (next === null && !NULLABLE_LIMITS.includes(key)) {
        return res.status(400).json({ success: false, message: `"${key}" cannot be empty.` });
      }
      if (b.limits[key] !== next) {
        changes[`limits.${key}`] = { from: b.limits[key] ?? null, to: next };
        b.limits[key] = next;
      }
    }
    if (typeof isActive === 'boolean' && isActive !== b.isActive) {
      changes.isActive = { from: b.isActive, to: isActive };
      b.isActive = isActive;
    }
    if (reset === 'daily') {
      changes.reset = 'daily';
      b.usage.videosToday = 0;
      b.usage.exportsToday = 0;
      b.usage.lastUsageReset = new Date();
    } else if (reset === 'transcription') {
      changes.reset = { transcriptionSecondsUsed: { from: b.usage.transcriptionSecondsUsed || 0, to: 0 } };
      b.usage.transcriptionSecondsUsed = 0;
      b.usage.transcriptionPeriodStart = new Date();
    }

    if (!Object.keys(changes).length) return res.json({ success: true, unchanged: true });

    b.markModified('limits');
    b.markModified('usage');
    await b.save();
    await UsageEvent.create({ email, type: 'account.updated', plan: b.tier, detail: { by: req.adminUser.email, changes } });
    res.json({ success: true, changes });
  } catch (err) {
    next(err);
  }
};

/** POST /api/admin/users/:email/plan   body: { plan } */
export const setPlan = async (req, res, next) => {
  try {
    const { plan } = req.body || {};
    if (!PLAN_IDS.includes(plan)) {
      return res.status(400).json({ success: false, message: `plan must be one of: ${PLAN_IDS.join(', ')}` });
    }
    const user = await applyPlan(req.params.email, plan, { by: req.adminUser.email });
    res.json({ success: true, user });
  } catch (err) {
    next(err);
  }
};

/** GET /api/admin/feedback?status=&type=&q=&page=&limit= */
export const listFeedback = async (req, res, next) => {
  try {
    const { status, type, q } = req.query;
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 30));
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const match = {};
    if (status) match.status = status;
    if (type) match.type = type;
    if (q) {
      const rx = new RegExp(escapeRegex(String(q).trim()), 'i');
      match.$or = [{ message: rx }, { email: rx }, { adminNotes: rx }];
    }
    const [total, items, counts] = await Promise.all([
      Feedback.countDocuments(match),
      Feedback.find(match).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      Feedback.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    ]);
    res.json({
      success: true, page, limit, total, pages: Math.max(1, Math.ceil(total / limit)),
      counts: Object.fromEntries(counts.map((c) => [c._id, c.n])),
      feedback: items,
    });
  } catch (err) {
    next(err);
  }
};

const FEEDBACK_STATUSES = ['new', 'read', 'in-progress', 'resolved', 'wont-fix'];

/** PATCH /api/admin/feedback/:id   body: { status?, adminNotes? } */
export const updateFeedback = async (req, res, next) => {
  try {
    const { status, adminNotes } = req.body || {};
    const set = {};
    if (status !== undefined) {
      if (!FEEDBACK_STATUSES.includes(status)) {
        return res.status(400).json({ success: false, message: `status must be one of: ${FEEDBACK_STATUSES.join(', ')}` });
      }
      set.status = status;
    }
    if (adminNotes !== undefined) set.adminNotes = String(adminNotes).slice(0, 5000);
    if (!Object.keys(set).length) return res.status(400).json({ success: false, message: 'Nothing to update.' });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: 'Feedback not found.' });

    const item = await Feedback.findByIdAndUpdate(req.params.id, { $set: set }, { new: true }).lean();
    if (!item) return res.status(404).json({ success: false, message: 'Feedback not found.' });
    res.json({ success: true, feedback: item });
  } catch (err) {
    next(err);
  }
};
