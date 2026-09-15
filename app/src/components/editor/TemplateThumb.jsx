// Template swatches are drawn by the engine itself, so a thumbnail can never
// drift from what the template actually renders. The caption is laid out in a
// full-size frame, then the drawn box is scaled to fit the swatch, which keeps
// every template legible whatever font size it asks for.

import { useEffect, useRef, memo } from 'react';
import { CaptionRenderer, makeViewport } from '@caption-engine';
import { ensureFonts, onFontsReady, setupCanvas } from '../../editor/engine';

const SAMPLE = [{
  id: 's', start: 0, end: 2.4, text: 'the quick brown fox',
  words: [
    { word: 'the', start: 0, end: 0.5 },
    { word: 'quick', start: 0.5, end: 1.1 },
    { word: 'brown', start: 1.1, end: 1.7, effect: 'emphasize' },
    { word: 'fox', start: 1.7, end: 2.4 },
  ],
}];

const REF_W = 1080;
const REF_H = 1920;
const PAD = 6;

const TemplateThumb = ({ style, width = 168, height = 62, time = 1.4 }) => {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    ensureFonts();
    let cancelled = false;

    const draw = () => {
      if (cancelled) return;
      const ctx = setupCanvas(canvas, width, height);
      const renderer = new CaptionRenderer();
      const vp = makeViewport(REF_W, REF_H);
      const scene = { captions: SAMPLE, style };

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
  }, [style, width, height, time]);

  return <canvas ref={ref} style={{ display: 'block', width, height }} />;
};

export default memo(TemplateThumb);
