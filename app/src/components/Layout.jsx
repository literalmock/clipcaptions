// The shell around Projects and Account. The editor runs outside it.
//
// Usage is fetched once and again when the tab comes back to the front,
// rather than on a ten-second timer that ran in both the shell and the
// dashboard whether or not anyone was looking.

import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate, Link } from 'react-router-dom';
import { LayoutGrid, UserRound, Plus, Sun, Moon, LogOut, Menu, X, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/useAuth';
import api from '../api/axios';
import Logo from './Logo';
import Avatar from './Avatar';
import { avatarSeed } from '../lib/avatar';
import { isAdmin } from '../pages/admin/isAdmin';

const LINKS = [
  { to: '/dashboard', label: 'Projects', icon: LayoutGrid },
  { to: '/profile', label: 'Account', icon: UserRound },
];

const gb = (bytes) => (bytes / (1024 ** 3)).toFixed(1);

const Meter = ({ label, used, limit, suffix = '', tone }) => {
  if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) return null;
  const pct = Math.min(100, (used / limit) * 100);
  return (
    <div className="sh-meter">
      <div className="sh-meter-head">
        <span>{label}</span>
        <b>{used}{suffix} / {limit}{suffix}</b>
      </div>
      <div className="ui-progress ui-progress--sm">
        <i style={{ width: `${pct}%`, background: tone }} />
      </div>
    </div>
  );
};

const Layout = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [usage, setUsage] = useState(null);
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'dark');
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('light', theme === 'light');
    localStorage.setItem('theme', theme);
  }, [theme]);

  // Fetched once, and again whenever the tab comes back to the front.
  useEffect(() => {
    const email = user?.email;
    if (!email) return;
    let live = true;

    const load = async () => {
      try {
        const { data } = await api.get(`/api/invite/usage?email=${encodeURIComponent(email)}`);
        if (live) setUsage({ usage: data.usage, limits: data.limits, planName: data.planName });
      } catch {
        // Usage is a nicety; its absence should not interrupt anything.
      }
    };

    load();
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', load);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', load);
    };
  }, [user?.email]);

  const close = () => setMenuOpen(false);

  return (
    <div className="sh-root">
      {/* Phones: a bar with the wordmark and a menu */}
      <div className="sh-topbar">
        <Link to="/dashboard" className="sh-wordmark" onClick={close} aria-label="ClipCaptions, go to projects">
          <Logo on={theme === 'light' ? 'light' : 'dark'} size={28} />
        </Link>
        <button type="button" className="ui-icon-btn ui-icon-btn--md" onClick={() => setMenuOpen((v) => !v)} aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen}>
          {menuOpen ? <X size={18} /> : <Menu size={18} />}
        </button>
      </div>
      {menuOpen && <div className="sh-scrim" onClick={close} aria-hidden />}

      <aside className={`sh-side${menuOpen ? ' is-open' : ''}`}>
        <Link to="/dashboard" className="sh-wordmark sh-wordmark--side" onClick={close} aria-label="ClipCaptions, go to projects">
          <Logo on={theme === 'light' ? 'light' : 'dark'} size={32} />
        </Link>

        <Link to="/upload" className="ui-btn ui-btn--primary ui-btn--lg sh-new" onClick={close}>
          <Plus size={16} aria-hidden /> New project
        </Link>

        <nav className="sh-nav">
          {[...LINKS, ...(isAdmin(user) ? [{ to: '/admin', label: 'Admin', icon: ShieldCheck }] : [])].map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} onClick={close} className={({ isActive }) => `sh-link${isActive ? ' is-on' : ''}`}>
              <Icon size={17} aria-hidden />{label}
            </NavLink>
          ))}
        </nav>

        <div className="sh-foot">
          {usage?.limits && (
            <div className="sh-usage">
              <span className="sh-usage-title">{usage.planName ? `${usage.planName} plan` : 'Today'}</span>
              {usage.limits.transcriptionSeconds > 0 && (
                <Meter
                  label="Transcription"
                  used={Math.round((usage.usage?.transcriptionSecondsUsed || 0) / 60)}
                  limit={Math.round(usage.limits.transcriptionSeconds / 60)}
                  suffix=" min"
                />
              )}
              <Meter label="Uploads" used={usage.usage?.videosToday} limit={usage.limits.maxVideosPerDay} />
              <Meter label="Exports" used={usage.usage?.exportsToday} limit={usage.limits.maxExportsPerDay} />
              {usage.limits.maxStorageBytes > 0 && (
                <Meter
                  label="Storage"
                  used={Number(gb(usage.usage?.storageUsedBytes || 0))}
                  limit={Number(gb(usage.limits.maxStorageBytes))}
                  suffix=" GB"
                />
              )}
            </div>
          )}

          <div className="sh-user">
            <Avatar seed={avatarSeed(user)} name={user?.name} size={32} className="sh-avatar" />
            <span className="sh-user-meta">
              <b>{user?.name || 'You'}</b>
              <span>{user?.email}</span>
            </span>
          </div>

          <div className="sh-user-actions">
            <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
              {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
              {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
            <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => { logout(); navigate('/login'); }}>
              <LogOut size={14} /> Sign out
            </button>
          </div>
        </div>
      </aside>

      <main className="sh-main">
        <div className="sh-main-inner">
          <Outlet />
        </div>
      </main>
    </div>
  );
};

export default Layout;
