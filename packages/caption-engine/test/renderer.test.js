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

// The editor draws its frame on the box the renderer reports, and the worker
// crops the overlay to it, so a highlight panel that reaches outside that box
// is either framed wrong or cut off. The panel is the piece that reaches
// furthest, and it is the one with a colour worth searching the pixels for.
function panelBounds(buf, w, h, [r, g, b]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < buf.length; i += 4) {
    // node-canvas hands back premultiplied BGRA.
    if (buf[i + 3] < 250) continue;
    if (Math.abs(buf[i + 2] - r) > 10 || Math.abs(buf[i + 1] - g) > 10 || Math.abs(buf[i] - b) > 10) continue;
    const px = (i / 4) % w, py = Math.floor(i / 4 / w);
    if (px < x0) x0 = px;
    if (px > x1) x1 = px;
    if (py < y0) y0 = py;
    if (py > y1) y1 = py;
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
}

const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

for (const template of TEMPLATE_IDS) {
  const panel = resolveStyle({ template }).highlight.active.background;
  if (!panel) continue;

  test(`${template}: the reported box contains the highlight panel`, () => {
    const scene = { captions: SAMPLE_CAPTIONS, style: { template } };
    const renderer = new CaptionRenderer();
    const rgb = hexRgb(panel.color);
    let checked = 0;

    for (const t of [0.6, 1.0, 1.25, 1.6, 2.0, 2.5, 2.9, 3.4, 3.8]) {
      const { buf, bounds } = renderBuffer(renderer, scene, t, 540, 960);
      const lit = panelBounds(buf, 540, 960, rgb);
      if (!lit || !bounds.length) continue;
      checked++;
      const box = {
        x0: Math.min(...bounds.map((b) => b.x)),
        y0: Math.min(...bounds.map((b) => b.y)),
        x1: Math.max(...bounds.map((b) => b.x + b.w)),
        y1: Math.max(...bounds.map((b) => b.y + b.h)),
      };
      assert.ok(
        lit.x0 >= box.x0 - 1 && lit.x1 <= box.x1 + 1 && lit.y0 >= box.y0 - 1 && lit.y1 <= box.y1 + 1,
        `t=${t}: panel ${JSON.stringify(lit)} escapes box ${JSON.stringify(box)}`,
      );
    }
    assert.ok(checked > 0, 'no frame drew a highlight panel to check');
  });
}

test('every template keeps long captions and low placements inside the frame', () => {
  const text = 'Unbelievably extraordinary transformations happening everywhere';
  const words = text.split(' ').map((word, i) => ({ word, start: i * 0.3, end: i * 0.3 + 0.3 }));
  const caption = { id: 'long', start: 0, end: words.length * 0.3, text, words };
  for (const [W, H] of [[540, 960], [960, 540]]) {
    for (const template of TEMPLATE_IDS) {
      for (const place of [{}, { position: 'custom', xPct: 0.5, yPct: 0.97 }]) {
        const c = canvasLib.createCanvas(W, H);
        const bounds = new CaptionRenderer().renderFrame(c.getContext('2d'), { captions: [caption], style: { template, ...place } }, caption.end - 0.01, makeViewport(W, H));
        for (const b of bounds) {
          const out = Math.max(-b.x, -b.y, b.x + b.w - W, b.y + b.h - H);
          assert.ok(out <= 1, `${template} ${W}x${H} ${place.position || 'default'}: ${out.toFixed(1)}px outside`);
        }
      }
    }
  }
});
