// Saved projects export with whatever their template draws today, so a change
// to the renderer must not move a single template's pixels unless that is the
// point of the change. Each template's frames are kept as a PNG in
// test/golden/ and every run compares against them.
//
// Regenerate after an intended change, and look at the diff before committing:
//   UPDATE_GOLDEN=1 node --test test/golden.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canvasLib, ensureFonts, sampleCaptionsFor } from './helpers.js';
import { CaptionRenderer, makeViewport, TEMPLATE_IDS } from '../src/index.js';

ensureFonts();

const here = path.dirname(fileURLToPath(import.meta.url));
const GOLDEN_DIR = path.join(here, 'golden');
const UPDATE = process.env.UPDATE_GOLDEN === '1';
const TIMES = [0.6, 1.6, 3.75];
const W = 270, H = 480;

// Freetype and cairo builds differ slightly between machines (CI is Linux), so
// a few anti-aliased edge pixels may move. A real change to a template moves
// whole glyphs: thousands of pixels, far past these limits.
//
// The images are made on macOS, where pixels are compared one to one. Other
// platforms' font builds put glyph edges up to a pixel away, so there a pixel
// also passes if its colour is within the range of the other image's 3x3
// neighbourhood. A missing shadow or a moved glyph still counts in full.
const CHANNEL_TOLERANCE = 24;
const MAX_CHANGED_FRACTION = 0.002;
const EDGE_SHIFT = process.platform === 'darwin' ? 0 : 1;

/** Whether channel value `v` is out of tolerance with every pixel of `data` within EDGE_SHIFT of (x, y). */
function outOfRange(v, data, width, height, x, y, k) {
  let lo = 255, hi = 0;
  for (let j = Math.max(0, y - EDGE_SHIFT); j <= Math.min(height - 1, y + EDGE_SHIFT); j++) {
    for (let i = Math.max(0, x - EDGE_SHIFT); i <= Math.min(width - 1, x + EDGE_SHIFT); i++) {
      const o = data[(j * width + i) * 4 + k];
      lo = Math.min(lo, o);
      hi = Math.max(hi, o);
    }
  }
  return v < lo - CHANNEL_TOLERANCE || v > hi + CHANNEL_TOLERANCE;
}

function renderStrip(template) {
  const strip = canvasLib.createCanvas(W * TIMES.length, H);
  const sctx = strip.getContext('2d');
  // An opaque backdrop keeps the PNG round trip exact (no premultiplied alpha).
  sctx.fillStyle = '#3a3a3a';
  sctx.fillRect(0, 0, strip.width, strip.height);
  const renderer = new CaptionRenderer();
  TIMES.forEach((t, i) => {
    sctx.save();
    sctx.translate(i * W, 0);
    sctx.beginPath();
    sctx.rect(0, 0, W, H);
    sctx.clip();
    renderer.renderFrame(sctx, { captions: sampleCaptionsFor(template), style: { template } }, t, makeViewport(W, H));
    sctx.restore();
  });
  return strip;
}

async function pixelsOf(file) {
  const img = await canvasLib.loadImage(file);
  const c = canvasLib.createCanvas(img.width, img.height);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, img.width, img.height).data;
}

for (const template of TEMPLATE_IDS) {
  test(`${template}: frames match the golden image`, async () => {
    const file = path.join(GOLDEN_DIR, `${template}.png`);
    const strip = renderStrip(template);
    if (UPDATE) {
      mkdirSync(GOLDEN_DIR, { recursive: true });
      writeFileSync(file, strip.toBuffer('image/png'));
      return;
    }
    assert.ok(existsSync(file), `no golden image for ${template}; run with UPDATE_GOLDEN=1`);
    const want = await pixelsOf(file);
    const got = strip.getContext('2d').getImageData(0, 0, strip.width, strip.height).data;
    assert.equal(got.length, want.length, 'golden image has a different size');
    let changed = 0;
    for (let i = 0; i < got.length; i += 4) {
      const x = (i / 4) % strip.width, y = Math.floor(i / 4 / strip.width);
      if ([0, 1, 2].some((k) => outOfRange(got[i + k], want, strip.width, strip.height, x, y, k)
        || outOfRange(want[i + k], got, strip.width, strip.height, x, y, k))) changed++;
    }
    const fraction = changed / (got.length / 4);
    assert.ok(fraction <= MAX_CHANGED_FRACTION, `${changed} pixels changed (${(fraction * 100).toFixed(2)}%)`);
  });
}
