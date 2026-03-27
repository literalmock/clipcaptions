import { useState, useEffect } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';

const Layout = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [credits, setCredits] = useState(null);
  const [theme, setTheme] = useState(localStorage.getItem('theme') || 'dark');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (theme === 'light') {
      document.documentElement.classList.add('light');
    } else {
      document.documentElement.classList.remove('light');
    }
  }, [theme]);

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

  const toggleTheme = () => {
    const newTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(newTheme);
    localStorage.setItem('theme', newTheme);
    if (newTheme === 'light') {
      document.documentElement.classList.add('light');
    } else {
      document.documentElement.classList.remove('light');
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const closeMobileMenu = () => setIsMobileMenuOpen(false);

  const links = [
    { to: '/dashboard', label: 'Home', icon: (
      <svg className="w-5 h-5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
      </svg>
    )},
    { to: '/upload', label: 'Upload', icon: (
      <svg className="w-5 h-5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
      </svg>
    ) },
    { to: '/profile', label: 'Settings', icon: (
      <svg className="w-5 h-5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
    ) },
  ];

  return (
    <div className="h-[100dvh] flex flex-col md:flex-row bg-[var(--bg-primary)] text-[var(--text-primary)] font-sans overflow-hidden transition-colors duration-300">
      
      {/* Mobile Top Bar */}
      <div className="md:hidden h-[60px] flex items-center justify-between px-4 bg-[var(--bg-sidebar)] border-b border-[var(--border-subtle)] shrink-0 z-30">
        <h1 className="text-lg font-bold flex items-center gap-2">
          <span className="text-[var(--text-primary)] tracking-tight">Clip Captions</span>
          <span className="text-[var(--accent-primary)]">⚡</span>
        </h1>
        <button 
          onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          className="p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
        >
          {isMobileMenuOpen ? (
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          ) : (
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          )}
        </button>
      </div>

      {/* Mobile Overlay Backdrop */}
      {isMobileMenuOpen && (
        <div 
          className="fixed inset-0 bg-black/50 backdrop-blur-sm z-40 md:hidden animate-in fade-in duration-300"
          onClick={closeMobileMenu}
        />
      )}

      {/* Sidebar (Desktop static, Mobile off-canvas) */}
      <aside className={`fixed md:relative inset-y-0 left-0 w-[260px] h-full bg-[var(--bg-sidebar)] border-r border-[var(--border-subtle)] flex flex-col shrink-0 transition-transform duration-300 ease-in-out z-50 md:translate-x-0 ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        
        {/* Logo (Desktop only) */}
        <div className="hidden md:flex h-[72px] px-6 flex-col justify-center shrink-0 border-b border-[var(--border-light)] relative z-20 bg-[var(--bg-sidebar)]">
          <h1 className="text-xl font-bold flex items-center gap-2">
            <span className="text-[var(--text-primary)] tracking-tight">Clip Captions</span>
            <span className="text-[var(--accent-primary)]">⚡</span>
          </h1>
          <p className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider mt-0.5">
            Auto Captions
          </p>
        </div>

        {/* Mobile menu header padding */}
        <div className="md:hidden h-[60px] flex items-center px-6 border-b border-[var(--border-light)] shrink-0">
          <span className="text-[12px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest">Navigation</span>
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-3 py-6 space-y-1 overflow-y-auto w-full custom-scrollbar relative z-10">
          {links.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              onClick={closeMobileMenu}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-0 h-11 rounded-lg text-[14px] font-medium transition-[var(--transition-fast)] border-l-[3px] ${
                  isActive
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-glow)] text-[var(--accent-primary)]'
                    : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-card-hover)] hover:text-[var(--text-primary)]'
                }`
              }
            >
              {link.icon}
              {link.label}
            </NavLink>
          ))}
        </nav>

        {/* Plan Info Card */}
        {credits && (
          <div className="mx-4 mb-4 p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shrink-0 shadow-[var(--shadow-card)] relative z-10 transition-colors duration-300">
            <div className="flex items-center justify-between mb-4">
              <span className="text-[10px] uppercase font-bold tracking-widest text-[var(--accent-primary)] bg-[var(--accent-glow)] px-2 py-0.5 rounded border border-[var(--accent-border)]">
                {user?.tier || 'Beta'} Access
              </span>
            </div>
            
            <div className="space-y-4">
              {/* Uploads Limit */}
              <div>
                <div className="flex justify-between text-[11px] mb-1.5 font-medium">
                  <span className="text-[var(--text-secondary)]">Daily Uploads</span>
                  <span className="text-[var(--text-primary)] font-mono">
                    {credits.usage.videosToday} / {credits.limits.maxVideosPerDay}
                  </span>
                </div>
                <div className="h-[4px] w-full bg-[var(--bg-input)] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[var(--accent-primary)] rounded-full shadow-[0_0_8px_var(--accent-glow)]"
                    style={{ width: `${Math.min(100, (credits.usage.videosToday / credits.limits.maxVideosPerDay) * 100)}%` }}
                  />
                </div>
              </div>
              
              {/* Storage Limit */}
              {credits.usage.storageUsedBytes !== undefined && credits.limits.maxStorageBytes > 0 && (
                <div>
                  <div className="flex justify-between text-[11px] mb-1.5 font-medium">
                    <span className="text-[var(--text-secondary)]">Cloud Storage</span>
                    <span className="text-[var(--text-primary)] font-mono">
                      {(credits.usage.storageUsedBytes / (1024 * 1024 * 1024)).toFixed(1)} / {(credits.limits.maxStorageBytes / (1024 * 1024 * 1024)).toFixed(1)} GB
                    </span>
                  </div>
                  <div className="h-[4px] w-full bg-[var(--bg-input)] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[var(--warning)] rounded-full"
                      style={{ width: `${Math.min(100, (credits.usage.storageUsedBytes / credits.limits.maxStorageBytes) * 100)}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Exports Limit */}
              {credits.usage.exportsToday !== undefined && credits.limits.maxExportsPerDay !== undefined && (
                <div>
                  <div className="flex justify-between text-[11px] mb-1.5 font-medium">
                    <span className="text-[var(--text-secondary)]">Daily Exports</span>
                    <span className="text-[var(--text-primary)] font-mono">
                      {credits.usage.exportsToday} / {credits.limits.maxExportsPerDay}
                    </span>
                  </div>
                  <div className="h-[4px] w-full bg-[var(--bg-input)] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[var(--success)] shadow-[0_0_8px_var(--success)] rounded-full"
                      style={{ width: `${Math.min(100, (credits.usage.exportsToday / credits.limits.maxExportsPerDay) * 100)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* User Footer with Theme Toggle */}
        <div className="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] shrink-0 transition-colors duration-300 relative z-20">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold shadow-[var(--shadow-sm)] shrink-0 text-white" style={{ background: 'var(--accent-gradient)' }}>
              {user?.name?.charAt(0)?.toUpperCase() || 'U'}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-semibold truncate text-[var(--text-primary)] leading-tight">{user?.name}</p>
              <p className="text-[11px] text-[var(--text-secondary)] truncate">{user?.email}</p>
            </div>
          </div>
          
          <div className="flex items-center gap-2">
            <button
              onClick={toggleTheme}
              className="flex-1 px-2 py-1.5 text-[12px] font-medium text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-card-hover)] transition-colors rounded-md flex items-center justify-center gap-2 border border-[var(--border-light)]"
            >
              {theme === 'dark' ? (
                <>
                  <svg className="w-3.5 h-3.5 text-amber-400" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 2a1 1 0 011 1v1a1 1 0 11-2 0V3a1 1 0 011-1zm4 8a4 4 0 11-8 0 4 4 0 018 0zm-.464 4.95l.707.707a1 1 0 001.414-1.414l-.707-.707a1 1 0 00-1.414 1.414zm2.12-10.607a1 1 0 010 1.414l-.706.707a1 1 0 11-1.414-1.414l.707-.707a1 1 0 011.414 0zM17 11a1 1 0 100-2h-1a1 1 0 100 2h1zm-7 4a1 1 0 011 1v1a1 1 0 11-2 0v-1a1 1 0 011-1zM5.05 6.464A1 1 0 106.465 5.05l-.708-.707a1 1 0 00-1.414 1.414l.707.707zm1.414 8.486l-.707.707a1 1 0 01-1.414-1.414l.707-.707a1 1 0 011.414 1.414zM4 11a1 1 0 100-2H3a1 1 0 000 2h1z" clipRule="evenodd" />
                  </svg>
                  Light
                </>
              ) : (
                <>
                  <svg className="w-3.5 h-3.5 text-indigo-400" fill="currentColor" viewBox="0 0 20 20">
                    <path d="M17.293 13.293A8 8 0 016.707 2.707a8.001 8.001 0 1010.586 10.586z" />
                  </svg>
                  Dark
                </>
              )}
            </button>
            <button
              onClick={handleLogout}
              className="flex-1 px-2 py-1.5 text-[12px] font-medium text-[var(--error)] hover:bg-[var(--error)]/10 transition-colors rounded-md flex items-center justify-center gap-2 border border-[var(--border-light)]"
            >
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto overflow-x-hidden relative h-full">
        <div className="max-w-7xl mx-auto px-4 md:px-8 py-6 md:py-8 h-full">
          <Outlet />
        </div>
      </main>
    </div>
  );
};

export default Layout;
