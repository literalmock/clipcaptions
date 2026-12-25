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
const CHANNEL_TOLERANCE = 24;
const MAX_CHANGED_FRACTION = 0.005;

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
      if (Math.abs(got[i] - want[i]) > CHANNEL_TOLERANCE
        || Math.abs(got[i + 1] - want[i + 1]) > CHANNEL_TOLERANCE
        || Math.abs(got[i + 2] - want[i + 2]) > CHANNEL_TOLERANCE) changed++;
    }
    const fraction = changed / (got.length / 4);
    assert.ok(fraction <= MAX_CHANGED_FRACTION, `${changed} pixels changed (${(fraction * 100).toFixed(2)}%)`);
  });
}
