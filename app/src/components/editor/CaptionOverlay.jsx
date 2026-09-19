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
const FRAME_PAD = 2;   // gap between the painted captions and their frame, css px
const REACH = 16;      // how far outside the frame still counts as the caption
const GRIP_FILL = '#ffffff';
// Chroma blue, the selection colour everywhere in the app. The canvas cannot
// read CSS variables, so the token is repeated here.
const GRIP_LINE = '#2F66F5';
const FRAME_LINE = 'rgba(47, 102, 245, 0.95)';
const FRAME_FILL = 'rgba(47, 102, 245, 0.07)';

// The frame sits a little outside the glyphs, so the grips hug a border rather
// than the letters. Everything — drawing, hit testing, the hit area in the DOM
// — is measured from it, so they cannot drift apart.
const frameOf = (b) => ({ x: b.x - FRAME_PAD, y: b.y - FRAME_PAD, w: b.w + FRAME_PAD * 2, h: b.h + FRAME_PAD * 2 });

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

// Drawn every frame with the captions instead of being a CSS :hover outline on
// a DOM box. A browser only re-evaluates :hover when the pointer moves, not
// when the box moves under a still pointer — which is what resizing does, so
// the border kept vanishing mid-drag and failing to appear as captions changed.
function drawFrame(ctx, f) {
  ctx.save();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = FRAME_LINE;
  ctx.fillStyle = FRAME_FILL;
  ctx.beginPath();
  const r = Math.min(10, f.w / 2, f.h / 2);
  ctx.moveTo(f.x + r, f.y);
  ctx.arcTo(f.x + f.w, f.y, f.x + f.w, f.y + f.h, r);
  ctx.arcTo(f.x + f.w, f.y + f.h, f.x, f.y + f.h, r);
  ctx.arcTo(f.x, f.y + f.h, f.x, f.y, r);
  ctx.arcTo(f.x, f.y, f.x + f.w, f.y, r);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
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
  const pointerRef = useRef(null);
  const rectRef = useRef(null);
  const shownRef = useRef('');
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

  // Where the pointer is relative to the captions, decided from the pointer's
  // last known position and the box as it is right now. Geometry rather than
  // :hover, so a caption that grows or moves under a still pointer is picked up
  // on the very next frame.
  const hitTest = useCallback(() => {
    const p = pointerRef.current;
    const box = boundsRef.current[boundsRef.current.length - 1];
    if (!p || !box || !interactive) return { near: false, grip: null };
    const f = frameOf(box);
    const near = p.x >= f.x - REACH && p.x <= f.x + f.w + REACH &&
                 p.y >= f.y - REACH && p.y <= f.y + f.h + REACH;
    return { near, grip: near && resizable ? gripAt(f, p.x, p.y) : null };
  }, [interactive, resizable]);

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
      // The DOM box is only a hit area now — invisible, and reaching REACH past
      // the frame so a press meant for a grip that sits on the border, or for a
      // caption the pointer is merely beside, still lands on it.
      const f = frameOf(b);
      handle.style.transform = `translate(${f.x - REACH}px, ${f.y - REACH}px)`;
      handle.style.width = `${f.w + REACH * 2}px`;
      handle.style.height = `${f.h + REACH * 2}px`;
      handle.style.pointerEvents = 'auto';

      const drag = dragRef.current;
      if (drag || hitTest().near) {
        drawFrame(ctx, f);
        if (resizable) drawGrips(ctx, f);
      }
    } else if (!dragRef.current) {
      handle.style.pointerEvents = 'none';
    }
  });

  // Tracked on the whole preview rather than on the caption box, so the frame
  // can answer for a pointer that is merely near it. The canvas rect is read
  // when the pointer arrives and cached: the draw loop leaves the hit area's
  // box dirty, so reading it mid-move would force a layout on every move.
  useEffect(() => {
    const host = canvasRef.current?.parentElement;
    if (!host || !interactive) return;

    const track = (e) => {
      const rect = rectRef.current || (rectRef.current = canvasRef.current?.getBoundingClientRect());
      if (!rect) return;
      pointerRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const { near, grip } = hitTest();
      // Redraw only when what is on screen would differ.
      const key = near ? `1|${grip ? grip.cursor : ''}` : '';
      if (key !== shownRef.current) { shownRef.current = key; dirtyRef.current = true; }
      const handle = handleRef.current;
      const want = grip ? grip.cursor : 'grab';
      if (handle && !dragRef.current && handle.style.cursor !== want) handle.style.cursor = want;
    };

    const leave = () => {
      pointerRef.current = null;
      if (shownRef.current) { shownRef.current = ''; dirtyRef.current = true; }
    };

    const enter = () => { rectRef.current = canvasRef.current?.getBoundingClientRect() || null; };

    host.addEventListener('pointerenter', enter);
    host.addEventListener('pointermove', track);
    host.addEventListener('pointerleave', leave);
    return () => {
      host.removeEventListener('pointerenter', enter);
      host.removeEventListener('pointermove', track);
      host.removeEventListener('pointerleave', leave);
    };
  }, [interactive, hitTest]);

  const endDrag = useCallback(() => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    window.removeEventListener('pointermove', d.onMove);
    window.removeEventListener('pointerup', d.onUp);
    window.removeEventListener('pointercancel', d.onUp);
    const handle = handleRef.current;
    if (handle) handle.style.cursor = 'grab';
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
    if (handle) handle.style.cursor = grip.cursor;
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
      const grip = rect && gripAt(frameOf(box), e.clientX - rect.left, e.clientY - rect.top);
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
    if (handle) handle.style.cursor = 'grabbing';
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
            border: '1px dashed rgba(255,255,255,0.85)',
            outline: '1px solid rgba(0,0,0,0.3)',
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
        aria-label="Caption position and size"
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          cursor: 'grab',
          touchAction: 'none',
          pointerEvents: 'none',
        }}
      />
    </>
  );
};

export default memo(CaptionOverlay);
