// Draws the whole caption scene over the video with the shared engine.
// The same renderFrame() the worker runs, so what you see is what exports.

import { useCallback, useEffect, useMemo, useRef, useState, memo } from 'react';
import { CaptionRenderer, makeViewport, sortCaptions, resolveStyle, safeRect, clampPositionToSafeZone } from '@caption-engine';
import { ensureFonts, onFontsReady, setupCanvas } from '../../editor/engine';
import { useFrame } from '../../editor/clock';

const CaptionOverlay = ({
  captions,
  captionStyle,
  width,
  height,
  videoRef,
  onMovePosition,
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
    const b = bounds[0];
    if (b && interactive && !dragRef.current) {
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

  const onPointerDown = useCallback((e) => {
    if (!interactive) return;
    e.stopPropagation();
    e.preventDefault();
    const style = resolveStyle(captionStyle || {});
    handleRef.current?.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: style.position.preset === 'custom' ? style.position.x : 0.5,
      originY: style.position.preset === 'custom' ? style.position.y : (boundsRef.current[0] ? (boundsRef.current[0].y + boundsRef.current[0].h / 2) / height : 0.88),
      safeZone: style.position.safeZone,
      box: boundsRef.current[0],
    };
    if (handleRef.current) handleRef.current.style.cursor = 'grabbing';
  }, [interactive, captionStyle, height]);

  const onPointerMove = useCallback((e) => {
    const d = dragRef.current;
    if (!d) return;
    const vp = viewportRef.current;
    const nx = d.originX + (e.clientX - d.startX) / width;
    const ny = d.originY + (e.clientY - d.startY) / height;
    const boxW = d.box ? d.box.w / vp.scale : 0;
    const boxH = d.box ? d.box.h / vp.scale : 0;
    const next = clampPositionToSafeZone(nx, ny, vp, d.safeZone, boxW, boxH);
    onMovePosition?.(next);
  }, [width, height, onMovePosition]);

  const onPointerUp = useCallback(() => {
    dragRef.current = null;
    if (handleRef.current) handleRef.current.style.cursor = 'grab';
    dirtyRef.current = true;
  }, []);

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
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          opacity: 0,
          cursor: 'grab',
          touchAction: 'none',
          pointerEvents: 'none',
          borderRadius: 8,
          outline: '1.5px solid rgba(108,92,231,0.85)',
          outlineOffset: 4,
          transition: 'opacity 0.15s ease',
        }}
      />
    </>
  );
};

export default memo(CaptionOverlay);
