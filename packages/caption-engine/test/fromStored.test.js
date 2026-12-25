import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromStored, resolveStyle } from '../src/index.js';

const w = (word, start, end) => ({ word, start, end });

// Every caption fromStored returns holds the module's invariants.
function assertInvariants(captions) {
  for (let i = 1; i < captions.length; i++) {
    assert.ok(captions[i - 1].start <= captions[i].start, 'sorted by start');
  }
  for (const c of captions) {
    assert.ok(c.id !== undefined && c.id !== null, 'has an id');
    assert.ok(Number.isFinite(c.start) && Number.isFinite(c.end) && c.start <= c.end, 'finite times');
    for (const x of c.words || []) {
      assert.ok(Number.isFinite(x.start) && Number.isFinite(x.end), `finite word times for "${x.word}"`);
      assert.ok(x.start >= c.start && x.end <= c.end && x.start <= x.end, `"${x.word}" inside its caption`);
    }
  }
}

test('a current project loads its word-level captions and style as stored', () => {
  const captionStyle = { template: 'viral', fontSize: 60 };
  const loaded = fromStored({
    captionsJson: [
      { id: 1, start: 0, end: 1, text: 'hello there', words: [w('hello', 0, 0.5), w('there', 0.5, 1)] },
      { id: 2, start: 1.2, end: 2, text: 'friend', words: [w('friend', 1.2, 2)] },
    ],
    subtitleSrt: '1\n00:00:00,000 --> 00:00:09,000\nan older srt',
    captionStyle,
  });
  assert.equal(loaded.source, 'captions');
  assert.equal(loaded.migrated, false);
  assert.equal(loaded.style, captionStyle);
  assert.deepEqual(loaded.captions.map((c) => [c.id, c.start, c.end, c.text]), [[1, 0, 1, 'hello there'], [2, 1.2, 2, 'friend']]);
  assertInvariants(loaded.captions);
});

test('an older project with a style on every caption opens with it as the project style', () => {
  const legacy = { template: 'viral', fontSize: 64 };
  const loaded = fromStored({
    captionsJson: [
      { id: 1, start: 0, end: 1, text: 'one', style: legacy },
      { id: 2, start: 1, end: 2, text: 'two', style: legacy },
    ],
  });
  assert.deepEqual(loaded.style, legacy);
  assert.ok(loaded.captions.every((c) => !('style' in c)), 'per-caption copies dropped');
  assert.equal(loaded.migrated, true);
});

test('a per-caption style is kept when the project has its own style', () => {
  const loaded = fromStored({
    captionsJson: [{ id: 1, start: 0, end: 1, text: 'one', style: { color: '#ff0000' } }],
    captionStyle: { template: 'classic' },
  });
  assert.deepEqual(loaded.captions[0].style, { color: '#ff0000' });
  assert.equal(loaded.migrated, false);
});

test('a style saved before template switching was fixed loads repaired, and is flagged for saving', () => {
  // Viral's font left behind under Ali Abdaal. The export renders the stored
  // style, so unless the repaired one is saved, the export and the preview differ.
  const stale = { theme: 'viral', fontFamily: 'Anton', fontSize: 72, template: 'aliAbdaal' };
  const loaded = fromStored({ captionsJson: [{ id: 1, start: 0, end: 1, text: 'x' }], captionStyle: stale });

  assert.equal(resolveStyle(stale).font.family, 'Anton', 'what the export would render');
  assert.equal(resolveStyle(loaded.style).font.family, 'Inter', 'what the preview shows');
  assert.equal(loaded.migrated, true, 'the editor must save the repaired style before any export');
});

test('a project with only an SRT loads its captions from it', () => {
  const loaded = fromStored({
    captionsJson: [],
    subtitleSrt: '1\n00:00:01,500 --> 00:00:03,000\nfirst line\n\n2\r\n00:00:03,250 --> 00:01:00,000\r\nsecond\r\nline',
  });
  assert.equal(loaded.source, 'srt');
  assert.deepEqual(loaded.captions.map((c) => [c.start, c.end, c.text]), [[1.5, 3, 'first line'], [3.25, 60, 'second line']]);
  assert.deepEqual(loaded.style, { template: 'classic' });
  assertInvariants(loaded.captions);
});

test('a project with only a transcript seeds one caption per sentence, in order', () => {
  const loaded = fromStored({ transcription: 'First sentence here. Then a second one! And a third?' });
  assert.equal(loaded.source, 'transcript');
  assert.deepEqual(loaded.captions.map((c) => c.text), ['First sentence here', 'Then a second one', 'And a third?']);
  assertInvariants(loaded.captions);
});

test('a project with nothing stored loads empty, with the default style', () => {
  const loaded = fromStored({});
  assert.deepEqual(loaded.captions, []);
  assert.deepEqual(loaded.style, { template: 'classic' });
  assert.equal(loaded.source, 'none');
  assert.equal(loaded.migrated, false);
});

test('stored captions come back sorted, with ids, and with every word inside its caption', () => {
  const loaded = fromStored({
    captionsJson: [
      { start: 3, end: 4, text: 'late', words: [w('late', 2.5, 4.4)] },
      { start: '1', end: '2', text: 'early bad', words: [w('early', 1, 1.5), { word: 'bad', start: 'oops', end: null }] },
    ],
  });
  assert.deepEqual(loaded.captions.map((c) => c.text), ['early bad', 'late']);
  assertInvariants(loaded.captions);
});
