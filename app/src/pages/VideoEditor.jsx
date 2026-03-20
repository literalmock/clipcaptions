import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import api from '../api/axios';
import Toolbar from '../components/editor/Toolbar';
import VideoCanvas from '../components/editor/VideoCanvas';
import CaptionPropertiesPanel from '../components/editor/CaptionPropertiesPanel';
import Timeline from '../components/editor/Timeline';
import {
  DEFAULT_STYLE,
  findActiveSubtitle,
  generateSeedSubtitles,
  normalizeSubtitle,
  normalizeToLatin,
  parseSrtToSubtitles,
  positionToYPct,
  subtitlesToAss,
  subtitlesToSrt,
} from '../utils/subtitles';
import { downloadSRT } from '../utils/exportSRT';
import { clientSideExport, downloadBlob } from '../export/clientExport';

const SEED_DURATION = 12;

const VideoEditor = () => {
  const { id } = useParams();
  const videoRef = useRef(null);

  const [video, setVideo] = useState(null);
  const [subtitles, setSubtitles] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [needsDurationSync, setNeedsDurationSync] = useState(false);
  const [isVertical, setIsVertical] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [retranscribing, setRetranscribing] = useState(false);
  const [exportPhase, setExportPhase] = useState('');
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);

  const selectedSubtitle = useMemo(
    () => subtitles.find((s) => s.id === selectedId) || subtitles[0] || null,
    [subtitles, selectedId]
  );

  const activeSubtitle = useMemo(
    () => findActiveSubtitle(subtitles, currentTime),
    [subtitles, currentTime]
  );

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        const { data } = await api.get(`/video/status/${id}`);
        setVideo(data.video);

        if (data.video.status === 'failed') {
          setSubtitles([]);
          setSelectedId(null);
          setNeedsDurationSync(false);
          setError(data.video.errorMessage || 'Transcription failed');
          return;
        }

        // Prefer captionsJson (has word-level data) over SRT-only
        let parsed;
        if (Array.isArray(data.video.captionsJson) && data.video.captionsJson.length > 0) {
          parsed = data.video.captionsJson.map((cap, i) => normalizeSubtitle({
            ...cap,
            id: cap.id ?? i + 1,
          }, i));
        } else if (data.video.subtitleSrt) {
          parsed = parseSrtToSubtitles(data.video.subtitleSrt);
        } else if (data.video.transcription) {
          parsed = generateSeedSubtitles(data.video.transcription || '', SEED_DURATION);
        } else {
          parsed = [];
        }

        setSubtitles(parsed);
        setSelectedId(parsed[0]?.id || null);
        setNeedsDurationSync(!data.video.subtitleSrt && !data.video.captionsJson && parsed.length > 0);
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to load video');
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  useEffect(() => {
    let raf;
    const tick = () => {
      const v = videoRef.current;
      if (v && !v.paused) setCurrentTime(v.currentTime);
      raf = requestAnimationFrame(tick);
    };
    if (isPlaying) raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowLeft') {
        seek(Math.max(0, (videoRef.current?.currentTime || 0) - 5));
      } else if (e.code === 'ArrowRight') {
        seek(Math.min(duration, (videoRef.current?.currentTime || 0) + 5));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [duration]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().then(() => setIsPlaying(true)).catch(() => { });
    } else {
      v.pause();
      setIsPlaying(false);
    }
  }, []);

  const seek = useCallback((t) => {
    const v = videoRef.current;
    if (v) {
      v.currentTime = t;
      setCurrentTime(t);
    }
  }, []);

  const updateSubtitle = useCallback((uid, patch) => {
    setSubtitles((prev) =>
      prev
        .map((s) => {
          if (s.id !== uid) return s;
          const merged = {
            ...s,
            ...patch,
            text: patch.text !== undefined ? normalizeToLatin(patch.text) : s.text,
          };
          // Ensure words/effect survive through normalizeSubtitle
          if (s.words && !patch.words) merged.words = s.words;
          if (s.effect && !patch.effect && patch.effect !== 'none') merged.effect = s.effect || merged.effect;
          return normalizeSubtitle(merged);
        })
        .sort((a, b) => a.start - b.start)
    );
  }, []);

  const updateSubtitleStyle = useCallback((uid, patch) => {
    setSubtitles((prev) =>
      prev.map((s) => {
        const merged = { ...s.style, ...patch };
        if (patch.position && patch.position !== 'custom') {
          merged.yPct = positionToYPct(patch.position);
          merged.xPct = 0.5;
        }
        return normalizeSubtitle({ ...s, style: merged });
      })
    );
  }, []);

  const addSubtitle = useCallback(() => {
    const last = subtitles[subtitles.length - 1];
    const start = last ? Math.min(duration || 9999, last.end + 0.2) : 0;
    const end = Math.min(duration || start + 2, start + 2);
    const next = normalizeSubtitle({
      id: Date.now(),
      start,
      end,
      text: 'new caption',
      style: selectedSubtitle?.style || DEFAULT_STYLE,
    });
    setSubtitles((prev) => [...prev, next].sort((a, b) => a.start - b.start));
    setSelectedId(next.id);
  }, [subtitles, duration, selectedSubtitle]);

  const deleteSubtitle = useCallback(
    (uid) => {
      setSubtitles((prev) => {
        const next = prev.filter((s) => s.id !== uid);
        if (selectedId === uid) setSelectedId(next[0]?.id || null);
        return next;
      });
    },
    [selectedId]
  );

  const handleLoadedMetadata = useCallback((nativeW, nativeH) => {
    const v = videoRef.current;
    if (!v) return;
    const d = v.duration || 0;
    setDuration(d);

    if (nativeW && nativeH) setIsVertical(nativeH > nativeW);

    if (!needsDurationSync || !subtitles.length || !d) return;
    const ratio = d / SEED_DURATION;
    setSubtitles((prev) =>
      prev.map((s) => normalizeSubtitle({ ...s, start: s.start * ratio, end: Math.min(d, s.end * ratio) }))
    );
    setNeedsDurationSync(false);
  }, [needsDurationSync, subtitles.length]);

  const handleRetranscribe = useCallback(async () => {
    if (!video?._id || retranscribing) return;
    if (!window.confirm('Re-generate captions? This will overwrite your current captions.')) return;

    try {
      setRetranscribing(true);
      setError('');
      await api.post(`/video/${video._id}/retranscribe`, {});

      const poll = setInterval(async () => {
        try {
          const { data } = await api.get(`/video/status/${video._id}`);
          if (data.video.status === 'completed') {
            clearInterval(poll);
            setRetranscribing(false);
            const parsed = data.video.subtitleSrt ? parseSrtToSubtitles(data.video.subtitleSrt) : [];
            setSubtitles(parsed);
            setSelectedId(parsed[0]?.id || null);
          } else if (data.video.status === 'failed') {
            clearInterval(poll);
            setRetranscribing(false);
            setSubtitles([]);
            setSelectedId(null);
            setError(data.video.errorMessage || 'Re-transcription failed');
          }
        } catch {
          // keep polling
        }
      }, 3000);
    } catch (err) {
      setRetranscribing(false);
      setError(err.response?.data?.message || 'Failed to start re-transcription');
    }
  }, [video, retranscribing]);

  const handleExportSRT = useCallback(() => {
    if (!subtitles || subtitles.length === 0) {
      setError('No captions to export');
      return;
    }
    try {
      const normalized = subtitles
        .map((s, i) => normalizeSubtitle({ ...s, id: i + 1 }, i))
        .sort((a, b) => a.start - b.start);
      const filename = video?.title ? `${video.title}.srt` : 'subtitles.srt';
      downloadSRT(normalized, filename);
      setError('');
    } catch (err) {
      setError(`Failed to export SRT: ${err.message}`);
    }
  }, [subtitles, video]);

  const handleQuickExport = useCallback(async () => {
    if (!subtitles.length) return;
    const v = videoRef.current;
    if (!v) return;

    setExporting(true);
    setExportProgress(0);
    setError('');

    // Pause video first so we can restart it from t=0 inside the export
    v.pause();
    setIsPlaying(false);

    try {
      const normalized = subtitles
        .map((s, i) => normalizeSubtitle({ ...s, id: i + 1, text: normalizeToLatin(s.text) }, i))
        .sort((a, b) => a.start - b.start);

      const blob = await clientSideExport({
        videoElement: v,
        subtitles: normalized,
        onProgress: setExportProgress,
      });

      const filename = video?.title
        ? `${video.title.replace(/[^a-z0-9]/gi, '_')}-quicksubs.webm`
        : `quicksubs-${Date.now()}.webm`;

      downloadBlob(blob, filename);
      setExportProgress(100);
    } catch (err) {
      console.error('Quick export failed:', err);
      setError(`Quick export failed: ${err.message}`);
    } finally {
      setExporting(false);
      // Pause the video (it was played during export) and reset to start
      videoRef.current?.pause();
      setIsPlaying(false);
    }
  }, [subtitles, video]);

  const pollRef = useRef(null);
  useEffect(() => () => clearInterval(pollRef.current), []);

  const handleExport = useCallback(async () => {
    if (!video?._id || !subtitles.length) return;

    try {
      setSaving(true);
      setExportPhase('saving');
      setError('');

      const normalized = subtitles
        .map((s, i) => normalizeSubtitle({ ...s, id: i + 1, text: normalizeToLatin(s.text) }, i))
        .sort((a, b) => a.start - b.start);

      const vw = videoRef.current?.videoWidth || 1920;
      const vh = videoRef.current?.videoHeight || 1080;
      const ass = subtitlesToAss(normalized, vw, vh);
      const srt = subtitlesToSrt(normalized);

      const { data: saveData } = await api.post('/video/save-subtitles', {
        videoId: video._id,
        subtitles: normalized,
        ass,
        srt,
      });
      setVideo(saveData.video);

      setExportPhase('rendering');
      await api.post('/video/render', { videoId: video._id });

      clearInterval(pollRef.current);
      pollRef.current = setInterval(async () => {
        try {
          const { data: pollData } = await api.get(`/video/status/${video._id}`);
          setVideo(pollData.video);

          if (pollData.video.status === 'completed') {
            clearInterval(pollRef.current);
            setExportPhase('done');
            setSaving(false);
          } else if (pollData.video.status === 'failed') {
            clearInterval(pollRef.current);
            setExportPhase('');
            setError(pollData.video.errorMessage || 'Render failed');
            setSaving(false);
          }
        } catch {
          // keep polling
        }
      }, 3000);
    } catch (err) {
      setExportPhase('');
      setError(err.response?.data?.message || 'Export failed');
      setSaving(false);
    }
  }, [video, subtitles]);

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center bg-surface-900">
        <p className="text-sm text-surface-400 animate-pulse">Loading editor...</p>
      </div>
    );
  }

  if (!video) {
    return (
      <div className="h-screen flex items-center justify-center bg-surface-900">
        <p className="text-sm text-red-400">Video not found.</p>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 flex flex-col bg-surface-950 text-white overflow-hidden z-[100] w-full h-full">
      <Toolbar
        isPlaying={isPlaying}
        onTogglePlay={togglePlay}
        onExport={handleExport}
        onExportSRT={handleExportSRT}
        onQuickExport={handleQuickExport}
        saving={saving}
        exporting={exporting}
        exportPhase={exportPhase}
        outputUrl={video?.outputUrl}
        currentTime={currentTime}
        duration={duration}
        canExport={subtitles.length > 0}
      />

      {error && (
        <div className="px-4 py-2 bg-red-500/10 border-b border-red-500/30 text-xs text-red-300">
          {error}
        </div>
      )}

      {exportPhase === 'done' && !error && (
        <div className="px-4 py-2 bg-green-500/10 border-b border-green-500/30 text-xs text-green-300 flex items-center gap-2">
          <span>Export complete - subtitles burned into video.</span>
          {video?.outputUrl && (
            <a
              href={video.outputUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-green-200"
            >
              Open video
            </a>
          )}
          <button
            onClick={() => setExportPhase('')}
            className="ml-auto text-green-500 hover:text-green-300"
          >
            x
          </button>
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        <aside className="w-64 border-r border-surface-700 bg-surface-900 flex flex-col shrink-0">
          <div className="flex items-center justify-between px-3 py-2 border-b border-surface-700">
            <h3 className="text-xs font-semibold text-surface-400 uppercase tracking-wider">
              Subtitles
            </h3>
            <div className="flex items-center gap-1">
              <button
                onClick={handleRetranscribe}
                disabled={retranscribing}
                title="Re-generate captions from audio"
                className="text-[10px] px-2 py-0.5 rounded bg-surface-700 hover:bg-surface-600 text-surface-300 disabled:opacity-50 transition-colors"
              >
                {retranscribing ? '...' : '↻'}
              </button>
              <button
                onClick={addSubtitle}
                className="text-[10px] px-2 py-0.5 rounded bg-primary-600 hover:bg-primary-500 text-white transition-colors"
              >
                + Add
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-surface-800">
            {subtitles.map((sub) => (
              <button
                key={sub.id}
                onClick={() => {
                  setSelectedId(sub.id);
                  seek(sub.start);
                }}
                className={`w-full text-left px-3 py-2.5 transition-colors ${selectedId === sub.id
                    ? 'bg-primary-600/15 border-l-2 border-primary-500'
                    : 'hover:bg-surface-800 border-l-2 border-transparent'
                  }`}
              >
                <div className="text-[10px] text-surface-500 font-mono tabular-nums">
                  {sub.start.toFixed(2)}s - {sub.end.toFixed(2)}s
                </div>
                <div className="text-xs text-surface-200 truncate mt-0.5">{sub.text}</div>
              </button>
            ))}
          </div>
        </aside>

        <main className="flex-1 flex items-center justify-center bg-surface-950 p-4 min-h-0 min-w-0 relative">
          <div
            className="w-full h-full flex items-center justify-center"
            style={isVertical ? { maxWidth: '520px' } : { maxWidth: '1000px' }}
          >
            <VideoCanvas
              videoSrc={video?._id ? `${import.meta.env.VITE_API_URL || 'http://localhost:5000'}/video/source/${video._id}?variant=preview` : video.previewUrl || video.originalUrl}
              videoRef={videoRef}
              activeSubtitle={activeSubtitle}
              onLoadedMetadata={handleLoadedMetadata}
              onPause={() => setIsPlaying(false)}
              onPlay={() => setIsPlaying(true)}
              onEnded={() => setIsPlaying(false)}
              onTogglePlay={togglePlay}
              onUpdateStyle={updateSubtitleStyle}
              currentTime={currentTime}
            />
          </div>
        </main>

        <aside className="w-80 border-l border-surface-700 bg-surface-900 shrink-0 min-h-0">
          <CaptionPropertiesPanel
            subtitle={selectedSubtitle}
            onUpdateSubtitle={updateSubtitle}
            onUpdateStyle={updateSubtitleStyle}
            onDelete={deleteSubtitle}
          />
        </aside>
      </div>

      <Timeline
        subtitles={subtitles}
        selectedId={selectedId}
        currentTime={currentTime}
        duration={duration}
        isPlaying={isPlaying}
        onSelect={(idToSelect) => {
          setSelectedId(idToSelect);
          const found = subtitles.find((s) => s.id === idToSelect);
          if (found) seek(found.start);
        }}
        onSeek={seek}
        onUpdateSubtitle={updateSubtitle}
      />

      {/* ── Quick Export Progress Overlay ──────────────────────────────── */}
      {exporting && (
        <div
          style={{
            position: 'fixed', inset: 0, zIndex: 200,
            background: 'rgba(0,0,0,0.75)',
            backdropFilter: 'blur(6px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <div
            style={{
              background: '#1e2127',
              border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: 16,
              padding: '36px 40px',
              width: 360,
              boxShadow: '0 24px 64px rgba(0,0,0,0.6)',
              display: 'flex', flexDirection: 'column', gap: 20,
            }}
          >
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div
                style={{
                  width: 36, height: 36, borderRadius: 8,
                  background: 'linear-gradient(135deg, #4c6ef5, #7950f2)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                }}
              >
                <svg width="18" height="18" viewBox="0 0 20 20" fill="white">
                  <path d="M3 10a7 7 0 1114 0A7 7 0 013 10zm7-4a1 1 0 00-1 1v4l2.5 1.5a1 1 0 001-1.73L11 9.42V7a1 1 0 00-1-1z"/>
                </svg>
              </div>
              <div>
                <div style={{ fontWeight: 600, fontSize: 15, color: '#f1f3f5' }}>Exporting Video…</div>
                <div style={{ fontSize: 12, color: '#868e96', marginTop: 2 }}>
                  Video plays in real-time · do not close this tab
                </div>
              </div>
            </div>

            {/* Progress bar */}
            <div>
              <div
                style={{
                  height: 6, borderRadius: 999,
                  background: 'rgba(255,255,255,0.08)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${exportProgress}%`,
                    borderRadius: 999,
                    background: 'linear-gradient(90deg, #4c6ef5, #7950f2)',
                    transition: 'width 0.4s ease',
                  }}
                />
              </div>
              <div
                style={{
                  display: 'flex', justifyContent: 'space-between',
                  marginTop: 8, fontSize: 12, color: '#868e96',
                }}
              >
                <span>Rendering captions…</span>
                <span style={{ color: '#ced4da', fontVariantNumeric: 'tabular-nums' }}>
                  {exportProgress}%
                </span>
              </div>
            </div>

            {/* Hint */}
            <div
              style={{
                background: 'rgba(76,110,245,0.08)',
                border: '1px solid rgba(76,110,245,0.2)',
                borderRadius: 8, padding: '10px 14px',
                fontSize: 12, color: '#748ffc', lineHeight: 1.5,
              }}
            >
              💡 The exported file is a <strong>.webm</strong> — open it in Chrome,
              Firefox, or convert to MP4 with Handbrake.
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default VideoEditor;
