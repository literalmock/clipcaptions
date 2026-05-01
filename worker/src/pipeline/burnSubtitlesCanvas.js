/**
 * burnSubtitlesCanvas.js
 *
 * Pixel-perfect subtitle burner — produces output visually identical to
 * the browser CanvasCaptionRenderer preview.
 *
 * Strategy (2-pass):
 *  Pass 1: For every word-level state change, render a transparent PNG overlay
 *          frame onto a node-canvas and write it to an ffconcat manifest.
 *  Pass 2a: ffmpeg encodes the PNG sequence → a lossless RGBA overlay video.
 *  Pass 2b: ffmpeg composites the overlay onto the original video.
 *
 * Font parity with the browser renderer:
 *  - Poppins Bold (classic template)  → assets/fonts/Poppins-Bold.ttf
 *  - Anton Regular (viral template)   → assets/fonts/Anton-Regular.ttf
 *  - Inter Variable (aliAbdaal)       → assets/fonts/Inter-Variable.ttf
 *
 * Template descriptors are kept in EXACT sync with
 * app/src/renderer/templateDescriptors.js — both files must be updated
 * together whenever a style is tweaked.
 */

import ffmpeg from 'fluent-ffmpeg';
import ffmpegStaticPath from 'ffmpeg-static';
import { createCanvas, registerFont } from 'canvas';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';

ffmpeg.setFfmpegPath(ffmpegStaticPath);

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);
const FONTS_DIR  = path.resolve(__dirname, '../../assets/fonts');

// ─── Register fonts once at module load ──────────────────────────────────────
// node-canvas needs TTF/OTF registered before the first createCanvas() call.
// We guard each registration so hot-reload (--watch) doesn't throw on re-register.
let _fontsRegistered = false;
function ensureFontsRegistered() {
  if (_fontsRegistered) return;
  _fontsRegistered = true;

  const fonts = [
    { file: 'Poppins-Bold.ttf',    family: 'Poppins', weight: 'bold'   },
    { file: 'Anton-Regular.ttf',   family: 'Anton',   weight: 'normal' },
    { file: 'Inter-Variable.ttf',  family: 'Inter',   weight: 'normal' },
    { file: 'Inter-Variable.ttf',  family: 'Inter',   weight: 'bold'   },
  ];

  for (const { file, family, weight } of fonts) {
    const fullPath = path.join(FONTS_DIR, file);
    if (fs.existsSync(fullPath)) {
      try {
        registerFont(fullPath, { family, weight });
        console.log(`🔤 Registered font: ${family} (${weight}) ← ${file}`);
      } catch (err) {
        console.warn(`⚠️  Could not register font ${file}: ${err.message}`);
      }
    } else {
      console.warn(`⚠️  Font file not found: ${fullPath} — falling back to system fonts`);
    }
  }
}

// ─── Template descriptors (MUST STAY IN SYNC with app/src/renderer/templateDescriptors.js) ─
// The only intentional difference: fontFamily values must match the registered
// family names above (or system font names). The browser loads fonts from Google
// Fonts; we load the same typefaces from local TTF files.
const TEMPLATE_DESCRIPTORS = {
  classic: {
    id: 'classic',
    container: { positionY: 0.88, positionX: 0.5, maxWidthRatio: 0.85 },
    text: {
      fontFamily: 'Poppins',
      fontWeight: '700',
      fontSizeRatio: 0.048,
      color: '#FFFFFF',
      textTransform: 'none',
      lineHeight: 1.35,
      stroke: { color: '#000000', widthRatio: 0.003 },
      shadow: { color: 'rgba(0,0,0,0.85)', blur: 8, offsetX: 0, offsetY: 3 },
    },
    wordSpacingRatio: 0.012,
    wordsPerLine: 0,
    activeWord:   { color: '#FFFFFF', background: null },
    inactiveWord: { color: '#FFFFFF', background: null },
  },

  viral: {
    id: 'viral',
    container: { positionY: 0.88, positionX: 0.5, maxWidthRatio: 0.88 },
    text: {
      fontFamily: 'Anton',
      fontWeight: '900',
      fontSizeRatio: 0.066,
      color: '#FFE600',
      textTransform: 'uppercase',
      lineHeight: 1.25,
      stroke: { color: '#000000', widthRatio: 0.005 },
      shadow: { color: 'rgba(0,0,0,0.9)', blur: 10, offsetX: 2, offsetY: 4 },
    },
    wordSpacingRatio: 0.016,
    wordsPerLine: 2,
    activeWord:   { color: '#FFE600', background: null },
    inactiveWord: { color: '#FFFFFF', background: null },
  },


  aliAbdaal: {
    id: 'aliAbdaal',
    container: {
      positionY: 0.85,
      positionX: 0.5,
      maxWidthRatio: 0.92,
      // Padding INSIDE the background box
      padding: { top: 14, right: 28, bottom: 14, left: 28 },
      background: {
        color: 'rgba(255, 255, 255, 0.90)',
        borderRadius: 12,
        shadowColor: 'rgba(0,0,0,0.12)',
        shadowBlur: 16,
        shadowOffsetY: 3,
      },
    },
    text: {
      fontFamily: 'Inter',
      fontWeight: '600',
      fontSizeRatio: 0.042,
      color: '#000000',
      textTransform: 'none',
      lineHeight: 1.0,
      stroke: null,
      shadow: null,
    },
    wordSpacingRatio: 0.010,
    wordsPerLine: 0,
    forceSingleLine: true,
    autoShrinkFont: true,
    minFontSizeRatio: 0.025,
    // Progressive highlighting: spoken = dark bold, unspoken = faded gray
    highlightMode: 'progressive',
    spokenWord:   { color: '#000000', fontWeight: '700', opacity: 1.0 },
    unspokenWord: { color: '#9ca3af', fontWeight: '600', opacity: 0.55 },
    // Legacy fields
    activeWord:   { color: '#000000', fontWeight: '700', background: null },
    inactiveWord: { color: '#9ca3af', fontWeight: '600', background: null },
  },
};

const getTemplate = (themeKey) => TEMPLATE_DESCRIPTORS[themeKey] || TEMPLATE_DESCRIPTORS.classic;

// Mirrors app/src/renderer/templateDescriptors.js → applyStyleOverrides()
function applyStyleOverrides(template, st) {
  if (!st) return template;
  const result = {
    ...template,
    container:    { ...template.container, padding: template.container.padding ? { ...template.container.padding } : undefined, background: template.container.background ? { ...template.container.background } : undefined },
    text:         { ...template.text },
    activeWord:   { ...template.activeWord },
    inactiveWord: { ...template.inactiveWord },
    spokenWord:   template.spokenWord   ? { ...template.spokenWord }   : undefined,
    unspokenWord: template.unspokenWord ? { ...template.unspokenWord } : undefined,
  };
  if (st.xPct !== undefined) result.container.positionX = st.xPct;
  if (st.yPct !== undefined) result.container.positionY = st.yPct;

  // Editor uses pixel values for fontSize (e.g. 48), map to height ratio (1000 base)
  if (st.fontSize !== undefined) {
    result.text.fontSizeRatio = st.fontSize / 1000;
  }

  // Only override fontFamily if specified in the subtitle style (user-chosen)
  if (st.fontFamily) {
    result.text.fontFamily = st.fontFamily;
  }

  // Only override color if specified in the subtitle style (user-chosen)
  if (st.color) {
    result.text.color = st.color;
    if (template.highlightMode === 'progressive') {
      if (result.spokenWord) result.spokenWord.color = st.color;
      if (result.activeWord)  result.activeWord.color  = st.color;
    } else {
      result.activeWord.color   = st.color;
      result.inactiveWord.color = st.color;
    }
  }
  if (st.stroke && typeof st.stroke === 'string') {
    if (!result.text.stroke) result.text.stroke = { widthRatio: 0.003 };
    result.text.stroke.color = st.stroke;
  }
  // ── New style controls ─────────────────────────────────────────────────────
  if (st.fontWeight)                    result.text.fontWeight = st.fontWeight;
  if (st.fontStyle)                     result.text.fontStyle = st.fontStyle;
  if (st.letterSpacing !== undefined)   result.text.letterSpacing = Number(st.letterSpacing);
  if (st.lineSpacing !== undefined)     result.text.lineHeight = Number(st.lineSpacing);
  if (st.textTransform)                 result.text.textTransform = st.textTransform;
  if (st.textDecoration)                result.text.textDecoration = st.textDecoration;
  if (st.textAlign)                     result.text.textAlign = st.textAlign;
  if (st.dropShadow === false)          result.text.shadow = null;
  if (st.dropShadow === true && !result.text.shadow) {
    result.text.shadow = { color: 'rgba(0,0,0,0.85)', blur: 8, offsetX: 0, offsetY: 3 };
  }
  if (st.textStroke === false)          result.text.stroke = null;
  if (st.textStroke === true && !result.text.stroke) {
    result.text.stroke = { color: '#000000', widthRatio: 0.003 };
  }
  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
// STAGE 8 SYNC — computeLines + effect hooks (mirrors CanvasCaptionRenderer.js)
// ─────────────────────────────────────────────────────────────────────────────
const _NO_BREAK_WORDS = new Set([
  'a','an','the','this','that','these','those',
  'my','your','his','her','its','our','their',
  'to','for','in','on','at','by','of','with','from','into','onto','upon',
  'and','but','or','nor','so','yet',
  'am','is','are','was','were','be','been','being',
  'have','has','had','do','does','did',
  'will','would','shall','should','can','could','may','might','must',
  'ka','ki','ke','ko','se','me','ne','pe','hai','hain','tha','thi',
  'ye','wo','jo','kya','aur','ya','par','lekin','magar','toh','bhi','hi',
]);
const _PUNCT_BREAK = /[.!?।॥]+$/;

function computeLines(measured, manualBreaks = [], config = {}) {
  const { wordSpacing = 0, maxW = Infinity, wordsPerLine = 0, forceSingleLine = false } = config;
  const breaks = new Set(manualBreaks);
  if (forceSingleLine) return [measured];
  if (wordsPerLine > 0) {
    const lines = []; let current = [];
    for (const word of measured) {
      if ((breaks.has(word.idx) && current.length > 0) || current.length >= wordsPerLine) {
        lines.push(current); current = [];
      }
      current.push(word);
    }
    if (current.length) lines.push(current);
    return lines;
  }
  const lines = []; let current = []; let currentW = 0;
  const flush = () => { if (current.length) { lines.push(current); current = []; currentW = 0; } };
  for (let i = 0; i < measured.length; i++) {
    const word = measured[i];
    const prevWord = measured[i - 1];
    const addW = word.width + (current.length > 0 ? wordSpacing : 0);
    if (breaks.has(word.idx) && current.length > 0) { flush(); }
    else if (currentW + addW > maxW && current.length > 0) {
      const prevText = prevWord?.text?.toLowerCase().replace(/[.,!?;:।॥—–]+$/, '') ?? '';
      if (!_NO_BREAK_WORDS.has(prevText)) flush();
    }
    current.push(word); currentW += addW;
    if (_PUNCT_BREAK.test(word.text) && i < measured.length - 1) flush();
  }
  flush();
  if (lines.length >= 2) {
    const last = lines[lines.length - 1];
    const prev = lines[lines.length - 2];
    if (last.length === 1 && !breaks.has(last[0].idx)) {
      const mergedW = prev.reduce((a, w, i) => a + w.width + (i < prev.length - 1 ? wordSpacing : 0), 0) + wordSpacing + last[0].width;
      if (mergedW <= maxW * 1.15) { lines[lines.length - 2] = [...prev, ...last]; lines.pop(); }
    }
  }
  return lines;
}

// Stage 6 sync: spotlight glow (drawn before text)
function applySpotlight(ctx, wordState, config = {}) {
  if (!wordState.isActive) return;
  const { color = 'rgba(255,255,255,0.18)', enabled = true } = config;
  if (!enabled) return;
  const { x, y, width, easedProgress } = wordState;
  const cx = x + width / 2, cy = y;
  const radius = (width * 0.8 + easedProgress * 20) * easedProgress;
  if (radius <= 0) return;
  ctx.save();
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  grad.addColorStop(0, color);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = grad;
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  ctx.restore();
}

// Stage 7 sync: emphasize / pop scale
function applyEmphasis(ctx, wordState, config = {}) {
  if (!wordState.isActive) return;
  const { scaleAmplitude = 0.18, enabled = true } = config;
  if (!enabled) return;
  const { x, y, width, easedProgress } = wordState;
  const scale = 1 + scaleAmplitude * Math.sin(easedProgress * Math.PI);
  const cx = x + width / 2, cy = y;
  ctx.translate(cx, cy); ctx.scale(scale, scale); ctx.translate(-cx, -cy);
}

// ─── roundRect polyfill for node-canvas (same polyfill as the browser renderer) ─
function roundRectPath(ctx, x, y, w, h, r) {
  if (typeof r === 'number') r = [r, r, r, r];
  const [tl = 0, tr = 0, br = 0, bl = 0] = r;
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
  ctx.lineTo(x + w, y + h - br);
  ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
  ctx.lineTo(x + bl, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
  ctx.lineTo(x, y + tl);
  ctx.quadraticCurveTo(x, y, x + tl, y);
  ctx.closePath();
}

// ─── Core frame renderer (mirrors CanvasCaptionRenderer.renderFrame exactly) ──
/**
 * Renders one word-level caption state onto a transparent canvas.
 * Logic is deliberately kept in lockstep with CanvasCaptionRenderer.renderFrame()
 * in app/src/renderer/CanvasCaptionRenderer.js.
 */
function renderCaptionFrame(canvas, template, words, activeWordIdx, sub = null) {
  const W   = canvas.width;
  const H   = canvas.height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);

  const t              = template;
  const highlightMode  = t.highlightMode || 'activeOnly';
  const isProgressive  = highlightMode === 'progressive';
  let   fontSize       = Math.round(H * t.text.fontSizeRatio);

  const fontSpec = (weight) =>
    `${weight ?? t.text.fontWeight} ${fontSize}px "${t.text.fontFamily}", sans-serif`;

  ctx.textBaseline = 'middle';

  let wordObjs = words;
  if (t.text.textTransform === 'uppercase') {
    wordObjs = words.map((w) => ({ ...w, word: w.word.toUpperCase() }));
  }

  const wordSpacing = W * (t.wordSpacingRatio ?? 0.012);
  const maxW        = W * t.container.maxWidthRatio;

  // Padding from container.padding (Ali Abdaal) or background.padding (legacy)
  const boxPad  = t.container.padding ?? t.container.background?.padding ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const boxPadV = boxPad.top  + boxPad.bottom;
  const boxPadH = boxPad.left + boxPad.right;

  // Use heaviest weight for measurement to prevent layout shifts
  const measureWeight = isProgressive
    ? (t.spokenWord?.fontWeight || t.text.fontWeight)
    : t.text.fontWeight;

  // ── Auto-shrink font for single-line templates ────────────────────────────
  if (t.forceSingleLine && t.autoShrinkFont) {
    const availW = maxW - boxPadH;
    ctx.font = fontSpec(measureWeight);
    let totalW = 0;
    for (let i = 0; i < wordObjs.length; i++) {
      totalW += ctx.measureText(wordObjs[i].word).width;
      if (i < wordObjs.length - 1) totalW += wordSpacing;
    }
    if (totalW > availW && availW > 0) {
      const minFontSize = Math.round(H * (t.minFontSizeRatio ?? 0.025));
      fontSize = Math.max(minFontSize, Math.floor(fontSize * (availW / totalW)));
    }
  }

  // Measure all words at the STABLE weight
  ctx.font = fontSpec(measureWeight);
  const measured = wordObjs.map((w, i) => ({
    text:  w.word,
    width: ctx.measureText(w.word).width,
    idx:   i,
  }));

  ctx.font = fontSpec(); // restore default

  // STAGE 8: Line wrapping via shared computeLines (mirrors frontend Stage 3)
  const wordFlow   = t.wordFlow ?? {};
  const manualBreaks = Array.isArray(sub?.manualBreaks) ? sub.manualBreaks : [];
  let lines = computeLines(measured, manualBreaks, {
    wordSpacing, maxW,
    wordsPerLine: wordFlow.maxWordsPerLine ?? t.wordsPerLine ?? 0,
    forceSingleLine: t.forceSingleLine ?? false,
  });

  // Post-wrap auto-shrink (same as frontend)
  if (!t.forceSingleLine && lines.length > 0) {
    const longestW = Math.max(...lines.map((l) =>
      l.reduce((a, w, i) => a + w.width + (i < l.length - 1 ? wordSpacing : 0), 0)
    ));
    if (longestW > maxW) {
      const minFS = Math.round(H * (t.minFontSizeRatio ?? 0.018));
      fontSize = Math.max(minFS, Math.floor(fontSize * (maxW / longestW)));
      ctx.font = fontSpec(measureWeight);
      const remeasured = wordObjs.map((w, i) => ({ text: w.word, width: ctx.measureText(w.word).width, idx: i }));
      ctx.font = fontSpec();
      lines = computeLines(remeasured, manualBreaks, {
        wordSpacing, maxW,
        wordsPerLine: wordFlow.maxWordsPerLine ?? t.wordsPerLine ?? 0,
        forceSingleLine: t.forceSingleLine ?? false,
      });
    }
  }

  const lineHeight   = fontSize * (t.text.lineHeight ?? 1.35);
  const totalTextH   = lines.length * lineHeight;
  const blockCenterY = H * t.container.positionY;
  const startY       = blockCenterY - (totalTextH + (t.container.background ? boxPadV : 0)) / 2;

  // ── Draw container background ─────────────────────────────────────────────
  let captionBoxX = 0, captionBoxY = 0, captionBoxW = 0, captionBoxH = 0;

  if (t.container.background) {
    const bg = t.container.background;
    const longestLineW = Math.max(...lines.map((l) =>
      l.reduce((acc, w, i) => acc + w.width + (i < l.length - 1 ? wordSpacing : 0), 0)
    ));
    captionBoxW = longestLineW + boxPadH;
    captionBoxH = totalTextH   + boxPadV;
    captionBoxX = W * t.container.positionX - captionBoxW / 2;
    captionBoxY = startY;

    if (bg.shadowBlur) {
      ctx.save();
      ctx.shadowColor   = bg.shadowColor ?? 'rgba(0,0,0,0.18)';
      ctx.shadowBlur    = bg.shadowBlur;
      ctx.shadowOffsetX = bg.shadowOffsetX ?? 0;
      ctx.shadowOffsetY = bg.shadowOffsetY ?? 4;
    }
    ctx.fillStyle = bg.color;
    roundRectPath(ctx, captionBoxX, captionBoxY, captionBoxW, captionBoxH, bg.borderRadius ?? 12);
    ctx.fill();
    if (bg.shadowBlur) ctx.restore();
  } else {
    const longestLineW = lines.length
      ? Math.max(...lines.map((l) =>
          l.reduce((acc, w, i) => acc + w.width + (i < l.length - 1 ? wordSpacing : 0), 0)
        ))
      : 0;
    captionBoxW = longestLineW;
    captionBoxH = totalTextH;
    captionBoxX = W * t.container.positionX - captionBoxW / 2;
    captionBoxY = startY;
  }

  // ── Draw lines ────────────────────────────────────────────────────────────
  lines.forEach((lineWords, lineIdx) => {
    const lineW = lineWords.reduce(
      (acc, w, i) => acc + w.width + (i < lineWords.length - 1 ? wordSpacing : 0),
      0
    );
    const lineY = startY + (t.container.background ? boxPad.top : 0) + lineIdx * lineHeight + lineHeight / 2;
    let   lineX = W * t.container.positionX - lineW / 2;

    lineWords.forEach((word) => {
      const i          = word.idx;
      const isActive   = (i === activeWordIdx);
      const isSpoken   = (i < activeWordIdx);
      const isUnspoken = (i > activeWordIdx);

      // Per-word background (non-progressive templates)
      if (!isProgressive) {
        const wordStyle = (i <= activeWordIdx) ? t.activeWord : t.inactiveWord;
        if (wordStyle?.background?.color) {
          const bg  = wordStyle.background;
          const p   = bg.padding ?? { top: 4, right: 8, bottom: 4, left: 8 };
          ctx.fillStyle = bg.color;
          roundRectPath(ctx, lineX - p.left, lineY - fontSize / 2 - p.top, word.width + p.left + p.right, fontSize + p.top + p.bottom, bg.borderRadius ?? 6);
          ctx.fill();
        }
      }

      // Shadow
      if (t.text.shadow) {
        ctx.save();
        ctx.shadowColor   = t.text.shadow.color;
        ctx.shadowBlur    = t.text.shadow.blur;
        ctx.shadowOffsetX = t.text.shadow.offsetX ?? 0;
        ctx.shadowOffsetY = t.text.shadow.offsetY ?? 0;
      }

      // ── Per-word color, weight, opacity ──────────────────────────────────
      let wordColor, wordWeight, wordOpacity;

      if (isProgressive) {
        const spokenColor   = t.spokenWord?.color   || t.text.color || '#000000';
        const unspokenColor = t.unspokenWord?.color || '#9ca3af';
        const spokenWeight  = t.spokenWord?.fontWeight  || '700';
        const unspkWeight   = t.unspokenWord?.fontWeight || '600';
        const spokenOpacity  = t.spokenWord?.opacity  ?? 1.0;
        const unspkOpacity   = t.unspokenWord?.opacity ?? 0.55;

        if (isSpoken || isActive) {
          wordColor   = spokenColor;
          wordWeight  = spokenWeight;
          wordOpacity = spokenOpacity;
        } else {
          wordColor   = unspokenColor;
          wordWeight  = unspkWeight;
          wordOpacity = unspkOpacity;
        }
      } else {
        wordColor   = (i <= activeWordIdx) ? t.activeWord.color : t.inactiveWord.color;
        wordWeight  = t.text.fontWeight;
        wordOpacity = 1.0;
      }

      ctx.font = fontSpec(wordWeight);

      // STAGE 8: wordState + effect hooks (mirrors frontend Stage 5-7)
      const wordState = {
        x: lineX, y: lineY, width: word.width, height: fontSize, fontSize,
        isActive, progress: 1, easedProgress: 1, // backend: no animation, use settled state
      };
      const spotlightCfg = t.effects?.spotlight ?? t.spotlight;
      if (spotlightCfg?.enabled) applySpotlight(ctx, wordState, spotlightCfg);

      // Apply opacity
      ctx.save();
      if (wordOpacity < 1.0) ctx.globalAlpha = wordOpacity;

      const emphasisCfg = t.effects?.emphasize ?? t.emphasize;
      if (emphasisCfg?.enabled) applyEmphasis(ctx, wordState, emphasisCfg);

      // Stroke
      if (t.text.stroke) {
        ctx.strokeStyle = t.text.stroke.color;
        ctx.lineWidth   = H * t.text.stroke.widthRatio;
        ctx.lineJoin    = 'round';
        ctx.miterLimit  = 2;
        ctx.strokeText(word.text, lineX, lineY);
      }

      // Fill
      ctx.fillStyle = wordColor;
      ctx.fillText(word.text, lineX, lineY);

      ctx.restore(); // opacity

      if (t.text.shadow) ctx.restore();

      lineX += word.width + wordSpacing;
    });
  });

  return { x: captionBoxX, y: captionBoxY, w: captionBoxW, h: captionBoxH };
}

// ─── Word-level time segments ─────────────────────────────────────────────────

function fallbackWords(sub) {
  const tokens = String(sub.text || '').split(/\s+/).filter(Boolean);
  const start  = sub.start || 0;
  const end    = Math.max(start + 0.2, sub.end || start + 0.2);
  const dur    = end - start;
  return tokens.map((word, i) => ({
    word,
    start: start + (dur * i) / Math.max(tokens.length, 1),
    end:   i === tokens.length - 1 ? end : start + (dur * (i + 1)) / Math.max(tokens.length, 1),
  }));
}

function buildWordSegments(sub) {
  const words = sub.words;
  if (!words?.length) return [{ start: sub.start, end: sub.end, activeWordIdx: -1 }];

  const segments = [];
  let   cursor   = sub.start;

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.start > cursor + 0.01) {
      segments.push({ start: cursor, end: w.start, activeWordIdx: i - 1 });
      cursor = w.start;
    }
    const nextStart = i < words.length - 1 ? words[i + 1].start : sub.end;
    const endBound  = Math.max(w.start + 0.02, Math.min(nextStart, sub.end));
    segments.push({ start: cursor, end: endBound, activeWordIdx: i });
    cursor = endBound;
  }

  if (cursor < sub.end - 0.01) {
    segments.push({ start: cursor, end: sub.end, activeWordIdx: words.length - 1 });
  }

  return segments;
}

// ─── FFmpeg helpers ───────────────────────────────────────────────────────────

function runFfmpeg(builder) {
  return new Promise((resolve, reject) => {
    builder
      .on('end', resolve)
      .on('error', (err) => reject(err))
      .run();
  });
}

// ─── Main export ──────────────────────────────────────────────────────────────

/**
 * Burns word-level captions into a video using node-canvas + FFmpeg.
 * Produces output pixel-identical to the browser CanvasCaptionRenderer preview.
 *
 * @param {string}   videoPath
 * @param {object[]} subtitles        — caption blocks: { start, end, text, words, style }
 * @param {{ width: number, height: number }} videoDimensions
 * @returns {Promise<string>}         — path to output video
 */
export async function burnSubtitlesCanvas(videoPath, subtitles, videoDimensions) {
  ensureFontsRegistered();

  const { width: VW, height: VH } = videoDimensions;
  const tmpDir = path.join(os.tmpdir(), `qs_canvas_${Date.now()}`);
  await fs.promises.mkdir(tmpDir, { recursive: true });

  const getPngBuffer = (canvasObj) => new Promise((resolve, reject) => {
    canvasObj.toBuffer((err, buf) => {
      if (err) reject(err);
      else resolve(buf);
    }, 'image/png');
  });

  console.log(`🖼️  Canvas renderer: ${VW}×${VH}, ${subtitles.length} subtitle blocks`);

  try {
    // ── PASS 1: Generate transparent PNG frames + ffconcat manifest ───────────
    const concatLines = ['ffconcat version 1.0'];
    const canvas      = createCanvas(VW, VH);
    const ctx         = canvas.getContext('2d');
    let   frameIdx    = 0;
    let   lastPngPath = null;
    let   lastPngHash = null;

    // Blank transparent frame for gaps between subtitles
    ctx.clearRect(0, 0, VW, VH);
    const blankPngPath = path.join(tmpDir, 'blank.png');
    const blankBuf = await getPngBuffer(canvas);
    await fs.promises.writeFile(blankPngPath, blankBuf);

    let cursorTime = 0;

    for (const sub of subtitles) {
      const themeKey    = sub.style?.theme || 'classic';
      const rawTemplate = getTemplate(themeKey);
      const template    = applyStyleOverrides(rawTemplate, sub.style);

      const words        = Array.isArray(sub.words) && sub.words.length > 0
        ? sub.words
        : fallbackWords(sub);
      const subWithWords = { ...sub, words };
      const segments     = buildWordSegments(subWithWords);

      // Transparent gap before this subtitle
      if (sub.start > cursorTime) {
        const gap = sub.start - cursorTime;
        if (gap > 0.01) {
          concatLines.push(`file 'blank.png'`);
          concatLines.push(`duration ${gap.toFixed(6)}`);
        }
        cursorTime = sub.start;
      }

      for (const seg of segments) {
        const duration = seg.end - seg.start;
        if (duration < 0.01) { cursorTime = seg.end; continue; }

        renderCaptionFrame(canvas, template, words, seg.activeWordIdx, sub);
        const buf  = await getPngBuffer(canvas);
        const hash = buf.length; // cheap change-detection fingerprint

        let pngPath;
        if (hash === lastPngHash && lastPngPath) {
          pngPath = lastPngPath; // reuse: same visual state
        } else {
          pngPath      = path.join(tmpDir, `f${(frameIdx++).toString().padStart(5, '0')}.png`);
          await fs.promises.writeFile(pngPath, buf);
          lastPngPath  = pngPath;
          lastPngHash  = hash;
        }

        concatLines.push(`file '${path.basename(pngPath)}'`);
        concatLines.push(`duration ${duration.toFixed(6)}`);
        cursorTime = seg.end;
      }
    }

    // ffconcat needs the last file repeated without a duration to flush the final frame
    if (lastPngPath) concatLines.push(`file '${path.basename(lastPngPath)}'`);

    const concatPath = path.join(tmpDir, 'captions.ffconcat');
    await fs.promises.writeFile(concatPath, concatLines.join('\n'), 'utf-8');
    console.log(`✅ Generated ${frameIdx} unique PNG frames, ${concatLines.length} concat entries`);

    const outputPath = videoPath.replace(
      path.extname(videoPath),
      `_captioned${path.extname(videoPath)}`
    );

    if (frameIdx === 0) {
      console.log('⚠️ No visible captions — copying original video unchanged');
      await runFfmpeg(
        ffmpeg()
          .input(videoPath)
          .outputOptions(['-c copy'])
          .output(outputPath)
      );
      return outputPath;
    }

    // ── PASS 1b: Encode PNG sequence → lossless RGBA overlay video ────────────
    const overlayPath = path.join(tmpDir, 'overlay.mov');

    await runFfmpeg(
      ffmpeg()
        .input(concatPath)
        .inputOptions(['-f concat', '-safe 0'])
        .outputOptions([
          '-c:v qtrle',   // QuickTime RLE: lossless RGBA, fully transparent background
          '-r 30',
          '-pix_fmt argb',
        ])
        .output(overlayPath)
    );

    console.log('✅ Overlay video generated');

    // ── PASS 2: Composite overlay onto the original video ─────────────────────
    await runFfmpeg(
      ffmpeg()
        .input(videoPath)
        .input(overlayPath)
        .complexFilter('[0:v][1:v]overlay=0:0:shortest=1[vout]')
        .outputOptions([
          '-map [vout]',
          '-map 0:a?',
          '-c:v libx264',
          '-c:a copy',
          '-preset fast',
          '-crf 16',
          '-pix_fmt yuv420p',
          '-movflags +faststart',
        ])
        .output(outputPath)
    );

    console.log(`✅ Canvas subtitle burn complete → ${outputPath}`);
    return outputPath;
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}
