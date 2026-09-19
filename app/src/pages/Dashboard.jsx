import { useState, useEffect, useCallback, useRef } from 'react';
import api from '../api/axios';
import VideoCard from '../components/VideoCard';
import UploadZone from '../components/UploadZone';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/ui/toastContext';

import { motion, AnimatePresence } from 'framer-motion';

const Blob = ({ style, animate, transition }) => (
  <motion.div
    style={{ position: 'absolute', filter: 'blur(80px)', zIndex: 0, pointerEvents: 'none', ...style }}
    animate={animate}
    transition={transition}
  />
);

const Dashboard = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [deletingId, setDeletingId] = useState(null);
  const searchInputRef = useRef(null);

  const [accessChecked, setAccessChecked] = useState(false);
  const [hasAccess, setHasAccess] = useState(false);
  const [accessError, setAccessError] = useState(null);
  const [usage, setUsage] = useState(null);
  const [limits, setLimits] = useState(null);
  const [inviteCode, setInviteCode] = useState('');
  const [inviteError, setInviteError] = useState('');
  const [inviteLoading, setInviteLoading] = useState(false);

  const fetchVideos = useCallback(async () => {
    try {
      const { data } = await api.get('/video/list');
      setVideos(data.videos);
    } catch (err) {
      console.error('Failed to fetch videos:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user?.email) return;
    const checkAccess = async () => {
      try {
        setAccessError(null);
        const { data } = await api.post('/api/invite/check-access', { email: user.email });
        if (data.hasAccess) {
          setHasAccess(true);
          setUsage(data.usage);
          setLimits(data.limits);
          fetchVideos();
        } else {
          setHasAccess(false);
          setLoading(false);
        }
        setAccessChecked(true); // Only mark checked on successful server response
      } catch (err) {
        console.error('Failed to check access', err);
        setLoading(false);
        if (err.response?.status === 429) {
          setAccessError('You are making requests too quickly. Please wait a moment and try again.');
        } else {
          setAccessError('Failed to connect to the server. Please check your internet connection.');
        }
      }
    };
    checkAccess();
  }, [user?.email, fetchVideos]);

  useEffect(() => {
    if (!hasAccess) return;
    const interval = setInterval(fetchVideos, 10000);
    return () => clearInterval(interval);
  }, [hasAccess, fetchVideos]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleDeleteClick = (videoId) => {
    setDeletingId(videoId);
  };

  const executeDelete = async () => {
    if (!deletingId) return;
    try {
      await api.delete(`/video/${deletingId}`);
      setVideos((prev) => prev.filter((v) => v._id !== deletingId));
      setDeletingId(null);
    } catch (err) {
      toast({ tone: 'error', title: "Couldn't delete the project", description: err.response?.data?.message || err.message });
      setDeletingId(null);
    }
  };

  const handleInviteSubmit = async (e) => {
    e.preventDefault();
    if (!inviteCode.trim()) {
      setInviteError('Please enter a code');
      return;
    }
    setInviteLoading(true);
    setInviteError('');
    try {
      const { data } = await api.post('/api/invite/validate', { code: inviteCode, email: user.email });
      if (data.success) {
        setHasAccess(true);
        setUsage(data.user?.usage || { videosToday: 0, exportsToday: 0 });
        setLimits(data.limits);
        fetchVideos();
      }
    } catch (err) {
      setInviteError(err.response?.data?.message || err.message || 'Validation failed');
    } finally {
      setInviteLoading(false);
    }
  };

  const filteredVideos = videos.filter((v) =>
    (v.title || '').toLowerCase().includes(search.toLowerCase())
  );

  const containerVariants = {
    hidden: { opacity: 0 },
    show: { opacity: 1, transition: { staggerChildren: 0.1 } }
  };
  const itemVariants = {
    hidden: { opacity: 0, y: 20 },
    show: { opacity: 1, y: 0, transition: { type: 'spring', stiffness: 300, damping: 24 } }
  };

  return (
    <div className="flex flex-col h-full w-full relative z-10">
      {/* Premium Background Elements */}
      <Blob 
        style={{ top: '-10%', left: '-5%', width: 500, height: 500, borderRadius: '50%', background: 'radial-gradient(circle, rgba(99,102,241,0.12) 0%, transparent 70%)' }} 
        animate={{ scale: [1, 1.1, 1], opacity: [0.5, 0.8, 0.5] }} 
        transition={{ duration: 8, repeat: Infinity, ease: 'easeInOut' }} 
      />
      <Blob 
        style={{ bottom: '10%', right: '-10%', width: 600, height: 600, borderRadius: '50%', background: 'radial-gradient(circle, rgba(139,92,246,0.1) 0%, transparent 70%)' }} 
        animate={{ scale: [1, 1.15, 1], opacity: [0.4, 0.7, 0.4] }} 
        transition={{ duration: 10, repeat: Infinity, ease: 'easeInOut' }} 
      />
      <div style={{
        position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: -1,
        backgroundImage: 'url("data:image/svg+xml,%3Csvg viewBox=\'0 0 256 256\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cfilter id=\'noise\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'0.9\' numOctaves=\'4\' stitchTiles=\'stitch\'/%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23noise)\' opacity=\'0.03\'/%3E%3C/svg%3E")',
        opacity: 0.5,
      }} />

      {/* Top Bar */}
      <motion.header 
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="flex flex-col md:flex-row md:items-center justify-between gap-4 shrink-0 mb-8 relative z-10"
      >
        <div className="flex items-center h-[32px] md:h-[72px]">
          <h2 className="text-3xl font-extrabold bg-clip-text text-transparent bg-gradient-to-r from-indigo-400 to-purple-400 tracking-tight">Dashboard</h2>
        </div>

        {/* Search Bar */}
        <div className="relative w-full md:max-w-md group">
          <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
            <svg className="h-5 w-5 text-[var(--text-secondary)] group-focus-within:text-indigo-400 transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </div>
          <input
            ref={searchInputRef}
            type="text"
            className="w-full bg-[var(--bg-card)]/60 backdrop-blur-md border border-[var(--border-subtle)] focus:border-indigo-500 rounded-2xl py-3 pl-12 pr-12 text-[14.5px] text-[var(--text-primary)] placeholder-[var(--text-tertiary)] outline-none transition-all focus:ring-4 ring-indigo-500/20 shadow-sm"
            placeholder="Search projects..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            disabled={!hasAccess}
          />
          <div className="absolute inset-y-0 right-0 pr-4 flex items-center pointer-events-none">
            <span className="hidden md:inline-flex text-[11px] font-mono text-[var(--text-tertiary)] border border-[var(--border-subtle)] rounded-md px-2 py-1 shadow-sm bg-[var(--bg-primary)]/50 backdrop-blur-sm">
              ⌘K
            </span>
          </div>
        </div>
        
        {/* Empty block to maintain center justification for search bar on desktop */}
        <div className="w-16 hidden md:block"></div>
      </motion.header>

      {/* Main Content */}
      <div className={`flex-1 space-y-10 pb-12 transition-all duration-500 relative z-10 ${!hasAccess ? 'opacity-20 pointer-events-none select-none blur-md' : ''}`}>
        {/* Upload Dropzone */}
        <motion.section 
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5, delay: 0.1 }}
        >
          <UploadZone onUploadComplete={(video) => {
            setVideos((prev) => [video, ...prev]);
            api.get(`/api/invite/usage?email=${user?.email}`).then(({ data }) => {
              if (data.success) {
                setUsage(data.usage);
                setLimits(data.limits);
              }
            }).catch(console.error);
          }} />
        </motion.section>

        {/* Recent Videos Header */}
        <section>
          <motion.div 
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.4, delay: 0.2 }}
            className="flex items-center justify-between mb-6"
          >
            <h3 className="text-xl font-bold text-[var(--text-primary)] flex items-center gap-3">
              <span className="w-8 h-8 rounded-lg bg-indigo-500/10 flex items-center justify-center text-indigo-400">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" /></svg>
              </span>
              Recent Projects
            </h3>
            <span className="text-[13px] font-semibold text-indigo-300 bg-indigo-500/10 border border-indigo-500/20 px-3 py-1.5 rounded-full shadow-sm backdrop-blur-md">
              {filteredVideos.length} Total
            </span>
          </motion.div>

          {/* Grid */}
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="bg-[var(--bg-card)]/50 backdrop-blur-xl rounded-[20px] border border-[var(--border-subtle)] overflow-hidden shadow-sm">
                  <div className="aspect-video bg-[var(--bg-card-hover)]/50 animate-pulse" />
                  <div className="p-5 space-y-3">
                    <div className="h-4 bg-[var(--bg-card-hover)] rounded animate-pulse w-3/4" />
                    <div className="h-3 bg-[var(--bg-card-hover)] rounded animate-pulse w-1/2" />
                    <div className="pt-3">
                       <div className="h-9 bg-[var(--bg-card-hover)] rounded-xl animate-pulse w-full" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : filteredVideos.length === 0 ? (
            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex flex-col items-center justify-center py-28 bg-[var(--bg-card)]/40 backdrop-blur-md rounded-[24px] border border-[var(--border-subtle)] border-dashed shadow-sm"
            >
              <div className="w-20 h-20 rounded-2xl bg-indigo-500/10 flex items-center justify-center mb-5 text-indigo-400 shadow-[0_0_30px_rgba(99,102,241,0.15)]">
                <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
              </div>
              <h3 className="text-[18px] font-extrabold text-[var(--text-primary)] mb-2">No projects found</h3>
              <p className="text-[14px] text-[var(--text-secondary)] max-w-sm text-center leading-relaxed">
                {search ? "We couldn't find any videos matching your search query." : "Upload your first video above to generate beautiful AI captions."}
              </p>
            </motion.div>
          ) : (
            <motion.div 
              variants={containerVariants}
              initial="hidden"
              animate="show"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6"
            >
              <AnimatePresence mode="popLayout">
                {filteredVideos.map((video) => (
                  <motion.div key={video._id} variants={itemVariants} layout exit={{ opacity: 0, scale: 0.9 }}>
                    <VideoCard video={video} onDelete={handleDeleteClick} />
                  </motion.div>
                ))}
              </AnimatePresence>
            </motion.div>
          )}
        </section>
      </div>

      {/* Error Overlay */}
      {accessError && !hasAccess && (
        <div className="absolute inset-0 z-50 flex items-center justify-center -m-8 p-8" style={{ minHeight: 'calc(100vh - 64px)' }}>
          <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-8 max-w-md w-full shadow-[0_0_50px_rgba(0,0,0,0.8)] relative overflow-hidden animate-in fade-in zoom-in-95 duration-300">
            <div className="absolute top-0 left-0 w-full h-1 bg-[var(--error)]"></div>
            <div className="w-12 h-12 rounded-full flex items-center justify-center mb-5 text-[var(--error)] bg-[var(--error)]/10 border border-[var(--error)]/20">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            </div>
            <h2 className="text-2xl font-bold text-[var(--text-primary)] mb-2">Connection Error</h2>
            <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed mb-6">
              {accessError}
            </p>
            <button
              onClick={() => window.location.reload()}
              className="w-full font-bold rounded-xl py-3.5 shadow-sm text-white bg-[var(--error)] hover:bg-[#b91c1c] transition-colors cursor-pointer"
            >
              Retry Connection
            </button>
          </div>
        </div>
      )}

      {/* Beta Access Required Overlay */}
      {accessChecked && !hasAccess && (
        <div className="absolute inset-0 z-40 flex items-center justify-center -m-8 p-8" style={{ minHeight: 'calc(100vh - 64px)' }}>
          <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-8 max-w-md w-full shadow-[0_0_50px_rgba(0,0,0,0.8)] relative overflow-hidden animate-in fade-in zoom-in-95 duration-300">
            <div className="absolute top-0 left-0 w-full h-1 bg-[var(--accent-primary)]"></div>
            <div className="w-12 h-12 rounded-full flex items-center justify-center mb-5 text-[var(--accent-primary)] bg-[var(--accent-glow)] border border-[var(--border-subtle)]">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
              </svg>
            </div>
            <h2 className="text-2xl font-bold text-[var(--text-primary)] mb-2">Beta Access Required</h2>
            <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed mb-6">
              Clip Captions is currently in private beta. Please enter your invite code to activate your account and start generating captions.
            </p>
            <form onSubmit={handleInviteSubmit} className="space-y-4">
              <div>
                <input
                  type="text"
                  placeholder="QS-XXXXXX"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  className="w-full bg-[var(--bg-input)] border border-[var(--border-subtle)] focus:border-[var(--accent-primary)] rounded-xl px-4 py-3.5 text-[var(--text-primary)] outline-none font-mono uppercase tracking-widest transition-colors focus:ring-4 focus:ring-[var(--accent-glow)]"
                />
                {inviteError && (
                  <p className="text-[var(--error)] text-[12px] font-medium mt-2 flex items-center gap-1.5">
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                    {inviteError}
                  </p>
                )}
              </div>
              <button
                type="submit"
                disabled={inviteLoading}
                className="w-full font-bold rounded-xl py-3.5 shadow-[0_4px_14px_var(--accent-glow)] text-white transition-all hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50 disabled:hover:scale-100 flex items-center justify-center gap-2 cursor-pointer"
                style={{ background: 'var(--accent-gradient)' }}
              >
                {inviteLoading ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                ) : (
                  'Unlock Access'
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Custom Delete Confirmation Modal */}
      {deletingId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-6 max-w-sm w-full shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="w-12 h-12 rounded-full bg-[var(--error)]/10 flex items-center justify-center mb-4 text-[var(--error)]">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            </div>
            <h3 className="text-lg font-bold text-[var(--text-primary)] mb-2">Delete Project?</h3>
            <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed mb-6">
              This action cannot be undone. This will permanently delete the video and its generated captions from our servers.
            </p>
            <div className="flex gap-3 justify-end">
              <button 
                onClick={() => setDeletingId(null)}
                className="px-4 py-2.5 text-[13px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-input)] rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button 
                onClick={executeDelete}
                className="px-4 py-2.5 text-[13px] font-semibold text-white bg-[var(--error)] hover:bg-[#b91c1c] rounded-xl shadow-sm transition-colors cursor-pointer"
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Dashboard;
