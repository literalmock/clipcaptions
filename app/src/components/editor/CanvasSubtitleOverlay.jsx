/**
 * CanvasSubtitleOverlay.jsx
 *
 * Drop-in replacement for SubtitleOverlay.jsx.
 * Renders captions onto a <canvas> element sitting exactly over the video,
 * using CanvasCaptionRenderer for pixel-perfect Ali Abdaal (and all other) styles.
 *
 * Preserves:
 *  - Pointer-based, rAF, binary-search-on-seek word sync
 *  - drag-to-reposition via pointer events propagated as onUpdateStyle
 *  - All template themes (classic / viral / mrbeast / aliAbdaal)
 *  - Text effects (fade / slideUp / wordPop / highlightSweep)
 *
 * Animation improvements:
 *  - rAF loop keeps drawing during a 280ms window after any word/block change
 *    so crossfades and block-entry animations from CanvasCaptionRenderer render
 *    smoothly (not just on the single frame when the index flips).
 *  - currentTime is passed directly into renderFrame so the renderer can use
 *    real video time for its animation state — making it export-safe.
 */

import { useEffect, useRef, useMemo, useCallback, memo } from 'react';
import { CanvasCaptionRenderer, setupCanvas } from '../../renderer/CanvasCaptionRenderer';
import { getTemplateDescriptor, applyStyleOverrides } from '../../renderer/templateDescriptors';

// ─── Constants ───────────────────────────────────────────────────────────────
const SAFE_AREA = 0.08; // fraction inset from container edges for drag clamping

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

// ─── useCanvasSync ─────────────────────────────────────────────────────────────
/**
 * Runs a rAF loop that:
 *  1. Finds the active word index from video.currentTime (no OFFSET)
 *  2. Draws the canvas DIRECTLY when the index changes — zero React state involved
 *  3. Keeps drawing for ANIM_WINDOW seconds after each change for smooth animations
 *
 * Returns pointerRef so the component can reset it to -999 (sentinel) to
 * force a redraw after a canvas-setup or renderer change.
 */
const useCanvasSync = ({
  videoRef,
  canvasRef,
  ctxRef,
  rendererRef,
  captionBoundsRef,
  dragRef,
  wordsRef,
  subtitleRef,
  dimsRef,
}) => {
  const pointerRef = useRef(-1);

  useEffect(() => {
    const video = videoRef?.current;
    if (!video) return;

    let rafId;
    let lastTime = -1;

    // Animation window tracking — allows the rAF loop to keep drawing
    // for a short period after a word or block change so CSS-free transitions
    // (crossfades, entry animations) render smoothly.
    let _lastWordChangeT  = -999;
    let _lastBlockChangeT = -999;
    let _lastBlockId      = null;

    // How long to keep drawing after an event (in video seconds).
    // Must be >= the longest animation duration in CanvasCaptionRenderer.
    const ANIM_WINDOW = 0.28;

    const tick = () => {
      const ct       = video.currentTime;
      const ctx      = ctxRef.current;
      const renderer = rendererRef.current;
      const wList    = wordsRef.current;
      const sub      = subtitleRef.current;
      const dims     = dimsRef.current;

      if (!ctx || !renderer || !wList?.length || !sub || dims.width <= 0) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      // ── Find active word index ────────────────────────────────────────────
      const t = ct; // direct time — no OFFSET needed when drawing in rAF
      let idx = pointerRef.current;

      if (Math.abs(ct - lastTime) > 0.5 || idx === -999) {
        // Seek detected OR forced-redraw sentinel
        idx = binarySearchIndex(wList, t);
      } else if (idx >= 0 && idx < wList.length) {
        const cur = wList[idx];
        if (t > cur.end) {
          while (idx < wList.length - 1 && t > wList[idx].end) {
            if (t >= wList[idx + 1].start && t <= wList[idx + 1].end) { idx++; break; }
            if (t < wList[idx + 1].start) break;
            idx++;
          }
          if (idx >= wList.length) idx = wList.length - 1;
        } else if (t < cur.start) {
          idx = binarySearchIndex(wList, t);
        }
      } else {
        idx = binarySearchIndex(wList, t);
      }

      lastTime = ct;

      // ── Detect changes ────────────────────────────────────────────────────
      const wordChanged    = idx !== pointerRef.current;
      const currentBlockId = sub?.id ?? sub?.start;
      const blockChanged   = currentBlockId !== _lastBlockId;

      if (wordChanged)  { pointerRef.current = idx; _lastWordChangeT = ct; }
      if (blockChanged) { _lastBlockChangeT = ct; _lastBlockId = currentBlockId; }

      // ── Decide whether to redraw ──────────────────────────────────────────
      // Always draw if something changed; keep drawing during the animation
      // window so the renderer's crossfades & entry animations finish smoothly.
      const inAnimWindow = (ct - _lastWordChangeT  < ANIM_WINDOW) ||
                           (ct - _lastBlockChangeT < ANIM_WINDOW);
      const shouldDraw   = wordChanged || blockChanged || inAnimWindow || idx === -999;

      if (shouldDraw) {
        // DRAW DIRECTLY — no setState, no re-render, no useEffect
        ctx.clearRect(0, 0, dims.width, dims.height);
        const bounds = renderer.renderFrame(
          ctx,
          { ...sub, words: wList },
          idx,
          { width: dims.width, height: dims.height },
          ct  // ← real video time drives the renderer's animation state
        );

        // Update caption bounds ref for drag handle positioning
        captionBoundsRef.current = bounds ?? null;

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
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  // Stable refs only — this effect intentionally runs once per video element mount
  }, [videoRef, canvasRef, ctxRef, rendererRef, captionBoundsRef, dragRef, wordsRef, subtitleRef, dimsRef]);

  return pointerRef;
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
  const dragRef          = useRef(null);   // the drag handle <div>
  const pointerStart     = useRef(null);
  const captionBoundsRef = useRef(null);   // bounding rect of the rendered caption

  const themeKey = subtitle?.style?.theme || 'classic';

  // ── Build word list ────────────────────────────────────────────────────────
  const wordsList = useMemo(() => {
    // Use subtitle.words (transcribed timestamps) ONLY when the joined text still
    // matches the current subtitle.text. If the user has edited the text, the
    // old word tokens won't match — we fall back to evenly-spaced fake timestamps
    // so the canvas always renders what the user actually typed.
    let rawWords;
    if (Array.isArray(subtitle?.words) && subtitle.words.length > 0) {
      const joinedWords = subtitle.words.map((w) => w.word).join(' ');
      const currentText = (subtitle?.text || '').trim();
      // Compare case-insensitively to handle uppercase transforms
      const wordsMatchText = joinedWords.toLowerCase().replace(/\s+/g, ' ') ===
                             currentText.toLowerCase().replace(/\s+/g, ' ');
      rawWords = wordsMatchText ? subtitle.words : fallbackWords(subtitle);
    } else {
      rawWords = fallbackWords(subtitle);
    }
    const tmpl = getTemplateDescriptor(themeKey);
    if (tmpl.text.textTransform === 'uppercase') {
      return rawWords.map((w) => ({ ...w, word: w.word.toUpperCase() }));
    }
    return rawWords;
  }, [subtitle?.text, subtitle?.words, subtitle?.start, subtitle?.end, themeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Stable refs that the rAF loop reads without causing re-subscriptions ───
  const wordsRef   = useRef(wordsList);
  const subtitleRef = useRef(subtitle);
  const dimsRef    = useRef({ width: containerWidth, height: containerHeight });

  // Keep refs current on every render (no re-mount of the rAF loop)
  useEffect(() => { wordsRef.current = wordsList; },              [wordsList]);
  useEffect(() => { subtitleRef.current = subtitle; },            [subtitle]);
  useEffect(() => { dimsRef.current = { width: containerWidth, height: containerHeight }; },
    [containerWidth, containerHeight]);

  // ── Start the rAF draw loop ────────────────────────────────────────────────
  const pointerRef = useCanvasSync({
    videoRef,
    canvasRef,
    ctxRef,
    rendererRef,
    captionBoundsRef,
    dragRef,
    wordsRef,
    subtitleRef,
    dimsRef,
  });

  // ── Effect A: Canvas setup — runs only when container dimensions change ────
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || containerWidth <= 0 || containerHeight <= 0) return;
    ctxRef.current = setupCanvas(canvas, containerWidth, containerHeight);
    // Force the rAF loop to redraw with the fresh ctx
    pointerRef.current = -999;
  }, [containerWidth, containerHeight, pointerRef]);

  // ── Effect B: Renderer init — runs only when theme changes ────────────────
  useEffect(() => {
    const tmpl = getTemplateDescriptor(themeKey);
    const renderer = new CanvasCaptionRenderer(tmpl);
    rendererRef.current = renderer;
    renderer.loadFonts().then(() => {
      // Fonts ready — force a clean redraw
      pointerRef.current = -999;
    });
  }, [themeKey, pointerRef]);

  // ── Effect C: Style overrides — runs when subtitle.style or theme changes ──
  // (This is separate from theme init so drag-repositioned style also updates)
  useEffect(() => {
    if (!rendererRef.current) return;
    const tmpl = getTemplateDescriptor(themeKey);
    const st = subtitle?.style || {};
    rendererRef.current.template = applyStyleOverrides(tmpl, st);
    // Force redraw to reflect new position/colour overrides
    pointerRef.current = -999;
  // subtitle?.style is an object — we use the subtitle reference itself as
  // a proxy; JSON-serialising style would be expensive and adds complexity.
  }, [subtitle?.style, themeKey, pointerRef]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Drag handlers (same contract as SubtitleOverlay) ─────────────────────
  const safeInsetX = Math.max(14, containerWidth  * SAFE_AREA);
  const safeInsetY = Math.max(14, containerHeight * SAFE_AREA);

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
