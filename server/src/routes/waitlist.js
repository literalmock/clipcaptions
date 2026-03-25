import express from 'express';
import Waitlist from '../models/Waitlist.js';

const router = express.Router();

/**
 * Endpoint: Add email to waitlist
 * POST /api/waitlist
 */
router.post('/', async (req, res) => {
  try {
    const { email, name, source, referredBy } = req.body;

    if (!email) {
      return res.status(400).json({ success: false, message: 'Email is required.' });
    }

    // Basic email validation regex
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({ success: false, message: 'Invalid email format.' });
    }

    const cleanEmail = email.toLowerCase().trim();

    // Check if already on waitlist
    const existing = await Waitlist.findOne({ email: cleanEmail });
    if (existing) {
      // Don't leak exact status easily, gracefully say they're documented
      return res.json({
        success: true,
        message: 'You are already on the waitlist!',
        status: existing.status,
      });
    }

    // Estimate position based on count
    const count = await Waitlist.countDocuments();

    await Waitlist.create({
      email: cleanEmail,
      name: name?.trim() || '',
      source: source || 'website',
      referredBy: referredBy || null,
      metadata: {
        userAgent: req.headers['user-agent'],
        referrer: req.headers.referer || req.headers.referrer,
      },
    });

    res.json({
      success: true,
      message: 'Successfully joined the waitlist!',
      position: count + 1,
    });
  } catch (err) {
    console.error('Waitlist add error:', err);
    res.status(500).json({ success: false, message: 'Server error adding to waitlist.' });
  }
});

export default router;
