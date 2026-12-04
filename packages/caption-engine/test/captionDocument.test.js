import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captionDocument, moveCaption, trimCaption, groupWords } from '../src/index.js';

const w = (word, start, end, effect) => (effect ? { word, start, end, effect } : { word, start, end });

const sample = () => captionDocument([
  { id: 'a', start: 1, end: 2, text: 'hello world', words: [w('hello', 1, 1.4), w('world', 1.4, 2, 'emphasize')] },
  { id: 'b', start: 3, end: 4, text: 'second one', words: [w('second', 3, 3.5), w('one', 3.5, 4)] },
]);

const timings = (caption) => caption.words.map((x) => [x.word, x.start, x.end]);

test('moving a caption moves its words by the same amount', () => {
  const doc = moveCaption(sample(), 'a', 1.5);
  const a = doc.find((c) => c.id === 'a');
  assert.equal(a.start, 1.5);
  assert.equal(a.end, 2.5);
  assert.deepEqual(timings(a), [['hello', 1.5, 1.9], ['world', 1.9, 2.5]]);
  assert.equal(a.words[1].effect, 'emphasize');
});

test('a move that passes another caption reorders the document and keeps ids', () => {
  const doc = moveCaption(sample(), 'a', 5);
  assert.deepEqual(doc.map((c) => [c.id, c.start, c.end]), [['b', 3, 4], ['a', 5, 6]]);
});

test('trimming the start past a word keeps every word inside the caption', () => {
  const doc = captionDocument([
    { id: 'a', start: 1, end: 3, text: 'one two three', words: [w('one', 1, 1.5), w('two', 1.5, 2), w('three', 2, 3)] },
  ]);
  const [a] = trimCaption(doc, 'a', 'start', 1.8);
  assert.equal(a.start, 1.8);
  assert.equal(a.end, 3);
  assert.deepEqual(timings(a), [['one', 1.8, 1.8], ['two', 1.8, 2], ['three', 2, 3]]);
});

test('trimming the end past a word keeps every word inside the caption', () => {
  const doc = captionDocument([
    { id: 'a', start: 1, end: 3, text: 'one two three', words: [w('one', 1, 1.5), w('two', 1.5, 2), w('three', 2, 3)] },
  ]);
  const [a] = trimCaption(doc, 'a', 'end', 1.7);
  assert.equal(a.start, 1);
  assert.equal(a.end, 1.7);
  assert.deepEqual(timings(a), [['one', 1, 1.5], ['two', 1.5, 1.7], ['three', 1.7, 1.7]]);
});

test('a document gives captions without an id one, and keeps it through edits', () => {
  const doc = captionDocument([
    { start: 1, end: 2, text: 'x', words: [w('x', 1, 2)] },
    { start: 3, end: 4, text: 'y', words: [w('y', 3, 4)] },
    { id: 'kept', start: 5, end: 6, text: 'z', words: [w('z', 5, 6)] },
  ]);
  const ids = doc.map((c) => c.id);
  assert.ok(ids[0] && ids[1]);
  assert.notEqual(ids[0], ids[1]);
  assert.equal(ids[2], 'kept');
  assert.deepEqual(trimCaption(moveCaption(doc, ids[0], 1.2), ids[0], 'end', 1.9).map((c) => c.id), ids);
});

test('a caption with words takes its text from them', () => {
  const [a] = captionDocument([
    { id: 'a', start: 1, end: 2, text: 'stale text', words: [w('fresh', 1, 1.5), w('words', 1.5, 2)] },
  ]);
  assert.equal(a.text, 'fresh words');
  const [b] = captionDocument([{ id: 'b', start: 1, end: 2, text: 'no words here' }]);
  assert.equal(b.text, 'no words here');
});

test('a moved caption stays at its new time when the words are regrouped', () => {
  const moved = moveCaption(sample(), 'b', 6);
  const regrouped = groupWords(moved.flatMap((c) => c.words));
  const second = regrouped.find((c) => c.text.includes('second'));
  assert.equal(second.start, 6);
  assert.deepEqual(second.words.map((x) => [x.word, x.start, x.end]), [['second', 6, 6.5], ['one', 6.5, 7]]);
});

test('every edit leaves words inside their caption, even ones that started outside it', () => {
  const doc = captionDocument([
    { id: 'a', start: 1, end: 2, text: 'early late', words: [w('early', 0.8, 1.2), w('late', 1.5, 2.3)] },
  ]);
  const inside = (c) => c.words.every((x) => x.start >= c.start && x.end <= c.end && x.start <= x.end);
  assert.ok(inside(doc[0]));
  assert.ok(inside(moveCaption(doc, 'a', 4)[0]));
  assert.ok(inside(moveCaption([{ id: 'r', start: 1, end: 2, text: 'raw', words: [w('raw', 0.5, 2.5)] }], 'r', 3)[0]));
});

test('edits leave a caption without words without a words key', () => {
  const doc = [{ id: 'a', start: 1, end: 2, text: 'plain' }];
  assert.equal('words' in moveCaption(doc, 'a', 3)[0], false);
  assert.equal('words' in trimCaption(doc, 'a', 'end', 1.5)[0], false);
});

test('captions that start together are ordered by end, as sortCaptions does', () => {
  const doc = moveCaption([
    { id: 'long', start: 0, end: 3, text: 'l' },
    { id: 'short', start: 5, end: 6, text: 's' },
  ], 'short', 0);
  assert.deepEqual(doc.map((c) => c.id), ['short', 'long']);
});

test('trimming an edge onto the other never leaves the caption ending before it starts', () => {
  const [b] = trimCaption([{ id: 'b', start: 1.2346, end: 1.5, text: 'b' }], 'b', 'end', 1);
  assert.ok(b.start <= b.end);
});
