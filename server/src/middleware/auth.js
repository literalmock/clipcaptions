import { auth } from '../lib/auth.js';
import User from '../models/User.js';

/**
 * Protect middleware — validates the BetterAuth session cookie,
 * then loads the Mongoose User document so that downstream code
 * (videoController, betaLimits, etc.) can continue using req.user._id.
 */
export const protect = async (req, res, next) => {
  try {
    const session = await auth.api.getSession({ headers: req.headers });

    if (!session?.user) {
      return res.status(401).json({ success: false, message: 'Not authenticated' });
    }

    // Find (or lazily create) the Mongoose User to preserve req.user._id compat
    let user = await User.findOne({ email: session.user.email.toLowerCase() });

    if (!user) {
      // Edge case: BetterAuth user exists but Mongoose User wasn't synced yet
      user = await User.create({
        name: session.user.name,
        email: session.user.email.toLowerCase(),
        password: '__better_auth_managed__',
      });
    }

    req.user = user;
    req.betterAuthSession = session; // also expose the raw session if needed
    next();
  } catch (err) {
    console.error('protect middleware error:', err.message);
    return res.status(401).json({ success: false, message: 'Not authenticated' });
  }
};
