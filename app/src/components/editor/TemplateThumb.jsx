// Template swatches are drawn by the engine itself, so a thumbnail can never
// drift from what the template actually renders. The caption is laid out in a
// full-size frame, then the drawn box is scaled to fit the swatch, which keeps
// every template legible whatever font size it asks for.

import { useEffect, useRef, useState, memo } from 'react';
import { CaptionRenderer, makeViewport } from '@caption-engine';
import { ensureFonts, onFontsReady, setupCanvas } from '../../editor/engine';

// No word effects here. Emphasize and Spotlight are choices someone makes on
// a word, and they paint every template the same lime or amber — which hid
// what actually separates the templates: their own highlight. The swatch
// shows the template doing what it does on its own, with 'brown' being spoken.
const SAMPLE = [{
  id: 's', start: 0, end: 2.4, text: 'the quick brown fox',
  words: [
    { word: 'the', start: 0, end: 0.5 },
    { word: 'quick', start: 0.5, end: 1.1 },
    { word: 'brown', start: 1.1, end: 1.7 },
    { word: 'fox', start: 1.7, end: 2.4 },
  ],
}];

const REF_W = 1080;
const REF_H = 1920;
const PAD = 10;

const TemplateThumb = ({ style, height = 76, time = 1.4, captions = SAMPLE }) => {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const [width, setWidth] = useState(0);

  // The swatch fills whatever width the card gives it, so the panel has no
  // dead gap on the right and the drawing stays crisp at any panel size.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      if (w > 0) setWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0) return;
    ensureFonts();
    let cancelled = false;

    const draw = () => {
      if (cancelled) return;
      const ctx = setupCanvas(canvas, width, height);
      const renderer = new CaptionRenderer();
      const vp = makeViewport(REF_W, REF_H);
      const scene = { captions, style };

      // Pass 1 measures where the caption lands in a real frame.
      ctx.save();
      const bounds = renderer.renderFrame(ctx, scene, time, vp)[0];
      ctx.restore();
      ctx.clearRect(0, 0, width, height);
      if (!bounds || bounds.w <= 0 || bounds.h <= 0) return;

      // Pass 2 fits that box into the swatch.
      const scale = Math.min((width - PAD * 2) / bounds.w, (height - PAD * 2) / bounds.h);
      ctx.save();
      ctx.translate(width / 2, height / 2);
      ctx.scale(scale, scale);
      ctx.translate(-(bounds.x + bounds.w / 2), -(bounds.y + bounds.h / 2));
      renderer.renderFrame(ctx, scene, time, vp);
      ctx.restore();
    };

    draw();
    const off = onFontsReady(draw);
    return () => { cancelled = true; off(); };
  }, [style, width, height, time, captions]);

  return (
    <div ref={wrapRef} style={{ width: '100%', height }}>
      <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height }} />
    </div>
  );
};

export default memo(TemplateThumb);
