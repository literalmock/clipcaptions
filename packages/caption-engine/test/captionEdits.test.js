import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captionDocument, splitCaption, mergeIntoPrevious, mergeIntoNext, editText, shiftWordTiming, setWordEffect, regroupCaptions, removePunctuation, closeGaps, applyEmphasis } from '../src/index.js';

const w = (word, start, end, effect) => (effect ? { word, start, end, effect } : { word, start, end });
const timings = (caption) => caption.words.map((x) => [x.word, x.start, x.end]);
const inside = (doc) => doc.every((c) => (c.words || []).every((x) => x.start >= c.start && x.end <= c.end));

const fourWords = () => captionDocument([
  { id: 'a', start: 1, end: 3, text: 'one two three four', words: [w('one', 1, 1.4), w('two', 1.5, 2), w('three', 2.1, 2.6), w('four', 2.6, 3)] },
  { id: 'b', start: 4, end: 5, text: 'next', words: [w('next', 4, 5)] },
]);

// ── split ──────────────────────────────────────────────────────────────

test('splitting at the playhead gives each half the words spoken in its range', () => {
  const doc = splitCaption(fourWords(), 'a', { time: 2.05 });
  const [first, second] = doc;
  assert.equal(first.id, 'a');
  assert.deepEqual([first.start, first.end, first.text], [1, 2.1, 'one two']);
  assert.deepEqual([second.start, second.end, second.text], [2.1, 3, 'three four']);
  assert.deepEqual(timings(first), [['one', 1, 1.4], ['two', 1.5, 2]]);
  assert.deepEqual(timings(second), [['three', 2.1, 2.6], ['four', 2.6, 3]]);
  assert.notEqual(second.id, first.id);
  assert.notEqual(second.id, 'b');
  assert.ok(inside(doc));
});

test('splitting at the playhead and from the list menu at the same point give the same document', () => {
  const strip = (doc) => doc.map(({ id, ...rest }) => rest); // eslint-disable-line no-unused-vars
  const atTime = splitCaption(fourWords(), 'a', { time: 2.05 });
  const atWord = splitCaption(fourWords(), 'a', { wordIndex: 2 });
  assert.deepEqual(strip(atTime), strip(atWord));
  assert.deepEqual(atTime.map((c) => c.id).slice(0, 1), atWord.map((c) => c.id).slice(0, 1));
});

test('a split with no word on one side leaves the document unchanged', () => {
  const doc = fourWords();
  assert.equal(splitCaption(doc, 'a', { wordIndex: 0 }), doc);
  assert.equal(splitCaption(doc, 'a', { time: 0.5 }), doc);
  assert.equal(splitCaption(doc, 'a', { time: 2.9 }), doc);
  assert.equal(splitCaption(doc, 'b', { wordIndex: 1 }), doc);
});

test('a split carries line breaks over to the half they fall in', () => {
  const doc = captionDocument([{ ...fourWords()[0], manualBreaks: [1, 3] }]);
  const [first, second] = splitCaption(doc, 'a', { wordIndex: 2 });
  assert.deepEqual(first.manualBreaks, [1]);
  assert.deepEqual(second.manualBreaks, [1]);
});

// ── merge ──────────────────────────────────────────────────────────────

const pair = () => captionDocument([
  { id: 'a', start: 1, end: 2, text: 'hello there', words: [w('hello', 1, 1.5), w('there', 1.5, 2)] },
  { id: 'b', start: 2.5, end: 4, text: 'big world', words: [w('big', 2.5, 3), w('world', 3, 4)] },
]);

test('merging into the previous caption and into the next give the same caption, words in time order', () => {
  const up = mergeIntoPrevious(pair(), 'b');
  const down = mergeIntoNext(pair(), 'a');
  assert.deepEqual(up, down);
  assert.equal(up.length, 1);
  const [m] = up;
  assert.deepEqual([m.id, m.start, m.end, m.text], ['a', 1, 4, 'hello there big world']);
  assert.deepEqual(timings(m), [['hello', 1, 1.5], ['there', 1.5, 2], ['big', 2.5, 3], ['world', 3, 4]]);
});

test('moving the first words up to the previous caption leaves the rest where they were', () => {
  const [a, b] = mergeIntoPrevious(pair(), 'b', 0);
  assert.deepEqual([a.start, a.end, a.text], [1, 3, 'hello there big']);
  assert.deepEqual([b.id, b.start, b.end, b.text], ['b', 3, 4, 'world']);
  assert.ok(inside([a, b]));
});

test('moving the last words down to the next caption leaves the rest where they were', () => {
  const [a, b] = mergeIntoNext(pair(), 'a', 1);
  assert.deepEqual([a.start, a.end, a.text], [1, 1.5, 'hello']);
  assert.deepEqual([b.start, b.end, b.text], [1.5, 4, 'there big world']);
  assert.ok(inside([a, b]));
});

test('merging with no caption on that side leaves the document unchanged', () => {
  const doc = pair();
  assert.equal(mergeIntoPrevious(doc, 'a'), doc);
  assert.equal(mergeIntoNext(doc, 'b'), doc);
});

test('a merged caption keeps one emphasised word and no spotlight', () => {
  const doc = captionDocument([
    { id: 'a', start: 1, end: 2, text: 'big', words: [w('big', 1, 2, 'spotlight')] },
    { id: 'b', start: 2, end: 3, text: 'bold move', words: [w('bold', 2, 2.5, 'emphasize'), w('move', 2.5, 3, 'emphasize')] },
  ]);
  const [m] = mergeIntoPrevious(doc, 'b');
  assert.deepEqual(m.words.map((x) => x.effect ?? null), [null, 'emphasize', null]);
});

// ── edit text ──────────────────────────────────────────────────────────

const sentence = () => captionDocument([
  { id: 'a', start: 1, end: 3, text: 'we shipped the new editor', words: [
    w('we', 1, 1.2), w('shipped', 1.2, 1.8, 'emphasize'), w('the', 1.8, 2), w('new', 2, 2.4), w('editor', 2.4, 3),
  ] },
]);

test('fixing one word keeps every timing and the fixed word its effect', () => {
  const [a] = editText(sentence(), 'a', 'we shiped the new editor');
  assert.equal(a.text, 'we shiped the new editor');
  assert.deepEqual(timings(a), [['we', 1, 1.2], ['shiped', 1.2, 1.8], ['the', 1.8, 2], ['new', 2, 2.4], ['editor', 2.4, 3]]);
  assert.equal(a.words[1].effect, 'emphasize');
});

test('removing a word keeps the timings of the words that stayed', () => {
  const [a] = editText(sentence(), 'a', 'we shipped the editor');
  assert.deepEqual(timings(a), [['we', 1, 1.2], ['shipped', 1.2, 1.8], ['the', 1.8, 2], ['editor', 2.4, 3]]);
  assert.deepEqual([a.start, a.end], [1, 3]);
});

test('adding a word keeps the timings of the words that were already there', () => {
  const [a] = editText(sentence(), 'a', 'we finally shipped the new editor');
  const kept = timings(a).filter(([word]) => word !== 'finally');
  assert.deepEqual(kept.slice(1), [['shipped', 1.2, 1.8], ['the', 1.8, 2], ['new', 2, 2.4], ['editor', 2.4, 3]]);
  const added = a.words[1];
  assert.equal(added.word, 'finally');
  assert.ok(added.end > added.start, 'the new word gets time of its own');
  assert.ok(a.words.every((x, i) => i === 0 || x.start >= a.words[i - 1].end - 1e-9), 'words stay in order');
  assert.ok(inside([a]));
});

test('replacing two words with three spreads them over the time the two took', () => {
  const [a] = editText(sentence(), 'a', 'we shipped a brand new editor');
  assert.deepEqual(timings(a).slice(0, 2), [['we', 1, 1.2], ['shipped', 1.2, 1.8]]);
  assert.deepEqual(timings(a).slice(-2), [['new', 2, 2.4], ['editor', 2.4, 3]]);
  const [x, y] = a.words.slice(2, 4);
  assert.deepEqual([x.word, x.start, y.word, y.end], ['a', 1.8, 'brand', 2]);
});

// ── shift word timing ─────────────────────────────────────────────────

test('shifting a word inside its caption moves only that word', () => {
  const [a] = shiftWordTiming(sentence(), 'a', 2, 0.05);
  assert.deepEqual(timings(a)[2], ['the', 1.85, 2.05]);
  assert.deepEqual([a.start, a.end], [1, 3]);
});

test('shifting a word past either edge stretches the caption so the word stays inside it', () => {
  const [late] = shiftWordTiming(sentence(), 'a', 4, 0.3);
  assert.deepEqual(timings(late)[4], ['editor', 2.7, 3.3]);
  assert.equal(late.end, 3.3);
  const [early] = shiftWordTiming(sentence(), 'a', 0, -0.4);
  assert.deepEqual(timings(early)[0], ['we', 0.6, 0.8]);
  assert.equal(early.start, 0.6);
});

test('a caption stretched by a word shift stays in order', () => {
  const doc = captionDocument([
    { id: 'a', start: 1, end: 2, text: 'one', words: [w('one', 1, 2)] },
    { id: 'b', start: 1.5, end: 3, text: 'two', words: [w('two', 1.5, 3)] },
  ]);
  assert.deepEqual(shiftWordTiming(doc, 'b', 0, -1).map((c) => c.id), ['b', 'a']);
});

// ── word effects ──────────────────────────────────────────────────────

const emphasised = (c) => c.words.filter((x) => x.effect === 'emphasize').map((x) => x.word);

test('emphasising a second word takes the emphasis off the first', () => {
  const [a] = setWordEffect(sentence(), 'a', 4, 'emphasize');
  assert.deepEqual(emphasised(a), ['editor']);
  assert.equal(a.words[1].effect ?? null, null);
});

test('with automatic keywords on, the word that lost its emphasis can be kept unpicked', () => {
  const [a] = setWordEffect(sentence(), 'a', 4, 'emphasize', { cleared: 'none' });
  assert.equal(a.words[1].effect, 'none');
});

test('spotlight is refused on a caption of several words and applied on a single word', () => {
  const doc = sentence();
  assert.equal(setWordEffect(doc, 'a', 3, 'spotlight'), doc);
  const single = captionDocument([{ id: 's', start: 1, end: 2, text: 'boom', words: [w('boom', 1, 2)] }]);
  assert.equal(setWordEffect(single, 's', 0, 'spotlight')[0].words[0].effect, 'spotlight');
});

test('clearing a word effect leaves the other words alone', () => {
  const [a] = setWordEffect(sentence(), 'a', 1, null);
  assert.ok(a.words.every((x) => !x.effect));
});

// ── regroup and the caption tools ─────────────────────────────────────

const sorted = (doc) => doc.every((c, i) => i === 0 || c.start >= doc[i - 1].start);

const twoCaptions = () => captionDocument([
  { id: 'a', start: 0, end: 1.5, text: 'one two three', manualBreaks: [1], words: [w('one', 0, 0.5), w('two', 0.5, 1, 'emphasize'), w('three', 1, 1.5)] },
  { id: 'b', start: 2, end: 3, text: 'four five', words: [w('four', 2, 2.5), w('five', 2.5, 3)] },
]);

test('regrouping keeps word effects, drops line breaks and keeps every invariant', () => {
  const doc = regroupCaptions(twoCaptions(), { maxWords: 2, maxLines: 1 });
  assert.ok(doc.length >= 3);
  const words = doc.flatMap((c) => c.words);
  assert.deepEqual(words.map((x) => x.word), ['one', 'two', 'three', 'four', 'five']);
  assert.equal(words.find((x) => x.word === 'two').effect, 'emphasize');
  assert.ok(doc.every((c) => !c.manualBreaks));
  assert.ok(doc.every((c) => c.words.length <= 2));
  assert.ok(doc.every((c) => c.text === c.words.map((x) => x.word).join(' ')));
  assert.ok(inside(doc) && sorted(doc));
  const ids = doc.map((c) => c.id);
  assert.ok(ids.every(Boolean));
  assert.equal(new Set(ids).size, ids.length);
});

test('regrouping captions without word timings leaves them alone', () => {
  const doc = captionDocument([{ id: 'x', start: 0, end: 2, text: 'no words here' }]);
  assert.equal(regroupCaptions(doc, { maxWords: 1 }), doc);
});

test('removing punctuation cleans words and text and drops words that were only punctuation', () => {
  const doc = captionDocument([
    { id: 'a', start: 0, end: 2, text: "Wait, it's done … really?", words: [w('Wait,', 0, 0.4), w("it's", 0.4, 0.8), w('done', 0.8, 1.2), w('…', 1.2, 1.4), w('really?', 1.4, 2)] },
    { id: 'b', start: 3, end: 4, text: 'Hi! there.' },
  ]);
  const [a, b] = removePunctuation(doc);
  assert.equal(a.text, 'Wait its done really');
  assert.deepEqual(timings(a), [['Wait', 0, 0.4], ['its', 0.4, 0.8], ['done', 0.8, 1.2], ['really', 1.4, 2]]);
  assert.equal(b.text, 'Hi there');
  assert.equal(a.id, 'a');
});

test('closing the gaps starts each caption where the one before it ends', () => {
  const doc = closeGaps(twoCaptions());
  assert.deepEqual(doc.map((c) => [c.id, c.start, c.end]), [['a', 0, 1.5], ['b', 1.5, 3]]);
  assert.deepEqual(timings(doc[1]), [['four', 2, 2.5], ['five', 2.5, 3]]);
});

test('applying emphasis marks words and still keeps one emphasis per caption', () => {
  const doc = applyEmphasis(twoCaptions(), () => 'emphasize');
  assert.deepEqual(doc.map(emphasised), [['one'], ['four']]);
});

test('applying no emphasis clears every effect', () => {
  const doc = applyEmphasis(twoCaptions(), () => 'none');
  assert.ok(doc.flatMap((c) => c.words).every((x) => x.effect === 'none'));
});

// ── review fixes ──────────────────────────────────────────────────────

test('merging a caption without word timings keeps its text', () => {
  const doc = captionDocument([
    { id: 'a', start: 0, end: 1, text: 'hi there', words: [w('hi', 0, 0.5), w('there', 0.5, 1)] },
    { id: 'b', start: 1, end: 2, text: 'no words' },
  ]);
  const [m] = mergeIntoPrevious(doc, 'b');
  assert.equal(m.text, 'hi there no words');
  assert.ok(inside([m]));
});

test('a word added before the first word gets time of its own', () => {
  const [a] = editText(sentence(), 'a', 'so we shipped the new editor');
  assert.equal(a.words[0].word, 'so');
  assert.ok(a.words[0].end > a.words[0].start);
  assert.deepEqual(timings(a).slice(2), [['shipped', 1.2, 1.8], ['the', 1.8, 2], ['new', 2, 2.4], ['editor', 2.4, 3]]);
});

test('removing a punctuation-only word moves the line breaks after it', () => {
  const doc = captionDocument([
    { id: 'a', start: 0, end: 3, text: 'a … b c', manualBreaks: [3], words: [w('a', 0, 1), w('…', 1, 1.5), w('b', 1.5, 2), w('c', 2, 3)] },
  ]);
  assert.deepEqual(removePunctuation(doc)[0].manualBreaks, [2]);
});

test('shifting a word never moves it past its neighbours', () => {
  const [a] = shiftWordTiming(sentence(), 'a', 3, -0.9);
  const starts = a.words.map((x) => x.start);
  assert.deepEqual(starts, [...starts].sort((x, y) => x - y));
  assert.deepEqual(timings(a)[3], ['new', 1.8, 2.2]);
});

test('a merge that takes away a spotlight clears it the way the editor asks', () => {
  const doc = captionDocument([
    { id: 'a', start: 1, end: 2, text: 'big', words: [w('big', 1, 2, 'spotlight')] },
    { id: 'b', start: 2, end: 3, text: 'move', words: [w('move', 2, 3)] },
  ]);
  const [m] = mergeIntoPrevious(doc, 'b', undefined, { cleared: 'none' });
  assert.deepEqual(m.words.map((x) => x.effect ?? null), ['none', null]);
});

test('merging two captions without word timings moves the later line breaks past the earlier words', () => {
  const doc = captionDocument([
    { id: 'a', start: 0, end: 1, text: 'one two three' },
    { id: 'b', start: 1, end: 2, text: 'four five six', manualBreaks: [1] },
  ]);
  const [m] = mergeIntoPrevious(doc, 'b');
  assert.equal(m.text, 'one two three four five six');
  assert.deepEqual(m.manualBreaks, [4]);
});
