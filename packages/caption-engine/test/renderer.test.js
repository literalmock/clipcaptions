import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canvasLib, ensureFonts, SAMPLE_CAPTIONS } from './helpers.js';
import { CaptionRenderer, makeViewport, TEMPLATE_IDS, resolveStyle } from '../src/index.js';

ensureFonts();

function renderBuffer(renderer, scene, t, w, h) {
  const canvas = canvasLib.createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const bounds = renderer.renderFrame(ctx, scene, t, makeViewport(w, h));
  return { buf: canvas.toBuffer('raw'), bounds };
}

function nonZero(buf) {
  for (let i = 3; i < buf.length; i += 4) if (buf[i]) return true;
  return false;
}

for (const template of TEMPLATE_IDS) {
  test(`${template}: frame at t is independent of render history`, () => {
    const scene = { captions: SAMPLE_CAPTIONS, style: { template } };
    const fresh = new CaptionRenderer();
    const a = renderBuffer(fresh, scene, 1.6, 540, 960);
    assert.ok(nonZero(a.buf), 'frame draws something');

    const reused = new CaptionRenderer();
    for (const t of [3.5, 0.5, 2.5, 1.0, 3.9, 0.1]) renderBuffer(reused, scene, t, 540, 960);
    const b = renderBuffer(reused, scene, 1.6, 540, 960);
    assert.ok(a.buf.equals(b.buf), 'pixels identical after seeking around');

    const c = renderBuffer(reused, scene, 1.6, 540, 960);
    assert.ok(a.buf.equals(c.buf), 'second render of same t is identical');
  });

  test(`${template}: layout scales with resolution`, () => {
    const scene = { captions: SAMPLE_CAPTIONS, style: { template } };
    const r = new CaptionRenderer();
    const small = renderBuffer(r, scene, 1.6, 540, 960).bounds[0];
    const big = renderBuffer(new CaptionRenderer(), scene, 1.6, 1080, 1920).bounds[0];
    assert.ok(small && big, 'bounds returned');
    for (const k of ['x', 'y', 'w', 'h']) {
      const ratio = big[k] / Math.max(small[k], 1e-6);
      assert.ok(Math.abs(ratio - 2) < 0.03, `${k}: ${small[k]} -> ${big[k]} (ratio ${ratio.toFixed(3)})`);
    }
  });
}

test('nothing is drawn in a gap and after the exit tail', () => {
  const scene = { captions: SAMPLE_CAPTIONS, style: { template: 'classic' } };
  const r = new CaptionRenderer();
  assert.equal(nonZero(renderBuffer(r, scene, 0.1, 540, 960).buf), false);
  assert.equal(nonZero(renderBuffer(r, scene, 2.28, 540, 960).buf), false);
  assert.equal(nonZero(renderBuffer(r, scene, 9, 540, 960).buf), false);
});

test('per-caption style override changes only that caption', () => {
  const captions = [SAMPLE_CAPTIONS[0], { ...SAMPLE_CAPTIONS[1], style: { color: '#ff0000' } }];
  const s1 = resolveStyle({ template: 'classic' });
  const s2 = resolveStyle({ template: 'classic' }, captions[1].style);
  assert.equal(s1.color, '#FFFFFF');
  assert.equal(s2.color, '#ff0000');
  assert.equal(s2.template, 'classic');
});

test('render cost stays flat with hundreds of captions', () => {
  const captions = [];
  for (let i = 0; i < 600; i++) {
    const start = i * 2;
    captions.push({ id: `c${i}`, start, end: start + 1.8, text: `caption number ${i} here now`, words: [
      { word: 'caption', start, end: start + 0.4 }, { word: 'number', start: start + 0.4, end: start + 0.8 },
      { word: String(i), start: start + 0.8, end: start + 1.2 }, { word: 'here', start: start + 1.2, end: start + 1.5 }, { word: 'now', start: start + 1.5, end: start + 1.8 },
    ] });
  }
  const scene = { captions, style: { template: 'hormozi' } };
  const r = new CaptionRenderer();
  renderBuffer(r, scene, 500.9, 540, 960);
  const t0 = performance.now();
  for (let k = 0; k < 60; k++) renderBuffer(r, scene, 500 + (k % 18) * 0.1, 540, 960);
  const perFrame = (performance.now() - t0) / 60;
  assert.ok(perFrame < 40, `per-frame ${perFrame.toFixed(1)}ms`);
});
