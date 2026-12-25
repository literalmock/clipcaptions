import 'dotenv/config'; // Trigger restart
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import path from 'path';
import { toNodeHandler } from 'better-auth/node';
import { connectDB } from './config/db.js';
import { auth } from './lib/auth.js';
import videoRoutes from './routes/video.js';
import inviteRoutes from './routes/invite.js';
import waitlistRoutes from './routes/waitlist.js';
import feedbackRoutes from './routes/feedback.js';
import adminRoutes from './routes/admin.js';
import { startProjectRetention } from './jobs/projectRetention.js';

const app = express();
const PORT = process.env.PORT || 5000;
const isDev = process.env.NODE_ENV !== 'production';

// ── Security headers ───────────────────────────────────
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: isDev ? false : undefined,
  hsts: isDev ? false : undefined,
}));

// ── Request logging ────────────────────────────────────
app.use(morgan(isDev ? 'dev' : 'combined'));

// ── CORS ───────────────────────────────────────────────
const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim());

app.use(cors({
  origin: (origin, cb) => {
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
    cb(new Error(`CORS: origin ${origin} not allowed`));
  },
  credentials: true,
}));

// BetterAuth request handler


// BetterAuth request handler
app.all('/api/auth/*', (req, res, next) => {
  return toNodeHandler(auth)(req, res, next);
});

// ── Body parsing (after BetterAuth) ───────────────────
app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());

// ── Static uploaded originals for editor preview ──────
app.use('/uploads', express.static(path.resolve(process.cwd(), 'uploads'), {
  setHeaders: (res) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  },
}));

const apiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 min
  max: isDev ? 1000 : 300, // Significantly increased to prevent 429 during polling
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests, please try again later' },
});

// ── Routes ─────────────────────────────────────────────
app.get('/health', (_req, res) => res.json({ status: 'ok', uptime: process.uptime() }));

// Video, Beta Invite, Waitlist, Feedback, Admin routes
app.use('/video', apiLimiter, videoRoutes);
app.use('/api/invite', apiLimiter, inviteRoutes);
app.use('/api/waitlist', apiLimiter, waitlistRoutes);
app.use('/api/feedback', apiLimiter, feedbackRoutes);
// Admin: role-checked per request (middleware/requireAdmin.js), and rate limited
// so a stolen cookie or a script cannot hammer it.
const adminLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isDev ? 1000 : 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests, please try again later' },
});
app.use('/api/admin', adminLimiter, adminRoutes);

// ── Unknown routes: JSON 404, not Express's HTML page ──
app.use((req, res) => {
  res.status(404).json({ success: false, message: `Not found: ${req.method} ${req.path}` });
});

// ── Global Error Handler ───────────────────────────────
app.use((err, _req, res, _next) => {
  console.error('❌ Error:', err.message);
  const status = err.statusCode || 500;
  res.status(status).json({
    success: false,
    message: isDev ? err.message : (status < 500 ? err.message : 'Internal server error'),
  });
});

// ── Start ──────────────────────────────────────────────
const start = async () => {
  await connectDB();
  startProjectRetention();
  app.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT} [${process.env.NODE_ENV || 'development'}]`);
  });
};

start();
