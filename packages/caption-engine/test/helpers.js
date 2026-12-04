import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerFontsInNode } from '../src/fonts.js';
import { groupWords, groupingFor } from '../src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, '../../../worker/package.json'));
export const canvasLib = require('canvas');

let registered = false;
export function ensureFonts() {
  if (registered) return;
  registered = true;
  const missing = registerFontsInNode(canvasLib.registerFont, path.join(here, '../fonts'), existsSync);
  if (missing.length) throw new Error(`missing fonts: ${missing.join(', ')}`);
}

export const SAMPLE_CAPTIONS = [
  {
    id: 'c1', start: 0.4, end: 2.1, text: 'jahan log raaste ke momos',
    words: [
      { word: 'jahan', start: 0.4, end: 0.7 }, { word: 'log', start: 0.7, end: 0.95 },
      { word: 'raaste', start: 0.95, end: 1.3 }, { word: 'ke', start: 1.3, end: 1.45 },
      { word: 'momos', start: 1.45, end: 2.1, effect: 'emphasize' },
    ],
  },
  {
    id: 'c2', start: 2.3, end: 4.0, text: 'saste mein khate the, wahi ek brand',
    words: [
      { word: 'saste', start: 2.3, end: 2.6 }, { word: 'mein', start: 2.6, end: 2.8 },
      { word: 'khate', start: 2.8, end: 3.1 }, { word: 'the,', start: 3.1, end: 3.3 },
      { word: 'wahi', start: 3.3, end: 3.55 }, { word: 'ek', start: 3.55, end: 3.7 },
      { word: 'brand', start: 3.7, end: 4.0, effect: 'spotlight' },
    ],
  },
];

// The sample words as a project using `template` would hold them: templates
// with their own grouping (one word at a time, say) get them regrouped.
const SAMPLE_WORDS = SAMPLE_CAPTIONS.flatMap((c) => c.words);
export function sampleCaptionsFor(template) {
  const grouping = groupingFor({ template });
  return Object.keys(grouping).length ? groupWords(SAMPLE_WORDS, grouping) : SAMPLE_CAPTIONS;
}
