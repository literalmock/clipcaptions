// End-to-end check of the export pipeline without Mongo or Redis:
// synthesises a 6s 720x1280 test video with ffmpeg, burns sample captions,
// probes the result and dumps a mid-caption frame as PNG.
// Usage: node scripts/render-smoke.mjs [outDir]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';
import { renderCaptionsWithFallback, probeVideo } from '../src/pipeline/renderCaptions.js';

const outDir = process.argv[2] || path.join(process.cwd(), 'tmp', 'smoke');
fs.mkdirSync(outDir, { recursive: true });
const input = path.join(outDir, 'source.mp4');

spawnSync(ffmpegPath, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=720x1280:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100',
  '-t', '6', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', input], { stdio: 'inherit' });

const captions = [
  { id: 'a', start: 0.5, end: 2.2, text: 'jahan log raaste ke momos', words: [
    { word: 'jahan', start: 0.5, end: 0.8 }, { word: 'log', start: 0.8, end: 1.05 }, { word: 'raaste', start: 1.05, end: 1.4 },
    { word: 'ke', start: 1.4, end: 1.55 }, { word: 'momos', start: 1.55, end: 2.2, effect: 'emphasize' } ] },
  { id: 'b', start: 2.5, end: 4.4, text: 'saste mein khate the, wahi ek brand', words: [
    { word: 'saste', start: 2.5, end: 2.8 }, { word: 'mein', start: 2.8, end: 3.0 }, { word: 'khate', start: 3.0, end: 3.3 }, { word: 'the,', start: 3.3, end: 3.5 },
    { word: 'wahi', start: 3.5, end: 3.75 }, { word: 'ek', start: 3.75, end: 3.9 }, { word: 'brand', start: 3.9, end: 4.4, effect: 'spotlight' } ] },
];

const template = process.env.TEMPLATE || 'hormozi';
const t0 = Date.now();
const out = await renderCaptionsWithFallback({
  inputPath: input,
  outputPath: path.join(outDir, `captioned-${template}.mp4`),
  captions,
  captionStyle: { template, animation: process.env.ANIM },
  onProgress: (p) => process.stdout.write(`\rprogress ${p}%   `),
});
console.log(`\nrendered in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
const info = await probeVideo(out);
console.log('output probe:', info);
const frame = path.join(outDir, `frame-${template}.png`);
spawnSync(ffmpegPath, ['-y', '-loglevel', 'error', '-ss', '1.7', '-i', out, '-frames:v', '1', frame], { stdio: 'inherit' });
console.log('frame:', frame);
