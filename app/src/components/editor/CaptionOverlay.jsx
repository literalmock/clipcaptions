// Draws the whole caption scene over the video with the shared engine.
// The same renderFrame() the worker runs, so what you see is what exports.

import { useCallback, useEffect, useMemo, useRef, useState, memo } from 'react';
import { CaptionRenderer, makeViewport, sortCaptions, resolveStyle, safeRect, clampPositionToFrame } from '@caption-engine';
import { ensureFonts, onFontsReady, setupCanvas } from '../../editor/engine';
import { useFrame } from '../../editor/clock';

const CaptionOverlay = ({
  captions,
  captionStyle,
  width,
  height,
  videoRef,
  onMovePosition,
  onTogglePlay,
  showSafeZone = false,
  interactive = true,
}) => {
  const canvasRef = useRef(null);
  const ctxRef = useRef(null);
  const boundsRef = useRef([]);
  const handleRef = useRef(null);
  const dragRef = useRef(null);
  const dirtyRef = useRef(true);
  const lastTimeRef = useRef(-1);

  const [renderer] = useState(() => new CaptionRenderer());

  const scene = useMemo(
    () => ({ captions: sortCaptions(captions || []), style: captionStyle || {} }),
    [captions, captionStyle]
  );
  const sceneRef = useRef(scene);

  const viewport = useMemo(() => makeViewport(width, height), [width, height]);
  const viewportRef = useRef(viewport);

  // Refs the draw loop reads are synced in effects, never during render.
  useEffect(() => { sceneRef.current = scene; dirtyRef.current = true; }, [scene]);
  useEffect(() => { viewportRef.current = viewport; dirtyRef.current = true; }, [viewport]);

  useEffect(() => { ensureFonts(); }, []);

  useEffect(() => onFontsReady(() => {
    renderer.invalidate();
    dirtyRef.current = true;
  }), [renderer]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0 || height <= 0) return;
    ctxRef.current = setupCanvas(canvas, width, height);
    renderer.invalidate();
    dirtyRef.current = true;
  }, [width, height, renderer]);

  useFrame(() => {
    const ctx = ctxRef.current;
    const video = videoRef?.current;
    if (!ctx || !video) return;
    const t = video.currentTime;
    if (!dirtyRef.current && t === lastTimeRef.current) return;
    lastTimeRef.current = t;
    dirtyRef.current = false;

    const vp = viewportRef.current;
    ctx.clearRect(0, 0, vp.width, vp.height);
    const bounds = renderer.renderFrame(ctx, sceneRef.current, t, vp);
    boundsRef.current = bounds;

    const handle = handleRef.current;
    if (!handle) return;
    // The last entry is the caption that started most recently, which is the
    // one being spoken when an outgoing caption is still playing its exit.
    const b = bounds[bounds.length - 1];
    if (b && interactive) {
      // Synced every frame, during a drag too. Freezing it while dragging left
      // the outline behind while the caption moved.
      handle.style.transform = `translate(${b.x}px, ${b.y}px)`;
      handle.style.width = `${b.w}px`;
      handle.style.height = `${b.h}px`;
      handle.style.opacity = '1';
      handle.style.pointerEvents = 'auto';
    } else if (!dragRef.current) {
      handle.style.opacity = '0';
      handle.style.pointerEvents = 'none';
    }
  });

  const endDrag = useCallback(() => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    window.removeEventListener('pointermove', d.onMove);
    window.removeEventListener('pointerup', d.onUp);
    window.removeEventListener('pointercancel', d.onUp);
    const handle = handleRef.current;
    if (handle) { handle.style.cursor = 'grab'; handle.dataset.dragging = 'false'; }
    dirtyRef.current = true;
    return d;
  }, []);

  // Drags are tracked on the window rather than through pointer capture. Capture
  // is lost whenever the pointer leaves the window or the node is restyled
  // mid-drag, which left the caption stuck to the cursor until the next click.
  const onPointerDown = useCallback((e) => {
    if (!interactive || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    endDrag();

    const style = resolveStyle(captionStyle || {});
    const box = boundsRef.current[boundsRef.current.length - 1];
    const vp = viewportRef.current;
    const originY = style.position.preset === 'custom'
      ? style.position.y
      : (box ? (box.y + box.h / 2) / height : 0.88);
    const originX = style.position.preset === 'custom' ? style.position.x : 0.5;

    const onMove = (ev) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = ev.clientX - d.startX;
      const dy = ev.clientY - d.startY;
      if (!d.moved && Math.hypot(dx, dy) < 4) return; // a click, not a drag yet
      d.moved = true;
      const boxW = d.box ? d.box.w / vp.scale : 0;
      const boxH = d.box ? d.box.h / vp.scale : 0;
      onMovePosition?.(clampPositionToFrame(d.originX + dx / width, d.originY + dy / height, vp, boxW, boxH));
    };

    const onUp = () => {
      const d = endDrag();
      // A press that never moved is a click on the video, not a reposition.
      if (d && !d.moved) onTogglePlay?.();
    };

    dragRef.current = { startX: e.clientX, startY: e.clientY, originX, originY, box, moved: false, onMove, onUp };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);

    const handle = handleRef.current;
    if (handle) { handle.style.cursor = 'grabbing'; handle.dataset.dragging = 'true'; }
  }, [interactive, captionStyle, height, width, onMovePosition, onTogglePlay, endDrag]);

  useEffect(() => endDrag, [endDrag]);

  const safe = showSafeZone ? safeRect(viewport, resolveStyle(captionStyle || {}).position.safeZone) : null;

  return (
    <>
      <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', display: 'block' }} />

      {safe && (
        <div
          style={{
            position: 'absolute',
            left: safe.x * viewport.scale,
            top: safe.y * viewport.scale,
            width: safe.w * viewport.scale,
            height: safe.h * viewport.scale,
            border: '1px dashed rgba(108,92,231,0.75)',
            borderRadius: 6,
            pointerEvents: 'none',
            boxShadow: '0 0 0 9999px rgba(0,0,0,0.28)',
          }}
        />
      )}

      <div
        ref={handleRef}
        onPointerDown={onPointerDown}
        className="caption-drag-handle"
        title="Drag to reposition captions"
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          opacity: 0,
          cursor: 'grab',
          touchAction: 'none',
          pointerEvents: 'none',
          borderRadius: 10,
          transition: 'opacity 0.15s ease',
        }}
      />
    </>
  );
};

export default memo(CaptionOverlay);
