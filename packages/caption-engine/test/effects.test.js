// Pixel tests for the drawing effects templates can turn on. Each renders one
// frame through the renderer and looks for the effect's colour in the pixels.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canvasLib, ensureFonts } from './helpers.js';
import { CaptionRenderer, makeViewport, resolveStyle, groupWords, groupingFor, fontString, TEMPLATE_IDS, safeRect } from '../src/index.js';

ensureFonts();

const W = 540, H = 960;
const WORD = [{ id: 'w', start: 0, end: 2, text: 'HELLO', words: [{ word: 'HELLO', start: 0, end: 2 }] }];

function render(style, captions = WORD, t = 1) {
  const canvas = canvasLib.createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  new CaptionRenderer().renderFrame(ctx, { captions, style }, t, makeViewport(W, H));
  return ctx.getImageData(0, 0, W, H).data;
}

// Count, centroid and bounding box of the opaque pixels within `tol` of an RGB colour.
function find(data, [r, g, b], tol = 12) {
  let n = 0, sx = 0, sy = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 250) continue;
    if (Math.abs(data[i] - r) > tol || Math.abs(data[i + 1] - g) > tol || Math.abs(data[i + 2] - b) > tol) continue;
    const p = i / 4, x = p % W, y = Math.floor(p / W);
    n++; sx += x; sy += y;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return n ? { n, x: sx / n, y: sy / n, x0, y0, x1, y1 } : { n: 0 };
}

const WHITE = [255, 255, 255];
const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const MAGENTA = [255, 0, 255];
// White fill, no outline or shadow, so the only other colour is the extrusion.
const plain = { template: 'classic', textStroke: false, dropShadow: false, highlightMode: 'none', fontSize: 90 };

test('extrusion is off in the base style and at depth 0', () => {
  assert.equal(resolveStyle({ template: 'classic' }).extrusion, null);
  // A colour on its own doesn't turn extrusion on, and neither does depth 0.
  assert.equal(find(render({ ...plain, extrusionColor: '#ff00ff', extrusionAngle: 90 }), MAGENTA).n, 0);
  assert.equal(find(render({ ...plain, extrusionDepth: 0, extrusionColor: '#ff00ff', extrusionAngle: 90 }), MAGENTA).n, 0);
  assert.ok(find(render({ ...plain, extrusionDepth: 14, extrusionColor: '#ff00ff', extrusionAngle: 90 }), MAGENTA).n > 0, 'same settings with depth do draw');
});

// 14 cu at 960 px tall is 13.4 px.
const DEPTH_PX = 14 * (H / 1000);
const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;

test('extrusion draws its colour offset from the glyph in the set direction', () => {
  const glyph = find(render(plain), WHITE);
  const down = find(render({ ...plain, extrusionDepth: 14, extrusionColor: '#ff00ff', extrusionAngle: 90 }), MAGENTA);
  assert.ok(down.n > 200, `extrusion pixels drawn (${down.n})`);
  assert.ok(near(down.y1, glyph.y1 + DEPTH_PX), `reaches depth below: ${down.y1} vs ${glyph.y1}`);
  assert.ok(near(down.x0, glyph.x0) && near(down.x1, glyph.x1), `not sideways: ${down.x0}-${down.x1} vs ${glyph.x0}-${glyph.x1}`);

  const left = find(render({ ...plain, extrusionDepth: 14, extrusionColor: '#ff00ff', extrusionAngle: 180 }), MAGENTA);
  assert.ok(near(left.x0, glyph.x0 - DEPTH_PX), `reaches depth to the left: ${left.x0} vs ${glyph.x0}`);
  assert.ok(left.x1 < glyph.x1, `nothing past the right edge: ${left.x1} vs ${glyph.x1}`);
  assert.ok(left.y1 <= glyph.y1 + 1 && left.y0 >= glyph.y0 - 1, `not vertical: ${left.y0}-${left.y1} vs ${glyph.y0}-${glyph.y1}`);
});

test('extrusion sits behind the glyph', () => {
  const glyph = find(render(plain), WHITE);
  const withDepth = find(render({ ...plain, extrusionDepth: 14, extrusionColor: '#ff00ff', extrusionAngle: 90 }), WHITE);
  // The white face is drawn last, so it keeps (nearly) all of its pixels.
  assert.ok(withDepth.n > glyph.n * 0.97, `face kept: ${withDepth.n} of ${glyph.n}`);
});

test('extrusion without a colour is a darker shade of the text colour', () => {
  const style = { ...plain, color: '#40a0ff', extrusionDepth: 14, extrusionAngle: 90 };
  const data = render(style);
  const face = find(data, [0x40, 0xa0, 0xff]);
  // Sample just below the face, where only the extrusion is drawn.
  let darker = 0;
  for (let y = Math.round(face.y) + 30; y < Math.round(face.y) + 60; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (data[i + 3] < 250) continue;
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      if (b > r && b > g && b < 0xff - 40 && r + g + b < 0x40 + 0xa0 + 0xff - 60) darker++;
    }
  }
  assert.ok(darker > 100, `darker blue pixels below the face: ${darker}`);
});

test('the reported box contains the extrusion', () => {
  const canvas = canvasLib.createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const style = { ...plain, extrusionDepth: 30, extrusionColor: '#ff00ff', extrusionAngle: 45 };
  const [box] = new CaptionRenderer().renderFrame(ctx, { captions: WORD, style }, 1, makeViewport(W, H));
  const side = find(ctx.getImageData(0, 0, W, H).data, MAGENTA);
  assert.ok(side.n > 0, 'extrusion drawn');
  assert.ok(side.x1 <= box.x + box.w + 1 && side.y1 <= box.y + box.h + 1, `extrusion ${JSON.stringify(side)} escapes box ${JSON.stringify(box)}`);
});

// ── Slab: one chunky extruded word at a time in Luckiest Guy ──────────────

const opaqueRows = (data) => {
  const rows = new Array(H).fill(0);
  for (let i = 3; i < data.length; i += 4) if (data[i] > 200) rows[Math.floor(i / 4 / W)]++;
  return rows;
};

test('the premium templates are in the template list', () => {
  for (const id of ['slab', 'ledge', 'pulse', 'drift', 'spotlight', 'spark', 'studio', 'typecast', 'headline']) assert.ok(TEMPLATE_IDS.includes(id), id);
});

// A family node-canvas doesn't know silently falls back to sans-serif, and
// every check that only looks for colour still passes. Measuring against the
// fallback catches it.
for (const id of TEMPLATE_IDS) {
  test(`${id}: draws in its own font, not a fallback face`, () => {
    const { font } = resolveStyle({ template: id });
    const ctx = canvasLib.createCanvas(10, 10).getContext('2d');
    ctx.font = fontString({ family: font.family, weight: font.weight, italic: font.italic, size: 80 });
    const real = ctx.measureText('MOMOS raaste').width;
    ctx.font = `${font.italic ? 'italic ' : ''}${font.weight} 80px sans-serif`;
    assert.notEqual(Math.round(real), Math.round(ctx.measureText('MOMOS raaste').width), `${font.family} is registered`);
  });
}

test('slab shows one word per caption', () => {
  const words = 'jahan log raaste ke momos'.split(' ').map((word, i) => ({ word, start: i * 0.3, end: i * 0.3 + 0.28 }));
  const captions = groupWords(words, groupingFor({ template: 'slab' }));
  assert.deepEqual(captions.map((c) => c.text), ['jahan', 'log', 'raaste', 'ke', 'momos']);
});

test('slab draws in Luckiest Guy, not a fallback face', () => {
  const style = resolveStyle({ template: 'slab' });
  assert.equal(style.font.family, 'Luckiest Guy');
  const ctx = canvasLib.createCanvas(10, 10).getContext('2d');
  ctx.font = fontString({ family: 'Luckiest Guy', weight: 400, italic: false, size: 80 });
  const real = ctx.measureText('MOMOS').width;
  ctx.font = '400 80px sans-serif';
  assert.notEqual(Math.round(real), Math.round(ctx.measureText('MOMOS').width), 'Luckiest Guy is registered with node-canvas');
});

test('slab draws its extrusion below the face', () => {
  const flat = opaqueRows(render({ template: 'slab', extrusionDepth: 0 }));
  const deep = opaqueRows(render({ template: 'slab' }));
  const lastRow = (rows) => rows.findLastIndex((n) => n > 0);
  assert.ok(lastRow(flat) > 0, 'slab draws a word');
  assert.ok(lastRow(deep) > lastRow(flat) + 4, `extrusion reaches below: ${lastRow(deep)} vs ${lastRow(flat)}`);
});

// ── Shadow list: Ledge stacks a hard offset ledge on a soft shadow ─────────

// Alpha down one column, from the lowest face pixel of the word.
function columnBelowFace(data, faceRgb) {
  const face = find(data, faceRgb);
  // The column whose face reaches lowest is where the ledge hangs clear.
  let best = { x: -1, y: -1 };
  for (let x = face.x0; x <= face.x1; x++) {
    for (let y = face.y1; y >= face.y0; y--) {
      const i = (y * W + x) * 4;
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      if (data[i + 3] >= 250 && Math.abs(r - faceRgb[0]) < 12 && Math.abs(g - faceRgb[1]) < 12 && Math.abs(b - faceRgb[2]) < 12) {
        if (y > best.y) best = { x, y };
        break;
      }
    }
  }
  const pixels = [];
  for (let y = best.y + 1; y < Math.min(H, best.y + 60); y++) pixels.push(Array.from(data.subarray((y * W + best.x) * 4, (y * W + best.x) * 4 + 4)));
  return pixels;
}

test('a shadow list draws a hard ledge and a soft shadow under the face', () => {
  const style = resolveStyle({ template: 'ledge' });
  assert.ok(Array.isArray(style.shadow) && style.shadow.length === 2, 'ledge has two shadows');
  const hard = style.shadow.find((s) => !s.blur);
  const ledgePx = Math.round(hard.y * (H / 1000));
  const face = [255, 255, 255];
  const pixels = columnBelowFace(render({ template: 'ledge', color: '#FFFFFF', highlightMode: 'none' }), face);
  const alphas = pixels.map((p) => p[3]);

  // The ledge: solid for about its offset below the face...
  const solid = alphas.findIndex((a) => a < 250);
  assert.ok(Math.abs(solid - ledgePx) <= 2, `ledge is ${solid}px deep, offset is ${ledgePx}px (${alphas.slice(0, 20)})`);
  // ...in the ledge's own colour, not the soft shadow's black.
  const [r, g, b] = pixels[Math.floor(solid / 2)];
  const want = hexRgb(hard.color);
  assert.ok([r, g, b].every((v, k) => Math.abs(v - want[k]) <= 12), `ledge colour rgb(${r},${g},${b}), want ${hard.color}`);
  // ...ending in a hard edge: from solid to under half within two pixels.
  assert.ok(alphas[solid + 1] < 128, `hard edge: ${alphas.slice(solid - 1, solid + 3)}`);
  // The soft shadow carries on below it, fading out rather than stopping.
  const soft = alphas.slice(solid + 2, solid + 14);
  assert.ok(soft.every((a) => a > 0), `soft shadow below the ledge: ${soft}`);
  assert.ok(soft[0] > soft[soft.length - 1], `soft shadow fades: ${soft}`);
});

test('turning the drop shadow off and on keeps a template\'s own shadow list', () => {
  const own = resolveStyle({ template: 'ledge' }).shadow;
  assert.equal(resolveStyle({ template: 'ledge', dropShadow: false }).shadow, null);
  assert.deepEqual(resolveStyle({ template: 'ledge', dropShadow: true }).shadow, own);
});

test('a word fading out under a shadow list keeps its face colour', () => {
  // Shadow passes paint only the shadow, so a half-faded word is not drawn
  // over itself and comes out exactly as translucent as with no shadow.
  const exit = resolveStyle({ template: 'ledge' }).animation.line;
  const mid = 2 + (exit.outDuration ?? exit.duration) / 2;
  const faceAlpha = (style) => {
    const data = render(style, WORD, mid);
    let max = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240) max = Math.max(max, data[i + 3]);
    return max;
  };
  const shadowed = faceAlpha({ template: 'ledge', color: '#FFFFFF', highlightMode: 'none' });
  const bare = faceAlpha({ template: 'ledge', color: '#FFFFFF', highlightMode: 'none', dropShadow: false });
  assert.ok(bare > 20 && bare < 235, `mid-fade face alpha ${bare}`);
  // The shadows show through a little under the translucent face; a face
  // painted once per shadow would be far more opaque (about 1 - (1 - a)^3).
  assert.ok(Math.abs(shadowed - bare) <= 16, `face alpha with shadows ${shadowed}, without ${bare}`);
});

// ── Active-word glow: Pulse's glow travels with the karaoke sweep ──────────

// Pixels that are clearly the green glow (white text and transparency aren't).
function glowColumns(data) {
  const xs = [];
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
    if (a > 8 && g > r + 40 && g > b + 40) xs.push((i / 4) % W);
  }
  return xs;
}
const glowing = { template: 'classic', textStroke: false, dropShadow: false, fontSize: 90, color: '#FFFFFF', highlightColor: '#FFFFFF', activeGlow: 0.8, activeGlowColor: '#00ff00' };

test('active-word glow is off by default', () => {
  assert.equal(resolveStyle({ template: 'classic' }).highlight.active.glow, 0);
  const { activeGlow, activeGlowColor, ...noGlow } = glowing;
  assert.equal(glowColumns(render({ ...noGlow, emphasizeColor: '#00ff00' })).length, 0);
});

test('active-word glow surrounds the active word and no other', () => {
  // One word per line, so the glow of one can't be mistaken for the other's.
  const two = [{ id: 'w', start: 0, end: 2, text: 'MOM POP', words: [{ word: 'MOM', start: 0, end: 1 }, { word: 'POP', start: 1, end: 2 }] }];
  const style = { ...glowing, activeGlow: 0.3, wordsPerLine: 1 };
  const rowsOf = (data) => {
    const ys = [];
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
      if (a > 8 && g > r + 40 && g > b + 40) ys.push(Math.floor(i / 4 / W));
    }
    return ys;
  };
  const firstFrame = render(style, two, 0.5);
  const face = find(firstFrame, WHITE);
  const middle = (face.y0 + face.y1) / 2;
  const first = rowsOf(firstFrame);
  const second = rowsOf(render(style, two, 1.5));
  assert.ok(first.length > 300, `glow drawn (${first.length})`);
  assert.ok(first.every((y) => y < middle), 'only the first word glows while it is spoken');
  assert.ok(second.length > 300 && second.every((y) => y > middle), 'then only the second');
});

test('with karaoke on, the glow stops at the sweep', () => {
  const data = render({ ...glowing, highlightMode: 'karaoke' }, WORD, 0.6); // 30% through the word
  const face = find(data, WHITE);
  const sweep = face.x0 + (face.x1 - face.x0) * 0.3;
  const xs = glowColumns(data);
  assert.ok(xs.length > 100, `glow drawn behind the swept part (${xs.length})`);
  const ahead = xs.filter((x) => x > sweep + 3).length;
  assert.equal(ahead, 0, `glow pixels ahead of the sweep at x=${sweep.toFixed(0)}`);
});


test('pulse: the spoken word glows and grows', () => {
  const style = resolveStyle({ template: 'pulse' });
  assert.ok(style.highlight.mode === 'karaoke' && style.highlight.active.glow > 0);
  // Near the end of the word, the sweep has covered almost all of it.
  const lit = render({ template: 'pulse' }, WORD, 1.9);
  const flat = render({ template: 'pulse', highlightMode: 'none' }, WORD, 1.9);
  const green = hexRgb(style.highlight.active.color);
  assert.ok(glowColumns(lit).length > glowColumns(flat).length + 300, 'glow around the spoken word');
  const height = (data) => { const rows = new Set(); for (let i = 3; i < data.length; i += 4) if (data[i] > 200) rows.add(Math.floor(i / 4 / W)); return rows.size; };
  assert.ok(height(lit) > height(flat) * 1.05, `grows: ${height(lit)} vs ${height(flat)} rows`);
  assert.ok(find(lit, green, 20).n > 200, 'spoken word turns the active colour');
});

test('with karaoke on, an emphasised word\'s glow also stops at the sweep', () => {
  const word = [{ id: 'w', start: 0, end: 2, text: 'HELLO', words: [{ word: 'HELLO', start: 0, end: 2, effect: 'emphasize' }] }];
  const style = { ...glowing, highlightMode: 'karaoke', emphasizeColor: '#00ff00' };
  const data = render(style, word, 0.6);
  // The emphasised face is green too, so take its extent from the alpha.
  let x0 = Infinity, x1 = -Infinity;
  for (let i = 3; i < data.length; i += 4) if (data[i] >= 250) { const x = (i - 3) / 4 % W; x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  const sweep = x0 + (x1 - x0) * 0.3;
  // Ahead of the sweep only the emphasised face itself may be green, never a halo around it.
  let halo = 0;
  for (let i = 0; i < data.length; i += 4) {
    const x = (i / 4) % W;
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
    if (x > sweep + 3 && a > 8 && a < 200 && g > r + 40 && g > b + 40) halo++;
  }
  assert.equal(halo, 0, 'no glow halo ahead of the sweep');
});

// ── Neon layers and gradient fill: Voltage ─────────────────────────────────

test('neon layers and gradient fill are off by default', () => {
  const style = resolveStyle({ template: 'classic' });
  assert.equal(style.neon, null);
  assert.equal(style.gradient, null);
});

test('neon layers glow in their colour at increasing distance from the glyph', () => {
  const pixels = columnBelowFace(render({ ...plain, neonColor: '#00ff00' }), WHITE);
  // Skip the anti-aliased edge, then read the glow outward.
  const at = (d) => pixels[d];
  const [near, mid, far] = [at(3), at(10), at(20)];
  for (const [r, g, b, a] of [near, mid, far]) {
    assert.ok(a > 0 && g > r + 40 && g > b + 40, `green glow: rgba(${r},${g},${b},${a})`);
  }
  assert.ok(near[3] > mid[3] && mid[3] > far[3], `fades with distance: ${near[3]}, ${mid[3]}, ${far[3]}`);
  // Without neon there is nothing below the face at all.
  assert.equal(columnBelowFace(render(plain), WHITE)[10][3], 0);
});

test('gradient fill runs from its top colour to its bottom colour down a glyph', () => {
  const data = render({ ...plain, gradientTop: '#ff0000', gradientBottom: '#0000ff' });
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] >= 250) { const y = Math.floor(i / 4 / W); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const band = (from, to) => {
    let r = 0, b = 0, n = 0;
    for (let y = from; y <= to; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (data[i + 3] >= 250) { r += data[i]; b += data[i + 2]; n++; }
    }
    return { r: r / n, b: b / n };
  };
  const h = y1 - y0;
  const top = band(y0, y0 + Math.floor(h * 0.2));
  const bottom = band(y1 - Math.floor(h * 0.2), y1);
  assert.ok(top.r > top.b + 60, `top is red: ${JSON.stringify(top)}`);
  assert.ok(bottom.b > bottom.r + 60, `bottom is blue: ${JSON.stringify(bottom)}`);
});

// Mean red and blue of the opaque pixels in a band of rows.
function bandColour(data, y0, y1) {
  let r = 0, b = 0, n = 0;
  for (let y = y0; y <= y1; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    if (data[i + 3] >= 250) { r += data[i]; b += data[i + 2]; n++; }
  }
  return { r: r / n, b: b / n, n };
}

test('a word fading out of the highlight keeps its gradient under the fading colour', () => {
  // One word per line; the first has just stopped being spoken and is
  // fading back from the highlight colour.
  const two = [{ id: 'w', start: 0, end: 2, text: 'MOM POP', words: [{ word: 'MOM', start: 0, end: 1 }, { word: 'POP', start: 1, end: 2 }] }];
  const style = { ...plain, gradientTop: '#ff0000', gradientBottom: '#0000ff', highlightMode: 'active', highlightColor: '#00ff00', wordsPerLine: 1 };
  const data = render(style, two, 1.03);
  const settled = render({ ...style, highlightMode: 'none' }, two, 1.03);
  // The first line is the first unbroken run of rows with ink in them.
  const inked = (y) => { for (let x = 0; x < W; x++) if (settled[(y * W + x) * 4 + 3] >= 250) return true; return false; };
  let y0 = 0;
  while (y0 < H && !inked(y0)) y0++;
  let y1 = y0;
  while (y1 + 1 < H && inked(y1 + 1)) y1++;
  const firstLine = [y0, y1];
  const h = y1 - y0;
  const top = bandColour(data, firstLine[0], firstLine[0] + Math.floor(h * 0.25));
  const bottom = bandColour(data, firstLine[1] - Math.floor(h * 0.25), firstLine[1]);
  assert.ok(top.r > bottom.r + 40 && bottom.b > top.b + 40, `still a gradient mid-fade: top ${JSON.stringify(top)}, bottom ${JSON.stringify(bottom)}`);
});

// ── Motion-blur trail: Drift's words slide in trailing ghosts ──────────────

// Faint, partly transparent pixels in a band of rows (ghosts, not the face).
function faintRows(data, y0, y1) {
  let n = 0;
  for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) for (let x = 0; x < W; x++) {
    const a = data[(y * W + x) * 4 + 3];
    if (a > 10 && a < 200) n++;
  }
  return n;
}

test('a motion trail is off by default', () => {
  assert.equal(resolveStyle({ template: 'classic', animation: 'wordSlide' }).animation.word.trail, null);
});

test('a sliding word trails faint ghosts on the side it came from, and none once settled', () => {
  // wordSlide slides each word up from below over 0.16 s.
  const sliding = { ...plain, animation: 'wordSlide' };
  const trailing = { ...sliding, motionTrail: 4 };
  const mid = 0.06;
  const settledFace = find(render(sliding, WORD, 1), WHITE);
  const withTrail = render(trailing, WORD, mid);
  const without = render(sliding, WORD, mid);
  // Below the settled word is where it came from.
  const below = [settledFace.y1, settledFace.y1 + 120];
  const above = [settledFace.y0 - 120, settledFace.y0];
  assert.ok(faintRows(withTrail, ...below) > faintRows(without, ...below) + 300, `ghosts below: ${faintRows(withTrail, ...below)} vs ${faintRows(without, ...below)}`);
  assert.ok(faintRows(withTrail, ...above) <= faintRows(without, ...above) + 20, 'no ghosts ahead of the word');
  // Settled, the trail draws nothing at all.
  assert.ok(Buffer.from(render(trailing, WORD, 1)).equals(Buffer.from(render(sliding, WORD, 1))), 'settled frame unchanged');
});

test('drift: a word slides in from the right trailing ghosts', () => {
  const style = resolveStyle({ template: 'drift' });
  const word = { ...WORD[0] };
  const mid = word.start + style.animation.word.duration * 0.3;
  const faintCols = (data, from, to) => { let n = 0; for (let i = 0; i < data.length; i += 4) { const x = (i / 4) % W, a = data[i + 3]; if (x >= from && x < to && a > 10 && a < 200) n++; } return n; };
  const settled = find(render({ template: 'drift', highlightMode: 'none' }, [word], 1), WHITE);
  const trailing = render({ template: 'drift', highlightMode: 'none' }, [word], mid);
  const bare = render({ template: 'drift', highlightMode: 'none', motionTrail: 0 }, [word], mid);
  // It came from the right, so its ghosts are right of where it settles.
  assert.ok(faintCols(trailing, settled.x1, W) > faintCols(bare, settled.x1, W) + 300, 'ghosts on the right');
  assert.ok(faintCols(trailing, 0, settled.x0) <= faintCols(bare, 0, settled.x0), 'none on the left');
});


// ── Hero context below: Spotlight ──────────────────────────────────────────

const THREE = [{ id: 'w', start: 0, end: 3, text: 'one two six', words: [
  { word: 'one', start: 0, end: 1 }, { word: 'two', start: 1, end: 2 }, { word: 'six', start: 2, end: 3 },
] }];

// Runs of rows with ink in them, top to bottom, with their height and peak alpha.
function inkBands(data) {
  const bands = [];
  let cur = null;
  for (let y = 0; y < H; y++) {
    let peak = 0;
    for (let x = 0; x < W; x++) peak = Math.max(peak, data[(y * W + x) * 4 + 3]);
    if (peak > 60) {
      if (!cur) { cur = { y0: y, y1: y, peak }; bands.push(cur); }
      cur.y1 = y; cur.peak = Math.max(cur.peak, peak);
    } else cur = null;
  }
  return bands.map((b) => ({ ...b, h: b.y1 - b.y0 + 1 }));
}

test('hero context below is off by default; hero templates lay out as before', () => {
  assert.equal(resolveStyle({ template: 'glowCaption' }).layout.contextBelow, 0);
  // glowCaption on its middle word shows only the word before it, above.
  const bands = inkBands(render({ template: 'glowCaption', dropShadow: false }, THREE, 1.5));
  assert.equal(bands.length, 2, `two rows of words: ${JSON.stringify(bands)}`);
});

test('spotlight shows the previous word above and the next word below, smaller and fainter', () => {
  const bands = inkBands(render({ template: 'spotlight', dropShadow: false }, THREE, 1.5));
  assert.equal(bands.length, 3, `three rows of words: ${JSON.stringify(bands)}`);
  const [above, hero, below] = bands;
  for (const [name, b] of [['above', above], ['below', below]]) {
    assert.ok(b.h < hero.h * 0.6, `${name} is smaller: ${b.h} vs ${hero.h}`);
    assert.ok(b.peak < hero.peak - 20, `${name} is fainter: ${b.peak} vs ${hero.peak}`);
  }
});

test('spotlight stays inside the safe area in portrait and landscape, at every position preset', () => {
  for (const [w, h, position] of [[1080, 1920, 'center'], [1920, 1080, 'center'], [1080, 1920, 'bottom'], [1920, 1080, 'bottom'], [1080, 1920, 'top'], [1920, 1080, 'top']]) {
    const vp = makeViewport(w, h);
    const safe = safeRect(vp, 'auto');
    const scale = vp.scale;
    const words = 'this is the biggest moment of tonight'.split(' ').map((word, i) => ({ word, start: i * 0.4, end: i * 0.4 + 0.38 }));
    const captions = [{ id: 'c', start: 0, end: words.at(-1).end, text: words.map((x) => x.word).join(' '), words }];
    for (const t of [0.1, 0.9, 1.7, 2.5]) {
      const canvas = canvasLib.createCanvas(w, h);
      const [box] = new CaptionRenderer().renderFrame(canvas.getContext('2d'), { captions, style: { template: 'spotlight', safeZone: 'auto', position } }, t, vp);
      const b = { x0: box.x / scale, y0: box.y / scale, x1: (box.x + box.w) / scale, y1: (box.y + box.h) / scale };
      assert.ok(b.x0 >= safe.x - 0.5 && b.x1 <= safe.x + safe.w + 0.5 && b.y0 >= safe.y - 0.5 && b.y1 <= safe.y + safe.h + 0.5,
        `${w}x${h} ${position} t=${t}: box ${JSON.stringify(b)} outside safe ${JSON.stringify(safe)}`);
    }
  }
});

test('context words below the hero show even when words animate in', () => {
  const bands = inkBands(render({ template: 'spotlight', dropShadow: false, animation: 'wordPop' }, THREE, 1.5));
  assert.equal(bands.length, 3, `three rows of words: ${JSON.stringify(bands)}`);
});

test('every template has a picker tier; the classic ones are the plain styles', async () => {
  const { TEMPLATES, TEMPLATE_TIERS } = await import('../src/index.js');
  for (const id of TEMPLATE_IDS) assert.ok(TEMPLATE_TIERS.includes(TEMPLATES[id].tier), `${id} has a tier`);
  const classic = TEMPLATE_IDS.filter((id) => TEMPLATES[id].tier === 'classic').sort();
  assert.deepEqual(classic, ['boxed', 'classic', 'editorial', 'minimal', 'neon']);
});

// ── Word reveal: each word arrives dim and brightens as it is spoken ───────

const TWO = [{ id: 'w', start: 0, end: 2, text: 'HELLO THERE', words: [
  { word: 'HELLO', start: 0, end: 1 }, { word: 'THERE', start: 1, end: 2 },
] }];
// Peak alpha of the ink in the left or right half of the frame.
function peakAlpha(data, half) {
  let peak = 0;
  for (let i = 0; i < data.length; i += 4) {
    const x = (i / 4) % W;
    if ((half === 'left') === (x < W / 2)) peak = Math.max(peak, data[i + 3]);
  }
  return peak;
}

test('word reveal: a word arrives dim as it is spoken, then brightens; later words stay hidden', () => {
  const style = { ...plain, fontSize: 60, animation: 'wordReveal' };
  const spec = resolveStyle(style).animation.word;
  assert.equal(spec.in, 'dimIn');
  // Just after HELLO starts: drawn, but dim. THERE is not drawn yet.
  const early = render(style, TWO, 0.01);
  const dim = peakAlpha(early, 'left');
  assert.ok(dim > 40 && dim < 140, `HELLO dim on arrival: ${dim}`);
  assert.equal(peakAlpha(early, 'right'), 0, 'THERE hidden before it is spoken');
  // Once its entrance is over, HELLO is fully bright.
  assert.ok(peakAlpha(render(style, TWO, spec.duration + 0.05), 'left') >= 250, 'HELLO bright after its entrance');
  // Midway it is between the two.
  const mid = peakAlpha(render(style, TWO, spec.duration / 2), 'left');
  assert.ok(mid > dim + 20 && mid < 250, `HELLO brightening: ${mid}`);
});

// ── Spark: glowing caps, keywords picked automatically in turn ─────────────

const ACCURACY = (effects = {}) => [{ id: 'k', start: 0, end: 2.5, text: 'our accuracy is above 90%', words:
  'our accuracy is above 90%'.split(' ').map((word, i) => ({ word, start: i * 0.4, end: i * 0.4 + 0.4, ...(effects[i] ? { effect: effects[i] } : {}) })) }];

test('spark colours its keywords automatically, alternating colours', () => {
  const style = resolveStyle({ template: 'spark' });
  assert.equal(style.keywords.auto, true);
  const [first, second] = style.keywords.colors.map(hexRgb);
  const data = render({ template: 'spark', dropShadow: false }, ACCURACY(), 2.4);
  assert.ok(find(data, first, 20).n > 150, 'first keyword (ACCURACY) in the first colour');
  assert.ok(find(data, second, 20).n > 150, 'second keyword (90%) in the second colour');
});

test('spark: a word the creator unpicks stays plain, one they pick is coloured', () => {
  const style = resolveStyle({ template: 'spark' });
  const [first, second] = style.keywords.colors.map(hexRgb);
  // ACCURACY unpicked: it is drawn plain, and 90% keeps its own colour
  // (nothing is promoted into ACCURACY's place).
  const unpicked = render({ template: 'spark', dropShadow: false }, ACCURACY({ 1: 'none' }), 2.4);
  assert.equal(find(unpicked, first, 20).n, 0, 'ACCURACY plain, no word takes its colour');
  assert.ok(find(unpicked, second, 20).n > 50, '90% keeps the second colour');
  // Picking IS as well gives three keywords, so the first colour returns for 90%.
  const plainCount = find(render({ template: 'spark', dropShadow: false }, ACCURACY(), 2.4), first, 20).n;
  const withIs = find(render({ template: 'spark', dropShadow: false }, ACCURACY({ 2: 'emphasize' }), 2.4), first, 20).n;
  assert.ok(withIs > plainCount + 50, `picked word adds to the coloured words: ${plainCount} -> ${withIs}`);
});

test('without automatic keywords, unmarked words stay plain', () => {
  const data = render({ ...plain, fontSize: 60 }, ACCURACY(), 2.4);
  const emph = hexRgb(resolveStyle(plain).emphasis.emphasize.color);
  assert.equal(find(data, emph, 20).n, 0);
});

// ── Studio: quiet sans on a translucent pill, words arrive grey ────────────

// Brightest red-channel value of opaque-ish pixels in the left or right half.
function brightest(data, half) {
  let peak = 0;
  for (let i = 0; i < data.length; i += 4) {
    const x = (i / 4) % W;
    if ((half === 'left') === (x < W / 2) && data[i + 3] > 200) peak = Math.max(peak, data[i]);
  }
  return peak;
}

test('studio: a pill behind the caption, and the word being spoken arrives grey', () => {
  const style = resolveStyle({ template: 'studio' });
  assert.ok(style.box && style.box.color, 'has a pill');
  assert.equal(style.animation.word.in, 'dimIn');
  // Just after THERE starts, HELLO is white and THERE is still grey.
  const data = render({ template: 'studio' }, TWO, 1.02);
  const hello = brightest(data, 'left'), there = brightest(data, 'right');
  assert.ok(hello > 230, `HELLO white: ${hello}`);
  assert.ok(there < hello - 60, `THERE grey on arrival: ${there}`);
  // The pill covers where THERE will be before it is spoken.
  const before = render({ template: 'studio' }, TWO, 0.5);
  let pillRight = 0;
  for (let i = 0; i < before.length; i += 4) if ((i / 4) % W > W / 2 + 20 && before[i + 3] > 50) pillRight++;
  assert.ok(pillRight > 200, 'pill spans the whole caption');
});

// ── Typewriter cursor: Typecast ────────────────────────────────────────────

const TYPING = [{ id: 'c', start: 0, end: 2, text: 'SCAVENGER', words: [{ word: 'SCAVENGER', start: 0, end: 2 }] }];
// Ink in columns right of x (where untyped letters will go).
function inkRightOf(data, x) {
  let n = 0;
  for (let i = 0; i < data.length; i += 4) if ((i / 4) % W > x && data[i + 3] > 40) n++;
  return n;
}

test('the typewriter cursor is off by default', () => {
  assert.equal(resolveStyle({ ...plain, animation: 'typewriter' }).animation.word.cursor ?? null, null);
});

test('typecast types across the whole spoken word behind a block cursor, newest letter grey', () => {
  const style = resolveStyle({ template: 'typecast' });
  const spec = style.animation.word;
  assert.equal(spec.in, 'typewriter');
  assert.ok(spec.cursor, 'cursor on');
  const cursorRgb = hexRgb(spec.cursor.color);
  // Fully typed letters are pure white.
  const letters = (data) => find(data, WHITE, 8);
  const at = (t) => render({ template: 'typecast', dropShadow: false }, TYPING, t);
  const done = letters(at(1.99));
  // Typing is spread over the spoken word (0 to 2s): half way, about half typed.
  const half = letters(at(1.0));
  const frac = (half.x1 - done.x0) / (done.x1 - done.x0);
  assert.ok(frac > 0.3 && frac < 0.7, `about half typed at half time: ${frac.toFixed(2)}`);
  // Pixels in the cursor colour at a given opacity band.
  const blocks = (data, alpha) => {
    const a = Math.round(alpha * 255);
    let n = 0, x0 = Infinity, x1 = -Infinity;
    for (let i = 0; i < data.length; i += 4) {
      if (Math.abs(data[i + 3] - a) > 14 || Math.abs(data[i] - cursorRgb[0]) > 10) continue;
      const x = (i / 4) % W;
      n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    }
    return { n, x0, x1 };
  };
  const mid = at(1.0);
  const lead = blocks(mid, spec.cursor.alpha);
  assert.ok(lead.n > 100 && lead.x0 >= half.x1 - 4, `cursor block after the typed letters: ${JSON.stringify(lead)} vs ${half.x1}`);
  // A fainter ghost block trails back over the letters just typed.
  const ghost = blocks(mid, spec.cursor.alpha * 0.45);
  assert.ok(ghost.n > 30 && ghost.x1 < lead.x1 - 10, `ghost behind the cursor: ${JSON.stringify(ghost)} lead ${JSON.stringify(lead)}`);
  // Once the word is typed the ghosts are gone.
  const end = at(1.99);
  const after = blocks(end, spec.cursor.alpha * 0.45), cursorEnd = blocks(end, spec.cursor.alpha);
  // Only the cursor's own soft edge may match; no block left of it.
  assert.ok(after.n === 0 || after.x0 >= cursorEnd.x0 - 2, `no ghosts once typed: ${JSON.stringify(after)} cursor ${JSON.stringify(cursorEnd)}`);
});

// ── Fill the width: Headline ───────────────────────────────────────────────

const FROM_TO = [{ id: 'f', start: 0, end: 2, text: 'from bauhaus', words: [
  { word: 'from', start: 0, end: 0.6 }, { word: 'bauhaus', start: 0.6, end: 2 },
] }];

test('fit width is off by default; lines keep the font size', () => {
  assert.equal(resolveStyle({ template: 'classic' }).layout.fitWidth, 0);
});

test('with fit width each line grows with the font size, short words more than long ones, one word per line', () => {
  const style = { ...plain, fontSize: 40, wordsPerLine: 1, maxWidth: 0.8 };
  const fitted = resolveStyle({ ...style });
  const sized = (s) => {
    const canvas = canvasLib.createCanvas(W, H);
    const [box] = new CaptionRenderer().renderFrame(canvas.getContext('2d'), { captions: FROM_TO, style: s }, 1.5, makeViewport(W, H));
    return box;
  };
  const before = sized(style);
  // Fit width through the template, which turns it on.
  const after = sized({ template: 'headline', dropShadow: false });
  const tpl = resolveStyle({ template: 'headline' });
  const maxW = W * tpl.layout.maxWidth;
  const inkSpan = (data) => {
    let x0 = W, x1 = 0, y0 = H, y1 = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 128) {
      const x = (i / 4) % W, y = Math.floor(i / 4 / W);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    return { w: x1 - x0, h: y1 - y0 };
  };
  const data = render({ template: 'headline', dropShadow: false }, FROM_TO, 1.5);
  const ink = inkSpan(data);
  assert.ok(ink.w <= maxW + 4, `never wider than the caption width: ${ink.w} of ${maxW}`);
  assert.ok(after.h > before.h * 1.5, 'and grows tall');
  assert.ok(fitted.layout.fitWidth === 0);
  // A line grows to at most fitWidth times the font size: no word towers over the frame.
  const rows = inkBands(data);
  assert.equal(rows.length, 2, `two lines: ${JSON.stringify(rows)}`);
  const px = H / 1000;
  for (const r of rows) assert.ok(r.h < tpl.font.size * tpl.layout.fitWidth * px, `line height ${r.h} within ${tpl.layout.fitWidth}x the font size`);
  // Both lines are wide: the short word was scaled up more than the long one.
  assert.ok(rows[0].h > rows[1].h, 'short word drawn bigger than the long one');
  // The size setting drives the result: smaller text draws smaller lines.
  const small = inkSpan(render({ template: 'headline', dropShadow: false, fontSize: Math.round(tpl.font.size * 0.6) }, FROM_TO, 1.5));
  assert.ok(small.h < ink.h * 0.75 && small.w < ink.w * 0.75, `smaller size, smaller headline: ${JSON.stringify(small)} vs ${JSON.stringify(ink)}`);
});

test('the reported box contains the typewriter cursor past the last letter', () => {
  const ONE = [{ id: 'c', start: 0, end: 2, text: 'hum bulky', words: [{ word: 'hum', start: 0, end: 0.5 }, { word: 'bulky', start: 0.5, end: 2 }] }];
  const canvas = canvasLib.createCanvas(W, H), ctx = canvas.getContext('2d');
  const [box] = new CaptionRenderer().renderFrame(ctx, { captions: ONE, style: { template: 'typecast', dropShadow: false } }, 1.99, makeViewport(W, H));
  const data = ctx.getImageData(0, 0, W, H).data;
  let x1 = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 40) x1 = Math.max(x1, (i / 4) % W);
  assert.ok(box.x + box.w >= x1, `box right ${box.x + box.w} reaches the cursor at ${x1}`);
});

test('typecast finishes typing a caption before it ends and keeps the previous line above, dimmed', () => {
  // Fast speech: short words, the caption owns 1.2s.
  const words = (from, list) => list.map((word, i) => ({ word, start: from + i * 0.3, end: from + i * 0.3 + 0.3 }));
  const a = { id: 'a', start: 0, end: 1.2, text: 'make every word count', words: words(0, ['make', 'every', 'word', 'count']) };
  const b = { id: 'b', start: 1.2, end: 2.4, text: 'with steady typing', words: words(1.2, ['with', 'steady', 'typing']) };
  const scene = { captions: [a, b], style: { template: 'typecast' } };
  const frame = (t, sc = scene) => {
    const c = canvasLib.createCanvas(W, H), ctx = c.getContext('2d');
    const bounds = new CaptionRenderer().renderFrame(ctx, sc, t, makeViewport(W, H));
    return { data: ctx.getImageData(0, 0, W, H).data, bounds };
  };
  const inkRows = (data) => {
    const rows = new Set();
    for (let i = 3; i < data.length; i += 4) if (data[i] > 60) rows.add(Math.floor((i >> 2) / W));
    return rows;
  };
  const opaque = (data) => { let n = 0; for (let i = 3; i < data.length; i += 4) if (data[i] > 200) n++; return n; };
  // 90% through the first caption the whole line is already typed: nothing
  // more appears before it ends.
  const done = opaque(frame(1.18).data);
  const early = opaque(frame(1.08).data); assert.ok(Math.abs(early - done) / done < 0.03, `line complete at 90% of the caption: ${early} vs ${done}`);
  // In the second caption, the first one is still drawn above it.
  const { data, bounds } = frame(1.9);
  // Where the second caption starts when it is drawn on its own.
  const top = frame(1.9, { ...scene, captions: [b] }).bounds[0].y;
  const above = [...inkRows(data)].filter((y) => y < top - 2);
  assert.ok(above.length > 10, `previous line drawn above (${above.length} rows)`);
  // The reported box covers the previous line too, so the editor's handles frame both.
  assert.ok(bounds[0].y <= Math.min(...above) + 1, `box covers the previous line: ${bounds[0].y} vs ${Math.min(...above)}`);
  // ...dimmed: none of it is fully opaque.
  // (text over its own shadow stacks a little, so a few pixels may be denser)
  let strong = 0, ink = 0;
  for (const y of above) {
    for (let x = 0; x < W; x++) {
      const al = data[(y * W + x) * 4 + 3];
      if (al > 60) ink++;
      if (al > 220) strong++;
    }
  }
  assert.ok(strong / ink < 0.02, `previous line is dimmed: ${strong} of ${ink} pixels near opaque`);
});
