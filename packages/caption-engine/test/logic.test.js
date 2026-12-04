import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupWords, captionsFromPlan, balancedBreaks, transformAt, exitTail, IDENTITY, resolveStyle, resolveFace, realignWords, anchorFor, makeViewport, visibleCaptionsAt, activeWordIndexAt, layoutStack, Measurer, repairLegacyStyle, clearTemplateOverrides, groupingFor, sameGrouping, TEMPLATES } from '../src/index.js';
import { canvasLib, ensureFonts } from './helpers.js';

ensureFonts();
const measureCtx = () => canvasLib.createCanvas(8, 8).getContext('2d');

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

test('a style saved before template switching was fixed repairs itself', () => {
  // Saved by the old editor: Viral's font and colour left behind under a
  // template the user later picked, so Ali Abdaal drew in Anton at 72.
  const stale = { theme: 'viral', fontFamily: 'Anton', fontSize: 72, color: '#FFE600', stroke: '#000000', template: 'aliAbdaal', xPct: 0.5, yPct: 0.66, position: 'custom' };
  const broken = resolveStyle(stale);
  assert.equal(broken.font.family, 'Anton');

  const fixed = resolveStyle(repairLegacyStyle(stale));
  assert.equal(fixed.font.family, 'Inter');
  assert.equal(fixed.font.size, 42);
  assert.equal(fixed.template, 'aliAbdaal');
  assert.equal(fixed.position.y, 0.66, 'the placement the user chose is kept');

  // A style genuinely customised on its own template is left alone.
  const custom = { template: 'aliAbdaal', color: '#ff0000' };
  assert.equal(repairLegacyStyle(custom), custom);
  assert.equal(clearTemplateOverrides(custom).color, undefined);
  assert.equal(clearTemplateOverrides(custom).template, 'aliAbdaal');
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

test('placement honours explicit positions and only holds captions in frame', () => {
  for (const [w, h] of [[1080, 1920], [1920, 1080], [1080, 1080]]) {
    const vp = makeViewport(w, h);
    // A hand-placed caption is never moved by the safe zone: that silently
    // overrode the user's own position and broke vertical dragging.
    const placed = anchorFor({ preset: 'custom', x: 0.5, y: 0.836, safeZone: 'reels' }, vp, 400, 240);
    assert.ok(Math.abs(placed.y / 1000 - 0.836) < 1e-6, `${w}x${h} custom y kept: ${placed.y / 1000}`);

    // Off-frame values are still held inside the frame.
    const off = anchorFor({ preset: 'custom', x: 1.6, y: 1.6, safeZone: 'none' }, vp, 300, 120);
    assert.ok(off.x + 150 <= vp.refWidth + 1e-6 && off.y + 60 <= 1000 + 1e-6, 'held in frame');

    // Presets sit near the frame edges when no safe zone is chosen.
    const bottom = anchorFor({ preset: 'bottom', safeZone: 'none' }, vp, 600, 120);
    assert.ok(bottom.y / 1000 > 0.85, `bottom preset near the bottom: ${bottom.y / 1000}`);
    const top = anchorFor({ preset: 'top', safeZone: 'none' }, vp, 600, 120);
    assert.ok(top.y / 1000 < 0.15, `top preset near the top: ${top.y / 1000}`);

    // Choosing a platform safe zone moves the presets inward.
    const reels = anchorFor({ preset: 'bottom', safeZone: 'reels' }, vp, 600, 120);
    assert.ok(reels.y < bottom.y, 'reels bottom sits above the plain bottom');
  }
});

test('wordsPerLine lays out lines without stranding a lone word', () => {
  const words = ['jahan', 'log', 'raaste', 'ke', 'momos'];
  const layout = layoutStack(new Measurer(measureCtx()), { start: 0, end: 2, text: words.join(' '), words: words.map((w, i) => ({ word: w, start: i * 0.4, end: i * 0.4 + 0.4 })) }, resolveStyle({ template: 'viral' }), makeViewport(1080, 1920));
  const sizes = layout.lines.map((l) => l.words.length);
  assert.equal(sizes.reduce((a, b) => a + b, 0), words.length);
  assert.ok(!(sizes.includes(1) && sizes.some((n) => n >= 3)), `no stranded word: ${sizes}`);
  // "ke" is a Hinglish postposition: it may neither end nor start a line.
  for (const line of layout.lines) {
    assert.notEqual(line.words[line.words.length - 1].text, 'KE');
    assert.notEqual(line.words[0].text, 'KE');
  }
});

test('timing lookups', () => {
  const caps = [{ start: 0, end: 1 }, { start: 1.2, end: 2 }, { start: 1.5, end: 3 }];
  // caps[1] and caps[2] overlap in the source; only the newer one shows.
  assert.deepEqual(visibleCaptionsAt(caps, 1.7, 0).map((v) => v.caption), [caps[2]]);
  assert.deepEqual(visibleCaptionsAt(caps, 1.1, 0.15).map((v) => v.caption), [caps[0]]);
  assert.equal(activeWordIndexAt([{ start: 0 }, { start: 1 }, { start: 2 }], 1.5), 1);
  assert.equal(activeWordIndexAt([{ start: 1 }], 0.5), -1);
});

test('an exit tail never runs into the next caption', () => {
  const caps = [{ start: 0, end: 1 }, { start: 1.05, end: 2 }];
  // The tail would reach 1.2, but the next caption owns the screen from 1.05.
  assert.deepEqual(visibleCaptionsAt(caps, 1.1, 0.2).map((v) => v.caption), [caps[1]]);
  const atEnd = visibleCaptionsAt(caps, 1.02, 0.2);
  assert.equal(atEnd.length, 1);
  assert.equal(atEnd[0].end, 1.05, 'visible window is cut at the next start');
});

test('templates without grouping rules keep the default grouping', () => {
  assert.deepEqual(groupingFor({ template: 'classic' }), {});
  assert.deepEqual(groupingFor(null), {});
  assert.ok(sameGrouping({ template: 'classic' }, { template: 'aliAbdaal' }));
});

test('a template\'s grouping drives how many words share a caption', () => {
  TEMPLATES.__twoWords = { id: '__twoWords', name: 'Two words', grouping: { maxWords: 2, minWords: 1, bogus: 9, maxChars: -1 } };
  try {
    const style = { template: '__twoWords', fontSize: 80 };
    assert.deepEqual(groupingFor(style), { maxWords: 2, minWords: 1 }, 'only known, positive keys pass through');
    assert.ok(!sameGrouping({ template: 'classic' }, style));
    const caps = groupWords(mkWords('you need to stop wasting your twenties on things that do not matter'), groupingFor(style));
    assert.ok(caps.length >= 6, `got ${caps.length} captions`);
    assert.ok(caps.every((c) => c.words.length <= 2), caps.map((c) => c.text).join(' | '));
  } finally {
    delete TEMPLATES.__twoWords;
  }
});

test('outDuration gives the exit its own length', () => {
  const spec = { in: 'fade', out: 'fade', duration: 0.4, outDuration: 0.1, easing: 'linear' };
  assert.ok(Math.abs(transformAt(spec, 0, 2, 0.2, 40).alpha - 0.5) < 1e-6, 'entry uses duration');
  assert.equal(transformAt(spec, 0, 2, 1.85, 40).alpha, 1, 'still steady 0.15 s before the end');
  assert.ok(Math.abs(transformAt(spec, 0, 2, 1.95, 40).alpha - 0.5) < 1e-6, 'exit uses outDuration');
  assert.equal(exitTail(resolveStyle({ template: 'imanGadzhi' })), 0.12);
  const noOut = { in: 'fade', out: 'fade', duration: 0.2, easing: 'linear' };
  assert.ok(Math.abs(transformAt(noOut, 0, 2, 1.9, 40).alpha - 0.5) < 1e-6, 'without it, exit uses duration');
});

test('imanGadzhi groups 2 to 4 words per caption', () => {
  const caps = groupWords(mkWords('the things you do in your twenties in terms of your strength your agility your capability'), groupingFor({ template: 'imanGadzhi' }));
  assert.ok(caps.every((c) => c.words.length <= 4 && c.text.length <= 18), caps.map((c) => c.text).join(' | '));
});

test('a sentence end closes the block even after one word', () => {
  // "dikhe." used to open a block on its own and pull "Doosra" in with it
  const words = mkWords('hum bulky dikhe. Doosra bahut log ye bhi sochte hain');
  const caps = groupWords(words, { maxWords: 2 });
  assert.ok(caps.every((c) => !/dikhe\. Doosra/.test(c.text)), caps.map((c) => c.text).join(' | '));
});

test('a lone sentence start is not merged back across the full stop', () => {
  const words = mkWords('that was it. Wow.');
  const caps = groupWords(words);
  assert.equal(caps[caps.length - 1].text, 'Wow.');
});

test('captionsFromPlan follows the plan and allows one-word captions', () => {
  const words = mkWords('Start your protein journey now with B-ONE');
  const caps = captionsFromPlan(words, { starts: [3, 4, 6], spotlight: [3, 6], emphasize: [2] });
  assert.deepEqual(caps.map((c) => c.text), ['Start your protein', 'journey', 'now with', 'B-ONE']);
  assert.equal(caps[1].words[0].effect, 'spotlight');
  assert.equal(caps[3].words[0].effect, 'spotlight');
  assert.equal(caps[0].words[2].effect, 'emphasize');
});

test('captionsFromPlan holds the plan to the limits', () => {
  const words = mkWords('one two three four five six seven eight. nine ten');
  // no starts at all, and junk indices: one block of 10 words is too big
  const caps = captionsFromPlan(words, { starts: [-1, 99, 'x'] }, { maxWords: 4 });
  assert.ok(caps.every((c) => c.words.length <= 4), caps.map((c) => c.text).join(' | '));
  assert.ok(caps.some((c) => c.text.endsWith('eight.')), 'sentence end closes a caption');
  assert.equal(caps.flatMap((c) => c.words).length, words.length, 'every word kept once');
});

test('captionsFromPlan keeps one emphasis per caption and spotlight only on single words', () => {
  const words = mkWords('whey protein isolate today');
  const caps = captionsFromPlan(words, { starts: [3], emphasize: [0, 1], spotlight: [2] });
  const effects = caps[0].words.map((w) => w.effect || null);
  assert.deepEqual(effects, ['emphasize', null, null]);
  assert.ok(!words[0].effect, 'input words are not mutated');
});

test('singleWords: false folds one-word captions into a neighbour', () => {
  const words = mkWords('Start your protein journey now with');
  const caps = captionsFromPlan(words, { starts: [3, 4] }, { singleWords: false, maxWords: 4, maxChars: 18 });
  assert.ok(caps.every((c) => c.words.length >= 2), caps.map((c) => c.text).join(' | '));
  assert.equal(caps.flatMap((c) => c.words).length, words.length);
});

test('the Iman template turns off one-word captions', () => {
  assert.equal(groupingFor({ template: 'imanGadzhi' }).singleWords, false);
  assert.equal(groupingFor({ template: 'classic' }).singleWords, undefined);
});

test('a word the speech engine ends after the next one starts is cut at that start, so captions never overlap', () => {
  // As transcribed: "language." runs to 4.76 but "If" starts at 4.54.
  const words = [
    { word: 'English', start: 3.72, end: 4.06 }, { word: 'language.', start: 4.06, end: 4.76 },
    { word: 'If', start: 4.54, end: 5.12 }, { word: 'you', start: 5.12, end: 5.24 },
  ];
  for (const caps of [groupWords(words, { maxWords: 2 }), captionsFromPlan(words, { starts: [2] }, { maxWords: 2 })]) {
    assert.equal(caps.length, 2);
    assert.ok(caps[0].end <= caps[1].start, `first ends ${caps[0].end}, next starts ${caps[1].start}`);
    assert.equal(caps[0].words[1].end, 4.54);
  }
});
