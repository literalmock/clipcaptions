import { fontString } from './fonts.js';
import { Measurer, layoutStack, layoutHero } from './layout.js';
import { resolveStyle, exitTail } from './style.js';
import { visibleCaptionsAt, activeWordIndexAt } from './timing.js';
import { transformAt, activeEffectAt, combine, IDENTITY } from './animation.js';
import { ease } from './easing.js';
import { wordsOf } from './words.js';
import { shownEffects } from './keywords.js';
import { clamp, lerp } from './units.js';

function parseColor(color) {
  if (!color) return { r: 255, g: 255, b: 255, a: 1 };
  if (color[0] === '#') {
    let h = color.slice(1);
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
  }
  const m = color.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] !== undefined ? +m[4] : 1 };
  return { r: 255, g: 255, b: 255, a: 1 };
}

function mixColor(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const A = parseColor(a), B = parseColor(b);
  return `rgba(${Math.round(lerp(A.r, B.r, t))},${Math.round(lerp(A.g, B.g, t))},${Math.round(lerp(A.b, B.b, t))},${lerp(A.a, B.a, t).toFixed(3)})`;
}

function withAlpha(color, alpha) {
  const c = parseColor(color);
  return `rgba(${c.r},${c.g},${c.b},${(c.a * alpha).toFixed(3)})`;
}

const BLUR_DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7071, 0.7071], [-0.7071, -0.7071], [0.7071, -0.7071], [-0.7071, 0.7071]];
const BLUR_TAPS = [0.33, 0.66, 1].flatMap((r) => BLUR_DIRECTIONS.map(([x, y]) => [x * r, y * r]));
// 25 copies at this alpha cover 1 - 0.88^25 = 96% where they all overlap.
const BLUR_TAP_ALPHA = 0.12;
// Extrusion: how many depth layers at most, and how far toward black the side
// is when the style names no colour.
const EXTRUSION_MAX_LAYERS = 24;
const EXTRUSION_SHADE = 0.55;

// Shadow-only passes clip to the word and its shadow, draw the word just below
// that clip and offset the shadow back up, so only the shadow lands. The word
// must stay close: cairo 1.16 (node-canvas on Linux) drops glyphs more than
// about ten font sizes outside the clip, and their shadows with them.
// This is the room, in font sizes, for a word's glyphs and their motion.
const SHADOW_ONLY_ROOM = 1.5;

function applyShadow(ctx, shadow, viewport) {
  ctx.shadowColor = shadow.color;
  ctx.shadowBlur = shadow.blur * viewport.scale;
  ctx.shadowOffsetX = shadow.x * viewport.scale;
  ctx.shadowOffsetY = shadow.y * viewport.scale;
}

/**
 * Runs `draw` under a style's shadow. A single shadow is set on the context
 * and cast by the shape as it is drawn. A list is drawn in order, one pass per
 * shadow that paints only the shadow, then the shape once on top, so a
 * translucent word isn't painted over itself once per shadow.
 */
function drawShadowed(ctx, shadow, viewport, w, draw) {
  if (!shadow) { draw(); return; }
  if (!Array.isArray(shadow)) { applyShadow(ctx, shadow, viewport); draw(); return; }
  castShadows(ctx, shadow, viewport, w, draw);
  draw();
}

/** Paints only the shadows word `w`, painted by `draw`, casts: one pass per shadow, in order. */
function castShadows(ctx, shadows, viewport, w, draw) {
  const m = ctx.getTransform();
  const scale = Math.max(Math.hypot(m.a, m.b), 1e-6);
  const room = w.fontSize * SHADOW_ONLY_ROOM;
  for (const s of shadows) {
    // Shadow blur and offset ignore the transform, so bring them into its units.
    const reach = room + ((Math.max(Math.abs(s.x), Math.abs(s.y)) + s.blur * 2) * viewport.scale) / scale;
    // Whole device pixels, so the shadow lands exactly where the word would.
    const far = Math.ceil((reach + room) * scale) / scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(w.x - reach, w.y - reach, w.w + reach * 2, reach * 2);
    ctx.clip();
    ctx.translate(0, far);
    applyShadow(ctx, s, viewport);
    ctx.shadowOffsetX -= m.c * far;
    ctx.shadowOffsetY -= m.d * far;
    draw();
    ctx.restore();
  }
}

/** The gradient fill for a word in its base colour: top colour to bottom colour across its line. */
function wordGradient(ctx, w, gradient) {
  const g = ctx.createLinearGradient(0, w.y - w.fontSize / 2, 0, w.y + w.fontSize / 2);
  g.addColorStop(0, gradient.top);
  g.addColorStop(1, gradient.bottom);
  return g;
}

/** How far, in cu, the extrusion reaches out behind a word of `fontSize`. */
function extrusionOffset(style, fontSize) {
  const ex = style.extrusion;
  if (!ex) return null;
  const depth = ex.depth * (fontSize / style.font.size);
  const angle = (ex.angle * Math.PI) / 180;
  return { depth, dx: Math.cos(angle) * depth, dy: Math.sin(angle) * depth };
}

/** The colour an extrusion's side is drawn in behind a word of `wordColor`. */
export function extrusionColor(style, wordColor) {
  return style.extrusion?.color || mixColor(wordColor || style.color, '#000000', EXTRUSION_SHADE);
}

// Each ghost block ahead of a typewriter cursor is this much fainter.
const CURSOR_GHOST_FADE = 0.45;
// Opacity a typewriter letter starts at when the word sets typeFade.
const TYPE_FADE_FROM = 0.35;

// With automatic keywords on, a caption's keywords are drawn as emphasised
// words, coloured in turn from the style's keyword colours by their slot.
// Only captions with real words take part (a caption from plain text has no
// words for the creator to pick or unpick). Cached per words array.
const keywordCache = new WeakMap();
function withKeywords(caption, words, style) {
  const kw = style.keywords;
  if (!kw?.auto || !Array.isArray(caption.words) || !caption.words.length) return words;
  const cached = keywordCache.get(words);
  if (cached?.kw === kw) return cached.out;
  const shown = shownEffects(words);
  const out = words.map((w, i) => {
    const { effect, slot } = shown[i];
    if (!effect) return w;
    const color = kw.colors.length ? kw.colors[slot % kw.colors.length] : null;
    return { ...w, effect, keywordColor: color };
  });
  keywordCache.set(words, { kw, out });
  return out;
}

// word.pace (0 off): typing runs at one steady pace across the caption and
// finishes after this fraction of it, instead of inside each word's spoken
// time. Short words were typed in bursts too fast to follow, and the line only
// finished as the next caption replaced it. Retimes the words for drawing only.
const pacedCache = new WeakMap();
function pacedWords(caption, words, style) {
  const pace = style.animation.word.pace;
  if (!(pace > 0) || !words.length) return words;
  const cached = pacedCache.get(caption);
  if (cached && cached.words === words && cached.pace === pace) return cached.out;
  const span = Math.max(caption.end - caption.start, 0.05) * pace;
  const lens = words.map((w) => Math.max(1, Array.from(String(w.word ?? w.text ?? '')).length));
  const total = lens.reduce((a, b) => a + b, 0);
  let typed = 0;
  const out = words.map((w, i) => {
    const start = caption.start + (span * typed) / total;
    typed += lens[i];
    return { ...w, start, end: caption.start + (span * typed) / total };
  });
  pacedCache.set(caption, { words, pace, out });
  return out;
}

// layout.previousLine (0 off): the caption before stays on screen, settled and
// dimmed to this opacity, one line above the one being spoken, so every line
// gets a second caption's worth of reading time. Not shown after a pause.
const PREVIOUS_MAX_GAP = 1.2;
const PREVIOUS_SLIDE = 0.18;
const settledCache = new WeakMap();
function settledStyle(style) {
  let out = settledCache.get(style);
  if (!out) {
    const a = style.animation;
    out = {
      ...style,
      animation: { ...a, line: { ...a.line, in: 'none', out: 'none' }, word: { ...a.word, in: 'none', cursor: null, trail: null }, active: { ...(a.active || {}), effect: 'none' } },
    };
    settledCache.set(style, out);
  }
  return out;
}

// Layout places the text box inside the frame, but outlines, extrusion, glow
// and a growing highlight paint past it. Moves the whole caption so what is
// painted stays inside the frame too (centred when it is larger than the frame).
const FRAME_INSET = 0.01;
function keepInFrame(layout, painted, viewport) {
  if (!painted || !layout.words.length) return layout;
  const shift = (lo, size, limit) => {
    const m = limit * FRAME_INSET;
    if (size > limit - 2 * m) return (limit - size) / 2 - lo;
    if (lo < m) return m - lo;
    if (lo + size > limit - m) return limit - m - (lo + size);
    return 0;
  };
  const dx = shift(painted.x, painted.w, viewport.refWidth);
  const dy = shift(painted.y, painted.h, viewport.refHeight);
  if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return layout;
  const move = (o) => ({ ...o, x: o.x + dx, y: o.y + dy });
  const lines = layout.lines.map((l) => ({ ...move(l), words: l.words.map(move) }));
  return {
    ...layout,
    box: move(layout.box),
    anchor: layout.anchor && move(layout.anchor),
    lines,
    words: lines.flatMap((l) => l.words),
  };
}

export class CaptionRenderer {
  constructor() {
    this.measurer = null;
    this.layoutCache = new WeakMap();
  }

  // Fonts finishing loading (browser) changes every measurement.
  invalidate() {
    this.measurer?.clear();
    this.layoutCache = new WeakMap();
  }

  layoutFor(ctx, caption, style, viewport, revealed) {
    let byStyle = this.layoutCache.get(caption);
    if (!byStyle) { byStyle = new WeakMap(); this.layoutCache.set(caption, byStyle); }
    let byKey = byStyle.get(style);
    if (!byKey) { byKey = new Map(); byStyle.set(style, byKey); }
    const key = `${viewport.width}x${viewport.height}|${style.layout.mode === 'hero' ? revealed : 0}`;
    let layout = byKey.get(key);
    if (!layout) {
      layout = style.layout.mode === 'hero'
        ? layoutHero(this.measurer, caption, style, viewport, revealed)
        : layoutStack(this.measurer, caption, style, viewport);
      layout = keepInFrame(layout, this.paintedBox(layout, style), viewport);
      byKey.set(key, layout);
    }
    return layout;
  }

  // Draws every caption visible at video time `t`. Returns device-pixel bounds
  // per drawn caption so the editor can place drag handles.
  renderFrame(ctx, scene, t, viewport) {
    if (!this.measurer || this.measurer.ctx !== ctx) this.measurer = new Measurer(ctx);
    const captions = scene.captions || [];
    if (!captions.length) return [];
    const globalStyle = resolveStyle(scene.style);
    const tail = exitTail(globalStyle);
    const visible = visibleCaptionsAt(captions, t, tail);
    if (!visible.length) return [];

    const bounds = [];
    ctx.save();
    ctx.scale(viewport.scale, viewport.scale);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    for (const { caption, end } of visible) {
      const style = caption.style ? resolveStyle(scene.style, caption.style) : globalStyle;
      let b = this.drawCaption(ctx, caption, style, t, viewport, end);
      // The dimmed previous line is part of what this caption paints, so the
      // handles (and the worker's overlay band) cover it too.
      const prevBox = b && style.layout.previousLine > 0 ? this.drawPreviousLine(ctx, scene, captions, caption, style, b, t, viewport) : null;
      if (prevBox) b = unionBox(b, prevBox);
      if (b) bounds.push({ id: caption.id, x: b.x * viewport.scale, y: b.y * viewport.scale, w: b.w * viewport.scale, h: b.h * viewport.scale });
    }
    ctx.restore();
    return bounds;
  }

  /** The caption before `caption`, settled and dimmed, just above `box`. */
  drawPreviousLine(ctx, scene, captions, caption, style, box, t, viewport) {
    const k = captions.indexOf(caption);
    const prev = k > 0 ? captions[k - 1] : null;
    if (!prev || caption.start - prev.end > PREVIOUS_MAX_GAP) return null;
    const prevStyle = settledStyle(prev.style ? resolveStyle(scene.style, prev.style) : style);
    const layout = this.layoutFor(ctx, prev, prevStyle, viewport, wordsOf(prev).length);
    const painted = this.paintedBox(layout, prevStyle);
    if (!painted) return null;
    const gap = layout.lineHeight * 0.12;
    const dy = box.y - gap - (painted.y + painted.h);
    if (painted.y + dy < viewport.refHeight * 0.01) return null; // no room above
    // It slides up out of the way as the new line starts typing.
    const k01 = clamp((t - caption.start) / PREVIOUS_SLIDE, 0, 1);
    const slide = 1 - Math.pow(1 - k01, 3);
    ctx.save();
    ctx.globalAlpha *= style.layout.previousLine * slide;
    ctx.translate(0, dy * slide);
    this.drawCaption(ctx, prev, prevStyle, prev.end, viewport, prev.end + 1);
    ctx.restore();
    return { ...painted, y: painted.y + dy * slide };
  }

  /**
   * The layout box covers the glyphs. The highlight paints a padded panel
   * behind the word it is on and draws that word scaled up, and either can be
   * the word at the end of a line — so the painted caption reaches outside its
   * layout box. Callers that frame or crop the captions (the editor's handles,
   * the worker's overlay band) need that reach, or they cut through a highlight.
   *
   * Measured for every word at the style's full highlight scale rather than for
   * whichever word is lit right now: the box a caption occupies then holds
   * still while it is spoken, instead of breathing word by word.
   */
  paintedBox(layout, style) {
    const box = layout.box;
    if (!box || !layout.words.length) return box;
    const h = style.highlight || {};
    const lit = h.mode && h.mode !== 'none';
    const bg = lit ? h.active?.background : null;
    const px = bg ? (bg.padding?.x ?? 12) : 0;
    const py = bg ? (bg.padding?.y ?? 6) : 0;
    const look = Math.max(
      1,
      lit ? (h.active?.scale || 1) : 1,
      style.emphasis?.emphasize?.scale || 1,
      style.emphasis?.spotlight?.scale || 1,
    );
    // The active-word effect multiplies that scale while the word is spoken,
    // and shake pushes it sideways. Both are on top of the highlight, on the
    // same word, so the reach has to carry them as well.
    const act = style.animation?.active || {};
    const amount = act.amount ?? 0.06;
    const pulse = act.effect === 'pulse' ? 1 + amount : act.effect === 'wobble' ? 1 + amount * 0.5 : 1;
    const shake = act.effect === 'shake' ? amount * 0.5 : 0;
    // A scaled word grows about its own centre, so it reaches half the growth
    // each way.
    const g = (look * pulse - 1) / 2;
    // A typewriter's block cursor sits just past the last typed letter, so it
    // reaches one block (about an 'M') beyond the end of each word.
    const wordSpec = style.animation?.word || {};
    const cursorReach = wordSpec.cursor && wordSpec.in === 'typewriter' && wordSpec.level === 'char' ? 0.75 : 0;
    let x0 = box.x, y0 = box.y, x1 = box.x + box.w, y1 = box.y + box.h;
    for (const w of layout.words) {
      const half = w.fontSize * Math.max(1, cursorReach ? (wordSpec.cursor.height || 0.92) : 1) / 2;
      const sx = w.fontSize * shake;
      // Extrusion pushes a copy of the word out along its angle, grown with
      // the word.
      const ex = extrusionOffset(style, w.fontSize * look * pulse) || { dx: 0, dy: 0 };
      // Neon glows out to its widest pass all round.
      const neon = style.neon ? w.fontSize * look * pulse * style.neon.spread * style.neon.layers : 0;
      const ex0 = Math.min(0, ex.dx) - neon, ex1 = Math.max(0, ex.dx) + neon;
      const ey0 = Math.min(0, ex.dy) - neon, ey1 = Math.max(0, ex.dy) + neon;
      x0 = Math.min(x0, w.x - px - w.w * g - sx + ex0);
      x1 = Math.max(x1, w.x + w.w + px + w.w * g + sx + ex1 + w.fontSize * cursorReach + (cursorReach ? layout.letterSpacing : 0));
      y0 = Math.min(y0, w.y - half - py - w.fontSize * g + ey0);
      y1 = Math.max(y1, w.y + half + py + w.fontSize * g + ey1);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  drawCaption(ctx, caption, style, t, viewport, visibleEnd) {
    const words = pacedWords(caption, withKeywords(caption, wordsOf(caption), style), style);
    const activeIdx = activeWordIndexAt(words, t);
    const revealed = activeIdx + 1;
    const layout = this.layoutFor(ctx, caption, style, viewport, revealed);
    if (!layout.words.length) return null;

    // The exit plays inside the window the caption actually owns, so it is
    // finished by the time the next caption appears instead of being cut off.
    const lineT = transformAt(style.animation.line, caption.start, visibleEnd ?? caption.end, t, layout.fontSize);
    if (lineT.alpha <= 0.001) return this.paintedBox(layout, style);

    const box = layout.box;
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    ctx.save();
    ctx.globalAlpha *= lineT.alpha;
    ctx.translate(cx + lineT.dx, cy + lineT.dy);
    if (lineT.rotate) ctx.rotate(lineT.rotate);
    ctx.scale(lineT.scale, lineT.scale);
    ctx.translate(-cx, -cy);

    if (style.box && layout.mode === 'stack') this.drawBox(ctx, style, box, viewport);

    // Blur is emulated (node-canvas has no ctx.filter) by stacking faint
    // copies on three rings. Every copy overlaps in the glyph cores, so they
    // stay near full strength while the edges spread out, which reads as a
    // soft Gaussian rather than a doubled outline.
    const passes = lineT.blur > 0.3 ? BLUR_TAPS.length + 1 : 1;
    for (let pass = 0; pass < passes; pass++) {
      const tap = pass === 0 ? null : BLUR_TAPS[pass - 1];
      ctx.save();
      if (passes > 1) ctx.globalAlpha *= BLUR_TAP_ALPHA;
      if (tap) ctx.translate(tap[0] * lineT.blur, tap[1] * lineT.blur);
      for (const w of layout.words) this.drawWord(ctx, w, words[w.idx], caption, style, layout, activeIdx, t, viewport);
      ctx.restore();
    }
    ctx.restore();
    return this.paintedBox(layout, style);
  }

  drawBox(ctx, style, box, viewport) {
    const b = style.box;
    ctx.save();
    if (b.shadow) applyShadow(ctx, b.shadow, viewport);
    ctx.fillStyle = b.color;
    roundRect(ctx, box.x, box.y, box.w, box.h, b.radius);
    ctx.fill();
    ctx.restore();
  }

  wordAppearance(w, word, style, activeIdx, t) {
    const h = style.highlight;
    const isActive = w.idx === activeIdx;
    const isSpoken = w.idx < activeIdx;
    const base = { color: style.color, weight: w.weight, italic: w.italic, opacity: 1, scale: 1, underline: style.font.underline, background: null, karaoke: 0 };
    const emphasis = word.effect === 'emphasize' || word.effect === 'spotlight' ? style.emphasis[word.effect] : null;
    const effect = emphasis && word.keywordColor ? { ...emphasis, color: word.keywordColor } : emphasis;

    if (h.mode !== 'none') {
      const activeColor = h.active.color || style.color;
      const trans = Math.max(h.transition, 0.001);
      const fadeIn = clamp((t - word.start) / trans, 0, 1);
      const nextStart = word.end;
      const fadeOut = clamp((t - nextStart) / trans, 0, 1);
      if (h.mode === 'active' || h.mode === 'karaoke') {
        if (isActive) {
          base.color = mixColor(style.color, activeColor, ease('easeOutCubic', fadeIn));
          base.tint = { color: activeColor, k: ease('easeOutCubic', fadeIn) };
          base.weight = h.active.weight || w.weight;
          base.scale = lerp(1, h.active.scale, ease('easeOutCubic', fadeIn));
          base.underline = base.underline || h.active.underline;
          if (h.active.background) base.background = { ...h.active.background, alpha: ease('easeOutCubic', fadeIn) };
          if (h.mode === 'karaoke') base.karaoke = clamp((t - word.start) / Math.max(word.end - word.start, 0.05), 0, 1);
          if (h.active.glow > 0) base.activeGlow = { color: h.active.glowColor, amount: h.active.glow * ease('easeOutCubic', fadeIn) };
          if (h.mode === 'karaoke') base.sweeping = true;
        } else if (isSpoken && w.idx === activeIdx - 1 && fadeOut < 1) {
          const k = 1 - ease('easeOutCubic', fadeOut);
          base.color = mixColor(style.color, activeColor, k * 0.5);
          base.tint = { color: activeColor, k: k * 0.5 };
          base.scale = lerp(1, h.active.scale, k * 0.5);
        }
        if (h.mode === 'karaoke' && isSpoken) base.karaoke = 1;
      } else if (h.mode === 'progressive') {
        const spokenColor = h.spoken.color || activeColor;
        const upcomingColor = h.upcoming.color || style.color;
        if (isActive) {
          const k = ease('easeOutCubic', fadeIn);
          base.color = mixColor(upcomingColor, spokenColor, k);
          base.opacity = lerp(h.upcoming.opacity, h.spoken.opacity, k);
          base.weight = h.spoken.weight || w.weight;
        } else if (isSpoken) {
          base.color = spokenColor;
          base.opacity = h.spoken.opacity;
          base.weight = h.spoken.weight || w.weight;
        } else {
          base.color = upcomingColor;
          base.opacity = h.upcoming.opacity;
          base.weight = h.upcoming.weight || w.weight;
        }
      }
    }

    if (effect) {
      base.color = effect.color;
      base.tint = { color: effect.color, k: 1 };
      base.weight = effect.weight || base.weight;
      base.italic = effect.italic;
      base.glow = effect.glow;
      base.opacity = Math.max(base.opacity, 1);
      base.scale = Math.max(base.scale, effect.scale);
    }
    return base;
  }

  drawWord(ctx, w, word, caption, style, layout, activeIdx, t, viewport) {
    // In a hero layout, words after the one being spoken are drawn only as
    // context words (the faded line below the hero).
    if (layout.mode === 'hero' && w.idx > activeIdx && !w.context) return;
    const look = this.wordAppearance(w, word, style, activeIdx, t);
    const wordSpec = style.animation.word;
    const level = wordSpec.level || 'word';
    // Context words below the hero are shown before they're spoken, still.
    const upcomingContext = w.context && w.idx > activeIdx;
    const wordT = upcomingContext ? IDENTITY : transformAt(wordSpec.in === 'typewriter' ? { ...wordSpec, in: 'none' } : wordSpec, word.start, Math.max(word.end, word.start + 0.05), t, w.fontSize);
    if (!upcomingContext && level === 'word' && wordSpec.in && wordSpec.in !== 'none' && t < word.start) return;
    const activeT = w.idx === activeIdx ? activeEffectAt(style.animation.active, word.start, word.end, t, w.fontSize) : IDENTITY;
    const total = combine(level === 'char' ? IDENTITY : wordT, activeT);
    const contextAlpha = style.layout.contextAlpha ?? (w.contextDepth === 0 ? 0.88 : 0.52);
    const alpha = total.alpha * look.opacity * (w.context ? contextAlpha : 1);
    if (alpha <= 0.001) return;

    const wcx = w.x + w.w / 2, wcy = w.y;
    // While a word slides in, fading copies trail behind it along the path
    // it came from. Settled words have no offset, so draw no trail.
    const trail = wordSpec.trail;
    const span = Math.max(word.end - word.start, 0.05);
    const entering = t >= word.start && t < word.start + Math.min(wordSpec.duration || 0.15, span / 2);
    if (trail && level === 'word' && entering && (wordT.dx || wordT.dy)) {
      this.drawTrail(ctx, w, look, total, wordT, trail, style, layout, wordSpec, word, t, alpha);
    }

    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(wcx + total.dx, wcy + total.dy);
    if (total.rotate) ctx.rotate(total.rotate);
    ctx.scale(total.scale * look.scale, total.scale * look.scale);
    ctx.translate(-wcx, -wcy);

    const font = fontString({ family: style.font.family, weight: look.weight, italic: look.italic, size: w.fontSize });
    ctx.font = font;
    const spacing = layout.letterSpacing * (w.fontSize / layout.fontSize);

    if (look.background) {
      const bg = look.background;
      const px = bg.padding?.x ?? 12, py = bg.padding?.y ?? 6;
      ctx.save();
      ctx.globalAlpha *= bg.alpha ?? 1;
      ctx.fillStyle = bg.color;
      roundRect(ctx, w.x - px, w.y - w.fontSize / 2 - py, w.w + px * 2, w.fontSize + py * 2, bg.radius ?? 8);
      ctx.fill();
      ctx.restore();
    }

    // An extruded word casts its shadow from the back layer, so the face
    // doesn't shadow its own depth.
    const extruded = this.drawExtrusion(ctx, w, spacing, level, wordSpec, word, t, look, style, viewport);

    // A gradient is the word's base fill. A word on its way to or from
    // another colour (highlight, emphasis) keeps the gradient underneath and
    // takes that colour over it by `tint.k`, so it never snaps flat.
    const drawText = (fillColor, clipFrac, tint) => {
      ctx.save();
      if (clipFrac !== undefined) {
        ctx.beginPath();
        ctx.rect(w.x - 2, w.y - w.fontSize, w.w * clipFrac + 2, w.fontSize * 2);
        ctx.clip();
      }
      drawShadowed(ctx, extruded ? null : style.shadow, viewport, w, () => {
        if (style.stroke && style.stroke.width > 0) {
          ctx.strokeStyle = style.stroke.color;
          ctx.lineWidth = style.stroke.width * (w.fontSize / style.font.size);
          this.strokeChars(ctx, w, spacing, level, wordSpec, word, t);
        }
        if (style.gradient && (tint || fillColor === style.color)) {
          ctx.fillStyle = wordGradient(ctx, w, style.gradient);
          this.fillChars(ctx, w, spacing, level, wordSpec, word, t);
          if (tint?.k > 0) {
            ctx.save();
            ctx.globalAlpha *= tint.k;
            ctx.fillStyle = tint.color;
            this.fillChars(ctx, w, spacing, level, wordSpec, word, t);
            ctx.restore();
          }
        } else {
          ctx.fillStyle = fillColor;
          this.fillChars(ctx, w, spacing, level, wordSpec, word, t);
        }
      });
      ctx.restore();
    };

    // Neon: glow passes in one colour at growing blur, behind the word; the
    // word's own fill drawn on top is the light core.
    if (style.neon) {
      const n = style.neon;
      const passes = Array.from({ length: n.layers }, (_, i) => ({ color: n.color, blur: w.fontSize * n.spread * (i + 1), x: 0, y: 0 }));
      ctx.save();
      ctx.fillStyle = n.color;
      castShadows(ctx, passes, viewport, w, () => this.fillChars(ctx, w, spacing, level, wordSpec, word, t));
      ctx.restore();
    }

    // A glow is the word filled twice in its colour under a wide and a tight
    // shadow. Clipped to the karaoke sweep, it travels with the sweep.
    const drawGlow = (color, amount, clipFrac) => {
      ctx.save();
      if (clipFrac !== undefined) {
        // Only the sweep's leading edge is cut; the halo spreads freely
        // behind and around the swept part.
        const reach = w.fontSize * 3;
        ctx.beginPath();
        ctx.rect(w.x - reach, w.y - reach, w.w * clipFrac + reach, reach * 2);
        ctx.clip();
      }
      ctx.shadowColor = withAlpha(color, 0.95);
      ctx.shadowBlur = w.fontSize * amount * viewport.scale;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
      ctx.fillStyle = color;
      this.fillChars(ctx, w, spacing, level, wordSpec, word, t);
      ctx.shadowBlur = w.fontSize * amount * 0.35 * viewport.scale;
      this.fillChars(ctx, w, spacing, level, wordSpec, word, t);
      ctx.restore();
    };
    // Where the active word glows, every glow on it travels with the karaoke
    // sweep, the emphasis glow included. Templates without an active glow
    // keep their emphasis glow whole, as they always drew it.
    const sweepClip = look.sweeping ? look.karaoke : undefined;
    if (look.glow) drawGlow(look.color, look.glow, look.activeGlow ? sweepClip : undefined);
    if (look.activeGlow) drawGlow(look.activeGlow.color, look.activeGlow.amount, sweepClip);

    if (look.karaoke > 0 && look.karaoke < 1) {
      drawText(style.color);
      drawText(look.color, look.karaoke, look.tint);
    } else {
      drawText(look.color, undefined, look.tint);
    }

    if (look.underline) {
      ctx.fillStyle = look.color;
      ctx.fillRect(w.x, w.y + w.fontSize * 0.42, w.w, Math.max(1.5, w.fontSize * 0.06));
    }
    if (wordSpec.cursor && level === 'char' && wordSpec.in === 'typewriter' && w.idx === activeIdx) {
      this.drawCursor(ctx, w, spacing, wordSpec, word, t, look.color);
    }
    ctx.restore();
  }

  /**
   * A typewriter's block cursor after the last typed letter of the word being
   * typed. While the word is still being typed, fainter ghost blocks trail
   * back over the letters just typed.
   */
  drawCursor(ctx, w, spacing, wordSpec, word, t, textColor) {
    const cursor = wordSpec.cursor;
    const chars = Array.from(w.text);
    const n = chars.length;
    const span = Math.max(word.end - word.start, 0.05);
    const per = Math.min(wordSpec.duration || 0.2, span) / n;
    const typed = Math.max(0, Math.min(n, Math.floor((t - word.start) / per) + 1));
    const typedW = typed ? ctx.measureText(chars.slice(0, typed).join('')).width + spacing * typed : 0;
    const bw = ctx.measureText('M').width;
    const bh = w.fontSize * (cursor.height || 0.92);
    // Ghosts only while typing, and only over letters already typed.
    const ghosts = typed < n ? Math.min(cursor.ghosts, typed) : 0;
    ctx.save();
    ctx.fillStyle = cursor.color || textColor;
    for (let k = ghosts; k >= 0; k--) {
      ctx.save();
      ctx.globalAlpha *= cursor.alpha * Math.pow(CURSOR_GHOST_FADE, k);
      ctx.fillRect(w.x + typedW - k * (bw + spacing), w.y - bh / 2, bw, bh);
      ctx.restore();
    }
    ctx.restore();
  }

  /** Ghosts of a sliding word, further back along its slide and fainter the further back. */
  drawTrail(ctx, w, look, total, slide, trail, style, layout, wordSpec, word, t, alpha) {
    const wcx = w.x + w.w / 2, wcy = w.y;
    const spacing = layout.letterSpacing * (w.fontSize / layout.fontSize);
    const scale = total.scale * look.scale;
    ctx.save();
    ctx.font = fontString({ family: style.font.family, weight: look.weight, italic: look.italic, size: w.fontSize });
    ctx.fillStyle = look.color;
    for (let k = trail.ghosts; k >= 1; k--) {
      const f = 1 + k * trail.spacing;
      ctx.save();
      ctx.globalAlpha *= alpha * trail.alpha * (1 - k / (trail.ghosts + 1));
      // Further back along the slide only; any shake on top stays as it is.
      ctx.translate(wcx + total.dx + slide.dx * (f - 1), wcy + total.dy + slide.dy * (f - 1));
      if (total.rotate) ctx.rotate(total.rotate);
      ctx.scale(scale, scale);
      ctx.translate(-wcx, -wcy);
      this.fillChars(ctx, w, spacing, 'word', wordSpec, word, t);
      ctx.restore();
    }
    ctx.restore();
  }

  /**
   * Depth layers behind the word: copies of the outlined word stepped back
   * along the extrusion angle, back to front, all in one colour so they read
   * as a solid side. Layers sit at most a device pixel apart (fewer when the
   * depth is large) so the side has no gaps. Returns whether anything was drawn.
   */
  drawExtrusion(ctx, w, spacing, level, wordSpec, word, t, look, style, viewport) {
    const ex = extrusionOffset(style, w.fontSize);
    if (!ex) return false;
    const layers = Math.max(1, Math.min(EXTRUSION_MAX_LAYERS, Math.ceil(ex.depth * viewport.scale)));
    const color = extrusionColor(style, look.color);
    const lineWidth = style.stroke?.width > 0 ? style.stroke.width * (w.fontSize / style.font.size) : 0;

    ctx.save();
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    for (let i = layers; i >= 1; i--) {
      ctx.save();
      ctx.translate((ex.dx * i) / layers, (ex.dy * i) / layers);
      drawShadowed(ctx, i === layers ? style.shadow : null, viewport, w, () => {
        if (lineWidth) this.strokeChars(ctx, w, spacing, level, wordSpec, word, t);
        this.fillChars(ctx, w, spacing, level, wordSpec, word, t);
      });
      ctx.restore();
    }
    ctx.restore();
    return true;
  }

  // Character-level drawing handles letter spacing (both platforms draw glyph
  // by glyph when spacing is set) and per-character animation.
  fillChars(ctx, w, spacing, level, wordSpec, word, t) {
    this.drawChars(ctx, w, spacing, level, wordSpec, word, t, (ch, x, y) => ctx.fillText(ch, x, y));
  }

  strokeChars(ctx, w, spacing, level, wordSpec, word, t) {
    this.drawChars(ctx, w, spacing, level, wordSpec, word, t, (ch, x, y) => ctx.strokeText(ch, x, y));
  }

  drawChars(ctx, w, spacing, level, wordSpec, word, t, draw) {
    const charAnim = level === 'char' && wordSpec.in && wordSpec.in !== 'none';
    if (!charAnim && !spacing) { draw(w.text, w.x, w.y); return; }
    const chars = Array.from(w.text);
    const n = chars.length;
    const span = Math.max(word.end - word.start, 0.05);
    const per = charAnim ? Math.min(wordSpec.duration || 0.2, span) / n : 0;
    let x = w.x;
    for (let i = 0; i < n; i++) {
      const ch = chars[i];
      const cw = ctx.measureText(ch).width;
      if (charAnim) {
        const cStart = word.start + i * per;
        if (t < cStart) break;
        if (wordSpec.in !== 'typewriter') {
          const tr = transformAt({ in: wordSpec.in, out: 'none', duration: Math.max(per * 2, 0.06), easing: wordSpec.easing }, cStart, cStart + 10, t, w.fontSize);
          const ccx = x + cw / 2;
          ctx.save();
          ctx.globalAlpha *= tr.alpha;
          ctx.translate(ccx + tr.dx, w.y + tr.dy);
          ctx.scale(tr.scale, tr.scale);
          ctx.translate(-ccx, -w.y);
          draw(ch, x, w.y);
          ctx.restore();
        } else if (wordSpec.typeFade > 0) {
          // The letter just typed comes in grey and turns white.
          ctx.save();
          ctx.globalAlpha *= lerp(TYPE_FADE_FROM, 1, clamp((t - cStart) / wordSpec.typeFade, 0, 1));
          draw(ch, x, w.y);
          ctx.restore();
        } else {
          draw(ch, x, w.y);
        }
      } else {
        draw(ch, x, w.y);
      }
      x += cw + spacing;
    }
  }
}

export function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

function unionBox(a, b) {
  const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y);
  return { x: x0, y: y0, w: Math.max(a.x + a.w, b.x + b.w) - x0, h: Math.max(a.y + a.h, b.y + b.h) - y0 };
}
