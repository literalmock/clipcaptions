// Per-frame draw time of each template at HD export size, so a heavy effect
// can't quietly slow down the worker. Run through the compare tool:
//
//   node tools/compare.js --bench [template ...]
//
// A template may take at most BUDGET_RATIO times as long as the slowest of
// the templates that existed before the premium set (BASELINE_TEMPLATES).

import { canvasLib, ensureFonts, SAMPLE_CAPTIONS } from '../test/helpers.js';
import { CaptionRenderer, makeViewport, TEMPLATE_IDS, groupWords, groupingFor } from '../src/index.js';

export const BASELINE_TEMPLATES = ['classic', 'viral', 'aliAbdaal', 'imanGadzhi', 'glowCaption', 'hormozi', 'boxed', 'minimal', 'editorial', 'neon'];
export const BUDGET_RATIO = 2;

const TIMES = [0.6, 1.0, 1.6, 2.0, 2.5, 3.0, 3.5, 3.9];
const SAMPLE_WORDS = SAMPLE_CAPTIONS.flatMap((c) => c.words);

function captionsFor(template) {
  const grouping = groupingFor({ template });
  return Object.keys(grouping).length ? groupWords(SAMPLE_WORDS, grouping) : SAMPLE_CAPTIONS;
}

/** Median milliseconds to draw one 1080x1920 frame of `template`. */
export function frameTime(template, { rounds = 5, width = 1080, height = 1920 } = {}) {
  ensureFonts();
  const canvas = canvasLib.createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const viewport = makeViewport(width, height);
  const scene = { captions: captionsFor(template), style: { template } };
  const renderer = new CaptionRenderer();
  const draw = (t) => { ctx.clearRect(0, 0, width, height); renderer.renderFrame(ctx, scene, t, viewport); };
  for (const t of TIMES) draw(t); // warm the layout cache and the font faces
  const samples = [];
  for (let r = 0; r < rounds; r++) {
    const t0 = performance.now();
    for (const t of TIMES) draw(t);
    samples.push((performance.now() - t0) / TIMES.length);
  }
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)];
}

/** Times every template; `budget` is BUDGET_RATIO x the slowest baseline template. */
export function benchTemplates(templates = TEMPLATE_IDS, options) {
  const times = Object.fromEntries([...new Set([...BASELINE_TEMPLATES, ...templates])].map((id) => [id, frameTime(id, options)]));
  const slowest = Math.max(...BASELINE_TEMPLATES.map((id) => times[id]));
  return { times, slowest, budget: slowest * BUDGET_RATIO };
}

export function printBench(templates) {
  const { times, slowest, budget } = benchTemplates(templates.length ? templates : TEMPLATE_IDS);
  console.log(`slowest baseline template: ${slowest.toFixed(2)} ms/frame, budget ${budget.toFixed(2)} ms/frame\n`);
  for (const [id, ms] of Object.entries(times)) {
    const flag = ms > budget ? '  OVER BUDGET' : '';
    console.log(`${id.padEnd(14)} ${ms.toFixed(2).padStart(7)} ms  ${(ms / slowest).toFixed(2)}x${flag}`);
  }
  return Object.values(times).every((ms) => ms <= budget);
}
