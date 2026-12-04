// Renders every template at a few timestamps into one PNG for eyeballing.
// Usage: node test/contact-sheet.js [out.png] [template ...]
import { writeFileSync } from 'node:fs';
import { canvasLib, ensureFonts, SAMPLE_CAPTIONS } from './helpers.js';
import { CaptionRenderer, makeViewport, TEMPLATE_IDS, ANIMATION_PRESETS, groupWords, groupingFor } from '../src/index.js';

ensureFonts();
const out = process.argv[2] || '/tmp/contact-sheet.png';
const only = process.argv.slice(3);
const templates = only.length ? only : TEMPLATE_IDS;
const times = [0.75, 1.55, 3.75];
const CW = 360, CH = 640, PAD = 8;

const sheet = canvasLib.createCanvas((CW + PAD) * times.length + PAD, (CH + PAD) * templates.length + PAD);
const sctx = sheet.getContext('2d');
sctx.fillStyle = '#111';
sctx.fillRect(0, 0, sheet.width, sheet.height);

// Templates with their own grouping (one word at a time, say) are shown with
// the sample words regrouped their way, as a project using them would be.
const SAMPLE_WORDS = SAMPLE_CAPTIONS.flatMap((c) => c.words);
const captionsFor = (template) => {
  const grouping = groupingFor({ template });
  return Object.keys(grouping).length ? groupWords(SAMPLE_WORDS, grouping) : SAMPLE_CAPTIONS;
};

const renderer = new CaptionRenderer();
templates.forEach((template, row) => {
  const animation = process.env.ANIM || undefined;
  const scene = { captions: captionsFor(template), style: { template, animation } };
  times.forEach((t, col) => {
    const c = canvasLib.createCanvas(CW, CH);
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, CW, CH);
    g.addColorStop(0, '#2a6f7a');
    g.addColorStop(1, '#5a3d6b');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, CW, CH);
    renderer.renderFrame(ctx, scene, t, makeViewport(CW, CH));
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, 0, 150, 22);
    ctx.fillStyle = '#fff';
    ctx.font = '12px sans-serif';
    ctx.fillText(`${template} @ ${t}s`, 6, 15);
    sctx.drawImage(c, PAD + col * (CW + PAD), PAD + row * (CH + PAD));
  });
});
writeFileSync(out, sheet.toBuffer('image/png'));
console.log(`wrote ${out} (${templates.length} templates, presets available: ${Object.keys(ANIMATION_PRESETS).length})`);
