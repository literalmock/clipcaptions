// Section illustrations for the landing page, authored with the Clayzo typed API.
//
// Art direction (product surface, brand dark: field #0D0D18, violet, pink, one green):
//   One verb per scene — land (upload), tick (transcribe), fill (export), cut (templates).
//   Geometry: rounded rects, pills, one ring of dots-free simplicity.
//   Words: only the product's own labels.
//   Rules kept from the earlier hero pass: no scaling or partial opacity on text
//   while readable; emphasis lives on the shapes behind it.
//
// Montserrat ExtraBold advance (em): AAJ 2.129, KA 1.538, VLOG 2.992, READY 3.717,
// HAI 1.931, VIRAL 3.241, SHIP IT 3.794.
//
// Run: npx tsx anim/scenes.ts → public/anim/*.json

import {
  C, DRAIN, FRAME, LIN, OUT, POP, SETTLE, SNAP, Scene, constant, rgb, s3, sec, track, v3,
  type Color,
} from "./lib";

const W = 640;
const H = 400;
const bg = (s: Scene) => s.rect("bg", { pos: [W / 2, H / 2], size: [W, H], fill: C.field });

// ---------------------------------------------------------------- upload ----
{
  const D = sec(4.4);
  const s = new Scene("step-upload", W, H, D);
  bg(s);
  const land = sec(0.7);
  // Dropzone: outline wakes up when the file lands.
  s.rect("zone", {
    pos: [W / 2, 200],
    size: [440, 240],
    radius: 28,
    stroke: {
      color: C.violet2,
      width: 3,
      opacity: track("zone-o", [
        { tick: 0, value: 0.35 },
        { tick: land, value: 1 },
        { tick: sec(3.7), value: 1 },
        { tick: sec(3.9), value: 0.35, ease: DRAIN },
      ]),
    },
  });
  // File card falls in with a single overshoot.
  const cardY = track("card-y", [
    { tick: 0, value: v3(W / 2, -90) },
    { tick: sec(0.2), value: v3(W / 2, -90) },
    { tick: land, value: v3(W / 2, 176), ease: OUT },
    { tick: land + 5 * FRAME, value: v3(W / 2, 168), ease: SNAP },
  ]);
  const cardScale = track("card-s", [
    { tick: 0, value: s3(1) },
    { tick: land, value: { x: 1.08, y: 0.92, z: 1 } }, // squash on impact
    { tick: land + 4 * FRAME, value: s3(1), ease: POP },
    { tick: sec(3.8), value: s3(1) },
    { tick: sec(4.0), value: s3(0), ease: DRAIN },
    { tick: D, value: s3(1) },
  ]);
  s.rect("card", { pos: cardY, size: [200, 120], radius: 20, fill: C.violet, scale: cardScale });
  s.line("play", {
    pos: cardY,
    points: [[-10, -16], [16, 0], [-10, 16], [-10, -16]],
    color: C.white,
    width: 6,
    scale: cardScale,
  });
  // Progress
  const p0 = sec(1.1), p1 = sec(2.7);
  s.rect("track", {
    pos: [W / 2, 316],
    size: [320, 12],
    radius: 6,
    fill: C.line,
    scale: track("track-s", [
      { tick: 0, value: s3(1) },
      { tick: sec(3.8), value: s3(1) },
      { tick: sec(4.0), value: s3(0), ease: DRAIN },
      { tick: D, value: s3(1) },
    ]),
  });
  s.rect("fill", {
    pos: track("fill-x", [
      { tick: 0, value: v3(160, 316) },
      { tick: p0, value: v3(160, 316) },
      { tick: p1, value: v3(320, 316), ease: SETTLE },
    ]),
    size: track("fill-w", [
      { tick: 0, value: { width: 0.01, height: 12 } },
      { tick: p0, value: { width: 0.01, height: 12 } },
      { tick: p1, value: { width: 320, height: 12 }, ease: SETTLE },
      { tick: sec(3.8), value: { width: 320, height: 12 } },
      { tick: sec(3.9), value: { width: 0.01, height: 12 }, ease: DRAIN },
    ]),
    radius: 6,
    fill: C.pink,
    opacity: track("fill-op", [
      { tick: 0, value: 0 },
      { tick: p0, value: 1 },
    ]),
  });
  // Done badge
  const bs = track("badge-s", [
    { tick: 0, value: s3(0) },
    { tick: p1, value: s3(0) },
    { tick: p1 + 3 * FRAME, value: s3(1.18), ease: POP },
    { tick: p1 + 6 * FRAME, value: s3(1), ease: SNAP },
    { tick: sec(3.8), value: s3(1) },
    { tick: sec(4.0), value: s3(0), ease: DRAIN },
  ]);
  s.ellipse("badge", { pos: [446, 118], size: [64, 64], fill: C.green, scale: bs });
  s.line("tick", {
    pos: [446, 118],
    points: [[-13, 0], [-4, 9], [13, -9]],
    color: C.white,
    width: 7,
    scale: bs,
  });
  s.write("step-upload.json");
}

// ------------------------------------------------------------- transcribe ---
{
  const D = sec(4.8);
  const s = new Scene("step-captions", W, H, D);
  bg(s);
  // Waveform strip with a playhead sweeping it; words tick in as the head passes.
  const BARS = 29, PITCH = 18, BAR_W = 8, CY = 112, x0 = W / 2 - ((BARS - 1) * PITCH) / 2;
  const rnd = (i: number, j: number) => {
    const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const STEP = 6 * FRAME, steps = D / STEP;
  for (let i = 0; i < BARS; i++) {
    const keys = [];
    for (let k = 0; k <= steps; k++) {
      const idx = k === steps ? 0 : k;
      const bell = 0.35 + 0.65 * Math.sin((i / (BARS - 1)) * Math.PI);
      const h = Math.max(8, Math.round(100 * bell * (0.3 + 0.7 * rnd(i, idx))));
      keys.push({ tick: k * STEP, value: { width: BAR_W, height: h }, ease: k === 0 ? undefined : SETTLE });
    }
    s.rect(`bar${i}`, {
      pos: [x0 + i * PITCH, CY],
      size: track(`bar${i}-h`, keys),
      radius: BAR_W / 2,
      fill: i % 2 ? C.violet2 : C.violet,
    });
  }
  const t0 = sec(0.5), t1 = sec(3.6);
  const headX = x0 - 10, headX1 = x0 + (BARS - 1) * PITCH + 10;
  s.rect("head", {
    pos: track("head-x", [
      { tick: 0, value: v3(headX, CY) },
      { tick: t0, value: v3(headX, CY) },
      { tick: t1, value: v3(headX1, CY), ease: LIN },
    ]),
    size: [3, 150],
    radius: 2,
    fill: C.pink,
    opacity: track("head-o", [
      { tick: 0, value: 0 },
      { tick: t0, value: 1 },
      { tick: t1, value: 1 },
      { tick: t1 + 2 * FRAME, value: 0 },
    ]),
  });
  // Word chips (pills pop, text appears on the same tick).
  const words = [
    { t: "AAJ", em: 2.129 },
    { t: "KA", em: 1.538 },
    { t: "VLOG", em: 2.992 },
    { t: "READY", em: 3.717 },
    { t: "HAI", em: 1.931 },
  ];
  const SZ = 22, GAP = 10, PAD = 18, PH = 48, CYW = 290;
  const widths = words.map((w) => w.em * SZ + PAD * 2);
  const total = widths.reduce((a, b) => a + b, 0) + GAP * (words.length - 1);
  let x = (W - total) / 2;
  words.forEach((w, i) => {
    const cx = x + widths[i] / 2;
    x += widths[i] + GAP;
    // Each word lands when the playhead reaches its share of the sweep.
    const at = t0 + Math.round(((t1 - t0) * (i + 0.5)) / words.length / FRAME) * FRAME;
    const out = sec(4.3);
    s.rect(`chip${i}`, {
      pos: [cx, CYW],
      size: [widths[i], PH],
      radius: PH / 2,
      fill: track(`chip${i}-c`, [
        { tick: 0, value: C.card },
        { tick: at, value: C.pink }, // lit while active
        { tick: at + sec(0.5), value: C.card },
      ]),
      stroke: { color: C.line, width: 2 },
      scale: track(`chip${i}-s`, [
        { tick: 0, value: s3(0) },
        { tick: at - 6 * FRAME, value: s3(0) },
        { tick: at - 2 * FRAME, value: s3(1.1), ease: POP },
        { tick: at, value: s3(1), ease: SNAP },
        { tick: out, value: s3(1) },
        { tick: out + 4 * FRAME, value: s3(0), ease: DRAIN },
        { tick: D, value: s3(0) },
      ]),
    });
    s.text(`chipt${i}`, {
      text: w.t,
      cx,
      cy: CYW,
      size: SZ,
      boxW: Math.ceil(widths[i]),
      opacity: track(`chipt${i}-o`, [
        { tick: 0, value: 0 },
        { tick: at - 2 * FRAME, value: 0 },
        { tick: at, value: 1 },
        { tick: out, value: 1 },
        { tick: out + 3 * FRAME, value: 0, ease: DRAIN },
      ]),
    });
  });
  s.write("step-captions.json");
}

// ---------------------------------------------------------------- export ----
{
  const D = sec(4.6);
  const s = new Scene("step-export", W, H, D);
  bg(s);
  const OUTT = sec(4.0);
  const drainS = (extra: any[] = []) =>
    track("ex-s", [{ tick: 0, value: s3(1) }, ...extra, { tick: OUTT, value: s3(1) }, { tick: OUTT + 5 * FRAME, value: s3(0), ease: DRAIN }, { tick: D, value: s3(1) }]);
  // Video card, lifts when export finishes.
  const done = sec(2.9);
  const cardPos = track("vc-p", [
    { tick: 0, value: v3(W / 2, 170) },
    { tick: done, value: v3(W / 2, 170) },
    { tick: done + 6 * FRAME, value: v3(W / 2, 170), ease: OUT },
  ]);
  s.rect("vcard", {
    pos: cardPos,
    size: [260, 190],
    radius: 24,
    fill: C.card,
    stroke: { color: C.line, width: 2 },
    scale: track("vc-s", [
      { tick: 0, value: s3(0) },
      { tick: sec(0.1), value: s3(0) },
      { tick: sec(0.1) + 5 * FRAME, value: s3(1.05), ease: POP },
      { tick: sec(0.1) + 8 * FRAME, value: s3(1), ease: SNAP },
      { tick: OUTT, value: s3(1) },
      { tick: OUTT + 5 * FRAME, value: s3(0), ease: DRAIN },
      { tick: D, value: s3(0) },
    ]),
  });
  // A mini caption burned into the card: pill + text.
  const capPos = track("cap-p", [
    { tick: 0, value: v3(W / 2, 214) },
    { tick: done, value: v3(W / 2, 214) },
    { tick: done + 6 * FRAME, value: v3(W / 2, 214), ease: OUT },
  ]);
  const capScale = track("cap-s", [
    { tick: 0, value: s3(0) },
    { tick: sec(0.6), value: s3(0) },
    { tick: sec(0.6) + 4 * FRAME, value: s3(1.08), ease: POP },
    { tick: sec(0.6) + 7 * FRAME, value: s3(1), ease: SNAP },
    { tick: OUTT, value: s3(1) },
    { tick: OUTT + 5 * FRAME, value: s3(0), ease: DRAIN },
    { tick: D, value: s3(0) },
  ]);
  s.rect("cap", { pos: capPos, size: [136, 44], radius: 22, fill: C.pink, scale: capScale });
  s.text("capt", {
    text: "SHIP IT",
    cx: W / 2,
    cy: 214,
    size: 22,
    boxW: 130,
    opacity: track("capt-o", [
      { tick: 0, value: 0 },
      { tick: sec(0.62), value: 0 },
      { tick: sec(0.72), value: 1 },
      { tick: OUTT, value: 1 },
      { tick: OUTT + 3 * FRAME, value: 0, ease: DRAIN },
    ]),
  });
  // Progress bar
  const p0 = sec(0.9), p1 = done;
  s.rect("track", { pos: [W / 2, 320], size: [320, 12], radius: 6, fill: C.line, scale: drainS() });
  s.rect("fill", {
    pos: track("f-x", [
      { tick: 0, value: v3(160, 320) },
      { tick: p0, value: v3(160, 320) },
      { tick: p1, value: v3(320, 320), ease: LIN },
    ]),
    size: track("f-w", [
      { tick: 0, value: { width: 0.01, height: 12 } },
      { tick: p0, value: { width: 0.01, height: 12 } },
      { tick: p1, value: { width: 320, height: 12 }, ease: LIN },
      { tick: OUTT, value: { width: 320, height: 12 } },
      { tick: OUTT + 3 * FRAME, value: { width: 0.01, height: 12 }, ease: DRAIN },
    ]),
    radius: 6,
    fill: track("f-c", [
      { tick: 0, value: C.violet },
      { tick: p1, value: C.green }, // hue changes are cuts, not ramps
    ]),
    opacity: track("f-o", [{ tick: 0, value: 0 }, { tick: p0, value: 1 }]),
  });
  // MP4 chip + check
  const chipS = track("mp4-s", [
    { tick: 0, value: s3(0) },
    { tick: done, value: s3(0) },
    { tick: done + 4 * FRAME, value: s3(1.12), ease: POP },
    { tick: done + 7 * FRAME, value: s3(1), ease: SNAP },
    { tick: OUTT, value: s3(1) },
    { tick: OUTT + 5 * FRAME, value: s3(0), ease: DRAIN },
    { tick: D, value: s3(0) },
  ]);
  s.rect("mp4", { pos: [W / 2, 356], size: [120, 38], radius: 19, fill: C.green, scale: chipS });
  s.text("mp4t", {
    text: "MP4",
    cx: W / 2,
    cy: 356,
    size: 18,
    boxW: 110,
    opacity: track("mp4t-o", [
      { tick: 0, value: 0 },
      { tick: done + 4 * FRAME, value: 0 },
      { tick: done + 6 * FRAME, value: 1 },
      { tick: OUTT, value: 1 },
      { tick: OUTT + 3 * FRAME, value: 0, ease: DRAIN },
    ]),
  });
  s.write("step-export.json");
}

// ------------------------------------------------------------- templates ----
{
  const D = sec(6.0);
  const s = new Scene("templates", W, H, D);
  bg(s);
  const SZ = 76;
  // One word, three looks, hard cuts every 2 s behind a pop on the pill.
  const looks = [
    { pill: C.pink, text: C.white },
    { pill: rgb("#0D0D18", 0), text: C.yellow }, // no pill
    { pill: C.violet, text: C.white },
  ];
  const at = (i: number) => sec(0.1 + i * 2.0);
  const wordW = 3.241 * SZ + 90;
  s.rect("pill", {
    pos: [W / 2, 150],
    size: [wordW, 120],
    radius: 38,
    fill: track(
      "pill-c",
      looks.map((l, i) => ({ tick: i === 0 ? 0 : at(i), value: l.pill })),
    ),
    fillOpacity: track("pill-fo", [
      { tick: 0, value: 1 },
      { tick: at(1), value: 0 },
      { tick: at(2), value: 1 },
    ]),
    scale: track("pill-s", [
      { tick: 0, value: s3(1) },
      ...[0, 1, 2].flatMap((i) => [
        { tick: at(i), value: s3(0.92) },
        { tick: at(i) + 3 * FRAME, value: s3(1.08), ease: POP },
        { tick: at(i) + 6 * FRAME, value: s3(1), ease: SNAP },
      ]),
    ]),
  });
  s.text("word", {
    text: "VIRAL",
    cx: W / 2,
    cy: 150,
    size: SZ,
    boxW: Math.ceil(wordW),
    runs: track("word-r", [
      ...looks.map((l, i) => ({ tick: i === 0 ? 0 : at(i), value: s.textRun("VIRAL", SZ, l.text) })),
    ]),
  });
  // Template tiles with a selection ring that hops between them.
  const TW = 150, TH = 96, TY = 316, TG = 24;
  const tx = (i: number) => W / 2 + (i - 1) * (TW + TG);
  const tileFills = [C.pink, C.field, C.violet];
  looks.forEach((l, i) => {
    s.rect(`tile${i}`, {
      pos: [tx(i), TY],
      size: [TW, TH],
      radius: 22,
      fill: C.card,
      stroke: { color: C.line, width: 2 },
    });
    // Mini swatch of that template
    s.rect(`sw${i}`, {
      pos: [tx(i), TY],
      size: [i === 1 ? 70 : 84, 34],
      radius: 17,
      fill: i === 1 ? C.yellow : tileFills[i],
    });
  });
  s.rect("ring", {
    pos: track(
      "ring-p",
      [0, 1, 2].map((i) => ({ tick: i === 0 ? 0 : at(i), value: v3(tx(i), TY), ease: i === 0 ? undefined : SNAP })),
    ),
    size: [TW + 12, TH + 12],
    radius: 28,
    stroke: { color: C.white, width: 3 },
  });
  s.write("templates.json");
}
