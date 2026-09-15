// Template and animation swatches are drawn by the engine itself, so a
// thumbnail can never drift from what the template actually renders.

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

const renderer = new CaptionRenderer();

const TemplateThumb = ({ style, width = 168, height = 62, time = 1.35, scale = 2.6 }) => {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    ensureFonts();
    let cancelled = false;

    const draw = () => {
      if (cancelled) return;
      const ctx = setupCanvas(canvas, width, height);
      ctx.clearRect(0, 0, width, height);
      // The swatch is a crop of a tall frame, so text lands at thumbnail size
      // while every ratio in the template stays true.
      const vp = makeViewport(width * scale, height * scale);
      ctx.save();
      ctx.translate(width / 2, height / 2);
      ctx.scale(1 / scale, 1 / scale);
      ctx.translate(-vp.width / 2, -vp.height / 2);
      renderer.invalidate();
      renderer.renderFrame(ctx, { captions: SAMPLE, style: { ...style, position: undefined } }, time, vp);
      ctx.restore();
    };

    draw();
    const off = onFontsReady(draw);
    return () => { cancelled = true; off(); };
  }, [style, width, height, time, scale]);

  return <canvas ref={ref} style={{ display: 'block', width, height }} />;
};

export default memo(TemplateThumb);
