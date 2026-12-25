// Admin section shell. The server decides who is an admin: this asks it
// (/api/admin/me) instead of trusting the role cached in the session cookie.

import { NavLink, Outlet } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAdminData } from './useAdminData';
import './admin.css';

const TABS = [
  { to: '/admin', label: 'Overview', end: true },
  { to: '/admin/users', label: 'Users' },
  { to: '/admin/events', label: 'Events' },
  { to: '/admin/feedback', label: 'Feedback' },
];

export default function AdminLayout() {
  const { data, error, loading } = useAdminData('/api/admin/me');

  if (loading && !data) return <p className="ad-muted">Checking access…</p>;

  if (error || !data?.admin) {
    return (
      <div className="ad-denied">
        <ShieldAlert size={22} aria-hidden />
        <b>Admins only</b>
        <p>This account does not have the admin role. An admin can grant it with <code>node scripts/admin.js make-admin &lt;email&gt;</code>.</p>
      </div>
    );
  }

  return (
    <div className="ad-root">
      <header className="ad-top">
        <h1>Admin</h1>
        <nav className="ad-tabs" aria-label="Admin sections">
          {TABS.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => `ad-tab${isActive ? ' is-on' : ''}`}>
              {t.label}
            </NavLink>
          ))}
        </nav>
      </header>
      <Outlet />
    </div>
  );
}
