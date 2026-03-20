/**
 * burnSubtitlesCanvas.js
 *
 * Efficient canvas-based subtitle burner using a two-pass strategy:
 *
 * Pass 1: Generate PNG frames for each word-level state (node-canvas)
 *         → Write an ffconcat file describing each frame's duration
 *         → ffmpeg encodes one transparent overlay video (RGBA)
 *
 * Pass 2: Single overlay composite: video + overlay_video → output
 *
 * This approach:
 *  - Uses only 2 ffmpeg invocations regardless of caption count
 *  - Produces pixel-identical output to CanvasCaptionRenderer (browser preview)
 *  - Properly handles transparency via PNG → qtrle or utvideo codec
 */

import ffmpeg from 'fluent-ffmpeg';
import ffmpegStaticPath from 'ffmpeg-static';
import { createCanvas } from 'canvas';
import fs from 'fs';
import path from 'path';
import os from 'os';

ffmpeg.setFfmpegPath(ffmpegStaticPath);

// ─── Template descriptors (inline copy, avoids cross-package ESM import) ──────
const TEMPLATE_DESCRIPTORS = {
  classic: {
    id: 'classic',
    container: { positionY: 0.88, positionX: 0.5, maxWidthRatio: 0.85 },
    text: { fontFamily: 'Arial', fontWeight: '700', fontSizeRatio: 0.048, color: '#FFFFFF', textTransform: 'none', lineHeight: 1.35, stroke: { color: '#000000', widthRatio: 0.003 }, shadow: { color: 'rgba(0,0,0,0.85)', blur: 8, offsetX: 0, offsetY: 3 } },
    wordSpacingRatio: 0.012, wordsPerLine: 0,
    activeWord:   { color: '#FFFFFF', fontWeight: '700', background: null },
    inactiveWord: { color: '#FFFFFF', fontWeight: '700', background: null },
  },
  viral: {
    id: 'viral',
    container: { positionY: 0.88, positionX: 0.5, maxWidthRatio: 0.88 },
    text: { fontFamily: 'Arial', fontWeight: '900', fontSizeRatio: 0.066, color: '#FFE600', textTransform: 'uppercase', lineHeight: 1.25, stroke: { color: '#000000', widthRatio: 0.005 }, shadow: { color: 'rgba(0,0,0,0.9)', blur: 10, offsetX: 2, offsetY: 4 } },
    wordSpacingRatio: 0.016, wordsPerLine: 2,
    activeWord:   { color: '#FFE600', fontWeight: '900', background: null },
    inactiveWord: { color: '#FFFFFF', fontWeight: '900', background: null },
  },
  mrbeast: {
    id: 'mrbeast',
    container: { positionY: 0.88, positionX: 0.5, maxWidthRatio: 0.88 },
    text: { fontFamily: 'Arial', fontWeight: '900', fontSizeRatio: 0.070, color: '#FFFFFF', textTransform: 'uppercase', lineHeight: 1.2, stroke: { color: '#000000', widthRatio: 0.006 }, shadow: { color: 'rgba(0,0,0,0.7)', blur: 8, offsetX: 3, offsetY: 3 } },
    wordSpacingRatio: 0.018, wordsPerLine: 1,
    activeWord:   { color: '#00FF00', fontWeight: '900', background: null },
    inactiveWord: { color: '#FFFFFF', fontWeight: '900', background: null },
  },
  aliAbdaal: {
    id: 'aliAbdaal',
    container: {
      positionY: 0.88, positionX: 0.5, maxWidthRatio: 0.88,
      background: { color: '#FFFFFF', borderRadius: 18, padding: { top: 14, right: 26, bottom: 14, left: 26 }, shadowColor: 'rgba(0,0,0,0.18)', shadowBlur: 20, shadowOffsetY: 4 },
    },
    text: { fontFamily: 'Arial', fontWeight: '700', fontSizeRatio: 0.048, color: '#111111', textTransform: 'none', lineHeight: 1.35, stroke: null, shadow: null },
    wordSpacingRatio: 0.012, wordsPerLine: 0,
    activeWord:   { color: '#111111', fontWeight: '700', background: null },
    inactiveWord: { color: '#9CA3AF', fontWeight: '400', background: null },
  },
};

const getTemplate = (themeKey) => TEMPLATE_DESCRIPTORS[themeKey] || TEMPLATE_DESCRIPTORS.classic;

function applyStyleOverrides(template, st) {
  if (!st) return template;
  const result = {
    ...template,
    container: { ...template.container },
    text: { ...template.text },
    activeWord: { ...template.activeWord },
    inactiveWord: { ...template.inactiveWord }
  };
  if (st.xPct !== undefined) result.container.positionX = st.xPct;
  if (st.yPct !== undefined) result.container.positionY = st.yPct;
  if (st.fontSize !== undefined) result.text.fontSizeRatio = st.fontSize / 1000;
  if (st.fontFamily) result.text.fontFamily = st.fontFamily;
  if (st.color) {
    result.text.color = st.color;
    if (template.id !== 'aliAbdaal') {
      result.activeWord.color = st.color;
      result.inactiveWord.color = st.color;
    }
  }
  if (st.stroke) {
    if (!result.text.stroke) result.text.stroke = { widthRatio: 0.003 };
    result.text.stroke.color = st.stroke;
  }
  return result;
}

// ─── Canvas drawing helpers ───────────────────────────────────────────────────

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** Renders one caption state onto the canvas (fully transparent background). */
function renderCaptionFrame(canvas, template, words, activeWordIdx) {
  const W = canvas.width;
  const H = canvas.height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);

  const t = template;
  const isAliAbdaal = t.id === 'aliAbdaal';
  const fontSize = Math.round(H * t.text.fontSizeRatio);
  const fontSpec = (weight) => `${weight ?? t.text.fontWeight} ${fontSize}px ${t.text.fontFamily}`;
  const wordSpacing = W * (t.wordSpacingRatio ?? 0.012);
  const maxW = W * t.container.maxWidthRatio;

  let wordObjs = words;
  if (t.text.textTransform === 'uppercase') {
    wordObjs = words.map((w) => ({ ...w, word: w.word.toUpperCase() }));
  }

  // Measure words
  const measured = wordObjs.map((w, i) => {
    const isActive = i <= activeWordIdx;
    const wordStyle = isActive ? t.activeWord : t.inactiveWord;
    const weight = (isAliAbdaal ? wordStyle?.fontWeight : t.text.fontWeight) ?? t.text.fontWeight;
    ctx.font = fontSpec(weight);
    ctx.textBaseline = 'middle';
    return { text: w.word, width: ctx.measureText(w.word).width, isActive, weight, fillColor: isActive ? t.activeWord.color : t.inactiveWord.color };
  });

  // Line wrapping
  const wpl = t.wordsPerLine || 0;
  let lines = [];
  if (wpl > 0) {
    for (let i = 0; i < measured.length; i += wpl) lines.push(measured.slice(i, i + wpl));
  } else {
    let current = [], currentW = 0;
    for (const word of measured) {
      const addW = word.width + (current.length > 0 ? wordSpacing : 0);
      if (currentW + addW > maxW && current.length > 0) { lines.push(current); current = [word]; currentW = word.width; }
      else { current.push(word); currentW += addW; }
    }
    if (current.length > 0) lines.push(current);
  }

  const lineHeight = fontSize * (t.text.lineHeight ?? 1.35);
  const totalTextH = lines.length * lineHeight;
  const boxPad = t.container.background?.padding ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const boxPadV = boxPad.top + boxPad.bottom;
  const boxPadH = boxPad.left + boxPad.right;
  const startY = H * t.container.positionY - (totalTextH + (isAliAbdaal ? boxPadV : 0)) / 2;

  // Draw container background (Ali Abdaal pill)
  if (isAliAbdaal && t.container.background) {
    const bg = t.container.background;
    const longestLineW = Math.max(...lines.map((l) => l.reduce((a, w, i) => a + w.width + (i < l.length - 1 ? wordSpacing : 0), 0)));
    const boxW = longestLineW + boxPadH;
    const boxH = totalTextH + boxPadV;
    const boxX = W * t.container.positionX - boxW / 2;

    if (bg.shadowBlur) {
      ctx.save();
      ctx.shadowColor = bg.shadowColor ?? 'rgba(0,0,0,0.18)';
      ctx.shadowBlur = bg.shadowBlur;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = bg.shadowOffsetY ?? 4;
    }
    ctx.fillStyle = bg.color;
    roundRectPath(ctx, boxX, startY, boxW, boxH, bg.borderRadius ?? 18);
    ctx.fill();
    if (bg.shadowBlur) ctx.restore();
  }

  // Draw text
  lines.forEach((lineWords, lineIdx) => {
    const lineW = lineWords.reduce((a, w, i) => a + w.width + (i < lineWords.length - 1 ? wordSpacing : 0), 0);
    const lineY = startY + (isAliAbdaal ? boxPad.top : 0) + lineIdx * lineHeight + lineHeight / 2;
    let lineX = W * t.container.positionX - lineW / 2;

    lineWords.forEach((word) => {
      ctx.font = fontSpec(word.weight);
      ctx.textBaseline = 'middle';

      if (t.text.shadow) {
        ctx.save();
        ctx.shadowColor = t.text.shadow.color;
        ctx.shadowBlur = t.text.shadow.blur;
        ctx.shadowOffsetX = t.text.shadow.offsetX ?? 0;
        ctx.shadowOffsetY = t.text.shadow.offsetY ?? 0;
      }
      if (t.text.stroke) {
        ctx.strokeStyle = t.text.stroke.color;
        ctx.lineWidth = H * t.text.stroke.widthRatio;
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        ctx.strokeText(word.text, lineX, lineY);
      }
      ctx.fillStyle = word.fillColor;
      ctx.fillText(word.text, lineX, lineY);
      if (t.text.shadow) ctx.restore();

      lineX += word.width + wordSpacing;
    });
  });
}

// ─── Word-level time segments ─────────────────────────────────────────────────

function fallbackWords(sub) {
  const tokens = String(sub.text || '').split(/\s+/).filter(Boolean);
  const start = sub.start || 0;
  const end = Math.max(start + 0.2, sub.end || start + 0.2);
  const dur = end - start;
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
  let cursor = sub.start;

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.start > cursor + 0.01) {
      segments.push({ start: cursor, end: w.start, activeWordIdx: i - 1 });
      cursor = w.start;
    }
    const nextStart = i < words.length - 1 ? words[i + 1].start : sub.end;
    const endBound = Math.max(w.start + 0.02, Math.min(nextStart, sub.end));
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
 * @param {string} videoPath
 * @param {object[]} subtitles   — caption blocks with .words, .start, .end, .style
 * @param {{ width: number, height: number }} videoDimensions
 * @returns {Promise<string>}    — path to output video
 */
export async function burnSubtitlesCanvas(videoPath, subtitles, videoDimensions) {
  const { width: VW, height: VH } = videoDimensions;
  const tmpDir = path.join(os.tmpdir(), `qs_canvas_${Date.now()}`);
  fs.mkdirSync(tmpDir, { recursive: true });

  console.log(`🖼️  Starting canvas render: ${VW}×${VH}, ${subtitles.length} subtitle blocks`);

  try {
    // ── PASS 1: Generate PNGs + ffconcat file ─────────────────────────────────
    const concatLines = ['ffconcat version 1.0'];
    const canvas = createCanvas(VW, VH);
    const ctx = canvas.getContext('2d');
    let frameIdx = 0;
    let lastPngPath = null;
    let lastPngHash = null;

    // Generate a single blank transparent PNG to be used for gaps
    ctx.clearRect(0, 0, VW, VH);
    const blankPngPath = path.join(tmpDir, 'blank.png');
    fs.writeFileSync(blankPngPath, canvas.toBuffer('image/png'));

    let cursorTime = 0;

    for (const sub of subtitles) {
      const themeKey = sub.style?.theme || 'classic';
      const rawTemplate = getTemplate(themeKey);
      const template = applyStyleOverrides(rawTemplate, sub.style);

      const words = Array.isArray(sub.words) && sub.words.length > 0
        ? sub.words : fallbackWords(sub);
      const subWithWords = { ...sub, words };
      const segments = buildWordSegments(subWithWords);

      // Pad transparent gap before this subtitle starts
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
        if (duration < 0.01) {
          cursorTime = seg.end;
          continue;
        }

        renderCaptionFrame(canvas, template, words, seg.activeWordIdx);
        const buf = canvas.toBuffer('image/png');
        const hash = buf.length; // cheap change-detection

        // Dedup consecutive identical frames
        let pngPath;
        if (hash === lastPngHash && lastPngPath) {
          pngPath = lastPngPath; // reuse previous file
        } else {
          pngPath = path.join(tmpDir, `f${(frameIdx++).toString().padStart(5, '0')}.png`);
          fs.writeFileSync(pngPath, buf);
          lastPngPath = pngPath;
          lastPngHash = hash;
        }

        concatLines.push(`file '${path.basename(pngPath)}'`);
        concatLines.push(`duration ${duration.toFixed(6)}`);
        cursorTime = seg.end;
      }
    }

    // ffconcat needs the last file repeated without duration to flush the last frame
    if (lastPngPath) concatLines.push(`file '${path.basename(lastPngPath)}'`);

    const concatPath = path.join(tmpDir, 'captions.ffconcat');
    fs.writeFileSync(concatPath, concatLines.join('\n'), 'utf-8');
    console.log(`✅ Generated ${frameIdx} unique PNG frames, ${concatLines.length} concat entries`);

    const outputPath = videoPath.replace(
      path.extname(videoPath),
      `_captioned${path.extname(videoPath)}`
    );

    if (frameIdx === 0) {
      console.log('⚠️ No visible captions generated, copying original video...');
      await runFfmpeg(
        ffmpeg()
          .input(videoPath)
          .outputOptions(['-c copy'])
          .output(outputPath)
      );
      return outputPath;
    }

    // ── PASS 1b: Build overlay video from PNGs ────────────────────────────────
    const overlayPath = path.join(tmpDir, 'overlay.mov');

    await runFfmpeg(
      ffmpeg()
        .input(concatPath)
        .inputOptions(['-f concat', '-safe 0'])
        .outputOptions([
          '-c:v qtrle',     // QuickTime RLE — lossless RGBA (fully transparent background supported)
          '-r 30',
          '-pix_fmt argb',
        ])
        .output(overlayPath)
    );

    console.log('✅ Overlay video generated');

    // ── PASS 2: Composite overlay onto original video ─────────────────────────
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
          '-crf 18',
          '-pix_fmt yuv420p',
          '-movflags +faststart',
        ])
        .output(outputPath)
    );

    console.log(`✅ Canvas subtitle burn complete → ${outputPath}`);
    return outputPath;
  } finally {
    // Clean up tmp dir
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}
