// A template picker card's live preview: the real caption renderer looping a
// few fixed sample words, so a creator can pick a template by how it looks and
// moves, and the card can never promise something the export won't draw.
//
// Drawn at a viewport sized to the card (not a full frame scaled down), so
// shadow and glow blur shrink with the text the way they do on a real video.
// Only animates while the card is on screen and the tab is visible.

import { useEffect, useRef, memo } from 'react';
import { CaptionRenderer, makeViewport, resolveStyle, exitTail, groupWords, groupingFor } from '@caption-engine';
import { ensureFonts, onFontsReady, fontsReady } from '../../editor/engine';

// No word effects: emphasis paints every template the same colours and would
// hide what separates them. Every template gets the same words.
const SAMPLE_WORDS = [
  { word: 'make', start: 0.2, end: 0.55 },
  { word: 'every', start: 0.55, end: 0.95 },
  { word: 'word', start: 0.95, end: 1.35 },
  { word: 'count', start: 1.35, end: 1.95 },
];
const REF_W = 1080;
const REF_H = 1920;
const PAD = 8;
// Pause on an empty card before the loop starts again.
const LOOP_REST = 0.5;
// How finely the loop is sampled to find the box every frame fits inside.
const FIT_STEP = 0.1;

// The sample words grouped the way this template groups a project's words.
function sampleCaptions(style) {
  const grouping = groupingFor(style);
  if (Object.keys(grouping).length) return groupWords(SAMPLE_WORDS, grouping);
  const last = SAMPLE_WORDS[SAMPLE_WORDS.length - 1];
  return [{ id: 'sample', start: SAMPLE_WORDS[0].start, end: last.end, text: SAMPLE_WORDS.map((w) => w.word).join(' '), words: SAMPLE_WORDS }];
}

// Union of the drawn boxes over the whole loop, in full-frame pixels, so the
// preview is framed once and doesn't jump as captions come and go. Measured
// once per style (and again when the fonts arrive), not per card mount.
const boundsCache = new WeakMap();
function loopBounds(scene, loop) {
  const key = `${fontsReady()}`;
  const cached = boundsCache.get(scene.style);
  if (cached?.key === key) return cached.box;
  const box = measureLoop(scene, loop);
  boundsCache.set(scene.style, { key, box });
  return box;
}

function measureLoop(scene, loop) {
  const scratch = document.createElement('canvas');
  scratch.width = 1;
  scratch.height = 1;
  const ctx = scratch.getContext('2d');
  const renderer = new CaptionRenderer();
  const vp = makeViewport(REF_W, REF_H);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let t = 0; t <= loop; t += FIT_STEP) {
    for (const b of renderer.renderFrame(ctx, scene, t, vp)) {
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
    }
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

const TemplatePreview = ({ style, height = 76 }) => {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    ensureFonts();

    const captions = sampleCaptions(style);
    const scene = { captions, style };
    const loop = captions[captions.length - 1].end + exitTail(resolveStyle(style)) + LOOP_REST;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // The moment a still card shows: the third word being spoken.
    const stillTime = SAMPLE_WORDS[2].start + 0.2;

    const renderer = new CaptionRenderer();
    let frame = null; // { width, height, dpr, vp, dx, dy } for the current size
    let visible = false;
    let raf = 0;
    const start = performance.now();

    const fit = () => {
      const width = canvas.clientWidth;
      if (width <= 0) { frame = null; return; }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      renderer.invalidate();
      const box = loopBounds(scene, loop);
      if (!box) { frame = null; return; }
      // Device pixels throughout, so the renderer's blur sizes are right.
      const s = Math.min((width - PAD * 2) / box.w, (height - PAD * 2) / box.h) * dpr;
      const vp = makeViewport(REF_W * s, REF_H * s);
      frame = {
        vp,
        dx: canvas.width / 2 - (box.x + box.w / 2) * s,
        dy: canvas.height / 2 - (box.y + box.h / 2) * s,
      };
    };

    const draw = (t) => {
      const ctx = canvas.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!frame) return;
      ctx.translate(frame.dx, frame.dy);
      renderer.renderFrame(ctx, scene, t, frame.vp);
    };

    const tick = (now) => {
      raf = 0;
      if (!visible || document.hidden) return;
      draw((((now - start) / 1000) % loop));
      raf = requestAnimationFrame(tick);
    };
    const run = () => {
      if (still) { draw(stillTime); return; }
      if (visible && !document.hidden && !raf) raf = requestAnimationFrame(tick);
    };
    const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; };

    const refit = () => { fit(); if (still || !visible) draw(stillTime); run(); };
    refit();

    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) run(); else stop();
    });
    io.observe(canvas);
    const ro = new ResizeObserver(refit);
    ro.observe(canvas);
    const onVisibility = () => (document.hidden ? stop() : run());
    document.addEventListener('visibilitychange', onVisibility);
    const offFonts = onFontsReady(refit);

    return () => {
      stop();
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      offFonts();
    };
  }, [style, height]);

  return <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height }} aria-hidden="true" />;
};

export default memo(TemplatePreview);
