/**
 * VideoEditor.jsx
 *
 * 3-column professional editor layout:
 *   [Header bar]
 *   [Icon sidebar | Caption list | Video preview | Properties panel]
 *   [Timeline]
 *
 * All existing functionality preserved — only the layout / chrome has changed.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api from '../api/axios';

import VideoCanvas from '../components/editor/VideoCanvas';
import CaptionPropertiesPanel from '../components/editor/CaptionPropertiesPanel';
import CaptionListPanel from '../components/editor/CaptionListPanel';
import Timeline from '../components/editor/Timeline';
import ExportOverlay from '../components/editor/ExportOverlay';
import { createEta } from '../editor/eta';
import { useAutosave } from '../editor/persistence';
import { useHistory } from '../editor/history';

import {
  Captions,
  Type,
  Music2,
  ArrowLeft,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Keyboard,
  Frame,
  X,
  Undo2,
  Redo2,
} from 'lucide-react';

import {
  generateSeedSubtitles,
  normalizeSubtitle,
  normalizeToLatin,
  parseSrtToSubtitles,
} from '../utils/subtitles';
import {
  findCaptionAt,
  activeWordIndexAt,
  sortCaptions,
  groupWords,
  realignWords,
  wordsOf,
  clearTemplateOverrides,
  repairLegacyStyle,
} from '@caption-engine';
import { useCoarseTime, useFrame } from '../editor/clock';
import { downloadSRT } from '../utils/exportSRT';
import { clientSideExport, downloadBlob } from '../export/clientExport';
import { forceDownloadVideo } from '../utils/download';

const SEED_DURATION = 14;

const fmt = (s) => {
  const m   = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
};

/* ─── Active word index tracker ────────────────────────────────────────────
   We need this in the VideoEditor level so we can pass it to CaptionListPanel.
   It runs a lightweight rAF that finds the currently spoken word index.
*/
const useActiveWordIndex = (activeSubtitle, videoRef) => {
  const [activeWordIndex, setActiveWordIndex] = useState(-1);
  const words = useMemo(
    () => (activeSubtitle ? wordsOf(activeSubtitle) : null),
    [activeSubtitle]
  );
  const lastRef = useRef(-1);

  useFrame(() => {
    if (!words || !videoRef.current) {
      if (lastRef.current !== -1) { lastRef.current = -1; setActiveWordIndex(-1); }
      return;
    }
    const idx = activeWordIndexAt(words, videoRef.current.currentTime);
    if (idx !== lastRef.current) { lastRef.current = idx; setActiveWordIndex(idx); }
  });

  return activeWordIndex;
};

/* ═══════════════════════════════════════════════════════════════════════════
   VideoEditor
═══════════════════════════════════════════════════════════════════════════ */
const VideoEditor = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const videoRef = useRef(null);

  const [video,          setVideo]          = useState(null);
  const [subtitles,      setSubtitles]      = useState([]);
  const [selectedId,     setSelectedId]     = useState(null);
  const [currentTime,    setCurrentTime]    = useState(0);
  const [duration,       setDuration]       = useState(0);
  const [isPlaying,      setIsPlaying]      = useState(false);
  const [needsDurationSync, setNeedsDurationSync] = useState(false);
  const [isVertical,     setIsVertical]     = useState(false);
  const [loading,        setLoading]        = useState(true);
  const [saving,         setSaving]         = useState(false);
  const [retranscribing, setRetranscribing] = useState(false);
  const [exportPhase,    setExportPhase]    = useState('');
  const [error,          setError]          = useState('');
  const [exporting,      setExporting]      = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportEta,      setExportEta]      = useState(null);
  const etaRef = useRef(createEta());
  const [activePanel,    setActivePanel]    = useState('captions'); // icon sidebar
  const [propertiesTab,  setPropertiesTab]  = useState('templates');
  const [captionStyle,   setCaptionStyle]   = useState({ template: 'classic' });
  const [showSafeZone,   setShowSafeZone]   = useState(false);
  const [waveformPeaks,  setWaveformPeaks]  = useState([]);
  const [showShortcuts,  setShowShortcuts]  = useState(false);
  const [captionsCollapsed, setCaptionsCollapsed] = useState(false);
  /* Active subtitle (playing right now) */
  const sortedSubtitles = useMemo(() => sortCaptions(subtitles), [subtitles]);

  const activeSubtitle = useMemo(
    () => findCaptionAt(sortedSubtitles, currentTime),
    [sortedSubtitles, currentTime]
  );

  /* Auto-select the playing subtitle so the canvas and properties panel stay in sync.
     When the user is actively typing in the properties panel we don’t want to hijack
     their selection, but for timeline-driven navigation this ensures the canvas always
     renders the right subtitle with up-to-date styles. */
  useEffect(() => {
    if (activeSubtitle && activeSubtitle.id !== selectedId) {
      setSelectedId(activeSubtitle.id);
    }
  }, [activeSubtitle?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Active word index (for caption list highlighting) */
  const activeWordIndex = useActiveWordIndex(activeSubtitle, videoRef);

  /* ── Saving and undo ─────────────────────────────────────────────────────
     Both start from the document as it loaded, once any legacy duration
     fix-up has run, so opening a project is neither an edit nor a save. */
  const docReady = !loading && Boolean(video) && video.status !== 'failed' && !needsDurationSync;
  const { status: saveStatus, flush: flushSave } = useAutosave({
    videoId: video?._id, subtitles, captionStyle, ready: docReady,
  });
  const { undo, redo, canUndo, canRedo } = useHistory({
    subtitles, captionStyle, setSubtitles, setCaptionStyle, ready: docReady,
  });

  /* ── Data load ───────────────────────────────────────────────────────── */
  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        const { data } = await api.get(`/video/status/${id}`);
        setVideo(data.video);

        if (data.video.status === 'failed') {
          setError(data.video.errorMessage || 'Transcription failed');
          return;
        }

        let parsed;
        if (Array.isArray(data.video.captionsJson) && data.video.captionsJson.length > 0) {
          parsed = data.video.captionsJson.map((cap, i) =>
            normalizeSubtitle({ ...cap, id: cap.id ?? i + 1 }, i)
          );
        } else if (data.video.subtitleSrt) {
          parsed = parseSrtToSubtitles(data.video.subtitleSrt);
        } else if (data.video.transcription) {
          parsed = generateSeedSubtitles(data.video.transcription || '', SEED_DURATION);
        } else {
          parsed = [];
        }

        // Older projects stored the same style object on every caption. Hoist it
        // to the project style and drop the per-caption copies, otherwise those
        // copies would override every edit made in the properties panel.
        const legacyStyle = Array.isArray(data.video.captionsJson)
          ? data.video.captionsJson.find((c) => c?.style)?.style
          : null;
        if (!data.video.captionStyle && legacyStyle) {
          parsed = parsed.map(({ style, ...rest }) => rest); // eslint-disable-line no-unused-vars
        }
        setCaptionStyle(repairLegacyStyle(data.video.captionStyle) || legacyStyle || { template: 'classic' });

        setSubtitles(parsed);
        setSelectedId(parsed[0]?.id || null);
        setNeedsDurationSync(!data.video.subtitleSrt && !data.video.captionsJson && parsed.length > 0);

        // Fetch waveform peaks (non-blocking, best-effort)
        if (data.video._id) {
          api.get(`/video/${data.video._id}/waveform`)
            .then(({ data: wd }) => setWaveformPeaks(wd.peaks || []))
            .catch(() => {});
        }
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to load video');
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  /* ── Web Audio waveform fallback (for videos without server-side peaks) ── */
  useEffect(() => {
    // Only run when we have a src but no peaks yet
    if (waveformPeaks.length > 0 || !video) return;

    let cancelled = false;
    const src = video._id
      ? `${import.meta.env.VITE_API_URL || 'http://localhost:5000'}/video/source/${video._id}?variant=preview`
      : video.previewUrl || video.originalUrl;

    if (!src) return;

    (async () => {
      try {
        const NUM_BARS = 200;
        const res = await fetch(src, { credentials: 'include' });
        if (!res.ok || cancelled) return;
        const arrayBuf = await res.arrayBuffer();
        if (cancelled) return;

        const audioCtx = new OfflineAudioContext(1, 1, 44100);
        const decoded  = await audioCtx.decodeAudioData(arrayBuf);
        if (cancelled) return;

        const data = decoded.getChannelData(0);
        const spb  = Math.max(1, Math.floor(data.length / NUM_BARS));
        const peaks = [];
        for (let i = 0; i < NUM_BARS; i++) {
          const start = i * spb;
          const end   = Math.min(start + spb, data.length);
          let max = 0;
          for (let j = start; j < end; j++) {
            const abs = Math.abs(data[j]);
            if (abs > max) max = abs;
          }
          peaks.push(max);
        }
        const maxPeak = Math.max(...peaks, 1e-6);
        if (!cancelled) setWaveformPeaks(peaks.map(p => Math.round((p / maxPeak) * 1000) / 1000));
      } catch { /* Web Audio not available or CORS blocked — silently skip */ }
    })();

    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video?._id, waveformPeaks.length]);

  /* ── currentTime: coarse React updates, canvas draws off the raw clock ── */
  useCoarseTime(videoRef, setCurrentTime, 12);

  /* ── Keyboard shortcuts ─ defined below, after helper fns ─────────────── */

  /* ── Controls ────────────────────────────────────────────────────────── */
  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) { v.play().then(() => setIsPlaying(true)).catch(() => {}); }
    else          { v.pause(); setIsPlaying(false); }
  }, []);

  const seek = useCallback((t) => {
    const v = videoRef.current;
    if (v) { v.currentTime = t; setCurrentTime(t); }
  }, []);

  /* ⌘S saves now instead of waiting for the edit to settle. */
  const handleQuickSave = useCallback(() => { flushSave(); }, [flushSave]);

  /* Back waits for the last change to reach the server. */
  const leaveEditor = useCallback(async () => {
    const saved = await flushSave();
    if (saved || window.confirm("Your latest changes couldn't be saved. Leave anyway?")) navigate('/dashboard');
  }, [flushSave, navigate]);

  /* Adjust active word start timing ±ms */
  const adjustActiveWordTiming = useCallback((delta) => {
    const v = videoRef.current;
    if (!v || !subtitles.length) return;
    const ct = v.currentTime;
    setSubtitles(prev => prev.map(sub => {
      if (!Array.isArray(sub.words) || !sub.words.length) return sub;
      if (ct < sub.start || ct > sub.end) return sub;
      const newWords = sub.words.map(w => {
        if (Math.abs(w.start - ct) < 0.3) {
          return { ...w, start: Math.max(0, w.start + delta), end: Math.max(w.start + delta + 0.05, w.end + delta) };
        }
        return w;
      });
      return normalizeSubtitle({ ...sub, words: newWords });
    }));
  }, [subtitles]);

  // Single ref that always holds the latest callbacks — populated after all
  // useCallbacks are declared so there's never a TDZ issue.
  const keyCbRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target.tagName;
      const isTyping = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) ||
                       e.target.contentEditable === 'true';

      if (e.key === '?' && !isTyping) { setShowShortcuts(s => !s); return; }
      if (e.code === 'Escape') { setShowShortcuts(false); return; }
      if (isTyping) return;

      const cb = keyCbRef.current;
      if (!cb) return;
      const v = videoRef.current;
      switch (e.code) {
        case 'Space':       e.preventDefault(); cb.togglePlay(); break;
        case 'ArrowLeft':   e.preventDefault(); if (v) cb.seek(Math.max(0, v.currentTime - (e.shiftKey ? 1 : 5))); break;
        case 'ArrowRight':  e.preventDefault(); if (v) cb.seek(Math.min(cb.duration, v.currentTime + (e.shiftKey ? 1 : 5))); break;
        case 'KeyJ':        if (v) cb.seek(Math.max(0, v.currentTime - 10)); break;
        case 'KeyK':        cb.togglePlay(); break;
        case 'KeyL':        if (v) cb.seek(Math.min(cb.duration, v.currentTime + 10)); break;
        case 'KeyS':        if (e.metaKey || e.ctrlKey) { e.preventDefault(); cb.handleQuickSave?.(); } break;
        case 'KeyZ':        if (e.metaKey || e.ctrlKey) { e.preventDefault(); if (e.shiftKey) cb.redo(); else cb.undo(); } break;
        case 'KeyY':        if (e.ctrlKey) { e.preventDefault(); cb.redo(); } break;
        case 'KeyE':        if (e.metaKey || e.ctrlKey) { e.preventDefault(); cb.handleQuickExport?.(); } break;
        case 'BracketLeft':  cb.adjustActiveWordTiming?.(-0.05); break;
        case 'BracketRight': cb.adjustActiveWordTiming?.(0.05);  break;
        default: break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  // bind once — reads latest values via keyCbRef every keypress
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── Subtitle mutation ───────────────────────────────────────────────── */
  const updateSubtitle = useCallback((uid, patch) => {
    // Handle split action from CaptionListPanel context menu
    if (patch._replaceSplit) {
      setSubtitles((prev) => {
        const idx = prev.findIndex((s) => s.id === uid);
        if (idx < 0) return prev;
        const next = [...prev];
        next.splice(idx, 1, ...patch._replaceSplit.map((b, i) => normalizeSubtitle({ ...b, id: b.id || `${uid}_${i}_${Date.now()}` })));
        return next.sort((a, b) => a.start - b.start);
      });
      return;
    }
    setSubtitles((prev) =>
      prev.map((s) => {
        if (s.id !== uid) return s;
        const merged = { ...s, ...patch,
          text: patch.text !== undefined ? normalizeToLatin(patch.text) : s.text };
        if (patch.text !== undefined && !patch.words) merged.words = realignWords(s, merged.text);
        else if (s.words && !patch.words) merged.words = s.words;
        if (s.effect && !patch.effect && patch.effect !== 'none') merged.effect = s.effect || merged.effect;
        return normalizeSubtitle(merged);
      }).sort((a, b) => a.start - b.start)
    );
  }, []);

  /* Style is project-wide: one object drives every caption. */
  const updateCaptionStyle = useCallback((patch) => {
    setCaptionStyle((prev) => {
      // Switching template clears the previous template's look, or the old
      // font, colour and outline survive the switch and every template renders
      // as the first one. Placement and alignment carry over. Re-selecting the
      // template already in use changes nothing, so customising it and then
      // clicking its card again does not wipe the customisation.
      const switching = patch.template && patch.template !== (prev.template || prev.theme || 'classic');
      const base = switching ? clearTemplateOverrides(prev) : prev;
      const next = { ...base, ...patch };
      if (patch.position && patch.position !== 'custom') {
        delete next.xPct;
        delete next.yPct;
      }
      return next;
    });
  }, []);

  const moveCaptionPosition = useCallback(({ x, y }) => {
    setCaptionStyle((prev) => ({ ...prev, position: 'custom', xPct: x, yPct: y }));
  }, []);

  /* Pulling a grip on the preview resizes the captions for the whole video. */
  const resizeCaptionStyle = useCallback((patch) => {
    setCaptionStyle((prev) => ({ ...prev, ...patch }));
  }, []);

  const addSubtitle = useCallback(() => {
    const last  = subtitles[subtitles.length - 1];
    const start = last ? Math.min(duration || 9999, last.end + 0.2) : 0;
    const end   = Math.min(duration || start + 2, start + 2);
    const next = normalizeSubtitle({ id: Date.now(), start, end, text: 'new caption' });
    setSubtitles((prev) => [...prev, next].sort((a, b) => a.start - b.start));
    setSelectedId(next.id);
  }, [subtitles, duration]);

  const deleteSubtitle = useCallback((uid) => {
    setSubtitles((prev) => {
      const next = prev.filter((s) => s.id !== uid);
      if (selectedId === uid) setSelectedId(next[0]?.id || null);
      return next;
    });
  }, [selectedId]);

  /**
   * Previous Line: move words[0..wordIdx] (inclusive) FROM subId INTO the previous block.
   * The current block keeps words[wordIdx+1..]. Both blocks have their start/end resynced.
   */
  const handleMergeToPrev = useCallback((subId, wordIdx) => {
    setSubtitles((prev) => {
      const sorted = [...prev].sort((a, b) => a.start - b.start);
      const curIdx = sorted.findIndex((s) => s.id === subId);
      if (curIdx <= 0) return prev; // no previous block
      const cur  = sorted[curIdx];
      const pSub = sorted[curIdx - 1];
      if (!Array.isArray(cur.words) || cur.words.length === 0) return prev;

      const toMove    = cur.words.slice(0, wordIdx + 1); // words going to prev block
      const remaining = cur.words.slice(wordIdx + 1);     // words staying in cur block

      // Build updated previous block
      const prevWords   = [...(pSub.words || []), ...toMove];
      const newPrev = normalizeSubtitle({
        ...pSub,
        words: prevWords,
        end:   toMove[toMove.length - 1].end,
        text:  prevWords.map(w => w.word).join(' '),
      });

      // If nothing remains in current block → delete it
      if (remaining.length === 0) {
        const next = sorted.map((s) => s.id === pSub.id ? newPrev : s)
                           .filter((s) => s.id !== subId);
        if (selectedId === subId) setSelectedId(pSub.id);
        return next;
      }

      // Update current block — starts at first remaining word
      const newCur = normalizeSubtitle({
        ...cur,
        words: remaining,
        start: remaining[0].start,
        text:  remaining.map(w => w.word).join(' '),
      });

      return sorted
        .map((s) => s.id === pSub.id ? newPrev : s.id === subId ? newCur : s)
        .sort((a, b) => a.start - b.start);
    });
  }, [selectedId]);

  /**
   * Next Line: move words[wordIdx..end] FROM subId INTO the next block.
   * The current block keeps words[0..wordIdx-1]. Both blocks have their start/end resynced.
   */
  const handleMergeToNext = useCallback((subId, wordIdx) => {
    setSubtitles((prev) => {
      const sorted = [...prev].sort((a, b) => a.start - b.start);
      const curIdx = sorted.findIndex((s) => s.id === subId);
      if (curIdx < 0 || curIdx >= sorted.length - 1) return prev; // no next block
      const cur  = sorted[curIdx];
      const nSub = sorted[curIdx + 1];
      if (!Array.isArray(cur.words) || cur.words.length === 0) return prev;

      const toMove    = cur.words.slice(wordIdx);    // words going to next block
      const remaining = cur.words.slice(0, wordIdx); // words staying in cur block

      // Build updated next block — prepend moved words
      const nextWords = [...toMove, ...(nSub.words || [])]
      const newNext = normalizeSubtitle({
        ...nSub,
        words: nextWords,
        start: toMove[0].start,
        text:  nextWords.map(w => w.word).join(' '),
      });

      // If nothing remains in current block → delete it
      if (remaining.length === 0) {
        const next = sorted.map((s) => s.id === nSub.id ? newNext : s)
                           .filter((s) => s.id !== subId);
        if (selectedId === subId) setSelectedId(nSub.id);
        return next;
      }

      // Update current block — ends at last remaining word
      const newCur = normalizeSubtitle({
        ...cur,
        words: remaining,
        end:   remaining[remaining.length - 1].end,
        text:  remaining.map(w => w.word).join(' '),
      });

      return sorted
        .map((s) => s.id === subId ? newCur : s.id === nSub.id ? newNext : s)
        .sort((a, b) => a.start - b.start);
    });
  }, [selectedId]);

  /* ── Caption tool snapshots (for undo when untoggling) ── */
  const toolSnapshots = useRef({});

  const handleToggleRemovePunctuation = useCallback((enabled) => {
    if (enabled) {
      setSubtitles((prev) => {
        toolSnapshots.current.punctuation = prev; // save snapshot
        const clean = (str) => str.replace(/[.,!?;:'\u2019\u2018\u201C\u201D\u2026]/g, '').replace(/\s+/g, ' ').trim();
        return prev.map((s) => normalizeSubtitle({
          ...s,
          text: clean(s.text),
          words: s.words?.map((w) => ({ ...w, word: clean(w.word) })),
        }));
      });
    } else {
      if (toolSnapshots.current.punctuation) {
        setSubtitles(toolSnapshots.current.punctuation);
        toolSnapshots.current.punctuation = null;
      }
    }
  }, []);

  const handleToggleRemoveEmphasis = useCallback((enabled) => {
    if (enabled) {
      setSubtitles((prev) => {
        toolSnapshots.current.emphasis = prev;
        return prev.map((s) => normalizeSubtitle({ ...s, words: s.words?.map((w) => ({ ...w, effect: null })) }));
      });
    } else {
      if (toolSnapshots.current.emphasis) {
        setSubtitles(toolSnapshots.current.emphasis);
        toolSnapshots.current.emphasis = null;
      }
    }
  }, []);

  const handleToggleRemoveGaps = useCallback((enabled) => {
    if (enabled) {
      setSubtitles((prev) => {
        toolSnapshots.current.gaps = prev;
        const sorted = [...prev].sort((a, b) => a.start - b.start);
        return sorted.map((s, i) => {
          if (i === 0) return s;
          const p = sorted[i - 1];
          return s.start > p.end + 0.02 ? normalizeSubtitle({ ...s, start: p.end }) : s;
        });
      });
    } else {
      if (toolSnapshots.current.gaps) {
        setSubtitles(toolSnapshots.current.gaps);
        toolSnapshots.current.gaps = null;
      }
    }
  }, []);

  /**
   * Re-chunk all captions using word timestamps.
   * maxWords  = words per line
   * linesPerBlock = lines per caption block
   * maxChars  = max chars per block (0 = no limit)
   */
  const handleRechunk = useCallback(({ maxWords, maxChars, linesPerBlock }) => {
    setSubtitles((prev) => {
      const allWords = sortCaptions(prev).flatMap((s) => s.words || []).filter((w) => w && typeof w.start === 'number');
      if (!allWords.length) return prev;
      const blocks = groupWords(allWords, {
        maxWords: Math.max(1, maxWords) * Math.max(1, linesPerBlock),
        maxChars: maxChars > 0 ? maxChars * Math.max(1, linesPerBlock) : 999,
        maxLines: Math.max(1, linesPerBlock),
      });
      return blocks.map((b, i) => normalizeSubtitle({ ...b, id: `chunk_${Date.now()}_${i}` }));
    });
  }, []);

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

  /* ── Re-transcribe ───────────────────────────────────────────────────── */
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
            setError(data.video.errorMessage || 'Re-transcription failed');
          }
        } catch { /* keep polling */ }
      }, 3000);
    } catch (err) {
      setRetranscribing(false);
      setError(err.response?.data?.message || 'Failed to start re-transcription');
    }
  }, [video, retranscribing]);

  /* ── Exports ─────────────────────────────────────────────────────────── */
  const handleExportSRT = useCallback(() => {
    if (!subtitles.length) { setError('No captions to export'); return; }
    const normalized = subtitles
      .map((s, i) => normalizeSubtitle({ ...s, id: i + 1 }, i))
      .sort((a, b) => a.start - b.start);
    downloadSRT(normalized, video?.title ? `${video.title}.srt` : 'subtitles.srt');
    setError('');
  }, [subtitles, video]);

  const handleQuickExport = useCallback(async () => {
    if (!subtitles.length) return;
    const v = videoRef.current;
    if (!v) return;
    setExporting(true);
    setExportProgress(0);
    setExportEta(null);
    setExportPhase('recording');
    setError('');
    v.pause(); setIsPlaying(false);
    try {
      const normalized = subtitles
        .map((s, i) => normalizeSubtitle({ ...s, id: i + 1, text: normalizeToLatin(s.text) }, i))
        .sort((a, b) => a.start - b.start);
      // This export plays the video through, so the time left is simply the
      // part of the clip that has not played yet. No estimation needed.
      const onProgress = (pct) => {
        setExportProgress(pct);
        const total = v.duration || 0;
        setExportEta(total ? Math.max(0, total - v.currentTime) : null);
      };
      const blob = await clientSideExport({ videoElement: v, captions: normalized, captionStyle, onProgress });
      const filename = video?.title
        ? `${video.title.replace(/[^a-z0-9]/gi, '_')}-clipcaptions.webm`
        : `clipcaptions-${Date.now()}.webm`;
      downloadBlob(blob, filename);
      setExportProgress(100);
    } catch (err) {
      setError(`Quick export failed: ${err.message}`);
    } finally {
      setExporting(false);
      setExportPhase('');
      setExportEta(null);
      videoRef.current?.pause();
      setIsPlaying(false);
    }
  }, [subtitles, video, captionStyle]);

  const pollRef = useRef(null);
  useEffect(() => () => clearInterval(pollRef.current), []);

  const handleHDExport = useCallback(async () => {
    if (!video?._id || !subtitles.length) return;
    try {
      setSaving(true);
      setExportPhase('saving');
      setExportProgress(0);
      setExportEta(null);
      etaRef.current.reset();
      setError('');
      // The render reads what the server holds, so it has to hold the latest.
      if (!(await flushSave())) throw new Error("Couldn't save your captions, so the export didn't start. Check your connection and try again.");
      setExportPhase('queued');
      await api.post('/video/render', { videoId: video._id });
      clearInterval(pollRef.current);
      pollRef.current = setInterval(async () => {
        try {
          const { data: pollData } = await api.get(`/video/status/${video._id}`);
          setVideo(pollData.video);
          const pct = Number(pollData.video.renderProgress) || 0;
          setExportProgress(pct);
          setExportEta(etaRef.current.update(pct));
          if (pollData.video.status === 'completed') {
            clearInterval(pollRef.current);
            setExportProgress(100); setExportEta(0);
            setExportPhase('done'); setSaving(false);
          } else if (pollData.video.status === 'failed') {
            clearInterval(pollRef.current); setExportPhase('');
            setError(pollData.video.errorMessage || 'Render failed'); setSaving(false);
          } else if (pct >= 90) setExportPhase('uploading');
          else if (pct > 0) setExportPhase('rendering');
        } catch { /* keep polling */ }
      }, 1200);
    } catch (err) {
      setExportPhase(''); setError(err.response?.data?.message || err.message || 'Export failed'); setSaving(false);
    }
  }, [video, subtitles, flushSave]);

  const canExport = subtitles.length > 0;

  // Populate the keyboard callback ref every render (all useCallbacks now defined)
  keyCbRef.current = {
    togglePlay, seek, handleQuickSave, handleQuickExport, adjustActiveWordTiming, duration, undo, redo,
  };

  /* ── Loading / error states ──────────────────────────────────────────── */
  if (loading) return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'center', height:'100vh', background:'var(--bg-primary)' }}>
      <p style={{ color:'var(--text-muted)', fontSize:13 }}>Loading editor…</p>
    </div>
  );
  if (!video) return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'center', height:'100vh', background:'var(--bg-primary)' }}>
      <p style={{ color:'#fc8181', fontSize:13 }}>Video not found.</p>
    </div>
  );

  const videoSrc = video?._id
    ? `${import.meta.env.VITE_API_URL || 'http://localhost:5000'}/video/source/${video._id}?variant=preview`
    : video.previewUrl || video.originalUrl;

  /* ═══════════════════════════════════════════════════════════════════════
     RENDER
  ═══════════════════════════════════════════════════════════════════════ */
  return (
    <div className="editor-root studio">

      {/* ═══ HEADER BAR ════════════════════════════════════════════════════ */}
      <header className="editor-header">
        {/* Left */}
        <div className="header-left">
          <button className="header-back-btn" onClick={leaveEditor}>
            <ArrowLeft size={15} />
            Back
          </button>
          <div className="header-divider" />
          <span className="header-logo">Clip Captions</span>
          {video?.title && (
            <span className="header-project-name">{video.title}</span>
          )}
          <span className={`header-save-state is-${saveStatus}`} role="status" aria-live="polite">
            <i />
            {{ saved: 'Saved', unsaved: 'Unsaved changes', saving: 'Saving…', error: 'Not saved, retrying' }[saveStatus]}
          </span>
          <div className="header-divider" />
          <button className="icon-btn" onClick={undo} disabled={!canUndo} title="Undo (⌘Z)" aria-label="Undo">
            <Undo2 size={15} />
          </button>
          <button className="icon-btn" onClick={redo} disabled={!canRedo} title="Redo (⇧⌘Z)" aria-label="Redo">
            <Redo2 size={15} />
          </button>
        </div>

        {/* Center — playback controls */}
        <div style={{ display:'flex', alignItems:'center', gap:10 }}>
          <button
            className="header-btn"
            onClick={() => seek(Math.max(0, currentTime - 5))}
            title="Back 5s"
          >
            <SkipBack size={13} />
          </button>

          <button
            className="header-btn"
            onClick={togglePlay}
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            style={{
              background: isPlaying ? 'var(--accent-dim)' : undefined,
              color: isPlaying ? 'var(--accent)' : undefined,
              borderColor: isPlaying ? 'var(--accent-border)' : undefined,
              minWidth: 36,
            }}
          >
            {isPlaying ? <Pause size={14} /> : <Play size={14} />}
          </button>

          <button
            className="header-btn"
            onClick={() => seek(Math.min(duration, currentTime + 5))}
            title="Forward 5s"
          >
            <SkipForward size={13} />
          </button>

          <span className="header-time">
            <span>{fmt(currentTime)}</span>
            <span style={{ color:'var(--text-muted)', margin:'0 2px' }}>/</span>
            <span>{fmt(duration)}</span>
          </span>
        </div>

        {/* Right — exports */}
        <div className="header-right" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            onClick={() => setShowSafeZone((v) => !v)}
            className="header-btn"
            style={showSafeZone ? { background: 'var(--accent-dim)', color: 'var(--accent)', borderColor: 'var(--accent-border)' } : undefined}
            title="Toggle safe zone guides"
          >
            <Frame size={13} />
            Safe zone
          </button>
          <button
            onClick={() => setShowShortcuts(true)}
            className="header-btn"
            title="Keyboard shortcuts (?)"
          >
            <Keyboard size={13} />
          </button>
        </div>
      </header>

      {/* ═══ NOTIFICATION STRIP ════════════════════════════════════════════ */}
      {error && (
        <div style={{
          display:'flex', alignItems:'center', justifyContent:'space-between',
          padding:'7px 16px', background:'rgba(239,68,68,0.1)',
          borderBottom:'1px solid rgba(239,68,68,0.25)',
          fontSize:12, color:'#fca5a5', flexShrink:0,
        }}>
          <span>{error}</span>
          <button onClick={() => setError('')}
            style={{ background:'none', border:'none', color:'#fca5a5', cursor:'pointer', fontSize:14 }}>
            ×
          </button>
        </div>
      )}
      {exportPhase === 'done' && !error && (
        <div style={{
          display:'flex', alignItems:'center', gap:8,
          padding:'7px 16px', background:'rgba(74,222,128,0.1)',
          borderBottom:'1px solid rgba(74,222,128,0.25)',
          fontSize:12, color:'#86efac', flexShrink:0,
        }}>
          <span>✓ Export complete.</span>
          {video?.outputUrl && (
            <button
              onClick={() => forceDownloadVideo(video.outputUrl, video.title ? `${video.title}-captioned.mp4` : 'captioned_video.mp4')}
              style={{ background: 'none', border: 'none', padding: 0, margin: 0, color:'#4ade80', textDecoration:'underline', cursor: 'pointer', fontFamily: 'inherit', fontSize: 'inherit' }}>
              Download video
            </button>
          )}
          <button onClick={() => setExportPhase('')}
            style={{ marginLeft:'auto', background:'none', border:'none', color:'#86efac', cursor:'pointer' }}>
            ×
          </button>
        </div>
      )}

      {/* ═══ BODY ══════════════════════════════════════════════════════════ */}
      <div className="editor-body">

        {/* ── Icon sidebar ─────────────────────────────────────────────── */}
        <nav className="icon-sidebar">
          {[
            { id: 'captions', Icon: Captions, label: 'Captions' },
            { id: 'design', Icon: Type, label: 'Style' },
          ].map(({ id: pid, Icon, label }) => (
            <button
              key={pid}
              className={`sidebar-icon-btn ${activePanel === pid ? 'active' : ''}`}
              onClick={() => setActivePanel(pid)}
              title={label}
            >
              <Icon size={18} strokeWidth={activePanel === pid ? 2 : 1.75} />
              {label}
            </button>
          ))}
        </nav>

        {/* ── Left column (Captions + Timeline) ───────────────────────── */}
        <div className={`editor-left${captionsCollapsed ? ' collapsed' : ''}${isVertical && !captionsCollapsed ? ' vertical-mode' : ''} ${activePanel !== 'captions' ? 'mobile-hidden' : ''}`}>
          <CaptionListPanel
            subtitles={subtitles}
            selectedId={selectedId}
            activeSubtitle={activeSubtitle}
            activeWordIndex={activeWordIndex}
            videoRef={videoRef}
            isVertical={isVertical}
            collapsed={captionsCollapsed}
            onToggleCollapse={() => setCaptionsCollapsed(c => !c)}
            onSelectSubtitle={(uid) => setSelectedId(uid)}
            onAddSubtitle={addSubtitle}
            onDelete={deleteSubtitle}
            onRetranscribe={handleRetranscribe}
            retranscribing={retranscribing}
            onEditClick={() => setPropertiesTab('text')}
            onUpdateSubtitle={updateSubtitle}
            onMergeToPrev={handleMergeToPrev}
            onMergeToNext={handleMergeToNext}
            onRemoveEmphasis={handleToggleRemoveEmphasis}
            onRemovePunctuation={handleToggleRemovePunctuation}
            onRemoveGaps={handleToggleRemoveGaps}
            onRechunk={handleRechunk}
          />

          {!captionsCollapsed && (
            <Timeline
              subtitles={subtitles}
              selectedId={selectedId}
              currentTime={currentTime}
              duration={duration}
              isPlaying={isPlaying}
              waveformPeaks={waveformPeaks}
              onSelect={(uid) => {
                setSelectedId(uid);
                const found = subtitles.find((s) => s.id === uid);
                if (found) seek(found.start);
              }}
              onSeek={seek}
              onUpdateSubtitle={updateSubtitle}
            />
          )}
        </div>

        {/* ── Center column (Video ONLY) ─────────────────────────────── */}
        <div className="editor-center">
          {/* Video preview:
              • Portrait (9:16): fixed width = available_height × (9/16).
                This eliminates black letterbox bars — video fills the panel exactly.
                available_height = 100vh − header(48px) − padding(8px) (Timeline is gone!)
              • Landscape: flex:1, fills remaining center space. */}
          <div
            className="video-preview-area"
            style={isVertical ? {
              flex: 1, /* Fixes missing height! The element now fills vertical space instead of collapsing to 0 */
              width: 'calc((100vh - 48px - 8px) * 9 / 16)',
              alignSelf: 'center', /* Center horizontally inside editor-center column */
              minWidth: 180,
            } : undefined}
          >
            <span className="preview-badge">Low Res Preview</span>

            <div style={{ width: '100%', height: '100%', minHeight: 0 }}>
              <VideoCanvas
                videoSrc={videoSrc}
                videoRef={videoRef}
                captions={sortedSubtitles}
                captionStyle={captionStyle}
                onLoadedMetadata={handleLoadedMetadata}
                onPause={() => setIsPlaying(false)}
                onPlay={() => setIsPlaying(true)}
                onEnded={() => setIsPlaying(false)}
                onTogglePlay={togglePlay}
                onMovePosition={moveCaptionPosition}
                onResizeStyle={resizeCaptionStyle}
                showSafeZone={showSafeZone}
              />
            </div>
          </div>
        </div>

        {/* ── Properties panel ─────────────────────────────────────────── */}
        <div className={`properties-panel ${activePanel !== 'design' ? 'mobile-hidden' : ''}`}>
          <CaptionPropertiesPanel
            captionStyle={captionStyle}
            onUpdateStyle={updateCaptionStyle}
            activeTab={propertiesTab}
            onTabChange={setPropertiesTab}
          />

          {/* Export footer */}
          <div className="properties-footer">
            <button
              className="export-main-btn"
              onClick={handleQuickExport}
              disabled={exporting || saving || !canExport}
            >
              {exporting ? `Exporting ${exportProgress}%` : '⬇ Quick Export'}
            </button>
            <div style={{ display:'flex', gap:6 }}>
              <button
                className="export-secondary-btn"
                onClick={handleExportSRT}
                disabled={!canExport}
              >
                Export SRT
              </button>
              {exportPhase === 'done' && video?.outputUrl ? (
                <button
                  onClick={() => forceDownloadVideo(video.outputUrl, video.title ? `${video.title}-captioned.mp4` : 'captioned_video.mp4')}
                  className="export-secondary-btn"
                  style={{ flex: 1, textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--accent)', color: 'var(--bg-primary)', fontWeight: 600, border: 'none' }}
                >
                  Download HD
                </button>
              ) : (
                <button
                  className="export-secondary-btn"
                  onClick={handleHDExport}
                  disabled={saving || exporting || !canExport}
                  style={{ flex: 1 }}
                >
                  {saving ? `Rendering ${Math.round(exportProgress)}%` : 'HD Export'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <ExportOverlay
        phase={exporting ? 'recording' : exportPhase}
        progress={exportProgress}
        etaSeconds={exportEta}
        note={exporting ? 'The video plays through in real time. Keep this tab open.' : null}
        onCancel={() => { setExportPhase(''); setExportEta(null); }}
        onDownload={video?.outputUrl
          ? () => forceDownloadVideo(video.outputUrl, video.title ? `${video.title}-captioned.mp4` : 'captioned_video.mp4')
          : null}
      />

      {/* ═══ KEYBOARD SHORTCUTS MODAL ═══════════════════════════════════════ */}
      {showShortcuts && (
        <div
          onClick={() => setShowShortcuts(false)}
          style={{
            position: 'fixed', inset: 0, zIndex: 300,
            background: 'rgba(0,0,0,0.65)',
            backdropFilter: 'blur(6px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border)',
              borderRadius: 16,
              padding: '28px 32px',
              width: 440,
              maxHeight: '80vh',
              overflowY: 'auto',
              boxShadow: '0 24px 64px rgba(0,0,0,0.7)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Keyboard size={18} style={{ color: 'var(--accent)' }} />
                <span style={{ fontWeight: 700, fontSize: 16 }}>Keyboard Shortcuts</span>
              </div>
              <button
                onClick={() => setShowShortcuts(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', padding: 4, borderRadius: 6 }}
              >
                <X size={16} />
              </button>
            </div>

            {[
              { section: 'Playback' },
              { keys: ['Space'], desc: 'Play / Pause' },
              { keys: ['K'], desc: 'Play / Pause' },
              { keys: ['J'], desc: 'Back 10 seconds' },
              { keys: ['L'], desc: 'Forward 10 seconds' },
              { keys: ['←'], desc: 'Back 5 seconds' },
              { keys: ['→'], desc: 'Forward 5 seconds' },
              { keys: ['Shift', '←'], desc: 'Back 1 second' },
              { keys: ['Shift', '→'], desc: 'Forward 1 second' },
              { section: 'Caption Timing' },
              { keys: ['['], desc: 'Move active word start −50ms' },
              { keys: [']'], desc: 'Move active word start +50ms' },
              { section: 'File' },
              { keys: ['⌘/Ctrl', 'Z'], desc: 'Undo' },
              { keys: ['⌘/Ctrl', 'Shift', 'Z'], desc: 'Redo' },
              { keys: ['⌘/Ctrl', 'S'], desc: 'Save now (edits also save on their own)' },
              { keys: ['⌘/Ctrl', 'E'], desc: 'Quick export video' },
              { section: 'UI' },
              { keys: ['?'], desc: 'Toggle shortcuts panel' },
              { keys: ['Esc'], desc: 'Close modal' },
            ].map((item, i) => {
              if (item.section) {
                return (
                  <div key={i} style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)', marginTop: i === 0 ? 0 : 16, marginBottom: 8 }}>
                    {item.section}
                  </div>
                );
              }
              return (
                <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border-light)' }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{item.desc}</span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    {item.keys.map((k, ki) => (
                      <kbd key={ki} style={{
                        background: 'var(--bg-tertiary)',
                        border: '1px solid var(--border)',
                        borderRadius: 5,
                        padding: '2px 7px',
                        fontSize: 11,
                        fontFamily: 'var(--font-mono)',
                        color: 'var(--text-secondary)',
                        minWidth: 28,
                        textAlign: 'center',
                      }}>
                        {k}
                      </kbd>
                    ))}
                  </div>
                </div>
              );
            })}

            <button
              onClick={() => setShowShortcuts(false)}
              style={{
                marginTop: 20, width: '100%', padding: '10px',
                background: 'var(--accent)', color: 'var(--text-inverse)',
                border: 'none', borderRadius: 8,
                fontWeight: 700, fontSize: 14, cursor: 'pointer',
              }}
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default VideoEditor;
