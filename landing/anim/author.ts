// Hero caption loop for the landing page: speech waveform + word-by-word captions.
//
// Art direction (product surface, one verb: "snap" — a highlight snaps from
// word to word as the speech lands).
//   Nouns: waveform, word, highlight pill, phrase.
//   Geometry: pills and rounded bars only.
//   Palette (brand): field #0D0D18, violet #6C5CE7, pink #a21caf, white.
//   Words: the product's own sample captions, nothing else.
//
// Montserrat ExtraBold advance widths (em): BHAI 2.700, YEH 2.171,
// PRODUCT 5.300, IS 0.986, ABSOLUTE 5.751, FIRE 2.393. Cap height 0.70 em.
//
// Run: npx tsx anim/author.ts   → public/hero-captions.json
// Font: public/fonts/Montserrat-ExtraBold.subset.ttf (ASCII subset, loaded by the page).

import { mkdirSync, writeFileSync } from "node:fs";
import {
  ANIMATION_DOCUMENT_VERSION,
  assertValidAnimationDocument,
  constant,
  withComputedRevision,
  type Animatable,
  type AnimationDocument,
  type Color,
  type CubicBezier,
  type SceneNode,
  type Transform25D,
} from "@clayzo/animation/authoring";

// ---- Time: 60 fps on a 240 tick base → 4 ticks per frame -----------------
const TPS = 240;
const FRAME = 4;
const sec = (s: number) => Math.round((s * TPS) / FRAME) * FRAME;
const DURATION = sec(4.8);

// ---- Canvas --------------------------------------------------------------
const W = 1280;
const H = 640;

const rgb = (hex: string, a = 1): Color => {
  const n = parseInt(hex.slice(1), 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255, a };
};
const FIELD = rgb("#0D0D18");
const VIOLET = rgb("#6C5CE7");
const PINK = rgb("#a21caf");
const WHITE = rgb("#FFFFFF");

// ---- Easings (motion-recipes.md) -----------------------------------------
const OUT: CubicBezier = { x1: 0.2, y1: 0.45, x2: 0.45, y2: 1 };
const SETTLE: CubicBezier = { x1: 0.25, y1: 0.5, x2: 0.45, y2: 1 };
const POP: CubicBezier = { x1: 0.1, y1: 0.9, x2: 0.3, y2: 1 };
const SNAP: CubicBezier = { x1: 0.45, y1: 0, x2: 0.55, y2: 1 };
const DRAIN: CubicBezier = { x1: 0.5, y1: 0, x2: 0.7, y2: 0.7 };

// ---- Track helpers -------------------------------------------------------
type Key<T> = { tick: number; value: T; ease?: CubicBezier };
let kfCounter = 0;
/** Keyframes leave toward the next key with the *next* key's `ease`. */
function track<T>(prefix: string, keys: Key<T>[]): Animatable<T> {
  const sorted = [...keys].sort((a, b) => a.tick - b.tick);
  return {
    kind: "keyframed",
    keyframes: sorted.map((k, i) => {
      const next = sorted[i + 1];
      const id = `${prefix}-k${i}-${kfCounter++}`;
      if (!next) return { id, tick: k.tick, value: k.value, interpolation: "hold" as const };
      return next.ease
        ? { id, tick: k.tick, value: k.value, interpolation: "bezier" as const, easing: next.ease }
        : { id, tick: k.tick, value: k.value, interpolation: "hold" as const };
    }),
  };
}

const transform = (
  x: number,
  y: number,
  opts: {
    anchor?: [number, number];
    scale?: Animatable<{ x: number; y: number; z: number }>;
    position?: Animatable<{ x: number; y: number; z: number }>;
  } = {},
): Transform25D => ({
  position: opts.position ?? constant({ x, y, z: 0 }),
  anchor: constant({ x: opts.anchor?.[0] ?? 0, y: opts.anchor?.[1] ?? 0, z: 0 }),
  scale: opts.scale ?? constant({ x: 1, y: 1, z: 1 }),
  rotation: constant({ x: 0, y: 0, z: 0 }),
  skew: constant({ x: 0, y: 0 }),
});

const base = (id: string) => ({
  id,
  name: id,
  visible: true,
  inTick: 0,
  outTick: DURATION,
  blendMode: "normal" as const,
});

const nodes: Record<string, SceneNode> = {};
const root: string[] = [];
const add = (n: SceneNode, draw = true) => {
  nodes[n.id] = n;
  if (draw) root.push(n.id);
};

// ---- Background ----------------------------------------------------------
add({
  ...base("bg"),
  type: "rect",
  opacity: constant(1),
  transform: transform(W / 2, H / 2, { anchor: [0, 0] }),
  size: constant({ width: W, height: H }),
  cornerRadius: constant(0),
  style: { fill: { color: constant(FIELD), opacity: constant(1) } },
} as SceneNode);
// rect draws centred on position, so recentre explicitly.
(nodes.bg as any).transform = transform(W / 2, H / 2);

// ---- Words ---------------------------------------------------------------
const SIZE = 64;
const GAP = 0.5 * SIZE;
const LINE_H = 76;
const BASELINE_FROM_TOP = LINE_H; // verticalAlign top: baseline ~ lineHeight below the box top
const CAP = 0.7 * SIZE;
const LINE_CY = 508; // canvas y of the cap-height centre of the caption line
const PILL_H = 88;
const PILL_PAD = 40;

type Word = { text: string; em: number };
type Phrase = { words: Word[]; inAt: number; acts: number[]; outAt: number };

const phrases: Phrase[] = [
  {
    words: [
      { text: "BHAI", em: 2.7 },
      { text: "YEH", em: 2.171 },
      { text: "PRODUCT", em: 5.3 },
    ],
    inAt: sec(0.2),
    acts: [sec(0.5), sec(1.1), sec(1.7)],
    outAt: sec(2.3),
  },
  {
    words: [
      { text: "IS", em: 0.986 },
      { text: "ABSOLUTE", em: 5.751 },
      { text: "FIRE", em: 2.393 },
    ],
    inAt: sec(2.5),
    acts: [sec(2.8), sec(3.4), sec(4.0)],
    outAt: sec(4.55),
  },
];

const actives: { tick: number; end: number; cx: number; w: number }[] = [];

phrases.forEach((p, pi) => {
  const widths = p.words.map((w) => w.em * SIZE);
  const total = widths.reduce((a, b) => a + b, 0) + GAP * (p.words.length - 1);
  let x = (W - total) / 2;
  const centers = widths.map((w) => {
    const c = x + w / 2;
    x += w + GAP;
    return c;
  });

  p.words.forEach((word, wi) => {
    const id = `w${pi}-${wi}`;
    const boxW = Math.ceil(widths[wi] + 40);
    const actAt = p.acts[wi];
    const releaseAt = wi < p.words.length - 1 ? p.acts[wi + 1] : p.outAt;
    const inAt = p.inAt + wi * 3 * FRAME; // 3-frame stagger
    actives.push({ tick: actAt, end: releaseAt, cx: centers[wi], w: widths[wi] + PILL_PAD });

    // Crisp text: no scaling and no partial node opacity while a word is
    // readable (both resample glyphs). The pill carries the emphasis; dim vs
    // lit is a hard colour cut on the activation tick.
    const opacity = track(`${id}-op`, [
      { tick: 0, value: 0 },
      { tick: inAt, value: 0 },
      { tick: inAt + 6 * FRAME, value: 1, ease: SETTLE },
      { tick: p.outAt, value: 1 },
      { tick: p.outAt + 4 * FRAME, value: 0, ease: DRAIN },
      { tick: DURATION, value: 0 },
    ]);
    const run = (color: Color) => [
      { text: word.text, fontAssetId: "montserrat-xb", fontSize: SIZE, fontWeight: 800,
        letterSpacing: 0, lineHeight: LINE_H, color },
    ];
    const DIM = { ...WHITE, a: 0.45 };
    const runs = track(`${id}-runs`, [
      { tick: 0, value: run(DIM) },
      { tick: actAt, value: run(WHITE) },
      { tick: DURATION, value: run(DIM) },
    ]);

    add({
      ...base(id),
      type: "text",
      opacity,
      transform: transform(centers[wi], LINE_CY, {
        anchor: [boxW / 2, BASELINE_FROM_TOP - CAP / 2],
      }),
      runs,
      box: { width: boxW, height: LINE_H },
      wrap: "none",
      align: "center",
      verticalAlign: "top",
    } as SceneNode);
  });
});

// ---- Highlight pill (one object that snaps word to word) ------------------
{
  const posKeys: Key<{ x: number; y: number; z: number }>[] = [];
  const sizeKeys: Key<{ width: number; height: number }>[] = [];
  const rest = { x: actives[0].cx, y: LINE_CY, z: 0 };
  posKeys.push({ tick: 0, value: rest });
  sizeKeys.push({ tick: 0, value: { width: 0, height: PILL_H } });

  actives.forEach((a, i) => {
    const prev = actives[i - 1];
    const continues = prev && prev.end === a.tick;
    if (continues) {
      // slide from the previous word; snap ease, 5 frames
      posKeys.push({ tick: a.tick - FRAME, value: { x: prev.cx, y: LINE_CY, z: 0 } });
      posKeys.push({ tick: a.tick + 4 * FRAME, value: { x: a.cx, y: LINE_CY, z: 0 }, ease: SNAP });
      sizeKeys.push({ tick: a.tick - FRAME, value: { width: prev.w, height: PILL_H } });
      sizeKeys.push({ tick: a.tick + 4 * FRAME, value: { width: a.w, height: PILL_H }, ease: SNAP });
    } else {
      // appear in place: width 0 → full with a single overshoot (pop)
      posKeys.push({ tick: a.tick - FRAME, value: { x: a.cx, y: LINE_CY, z: 0 } });
      sizeKeys.push({ tick: a.tick - FRAME, value: { width: 0, height: PILL_H } });
      sizeKeys.push({ tick: a.tick + 3 * FRAME, value: { width: a.w * 1.06, height: PILL_H }, ease: POP });
      sizeKeys.push({ tick: a.tick + 6 * FRAME, value: { width: a.w, height: PILL_H }, ease: SNAP });
    }
    const next = actives[i + 1];
    if (!next || next.tick !== a.end) {
      // phrase out: drain width to zero
      sizeKeys.push({ tick: a.end, value: { width: a.w, height: PILL_H } });
      sizeKeys.push({ tick: a.end + 5 * FRAME, value: { width: 0, height: PILL_H }, ease: DRAIN });
    }
  });
  posKeys.push({ tick: DURATION, value: posKeys[posKeys.length - 1].value });
  sizeKeys.push({ tick: DURATION, value: { width: 0, height: PILL_H } });

  // Insert the pill below the words: unshift after bg.
  nodes.pill = {
    ...base("pill"),
    type: "rect",
    opacity: constant(1),
    transform: transform(0, 0, { position: track("pill-pos", dedupe(posKeys)) }),
    size: track("pill-size", dedupe(sizeKeys)),
    cornerRadius: constant(PILL_H / 2.6),
    style: {
      fill: {
        color: constant(PINK),
        opacity: track(
          "pill-vis",
          dedupe([
            { tick: 0, value: 0 },
            ...actives.flatMap((a, i) => {
              const prev = actives[i - 1];
              const next = actives[i + 1];
              const out: Key<number>[] = [];
              if (!prev || prev.end !== a.tick) out.push({ tick: a.tick - FRAME, value: 1 });
              if (!next || next.tick !== a.end) out.push({ tick: a.end + 5 * FRAME, value: 0 });
              return out;
            }),
          ]),
        ),
      },
    },
  } as SceneNode;
  root.splice(1, 0, "pill");
}

/** Remove same-tick duplicates (keep the last) so keyframes stay strictly ordered. */
function dedupe<T>(keys: Key<T>[]): Key<T>[] {
  const byTick = new Map<number, Key<T>>();
  for (const k of keys) byTick.set(k.tick, k);
  return [...byTick.values()].sort((a, b) => a.tick - b.tick);
}

// ---- Waveform: the speech the captions are tracking ------------------------
{
  const BARS = 33;
  const PITCH = 32;
  const BAR_W = 16;
  const BAR_H = 220; // full height at scale.y = 1
  const CY = 232;
  const x0 = W / 2 - ((BARS - 1) * PITCH) / 2;

  // Loudness envelope over time: louder while a word is active.
  const loud = (tick: number) => {
    let v = 0.16;
    for (const a of actives) {
      if (tick >= a.tick && tick < a.end - 6 * FRAME) v = Math.max(v, 0.85);
      else if (tick >= a.tick - 4 * FRAME && tick < a.end) v = Math.max(v, 0.45);
    }
    return v;
  };
  // Deterministic pseudo-random in [0,1).
  const rnd = (i: number, j: number) => {
    const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

  const STEP = 6 * FRAME; // a new target every 6 frames
  const steps = Math.floor(DURATION / STEP);

  for (let i = 0; i < BARS; i++) {
    const d = (i - (BARS - 1) / 2) / ((BARS - 1) / 2); // -1..1
    const bell = Math.pow(1 - Math.abs(d), 0.9) * 0.8 + 0.2;
    const keys: Key<{ width: number; height: number }>[] = [];
    for (let s = 0; s <= steps; s++) {
      const tick = s * STEP;
      const last = s === steps;
      const idx = last ? 0 : s; // seam: final key equals the first
      const lv = loud(idx * STEP);
      const h = Math.max(0.07, Math.min(1, bell * lv * (0.35 + 0.65 * rnd(i, idx))));
      keys.push({ tick: Math.min(tick, DURATION), value: { width: BAR_W, height: Math.round(h * BAR_H) }, ease: s === 0 ? undefined : SETTLE });
    }
    const id = `bar${i}`;
    add({
      ...base(id),
      type: "rect",
      opacity: constant(1),
      transform: transform(x0 + i * PITCH, CY),
      size: track(`${id}-size`, dedupe(keys)),
      cornerRadius: constant(BAR_W / 2),
      style: { fill: { color: constant(i % 2 === 0 ? VIOLET : rgb("#8B5CF6")), opacity: constant(0.95) } },
    } as SceneNode);
  }
}

// ---- Assemble ------------------------------------------------------------
const document: AnimationDocument = withComputedRevision({
  version: ANIMATION_DOCUMENT_VERSION,
  id: "hero-captions",
  revision: "",
  name: "Hero captions",
  canvas: { width: W, height: H, pixelAspectRatio: 1, backgroundColor: FIELD },
  timing: {
    ticksPerSecond: TPS,
    frameRate: { numerator: 60, denominator: 1 },
    durationTicks: DURATION,
    displayStartTick: 0,
  },
  assets: {
    "montserrat-xb": {
      id: "montserrat-xb",
      type: "font",
      uri: "fonts/Montserrat-ExtraBold.subset.ttf",
      family: "Montserrat",
      style: "normal",
      weight: 800,
    },
  },
  compositions: {
    main: { id: "main", name: "Main", width: W, height: H, durationTicks: DURATION, nodes, rootNodeIds: root },
  },
  rootCompositionId: "main",
  components: {},
  markers: [],
  capabilities: { required: [], optional: [], unsupportedPolicy: "warn" },
} as AnimationDocument);

assertValidAnimationDocument(document);
mkdirSync(new URL("../public/", import.meta.url), { recursive: true });
writeFileSync(new URL("../public/hero-captions.json", import.meta.url), JSON.stringify(document));
console.log("wrote public/hero-captions.json", { nodes: Object.keys(nodes).length, ticks: DURATION });
