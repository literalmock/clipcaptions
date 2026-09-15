// Burns captions into a video with the shared caption engine.
//
// One ffmpeg process: the source video is input 0, a raw BGRA stream rendered
// by node-canvas is input 1 (stdin), composited with overlay=alpha=premultiplied
// (node-canvas raw buffers are premultiplied). No PNGs, no temp frames.

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpegPath from 'ffmpeg-static';
import ffmpeg from 'fluent-ffmpeg';
import { createCanvas, registerFont } from 'canvas';
import { CaptionRenderer, makeViewport, sortCaptions, registerFontsInNode, resolveStyle, exitTail, visibleCaptionsAt } from '../../../packages/caption-engine/src/index.js';

ffmpeg.setFfmpegPath(ffmpegPath);

const here = path.dirname(fileURLToPath(import.meta.url));
const FONTS_DIR = path.resolve(here, '../../../packages/caption-engine/fonts');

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

const writeFrame = (stdin, buf) =>
  new Promise((resolve, reject) => {
    if (stdin.destroyed) return reject(new Error('ffmpeg stdin closed'));
    const ok = stdin.write(buf);
    if (ok) return resolve();
    const onDrain = () => { cleanup(); resolve(); };
    const onError = (e) => { cleanup(); reject(e); };
    const cleanup = () => { stdin.off('drain', onDrain); stdin.off('error', onError); };
    stdin.once('drain', onDrain);
    stdin.once('error', onError);
  });

function ffmpegArgs({ inputPath, outputPath, width, height, fps, audioCodec }) {
  return [
    '-y', '-hide_banner', '-loglevel', 'error', '-nostats',
    '-i', inputPath,
    '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${width}x${height}`, '-r', String(fps), '-i', 'pipe:0',
    '-filter_complex', `[0:v][1:v]overlay=0:0:alpha=premultiplied:eof_action=pass:shortest=0[v]`,
    '-map', '[v]', '-map', '0:a?',
    '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p',
    '-c:a', audioCodec, ...(audioCodec === 'aac' ? ['-b:a', '192k'] : []),
    '-movflags', '+faststart',
    outputPath,
  ];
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
export async function renderCaptions({ inputPath, outputPath, captions, captionStyle, onProgress, probe, audioCodec = 'copy' }) {
  ensureFonts();
  const info = probe || (await probeVideo(inputPath));
  const { width, height, fps } = info;
  const out = outputPath || inputPath.replace(path.extname(inputPath), `_captioned.mp4`);
  const sorted = sortCaptions(captions || []);
  const scene = { captions: sorted, style: captionStyle || {} };
  const tail = exitTail(resolveStyle(scene.style));
  const totalFrames = Math.max(1, Math.ceil(info.duration * fps));

  console.log(`🖼️  Caption render: ${width}×${height} @ ${fps.toFixed(2)}fps, ${totalFrames} frames, ${sorted.length} captions`);

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const viewport = makeViewport(width, height);
  const renderer = new CaptionRenderer();
  const blank = Buffer.alloc(width * height * 4);

  const proc = spawn(ffmpegPath, ffmpegArgs({ inputPath, outputPath: out, width, height, fps, audioCodec }), { stdio: ['pipe', 'ignore', 'pipe'] });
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
      const t = i / fps;
      let buf = blank;
      if (visibleCaptionsAt(sorted, t, tail).length > 0) {
        ctx.clearRect(0, 0, width, height);
        renderer.renderFrame(ctx, scene, t, viewport);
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
