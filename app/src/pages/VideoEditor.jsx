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
import Transport from '../components/editor/Transport';
import ExportMenu from '../components/editor/ExportMenu';
import RenderChip from '../components/editor/RenderChip';
import { Button, IconButton } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { Skeleton } from '../components/ui/Status';
import { useToast } from '../components/ui/toastContext';
import ProcessingStages from '../components/ProcessingStages';
import { useVideoStatus } from '../lib/useVideoStatus';
import { createEta } from '../editor/eta';
import { useAutosave } from '../editor/persistence';
import { useHistory } from '../editor/history';

import { Captions, SlidersHorizontal, ChevronLeft, Keyboard, Undo2, Redo2, Info } from 'lucide-react';

import {
  normalizeSubtitle,
  normalizeToLatin,
} from '../utils/subtitles';
import {
  findCaptionAt,
  activeWordIndexAt,
  sortCaptions,
  wordsOf,
  clearTemplateOverrides,
  groupingFor,
  sameGrouping,
  moveCaption,
  trimCaption,
  splitCaption,
  mergeIntoPrevious,
  mergeIntoNext,
  editText,
  shiftWordTiming,
  setWordEffect,
  regroupCaptions,
  removePunctuation,
  closeGaps,
  applyEmphasis,
  fromStored,
  SEED_DURATION,
  resolveStyle,
} from '@caption-engine';
import { useCoarseTime, useFrame } from '../editor/clock';
import { downloadSRT } from '../utils/exportSRT';
import { clientSideExport, downloadBlob } from '../export/clientExport';
import { forceDownloadVideo } from '../utils/download';
import { failureText } from '../lib/failureText';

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
  const [loadedMigrated, setLoadedMigrated] = useState(false);
  const [savedBaseline,  setSavedBaseline]  = useState(0); // bumped when the server's captions are reloaded
  const [isVertical,     setIsVertical]     = useState(false);
  const [loading,        setLoading]        = useState(true);
  const [retranscribing, setRetranscribing] = useState(false);
  const [exportPhase,    setExportPhase]    = useState('');
  const { toast } = useToast();
  // Failures are announced as toasts; the old inline strips are gone.
  const setError = useCallback((msg) => {
    if (msg) toast({ tone: 'error', title: msg });
  }, [toast]);
  const [speed,          setSpeed]          = useState(1);
  const [leaveOpen,      setLeaveOpen]      = useState(false);
  const [retranscribeOpen, setRetranscribeOpen] = useState(false);
  const [exporting,      setExporting]      = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportEta,      setExportEta]      = useState(null);
  const etaRef = useRef(createEta());
  const [activePanel,    setActivePanel]    = useState('captions'); // icon sidebar
  const [propertiesTab,  setPropertiesTab]  = useState('templates');
  const [captionStyle,   setCaptionStyle]   = useState({ template: 'classic' });
  const captionStyleRef = useRef(captionStyle);
  captionStyleRef.current = captionStyle;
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
     fix-up has run, so opening a project is neither an edit nor a save.
     The exception is a project fromStored had to migrate: the server still
     holds the old version, so it starts unsaved and autosave sends it. */
  const docReady = !loading && Boolean(video) && video.status !== 'failed' && !needsDurationSync;
  const { status: saveStatus, flush: flushSave } = useAutosave({
    videoId: video?._id, captions: subtitles, captionStyle, ready: docReady, migrated: loadedMigrated,
    baseline: savedBaseline,
  });
  const { undo, redo, canUndo, canRedo } = useHistory({
    subtitles, captionStyle, setSubtitles, setCaptionStyle, ready: docReady,
  });

  /* ── Data load ───────────────────────────────────────────────────────── */
  const loadProject = useCallback(async () => {
    {
      try {
        const { data } = await api.get(`/video/status/${id}`);
        setVideo(data.video);

        if (data.video.status === 'failed') {
          setError(failureText(data.video.errorMessage, 'Transcription failed'));
          return;
        }

        const { captions, style, source, migrated } = fromStored(data.video);
        setCaptionStyle(style);
        setSubtitles(captions);
        setSelectedId(captions[0]?.id || null);
        setNeedsDurationSync(source === 'transcript');
        setLoadedMigrated(migrated);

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
    }
  }, [id, setError]);

  useEffect(() => { loadProject(); }, [loadProject]);

  /* A project can be opened while it is still being transcribed: there are no
     captions to edit yet, so show what is happening and load when it lands.
     A render sets the same 'processing' status, so captions decide. */
  const transcribing = Boolean(video)
    && subtitles.length === 0
    && (video.status === 'queued' || video.status === 'uploading' || (video.status === 'processing' && !video.captionsJson));
  const { video: watched } = useVideoStatus(video?._id, {
    enabled: transcribing,
    onDone: (v) => { if (v?.status === 'completed') loadProject(); else setVideo(v); },
  });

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
    if (saved) navigate('/dashboard');
    else setLeaveOpen(true);
  }, [flushSave, navigate]);

  /* [ and ] nudge the words starting within 0.3s of the playhead by ±delta seconds. */
  const adjustActiveWordTiming = useCallback((delta) => {
    const v = videoRef.current;
    if (!v) return;
    const ct = v.currentTime;
    setSubtitles((prev) => {
      const caption = findCaptionAt(sortCaptions(prev), ct);
      const near = (caption?.words || []).flatMap((w, i) => (Math.abs(w.start - ct) < 0.3 ? [i] : []));
      // Later words first when moving later, so a word isn't held back by the next one before it moves.
      if (delta > 0) near.reverse();
      return near.reduce((doc, i) => shiftWordTiming(doc, caption.id, i, delta), prev);
    });
  }, []);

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
        case 'KeyS':        e.preventDefault(); if (e.metaKey || e.ctrlKey) cb.handleQuickSave?.(); else cb.splitAtPlayhead?.(); break;
        case 'KeyZ':        if (e.metaKey || e.ctrlKey) { e.preventDefault(); if (e.shiftKey) cb.redo(); else cb.undo(); } break;
        case 'KeyY':        if (e.ctrlKey) { e.preventDefault(); cb.redo(); } break;
        case 'KeyE':        if (e.metaKey || e.ctrlKey) { e.preventDefault(); cb.handleHDExport?.(); } break;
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

  /* ── Caption edits: each goes through the Caption document ───────────── */
  // With automatic keywords on, a word that loses its emphasis is kept
  // unpicked ('none'), or the template would pick it straight back.
  const clearedEffect = useCallback(
    () => (resolveStyle(captionStyleRef.current).keywords.auto ? 'none' : null), [],
  );

  const editCaptionText = useCallback((uid, text) => {
    setSubtitles((prev) => editText(prev, uid, normalizeToLatin(text).trim()));
  }, []);

  const setCaptionWordEffect = useCallback((captionId, wordIdx, effect) => {
    const cleared = clearedEffect();
    setSubtitles((prev) => setWordEffect(prev, captionId, wordIdx, effect, { cleared }));
  }, [clearedEffect]);

  const splitCaptionAtWord = useCallback((uid, wordIdx) => {
    setSubtitles((prev) => splitCaption(prev, uid, { wordIndex: wordIdx }));
  }, []);

  // A timeline drag applies each step to the captions as they were when the
  // drag began, so trimming an edge in past a word and back out again gives
  // the word its timing back instead of leaving it clamped.
  const dragBaseRef = useRef(null);
  const dragCaption = useCallback(({ id, mode, time }) => {
    setSubtitles((prev) => {
      if (!dragBaseRef.current) dragBaseRef.current = prev;
      const base = dragBaseRef.current;
      return mode === 'move' ? moveCaption(base, id, time) : trimCaption(base, id, mode, time);
    });
  }, []);
  const endCaptionDrag = useCallback(() => { dragBaseRef.current = null; }, []);

  /* Style is project-wide: one object drives every caption. */
  const updateCaptionStyle = useCallback((patch) => {
    // A template that shows a different number of words per caption regroups
    // the captions, so a two-words-at-a-time style doesn't get six-word blocks.
    const current = captionStyleRef.current;
    const switchingTemplate = patch.template && patch.template !== (current.template || current.theme || 'classic');
    if (switchingTemplate && !sameGrouping(current, { template: patch.template })) {
      const grouping = groupingFor({ template: patch.template });
      setSubtitles((prev) => regroupCaptions(prev, grouping));
    }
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

  /* Previous Line sends words 0..wordIdx up into the caption before;
     Next Line sends words wordIdx.. down into the caption after. */
  const handleMergeToPrev = useCallback((captionId, wordIdx) => {
    const cleared = clearedEffect();
    setSubtitles((prev) => mergeIntoPrevious(prev, captionId, wordIdx, { cleared }));
  }, [clearedEffect]);

  const handleMergeToNext = useCallback((captionId, wordIdx) => {
    const cleared = clearedEffect();
    setSubtitles((prev) => mergeIntoNext(prev, captionId, wordIdx, { cleared }));
  }, [clearedEffect]);

  // A merge can take away the selected caption; select the one playing instead.
  useEffect(() => {
    if (selectedId != null && !subtitles.some((s) => s.id === selectedId)) {
      setSelectedId(findCaptionAt(sortedSubtitles, videoRef.current?.currentTime ?? 0)?.id ?? subtitles[0]?.id ?? null);
    }
  }, [subtitles, sortedSubtitles, selectedId]);

  /* ── Caption tools: each is one edit on the editor's undo history ── */
  const handleRemovePunctuation = useCallback(() => {
    setSubtitles((prev) => removePunctuation(prev));
  }, []);

  const handleRemoveEmphasis = useCallback(() => {
    const cleared = clearedEffect();
    setSubtitles((prev) => applyEmphasis(prev, () => cleared));
  }, [clearedEffect]);

  const handleCloseGaps = useCallback(() => {
    setSubtitles((prev) => closeGaps(prev));
  }, []);

  /**
   * Re-chunk all captions using word timestamps.
   * maxWords  = words per line
   * linesPerBlock = lines per caption block
   * maxChars  = max chars per block (0 = no limit)
   */
  const handleRechunk = useCallback(({ maxWords, maxChars, linesPerBlock }) => {
    setSubtitles((prev) => regroupCaptions(prev, {
      maxWords: Math.max(1, maxWords) * Math.max(1, linesPerBlock),
      maxChars: maxChars > 0 ? maxChars * Math.max(1, linesPerBlock) : 999,
      maxLines: Math.max(1, linesPerBlock),
    }));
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
    try {
      setRetranscribing(true);
      // Nothing may still be waiting to save once the worker starts writing.
      await flushSave();
      await api.post(`/video/${video._id}/retranscribe`, {});
      const poll = setInterval(async () => {
        try {
          const { data } = await api.get(`/video/status/${video._id}`);
          if (data.video.status === 'completed') {
            clearInterval(poll);
            setRetranscribing(false);
            // The worker saved word-level captions; load those like opening
            // the editor does. Rebuilding from the SRT dropped every word's
            // timing, so word effects, keywords and word animations stopped.
            // They are what the server holds, so they become the saved
            // baseline: autosave must not write the old captions back.
            const parsed = fromStored(data.video).captions;
            setSubtitles(parsed);
            setSelectedId(parsed[0]?.id || null);
            setSavedBaseline((n) => n + 1);
          } else if (data.video.status === 'failed') {
            clearInterval(poll);
            setRetranscribing(false);
            setError(failureText(data.video.errorMessage, 'Re-transcription failed'));
          }
        } catch { /* keep polling */ }
      }, 3000);
    } catch (err) {
      setRetranscribing(false);
      setError(err.response?.data?.message || 'Failed to start re-transcription');
    }
  }, [video, retranscribing, setError, flushSave]);

  /* ── Exports ─────────────────────────────────────────────────────────── */
  const handleExportSRT = useCallback(() => {
    if (!subtitles.length) { setError('No captions to export'); return; }
    const normalized = subtitles
      .map((s, i) => normalizeSubtitle({ ...s, id: i + 1 }, i))
      .sort((a, b) => a.start - b.start);
    downloadSRT(normalized, video?.title ? `${video.title}.srt` : 'subtitles.srt');
  }, [subtitles, video, setError]);

  const handleQuickExport = useCallback(async () => {
    if (!subtitles.length) return;
    const v = videoRef.current;
    if (!v) return;
    setExporting(true);
    setExportProgress(0);
    setExportEta(null);
    setExportPhase('recording');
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
  }, [subtitles, video, captionStyle, setError]);

  const pollRef = useRef(null);
  useEffect(() => () => clearInterval(pollRef.current), []);

  const handleHDExport = useCallback(async () => {
    if (!video?._id || !subtitles.length) return;
    try {
      setExportPhase('saving');
      setExportProgress(0);
      setExportEta(null);
      etaRef.current.reset();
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
            setExportPhase('');
            const url = pollData.video.outputUrl;
            const name = pollData.video.title ? `${pollData.video.title}-captioned.mp4` : 'captioned_video.mp4';
            toast({
              tone: 'success',
              title: 'Export ready',
              description: name,
              duration: 0,
              action: url ? { label: 'Download', onClick: () => forceDownloadVideo(url, name) } : undefined,
            });
          } else if (pollData.video.status === 'failed') {
            clearInterval(pollRef.current); setExportPhase('');
            toast({
              tone: 'error',
              title: "The export didn't finish",
              description: failureText(pollData.video.errorMessage, 'The renderer stopped with an error.'),
              action: { label: 'Try again', onClick: () => exportAgainRef.current?.() },
            });
          } else if (pct >= 90) setExportPhase('uploading');
          else if (pct > 0) setExportPhase('rendering');
        } catch { /* keep polling */ }
      }, 1200);
    } catch (err) {
      setExportPhase(''); setError(err.response?.data?.message || err.message || 'Export failed');
    }
  }, [video, subtitles, flushSave, toast, setError]);
  const exportAgainRef = useRef(null);
  useEffect(() => { exportAgainRef.current = handleHDExport; }, [handleHDExport]);

  const canExport = subtitles.length > 0;
  const rendering = ['saving', 'queued', 'rendering', 'uploading'].includes(exportPhase);

  /* ── Split at the playhead ───────────────────────────────────────────────
     Splits the caption under the playhead before the first word that starts
     at or after it. Needs a word on each side. */
  const splitTarget = useMemo(() => {
    const sub = activeSubtitle;
    const words = Array.isArray(sub?.words) ? sub.words : [];
    const idx = words.findIndex((w) => w.start >= currentTime);
    return idx > 0 ? { sub, idx } : null;
  }, [activeSubtitle, currentTime]);

  const splitAtPlayhead = useCallback(() => {
    if (!splitTarget) return;
    const t = videoRef.current?.currentTime ?? currentTime;
    setSubtitles((prev) => splitCaption(prev, splitTarget.sub.id, { time: t }));
  }, [splitTarget, currentTime]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = speed;
  }, [speed, video]);

  // Populate the keyboard callback ref every render (all useCallbacks now defined)
  keyCbRef.current = {
    togglePlay, seek, handleQuickSave, handleHDExport, adjustActiveWordTiming, duration, undo, redo, splitAtPlayhead,
  };

  /* ── Loading / not found ─────────────────────────────────────────────── */
  if (loading) return (
    <div className="editor-root studio" aria-busy="true" aria-label="Loading the editor">
      <header className="ed-topbar">
        <Skeleton width={30} height={30} radius={6} />
        <Skeleton width={180} height={14} />
      </header>
      <div className="ed-body">
        <section className="ed-captions ed-skel">
          {[70, 90, 60, 85, 75, 55].map((w, i) => (
            <div key={i} className="ed-skel-row"><Skeleton width={16} height={10} /><div><Skeleton width={`${w}%`} height={12} /><Skeleton width={90} height={9} /></div></div>
          ))}
        </section>
        <section className="ed-stage"><div className="ed-canvas"><Skeleton width={240} height={420} radius={6} /></div><div className="tp-bar" /></section>
        <aside className="ed-inspector ed-skel">
          <Skeleton width="60%" height={12} />
          <div className="ed-skel-grid">{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={92} radius={8} />)}</div>
        </aside>
        <section className="ed-timeline"><div className="ed-skel" style={{ padding: 12 }}><Skeleton height={28} radius={5} /><Skeleton height={40} radius={5} /></div></section>
      </div>
    </div>
  );
  if (!video) return (
    <div className="editor-root studio ed-missing">
      <div className="ed-missing-card">
        <b>This project couldn't be opened</b>
        <span>It may have been deleted, or the link is wrong.</span>
        <Button variant="primary" onClick={() => navigate('/dashboard')}>Back to projects</Button>
      </div>
    </div>
  );

  /* ── Still transcribing ───────────────────────────────────────────────── */
  if (transcribing || (video.status === 'failed' && subtitles.length === 0)) {
    const status = watched?.status || video.status;
    const failed = status === 'failed';
    return (
      <div className="editor-root studio">
        <header className="ed-topbar">
          <IconButton icon={ChevronLeft} label="Back to projects" onClick={() => navigate('/dashboard')} />
          <span className="ed-title" title={video.title}>{video.title || 'Untitled project'}</span>
        </header>
        <div className="ed-waiting">
          <div className="ed-waiting-card">
            <b>{failed ? "This video couldn't be transcribed" : 'Getting your captions ready'}</b>
            <ProcessingStages
              status={status}
              errorMessage={watched?.errorMessage || video.errorMessage}
              language={video.language === 'english' ? 'English' : 'Hinglish'}
            />
            <div className="ed-waiting-actions">
              <Button variant="secondary" onClick={() => navigate('/dashboard')}>Back to projects</Button>
              {failed && <Button variant="primary" onClick={handleRetranscribe} loading={retranscribing}>Try again</Button>}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const videoSrc = video?._id
    ? `${import.meta.env.VITE_API_URL || 'http://localhost:5000'}/video/source/${video._id}?variant=preview`
    : video.previewUrl || video.originalUrl;

  const saveLabel = { saved: 'Saved', unsaved: 'Unsaved changes', saving: 'Saving…', error: 'Not saved, retrying' }[saveStatus];

  /* ═══════════════════════════════════════════════════════════════════════
     RENDER
     [top bar                                              ]
     [captions | canvas + transport           | inspector ]
     [timeline                                | inspector ]
  ═══════════════════════════════════════════════════════════════════════ */
  return (
    <div className="editor-root studio">

      {/* ═══ TOP BAR ══════════════════════════════════════════════════════ */}
      <header className="ed-topbar">
        <IconButton icon={ChevronLeft} label="Back to projects" onClick={leaveEditor} />
        <span className="ed-title" title={video.title}>{video.title || 'Untitled project'}</span>
        <span className={`header-save-state is-${saveStatus}`} role="status" aria-live="polite">
          <i />{saveLabel}
        </span>
        <span className="ed-sep" />
        <IconButton icon={Undo2} label="Undo" shortcut="⌘Z" onClick={undo} disabled={!canUndo} />
        <IconButton icon={Redo2} label="Redo" shortcut="⇧⌘Z" onClick={redo} disabled={!canRedo} />

        <span className="ed-spacer" />

        <RenderChip phase={exportPhase} progress={exportProgress} etaSeconds={exportEta} />
        <IconButton icon={Keyboard} label="Keyboard shortcuts" shortcut="?" onClick={() => setShowShortcuts(true)} />
        <ExportMenu
          disabled={!canExport}
          busy={rendering || exporting}
          onExportVideo={handleHDExport}
          onExportSrt={handleExportSRT}
          onRecord={handleQuickExport}
        />
      </header>

      {/* ═══ BODY ═════════════════════════════════════════════════════════ */}
      <div className={`ed-body${captionsCollapsed ? ' captions-collapsed' : ''}${isVertical ? ' is-vertical' : ''}`}>

        {/* Phones and small tablets: one panel at a time. */}
        <nav className="ed-mobile-tabs" aria-label="Editor panels">
          {[
            { id: 'captions', Icon: Captions, label: 'Captions' },
            { id: 'design', Icon: SlidersHorizontal, label: 'Style' },
          ].map(({ id: pid, Icon, label }) => (
            <button key={pid} className={activePanel === pid ? 'is-on' : ''} aria-pressed={activePanel === pid} onClick={() => setActivePanel(pid)}>
              <Icon size={16} />{label}
            </button>
          ))}
        </nav>

        <section className={`ed-captions${activePanel !== 'captions' ? ' mobile-hidden' : ''}`} aria-label="Captions">
          <CaptionListPanel
            subtitles={subtitles}
            selectedId={selectedId}
            activeSubtitle={activeSubtitle}
            activeWordIndex={activeWordIndex}
            videoRef={videoRef}
            isVertical={isVertical}
            collapsed={captionsCollapsed}
            autoKeywords={resolveStyle(captionStyle).keywords.auto}
            onToggleCollapse={() => setCaptionsCollapsed(c => !c)}
            onSelectSubtitle={(uid) => setSelectedId(uid)}
            onAddSubtitle={addSubtitle}
            onDelete={deleteSubtitle}
            onRetranscribe={() => setRetranscribeOpen(true)}
            retranscribing={retranscribing}
            onEditClick={() => setPropertiesTab('style')}
            onEditText={editCaptionText}
            onSetWordEffect={setCaptionWordEffect}
            onSplit={splitCaptionAtWord}
            onMergeToPrev={handleMergeToPrev}
            onMergeToNext={handleMergeToNext}
            onRemoveEmphasis={handleRemoveEmphasis}
            onRemovePunctuation={handleRemovePunctuation}
            onCloseGaps={handleCloseGaps}
            onRechunk={handleRechunk}
          />
        </section>

        <section className="ed-stage" aria-label="Preview">
          <div className="ed-canvas">
            <span
              className="ed-preview-note"
              title="The editor plays a lighter 540-pixel-wide copy so it loads fast. Exports use your original file."
            >
              <Info size={12} aria-hidden /> Preview copy
            </span>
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
          <Transport
            videoRef={videoRef}
            duration={duration}
            isPlaying={isPlaying}
            onTogglePlay={togglePlay}
            onSeek={seek}
            speed={speed}
            onSpeed={setSpeed}
            showSafeZone={showSafeZone}
            onToggleSafeZone={() => setShowSafeZone((v) => !v)}
          />
        </section>

        <aside className={`ed-inspector${activePanel !== 'design' ? ' mobile-hidden' : ''}`} aria-label="Caption settings">
          <CaptionPropertiesPanel
            captionStyle={captionStyle}
            onUpdateStyle={updateCaptionStyle}
            activeTab={propertiesTab}
            onTabChange={setPropertiesTab}
          />
        </aside>

        <section className={`ed-timeline${activePanel !== 'captions' ? ' mobile-hidden' : ''}`} aria-label="Timeline">
          <Timeline
            subtitles={subtitles}
            selectedId={selectedId}
            currentTime={currentTime}
            duration={duration}
            isPlaying={isPlaying}
            waveformPeaks={waveformPeaks}
            videoRef={videoRef}
            onSelect={(uid) => {
              setSelectedId(uid);
              const found = subtitles.find((s) => s.id === uid);
              if (found) seek(found.start);
            }}
            onSeek={seek}
            onCaptionDrag={dragCaption}
            onCaptionDragEnd={endCaptionDrag}
            onSplit={splitAtPlayhead}
            canSplit={Boolean(splitTarget)}
          />
        </section>
      </div>

      {/* Recording in the browser plays the video through in this tab, so it
          is the one export that holds the screen. */}
      <ExportOverlay
        phase={exporting ? 'recording' : ''}
        progress={exportProgress}
        etaSeconds={exportEta}
        note="The video plays through once in real time. Keep this tab open."
      />

      <Dialog
        open={leaveOpen}
        onClose={() => setLeaveOpen(false)}
        title="Your latest changes aren't saved"
        description="We couldn't reach the server. If you leave now, edits since the last save are lost. We'll keep retrying while you stay."
        actions={<>
          <Button variant="secondary" onClick={() => navigate('/dashboard')}>Leave anyway</Button>
          <Button variant="primary" data-autofocus onClick={() => setLeaveOpen(false)}>Stay and keep trying</Button>
        </>}
      />

      <Dialog
        open={retranscribeOpen}
        onClose={() => setRetranscribeOpen(false)}
        title="Transcribe this video again?"
        description="New captions replace the current ones, including your text edits and word effects. You can undo this afterwards."
        actions={<>
          <Button variant="secondary" data-autofocus onClick={() => setRetranscribeOpen(false)}>Keep my captions</Button>
          <Button variant="primary" onClick={() => { setRetranscribeOpen(false); handleRetranscribe(); }}>Transcribe again</Button>
        </>}
      />

      <Dialog
        open={showShortcuts}
        onClose={() => setShowShortcuts(false)}
        title="Keyboard shortcuts"
        size="md"
        actions={<Button variant="primary" onClick={() => setShowShortcuts(false)}>Done</Button>}
      >
        <div className="kb-list">
          {[
            { section: 'Playback' },
            { keys: ['Space'], desc: 'Play or pause' },
            { keys: ['K'], desc: 'Play or pause' },
            { keys: ['J'], desc: 'Back 10 seconds' },
            { keys: ['L'], desc: 'Forward 10 seconds' },
            { keys: ['←'], desc: 'Back 5 seconds' },
            { keys: ['→'], desc: 'Forward 5 seconds' },
            { keys: ['Shift', '←'], desc: 'Back 1 second' },
            { keys: ['Shift', '→'], desc: 'Forward 1 second' },
            { section: 'Editing' },
            { keys: ['⌘', 'Z'], desc: 'Undo' },
            { keys: ['⌘', 'Shift', 'Z'], desc: 'Redo' },
            { keys: ['S'], desc: 'Split the caption at the playhead' },
            { keys: ['['], desc: 'Start the current word 50 ms earlier' },
            { keys: [']'], desc: 'Start the current word 50 ms later' },
            { section: 'Project' },
            { keys: ['⌘', 'S'], desc: 'Save now (edits also save on their own)' },
            { keys: ['⌘', 'E'], desc: 'Export the video' },
            { keys: ['?'], desc: 'Show this list' },
          ].map((item, i) => item.section
            ? <div key={i} className="kb-section">{item.section}</div>
            : (
              <div key={i} className="kb-row">
                <span>{item.desc}</span>
                <span className="kb-keys">{item.keys.map((k) => <kbd key={k}>{k}</kbd>)}</span>
              </div>
            ))}
          <p className="kb-note">On Windows and Linux, use Ctrl where it says ⌘.</p>
        </div>
      </Dialog>
    </div>
  );
};

export default VideoEditor;
