// Projects — what you have, what is still being worked on, and one way in.
//
// The upload dropzone no longer fills the top of the page for someone with
// thirty projects: New project is a button, and the dropzone is what an empty
// page shows. Work in progress gets its own strip with the stage it is in.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Plus, Loader2, AlertCircle, Film, KeyRound } from 'lucide-react';
import api from '../api/axios';
import VideoCard from '../components/VideoCard';
import { projectState } from '../lib/projectState';
import UploadZone from '../components/UploadZone';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { Skeleton } from '../components/ui/Status';
import { useAuth } from '../context/useAuth';
import { useToast } from '../components/ui/toastContext';

const POLL_MS = 5000;
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'transcribing', label: 'In progress' },
  { id: 'ready', label: 'Ready' },
  { id: 'exported', label: 'Exported' },
  { id: 'failed', label: 'Failed' },
];

const Dashboard = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [deleting, setDeleting] = useState(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const searchRef = useRef(null);

  const [accessChecked, setAccessChecked] = useState(false);
  const [hasAccess, setHasAccess] = useState(false);
  const [accessError, setAccessError] = useState(null);
  const [inviteCode, setInviteCode] = useState('');
  const [inviteError, setInviteError] = useState('');
  const [inviteLoading, setInviteLoading] = useState(false);

  const fetchVideos = useCallback(async () => {
    try {
      const { data } = await api.get('/video/list');
      setVideos(data.videos || []);
    } catch {
      // The list on screen stays; a failure on a timer is not worth a toast.
    } finally {
      setLoading(false);
    }
  }, []);

  const checkAccess = useCallback(async () => {
    if (!user?.email) return;
    try {
      setAccessError(null);
      const { data } = await api.post('/api/invite/check-access', { email: user.email });
      setHasAccess(Boolean(data.hasAccess));
      setAccessChecked(true);
      if (data.hasAccess) fetchVideos();
      else setLoading(false);
    } catch (err) {
      setLoading(false);
      setAccessError(err.response?.status === 429
        ? 'Too many requests in a row. Wait a moment and try again.'
        : "We couldn't reach the server. Check your connection and try again.");
    }
  }, [user?.email, fetchVideos]);

  useEffect(() => { checkAccess(); }, [checkAccess]);

  const inProgress = useMemo(() => videos.filter((v) => projectState(v) === 'transcribing'), [videos]);

  // Poll only while something is actually being transcribed, and only while
  // someone is looking at the tab.
  useEffect(() => {
    if (!hasAccess || inProgress.length === 0) return;
    let timer = setTimeout(function tick() {
      if (!document.hidden) fetchVideos();
      timer = setTimeout(tick, POLL_MS);
    }, POLL_MS);
    const onVisible = () => { if (!document.hidden) fetchVideos(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [hasAccess, inProgress.length, fetchVideos]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const counts = useMemo(() => {
    const out = { all: videos.length, transcribing: 0, ready: 0, exported: 0, failed: 0 };
    for (const v of videos) out[projectState(v)] += 1;
    return out;
  }, [videos]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return videos.filter((v) => {
      if (filter !== 'all' && projectState(v) !== filter) return false;
      return !q || (v.title || '').toLowerCase().includes(q);
    });
  }, [videos, filter, search]);

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusyDelete(true);
    try {
      await api.delete(`/video/${deleting._id}`);
      setVideos((prev) => prev.filter((v) => v._id !== deleting._id));
      setDeleting(null);
    } catch (err) {
      toast({ tone: 'error', title: "Couldn't delete the project", description: err.response?.data?.message || err.message });
    } finally {
      setBusyDelete(false);
    }
  };

  const retry = async (video) => {
    try {
      await api.post(`/video/${video._id}/retranscribe`, {});
      toast({ tone: 'info', title: 'Transcribing again', description: video.title });
      fetchVideos();
    } catch (err) {
      toast({ tone: 'error', title: "Couldn't start it again", description: err.response?.data?.message || err.message });
    }
  };

  const submitInvite = async (e) => {
    e.preventDefault();
    if (!inviteCode.trim()) { setInviteError('Enter your plan code.'); return; }
    setInviteLoading(true);
    setInviteError('');
    try {
      const { data } = await api.post('/api/invite/validate', { code: inviteCode, email: user.email });
      if (data.success) { setHasAccess(true); fetchVideos(); }
    } catch (err) {
      setInviteError(err.response?.data?.message || 'That code was not accepted.');
    } finally {
      setInviteLoading(false);
    }
  };

  /* ── Can't reach the server ────────────────────────────────────────────── */
  if (accessError) {
    return (
      <div className="pj-gate">
        <div className="pj-gate-card">
          <span className="pj-gate-icon is-error"><AlertCircle size={20} /></span>
          <b>We can't reach the server</b>
          <p>{accessError}</p>
          <Button variant="primary" onClick={checkAccess}>Try again</Button>
        </div>
      </div>
    );
  }

  /* ── Account on hold (suspended); a plan code can restore it ─────────────── */
  if (accessChecked && !hasAccess) {
    return (
      <div className="pj-gate">
        <form className="pj-gate-card" onSubmit={submitInvite}>
          <span className="pj-gate-icon"><KeyRound size={20} /></span>
          <b>Your account is on hold</b>
          <p>Contact <a href="mailto:hello@clipcaptions.video">hello@clipcaptions.video</a> to restore it, or enter a plan code if you have one.</p>
          <input
            id="invite-code"
            className="pj-gate-input"
            placeholder="Plan code"
            aria-label="Plan code"
            value={inviteCode}
            onChange={(e) => { setInviteCode(e.target.value.toUpperCase()); setInviteError(''); }}
            autoComplete="off"
            aria-invalid={Boolean(inviteError)}
          />
          {inviteError && <span className="pj-gate-error" role="alert">{inviteError}</span>}
          <Button type="submit" variant="primary" loading={inviteLoading}>Apply code</Button>
        </form>
      </div>
    );
  }

  /* ── Projects ──────────────────────────────────────────────────────────── */
  return (
    <div className="pj-page">
      <header className="pj-head">
        <div>
          <h2>Projects</h2>
          <p className="pj-sub">
            {loading ? 'Loading…'
              : videos.length === 0 ? 'Nothing here yet'
              : `${videos.length} project${videos.length === 1 ? '' : 's'}${inProgress.length ? ` · ${inProgress.length} transcribing` : ''}`}
          </p>
        </div>
        <div className="pj-head-actions">
          <div className="pj-search">
            <Search size={15} aria-hidden />
            <input
              id="project-search"
              ref={searchRef}
              type="search"
              placeholder="Search projects"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search projects"
            />
            <kbd>{isMac ? '⌘K' : 'Ctrl K'}</kbd>
          </div>
          <Link to="/upload" className="ui-btn ui-btn--primary ui-btn--lg">
            <Plus size={16} aria-hidden /> New project
          </Link>
        </div>
      </header>

      {videos.length > 0 && (
        <div className="pj-filters" role="group" aria-label="Filter projects">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`pj-chip${filter === f.id ? ' is-on' : ''}`}
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              disabled={f.id !== 'all' && counts[f.id] === 0}
            >
              {f.label} <em>{counts[f.id]}</em>
            </button>
          ))}
        </div>
      )}

      {inProgress.length > 0 && (
        <section className="pj-progress" aria-label="Being transcribed">
          {inProgress.map((v) => (
            <Link key={v._id} to={`/editor/${v._id}`} className="pj-progress-row">
              <Loader2 size={16} className="ui-spin" aria-hidden />
              <span className="pj-progress-title">{v.title || 'Untitled project'}</span>
              <span className="pj-progress-stage">
                {v.status === 'queued' || v.status === 'uploading' ? 'Waiting for a transcriber' : 'Transcribing and timing every word'}
              </span>
              <span className="pj-progress-open">Open</span>
            </Link>
          ))}
        </section>
      )}

      {loading ? (
        <div className="pj-grid">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="pc-card is-skeleton">
              <Skeleton height={150} radius={0} />
              <div className="pc-body">
                <Skeleton width="70%" height={13} />
                <Skeleton width="45%" height={11} />
              </div>
            </div>
          ))}
        </div>
      ) : videos.length === 0 ? (
        <div className="pj-empty">
          <UploadZone onUploadComplete={(v) => setVideos((prev) => [v, ...prev])} />
        </div>
      ) : shown.length === 0 ? (
        <div className="pj-none">
          <span className="pj-none-icon"><Film size={20} /></span>
          <b>No projects match</b>
          <span>{search ? `Nothing titled “${search}”.` : 'Nothing in this filter yet.'}</span>
          <Button variant="secondary" onClick={() => { setSearch(''); setFilter('all'); }}>Show all projects</Button>
        </div>
      ) : (
        <div className="pj-grid">
          {shown.map((v) => (
            <VideoCard key={v._id} video={v} onDelete={setDeleting} onRetry={retry} />
          ))}
        </div>
      )}

      <Dialog
        open={Boolean(deleting)}
        onClose={() => !busyDelete && setDeleting(null)}
        title={`Delete “${deleting?.title || 'this project'}”?`}
        description="The video, its captions and any export are removed from our servers. This can't be undone."
        actions={<>
          <Button variant="secondary" data-autofocus onClick={() => setDeleting(null)} disabled={busyDelete}>Keep it</Button>
          <Button variant="danger" onClick={confirmDelete} loading={busyDelete}>Delete</Button>
        </>}
      />
    </div>
  );
};

export default Dashboard;
