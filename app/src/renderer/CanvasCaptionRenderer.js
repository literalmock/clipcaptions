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
 * 'progressive' (Ali Abdaal / Kalakar):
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
  Montserrat: { url: 'https://fonts.googleapis.com/css2?family=Montserrat:ital,wght@0,300;0,400;0,600;0,700;0,800;1,300;1,400;1,600;1,700;1,800&display=swap', weights: [300, 400, 600, 700, 800], ital: true },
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
    let wordObjs = Array.isArray(block.words) && block.words.length > 0
      ? block.words
      : this._fallbackWords(block);

    if (t.text.textTransform === 'uppercase') {
      wordObjs = wordObjs.map((w) => ({ ...w, word: w.word.toUpperCase() }));
    }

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

    // ── Line wrapping ─────────────────────────────────────────────────────────
    let lines;
    if (t.forceSingleLine) {
      lines = [measured];
    } else {
      const wpl = t.wordsPerLine || 0;
      lines = wpl > 0
        ? this._splitByCount(measured, wpl)
        : this._wrapByWidth(measured, wordSpacing, maxW);
    }

    // ── Post-wrap auto-shrink: shrink font if ANY line still exceeds maxW ─────────
    // This catches long individual words or high letter-spacing that bypass wrapping.
    if (!t.forceSingleLine && lines.length > 0) {
      const longestW = Math.max(...lines.map((l) =>
        l.reduce((a, w, i) => a + w.width + (i < l.length - 1 ? wordSpacing : 0), 0)
      ));
      if (longestW > maxW) {
        const minFS = Math.round(H * (t.minFontSizeRatio ?? 0.018));
        fontSize = Math.max(minFS, Math.floor(fontSize * (maxW / longestW)));
        // Re-measure and re-wrap with the shrunk font
        ctx.font = fontSpec(measureWeight);
        const remeasured = wordObjs.map((w, i) => ({
          text: w.word, width: ctx.measureText(w.word).width, idx: i,
        }));
        ctx.font = fontSpec();
        const wpl2 = t.wordsPerLine || 0;
        lines = wpl2 > 0
          ? this._splitByCount(remeasured, wpl2)
          : this._wrapByWidth(remeasured, wordSpacing, maxW);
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

        // ── Apply font + opacity (outer save wraps everything) ───────────────
        ctx.font = fontSpec(wordWeight);
        ctx.save();
        if (wordOpacity < 1.0) {
          ctx.globalAlpha = (ctx.globalAlpha ?? 1) * wordOpacity;
        }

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
