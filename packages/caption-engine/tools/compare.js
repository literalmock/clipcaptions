// Reference diff: how close does a template come to a real caption frame?
//
//   node tools/compare.js references/imanGadzhi            score the template
//   node tools/compare.js references/imanGadzhi --fit      also search fonts and suggest values
//   node tools/compare.js --bench [template ...]           per-frame draw time against the budget (tools/bench.js)
//
// A reference folder holds refs.json (committed) and frames/ (gitignored, their
// footage). refs.json:
//   {
//     "template": "imanGadzhi",
//     "source": "where the frames came from",
//     "ink": "#FFFFFF",          caption fill colour in the reference
//     "tolerance": 60,           how far (RGB distance) a pixel may be from ink
//     "frames": [
//       { "file": "in-your-20s.png", "text": "IN YOUR 20S", "band": [0.45, 0.55] }
//     ]
//   }
// band is the vertical slice (fractions of frame height) that holds the
// caption; only pixels inside it are compared, so a white shirt elsewhere in
// the frame doesn't count as text.
//
// Score is the IoU of the two ink masks: 1.0 means every caption pixel lines
// up. Bounding boxes are reported in caption units (1000 cu = frame height),
// the same units templates use, so a measured cap height or y offset can be
// copied straight into templates.js.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { canvasLib, ensureFonts } from '../test/helpers.js';
import { CaptionRenderer, makeViewport, FONT_MANIFEST } from '../src/index.js';

const args = process.argv.slice(2);
if (args.includes('--bench')) {
  const { printBench } = await import('./bench.js');
  process.exit(printBench(args.filter((a) => !a.startsWith('--'))) ? 0 : 1);
}
const dir = args.find((a) => !a.startsWith('--'));
const FIT = args.includes('--fit');
if (!dir) {
  console.error('usage: node tools/compare.js <reference-dir> [--fit]');
  process.exit(1);
}

ensureFonts();
const spec = JSON.parse(readFileSync(path.join(dir, 'refs.json'), 'utf8'));
const outDir = path.join(dir, 'out');
mkdirSync(outDir, { recursive: true });

const hexRgb = (hex) => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
const INK = hexRgb(spec.ink || '#FFFFFF');
const TOL = spec.tolerance ?? 60;
const isInk = (d, i) => {
  const dr = d[i] - INK[0], dg = d[i + 1] - INK[1], db = d[i + 2] - INK[2];
  return dr * dr + dg * dg + db * db <= TOL * TOL;
};

// Ink mask of an RGBA buffer inside a band of rows. Our renders are drawn on
// transparency, so for them a pixel must also be mostly opaque (shadows and
// anti-aliased edges are not ink).
function maskOf(data, W, H, band, needAlpha) {
  const y0 = Math.floor(band[0] * H), y1 = Math.ceil(band[1] * H);
  const mask = new Uint8Array(W * H);
  let n = 0, minX = W, minY = H, maxX = -1, maxY = -1;
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (needAlpha && data[i + 3] < 200) continue;
      if (!isInk(data, i)) continue;
      mask[y * W + x] = 1; n++;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  const bbox = n ? { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 } : null;
  return { mask, n, bbox };
}

// Share of each mask's pixels that land within 1 px of the other mask, as an
// F1. Letters here are ~30 px tall, so a sub-pixel offset or the reference's
// video compression costs plain IoU a lot while being invisible; this score
// is the one to read for "does it look the same".
function near(mask, W, H) {
  const out = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (mask[i] || mask[i - 1] || mask[i + 1] || mask[i - W] || mask[i + W]) out[i] = 1;
    }
  }
  return out;
}
function tolerantScore(a, b, W, H) {
  const na = near(a, W, H), nb = near(b, W, H);
  let aIn = 0, aN = 0, bIn = 0, bN = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i]) { aN++; if (nb[i]) aIn++; }
    if (b[i]) { bN++; if (na[i]) bIn++; }
  }
  const recall = aN ? aIn / aN : 0, precision = bN ? bIn / bN : 0;
  return recall + precision ? (2 * recall * precision) / (recall + precision) : 0;
}

function iou(a, b) {
  let inter = 0, uni = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] && b[i]) inter++;
    if (a[i] || b[i]) uni++;
  }
  return uni ? inter / uni : 0;
}

// One caption holding the reference text, every word already spoken, drawn
// mid-way through so entry and exit animations have settled.
function renderOurs(W, H, text, style) {
  const words = text.split(/\s+/).map((word, i) => ({ word, start: i * 0.1, end: i * 0.1 + 0.1 }));
  const caption = { id: 'ref', start: 0, end: 10, text, words };
  const canvas = canvasLib.createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  new CaptionRenderer().renderFrame(ctx, { captions: [caption], style }, 5, makeViewport(W, H));
  return { canvas, data: ctx.getImageData(0, 0, W, H).data };
}

const cu = (px, H) => +(px * 1000 / H).toFixed(1);
const boxCu = (b, H) => b && { x: cu(b.x, H), y: cu(b.y, H), w: cu(b.w, H), h: cu(b.h, H) };

// Scale and shift a style until our ink box matches theirs in height and
// centre, so what's left to score is the letterforms themselves.
function align(W, H, frame, theirs, style) {
  // Start from their box (cap height is roughly 0.7 of the font size) so the
  // first render already lands in the band, then search the whole frame for
  // our ink while converging.
  let s = { ...style };
  let size = (theirs.bbox.h * 1000 / H) / 0.7;
  let y = (theirs.bbox.y + theirs.bbox.h / 2) / H;
  let x = (theirs.bbox.x + theirs.bbox.w / 2) / W;
  let ours;
  for (let k = 0; k < 4; k++) {
    s = { ...s, fontSize: +size.toFixed(2), position: 'custom', xPct: +x.toFixed(4), yPct: +y.toFixed(4) };
    ours = maskOf(renderOurs(W, H, frame.text, s).data, W, H, [0, 1], true);
    if (!ours.bbox) return { style: s, ours };
    size *= theirs.bbox.h / ours.bbox.h;
    y += ((theirs.bbox.y + theirs.bbox.h / 2) - (ours.bbox.y + ours.bbox.h / 2)) / H;
    x += ((theirs.bbox.x + theirs.bbox.w / 2) - (ours.bbox.x + ours.bbox.w / 2)) / W;
  }
  s = { ...s, fontSize: +size.toFixed(2), position: 'custom', xPct: +x.toFixed(4), yPct: +y.toFixed(4) };
  ours = maskOf(renderOurs(W, H, frame.text, s).data, W, H, frame.band, true);
  return { style: s, ours };
}

// Reference | ours | overlay (red = only theirs, green = only ours, white = both),
// cropped to the band and padded a little.
function sheet(img, W, H, frame, oursCanvas, a, b, file) {
  const y0 = Math.max(0, Math.floor((frame.band[0] - 0.02) * H));
  const y1 = Math.min(H, Math.ceil((frame.band[1] + 0.02) * H));
  const ch = y1 - y0;
  const out = canvasLib.createCanvas(W, ch * 3 + 8);
  const o = out.getContext('2d');
  o.fillStyle = '#111'; o.fillRect(0, 0, W, out.height);
  o.drawImage(img, 0, y0, W, ch, 0, 0, W, ch);
  o.globalAlpha = 0.35; o.drawImage(img, 0, y0, W, ch, 0, ch + 4, W, ch); o.globalAlpha = 1;
  o.drawImage(oursCanvas, 0, y0, W, ch, 0, ch + 4, W, ch);
  const ov = o.createImageData(W, ch);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < W; x++) {
      const m = (y + y0) * W + x, i = (y * W + x) * 4;
      const A = a[m], B = b[m];
      ov.data[i] = A ? 255 : 0; ov.data[i + 1] = B ? 255 : 0; ov.data[i + 2] = A && B ? 255 : 0;
      ov.data[i + 3] = 255;
    }
  }
  o.putImageData(ov, 0, ch * 2 + 8);
  writeFileSync(file, out.toBuffer('image/png'));
}

const results = [];
for (const frame of spec.frames) {
  const img = await canvasLib.loadImage(path.join(dir, 'frames', frame.file));
  const W = img.width, H = img.height;
  const c = canvasLib.createCanvas(W, H);
  const cx = c.getContext('2d');
  cx.drawImage(img, 0, 0);
  const theirs = maskOf(cx.getImageData(0, 0, W, H).data, W, H, frame.band, false);
  if (!theirs.bbox) { console.log(`${frame.file}: no ink found in band, check ink/tolerance/band`); continue; }

  // OVERRIDES='{"fontSize":22.8,"letterSpacing":1}' tries values without editing the template.
  const style = { template: spec.template, ...(spec.overrides || {}), ...JSON.parse(process.env.OVERRIDES || '{}') };
  const asIs = renderOurs(W, H, frame.text, style);
  const oursMask = maskOf(asIs.data, W, H, frame.band, true);
  const score = iou(theirs.mask, oursMask.mask);
  const name = frame.file.replace(/\.\w+$/, '');
  sheet(img, W, H, frame, asIs.canvas, theirs.mask, oursMask.mask, path.join(outDir, `${name}.png`));

  const near1 = tolerantScore(theirs.mask, oursMask.mask, W, H);
  const row = { frame: frame.file, text: frame.text, score: +score.toFixed(3), near1: +near1.toFixed(3), theirs: boxCu(theirs.bbox, H), ours: boxCu(oursMask.bbox, H) };

  if (FIT) {
    const candidates = [];
    for (const [family, def] of Object.entries(FONT_MANIFEST)) {
      if (def.category === 'serif') continue;
      for (const face of def.faces) {
        if (face.style !== 'normal') continue;
        for (const letterSpacing of [0, 1, 2, 3]) {
          const tryStyle = { ...style, fontFamily: family, fontWeight: face.weight, letterSpacing };
          const fitted = align(W, H, frame, theirs, tryStyle);
          candidates.push({ family, weight: face.weight, letterSpacing, score: iou(theirs.mask, fitted.ours.mask), style: fitted.style });
        }
      }
    }
    candidates.sort((p, q) => q.score - p.score);
    row.fit = candidates.slice(0, 5).map((cand) => ({
      family: cand.family, weight: cand.weight, letterSpacing: cand.letterSpacing,
      score: +cand.score.toFixed(3),
      fontSize: cand.style.fontSize, x: cand.style.xPct, y: cand.style.yPct,
    }));
    const best = candidates[0];
    const bestRender = renderOurs(W, H, frame.text, best.style);
    const bestMask = maskOf(bestRender.data, W, H, frame.band, true);
    sheet(img, W, H, frame, bestRender.canvas, theirs.mask, bestMask.mask, path.join(outDir, `${name}.fit.png`));
  }
  results.push(row);
}

writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(results, null, 2));
for (const r of results) {
  console.log(`\n${r.frame}  "${r.text}"  IoU ${r.score}  within-1px ${r.near1}`);
  console.log(`  theirs ${JSON.stringify(r.theirs)}  ours ${JSON.stringify(r.ours)}`);
  for (const f of r.fit || []) console.log(`  fit ${f.score}  ${f.family} ${f.weight} ls=${f.letterSpacing} size=${f.fontSize} x=${f.x} y=${f.y}`);
}
const mean = (k) => (results.reduce((s, r) => s + r[k], 0) / Math.max(results.length, 1)).toFixed(3);
console.log(`\nmean IoU ${mean('score')}, within-1px ${mean('near1')} over ${results.length} frame(s); sheets in ${outDir}`);
