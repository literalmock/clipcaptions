import { useState, useEffect, useCallback, useRef } from 'react';
import api from '../api/axios';
import VideoCard from '../components/VideoCard';
import UploadZone from '../components/UploadZone';
import { useAuth } from '../context/AuthContext';

const Dashboard = () => {
  const { user } = useAuth();
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [deletingId, setDeletingId] = useState(null);
  const searchInputRef = useRef(null);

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
    fetchVideos();
    const interval = setInterval(fetchVideos, 10000);
    return () => clearInterval(interval);
  }, [fetchVideos]);

  // Command+K shortcut for search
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
      alert('Failed to delete video: ' + (err.response?.data?.message || err.message));
      setDeletingId(null);
    }
  };

  const filteredVideos = videos.filter((v) =>
    (v.title || '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="flex flex-col h-full w-full relative">
      
      {/* Top Bar */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 shrink-0 mb-6">
        <div className="flex items-center h-[32px] md:h-[72px]">
          <h2 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">Home</h2>
        </div>

        {/* Search Bar */}
        <div className="relative w-full md:max-w-md group">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
            <svg className="h-4 w-4 text-[var(--text-secondary)] group-focus-within:text-[var(--accent-primary)] transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </div>
          <input
            ref={searchInputRef}
            type="text"
            className="w-full bg-[var(--bg-input)] border border-[var(--border-subtle)] focus:border-[var(--accent-primary)] rounded-xl py-2.5 pl-10 pr-12 text-[14px] text-[var(--text-primary)] placeholder-[var(--text-tertiary)] outline-none transition-[var(--transition-fast)] focus:ring-4 ring-[var(--accent-glow)] shadow-inner"
            placeholder="Search videos..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
            <span className="hidden md:inline-flex text-[10px] font-mono text-[var(--text-tertiary)] border border-[var(--border-subtle)] rounded px-1.5 py-0.5 shadow-sm bg-[var(--bg-primary)]">
              ⌘K
            </span>
          </div>
        </div>
        
        {/* Empty block to maintain center justification for search bar on desktop */}
        <div className="w-16 hidden md:block"></div>
      </header>

      {/* Main Content */}
      <div className="flex-1 space-y-10 pb-12">
        {/* Upload Dropzone */}
        <section>
          <UploadZone onUploadComplete={(video) => {
            setVideos((prev) => [video, ...prev]);
          }} />
        </section>

        {/* Recent Videos Header */}
        <section>
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-xl font-bold text-[var(--text-primary)]">Recent Projects</h3>
            <span className="text-[13px] font-medium text-[var(--text-secondary)] bg-[var(--bg-card)] px-3 py-1 rounded-full border border-[var(--border-subtle)] shadow-[var(--shadow-sm)]">
              {filteredVideos.length} Total
            </span>
          </div>

          {/* Grid */}
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="bg-[var(--bg-card)] rounded-[16px] border border-[var(--border-subtle)] overflow-hidden">
                  <div className="aspect-video bg-[var(--bg-card-hover)] animate-pulse" />
                  <div className="p-4 space-y-3">
                    <div className="h-4 bg-[var(--bg-card-hover)] rounded animate-pulse w-3/4" />
                    <div className="h-3 bg-[var(--bg-card-hover)] rounded animate-pulse w-1/2" />
                    <div className="pt-2">
                       <div className="h-8 bg-[var(--bg-card-hover)] rounded-[8px] animate-pulse w-full" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : filteredVideos.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-24 bg-[var(--bg-card)] rounded-[20px] border border-[var(--border-subtle)] border-dashed shadow-sm">
              <div className="w-16 h-16 rounded-full bg-[var(--bg-card-hover)] flex items-center justify-center mb-4 text-[var(--text-tertiary)]">
                <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
              </div>
              <h3 className="text-[16px] font-bold text-[var(--text-primary)] mb-1">No videos found</h3>
              <p className="text-[13px] text-[var(--text-secondary)] max-w-sm text-center">
                {search ? "We couldn't find any videos matching your search." : "Upload your first video above to generate beautiful AI captions."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {filteredVideos.map((video) => (
                <VideoCard key={video._id} video={video} onDelete={handleDeleteClick} />
              ))}
            </div>
          )}
        </section>
      </div>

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
                className="px-4 py-2.5 text-[13px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-input)] rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button 
                onClick={executeDelete}
                className="px-4 py-2.5 text-[13px] font-semibold text-white bg-[var(--error)] hover:bg-[#b91c1c] rounded-xl shadow-sm transition-colors"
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
