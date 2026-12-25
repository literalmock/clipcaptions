// Every Caption document edit, applied in a random order, keeps the
// invariants the module promises (#2). Seeded, so a failure replays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  captionDocument, moveCaption, trimCaption, splitCaption, mergeIntoPrevious, mergeIntoNext,
  editText, shiftWordTiming, setWordEffect, regroupCaptions, removePunctuation, closeGaps, applyEmphasis,
} from '../src/index.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

const VOCAB = ['we', 'shipped', 'the', 'new', 'editor', 'today,', 'really?', '…', 'big', 'win.'];
const EFFECTS = ['emphasize', 'spotlight', 'none', null];

function randomDoc(r) {
  const captions = [];
  let t = 0;
  for (let i = 0; i < 2 + Math.floor(r() * 4); i++) {
    const start = t + r() * 0.5;
    if (r() < 0.2) {
      captions.push({ start, end: start + 1, text: 'plain words here' });
      t = start + 1;
      continue;
    }
    const words = [];
    let wt = start;
    for (let k = 0; k < 1 + Math.floor(r() * 4); k++) {
      const len = 0.1 + r() * 0.4;
      words.push({ word: VOCAB[Math.floor(r() * VOCAB.length)], start: wt, end: wt + len });
      wt += len;
    }
    captions.push({ start, end: wt, text: '', words });
    t = wt;
  }
  return captionDocument(captions);
}

function randomEdit(doc, r) {
  const pick = () => doc[Math.floor(r() * doc.length)];
  const c = pick();
  const n = c?.words?.length || 1;
  const wi = Math.floor(r() * n);
  const edits = [
    () => moveCaption(doc, c.id, Math.max(0, c.start + (r() - 0.5) * 2)),
    () => trimCaption(doc, c.id, r() < 0.5 ? 'start' : 'end', c.start + r() * (c.end - c.start + 0.5)),
    () => splitCaption(doc, c.id, r() < 0.5 ? { wordIndex: wi } : { time: c.start + r() * (c.end - c.start) }),
    () => mergeIntoPrevious(doc, c.id, r() < 0.5 ? wi : undefined),
    () => mergeIntoNext(doc, c.id, r() < 0.5 ? wi : undefined),
    () => editText(doc, c.id, Array.from({ length: 1 + Math.floor(r() * 4) }, () => VOCAB[Math.floor(r() * VOCAB.length)]).join(' ')),
    () => shiftWordTiming(doc, c.id, wi, (r() - 0.5) * 1.5),
    () => setWordEffect(doc, c.id, wi, EFFECTS[Math.floor(r() * EFFECTS.length)]),
    () => regroupCaptions(doc, { maxWords: 1 + Math.floor(r() * 4) }),
    () => removePunctuation(doc),
    () => closeGaps(doc),
    () => applyEmphasis(doc, () => EFFECTS[Math.floor(r() * EFFECTS.length)]),
  ];
  const i = Math.floor(r() * edits.length);
  return { name: edits[i].toString().slice(6, 40), doc: doc.length ? edits[i]() : doc };
}

function check(doc, where) {
  const ids = doc.map((c) => c.id);
  assert.ok(ids.every((id) => id !== undefined && id !== null), `${where}: every caption has an id`);
  assert.equal(new Set(ids).size, ids.length, `${where}: ids are distinct`);
  doc.forEach((c, i) => {
    if (i) assert.ok(c.start >= doc[i - 1].start, `${where}: sorted by start`);
    assert.ok(c.start <= c.end, `${where}: caption ${c.id} starts before it ends`);
    const words = c.words || [];
    words.forEach((x, k) => {
      assert.ok(x.start >= c.start && x.end <= c.end && x.start <= x.end, `${where}: "${x.word}" inside ${c.id}`);
      if (k) assert.ok(x.start >= words[k - 1].start, `${where}: words of ${c.id} in time order`);
    });
    if (words.length) assert.equal(c.text, words.map((x) => x.word).join(' '), `${where}: text from words`);
    assert.ok(words.filter((x) => x.effect === 'emphasize').length <= 1, `${where}: one emphasis in ${c.id}`);
    if (words.length > 1) assert.ok(!words.some((x) => x.effect === 'spotlight'), `${where}: spotlight only alone`);
  });
}

test('every edit, in any order, keeps the Caption document invariants', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const r = rng(seed);
    let doc = randomDoc(r);
    check(doc, `seed ${seed} start`);
    for (let step = 0; step < 25; step++) {
      const { name, doc: next } = randomEdit(doc, r);
      check(next, `seed ${seed} step ${step} (${name})`);
      doc = next;
    }
  }
});
