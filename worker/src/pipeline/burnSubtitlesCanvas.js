/**
 * burnSubtitlesCanvas.js
 *
 * Frame-Accurate Canvas Subtitle Burner
 *
 * Produces video output 100% pixel-identical to the browser CanvasCaptionRenderer preview.
 *
 * Strategy (Continuous Frame-Stepping):
 *  1. Active Subtitle Interval: Renders at 30 fps evaluating exact mathematical easing
 *     and progress (bounce, scale pop, spotlight glow, splashWord, etc.).
 *  2. Idle Gaps: Outputs a single transparent frame with the gap duration in ffconcat.
 *  3. FFmpeg: Compiles transparent frames into RGBA overlay.mov and composites onto
 *     the original video stream with zero timing drift.
 */

import ffmpeg from 'fluent-ffmpeg';
import ffmpegStaticPath from 'ffmpeg-static';
import { createCanvas, registerFont } from 'canvas';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';

import { CanvasCaptionRenderer } from '../renderer/CanvasCaptionRenderer.js';
import { getTemplateDescriptor, applyStyleOverrides } from '../renderer/templateDescriptors.js';

ffmpeg.setFfmpegPath(ffmpegStaticPath);

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);
const FONTS_DIR  = path.resolve(__dirname, '../../assets/fonts');

// ─── Font Registration ────────────────────────────────────────────────────────
let _fontsRegistered = false;
function ensureFontsRegistered() {
  if (_fontsRegistered) return;
  _fontsRegistered = true;

  const fonts = [
    { file: 'Poppins-Bold.ttf',         family: 'Poppins',    weight: 'bold'   },
    { file: 'Anton-Regular.ttf',        family: 'Anton',      weight: 'normal' },
    { file: 'Anton-Regular.ttf',        family: 'Anton',      weight: '900'    },
    { file: 'Inter-Variable.ttf',       family: 'Inter',      weight: 'normal' },
    { file: 'Inter-Variable.ttf',       family: 'Inter',      weight: 'bold'   },
    { file: 'Montserrat-Variable.ttf',  family: 'Montserrat', weight: 'normal' },
    { file: 'Montserrat-Variable.ttf',  family: 'Montserrat', weight: 'bold'   },
    { file: 'Montserrat-Variable.ttf',  family: 'Montserrat', weight: '900'    },
  ];

  for (const { file, family, weight } of fonts) {
    const fullPath = path.join(FONTS_DIR, file);
    if (fs.existsSync(fullPath)) {
      try {
        registerFont(fullPath, { family, weight });
        console.log(`🔤 Registered font: ${family} (${weight}) ← ${file}`);
      } catch (err) {
        console.warn(`⚠️ Could not register font ${file}: ${err.message}`);
      }
    } else {
      console.warn(`⚠️ Font file not found: ${fullPath}`);
    }
  }
}

function fallbackWords(sub) {
  const tokens = String(sub.text || '').split(/\s+/).filter(Boolean);
  const start  = Number(sub.start) || 0;
  const end    = Math.max(start + 0.2, Number(sub.end) || start + 0.2);
  const dur    = end - start;
  return tokens.map((word, i) => ({
    word,
    start: start + (dur * i) / Math.max(tokens.length, 1),
    end:   i === tokens.length - 1 ? end : start + (dur * (i + 1)) / Math.max(tokens.length, 1),
  }));
}

function runFfmpeg(builder) {
  return new Promise((resolve, reject) => {
    builder
      .on('end', resolve)
      .on('error', (err) => reject(err))
      .run();
  });
}

/**
 * Burns word-level animated captions into a video using node-canvas + FFmpeg.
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

  console.log(`🖼️ Canvas renderer: ${VW}×${VH}, ${subtitles.length} subtitle blocks`);

  try {
    const concatLines = ['ffconcat version 1.0'];
    const canvas      = createCanvas(VW, VH);
    const ctx         = canvas.getContext('2d');
    let   frameIdx    = 0;

    // Blank transparent frame for gaps between subtitles
    ctx.clearRect(0, 0, VW, VH);
    const blankPngPath = path.join(tmpDir, 'blank.png');
    await fs.promises.writeFile(blankPngPath, canvas.toBuffer('image/png'));

    const FPS = 30;
    const DT  = 1 / FPS;
    let cursorTime = 0;
    let lastPngPath = null;

    // Sort subtitles chronologically
    const sortedSubs = [...subtitles].sort((a, b) => a.start - b.start);

    for (const sub of sortedSubs) {
      const themeKey    = sub.style?.theme || 'classic';
      const rawTemplate = getTemplateDescriptor(themeKey);
      const template    = applyStyleOverrides(rawTemplate, sub.style || {});
      const renderer    = new CanvasCaptionRenderer(template);

      const words        = Array.isArray(sub.words) && sub.words.length > 0
        ? sub.words
        : fallbackWords(sub);
      const subWithWords = { ...sub, words };

      const subStart = Math.max(0, Number(sub.start) || 0);
      const subEnd   = Math.max(subStart + 0.1, Number(sub.end) || subStart + 0.1);

      // Transparent gap before this subtitle
      if (subStart > cursorTime + 0.005) {
        const gap = subStart - cursorTime;
        concatLines.push(`file 'blank.png'`);
        concatLines.push(`duration ${gap.toFixed(6)}`);
        cursorTime = subStart;
      }

      // Render frames at 30 fps across the active subtitle duration
      for (let t = subStart; t < subEnd; t += DT) {
        // Find active word index at timestamp t
        let activeWordIdx = -1;
        for (let w = 0; w < words.length; w++) {
          const wEnd = words[w].end || (w < words.length - 1 ? words[w + 1].start : subEnd);
          if (t >= words[w].start && t <= wEnd) {
            activeWordIdx = w;
            break;
          }
        }
        if (activeWordIdx === -1) {
          for (let w = words.length - 1; w >= 0; w--) {
            if (t >= words[w].start) {
              activeWordIdx = w;
              break;
            }
          }
        }

        ctx.clearRect(0, 0, VW, VH);
        renderer.renderFrame(ctx, subWithWords, activeWordIdx, { width: VW, height: VH }, t);

        const buf     = canvas.toBuffer('image/png');
        const pngName = `f${String(frameIdx++).padStart(6, '0')}.png`;
        const pngPath = path.join(tmpDir, pngName);
        await fs.promises.writeFile(pngPath, buf);
        lastPngPath   = pngPath;

        concatLines.push(`file '${pngName}'`);
        concatLines.push(`duration ${DT.toFixed(6)}`);
        cursorTime = t + DT;
      }
    }

    // ffconcat requires the last file repeated without duration to flush the stream
    if (lastPngPath) {
      concatLines.push(`file '${path.basename(lastPngPath)}'`);
    } else {
      concatLines.push(`file 'blank.png'`);
    }

    const concatPath = path.join(tmpDir, 'captions.ffconcat');
    await fs.promises.writeFile(concatPath, concatLines.join('\n'), 'utf-8');
    console.log(`✅ Generated ${frameIdx} animated PNG frames at ${FPS} fps`);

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
    console.log('🎞️  Encoding lossless RGBA overlay video…');

    await runFfmpeg(
      ffmpeg()
        .input(concatPath)
        .inputOptions(['-f concat', '-safe 0'])
        .outputOptions([
          '-c:v qtrle',
          '-r 30',
          '-pix_fmt argb',
        ])
        .output(overlayPath)
    );

    console.log('✅ Overlay video generated');

    // ── PASS 2: Composite overlay onto original video ─────────────────────────
    console.log('🎬 Burning overlay onto video…');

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
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}
