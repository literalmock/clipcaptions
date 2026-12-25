import { fontString } from './fonts.js';
import { balancedBreaks } from './grouping.js';
import { anchorFor } from './placement.js';
import { wordsOf, applyTextTransform } from './words.js';

// Measures text in caption units. The context font is set with the size in cu
// and measureText is unaffected by the canvas transform, so widths come back
// in cu on both platforms. Results are cached per font string + text.
export class Measurer {
  constructor(ctx) {
    this.ctx = ctx;
    this.cache = new Map();
  }

  clear() { this.cache.clear(); }

  width(text, font, letterSpacing = 0) {
    const key = letterSpacing ? `${font}|${letterSpacing}|${text}` : `${font}|${text}`;
    let w = this.cache.get(key);
    if (w !== undefined) return w;
    if (this.ctx.font !== font) this.ctx.font = font;
    if (letterSpacing) {
      w = 0;
      const chars = Array.from(text);
      for (const ch of chars) w += this.ctx.measureText(ch).width;
      w += letterSpacing * Math.max(0, chars.length - 1);
    } else {
      w = this.ctx.measureText(text).width;
    }
    if (this.cache.size > 20000) this.cache.clear();
    this.cache.set(key, w);
    return w;
  }
}

function heaviestWeight(style) {
  const h = style.highlight;
  return Math.max(style.font.weight, h.active.weight || 0, h.spoken.weight || 0, h.upcoming.weight || 0,
    style.emphasis.emphasize.weight || 0, style.emphasis.spotlight.weight || 0);
}

function lineBreaksFor(caption, words, style, maxLineWidth, fontSize) {
  if (Array.isArray(caption.manualBreaks) && caption.manualBreaks.length) {
    return caption.manualBreaks.filter((b) => b > 0 && b < words.length).sort((a, b) => a - b);
  }
  const maxLines = Math.max(1, style.layout.maxLines);
  if (maxLines === 1) return [];
  const wpl = style.layout.wordsPerLine;
  if (wpl > 0) {
    // wordsPerLine is a target, not a fixed stride. A stride leaves a single
    // orphan on the last line, and forcing the target count can strand a lone
    // word when grammar blocks the even split, so drop a line when that happens.
    const target = Math.max(1, Math.min(maxLines, Math.round(words.length / wpl) || 1));
    for (let lines = target; lines >= 2; lines--) {
      const breaks = balancedBreaks(words, lines, Infinity, lines);
      const sizes = [];
      let prev = 0;
      for (const b of [...breaks, words.length]) { sizes.push(b - prev); prev = b; }
      const lonely = sizes.some((n) => n === 1) && sizes.some((n) => n >= 3);
      if (!lonely || lines === 2) return breaks;
    }
    return [];
  }
  const avgAdvance = fontSize * (style.font.transform === 'uppercase' ? 0.62 : 0.52) + style.font.letterSpacing;
  const charsPerLine = Math.max(8, Math.floor(maxLineWidth / avgAdvance));
  return balancedBreaks(words, maxLines, charsPerLine);
}

function splitByBreaks(items, breaks) {
  const lines = [];
  let cur = [];
  const set = new Set(breaks);
  items.forEach((it, i) => {
    if (set.has(i) && cur.length) { lines.push(cur); cur = []; }
    cur.push(it);
  });
  if (cur.length) lines.push(cur);
  return lines;
}

function lineWidth(line, spacing) {
  let w = 0;
  for (let i = 0; i < line.length; i++) w += line[i].w + (i ? spacing : 0);
  return w;
}

export function layoutStack(measurer, caption, style, viewport) {
  const raw = wordsOf(caption);
  const texts = raw.map((w) => applyTextTransform(w.word, style.font.transform));
  const weight = heaviestWeight(style);
  const spacingEm = style.layout.wordSpacing;
  const boxPad = style.box ? style.box.padding : { top: 0, right: 0, bottom: 0, left: 0 };
  const maxBoxW = viewport.refWidth * style.layout.maxWidth;
  const maxLineW = maxBoxW - boxPad.left - boxPad.right;

  let fontSize = style.font.size;
  let breaks = lineBreaksFor(caption, texts, style, maxLineW, fontSize);

  const measureAll = (size) => {
    const font = fontString({ family: style.font.family, weight, italic: style.font.italic, size });
    const spacing = spacingEm * size;
    const items = texts.map((text, idx) => ({ idx, text, w: measurer.width(text, font, style.font.letterSpacing * (size / style.font.size)) }));
    const lines = splitByBreaks(items, breaks);
    const widest = Math.max(...lines.map((l) => lineWidth(l, spacing)));
    return { lines, widest, spacing };
  };

  let m = measureAll(fontSize);
  if (style.layout.autoShrink && m.widest > maxLineW && maxLineW > 0) {
    fontSize = Math.max(style.layout.minSize, fontSize * (maxLineW / m.widest));
    m = measureAll(fontSize);
  }
  // Still too wide (the font hit minSize, or the template doesn't shrink): a
  // caption off the side of the frame is never right, so wrap onto more lines,
  // and a single word that is wider than the frame on its own shrinks to fit.
  const manual = Array.isArray(caption.manualBreaks) && caption.manualBreaks.length > 0;
  // Text measures slightly differently at different canvas scales, so a line
  // a hair over only shrinks; wrapping is kept for real overflow.
  const WRAP_SLACK = 1.04;
  for (let n = breaks.length + 2; !manual && maxLineW > 0 && m.widest > maxLineW * WRAP_SLACK && n <= texts.length; n++) {
    breaks = balancedBreaks(texts, n, Infinity, n);
    m = measureAll(fontSize);
  }
  if (maxLineW > 0 && m.widest > maxLineW) {
    fontSize *= maxLineW / m.widest;
    m = measureAll(fontSize);
  }

  const scaleRatio = fontSize / style.font.size;
  const lineHeight = fontSize * style.font.lineHeight;
  // Fit width: each line is scaled on its own towards a target width of
  // fitSpan times the font size, at most fitWidth times the font size and
  // never past the line width. The target follows the font size, so making
  // the text bigger or smaller scales every line with it. A line already
  // wider than the target keeps the font size. Off (0) every line has the
  // font size.
  const fit = style.layout.fitWidth;
  const span = style.layout.fitSpan > 0 ? Math.min(maxLineW, style.layout.fitSpan * fontSize) : maxLineW;
  const lineScale = m.lines.map((line) => {
    if (!(fit > 0)) return 1;
    const lw = lineWidth(line, m.spacing);
    return Math.min(fit, maxLineW / lw, Math.max(1, span / lw));
  });
  const contentW = fit > 0 ? Math.max(...m.lines.map((line, li) => lineWidth(line, m.spacing) * lineScale[li])) : m.widest;
  const contentH = lineScale.reduce((h, k) => h + lineHeight * k, 0);
  const boxW = contentW + boxPad.left + boxPad.right;
  const boxH = contentH + boxPad.top + boxPad.bottom;
  const anchor = anchorFor(style.position, viewport, boxW, boxH);
  const boxX = anchor.x - boxW / 2;
  const boxY = anchor.y - boxH / 2;

  let lineTop = boxY + boxPad.top;
  const lines = m.lines.map((line, li) => {
    const k = lineScale[li];
    const size = fontSize * k, gap = m.spacing * k, lh = lineHeight * k;
    const lw = lineWidth(line, m.spacing) * k;
    let x;
    if (style.font.align === 'left') x = boxX + boxPad.left;
    else if (style.font.align === 'right') x = boxX + boxW - boxPad.right - lw;
    else x = boxX + boxPad.left + (contentW - lw) / 2;
    const y = lineTop + lh / 2;
    lineTop += lh;
    let cursor = x;
    const words = line.map((it) => {
      const word = { idx: it.idx, text: it.text, x: cursor, y, w: it.w * k, fontSize: size, weight: style.font.weight, italic: style.font.italic, hero: false };
      cursor += it.w * k + gap;
      return word;
    });
    return { x, y, width: lw, words };
  });

  return {
    mode: 'stack',
    fontSize,
    scaleRatio,
    lineHeight,
    letterSpacing: style.font.letterSpacing * scaleRatio,
    box: { x: boxX, y: boxY, w: boxW, h: boxH },
    anchor,
    lines,
    words: lines.flatMap((l) => l.words),
    wordCount: texts.length,
  };
}

// Hero layout: revealed context words stack above the anchor in small type,
// the current word sits on the anchor. Emphasised current words use heroSize.
export function layoutHero(measurer, caption, style, viewport, revealedCount) {
  const raw = wordsOf(caption);
  const count = Math.max(0, Math.min(revealedCount, raw.length));
  if (count === 0) {
    return { mode: 'hero', fontSize: contextSize, scaleRatio: 1, lineHeight: 0, letterSpacing: style.font.letterSpacing, box: null, anchor: null, lines: [], words: [], wordCount: raw.length };
  }
  const texts = raw.map((w) => applyTextTransform(w.word, style.font.transform));
  // Context words (the ones around the hero) are drawn at contextSize when a
  // style sets it, otherwise at the font size like a plain spoken word.
  const contextSize = style.layout.contextSize ?? style.font.size;
  const contextFont = fontString({ family: style.font.family, weight: style.font.weight, italic: style.font.italic, size: contextSize });
  const spacing = style.layout.wordSpacing * contextSize;
  const maxW = viewport.refWidth * style.layout.maxWidth;
  const curIdx = count - 1;
  const cur = raw[curIdx];
  const effect = cur.effect === 'emphasize' || cur.effect === 'spotlight' ? cur.effect : null;
  const emph = effect ? style.emphasis[effect] : null;

  let heroSize = effect ? style.layout.heroSize : style.font.size;
  let heroWeight = effect ? emph.weight : style.font.weight;
  let heroItalic = effect ? emph.italic : style.font.italic;
  let heroFont = fontString({ family: style.font.family, weight: heroWeight, italic: heroItalic, size: heroSize });
  let heroW = measurer.width(texts[curIdx], heroFont, style.font.letterSpacing);
  if (heroW > maxW) {
    heroSize = Math.max(style.layout.minSize, heroSize * (maxW / heroW));
    heroFont = fontString({ family: style.font.family, weight: heroWeight, italic: heroItalic, size: heroSize });
    heroW = measurer.width(texts[curIdx], heroFont, style.font.letterSpacing);
  }

  // Words wrapped into lines at the context size.
  const wrap = (from, to) => {
    const out = [];
    let line = [], lw = 0;
    for (let i = from; i < to; i++) {
      const it = { idx: i, text: texts[i], w: measurer.width(texts[i], contextFont, style.font.letterSpacing) };
      const add = it.w + (line.length ? spacing : 0);
      if (line.length && lw + add > maxW) { out.push(line); line = []; lw = 0; }
      line.push(it);
      lw += it.w + (line.length > 1 ? spacing : 0);
    }
    if (line.length) out.push(line);
    return out;
  };
  const kept = wrap(0, curIdx).slice(-style.layout.contextLines);
  // Upcoming words below the hero, nearest line first; none unless asked for.
  const below = style.layout.contextBelow > 0 ? wrap(curIdx + 1, raw.length).slice(0, style.layout.contextBelow) : [];

  const contextLH = contextSize * style.font.lineHeight;
  const gap = viewport.refHeight * 0.014;
  // With context below, the hero is placed by the whole stack, as tall as the
  // most context lines either side could take, so the stack stays inside the
  // safe area and the hero doesn't shift as lines come and go.
  const stackLines = Math.max(style.layout.contextLines, style.layout.contextBelow);
  const anchorH = style.layout.contextBelow > 0 ? heroSize + 2 * (gap + contextSize + (stackLines - 1) * contextLH) : heroSize;
  const anchor = anchorFor({ ...style.position, preset: style.position.preset === 'custom' ? 'custom' : style.position.preset }, viewport, maxW, anchorH);
  const lines = [];
  // One line of context words centred at height y, `dist` lines from the hero.
  const placeContextLine = (l, y, dist) => {
    const w = lineWidth(l, spacing);
    let cursor = anchor.x - w / 2;
    const words = l.map((it) => {
      const word = { idx: it.idx, text: it.text, x: cursor, y, w: it.w, fontSize: contextSize, weight: style.font.weight, italic: style.font.italic, hero: false, context: true, contextDepth: dist };
      cursor += it.w + spacing;
      return word;
    });
    lines.push({ x: anchor.x - w / 2, y, width: w, words });
  };
  const offset = heroSize / 2 + gap + contextSize / 2;
  kept.forEach((l, li) => {
    const dist = kept.length - 1 - li;
    placeContextLine(l, anchor.y - offset - dist * contextLH, dist);
  });
  below.forEach((l, dist) => placeContextLine(l, anchor.y + offset + dist * contextLH, dist));
  lines.push({
    x: anchor.x - heroW / 2, y: anchor.y, width: heroW,
    words: [{ idx: curIdx, text: texts[curIdx], x: anchor.x - heroW / 2, y: anchor.y, w: heroW, fontSize: heroSize, weight: heroWeight, italic: heroItalic, hero: Boolean(effect), context: false, contextDepth: 0 }],
  });

  const contextYs = lines.flatMap((l) => (l.words[0]?.context ? [l.y] : []));
  const boxTop = Math.min(anchor.y - heroSize / 2, ...contextYs.map((y) => y - contextSize / 2));
  const boxBottom = Math.max(anchor.y + heroSize / 2, ...contextYs.map((y) => y + contextSize / 2));
  const box = { x: anchor.x - maxW / 2, y: boxTop, w: maxW, h: boxBottom - boxTop };
  return { mode: 'hero', fontSize: contextSize, scaleRatio: 1, lineHeight: contextLH, letterSpacing: style.font.letterSpacing, box, anchor, lines, words: lines.flatMap((l) => l.words), wordCount: raw.length };
}
