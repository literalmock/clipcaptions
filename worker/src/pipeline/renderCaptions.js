// Burns captions into a video with the shared caption engine.
//
// One ffmpeg process: the source video is input 0, a raw BGRA stream rendered
// by node-canvas is input 1 (stdin), composited with overlay=alpha=premultiplied
// (node-canvas raw buffers are premultiplied). No PNGs, no temp frames.
//
// Only the band the captions occupy is streamed, not the whole frame. Captions
// cover a few percent of a vertical video, so sending full frames meant ~19GB
// of pipe traffic for a 45s clip and an alpha blend over every pixel.

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpegPath from 'ffmpeg-static';
import ffmpeg from 'fluent-ffmpeg';
import { FFPROBE_BIN } from '../config/binaries.js';
import { createCanvas, registerFont } from 'canvas';
import { CaptionRenderer, makeViewport, sortCaptions, registerFontsInNode, resolveStyle, exitTail, visibleCaptionsAt } from '../../../packages/caption-engine/src/index.js';

ffmpeg.setFfmpegPath(ffmpegPath);
ffmpeg.setFfprobePath(FFPROBE_BIN);

const here = path.dirname(fileURLToPath(import.meta.url));
const FONTS_DIR = path.resolve(here, '../../../packages/caption-engine/fonts');

// Captions animate, so the drawn box moves. Pad the band by this much of the
// frame height on each side to cover slides, scale-up and glow.
const BAND_PAD_Y = 0.07;
const BAND_PAD_X = 0.03;
// Motion reads fine at 30fps and the source is often 50 or 60. Fewer overlay
// frames is proportionally less drawing, less pipe traffic and less blending.
const MAX_OVERLAY_FPS = 30;

let fontsReady = false;
export function ensureFonts() {
  if (fontsReady) return;
  fontsReady = true;
  const missing = registerFontsInNode(registerFont, FONTS_DIR, existsSync);
  if (missing.length) console.warn(`⚠️ Missing caption fonts: ${missing.join(', ')}`);
}

export const probeVideo = (videoPath) =>
  new Promise((resolve, reject) => {
    ffmpeg.ffprobe(videoPath, (err, meta) => {
      if (err) return reject(err);
      const stream = meta.streams.find((s) => s.codec_type === 'video');
      const [num, den] = String(stream?.r_frame_rate || '30/1').split('/').map(Number);
      const fps = den ? num / den : 30;
      const rotated = Math.abs(Number(stream?.tags?.rotate || 0)) % 180 === 90 ||
        (stream?.side_data_list || []).some((s) => Math.abs(Number(s.rotation || 0)) % 180 === 90);
      const width = rotated ? stream?.height : stream?.width;
      const height = rotated ? stream?.width : stream?.height;
      resolve({
        width: width || 1920,
        height: height || 1080,
        fps: Number.isFinite(fps) && fps > 0 ? Math.min(fps, 60) : 30,
        duration: Number(meta.format?.duration) || Number(stream?.duration) || 0,
        hasAudio: meta.streams.some((s) => s.codec_type === 'audio'),
      });
    });
  });

// Union of every box the captions draw into, found by laying them out on a
// throwaway canvas. Layout is pure maths, so an 8x8 bitmap returns the same
// boxes as a full frame at a fraction of the cost.
export function captionBand(scene, viewport, tail) {
  const probe = createCanvas(8, 8).getContext('2d');
  const renderer = new CaptionRenderer();
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

  for (const caption of scene.captions) {
    const span = Math.max(caption.end - caption.start, 0.05);
    for (const frac of [0.02, 0.25, 0.5, 0.75, 0.98]) {
      for (const b of renderer.renderFrame(probe, scene, caption.start + span * frac, viewport)) {
        minX = Math.min(minX, b.x); minY = Math.min(minY, b.y);
        maxX = Math.max(maxX, b.x + b.w); maxY = Math.max(maxY, b.y + b.h);
      }
    }
  }
  if (!Number.isFinite(minX)) return null;

  const padX = viewport.width * BAND_PAD_X;
  const padY = viewport.height * BAND_PAD_Y;
  const x = Math.max(0, Math.floor((minX - padX) / 2) * 2);
  const y = Math.max(0, Math.floor((minY - padY) / 2) * 2);
  const w = Math.min(viewport.width - x, Math.ceil((maxX + padX - x) / 2) * 2);
  const h = Math.min(viewport.height - y, Math.ceil((maxY + padY - y) / 2) * 2);
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

const writeFrame = (stdin, buf) =>
  new Promise((resolve, reject) => {
    if (stdin.destroyed) return reject(new Error('ffmpeg stdin closed'));
    if (stdin.write(buf)) return resolve();
    const onDrain = () => { cleanup(); resolve(); };
    const onError = (e) => { cleanup(); reject(e); };
    const cleanup = () => { stdin.off('drain', onDrain); stdin.off('error', onError); };
    stdin.once('drain', onDrain);
    stdin.once('error', onError);
  });

function ffmpegArgs({ inputPath, outputPath, band, overlayFps, audioCodec, preset, crf }) {
  return [
    '-y', '-hide_banner', '-loglevel', 'error', '-nostats',
    '-i', inputPath,
    '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${band.w}x${band.h}`, '-r', String(overlayFps), '-i', 'pipe:0',
    '-filter_complex', `[0:v][1:v]overlay=${band.x}:${band.y}:alpha=premultiplied:eof_action=pass:shortest=0[v]`,
    '-map', '[v]', '-map', '0:a?',
    '-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-pix_fmt', 'yuv420p',
    '-c:a', audioCodec, ...(audioCodec === 'aac' ? ['-b:a', '192k'] : []),
    '-movflags', '+faststart',
    outputPath,
  ];
}

const copyArgs = (inputPath, outputPath) => [
  '-y', '-hide_banner', '-loglevel', 'error', '-nostats',
  '-i', inputPath, '-c', 'copy', '-movflags', '+faststart', outputPath,
];

function run(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    proc.stderr.on('data', (d) => { err += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${err.trim().slice(-400)}`))));
  });
}

/**
 * @param {object} opts
 * @param {string} opts.inputPath
 * @param {string} [opts.outputPath]
 * @param {object[]} opts.captions        caption blocks (engine shape)
 * @param {object} [opts.captionStyle]    flat global style overrides
 * @param {(pct:number)=>void} [opts.onProgress]
 * @param {{width:number,height:number,fps:number,duration:number}} [opts.probe]
 */
export async function renderCaptions({
  inputPath, outputPath, captions, captionStyle, onProgress, probe,
  audioCodec = 'copy', preset = 'veryfast', crf = 20,
}) {
  ensureFonts();
  const info = probe || (await probeVideo(inputPath));
  const { width, height } = info;
  const out = outputPath || inputPath.replace(path.extname(inputPath), `_captioned.mp4`);
  const sorted = sortCaptions(captions || []);
  const scene = { captions: sorted, style: captionStyle || {} };
  const tail = exitTail(resolveStyle(scene.style));
  const viewport = makeViewport(width, height);

  const band = sorted.length ? captionBand(scene, viewport, tail) : null;
  if (!band) {
    console.log('⚠️  No captions to draw, copying streams');
    await run(copyArgs(inputPath, out));
    onProgress?.(100);
    return out;
  }

  const overlayFps = Math.min(info.fps, MAX_OVERLAY_FPS);
  const totalFrames = Math.max(1, Math.ceil(info.duration * overlayFps));
  const saving = 100 - Math.round((100 * band.w * band.h) / (width * height));
  console.log(`🖼️  Caption render: ${width}×${height}, band ${band.w}×${band.h} at ${band.x},${band.y} (${saving}% less pixels), ${totalFrames} frames @ ${overlayFps}fps`);

  const canvas = createCanvas(band.w, band.h);
  const ctx = canvas.getContext('2d');
  const renderer = new CaptionRenderer();
  const blank = Buffer.alloc(band.w * band.h * 4);

  const proc = spawn(ffmpegPath, ffmpegArgs({ inputPath, outputPath: out, band, overlayFps, audioCodec, preset, crf }), { stdio: ['pipe', 'ignore', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr += d.toString(); if (stderr.length > 20000) stderr = stderr.slice(-20000); });
  const exit = new Promise((resolve, reject) => {
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${stderr.trim().split('\n').slice(-5).join(' | ')}`))));
  });
  proc.stdin.on('error', () => {});

  let drawn = 0;
  let lastPct = -1;
  try {
    for (let i = 0; i < totalFrames; i++) {
      const t = i / overlayFps;
      let buf = blank;
      if (visibleCaptionsAt(sorted, t, tail).length > 0) {
        ctx.clearRect(0, 0, band.w, band.h);
        // The band is a window onto the full frame, so shift the origin and let
        // the renderer keep working in full-frame coordinates.
        ctx.setTransform(1, 0, 0, 1, -band.x, -band.y);
        renderer.renderFrame(ctx, scene, t, viewport);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        buf = canvas.toBuffer('raw');
        drawn++;
      }
      await writeFrame(proc.stdin, buf);
      const pct = Math.floor((i / totalFrames) * 100);
      if (onProgress && pct !== lastPct && pct % 2 === 0) { lastPct = pct; onProgress(pct); }
    }
    proc.stdin.end();
  } catch (err) {
    proc.kill('SIGKILL');
    throw err;
  }
  await exit;
  console.log(`✅ Caption render complete: ${drawn}/${totalFrames} frames carried captions → ${out}`);
  return out;
}

// Retries once with AAC when the source audio cannot be stream-copied into mp4.
export async function renderCaptionsWithFallback(opts) {
  try {
    return await renderCaptions({ ...opts, audioCodec: 'copy' });
  } catch (err) {
    if (!/audio|codec|aac|opus|pcm|Could not write header/i.test(err.message)) throw err;
    console.warn(`⚠️ Audio stream copy failed (${err.message.slice(0, 120)}), re-encoding audio as AAC`);
    return renderCaptions({ ...opts, audioCodec: 'aac' });
  }
}
