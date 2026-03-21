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
 * ── Animation system ──────────────────────────────────────────────────────────
 * All animations are driven by `currentTime` (video seconds) — NOT wall-clock
 * time. This makes them export-safe: the export rAF loop passes the actual
 * video timestamp so every frame gets the correct animation state.
 *
 * Fallback: if currentTime is null/undefined, performance.now()/1000 is used.
 * That's fine for preview-only code paths.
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
const GOOGLE_FONT_URLS = {
  Inter:    'https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap',
  Poppins:  'https://fonts.googleapis.com/css2?family=Poppins:wght@700&display=swap',
  Anton:    'https://fonts.googleapis.com/css2?family=Anton&display=swap',
};

/** Async: inject a Google Font <link> and wait for the font to be ready. */
async function loadGoogleFont(family) {
  if (typeof document === 'undefined') return; // node-canvas: fonts loaded externally
  if (document.fonts && await document.fonts.check(`12px "${family}"`)) return;

  const url = GOOGLE_FONT_URLS[family];
  if (url && !document.querySelector(`link[data-font="${family}"]`)) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = url;
    link.dataset.font = family;
    document.head.appendChild(link);
  }

  if (document.fonts) {
    try {
      await document.fonts.load(`700 16px "${family}"`);
    } catch {
      // Non-fatal — canvas will fall back to system sans-serif
    }
  }
}

// ─── Easing library ──────────────────────────────────────────────────────────

const Easing = {
  /** Smooth deceleration — most natural for UI */
  easeOutCubic:  (t) => 1 - Math.pow(1 - t, 3),
  /** Smooth acceleration + deceleration */
  easeInOutCubic: (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
  /** Quick start, smooth settle — good for pops */
  easeOutQuart:  (t) => 1 - Math.pow(1 - t, 4),
  /** Small overshoot — natural pop-in feel */
  easeOutBack:   (t) => {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
};

// ─── Utility ────────────────────────────────────────────────────────────────
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function lerp(a, b, t)    { return a + (b - a) * t; }

// ─── Color helpers ───────────────────────────────────────────────────────────

/** Parse a CSS color string to {r,g,b,a}. Supports #hex, rgb(), rgba(). */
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

/** Interpolate between two CSS color strings, returns `rgba(...)`. */
function lerpColor(color1, color2, t) {
  const c1 = parseColor(color1);
  const c2 = parseColor(color2);
  return `rgba(${Math.round(lerp(c1.r, c2.r, t))},${Math.round(lerp(c1.g, c2.g, t))},${Math.round(lerp(c1.b, c2.b, t))},${lerp(c1.a, c2.a, t).toFixed(3)})`;
}

// ─── Main renderer class ─────────────────────────────────────────────────────

export class CanvasCaptionRenderer {
  /**
   * @param {object} templateDescriptor  — from templateDescriptors.js
   */
  constructor(templateDescriptor) {
    this.template  = templateDescriptor;
    this._fontReady = false;

    // ── Animation state ────────────────────────────────────────────────────
    // All timestamps are in VIDEO seconds (matches curentTime, not wall clock).
    this._prevBlockId   = null;  // detected from block.id or block.start
    this._prevWordIdx   = -1;
    this._blockEntryT   = 0;     // video time when current block first appeared
    this._wordChangeT   = 0;     // video time when active word last changed

    // Durations read from template.animation or defaults
    this._entryDur = 0.18;       // block fade+scale in
    this._wordDur  = 0.10;       // word highlight crossfade
  }

  /** Call once before first render (safe to call multiple times). */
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
   * @param {number|null} [currentTime]   — video.currentTime in seconds; falls back to perf.now
   * @returns {{ x,y,w,h }|null}         — bounding box of the rendered caption (for drag handle)
   */
  renderFrame(ctx, block, activeWordIndex, displayDimensions, currentTime = null) {
    if (!block) {
      this._prevBlockId = null;
      return null;
    }

    const now = currentTime ?? (performance.now() / 1000);
    const { width: W, height: H } = displayDimensions;
    const t = this.template;
    const isAliAbdaal = t.id === 'aliAbdaal';

    // Read animation durations from template if present
    const anim = t.animation || {};
    const entryDur = anim.blockEntryDuration ?? this._entryDur;
    const wordDur  = anim.wordTransitionDuration ?? this._wordDur;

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

    // ── Animation progress ───────────────────────────────────────────────────
    const blockAge      = now - this._blockEntryT;
    const blockProgress = clamp(blockAge / Math.max(entryDur, 0.001), 0, 1);
    const easedBlock    = Easing.easeOutCubic(blockProgress);

    const wordAge      = now - this._wordChangeT;
    const wordProgress = clamp(wordAge / Math.max(wordDur, 0.001), 0, 1);
    const easedWord    = Easing.easeOutCubic(wordProgress);

    // ── Font ─────────────────────────────────────────────────────────────────
    const fontSize = Math.round(H * t.text.fontSizeRatio);
    const fontSpec = (weight) => `${weight ?? t.text.fontWeight} ${fontSize}px "${t.text.fontFamily}", sans-serif`;
    ctx.font = fontSpec();
    ctx.textBaseline = 'middle';

    // ── Word list ─────────────────────────────────────────────────────────────
    let wordObjs = Array.isArray(block.words) && block.words.length > 0
      ? block.words
      : this._fallbackWords(block);

    if (t.text.textTransform === 'uppercase') {
      wordObjs = wordObjs.map((w) => ({ ...w, word: w.word.toUpperCase() }));
    }

    // ── Measure words ─────────────────────────────────────────────────────────
    const wordSpacing = W * (t.wordSpacingRatio ?? 0.012);
    const maxW        = W * t.container.maxWidthRatio;

    const measured = wordObjs.map((w, i) => {
      const isActive = i <= activeWordIndex;
      const wordStyle = isActive ? t.activeWord : t.inactiveWord;
      const weight = (isAliAbdaal ? wordStyle?.fontWeight : t.text.fontWeight) ?? t.text.fontWeight;
      ctx.font = fontSpec(weight);
      const metrics = ctx.measureText(w.word);
      return {
        text:      w.word,
        width:     metrics.width,
        idx:       i,
        isActive,
        weight,
        fillColor: (isActive ? t.activeWord.color : t.inactiveWord.color),
      };
    });

    // Restore default font
    ctx.font = fontSpec();

    // ── Line wrapping ─────────────────────────────────────────────────────────
    const wpl = t.wordsPerLine || 0;
    const lines = wpl > 0
      ? this._splitByCount(measured, wpl)
      : this._wrapByWidth(measured, wordSpacing, maxW);

    // ── Vertical layout ───────────────────────────────────────────────────────
    const lineHeight  = fontSize * (t.text.lineHeight ?? 1.35);
    const totalTextH  = lines.length * lineHeight;
    const boxPad      = t.container.background?.padding ?? { top: 0, right: 0, bottom: 0, left: 0 };
    const boxPadV     = boxPad.top + boxPad.bottom;
    const boxPadH     = boxPad.left + boxPad.right;
    const blockCenterY = H * t.container.positionY;
    const startY      = blockCenterY - (totalTextH + (isAliAbdaal ? boxPadV : 0)) / 2;

    // ── Block-level entry animation ───────────────────────────────────────────
    // Apply via ctx.save()/restore() around all drawing.
    ctx.save();

    // Fade in
    ctx.globalAlpha = easedBlock;

    // Subtle scale-up (0.94 → 1.0) while entering
    if (blockProgress < 1) {
      const scale   = lerp(0.94, 1.0, Easing.easeOutBack(clamp(blockProgress * 1.2, 0, 1)));
      const centerX = W * t.container.positionX;
      const centerY = blockCenterY;
      ctx.translate(centerX, centerY);
      ctx.scale(scale, scale);
      ctx.translate(-centerX, -centerY);
    }

    // ── Draw container background (Ali Abdaal pill box) ──────────────────────
    let captionBoxX = 0, captionBoxY = 0, captionBoxW = 0, captionBoxH = 0;

    if (isAliAbdaal && t.container.background) {
      const bg = t.container.background;
      const longestLineW = Math.max(...lines.map((l) =>
        l.reduce((acc, w, i) => acc + w.width + (i < l.length - 1 ? wordSpacing : 0), 0)
      ));
      captionBoxW = longestLineW + boxPadH;
      captionBoxH = totalTextH + boxPadV;
      captionBoxX = W * t.container.positionX - captionBoxW / 2;
      captionBoxY = startY;
      const radius = bg.borderRadius ?? 18;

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

    // ── Draw lines with animated word highlighting ─────────────────────────────
    lines.forEach((lineWords, lineIdx) => {
      const lineW = lineWords.reduce(
        (acc, w, i) => acc + w.width + (i < lineWords.length - 1 ? wordSpacing : 0),
        0
      );
      const lineY = startY + (isAliAbdaal ? boxPad.top : 0) + lineIdx * lineHeight + lineHeight / 2;
      let lineX   = W * t.container.positionX - lineW / 2;

      lineWords.forEach((word) => {
        const i           = word.idx;
        const isActive    = (i === activeWordIndex);
        const wasActive   = (i === activeWordIndex - 1); // just deactivated
        const activeColor   = t.activeWord?.color   || '#FFFF00';
        const inactiveColor = t.inactiveWord?.color || '#FFFFFF';

        // ── Per-word background (non-aliAbdaal, e.g. karaoke templates) ──────
        const wordStyle = word.isActive ? t.activeWord : t.inactiveWord;
        if (!isAliAbdaal && wordStyle?.background?.color) {
          const bg = wordStyle.background;
          const p  = bg.padding ?? { top: 4, right: 8, bottom: 4, left: 8 };
          const bgX = lineX - p.left;
          const bgY = lineY - fontSize / 2 - p.top;
          const bgW = word.width + p.left + p.right;
          const bgH = fontSize + p.top + p.bottom;

          let bgAlpha = word.isActive ? 1 : 0;

          // Smooth in for currently active word
          if (isActive) {
            bgAlpha = easedWord;
          }
          // Smooth out for previously active word (brief echo)
          else if (wasActive && wordProgress < 1) {
            bgAlpha = (1 - easedWord) * 0.4;
          }

          if (bgAlpha > 0.01) {
            ctx.save();
            ctx.globalAlpha = (ctx.globalAlpha ?? 1) * bgAlpha;
            ctx.fillStyle   = bg.color;
            ctx.beginPath();
            ctx.roundRect(bgX, bgY, bgW, bgH, bg.borderRadius ?? 6);
            ctx.fill();
            ctx.restore();
          }
        }

        // ── Shadow ────────────────────────────────────────────────────────────
        if (t.text.shadow) {
          ctx.save();
          ctx.shadowColor   = t.text.shadow.color;
          ctx.shadowBlur    = t.text.shadow.blur;
          ctx.shadowOffsetX = t.text.shadow.offsetX ?? 0;
          ctx.shadowOffsetY = t.text.shadow.offsetY ?? 0;
        }

        // ── Font per word ─────────────────────────────────────────────────────
        ctx.font = fontSpec(word.weight);

        // ── Animated fill color ───────────────────────────────────────────────
        let fillColor;

        if (isAliAbdaal) {
          // Ali Abdaal: "spoken so far" turns bold+white; smooth crossfade
          // on the exact word that just became active.
          if (isActive && wordProgress < 1) {
            fillColor = lerpColor(inactiveColor, activeColor, easedWord);
          } else {
            fillColor = word.fillColor;
          }
        } else {
          // Other templates: highlight only the currently-spoken word.
          if (isActive) {
            fillColor = lerpColor(inactiveColor, activeColor, easedWord);
          } else if (wasActive && wordProgress < 1) {
            // Brief echo: fade from active back to inactive
            fillColor = lerpColor(inactiveColor, activeColor, (1 - easedWord) * 0.45);
          } else {
            fillColor = inactiveColor;
          }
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
        ctx.fillStyle = fillColor;
        ctx.fillText(word.text, lineX, lineY);

        if (t.text.shadow) ctx.restore();

        lineX += word.width + wordSpacing;
      });
    });

    ctx.restore();

    // Return bounding box so callers can position a drag handle over the caption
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

  _wrapByWidth(measured, wordSpacing, maxW) {
    const lines = [];
    let current = [];
    let currentW = 0;

    for (const word of measured) {
      const addW = word.width + (current.length > 0 ? wordSpacing : 0);
      if (currentW + addW > maxW && current.length > 0) {
        lines.push(current);
        current  = [word];
        currentW = word.width;
      } else {
        current.push(word);
        currentW += addW;
      }
    }
    if (current.length > 0) lines.push(current);
    return lines;
  }

  _splitByCount(measured, n) {
    const lines = [];
    for (let i = 0; i < measured.length; i += n) {
      lines.push(measured.slice(i, i + n));
    }
    return lines;
  }
}

/**
 * Convenience: set up canvas for devicePixelRatio and return a scaled ctx.
 * Call once whenever the display size changes.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {number} displayWidth   — CSS pixel width
 * @param {number} displayHeight  — CSS pixel height
 * @returns {CanvasRenderingContext2D}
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
