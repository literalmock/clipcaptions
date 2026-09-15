import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupWords, balancedBreaks, transformAt, IDENTITY, resolveStyle, resolveFace, realignWords, anchorFor, makeViewport, safeRect, visibleCaptionsAt, activeWordIndexAt } from '../src/index.js';

const mkWords = (text, step = 0.3, gapAt = {}) => {
  let t = 0;
  return text.split(' ').map((word, i) => {
    const start = t;
    const end = t + step;
    t = end + (gapAt[i] || 0.02);
    return { word, start, end };
  });
};

test('grouping never ends a block on a dangling function word', () => {
  const words = mkWords('main kal market gaya aur wahan ek bahut bada brand ka store dekha jo naya tha');
  const caps = groupWords(words, { maxWords: 4 });
  for (const c of caps) {
    const last = c.words[c.words.length - 1].word.toLowerCase();
    assert.ok(!['aur', 'ka', 'ek', 'jo'].includes(last), `block "${c.text}" ends on ${last}`);
  }
  assert.ok(caps.every((c) => c.words.length >= 2), 'no single-word blocks');
});

test('grouping breaks on long pauses and sentence ends', () => {
  const words = mkWords('this is done. now we start again after pause', 0.3, { 3: 0.6 });
  const caps = groupWords(words);
  assert.equal(caps[0].text, 'this is done.');
  assert.ok(caps.length >= 2);
});

test('grouping keeps Devanagari postpositions attached', () => {
  const words = mkWords('मैं बाज़ार गया और वहाँ एक बहुत बड़ा ब्रांड का स्टोर देखा');
  const caps = groupWords(words, { maxWords: 4 });
  for (const c of caps) {
    assert.notEqual(c.words[0].word, 'का', 'block must not start with का');
    assert.notEqual(c.words[c.words.length - 1].word, 'और');
  }
});

test('reading speed extends short captions up to the next one', () => {
  const words = mkWords('ok fine', 0.1);
  const caps = groupWords([...words, { word: 'later', start: 5, end: 5.3 }]);
  assert.ok(caps[0].end > 0.5 && caps[0].end < 5, `extended to ${caps[0].end}`);
});

test('balanced breaks avoid orphans and respect no-break words', () => {
  const breaks = balancedBreaks(['jahan', 'log', 'raaste', 'ke', 'momos', 'saste', 'mein', 'khate', 'the'], 2, 20);
  assert.equal(breaks.length, 1);
  const i = breaks[0];
  assert.notEqual(i, 4, 'must not break after "ke"');
  assert.ok(i >= 3 && i <= 6, `split at ${i}`);
  assert.deepEqual(balancedBreaks(['hi', 'there'], 2, 20), []);
});

test('transformAt: entry, steady state, mirrored exit, short elements', () => {
  const spec = { in: 'fade', out: 'fade', duration: 0.2, easing: 'linear' };
  assert.equal(transformAt(spec, 1, 3, 1, 40).alpha, 0);
  assert.ok(Math.abs(transformAt(spec, 1, 3, 1.1, 40).alpha - 0.5) < 1e-9);
  assert.equal(transformAt(spec, 1, 3, 2, 40), IDENTITY);
  assert.ok(Math.abs(transformAt(spec, 1, 3, 2.9, 40).alpha - 0.5) < 1e-9);
  const short = transformAt(spec, 1, 1.1, 1.05, 40);
  assert.equal(short, IDENTITY, 'windows shrink so entry and exit never overlap');
  assert.equal(transformAt({ in: 'none', out: 'none' }, 1, 3, 1, 40), IDENTITY);
});

test('resolveStyle maps legacy flat overrides', () => {
  const s = resolveStyle({ theme: 'aliAbdaal', fontSize: 52, xPct: 0.4, yPct: 0.3, dropShadow: true, textStroke: false, animation: 'wordPop' });
  assert.equal(s.template, 'aliAbdaal');
  assert.equal(s.font.size, 52);
  assert.equal(s.position.preset, 'custom');
  assert.equal(s.position.x, 0.4);
  assert.ok(s.shadow && s.shadow.blur === 8);
  assert.equal(s.stroke, null);
  assert.equal(s.animation.word.in, 'pop');
  assert.equal(s.highlight.mode, 'progressive');
  assert.equal(resolveStyle({ theme: 'aliAbdaal', fontSize: 52, xPct: 0.4, yPct: 0.3 }) !== s, true);
  const same = { template: 'classic' };
  assert.equal(resolveStyle(same), resolveStyle(same), 'memoised by identity');
});

test('resolveFace snaps to shipped faces', () => {
  assert.deepEqual(resolveFace('Inter', 650, false), { family: 'Inter', weight: 600, italic: false });
  assert.deepEqual(resolveFace('Anton', 900, true), { family: 'Anton', weight: 400, italic: false });
  assert.deepEqual(resolveFace('Nope', 700, false), { family: 'Poppins', weight: 700, italic: false });
});

test('realignWords keeps timing on same-count edits and redistributes otherwise', () => {
  const cap = { start: 0, end: 1, text: 'a b c', words: [{ word: 'a', start: 0, end: 0.2 }, { word: 'b', start: 0.2, end: 0.7, effect: 'emphasize' }, { word: 'c', start: 0.7, end: 1 }] };
  const same = realignWords(cap, 'x y z');
  assert.deepEqual(same.map((w) => w.start), [0, 0.2, 0.7]);
  const more = realignWords(cap, 'aa bb cc dd');
  assert.equal(more.length, 4);
  assert.equal(more[0].start, 0);
  assert.equal(more[3].end, 1);
  assert.ok(more.every((w, i) => i === 0 || w.start >= more[i - 1].end - 1e-9));
});

test('placement keeps captions inside the safe zone across aspect ratios', () => {
  for (const [w, h] of [[1080, 1920], [1920, 1080], [1080, 1080]]) {
    const vp = makeViewport(w, h);
    const safe = safeRect(vp, 'auto');
    for (const preset of ['top', 'center', 'bottom']) {
      const a = anchorFor({ preset, x: 0.5, y: 0.5, safeZone: 'auto' }, vp, 600, 120);
      assert.ok(a.y - 60 >= safe.y - 1e-6 && a.y + 60 <= safe.y + safe.h + 1e-6, `${w}x${h} ${preset} y=${a.y}`);
    }
    const custom = anchorFor({ preset: 'custom', x: 0.99, y: 0.99, safeZone: 'auto' }, vp, 300, 120);
    assert.ok(custom.x + 150 <= safe.x + safe.w + 1e-6, 'custom x clamped');
    assert.ok(custom.y + 60 <= safe.y + safe.h + 1e-6, 'custom y clamped');
  }
});

test('timing lookups', () => {
  const caps = [{ start: 0, end: 1 }, { start: 1.2, end: 2 }, { start: 1.5, end: 3 }];
  assert.deepEqual(visibleCaptionsAt(caps, 1.7, 0), [caps[1], caps[2]]);
  assert.deepEqual(visibleCaptionsAt(caps, 1.1, 0.15), [caps[0]]);
  assert.equal(activeWordIndexAt([{ start: 0 }, { start: 1 }, { start: 2 }], 1.5), 1);
  assert.equal(activeWordIndexAt([{ start: 1 }], 0.5), -1);
});
