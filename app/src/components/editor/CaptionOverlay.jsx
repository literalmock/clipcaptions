// Draws the whole caption scene over the video with the shared engine.
// The same renderFrame() the worker runs, so what you see is what exports.

import { useCallback, useEffect, useMemo, useRef, useState, memo } from 'react';
import { CaptionRenderer, makeViewport, sortCaptions, resolveStyle, safeRect, clampPositionToFrame } from '@caption-engine';
import { ensureFonts, onFontsReady, setupCanvas } from '../../editor/engine';
import { useFrame } from '../../editor/clock';

// The grips are drawn into the caption canvas rather than added to the DOM.
// The outline box is resized from the draw loop, and six absolutely-positioned
// children of a box that resizes sixty times a second is sixty layout passes
// and sixty shadow repaints a second — enough to stutter the whole editor. On
// the canvas they are six more circles in a pass that is already happening.
const GRIP_R = 6;      // drawn radius, css px
const GRIP_HIT = 15;   // how near a press has to land, css px
const GRIP_FILL = '#ffffff';
const GRIP_LINE = '#6c5ce7';

// Corners scale the captions. The side grips only change how wide a line may
// run before it wraps, which is how a caption is made to break over more lines.
const gripsOf = (b) => [
  { mode: 'scale', cursor: 'nwse-resize', x: b.x,        y: b.y },
  { mode: 'scale', cursor: 'nesw-resize', x: b.x + b.w,  y: b.y },
  { mode: 'scale', cursor: 'nesw-resize', x: b.x,        y: b.y + b.h },
  { mode: 'scale', cursor: 'nwse-resize', x: b.x + b.w,  y: b.y + b.h },
  { mode: 'width', cursor: 'ew-resize',   x: b.x,        y: b.y + b.h / 2 },
  { mode: 'width', cursor: 'ew-resize',   x: b.x + b.w,  y: b.y + b.h / 2 },
];

function gripAt(b, x, y) {
  let best = null;
  let bestD = GRIP_HIT;
  for (const g of gripsOf(b)) {
    const d = Math.hypot(x - g.x, y - g.y);
    if (d <= bestD) { best = g; bestD = d; }
  }
  return best;
}

function drawGrips(ctx, b) {
  ctx.save();
  ctx.lineWidth = 2;
  ctx.fillStyle = GRIP_FILL;
  ctx.strokeStyle = GRIP_LINE;
  for (const g of gripsOf(b)) {
    ctx.beginPath();
    ctx.arc(g.x, g.y, GRIP_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

const MIN_FONT = 14;
const MAX_FONT = 220;
const MIN_WIDTH = 0.15;
const MAX_WIDTH = 1;

const clampNum = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round3 = (v) => Math.round(v * 1000) / 1000;

const CaptionOverlay = ({
  captions,
  captionStyle,
  width,
  height,
  videoRef,
  onMovePosition,
  onResizeStyle,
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
  const hoverRef = useRef(false);
  const rectRef = useRef(null);
  const pendingStyleRef = useRef(null);

  const resizable = interactive && Boolean(onResizeStyle);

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
    rectRef.current = null;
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

    // A resize drag leaves its newest value here instead of calling setState
    // on every pointer event: a trackpad fires several of those between two
    // frames, and only the last one is worth a re-render.
    const queued = pendingStyleRef.current;
    if (queued) { pendingStyleRef.current = null; onResizeStyle?.(queued); }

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
      // Grips only while the captions are under the pointer, or being resized.
      if (resizable && (hoverRef.current || dragRef.current?.resizing)) drawGrips(ctx, b);
    } else if (!dragRef.current) {
      handle.style.opacity = '0';
      handle.style.pointerEvents = 'none';
    }
  });

  // The canvas rect is read when the pointer arrives, not on every move: the
  // draw loop writes to the handle's box each frame, so a rect read mid-move
  // would force a synchronous layout on each one.
  const onPointerEnter = useCallback(() => {
    hoverRef.current = true;
    rectRef.current = canvasRef.current?.getBoundingClientRect() || null;
    dirtyRef.current = true;
  }, []);

  const onPointerLeave = useCallback(() => {
    hoverRef.current = false;
    dirtyRef.current = true;
  }, []);

  const onPointerMove = useCallback((e) => {
    const handle = handleRef.current;
    const box = boundsRef.current[boundsRef.current.length - 1];
    if (!handle || !box || !resizable || dragRef.current) return;
    const rect = rectRef.current || (rectRef.current = canvasRef.current?.getBoundingClientRect());
    if (!rect) return;
    const grip = gripAt(box, e.clientX - rect.left, e.clientY - rect.top);
    const want = grip ? grip.cursor : 'grab';
    if (handle.style.cursor !== want) handle.style.cursor = want;
  }, [resizable]);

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

  // A corner scales the captions about the centre of their box: the type size
  // and the wrap width move together, so the line breaks hold and the caption
  // simply gets bigger or smaller. A side grip moves only the wrap width.
  const startResize = useCallback((e, grip, box) => {
    const rect = rectRef.current || canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const style = resolveStyle(captionStyle || {});
    const vp = viewportRef.current;
    const cx = rect.left + box.x + box.w / 2;
    const cy = rect.top + box.y + box.h / 2;
    const reach = (ev) => (grip.mode === 'width'
      ? Math.abs(ev.clientX - cx)
      : Math.hypot(ev.clientX - cx, ev.clientY - cy));
    const start = Math.max(reach(e), 8);
    let sent = null;

    const onMove = (ev) => {
      const d = dragRef.current;
      if (!d) return;
      d.moved = true;
      let patch;
      if (grip.mode === 'width') {
        const boxW = (reach(ev) * 2) / vp.scale;
        patch = { maxWidth: round3(clampNum(boxW / vp.refWidth, MIN_WIDTH, MAX_WIDTH)) };
      } else {
        const factor = Math.max(reach(ev), 4) / start;
        patch = {
          fontSize: Math.round(clampNum(style.font.size * factor, MIN_FONT, MAX_FONT)),
          maxWidth: round3(clampNum(style.layout.maxWidth * factor, MIN_WIDTH, MAX_WIDTH)),
        };
      }
      // Both numbers are rounded, so most moves land on the size the captions
      // already have. Laying every caption out again for those shows nothing.
      if (sent && sent.fontSize === patch.fontSize && sent.maxWidth === patch.maxWidth) return;
      sent = patch;
      pendingStyleRef.current = patch;
      dirtyRef.current = true;
    };

    const onUp = () => endDrag();

    dragRef.current = { resizing: true, moved: false, onMove, onUp };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);

    const handle = handleRef.current;
    if (handle) { handle.style.cursor = grip.cursor; handle.dataset.dragging = 'true'; }
  }, [captionStyle, endDrag]);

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

    if (resizable && box) {
      const rect = canvasRef.current?.getBoundingClientRect();
      rectRef.current = rect || null;
      const grip = rect && gripAt(box, e.clientX - rect.left, e.clientY - rect.top);
      if (grip) { startResize(e, grip, box); return; }
    }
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
  }, [interactive, captionStyle, height, width, onMovePosition, onTogglePlay, endDrag, resizable, startResize]);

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
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onPointerMove={onPointerMove}
        className="caption-drag-handle"
        title={resizable ? 'Drag to reposition captions, or pull a grip to resize them' : 'Drag to reposition captions'}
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
