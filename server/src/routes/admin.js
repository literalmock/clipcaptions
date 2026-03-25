import express from 'express';
import InviteCode from '../models/InviteCode.js';
import BetaUser from '../models/BetaUser.js';
import Waitlist from '../models/Waitlist.js';
import Feedback from '../models/Feedback.js';

const router = express.Router();

/**
 * Admin Authentication Middleware
 * Validates x-admin-secret header against process.env.ADMIN_SECRET
 */
const requireAdmin = (req, res, next) => {
  const secret = process.env.ADMIN_SECRET;
  if (!secret) {
    console.error('ADMIN_SECRET not configured in environment variables');
    return res.status(500).json({ success: false, message: 'Server configuration error.' });
  }

  const providedSecret = req.headers['x-admin-secret'];
  if (!providedSecret || providedSecret !== secret) {
    return res.status(401).json({ success: false, message: 'Unauthorized. Admin access required.' });
  }

  next();
};

router.use(requireAdmin);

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
 * GET /api/admin/users
 * List beta users
 */
router.get('/users', async (req, res) => {
  try {
    const users = await BetaUser.find().sort({ lastActiveAt: -1 }).limit(100);
    res.json({ success: true, users });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/**
 * GET /api/admin/feedback
 * List feedback submissions
 */
router.get('/feedback', async (req, res) => {
  try {
    const feedback = await Feedback.find().sort({ createdAt: -1 }).limit(100);
    res.json({ success: true, feedback });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
