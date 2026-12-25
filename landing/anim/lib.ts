// Shared helpers for the landing-page Clayzo scenes (60 fps on a 240 tick base).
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

export { constant };
export type { Animatable, Color, SceneNode };

export const TPS = 240;
export const FRAME = 4;
export const sec = (s: number) => Math.round((s * TPS) / FRAME) * FRAME;

export const rgb = (hex: string, a = 1): Color => {
  const n = parseInt(hex.slice(1), 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255, a };
};
export const C = {
  field: rgb("#0D0D18"),
  card: rgb("#171726"),
  line: rgb("#3B3B5A"),
  violet: rgb("#6C5CE7"),
  violet2: rgb("#8B5CF6"),
  pink: rgb("#a21caf"),
  green: rgb("#22C55E"),
  yellow: rgb("#FACC15"),
  white: rgb("#FFFFFF"),
  muted: rgb("#A1A1BF"),
};

// Easings from motion-recipes.md
export const OUT: CubicBezier = { x1: 0.2, y1: 0.45, x2: 0.45, y2: 1 };
export const SETTLE: CubicBezier = { x1: 0.25, y1: 0.5, x2: 0.45, y2: 1 };
export const POP: CubicBezier = { x1: 0.1, y1: 0.9, x2: 0.3, y2: 1 };
export const SNAP: CubicBezier = { x1: 0.45, y1: 0, x2: 0.55, y2: 1 };
export const DRAIN: CubicBezier = { x1: 0.5, y1: 0, x2: 0.7, y2: 0.7 };
export const LIN: CubicBezier = { x1: 0, y1: 0, x2: 1, y2: 1 };

export type Key<T> = { tick: number; value: T; ease?: CubicBezier };
let kf = 0;
/** A key's `ease` shapes the segment that *arrives* at it; no ease = hold-cut. */
export function track<T>(prefix: string, keys: Key<T>[]): Animatable<T> {
  const byTick = new Map<number, Key<T>>();
  for (const k of keys) byTick.set(k.tick, k);
  const sorted = [...byTick.values()].sort((a, b) => a.tick - b.tick);
  return {
    kind: "keyframed",
    keyframes: sorted.map((k, i) => {
      const next = sorted[i + 1];
      const id = `${prefix}-${i}-${kf++}`;
      if (!next) return { id, tick: k.tick, value: k.value, interpolation: "hold" as const };
      return next.ease
        ? { id, tick: k.tick, value: k.value, interpolation: "bezier" as const, easing: next.ease }
        : { id, tick: k.tick, value: k.value, interpolation: "hold" as const };
    }),
  };
}

export const v3 = (x: number, y: number, z = 0) => ({ x, y, z });
export const s3 = (v: number) => ({ x: v, y: v, z: 1 });

export class Scene {
  nodes: Record<string, SceneNode> = {};
  root: string[] = [];
  constructor(
    public id: string,
    public w: number,
    public h: number,
    public duration: number,
  ) {}

  private common(id: string) {
    return { id, name: id, visible: true, inTick: 0, outTick: this.duration, blendMode: "normal" as const };
  }
  private xf(
    pos: Animatable<{ x: number; y: number; z: number }>,
    scale?: Animatable<{ x: number; y: number; z: number }>,
    anchor: [number, number] = [0, 0],
    rotation?: Animatable<{ x: number; y: number; z: number }>,
  ): Transform25D {
    return {
      position: pos,
      anchor: constant({ x: anchor[0], y: anchor[1], z: 0 }),
      scale: scale ?? constant(s3(1)),
      rotation: rotation ?? constant(v3(0, 0, 0)),
      skew: constant({ x: 0, y: 0 }),
    };
  }
  private put(n: SceneNode) {
    this.nodes[n.id] = n;
    this.root.push(n.id);
  }

  /** Rounded rect, drawn centred on `pos`. Fill/size/pos/scale can all be tracks. */
  rect(
    id: string,
    o: {
      pos: Animatable<{ x: number; y: number; z: number }> | [number, number];
      size: Animatable<{ width: number; height: number }> | [number, number];
      radius?: number;
      fill?: Animatable<Color> | Color;
      fillOpacity?: Animatable<number>;
      stroke?: { color: Color; width: number; opacity?: Animatable<number> };
      scale?: Animatable<{ x: number; y: number; z: number }>;
      opacity?: Animatable<number>;
    },
  ) {
    const asAnim = <T>(v: any): Animatable<T> => (v && v.kind ? v : constant(v));
    const pos = Array.isArray(o.pos) ? constant(v3(o.pos[0], o.pos[1])) : o.pos;
    const size = Array.isArray(o.size) ? constant({ width: o.size[0], height: o.size[1] }) : o.size;
    const fill = o.fill
      ? { fill: { color: asAnim<Color>(o.fill), opacity: o.fillOpacity ?? constant(1) } }
      : {};
    const stroke = o.stroke
      ? {
          stroke: {
            color: constant(o.stroke.color),
            opacity: o.stroke.opacity ?? constant(1),
            width: constant(o.stroke.width),
            lineCap: "round",
            lineJoin: "round",
            miterLimit: 4,
          },
        }
      : {};
    this.put({
      ...this.common(id),
      type: "rect",
      opacity: o.opacity ?? constant(1),
      transform: this.xf(pos, o.scale),
      size,
      cornerRadius: constant(o.radius ?? 0),
      style: { ...fill, ...stroke },
    } as SceneNode);
  }

  ellipse(
    id: string,
    o: {
      pos: Animatable<{ x: number; y: number; z: number }> | [number, number];
      size: [number, number];
      fill: Color;
      scale?: Animatable<{ x: number; y: number; z: number }>;
    },
  ) {
    const pos = Array.isArray(o.pos) ? constant(v3(o.pos[0], o.pos[1])) : o.pos;
    this.put({
      ...this.common(id),
      type: "ellipse",
      opacity: constant(1),
      transform: this.xf(pos, o.scale),
      size: constant({ width: o.size[0], height: o.size[1] }),
      style: { fill: { color: constant(o.fill), opacity: constant(1) } },
    } as SceneNode);
  }

  /** Open polyline stroked with round caps; `trim` 0→1 draws it on. Points are node-local. */
  line(
    id: string,
    o: {
      pos: [number, number] | Animatable<{ x: number; y: number; z: number }>;
      points: [number, number][];
      color: Color;
      width: number;
      trim?: Animatable<number>;
      scale?: Animatable<{ x: number; y: number; z: number }>;
      anchor?: [number, number];
    },
  ) {
    this.put({
      ...this.common(id),
      type: "path",
      opacity: constant(1),
      transform: this.xf(Array.isArray(o.pos) ? constant(v3(o.pos[0], o.pos[1])) : o.pos, o.scale, o.anchor),
      path: constant({
        contours: [
          {
            closed: false,
            vertices: o.points.map(([x, y]) => ({
              point: { x, y },
              inTangent: { x: 0, y: 0 },
              outTangent: { x: 0, y: 0 },
            })),
          },
        ],
      }),
      style: {
        stroke: {
          color: constant(o.color),
          opacity: constant(1),
          width: constant(o.width),
          lineCap: "round",
          lineJoin: "round",
          miterLimit: 4,
        },
      },
      operators: o.trim
        ? [{ id: `${id}-trim`, type: "trim", start: constant(0), end: o.trim, offset: constant(0) }]
        : undefined,
    } as unknown as SceneNode);
  }

  /** One line of text, cap-height centred on (cx, cy). Scale only shape-less labels sparingly: scaling resamples glyphs. */
  text(
    id: string,
    o: {
      text: string;
      cx: number;
      cy: number;
      size: number;
      color?: Color;
      runs?: Animatable<any>;
      opacity?: Animatable<number>;
      boxW?: number;
    },
  ) {
    const lh = Math.round(o.size * 1.2);
    const boxW = o.boxW ?? Math.ceil(o.text.length * o.size * 0.95 + 40);
    const run = (color: Color) => [
      {
        text: o.text,
        fontAssetId: "montserrat-xb",
        fontSize: o.size,
        fontWeight: 800,
        letterSpacing: 0,
        lineHeight: lh,
        color,
      },
    ];
    this.put({
      ...this.common(id),
      type: "text",
      opacity: o.opacity ?? constant(1),
      transform: this.xf(constant(v3(o.cx, o.cy)), undefined, [boxW / 2, lh - (0.7 * o.size) / 2]),
      runs: o.runs ?? constant(run(o.color ?? C.white)),
      box: { width: boxW, height: lh },
      wrap: "none",
      align: "center",
      verticalAlign: "top",
    } as SceneNode);
  }
  textRun(text: string, size: number, color: Color) {
    return [
      {
        text,
        fontAssetId: "montserrat-xb",
        fontSize: size,
        fontWeight: 800,
        letterSpacing: 0,
        lineHeight: Math.round(size * 1.2),
        color,
      },
    ];
  }

  write(file: string) {
    const doc: AnimationDocument = withComputedRevision({
      version: ANIMATION_DOCUMENT_VERSION,
      id: this.id,
      revision: "",
      name: this.id,
      canvas: { width: this.w, height: this.h, pixelAspectRatio: 1, backgroundColor: C.field },
      timing: {
        ticksPerSecond: TPS,
        frameRate: { numerator: 60, denominator: 1 },
        durationTicks: this.duration,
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
        main: {
          id: "main",
          name: "Main",
          width: this.w,
          height: this.h,
          durationTicks: this.duration,
          nodes: this.nodes,
          rootNodeIds: this.root,
        },
      },
      rootCompositionId: "main",
      components: {},
      markers: [],
      capabilities: { required: [], optional: [], unsupportedPolicy: "warn" },
    } as AnimationDocument);
    assertValidAnimationDocument(doc);
    mkdirSync(new URL("../public/anim/", import.meta.url), { recursive: true });
    writeFileSync(new URL(`../public/anim/${file}`, import.meta.url), JSON.stringify(doc));
    console.log("wrote public/anim/" + file, Object.keys(this.nodes).length, "nodes");
  }
}
