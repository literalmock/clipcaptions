import { useState, useRef, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../context/AuthContext';

/* ─── Floating Blob ─── */
const Blob = ({ style }) => (
  <motion.div
    style={style}
    animate={{ scale: [1, 1.12, 1], opacity: [0.6, 0.85, 0.6] }}
    transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }}
  />
);

/* ─── Particle ─── */
const Particle = ({ delay, size, x, y, color }) => (
  <motion.div
    style={{
      position: 'absolute', left: `${x}%`, top: `${y}%`,
      width: size, height: size, borderRadius: '50%',
      background: color, filter: 'blur(1px)',
    }}
    animate={{ y: [0, -30, 0], opacity: [0.3, 0.9, 0.3] }}
    transition={{ duration: 4 + delay, repeat: Infinity, delay, ease: 'easeInOut' }}
  />
);

/* ─── Animated Floating Input ─── */
const FloatingInput = ({ id, label, type: initialType, value, onChange, error, autoComplete, placeholder }) => {
  const [focused, setFocused] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const isPassword = initialType === 'password';
  const type = isPassword ? (showPassword ? 'text' : 'password') : initialType;
  const floated = focused || value.length > 0;

  return (
    <div>
      <div
        style={{
          position: 'relative', borderRadius: 14,
          border: `1.5px solid ${error ? 'rgba(239,68,68,0.7)' : focused ? 'rgba(99,102,241,0.8)' : 'rgba(255,255,255,0.08)'}`,
          background: focused ? 'rgba(99,102,241,0.06)' : 'rgba(255,255,255,0.03)',
          boxShadow: focused ? '0 0 20px rgba(99,102,241,0.2)' : error ? '0 0 14px rgba(239,68,68,0.15)' : 'none',
          transition: 'all 0.3s ease',
        }}
      >
        <motion.label
          htmlFor={id}
          initial={false}
          animate={floated
            ? { top: 8, fontSize: '10px', color: error ? 'rgb(239,68,68)' : focused ? 'rgb(129,140,248)' : 'rgb(156,163,175)' }
            : { top: 18, fontSize: '14px', color: 'rgb(107,114,128)' }
          }
          transition={{ duration: 0.2, ease: 'easeOut' }}
          style={{
            position: 'absolute', left: 16, pointerEvents: 'none',
            fontFamily: 'Inter, sans-serif', fontWeight: 500, zIndex: 1, lineHeight: 1,
          }}
        >
          {label}
        </motion.label>

        <input
          id={id}
          type={type}
          value={value}
          onChange={onChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          autoComplete={autoComplete}
          placeholder={floated ? placeholder : ''}
          style={{
            width: '100%',
            paddingTop: floated ? 26 : 18,
            paddingBottom: 10,
            paddingLeft: 16,
            paddingRight: isPassword ? 48 : 16,
            background: 'transparent', border: 'none', outline: 'none',
            color: 'white', fontSize: 14,
            fontFamily: 'Inter, sans-serif',
            boxSizing: 'border-box',
          }}
        />

        {isPassword && (
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            style={{
              position: 'absolute', right: 14, top: '50%', transform: 'translateY(-50%)',
              background: 'none', border: 'none', cursor: 'pointer',
              color: 'rgba(156,163,175,0.8)', display: 'flex', alignItems: 'center', padding: 4,
              transition: 'color 0.2s',
            }}
            onMouseEnter={e => (e.currentTarget.style.color = 'rgb(129,140,248)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'rgba(156,163,175,0.8)')}
          >
            <AnimatePresence mode="wait" initial={false}>
              {showPassword ? (
                <motion.svg key="hide" initial={{ opacity: 0, rotate: -10 }} animate={{ opacity: 1, rotate: 0 }} exit={{ opacity: 0, rotate: 10 }} transition={{ duration: 0.18 }} width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" /><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" /><line x1="1" y1="1" x2="23" y2="23" />
                </motion.svg>
              ) : (
                <motion.svg key="show" initial={{ opacity: 0, rotate: 10 }} animate={{ opacity: 1, rotate: 0 }} exit={{ opacity: 0, rotate: -10 }} transition={{ duration: 0.18 }} width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" />
                </motion.svg>
              )}
            </AnimatePresence>
          </button>
        )}
      </div>

      <AnimatePresence>
        {error && (
          <motion.p
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            style={{ color: 'rgb(239,68,68)', fontSize: 11, marginTop: 4, marginLeft: 4, fontFamily: 'Inter, sans-serif' }}
          >
            {error}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
};

/* ─── Login Page ─── */
const Login = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState({});
  const [globalError, setGlobalError] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const { login, loginWithGoogle, user } = useAuth();
  const navigate = useNavigate();
  const containerRef = useRef(null);
  const [cursor, setCursor] = useState({ x: 0, y: 0 });

  useEffect(() => {
    if (user) {
      navigate('/dashboard', { replace: true });
    }
  }, [user, navigate]);

  useEffect(() => {
    const handler = (e) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      setCursor({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    };
    window.addEventListener('mousemove', handler);
    return () => window.removeEventListener('mousemove', handler);
  }, []);

  const validate = () => {
    const errs = {};
    if (!email) errs.email = 'Email is required';
    else if (!/\S+@\S+\.\S+/.test(email)) errs.email = 'Enter a valid email';
    if (!password) errs.password = 'Password is required';
    return errs;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errs = validate();
    if (Object.keys(errs).length) { setErrors(errs); return; }
    setErrors({});
    setGlobalError('');
    setLoading(true);
    try {
      await login(email, password);
      // Navigation is handled by the useEffect watching 'user'
    } catch (err) {
      setGlobalError(err.message || 'Login failed');
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setGlobalError('');
    setGoogleLoading(true);
    try {
      await loginWithGoogle();
      // Navigation is handled by the useEffect watching 'user'
    } catch (err) {
      setGlobalError(err.message || 'Google Login failed');
      setGoogleLoading(false);
    }
  };

  const particles = [
    { delay: 0, size: 4, x: 15, y: 20, color: 'rgba(99,102,241,0.8)' },
    { delay: 1, size: 3, x: 85, y: 15, color: 'rgba(139,92,246,0.7)' },
    { delay: 2, size: 5, x: 70, y: 75, color: 'rgba(59,130,246,0.6)' },
    { delay: 0.5, size: 3, x: 25, y: 80, color: 'rgba(99,102,241,0.6)' },
    { delay: 1.5, size: 4, x: 90, y: 55, color: 'rgba(168,85,247,0.5)' },
    { delay: 2.5, size: 2, x: 10, y: 50, color: 'rgba(59,130,246,0.8)' },
    { delay: 0.8, size: 3, x: 55, y: 10, color: 'rgba(139,92,246,0.5)' },
    { delay: 1.9, size: 4, x: 45, y: 90, color: 'rgba(99,102,241,0.7)' },
  ];

  return (
    <div
      ref={containerRef}
      style={{
        minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
        position: 'relative', overflow: 'hidden',
        background: 'radial-gradient(ellipse at 20% 50%, #0d0f1a 0%, #060810 50%, #000005 100%)',
        fontFamily: 'Inter, sans-serif',
      }}
    >
      {/* Cursor glow */}
      <div style={{
        position: 'fixed', left: cursor.x, top: cursor.y,
        width: 400, height: 400, borderRadius: '50%',
        background: 'radial-gradient(circle, rgba(99,102,241,0.07) 0%, transparent 70%)',
        transform: 'translate(-50%, -50%)', pointerEvents: 'none',
        transition: 'left 0.1s ease, top 0.1s ease', zIndex: 0,
      }} />

      {/* Background blobs */}
      <Blob style={{
        position: 'absolute', top: '-10%', left: '-15%',
        width: 600, height: 600, borderRadius: '50%',
        background: 'radial-gradient(circle, rgba(99,102,241,0.18) 0%, transparent 70%)',
        filter: 'blur(60px)',
      }} />
      <Blob style={{
        position: 'absolute', bottom: '-10%', right: '-10%',
        width: 500, height: 500, borderRadius: '50%',
        background: 'radial-gradient(circle, rgba(139,92,246,0.15) 0%, transparent 70%)',
        filter: 'blur(60px)',
      }} />
      <Blob style={{
        position: 'absolute', top: '40%', right: '20%',
        width: 300, height: 300, borderRadius: '50%',
        background: 'radial-gradient(circle, rgba(59,130,246,0.12) 0%, transparent 70%)',
        filter: 'blur(50px)',
      }} />

      {/* Particles */}
      {particles.map((p, i) => <Particle key={i} {...p} />)}

      {/* Noise texture */}
      <div style={{
        position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 0,
        backgroundImage: 'url("data:image/svg+xml,%3Csvg viewBox=\'0 0 256 256\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cfilter id=\'noise\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'0.9\' numOctaves=\'4\' stitchTiles=\'stitch\'/%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23noise)\' opacity=\'0.03\'/%3E%3C/svg%3E")',
        opacity: 0.4,
      }} />

      {/* Card */}
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        style={{
          position: 'relative', zIndex: 10,
          width: '100%', maxWidth: 420, margin: '0 16px',
          borderRadius: 24,
          border: '1px solid rgba(255,255,255,0.08)',
          background: 'rgba(10,12,24,0.75)',
          backdropFilter: 'blur(24px)',
          boxShadow: '0 32px 80px rgba(0,0,0,0.6), 0 0 0 1px rgba(99,102,241,0.06), inset 0 1px 0 rgba(255,255,255,0.06)',
          padding: '40px 36px',
          overflow: 'hidden',
        }}
      >
        {/* Top shimmer line */}
        <div style={{
          position: 'absolute', top: 0, left: '10%', right: '10%', height: 1,
          background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.12), transparent)',
        }} />

        {/* Logo */}
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15, duration: 0.5 }}
          style={{ textAlign: 'center', marginBottom: 36 }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, marginBottom: 8 }}>
            <div style={{
              width: 38, height: 38, borderRadius: 10,
              background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: '0 0 20px rgba(99,102,241,0.5)',
            }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5">
                <path d="M15 10l4.553-2.069A1 1 0 0 1 21 8.82v6.36a1 1 0 0 1-1.447.889L15 14M3 8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8z" />
              </svg>
            </div>
            <span style={{
              fontSize: 22, fontWeight: 700,
              background: 'linear-gradient(135deg, #fff 30%, rgba(255,255,255,0.6))',
              WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
              letterSpacing: '-0.5px',
            }}>
              Clip Captions
            </span>
          </div>
          <p style={{ color: 'rgba(156,163,175,0.75)', fontSize: 13, margin: 0 }}>
            Welcome back — sign in to continue
          </p>
        </motion.div>

        {/* Form */}
        <form onSubmit={handleSubmit} noValidate>
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.25, duration: 0.5 }}
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            {/* Global error */}
            <AnimatePresence>
              {globalError && (
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.97 }}
                  style={{
                    padding: '12px 14px', borderRadius: 12,
                    background: 'rgba(239,68,68,0.08)',
                    border: '1px solid rgba(239,68,68,0.25)',
                    color: 'rgb(252,165,165)', fontSize: 13,
                    display: 'flex', alignItems: 'center', gap: 8,
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                  {globalError}
                </motion.div>
              )}
            </AnimatePresence>

            <FloatingInput
              id="login-email"
              label="Email"
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              error={errors.email}
              autoComplete="email"
              placeholder="you@example.com"
            />
            <FloatingInput
              id="login-password"
              label="Password"
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              error={errors.password}
              autoComplete="current-password"
              placeholder="••••••••"
            />

            {/* Submit */}
            <motion.button
              type="submit"
              disabled={loading}
              whileHover={!loading ? { y: -2, boxShadow: '0 12px 32px rgba(99,102,241,0.45)' } : {}}
              whileTap={!loading ? { scale: 0.98 } : {}}
              style={{
                marginTop: 6, width: '100%', padding: '13px 0',
                borderRadius: 13, border: 'none',
                background: loading
                  ? 'rgba(99,102,241,0.4)'
                  : 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)',
                color: 'white', fontSize: 15, fontWeight: 600,
                fontFamily: 'Inter, sans-serif',
                cursor: loading ? 'not-allowed' : 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                boxShadow: loading ? 'none' : '0 4px 20px rgba(99,102,241,0.3)',
                transition: 'background 0.3s',
              }}
            >
              {loading ? (
                <>
                  <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ duration: 0.8, repeat: Infinity, ease: 'linear' }}
                    style={{
                      width: 16, height: 16,
                      border: '2px solid rgba(255,255,255,0.3)',
                      borderTopColor: 'white', borderRadius: '50%',
                    }}
                  />
                  Signing in…
                </>
              ) : 'Sign In'}
            </motion.button>
          </motion.div>
        </form>

        {/* Divider */}
        <motion.div
           initial={{ opacity: 0 }}
           animate={{ opacity: 1 }}
           transition={{ delay: 0.3 }}
           style={{ display: 'flex', alignItems: 'center', margin: '24px 0', gap: 12 }}
        >
          <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.08)' }} />
          <span style={{ fontSize: 12, color: 'rgba(156,163,175,0.8)', fontFamily: 'Inter, sans-serif' }}>OR</span>
          <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.08)' }} />
        </motion.div>

        {/* Google Login */}
        <motion.button
          onClick={handleGoogleLogin}
          disabled={googleLoading}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35 }}
          whileHover={!googleLoading ? { y: -2, background: 'rgba(255,255,255,0.08)' } : {}}
          whileTap={!googleLoading ? { scale: 0.98 } : {}}
          style={{
            width: '100%', padding: '13px 0',
            borderRadius: 13, border: '1px solid rgba(255,255,255,0.1)',
            background: 'rgba(255,255,255,0.03)',
            color: 'white', fontSize: 14, fontWeight: 500,
            fontFamily: 'Inter, sans-serif',
            cursor: googleLoading ? 'not-allowed' : 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
            transition: 'all 0.3s',
          }}
        >
          {googleLoading ? (
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ duration: 0.8, repeat: Infinity, ease: 'linear' }}
              style={{
                width: 16, height: 16,
                border: '2px solid rgba(255,255,255,0.3)',
                borderTopColor: 'white', borderRadius: '50%',
              }}
            />
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
            </svg>
          )}
          {googleLoading ? 'Connecting...' : 'Continue with Google'}
        </motion.button>


        {/* Signup link */}
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.4 }}
          style={{ textAlign: 'center', marginTop: 24, marginBottom: 0, fontSize: 13, color: 'rgba(107,114,128,0.9)' }}
        >
          Don't have an account?{' '}
          <Link
            to="/signup"
            style={{ color: 'rgba(129,140,248,0.9)', fontWeight: 600, textDecoration: 'none' }}
            onMouseEnter={e => (e.currentTarget.style.color = 'rgb(165,180,252)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'rgba(129,140,248,0.9)')}
          >
            Sign up
          </Link>
        </motion.p>
      </motion.div>
    </div>
  );
};

export default Login;
