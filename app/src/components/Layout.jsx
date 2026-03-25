import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';

const Layout = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [credits, setCredits] = useState(null);

  useEffect(() => {
    if (!user?.email) return;

    const fetchCredits = async () => {
      try {
        const { data } = await api.get(`/api/invite/usage?email=${encodeURIComponent(user.email)}`);
        setCredits({ usage: data.usage, limits: data.limits });
      } catch (err) {
        console.error('Failed to fetch credits:', err);
      }
    };

    fetchCredits();
    const interval = setInterval(fetchCredits, 10000);
    return () => clearInterval(interval);
  }, [user?.email]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const links = [
    { to: '/dashboard', label: 'Dashboard', icon: '📊' },
    { to: '/upload', label: 'Upload', icon: '⬆️' },
    { to: '/profile', label: 'Profile', icon: '👤' },
  ];

  return (
    <div className="h-screen flex bg-surface-900 overflow-hidden">
      {/* Sidebar — fixed, never scrolls */}
      <aside className="w-64 h-screen bg-surface-800/50 border-r border-surface-700 flex flex-col shrink-0">
        {/* Logo */}
        <div className="p-6 border-b border-surface-700 shrink-0">
          <h1 className="text-xl font-bold bg-gradient-to-r from-primary-400 to-primary-600 bg-clip-text text-transparent">
            Clip Captions
          </h1>
          <p className="text-xs text-surface-500 mt-1">Auto Captions</p>
        </div>

        {/* Nav */}
        <nav className="flex-1 p-4 space-y-1 overflow-y-auto w-full">
          {links.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              className={({ isActive }) =>
                `flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all duration-200 ${
                  isActive
                    ? 'bg-primary-600/20 text-primary-400 shadow-lg shadow-primary-600/5'
                    : 'text-surface-400 hover:text-white hover:bg-surface-700/50'
                }`
              }
            >
              <span className="text-lg">{link.icon}</span>
              {link.label}
            </NavLink>
          ))}
        </nav>

        {/* Credits Panel */}
        {credits && (
          <div className="mx-4 mb-4 p-4 rounded-xl bg-surface-800 border border-surface-700 shrink-0">
            <p className="text-xs text-surface-400 font-medium uppercase tracking-wider mb-3">Daily Limits</p>
            <div className="space-y-4">
              <div>
                <div className="flex justify-between text-xs mb-1.5 shadow-sm">
                  <span className="text-surface-300">Uploads</span>
                  <span className="text-white font-medium">
                    {credits.limits.maxVideosPerDay - credits.usage.videosToday} left
                  </span>
                </div>
                <div className="h-1.5 w-full bg-surface-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary-500 rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, (credits.usage.videosToday / credits.limits.maxVideosPerDay) * 100)}%` }}
                  />
                </div>
              </div>
              
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-surface-300">Exports</span>
                  <span className="text-white font-medium">
                    {credits.limits.maxExportsPerDay - credits.usage.exportsToday} left
                  </span>
                </div>
                <div className="h-1.5 w-full bg-surface-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary-400 rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, (credits.usage.exportsToday / credits.limits.maxExportsPerDay) * 100)}%` }}
                  />
                </div>
              </div>

              {credits.usage.storageUsedBytes !== undefined && credits.limits.maxStorageBytes > 0 && (
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-surface-300">Storage</span>
                    <span className="text-white font-medium">
                      {(credits.usage.storageUsedBytes / (1024 * 1024 * 1024)).toFixed(2)} / {(credits.limits.maxStorageBytes / (1024 * 1024 * 1024)).toFixed(1)} GB
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-surface-700 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-purple-500 rounded-full transition-all duration-500"
                      style={{ width: `${Math.min(100, (credits.usage.storageUsedBytes / credits.limits.maxStorageBytes) * 100)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* User — always visible at bottom */}
        <div className="p-4 border-t border-surface-700 shrink-0">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-primary-500 to-primary-700 flex items-center justify-center text-sm font-bold shadow-lg shadow-primary-500/20 shrink-0">
              {user?.name?.charAt(0)?.toUpperCase() || 'U'}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate text-surface-100">{user?.name}</p>
              <p className="text-xs text-surface-400 truncate">{user?.email}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full text-sm text-surface-400 hover:text-white transition-colors py-2 rounded-lg hover:bg-surface-700/50"
          >
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main — only this content area scrolls */}
      <main className="flex-1 overflow-y-auto">
        <div className="max-w-6xl mx-auto p-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
};

export default Layout;
