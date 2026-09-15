/**
 * CanvasCaptionRenderer.js
 *
 * A pixel-perfect, resolution-independent Canvas2D caption renderer.
 * Used by BOTH:
 *   - Browser preview  (via <canvas> overlay in VideoCanvas.jsx)
 *   - Client export    (via clientExport.js)
 *
 * One renderer → identical output in preview and exported video.
 *
 * ── Highlight modes ───────────────────────────────────────────────────────────
 * 'progressive' (Ali Abdaal style):
 *   - spoken words (index ≤ active)  → dark bold black, opacity 1.0
 *   - unspoken words (index > active) → gray, lower opacity
 *   - Smooth crossfade when word transitions from unspoken → spoken
 *
 * 'activeOnly' (Classic, Viral):
 *   - active word → activeWord.color
 *   - all others  → inactiveWord.color
 *
 * ── Animation system ──────────────────────────────────────────────────────────
 * All animations driven by `currentTime` (video seconds) — NOT wall-clock time.
 * Export-safe: rAF loop passes the actual video timestamp.
 */

// ─── roundRect polyfill (Safari 15-, Firefox 111-, node-canvas) ───────────────
if (typeof CanvasRenderingContext2D !== 'undefined' &&
    !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
    if (typeof r === 'number') r = [r, r, r, r];
    const [tl = 0, tr = 0, br = 0, bl = 0] = r;
    this.beginPath();
    this.moveTo(x + tl, y);
    this.lineTo(x + w - tr, y);
    this.quadraticCurveTo(x + w, y, x + w, y + tr);
    this.lineTo(x + w, y + h - br);
    this.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
    this.lineTo(x + bl, y + h);
    this.quadraticCurveTo(x, y + h, x, y + h - bl);
    this.lineTo(x, y + tl);
    this.quadraticCurveTo(x, y, x + tl, y);
    this.closePath();
    return this;
  };
}

// ─── Google Fonts preload map ────────────────────────────────────────────────
// weights lists ALL weights each family is used at (for canvas font spec matching).
// ital=true means italic variants are also loaded.
const GOOGLE_FONT_URLS = {
  Inter:      { url: 'https://fonts.googleapis.com/css2?family=Inter:ital,wght@0,300;0,400;0,600;0,700;0,800;1,300;1,400;1,600;1,700;1,800&display=swap', weights: [300, 400, 600, 700, 800], ital: true },
  Poppins:    { url: 'https://fonts.googleapis.com/css2?family=Poppins:ital,wght@0,300;0,400;0,600;0,700;0,800;1,300;1,400;1,600;1,700;1,800&display=swap', weights: [300, 400, 600, 700, 800], ital: true },
  Montserrat: { url: 'https://fonts.googleapis.com/css2?family=Montserrat:ital,wght@0,300;0,400;0,600;0,700;0,800;0,900;1,300;1,400;1,600;1,700;1,800;1,900&display=swap', weights: [300, 400, 600, 700, 800, 900], ital: true },
  Anton:      { url: 'https://fonts.googleapis.com/css2?family=Anton&display=swap', weights: [400], ital: false },
};

/** Async: inject a Google Font <link> and wait for ALL required weights to be ready. */
async function loadGoogleFont(family) {
  if (typeof document === 'undefined') return; // node-canvas: fonts loaded externally

  const entry = GOOGLE_FONT_URLS[family];
  if (!entry) return;

  // Inject the stylesheet if not already present
  if (!document.querySelector(`link[data-font="${family}"]`)) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = entry.url;
    link.dataset.font = family;
    document.head.appendChild(link);
  }

  if (document.fonts) {
    try {
      // Wait for EVERY weight + italic variant this family is used at
      const loads = [];
      for (const w of entry.weights) {
        loads.push(document.fonts.load(`${w} 16px "${family}"`).catch(() => {}));
        if (entry.ital) {
          loads.push(document.fonts.load(`italic ${w} 16px "${family}"`).catch(() => {}));
        }
      }
      await Promise.all(loads);
    } catch {
      // Non-fatal — canvas will fall back to system sans-serif
    }
  }
}

// ─── Easing library ──────────────────────────────────────────────────────────

const Easing = {
  easeOutCubic:  (t) => 1 - Math.pow(1 - t, 3),
  easeInOutCubic: (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
  easeOutQuart:  (t) => 1 - Math.pow(1 - t, 4),
  easeOutBack:   (t) => {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
};

// ─── Utility ────────────────────────────────────────────────────────────────
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function lerp(a, b, t)    { return a + (b - a) * t; }

// ─────────────────────────────────────────────────────────────────────────────
// STAGE 1 — DATA MODEL
// Caption blocks may now carry an optional `manualBreaks` field:
//   manualBreaks: number[]  — word indices where a new line must start
// Fully backward-compatible: absence of manualBreaks === automatic layout.
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// STAGE 2 — LINE GROUPING ENGINE
// computeLines() is the single source of truth for turning a flat word array
// into display lines. Priority order:
//   1. manualBreaks (explicit user overrides)
//   2. maxWordsPerLine  (template wordsPerLine > 0)
//   3. width-first wrapping with punctuation / no-break rules
//
// @param {Array<{text:string, width:number, idx:number}>} measured
//   Pre-measured word objects (text already transformed, widths in px).
// @param {number[]} manualBreaks  — word indices that must start a new line
// @param {{ wordSpacing:number, maxW:number, wordsPerLine:number,
//            forceSingleLine:boolean }} config
// @returns {Array<Array<{text,width,idx}>>}  lines
// ─────────────────────────────────────────────────────────────────────────────
const _NO_BREAK_WORDS = new Set([
  'a','an','the','this','that','these','those',
  'my','your','his','her','its','our','their',
  'to','for','in','on','at','by','of','with','from','into','onto','upon',
  'and','but','or','nor','so','yet',
  'am','is','are','was','were','be','been','being',
  'have','has','had','do','does','did',
  'will','would','shall','should','can','could','may','might','must',
  // Hindi/Hinglish
  'ka','ki','ke','ko','se','me','ne','pe','hai','hain','tha','thi',
  'ye','wo','jo','kya','aur','ya','par','lekin','magar','toh','bhi','hi',
]);
const _PUNCT_BREAK = /[.!?।॥]+$/;

export function computeLines(measured, manualBreaks = [], config = {}) {
  const { wordSpacing = 0, maxW = Infinity, wordsPerLine = 0, forceSingleLine = false } = config;
  const breaks = new Set(manualBreaks);

  // Stage 1 override: single-line template
  if (forceSingleLine) return [measured];

  // Stage 2a: fixed count (wordsPerLine > 0) with manual breaks respected
  if (wordsPerLine > 0) {
    const lines = [];
    let current = [];
    for (const word of measured) {
      if ((breaks.has(word.idx) && current.length > 0) ||
          (current.length >= wordsPerLine)) {
        lines.push(current);
        current = [];
      }
      current.push(word);
    }
    if (current.length) lines.push(current);
    return lines;
  }

  // Stage 2b: width-first with manual breaks + linguistic rules
  const lines = [];
  let current = [];
  let currentW = 0;

  const flush = () => { if (current.length) { lines.push(current); current = []; currentW = 0; } };

  for (let i = 0; i < measured.length; i++) {
    const word = measured[i];
    const prevWord = measured[i - 1];
    const addW = word.width + (current.length > 0 ? wordSpacing : 0);

    // Manual break takes absolute priority
    if (breaks.has(word.idx) && current.length > 0) { flush(); }

    // Width overflow → try to wrap, but respect no-break-after rule
    else if (currentW + addW > maxW && current.length > 0) {
      const prevText = prevWord?.text?.toLowerCase().replace(/[.,!?;:।॥—–]+$/, '') ?? '';
      const isNoBreak = _NO_BREAK_WORDS.has(prevText);
      if (!isNoBreak) flush();
      // if no-break: keep going (overflow is lesser evil than broken grammar)
    }

    current.push(word);
    currentW += addW;

    // Force break after sentence-ending punctuation
    if (_PUNCT_BREAK.test(word.text) && i < measured.length - 1) { flush(); }
  }
  flush();

  // Avoid lonely single-word last line — merge up if possible
  if (lines.length >= 2) {
    const last = lines[lines.length - 1];
    const prev = lines[lines.length - 2];
    if (last.length === 1 && !breaks.has(last[0].idx)) {
      const mergedW = prev.reduce((a, w, i) => a + w.width + (i < prev.length - 1 ? wordSpacing : 0), 0)
                    + wordSpacing + last[0].width;
      if (mergedW <= maxW * 1.15) { // allow slight overflow to avoid orphan
        lines[lines.length - 2] = [...prev, ...last];
        lines.pop();
      }
    }
  }

  return lines;
}

// ─────────────────────────────────────────────────────────────────────────────
// STAGE 4 — MANUAL LINE CONTROL (pure functions, no mutations)
// These operate on caption block objects and return NEW objects.
// ─────────────────────────────────────────────────────────────────────────────

/** Insert a line break before word at `wordIndex`. */
export function moveWordToNextLine(block, wordIndex) {
  if (wordIndex <= 0) return block;
  const breaks = new Set(block.manualBreaks ?? []);
  breaks.add(wordIndex);
  return { ...block, manualBreaks: [...breaks].sort((a, b) => a - b) };
}

/** Remove the line break before word at `wordIndex`. */
export function moveWordToPrevLine(block, wordIndex) {
  if (wordIndex <= 0) return block;
  const breaks = new Set(block.manualBreaks ?? []);
  breaks.delete(wordIndex);
  return { ...block, manualBreaks: [...breaks].sort((a, b) => a - b) };
}

/**
 * Split a caption block into two at `wordIndex`.
 * Returns [blockA, blockB].
 */
export function splitCaption(block) {
  // splitCaption(block, wordIndex)
  return function(wordIndex) {
    const words = block.words ?? [];
    if (wordIndex <= 0 || wordIndex >= words.length) return [block];
    const wordsA = words.slice(0, wordIndex);
    const wordsB = words.slice(wordIndex);
    const blockA = {
      ...block,
      end: wordsA[wordsA.length - 1].end,
      text: wordsA.map(w => w.word).join(' '),
      words: wordsA,
      manualBreaks: (block.manualBreaks ?? []).filter(b => b < wordIndex),
    };
    const blockB = {
      ...block,
      id: `${block.id ?? block.start}_split`,
      start: wordsB[0].start,
      text: wordsB.map(w => w.word).join(' '),
      words: wordsB,
      manualBreaks: (block.manualBreaks ?? [])
        .filter(b => b >= wordIndex)
        .map(b => b - wordIndex),
    };
    return [blockA, blockB];
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// STAGE 5 — RENDER HOOK SYSTEM
// These hooks are called per-word during drawing. They receive a `wordState`
// snapshot and the canvas ctx. Stage 5 defines the interface only.
// Effects are added in Stages 6–7.
//
// wordState shape:
//   { x, y, width, height, fontSize, isActive, progress, easedProgress }
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Stage 6 — SPOTLIGHT EFFECT
 * Draws a radial glow BEHIND the active word.
 * Called before fillText so glow stays below text.
 */
function applySpotlight(ctx, wordState, config = {}) {
  if (!wordState.isActive) return;
  const { color = 'rgba(255,255,255,0.18)', enabled = true } = config;
  if (!enabled) return;

  const { x, y, width, fontSize, easedProgress } = wordState;
  const cx = x + width / 2;
  const cy = y;
  const radius = (width * 0.8 + easedProgress * 20) * easedProgress; // fade-in with progress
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

/**
 * Stage 7 — EMPHASIZE EFFECT (POP)
 * Applies a scale-pop + color-shift transform to the active word.
 * Must be called with ctx.save() already active; uses ctx.translate+scale.
 * Returns { scaleApplied: boolean } so the caller can reset transform.
 */
function applyEmphasis(ctx, wordState, config = {}) {
  if (!wordState.isActive) return { scaleApplied: false };
  const { scaleAmplitude = 0.18, enabled = true } = config;
  if (!enabled) return { scaleApplied: false };

  const { x, y, width, fontSize, progress, easedProgress } = wordState;
  // sin-based pop: peaks at progress=0.5, returns to 1 at progress=1
  const scale = 1 + scaleAmplitude * Math.sin(easedProgress * Math.PI);
  const cx = x + width / 2;
  const cy = y;
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.translate(-cx, -cy);
  return { scaleApplied: true };
}

// ─── Color helpers ───────────────────────────────────────────────────────────

function parseColor(color) {
  if (!color) return { r: 255, g: 255, b: 255, a: 1 };

  if (color.startsWith('#')) {
    let hex = color.slice(1);
    if (hex.length === 3) hex = hex[0]+hex[0]+hex[1]+hex[1]+hex[2]+hex[2];
    if (hex.length === 6) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: 1,
      };
    }
  }

  const match = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/);
  if (match) {
    return {
      r: parseInt(match[1]),
      g: parseInt(match[2]),
      b: parseInt(match[3]),
      a: match[4] !== undefined ? parseFloat(match[4]) : 1,
    };
  }

  return { r: 255, g: 255, b: 255, a: 1 };
}

function lerpColor(color1, color2, t) {
  const c1 = parseColor(color1);
  const c2 = parseColor(color2);
  return `rgba(${Math.round(lerp(c1.r, c2.r, t))},${Math.round(lerp(c1.g, c2.g, t))},${Math.round(lerp(c1.b, c2.b, t))},${lerp(c1.a, c2.a, t).toFixed(3)})`;
}

// ─── Main renderer class ─────────────────────────────────────────────────────

export class CanvasCaptionRenderer {
  constructor(templateDescriptor) {
    this.template  = templateDescriptor;
    this._fontReady = false;

    this._prevBlockId   = null;
    this._prevWordIdx   = -1;
    this._blockEntryT   = 0;
    this._wordChangeT   = 0;

    this._entryDur = 0.18;
    this._wordDur  = 0.10;
  }

  async loadFonts() {
    if (this._fontReady) return;
    await loadGoogleFont(this.template.text.fontFamily);
    this._fontReady = true;
  }

  /**
   * Render one frame onto `ctx`.
   *
   * @param {CanvasRenderingContext2D} ctx
   * @param {object|null} block           — active subtitle: { id?, start, end, text, words }
   * @param {number}      activeWordIndex — index of the currently spoken word (-1 = pre-roll)
   * @param {{ width: number, height: number }} displayDimensions
   * @param {number|null} [currentTime]   — video.currentTime in seconds
   * @returns {{ x,y,w,h }|null}
   */
  renderFrame(ctx, block, activeWordIndex, displayDimensions, currentTime = null) {
    if (!block) {
      this._prevBlockId = null;
      return null;
    }

    const now = currentTime ?? (performance.now() / 1000);
    const { width: W, height: H } = displayDimensions;
    const t = this.template;
    const highlightMode = t.highlightMode || 'activeOnly';
    const isProgressive = highlightMode === 'progressive';

    // Read animation durations from template if present
    const anim = t.animation || {};
    const entryDur = anim.blockEntryDuration ?? this._entryDur;
    const wordDur  = anim.wordTransitionDuration ?? this._wordDur;

    // ── Detect block change ──────────────────────────────────────────────────
    // ── Word list (prepared first for stable timestamp tracking) ────────────
    let wordObjs = Array.isArray(block.words) && block.words.length > 0
      ? block.words
      : this._fallbackWords(block);

    if (t.text.textTransform === 'uppercase') {
      wordObjs = wordObjs.map((w) => ({ ...w, word: w.word.toUpperCase() }));
    }

    // ── Detect block change ──────────────────────────────────────────────────
    const blockId = block.id ?? block.start;
    if (blockId !== this._prevBlockId) {
      this._blockEntryT  = now;
      this._prevBlockId  = blockId;
      this._prevWordIdx  = -1;
      this._wordChangeT  = now;
    }

    // ── Detect word change ───────────────────────────────────────────────────
    if (activeWordIndex !== this._prevWordIdx) {
      this._wordChangeT = now;
      this._prevWordIdx = activeWordIndex;
    }

    // ── Animation progress (frame-accurate when currentTime is supplied) ─────
    const blockAge      = currentTime != null ? Math.max(0, currentTime - (block.start || 0)) : (now - this._blockEntryT);
    const blockProgress = clamp(blockAge / Math.max(entryDur, 0.001), 0, 1);
    const easedBlock    = Easing.easeOutCubic(blockProgress);

    const activeWordObj = (activeWordIndex >= 0 && activeWordIndex < wordObjs.length) ? wordObjs[activeWordIndex] : null;
    const wordStartT    = (currentTime != null && activeWordObj?.start != null) ? activeWordObj.start : this._wordChangeT;
    const wordAge       = currentTime != null ? Math.max(0, currentTime - wordStartT) : (now - this._wordChangeT);
    const wordProgress  = clamp(wordAge / Math.max(wordDur, 0.001), 0, 1);
    const easedWord     = Easing.easeOutCubic(wordProgress);

    // ── Splash mode: completely different layout engine ───────────────────────
    if (highlightMode === 'splashWord') {
      return this._renderSplashFrame(
        ctx, block, activeWordIndex, { width: W, height: H }, easedBlock, currentTime
      );
    }

    let fontSize = Math.round(H * t.text.fontSizeRatio);
    const italicPrefix = t.text.fontStyle === 'italic' ? 'italic ' : '';
    const fontSpec = (weight) => `${italicPrefix}${weight ?? t.text.fontWeight} ${fontSize}px "${t.text.fontFamily}", sans-serif`;
    ctx.font = fontSpec();
    ctx.textBaseline = 'middle';

    // ── Letter Spacing (CSS property, modern browsers) ───────────────────────
    if (ctx.letterSpacing !== undefined && t.text.letterSpacing) {
      ctx.letterSpacing = `${t.text.letterSpacing}px`;
    }

    // ── Word list ─────────────────────────────────────────────────────────────

    // ── Determine the heaviest weight used (for stable layout measurement) ───
    // Always measure with the heaviest weight so that word widths don't shift
    // when words transition from unspoken → spoken.
    const measureWeight = isProgressive
      ? (t.spokenWord?.fontWeight || t.text.fontWeight)
      : t.text.fontWeight;

    // ── Padding from container.padding (Ali Abdaal) ───────────────────────────
    const boxPad = t.container.padding ?? t.container.background?.padding ?? { top: 0, right: 0, bottom: 0, left: 0 };
    const boxPadV = boxPad.top + boxPad.bottom;
    const boxPadH = boxPad.left + boxPad.right;

    // ── Measure words ─────────────────────────────────────────────────────────
    const wordSpacing = W * (t.wordSpacingRatio ?? 0.012);
    const maxW        = W * t.container.maxWidthRatio;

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

    // Measure all words at the STABLE (heaviest) weight for layout
    ctx.font = fontSpec(measureWeight);
    const measured = wordObjs.map((w, i) => ({
      text: w.word,
      width: ctx.measureText(w.word).width,
      idx: i,
    }));

    // Restore default font
    ctx.font = fontSpec();

    // ── STAGE 3: Line wrapping via computeLines ───────────────────────────────
    // manualBreaks from block data model (Stage 1) are forwarded here.
    // wordFlow config from template (Stage 10) is forwarded here.
    const wordFlow = t.wordFlow ?? {};
    const manualBreaks = Array.isArray(block.manualBreaks) ? block.manualBreaks : [];
    let lines = computeLines(measured, manualBreaks, {
      wordSpacing,
      maxW,
      wordsPerLine: wordFlow.maxWordsPerLine ?? t.wordsPerLine ?? 0,
      forceSingleLine: t.forceSingleLine ?? false,
    });

    // ── Post-wrap auto-shrink: shrink font if ANY line still exceeds maxW ─────────
    if (!t.forceSingleLine && lines.length > 0) {
      const longestW = Math.max(...lines.map((l) =>
        l.reduce((a, w, i) => a + w.width + (i < l.length - 1 ? wordSpacing : 0), 0)
      ));
      if (longestW > maxW) {
        const minFS = Math.round(H * (t.minFontSizeRatio ?? 0.018));
        fontSize = Math.max(minFS, Math.floor(fontSize * (maxW / longestW)));
        ctx.font = fontSpec(measureWeight);
        const remeasured = wordObjs.map((w, i) => ({
          text: w.word, width: ctx.measureText(w.word).width, idx: i,
        }));
        ctx.font = fontSpec();
        lines = computeLines(remeasured, manualBreaks, {
          wordSpacing, maxW,
          wordsPerLine: wordFlow.maxWordsPerLine ?? t.wordsPerLine ?? 0,
          forceSingleLine: t.forceSingleLine ?? false,
        });
      }
    }


    // ── Vertical layout ───────────────────────────────────────────────────────
    const lineHeight   = fontSize * (t.text.lineHeight ?? 1.35);
    const totalTextH   = lines.length * lineHeight;
    const blockCenterY = H * t.container.positionY;
    const startY       = blockCenterY - (totalTextH + (t.container.background ? boxPadV : 0)) / 2;

    // ── Block-level entry animation ───────────────────────────────────────────
    ctx.save();
    ctx.globalAlpha = easedBlock;

    if (blockProgress < 1) {
      const scale   = lerp(0.94, 1.0, Easing.easeOutBack(clamp(blockProgress * 1.2, 0, 1)));
      const centerX = W * t.container.positionX;
      const centerY = blockCenterY;
      ctx.translate(centerX, centerY);
      ctx.scale(scale, scale);
      ctx.translate(-centerX, -centerY);
    }

    // ── Draw container background ─────────────────────────────────────────────
    let captionBoxX = 0, captionBoxY = 0, captionBoxW = 0, captionBoxH = 0;

    if (t.container.background) {
      const bg = t.container.background;
      const longestLineW = Math.max(...lines.map((l) =>
        l.reduce((acc, w, i) => acc + w.width + (i < l.length - 1 ? wordSpacing : 0), 0)
      ));
      captionBoxW = longestLineW + boxPadH;
      captionBoxH = totalTextH + boxPadV;
      captionBoxX = W * t.container.positionX - captionBoxW / 2;
      captionBoxY = startY;
      const radius = bg.borderRadius ?? 12;

      if (bg.shadowBlur) {
        ctx.save();
        ctx.shadowColor   = bg.shadowColor ?? 'rgba(0,0,0,0.18)';
        ctx.shadowBlur    = bg.shadowBlur;
        ctx.shadowOffsetX = bg.shadowOffsetX ?? 0;
        ctx.shadowOffsetY = bg.shadowOffsetY ?? 4;
      }

      ctx.fillStyle = bg.color;
      ctx.beginPath();
      ctx.roundRect(captionBoxX, captionBoxY, captionBoxW, captionBoxH, radius);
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

    // ── Draw lines with word highlighting ─────────────────────────────────────
    lines.forEach((lineWords, lineIdx) => {
      const lineW = lineWords.reduce(
        (acc, w, i) => acc + w.width + (i < lineWords.length - 1 ? wordSpacing : 0),
        0
      );
      const lineY = startY + (t.container.background ? boxPad.top : 0) + lineIdx * lineHeight + lineHeight / 2;

      // ── Text alignment ─────────────────────────────────────────────────────
      let lineX;
      const align = t.text.textAlign || 'center';
      if (align === 'left') {
        lineX = t.container.background
          ? captionBoxX + boxPad.left
          : W * t.container.positionX - captionBoxW / 2;
      } else if (align === 'right') {
        lineX = t.container.background
          ? captionBoxX + captionBoxW - boxPad.right - lineW
          : W * t.container.positionX + captionBoxW / 2 - lineW;
      } else {
        lineX = W * t.container.positionX - lineW / 2;
      }

      lineWords.forEach((word) => {
        const i         = word.idx;
        const isActive  = (i === activeWordIndex);
        const isSpoken  = (i < activeWordIndex);   // already spoken
        const isUnspoken = (i > activeWordIndex);  // not yet spoken

        // ── Per-word background (non-progressive templates with per-word boxes) ─
        const wordStyle = (i <= activeWordIndex) ? t.activeWord : t.inactiveWord;
        if (!isProgressive && wordStyle?.background?.color) {
          const bg = wordStyle.background;
          const p  = bg.padding ?? { top: 4, right: 8, bottom: 4, left: 8 };
          const wordAge2 = now - this._wordChangeT;
          const wProg2 = clamp(wordAge2 / Math.max(wordDur, 0.001), 0, 1);
          const eWrd2  = Easing.easeOutCubic(wProg2);

          let bgAlpha = (i <= activeWordIndex) ? 1 : 0;
          if (isActive) bgAlpha = eWrd2;
          else if (i === activeWordIndex - 1 && wProg2 < 1) bgAlpha = (1 - eWrd2) * 0.4;

          if (bgAlpha > 0.01) {
            ctx.save();
            ctx.globalAlpha = (ctx.globalAlpha ?? 1) * bgAlpha;
            ctx.fillStyle   = bg.color;
            ctx.beginPath();
            ctx.roundRect(lineX - p.left, lineY - fontSize / 2 - p.top, word.width + p.left + p.right, fontSize + p.top + p.bottom, bg.borderRadius ?? 6);
            ctx.fill();
            ctx.restore();
          }
        }

        // ── Compute word color, weight, and opacity ───────────────────────────
        let wordColor, wordWeight, wordOpacity;

        if (isProgressive) {
          // ── Progressive mode: fill from left to right as words are spoken ──
          const spokenColor   = t.spokenWord?.color   || t.text.color   || '#000000';
          const unspokenColor = t.unspokenWord?.color || '#9ca3af';
          const spokenWeight  = t.spokenWord?.fontWeight  || t.text.fontWeight || '700';
          const unspkWeight   = t.unspokenWord?.fontWeight || t.text.fontWeight || '600';
          const spokenOpacity  = t.spokenWord?.opacity  ?? 1.0;
          const unspkOpacity   = t.unspokenWord?.opacity ?? 0.55;

          if (isActive) {
            // Word just became active — smooth crossfade from unspoken → spoken
            if (wordProgress < 1) {
              wordColor   = lerpColor(unspokenColor, spokenColor, easedWord);
              wordOpacity = lerp(unspkOpacity, spokenOpacity, easedWord);
            } else {
              wordColor   = spokenColor;
              wordOpacity = spokenOpacity;
            }
            wordWeight = spokenWeight;
          } else if (isSpoken) {
            wordColor   = spokenColor;
            wordWeight  = spokenWeight;
            wordOpacity = spokenOpacity;
          } else {
            // isUnspoken
            wordColor   = unspokenColor;
            wordWeight  = unspkWeight;
            wordOpacity = unspkOpacity;
          }
        } else {
          // ── Standard activeOnly mode ──────────────────────────────────────
          const activeColor   = t.activeWord?.color   || '#FFFF00';
          const inactiveColor = t.inactiveWord?.color || '#FFFFFF';
          const wasActive     = (i === activeWordIndex - 1);

          if (isActive) {
            wordColor = lerpColor(inactiveColor, activeColor, easedWord);
          } else if (wasActive && wordProgress < 1) {
            wordColor = lerpColor(inactiveColor, activeColor, (1 - easedWord) * 0.45);
          } else {
            wordColor = inactiveColor;
          }
          wordWeight  = t.text.fontWeight;
          wordOpacity = 1.0;
        }

        // ── STAGE 5: Build wordState for render hooks ─────────────────────
        // Also read per-word effect set from right-click context menu
        const wordEffectTag = wordObjs[i]?.effect; // 'emphasize' | 'spotlight' | null

        // Per-word effect overrides color and adds glow
        const emphColor = t.emphasizeColor || '#a3ff12';
        const spotColor = t.spotlightColor || '#fbbf24';

        if (wordEffectTag === 'emphasize') {
          wordColor  = emphColor;
          wordWeight = '800';
        } else if (wordEffectTag === 'spotlight') {
          wordColor  = spotColor;
          wordWeight = '800';
        }

        const wordState = {
          x: lineX, y: lineY, width: word.width, height: fontSize, fontSize,
          isActive: isActive || Boolean(wordEffectTag),
          progress: wordProgress,
          easedProgress: wordEffectTag ? 1 : easedWord,
        };

        // ── Per-word glow (always on for marked words) ────────────────────────────
        if (wordEffectTag === 'spotlight') {
          // Parse spotColor hex to rgba for the glow
          const s = spotColor;
          const sr = parseInt(s.slice(1,3)||'fb',16), sg = parseInt(s.slice(3,5)||'bf',16), sb = parseInt(s.slice(5,7)||'24',16);
          applySpotlight(ctx, { ...wordState, isActive: true, easedProgress: 1 }, {
            enabled: true,
            color: `rgba(${sr},${sg},${sb},0.25)`,
          });
        } else if (wordEffectTag === 'emphasize') {
          const e = emphColor;
          const er = parseInt(e.slice(1,3)||'a3',16), eg = parseInt(e.slice(3,5)||'ff',16), eb = parseInt(e.slice(5,7)||'12',16);
          applySpotlight(ctx, { ...wordState, isActive: true, easedProgress: 1 }, {
            enabled: true,
            color: `rgba(${er},${eg},${eb},0.20)`,
          });
        }

        // ── STAGE 6: Template-level Spotlight (drawn BEFORE text, behind it) ─
        const spotlightCfg = t.effects?.spotlight ?? t.spotlight;
        if (spotlightCfg?.enabled && !wordEffectTag) applySpotlight(ctx, wordState, spotlightCfg);

        // ── Apply font + opacity (outer save wraps everything) ───────────────
        ctx.font = fontSpec(wordWeight);
        ctx.save();
        if (wordOpacity < 1.0) {
          ctx.globalAlpha = (ctx.globalAlpha ?? 1) * wordOpacity;
        }

        // ── STAGE 7: Emphasize / Pop (scale transform, pre-draw) ──────────
        const emphasisCfg = t.effects?.emphasize ?? t.emphasize;
        if (emphasisCfg?.enabled) applyEmphasis(ctx, wordState, emphasisCfg);

        // ── Shadow (inner save, only when shadow exists) ──────────────────
        if (t.text.shadow) {
          ctx.save();
          ctx.shadowColor   = t.text.shadow.color;
          ctx.shadowBlur    = t.text.shadow.blur;
          ctx.shadowOffsetX = t.text.shadow.offsetX ?? 0;
          ctx.shadowOffsetY = t.text.shadow.offsetY ?? 0;
        }

        // ── Stroke ────────────────────────────────────────────────────────────
        if (t.text.stroke) {
          ctx.strokeStyle = t.text.stroke.color;
          ctx.lineWidth   = H * t.text.stroke.widthRatio;
          ctx.lineJoin    = 'round';
          ctx.miterLimit  = 2;
          ctx.strokeText(word.text, lineX, lineY);
        }

        // ── Fill ──────────────────────────────────────────────────────────────
        ctx.fillStyle = wordColor;
        ctx.fillText(word.text, lineX, lineY);

        if (t.text.shadow) ctx.restore(); // pop shadow

        // ── Underline ────────────────────────────────────────────────────────
        if (t.text.textDecoration === 'underline') {
          const ulY = lineY + fontSize * 0.38;
          const ulH = Math.max(1, fontSize * 0.06);
          ctx.fillStyle = wordColor;
          ctx.fillRect(lineX, ulY, word.width, ulH);
        }

        ctx.restore(); // pop opacity/font

        lineX += word.width + wordSpacing;
      });
    });

    // ── Reset letter spacing ─────────────────────────────────────────────────
    if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';


    ctx.restore(); // block animation restore

    return { x: captionBoxX, y: captionBoxY, w: captionBoxW, h: captionBoxH };
  }

  // ─── Private helpers ──────────────────────────────────────────────────────

  _fallbackWords(subtitle) {
    const tokens = String(subtitle?.text || '').split(/\s+/).filter(Boolean);
    const start   = Number(subtitle?.start) || 0;
    const end     = Math.max(start + 0.2, Number(subtitle?.end) || start + 0.2);
    const dur     = end - start;
    return tokens.map((word, i) => ({
      word,
      start: start + (dur * i) / Math.max(tokens.length, 1),
      end:   i === tokens.length - 1
        ? end
        : start + (dur * (i + 1)) / Math.max(tokens.length, 1),
    }));
  }

  // STAGE 3 NOTE: _wrapByWidth and _splitByCount are now superseded by
  // the module-level computeLines() function. Kept for any external callers.
  _wrapByWidth(measured, wordSpacing, maxW) {
    return computeLines(measured, [], { wordSpacing, maxW, wordsPerLine: 0 });
  }

  _splitByCount(measured, n) {
    return computeLines(measured, [], { wordSpacing: 0, maxW: Infinity, wordsPerLine: n });
  }

/**
   * _renderSplashFrame — Stateful Word Reveal System (Clipcaptions Glow Effect)
   *
   * KEY FIX vs previous version: each word gets a stable entry-timestamp stored
   * in `this._splashCache`. Animations are driven by (now - entryTime), which only
   * ever increases → no flicker, no style reset, no restart on every frame.
   *
   * Rules
   * ─────
   * 1. visibleWords grows monotonically — words are never removed within a block.
   * 2. Emphasis = word.effect === 'emphasize' (user right-click). Active word is
   *    NOT auto-emphasized.  Non-emphasized words are ALWAYS small white.
   * 3. Layout: previous lines (≤2) above anchor; current word AT anchor.
   * 4. Fade-in animation (0→1 opacity, 250ms) runs ONCE per word, driven by its
   *    own entry timestamp — not by global wordProgress which resets every word.
   * 5. Emphasized current word: scale-pop (0.78→1, easeOutBack, 220ms) + glow pulse.
   */
  _renderSplashFrame(ctx, block, activeWordIndex, { width: W, height: H }, easedBlock, currentTime = null) {
    const t       = this.template;
    const blockId = block.id ?? block.start;
    const now_ms  = currentTime != null ? currentTime * 1000 : (typeof performance !== 'undefined' ? performance : Date).now();

    // ── Per-block cache: tracks when each word was first revealed ────────────
    if (!this._splashCache || this._splashCache.blockId !== blockId) {
      this._splashCache = { blockId, wordEntryTimes: new Map() };
    }
    const cache = this._splashCache;

    // ── 1. Build & uppercase word list ────────────────────────────────────────
    let wordObjs = Array.isArray(block.words) && block.words.length > 0
      ? block.words : this._fallbackWords(block);
    wordObjs = wordObjs.map((w) => ({ ...w, word: w.word.toUpperCase() }));

    // ── 2. Monotonically reveal words (never go backward) ────────────────────
    // If activeWordIndex < 0, no word is being spoken yet — don't reveal anything.
    if (activeWordIndex >= 0) {
      const safeIdx = Math.min(activeWordIndex, wordObjs.length - 1);
      for (let i = 0; i <= safeIdx; i++) {
        if (!cache.wordEntryTimes.has(i)) { const entryT = currentTime != null ? (wordObjs[i].start || 0) * 1000 : now_ms; cache.wordEntryTimes.set(i, entryT); }
      }
    }
    if (cache.wordEntryTimes.size === 0) return null;  // nothing to draw yet

    // ── 3. Build revealed list (always in insertion order) ───────────────────
    const revealedIdxs = [];
    for (let i = 0; i < wordObjs.length; i++) {
      if (cache.wordEntryTimes.has(i)) revealedIdxs.push(i);
    }
    const curIdx      = revealedIdxs[revealedIdxs.length - 1];
    const currentWord = wordObjs[curIdx];
    const prevIdxs    = revealedIdxs.slice(0, -1);

    // Emphasis is ONLY from user-tagged effect — never automatic
    const isEmphasized = currentWord?.effect === 'emphasize';

    // ── 4. Per-word animation state (driven by entry timestamp, not wordProgress)
    const FADE_DUR  = 0.25;  // s
    const SCALE_DUR = 0.22;  // s
    const curAge    = (now_ms - cache.wordEntryTimes.get(curIdx)) / 1000;
    const fadeAlpha = Easing.easeOutCubic(clamp(curAge / FADE_DUR, 0, 1));

    // ── 5. Layout constants ───────────────────────────────────────────────────
    const anchorX = W * t.container.positionX;
    const anchorY = H * t.container.positionY;
    const maxW    = W * (t.container.maxWidthRatio ?? 0.92);
    const fontFam = `"${t.text.fontFamily}", sans-serif`;
    const smallFS = Math.round(H * (t.text.fontSizeRatio ?? 0.042));
    const smallLH = smallFS * 1.32;
    const wordSp  = W * (t.wordSpacingRatio ?? 0.012);
    const vGap    = Math.round(H * 0.014);

    // ── 6. Hero font (only when current word is emphasized) ──────────────────
    let bigFS = Math.round(H * (t.splashBigFontRatio ?? 0.140));
    let heroW = 0;
    if (isEmphasized) {
      ctx.font = `900 ${bigFS}px ${fontFam}`;
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '2px';
      heroW = ctx.measureText(currentWord.word).width;
      if (heroW > maxW) {
        bigFS = Math.floor(bigFS * (maxW / heroW));
        ctx.font = `900 ${bigFS}px ${fontFam}`;
        heroW = ctx.measureText(currentWord.word).width;
      }
      // Scale-pop: driven by curAge (stable), not by global wordProgress
      const scaleT = Easing.easeOutBack(clamp(curAge / SCALE_DUR, 0, 1));
      const scale  = lerp(0.78, 1.0, scaleT);
      bigFS = Math.round(bigFS * scale);
      heroW = heroW * scale;
    }

    // Glow pulse: bright at entry, settles to base — driven by curAge
    const glowSettle = clamp(curAge / FADE_DUR, 0, 1);
    const glowMult   = 1.0 + (1 - glowSettle) * 1.4;
    const outerBlur  = Math.round(40 * glowMult);
    const innerBlur  = Math.round(14 * glowMult);

    // ── 7. Measure previous words → compute wrapped lines (keep last 2) ──────
    ctx.font = `700 ${smallFS}px ${fontFam}`;
    if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '1px';
    const measuredPrev = prevIdxs.map((i, li) => ({
      text: wordObjs[i].word,
      width: ctx.measureText(wordObjs[i].word).width,
      idx: li,
    }));
    const prevLines = computeLines(
      measuredPrev, [], { wordSpacing: wordSp, maxW, wordsPerLine: 0 }
    ).slice(-2);

    // ── 8. Draw ───────────────────────────────────────────────────────────────
    ctx.save();
    ctx.globalAlpha  = easedBlock;
    ctx.textBaseline = 'middle';

    const curHalfH = isEmphasized ? bigFS / 2 : smallFS / 2;

    // Helper — draw one wrapped line of small white text centred at lineY
    const drawSmallLine = (line, lineY, alpha) => {
      const lw = line.reduce((a, w, i) => a + w.width + (i < line.length - 1 ? wordSp : 0), 0);
      let dx = anchorX - lw / 2;
      ctx.save();
      ctx.globalAlpha   = (ctx.globalAlpha ?? 1) * alpha;
      ctx.shadowColor   = 'rgba(0,0,0,0.90)';
      ctx.shadowBlur    = 10;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle     = '#FFFFFF';
      line.forEach((word, i) => {
        ctx.fillText(word.text, dx, lineY);
        dx += word.width + (i < line.length - 1 ? wordSp : 0);
      });
      ctx.restore();
    };

    // Previous lines — always fully stable (no per-frame recalculation of style)
    if (prevLines.length > 0) {
      ctx.font = `700 ${smallFS}px ${fontFam}`;
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '1px';
      for (let li = prevLines.length - 1; li >= 0; li--) {
        const dist  = prevLines.length - 1 - li;
        const lineY = anchorY - curHalfH - vGap - smallFS / 2 - dist * smallLH;
        drawSmallLine(prevLines[li], lineY, li === prevLines.length - 1 ? 0.88 : 0.52);
      }
    }

    // Current word — fades in (alpha driven by its own stable entry timestamp)
    const safeAlpha = Math.max(fadeAlpha, 0.08);
    if (isEmphasized) {
      ctx.font = `900 ${bigFS}px ${fontFam}`;
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '2px';
      const heroX = anchorX - heroW / 2;
      ctx.save();
      ctx.globalAlpha = (ctx.globalAlpha ?? 1) * safeAlpha;
      // Pass 1 — outer soft halo
      ctx.save();
      ctx.shadowColor = 'rgba(163,255,63,0.85)';
      ctx.shadowBlur  = outerBlur;
      ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
      ctx.fillStyle   = '#A3FF3F';
      ctx.fillText(currentWord.word, heroX, anchorY);
      ctx.restore();
      // Pass 2 — inner bright core
      ctx.save();
      ctx.shadowColor = 'rgba(163,255,63,1.0)';
      ctx.shadowBlur  = innerBlur;
      ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
      ctx.fillStyle   = '#A3FF3F';
      ctx.fillText(currentWord.word, heroX, anchorY);
      ctx.restore();
      ctx.restore();
    } else {
      ctx.font = `700 ${smallFS}px ${fontFam}`;
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '1px';
      const curW = ctx.measureText(currentWord.word).width;
      ctx.save();
      ctx.globalAlpha   = (ctx.globalAlpha ?? 1) * safeAlpha;
      ctx.shadowColor   = 'rgba(0,0,0,0.90)';
      ctx.shadowBlur    = 10;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle     = '#FFFFFF';
      ctx.fillText(currentWord.word, anchorX - curW / 2, anchorY);
      ctx.restore();
    }

    if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
    ctx.restore();

    return {
      x: anchorX - (isEmphasized ? heroW : 0) / 2,
      y: anchorY - curHalfH,
      w: isEmphasized ? heroW : maxW,
      h: isEmphasized ? bigFS : smallFS,
    };
  }
}

/**
 * Convenience: set up canvas for devicePixelRatio and return a scaled ctx.
 */
export function setupCanvas(canvas, displayWidth, displayHeight) {
  const dpr = (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1;
  canvas.width  = Math.round(displayWidth  * dpr);
  canvas.height = Math.round(displayHeight * dpr);
  canvas.style.width  = `${displayWidth}px`;
  canvas.style.height = `${displayHeight}px`;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  return ctx;
}
