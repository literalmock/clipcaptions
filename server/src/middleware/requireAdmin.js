import { auth } from '../lib/auth.js';

const ADMIN_ROLE = 'admin';

// Better Auth stores several roles as a comma-separated string.
const hasAdminRole = (role) =>
  String(role || '')
    .split(',')
    .map((r) => r.trim())
    .includes(ADMIN_ROLE);

/**
 * Admin routes: a signed-in account whose role includes "admin".
 *
 * The session is read straight from the database (disableCookieCache), not the
 * 7-day cookie cache, so removing someone's admin role or banning them takes
 * effect on their next request instead of up to a week later.
 */
export const requireAdmin = async (req, res, next) => {
  try {
    const session = await auth.api.getSession({
      headers: req.headers,
      query: { disableCookieCache: true },
    });

    if (!session?.user) {
      return res.status(401).json({ success: false, message: 'Sign in to continue.' });
    }
    if (session.user.banned || !hasAdminRole(session.user.role)) {
      console.warn(`[admin] refused ${session.user.email} on ${req.method} ${req.originalUrl}`);
      return res.status(403).json({ success: false, message: 'Admin access required.' });
    }

    req.adminUser = session.user;
    next();
  } catch (err) {
    console.error('requireAdmin error:', err.message);
    res.status(401).json({ success: false, message: 'Sign in to continue.' });
  }
};
