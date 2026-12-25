import express from 'express';
import InviteCode from '../models/InviteCode.js';
import BetaUser from '../models/BetaUser.js';
import Waitlist from '../models/Waitlist.js';
import Feedback from '../models/Feedback.js';
import { requireAdmin } from '../middleware/requireAdmin.js';
import UsageEvent, { EVENT_TYPES } from '../models/UsageEvent.js';
import {
  getOverview, listUsers, getUser, updateUser, setPlan, listFeedback, updateFeedback,
} from '../controllers/adminController.js';

const router = express.Router();

// Every admin route needs a signed-in account with the admin role (see middleware/requireAdmin.js).
router.use(requireAdmin);

// Lets the app ask "am I an admin?" (requireAdmin already answered by now).
router.get('/me', (req, res) => res.json({ success: true, admin: true, email: req.adminUser.email }));
router.get('/overview', getOverview);
router.get('/users', listUsers);
router.get('/users/:email', getUser);
router.patch('/users/:email', updateUser);
router.post('/users/:email/plan', setPlan);
router.get('/feedback', listFeedback);
router.patch('/feedback/:id', updateFeedback);

/**
 * GET /api/admin/stats
 * Dashboard counts
 */
router.get('/stats', async (req, res) => {
  try {
    const activeWaitlist = await Waitlist.countDocuments({ status: 'waiting' });
    const totalUsers = await BetaUser.countDocuments();
    const activeUsers = await BetaUser.countDocuments({ isActive: true });
    const unusedCodes = await InviteCode.countDocuments({ isActive: true, $expr: { $lt: ['$currentUses', '$maxUses'] } });
    const newFeedback = await Feedback.countDocuments({ status: 'new' });

    res.json({
      success: true,
      stats: {
        activeWaitlist,
        totalUsers,
        activeUsers,
        unusedCodes,
        newFeedback,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/**
 * GET /api/admin/codes
 * List all invite codes
 */
router.get('/codes', async (req, res) => {
  try {
    const codes = await InviteCode.find().sort({ createdAt: -1 }).limit(100);
    res.json({ success: true, codes });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/**
 * POST /api/admin/codes/generate
 * Generate new invite codes
 */
router.post('/codes/generate', async (req, res) => {
  try {
    const { count = 1, tier = 'beta', maxUses = 1, expiresInDays = null } = req.body;
    
    if (count > 100) return res.status(400).json({ success: false, message: 'Max 100 codes per request' });

    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const codesToCreate = [];
    
    let expiresAt = null;
    if (expiresInDays) {
      expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + expiresInDays);
    }

    for (let i = 0; i < count; i++) {
      let code = 'QS-';
      for (let j = 0; j < 6; j++) code += chars.charAt(Math.floor(Math.random() * chars.length));
      
      codesToCreate.push({
        code,
        tier,
        maxUses,
        expiresAt,
      });
    }

    const created = await InviteCode.insertMany(codesToCreate);
    res.json({ success: true, count: created.length, codes: created });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/**
 * GET /api/admin/waitlist
 * List waitlisted users
 */
router.get('/waitlist', async (req, res) => {
  try {
    const waitlist = await Waitlist.find().sort({ createdAt: 1 }).limit(100);
    res.json({ success: true, waitlist });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/**
 * GET /api/admin/events
 * The usage event log, newest first.
 *   ?email=     one account
 *   ?type=      one type, or a prefix like "transcribe" / "export"
 *   ?videoId=   one video
 *   ?since=     ISO date, inclusive
 *   ?before=    ISO date cursor: pass the last row's createdAt to get the next page
 *   ?limit=     1–200 (default 50)
 */
router.get('/events', async (req, res) => {
  try {
    const { email, type, videoId, since, before } = req.query;
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const q = {};
    if (email) q.email = String(email).toLowerCase().trim();
    if (type) {
      const t = String(type);
      q.type = EVENT_TYPES.includes(t) ? t : { $in: EVENT_TYPES.filter((x) => x.startsWith(`${t}.`) || x === t) };
    }
    if (videoId) q.videoId = videoId;
    if (since || before) {
      q.createdAt = {};
      if (since) q.createdAt.$gte = new Date(since);
      if (before) q.createdAt.$lt = new Date(before);
    }
    const events = await UsageEvent.find(q).sort({ createdAt: -1 }).limit(limit).lean();
    res.json({
      success: true,
      count: events.length,
      next: events.length === limit ? events[events.length - 1].createdAt : null,
      events,
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

export default router;
