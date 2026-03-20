/**
 * CanvasSubtitleOverlay.jsx
 *
 * Drop-in replacement for SubtitleOverlay.jsx.
 * Renders captions onto a <canvas> element sitting exactly over the video,
 * using CanvasCaptionRenderer for pixel-perfect Ali Abdaal (and all other) styles.
 *
 * Preserves:
 *  - useWordSync hook (pointer-based, rAF, binary-search on seek) ← unchanged
 *  - drag-to-reposition via pointer events propagated as onUpdateStyle
 *  - All template themes (classic / viral / mrbeast / aliAbdaal)
 *  - Text effects (fade / slideUp / wordPop / highlightSweep)
 */

import { useEffect, useRef, useState, useMemo, useCallback, memo } from 'react';
import { CanvasCaptionRenderer, setupCanvas } from '../../renderer/CanvasCaptionRenderer';
import { getTemplateDescriptor, applyStyleOverrides } from '../../renderer/templateDescriptors';

// ─── Constants ───────────────────────────────────────────────────────────────
const OFFSET = 0.08;          // visual lead (seconds) to compensate for audio/video lag
const SAFE_AREA = 0.08;       // fraction inset from container edges for drag clamping

// ─── Binary search (same as SubtitleOverlay) ─────────────────────────────────
const binarySearchIndex = (words, time) => {
  let lo = 0, hi = words.length - 1, idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (time >= words[mid].start) { idx = mid; lo = mid + 1; }
    else hi = mid - 1;
  }
  return Math.max(0, idx);
};

// ─── useWordSync (identical logic to SubtitleOverlay) ────────────────────────
const useWordSync = (words, videoRef) => {
  const [activeIndex, setActiveIndex] = useState(-1);
  const pointerRef = useRef(-1);
  const wordsRef   = useRef(words);

  useEffect(() => {
    wordsRef.current = words;
    if (videoRef.current) {
      const idx = binarySearchIndex(words, videoRef.current.currentTime + OFFSET);
      pointerRef.current = idx;
      setActiveIndex(idx);
    }
  }, [words, videoRef]);

  useEffect(() => {
    const video = videoRef?.current;
    if (!video) return;
    let rafId;
    let lastTime = video.currentTime;

    const handleSeek = (t) => {
      const idx = binarySearchIndex(wordsRef.current, t);
      if (idx !== pointerRef.current) { pointerRef.current = idx; setActiveIndex(idx); }
    };

    const updateWordPointer = (t) => {
      let idx = pointerRef.current;
      const wList = wordsRef.current;
      if (!wList?.length) return;
      if (idx === -1) { if (t >= wList[0].start) handleSeek(t); return; }
      const cur = wList[idx];
      if (cur && t > cur.end) {
        while (idx < wList.length - 1 && t > wList[idx].end) {
          if (t >= wList[idx + 1].start && t <= wList[idx + 1].end) { idx++; break; }
          if (t < wList[idx + 1].start) break;
          idx++;
        }
        if (idx >= wList.length) idx = wList.length - 1;
        if (idx !== pointerRef.current) { pointerRef.current = idx; setActiveIndex(idx); }
      } else if (cur && t < cur.start) {
        handleSeek(t);
      }
    };

    const tick = () => {
      const ct  = video.currentTime;
      const t   = ct + OFFSET * (video.playbackRate || 1);
      if (Math.abs(ct - lastTime) > 0.5) handleSeek(t);
      else updateWordPointer(t);
      lastTime = ct;
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [videoRef]);

  return activeIndex;
};

// ─── Fallback word timestamps ─────────────────────────────────────────────────
const fallbackWords = (subtitle) => {
  const tokens = String(subtitle?.text || '').split(/\s+/).filter(Boolean);
  const start  = Number(subtitle?.start) || 0;
  const end    = Math.max(start + 0.2, Number(subtitle?.end) || start + 0.2);
  const dur    = end - start;
  return tokens.map((word, i) => ({
    word,
    start: start + (dur * i) / Math.max(tokens.length, 1),
    end:   i === tokens.length - 1
      ? end
      : start + (dur * (i + 1)) / Math.max(tokens.length, 1),
  }));
};

// ─── Component ────────────────────────────────────────────────────────────────
const CanvasSubtitleOverlay = ({
  subtitle,
  containerWidth,
  containerHeight,
  onUpdateStyle,
  videoRef,
}) => {
  const canvasRef   = useRef(null);
  const ctxRef      = useRef(null);
  const rendererRef = useRef(null);

  // Drag state
  const dragRef         = useRef(null);   // the drag handle <div>
  const pointerStart    = useRef(null);
  const captionBoundsRef = useRef(null);  // bounding rect of the rendered caption

  const themeKey = subtitle?.style?.theme || 'classic';

  // ── Build word list ────────────────────────────────────────────────────────
  const wordsList = useMemo(() => {
    const rawWords = Array.isArray(subtitle?.words) && subtitle.words.length > 0
      ? subtitle.words
      : fallbackWords(subtitle);
    const tmpl   = getTemplateDescriptor(themeKey);
    if (tmpl.text.textTransform === 'uppercase') {
      return rawWords.map((w) => ({ ...w, word: w.word.toUpperCase() }));
    }
    return rawWords;
  }, [subtitle, themeKey]);

  const activeWordIdx = useWordSync(wordsList, videoRef);

  // ── Build / re-use renderer when template changes ──────────────────────────
  useEffect(() => {
    const tmpl = getTemplateDescriptor(themeKey);
    rendererRef.current = new CanvasCaptionRenderer(tmpl);
    rendererRef.current.loadFonts();
  }, [themeKey]);

  // ── Master render effect – runs whenever anything visible changes ─────────
  useEffect(() => {
    const canvas = canvasRef.current;
    const renderer = rendererRef.current;
    if (!canvas || !renderer || !subtitle || containerWidth <= 0 || containerHeight <= 0) return;

    // Always re-setup canvas when dimensions change (handles window resize / zoom)
    ctxRef.current = setupCanvas(canvas, containerWidth, containerHeight);
    const ctx = ctxRef.current;

    // Override position/style from user-dragged edits
    const st = subtitle.style || {};
    const tmpl = getTemplateDescriptor(themeKey);
    renderer.template = applyStyleOverrides(tmpl, st);

    ctx.clearRect(0, 0, containerWidth, containerHeight);
    const bounds = renderer.renderFrame(
      ctx,
      { ...subtitle, words: wordsList },
      activeWordIdx,
      { width: containerWidth, height: containerHeight }
    );

    // Store caption bounds so the drag handle can be sized exactly to the caption
    captionBoundsRef.current = bounds ?? null;

    // Position the drag handle div over the caption bounds
    const handle = dragRef.current;
    if (handle && bounds) {
      handle.style.left   = `${bounds.x}px`;
      handle.style.top    = `${bounds.y}px`;
      handle.style.width  = `${bounds.w}px`;
      handle.style.height = `${bounds.h}px`;
      handle.style.pointerEvents = 'auto';
    } else if (handle) {
      handle.style.pointerEvents = 'none';
    }
  }, [activeWordIdx, subtitle, wordsList, containerWidth, containerHeight, themeKey]);

  // ── Drag handlers (same contract as SubtitleOverlay) ─────────────────────
  const safeInsetX  = Math.max(14, containerWidth  * SAFE_AREA);
  const safeInsetY  = Math.max(14, containerHeight * SAFE_AREA);

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  const onPointerDown = useCallback((e) => {
    e.stopPropagation();
    e.preventDefault();
    dragRef.current?.setPointerCapture(e.pointerId);
    // Temporarily expand to full container so drag can leave the caption area
    if (dragRef.current) {
      dragRef.current.style.left   = '0';
      dragRef.current.style.top    = '0';
      dragRef.current.style.width  = `${containerWidth}px`;
      dragRef.current.style.height = `${containerHeight}px`;
    }
    const st = subtitle?.style || {};
    const currCX = (st.xPct ?? 0.5) * containerWidth;
    const currCY = (st.yPct ?? 0.88) * containerHeight;
    pointerStart.current = { clientX: e.clientX, clientY: e.clientY, centerX: currCX, centerY: currCY };
  }, [subtitle, containerWidth, containerHeight]);

  const onPointerMove = useCallback((e) => {
    if (!pointerStart.current) return;
    const dx = e.clientX - pointerStart.current.clientX;
    const dy = e.clientY - pointerStart.current.clientY;
    onUpdateStyle(subtitle.id, {
      position: 'custom',
      xPct: clamp(pointerStart.current.centerX + dx, safeInsetX, containerWidth  - safeInsetX) / containerWidth,
      yPct: clamp(pointerStart.current.centerY + dy, safeInsetY, containerHeight - safeInsetY) / containerHeight,
    });
  }, [subtitle, containerWidth, containerHeight, safeInsetX, safeInsetY, onUpdateStyle]);

  const onPointerUp = useCallback(() => {
    pointerStart.current = null;
    // Shrink drag handle back to the caption bounds after drag ends
    const handle = dragRef.current;
    const bounds = captionBoundsRef.current;
    if (handle && bounds) {
      handle.style.left   = `${bounds.x}px`;
      handle.style.top    = `${bounds.y}px`;
      handle.style.width  = `${bounds.w}px`;
      handle.style.height = `${bounds.h}px`;
    }
  }, []);

  if (!subtitle) return null;

  return (
    <>
      {/* Canvas (pixel-perfect rendering, pointer-events off) */}
      <canvas
        ref={canvasRef}
        style={{
          position:      'absolute',
          inset:         0,
          pointerEvents: 'none',
          display:       'block',
        }}
      />

      {/*
        Invisible drag handle.
        pointer-events is 'none' by default so play/pause clicks pass through.
        During an active drag (pointerStart is set), we capture directly on the
        element via setPointerCapture so pointer-events don't need to be 'auto'.
        We set 'auto' only while a pointer is DOWN via onPointerDown itself.
      */}
      <div
        ref={dragRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{
          position:    'absolute',
          inset:       0,
          cursor:      'grab',
          touchAction: 'none',
          pointerEvents: 'none',  // transparent by default — clicks fall through to play/pause
        }}
      />
    </>
  );
};

export default memo(CanvasSubtitleOverlay);
