/**
 * CanvasCaptionRenderer.js
 *
 * A pixel-perfect, resolution-independent Canvas2D caption renderer.
 * Used by BOTH:
 *   - Browser preview  (via <canvas> overlay in VideoCanvas.jsx)
 *   - FFmpeg export    (via node-canvas in the worker pipeline)
 *
 * One renderer → identical output in preview and exported video.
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

// ─── Main renderer class ─────────────────────────────────────────────────────

export class CanvasCaptionRenderer {
  /**
   * @param {object} templateDescriptor  — from templateDescriptors.js
   */
  constructor(templateDescriptor) {
    this.template = templateDescriptor;
    this._fontReady = false;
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
   * @param {object} block           — active subtitle: { text, words: [{word,start,end}] }
   * @param {number} activeWordIndex — index of the currently spoken word (-1 = pre-roll)
   * @param {{ width: number, height: number }} displayDimensions
   *   The LOGICAL (CSS pixel) dimensions of the canvas (not canvas.width/height which
   *   accounts for dpr scaling). Pass displayW / displayH from VideoCanvas.
   */
  renderFrame(ctx, block, activeWordIndex, displayDimensions) {
    if (!block) return;

    const { width: W, height: H } = displayDimensions;
    const t = this.template;
    const isAliAbdaal = t.id === 'aliAbdaal';

    // ── Font ────────────────────────────────────────────────────────────────
    const fontSize = Math.round(H * t.text.fontSizeRatio);
    const fontSpec = (weight) => `${weight ?? t.text.fontWeight} ${fontSize}px "${t.text.fontFamily}", sans-serif`;
    ctx.font = fontSpec();
    ctx.textBaseline = 'middle';

    // ── Word list ────────────────────────────────────────────────────────────
    let wordObjs = Array.isArray(block.words) && block.words.length > 0
      ? block.words
      : this._fallbackWords(block);

    if (t.text.textTransform === 'uppercase') {
      wordObjs = wordObjs.map((w) => ({ ...w, word: w.word.toUpperCase() }));
    }

    // ── Measure words (active/inactive may differ in weight → measure both) ─
    const wordSpacing = W * (t.wordSpacingRatio ?? 0.012);
    const maxW = W * t.container.maxWidthRatio;

    const measured = wordObjs.map((w, i) => {
      const isActive = i <= activeWordIndex;  // "spoken so far" for Ali Abdaal
      const wordStyle = isActive ? t.activeWord : t.inactiveWord;
      const weight = (isAliAbdaal ? wordStyle?.fontWeight : t.text.fontWeight) ?? t.text.fontWeight;
      ctx.font = fontSpec(weight);
      const metrics = ctx.measureText(w.word);
      return {
        text:      w.word,
        width:     metrics.width,
        isActive,
        weight,
        fillColor: (isActive ? t.activeWord.color : t.inactiveWord.color),
      };
    });

    // Restore default font for layout
    ctx.font = fontSpec();

    // ── Line wrapping ────────────────────────────────────────────────────────
    const wpl = t.wordsPerLine || 0;
    const lines = wpl > 0
      ? this._splitByCount(measured, wpl)
      : this._wrapByWidth(measured, wordSpacing, maxW);

    // ── Vertical layout ──────────────────────────────────────────────────────
    const lineHeight = fontSize * (t.text.lineHeight ?? 1.35);
    const totalTextH = lines.length * lineHeight;

    // Ali Abdaal: include box padding in vertical budget
    const boxPad = t.container.background?.padding ?? { top: 0, right: 0, bottom: 0, left: 0 };
    const boxPadV = boxPad.top + boxPad.bottom;
    const boxPadH = boxPad.left + boxPad.right;

    // positionY is the CENTER of the caption block
    const blockCenterY = H * t.container.positionY;
    const startY = blockCenterY - (totalTextH + (isAliAbdaal ? boxPadV : 0)) / 2;

    // ── Draw container background (Ali Abdaal pill box) ──────────────────────
    let captionBoxX = 0, captionBoxY = 0, captionBoxW = 0, captionBoxH = 0;

    if (isAliAbdaal && t.container.background) {
      const bg = t.container.background;

      // Measure total text width of the longest line for box sizing
      const longestLineW = Math.max(...lines.map((l) =>
        l.reduce((acc, w, i) => acc + w.width + (i < l.length - 1 ? wordSpacing : 0), 0)
      ));

      captionBoxW = longestLineW + boxPadH;
      captionBoxH = totalTextH + boxPadV;
      captionBoxX = W * t.container.positionX - captionBoxW / 2;
      captionBoxY = startY;
      const radius = bg.borderRadius ?? 18;

      // Shadow
      if (bg.shadowBlur) {
        ctx.save();
        ctx.shadowColor = bg.shadowColor ?? 'rgba(0,0,0,0.18)';
        ctx.shadowBlur = bg.shadowBlur;
        ctx.shadowOffsetX = bg.shadowOffsetX ?? 0;
        ctx.shadowOffsetY = bg.shadowOffsetY ?? 4;
      }

      ctx.fillStyle = bg.color;
      ctx.beginPath();
      ctx.roundRect(captionBoxX, captionBoxY, captionBoxW, captionBoxH, radius);
      ctx.fill();

      if (bg.shadowBlur) ctx.restore();
    } else {
      // For non-box themes, compute bounds from lines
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

    // ── Draw lines ───────────────────────────────────────────────────────────
    lines.forEach((lineWords, lineIdx) => {
      const lineW = lineWords.reduce(
        (acc, w, i) => acc + w.width + (i < lineWords.length - 1 ? wordSpacing : 0),
        0
      );
      const lineY = startY + (isAliAbdaal ? boxPad.top : 0) + lineIdx * lineHeight + lineHeight / 2;
      let lineX = W * t.container.positionX - lineW / 2;

      lineWords.forEach((word) => {
        const wordStyle = word.isActive ? t.activeWord : t.inactiveWord;

        // Per-word background box (non-aliAbdaal themes that need it)
        if (!isAliAbdaal && wordStyle?.background?.color) {
          const bg = wordStyle.background;
          const p = bg.padding ?? { top: 4, right: 8, bottom: 4, left: 8 };
          const bgX = lineX - p.left;
          const bgY = lineY - fontSize / 2 - p.top;
          const bgW = word.width + p.left + p.right;
          const bgH = fontSize + p.top + p.bottom;
          ctx.fillStyle = bg.color;
          ctx.beginPath();
          ctx.roundRect(bgX, bgY, bgW, bgH, bg.borderRadius ?? 6);
          ctx.fill();
        }

        // Shadow
        if (t.text.shadow) {
          ctx.save();
          ctx.shadowColor  = t.text.shadow.color;
          ctx.shadowBlur   = t.text.shadow.blur;
          ctx.shadowOffsetX = t.text.shadow.offsetX ?? 0;
          ctx.shadowOffsetY = t.text.shadow.offsetY ?? 0;
        }

        // Set font weight per word (for aliAbdaal bold/normal switch)
        ctx.font = fontSpec(word.weight);

        // Stroke
        if (t.text.stroke) {
          ctx.strokeStyle = t.text.stroke.color;
          ctx.lineWidth   = H * t.text.stroke.widthRatio;
          ctx.lineJoin    = 'round';
          ctx.miterLimit  = 2;
          ctx.strokeText(word.text, lineX, lineY);
        }

        // Fill
        ctx.fillStyle = word.fillColor;
        ctx.fillText(word.text, lineX, lineY);

        if (t.text.shadow) ctx.restore();

        lineX += word.width + wordSpacing;
      });
    });

    // Return bounding box so callers can position a drag handle over the caption
    return { x: captionBoxX, y: captionBoxY, w: captionBoxW, h: captionBoxH };
  }

  // ─── Private helpers ────────────────────────────────────────────────────────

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
