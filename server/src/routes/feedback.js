import express from 'express';
import Feedback from '../models/Feedback.js';

const router = express.Router();

/**
 * Endpoint: Submit user feedback / bug report
 * POST /api/feedback
 */
router.post('/', async (req, res) => {
  try {
    const { email, type, message, url } = req.body;

    if (!type || !['feedback', 'bug', 'feature'].includes(type)) {
      return res.status(400).json({ success: false, message: 'Valid type is required.' });
    }

    if (!message || message.trim().length === 0) {
      return res.status(400).json({ success: false, message: 'Message is required.' });
    }
    // Public endpoint (app feedback and the website contact form): keep inputs bounded.
    if (message.length > 5000) {
      return res.status(400).json({ success: false, message: 'Message is too long (5000 characters max).' });
    }
    if (email && (typeof email !== 'string' || email.length > 254)) {
      return res.status(400).json({ success: false, message: 'Invalid email.' });
    }

    const userAgent = req.headers['user-agent'];

    const newFeedback = await Feedback.create({
      email: email?.toLowerCase()?.trim(),
      type,
      message,
      url: typeof url === 'string' ? url.slice(0, 500) : undefined,
      userAgent: userAgent?.slice(0, 300),
    });

    // Console log with visible formatting for backend monitor
    console.log('\n=============================================');
    console.log(`💬 NEW ${type.toUpperCase()} from ${email || 'Anonymous'}`);
    console.log(`ID: ${newFeedback._id}`);
    console.log(`URL: ${url || 'N/A'}`);
    console.log(`Message: ${message}`);
    console.log('=============================================\n');

    res.json({ success: true, message: 'Feedback submitted successfully.' });
  } catch (err) {
    console.error('Feedback submission error:', err);
    res.status(500).json({ success: false, message: 'Server error recording feedback.' });
  }
});

export default router;
