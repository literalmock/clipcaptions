import express from 'express';
import InviteCode from '../models/InviteCode.js';
import BetaUser from '../models/BetaUser.js';
import Waitlist from '../models/Waitlist.js';
import mongoose from 'mongoose';
import { auth } from '../lib/auth.js';
import { PLANS, ensureFreeAccount, applyPlan, planForInviteTier, transcriptionSecondsLeft, resetTranscriptionPeriodIfNeeded } from '../config/plans.js';

const router = express.Router();

/**
 * Endpoint: Validate and redeem an invite code
 * POST /api/invite/validate
 */
router.post('/validate', async (req, res) => {
  try {
    const { code, email } = req.body;

    if (!code || !email) {
      return res.status(400).json({ success: false, message: 'A plan code and email are required.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const cleanCode = code.toUpperCase().trim();

    // 1. Check if the user already has an active account
    const existingUser = await BetaUser.findOne({ email: cleanEmail });
    if (existingUser && existingUser.isActive) {
      return res.json({
        success: true,
        message: 'Account already active.',
        tier: existingUser.tier,
        limits: existingUser.limits,
        user: existingUser,
      });
    }

    // 2. Find and strictly validate the invite code
    const invite = await InviteCode.findOne({ code: cleanCode });
    if (!invite) {
      return res.status(404).json({ success: false, message: 'That plan code is not valid.' });
    }
    if (!invite.isActive) {
      return res.status(403).json({ success: false, message: 'This plan code has been deactivated.' });
    }
    if (invite.currentUses >= invite.maxUses) {
      return res.status(403).json({ success: false, message: 'This plan code has already been used.' });
    }
    if (invite.expiresAt && new Date() > invite.expiresAt) {
      return res.status(403).json({ success: false, message: 'This plan code has expired.' });
    }

    // 3. The code's tier decides the plan (old founder/vip codes give Creator)
    const user = await applyPlan(cleanEmail, planForInviteTier(invite.tier), { by: 'plan-code' });
    user.inviteCode = cleanCode;
    await user.save();

    // 5. Mark code as used
    invite.currentUses += 1;
    invite.usedBy.push({ email: cleanEmail, usedAt: new Date() });
    await invite.save();

    // 6. Update waitlist status if they were on it
    await Waitlist.updateOne(
      { email: cleanEmail },
      { $set: { status: 'active', invitedAt: new Date() } }
    );

    res.json({
      success: true,
      message: 'Welcome to ClipCaptions!',
      tier: user.tier,
      limits: user.limits,
      user,
    });
  } catch (err) {
    console.error('Invite validation error:', err);
    res.status(500).json({ success: false, message: 'Server error while checking the plan code.' });
  }
});

/**
 * Endpoint: Check if an email has an active account
 * POST /api/invite/check-access
 */
router.post('/check-access', async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ hasAccess: false, message: 'Email required.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    let user = await BetaUser.findOne({ email: cleanEmail });

    // Signup is open: a signed-in account checking its own email starts on the Free plan.
    if (!user) {
      const session = await auth.api.getSession({ headers: req.headers }).catch(() => null);
      if (session?.user?.email?.toLowerCase() === cleanEmail) {
        user = await ensureFreeAccount(cleanEmail);
      }
    }

    if (!user || !user.isActive) {
      return res.json({ hasAccess: false });
    }

    let resetOccurred = false;
    if (user.resetDailyUsageIfNeeded()) resetOccurred = true;

    user.lastActiveAt = new Date();
    
    // Use updateOne to avoid MongoDB VersionError on concurrent requests
    // from Layout (usage) and Dashboard (check-access) mounting simultaneously
    await BetaUser.updateOne(
      { _id: user._id },
      { $set: { usage: user.usage, lastActiveAt: user.lastActiveAt } }
    );

    // Lookup real Auth User to get the correct ObjectId for Video aggregation
    const User = mongoose.model('User');
    const authUser = await User.findOne({ email: cleanEmail });

    // Compute active storage explicitly summing size of all user videos physically
    const Video = mongoose.model('Video');
    const storageQuery = await Video.aggregate([
      { $match: { userId: authUser ? authUser._id : null } },
      { $group: { _id: null, total: { $sum: "$sizeBytes" } } }
    ]);
    const storageUsedBytes = storageQuery[0]?.total || 0;

    res.json({
      hasAccess: true,
      tier: user.tier,
      limits: user.limits,
      usage: { ...user.usage.toObject(), storageUsedBytes },
      resetOccurred,
    });
  } catch (err) {
    console.error('Check access error:', err);
    res.status(500).json({ hasAccess: false, message: 'Server error checking access.' });
  }
});

/**
 * Endpoint: Get current usage stats for user
 * GET /api/invite/usage?email=...
 */
router.get('/usage', async (req, res) => {
  try {
    const { email } = req.query;
    if (!email) {
      return res.status(400).json({ success: false, message: 'Email required.' });
    }

    const user = await BetaUser.findOne({ email: email.toLowerCase().trim() });
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    // Attempt to reset counters if the day changed since last action
    if (user.resetDailyUsageIfNeeded()) {
      await BetaUser.updateOne(
        { _id: user._id },
        { $set: { usage: user.usage } }
      );
    }

    // Lookup real Auth User to get the correct ObjectId for Video aggregation
    const User = mongoose.model('User');
    const authUser = await User.findOne({ email: email.toLowerCase().trim() });

    // Compute active storage exactly matching user uploads
    const Video = mongoose.model('Video');
    const storageQuery = await Video.aggregate([
      { $match: { userId: authUser ? authUser._id : null } },
      { $group: { _id: null, total: { $sum: "$sizeBytes" } } }
    ]);
    const storageUsedBytes = storageQuery[0]?.total || 0;

    // A monthly period that has run out shows as fresh (requireBetaAccess saves the reset).
    if (resetTranscriptionPeriodIfNeeded(user)) {
      await BetaUser.updateOne({ _id: user._id }, { $set: { usage: user.usage } });
    }
    const left = transcriptionSecondsLeft(user);

    res.json({
      success: true,
      tier: user.tier,
      planName: PLANS[user.tier]?.name || null,
      usage: { ...user.usage.toObject(), storageUsedBytes },
      limits: user.limits,
      transcriptionSecondsLeft: Number.isFinite(left) ? left : null,
    });
  } catch (err) {
    console.error('Usage stats error:', err);
    res.status(500).json({ success: false, message: 'Server error fetching usage stats.' });
  }
});

export default router;
