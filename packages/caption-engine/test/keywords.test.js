// Automatic keywords: a template can colour the words that carry a caption
// (numbers, long content words) without the creator marking each one, and the
// creator can still pick or unpick any word.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickKeywords, resolveStyle } from '../src/index.js';

const words = (text) => text.split(' ').map((word, i) => ({ word, start: i * 0.3, end: i * 0.3 + 0.3 }));
const picked = (text) => [...pickKeywords(words(text))].map((i) => words(text)[i].word);

test('picks the words that carry a caption, not filler', () => {
  assert.deepEqual(picked('if you want to make money'), ['money']);
  assert.deepEqual(picked('our accuracy is above 90%').sort(), ['90%', 'accuracy']);
  assert.deepEqual(picked('all languages and you can'), ['languages']);
});

test('skips common Hinglish filler words', () => {
  assert.deepEqual(picked('agar aap business karna chahte hai'), ['business']);
});

test('may pick nothing when nothing stands out', () => {
  assert.deepEqual(picked('and so we go'), []);
});

test('a word the creator emphasised always counts; one they unpicked never does', () => {
  const ws = words('if you want to make money');
  ws[2].effect = 'emphasize'; // want
  ws[5].effect = 'none'; // money
  assert.deepEqual([...pickKeywords(ws)], [2]);
});

test('automatic keywords are off in the base style', () => {
  assert.equal(resolveStyle({ template: 'classic' }).keywords.auto, false);
});
