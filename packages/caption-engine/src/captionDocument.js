// The Caption document: the sorted list of captions a project shows, and the
// edits that change it. Every edit is a pure function from document to a new
// document, and every edit returns a document that holds these invariants:
//
//   - captions are sorted by start (then end, as sortCaptions orders them)
//   - each caption's words lie within [start, end]
//   - a caption with words has its text rebuilt from them
//   - every caption has an id, and an edit never changes an existing one
//
// Caption: { id, start, end, text, words, manualBreaks }
// Word:    { word, start, end, effect }

import { sortCaptions } from './timing.js';
import { captionsFromSrt, seedCaptions, groupWords } from './grouping.js';
import { repairLegacyStyle } from './style.js';

// Seconds rounded to the millisecond: repeated drags would otherwise collect
// float noise.
const roundToMs = (t) => Math.round(t * 1000) / 1000;

const clampWord = (x, start, end) => ({
  ...x,
  start: Math.min(Math.max(x.start, start), end),
  end: Math.min(Math.max(x.end, start), end),
});

// The one place a caption's times are set. Words are shifted by `shift`, then
// clamped to the caption, so no edit can leave a word outside it. A caption
// without words stays without a words key.
function placeCaption(c, start, end, shift = 0) {
  const out = { ...c, start, end };
  if (c.words) {
    out.words = c.words.map((x) => clampWord(
      shift ? { ...x, start: roundToMs(x.start + shift), end: roundToMs(x.end + shift) } : x,
      start, end,
    ));
  }
  return out;
}

// Rebuilt when a caption enters the document. Edits that change a word's text
// rebuild it again; move and trim leave word text alone, so they don't.
function withText(c) {
  if (!c.words?.length) return c;
  const text = c.words.map((x) => x.word).join(' ');
  return text === c.text ? c : { ...c, text };
}

let idCounter = 0;
const newId = (taken) => {
  let id;
  do id = `caption_${Date.now().toString(36)}_${(idCounter++).toString(36)}`; while (taken.has(id));
  return id;
};
const hasId = (c) => c.id !== undefined && c.id !== null;

/**
 * Builds a document from stored or freshly grouped captions. Captions without
 * an id get one here, and every edit after this keeps it. Words outside their
 * caption are clamped into it.
 */
export function captionDocument(captions) {
  const list = captions || [];
  const taken = new Set(list.filter(hasId).map((c) => c.id));
  return sortCaptions(list.map((c) => {
    const withId = hasId(c) ? c : { ...c, id: newId(taken) };
    return withText(placeCaption(withId, withId.start, withId.end));
  }));
}

/** Moves a caption to start at `start`, keeping its length; its words move with it. */
export function moveCaption(doc, id, start) {
  return sortCaptions(doc.map((c) => {
    if (c.id !== id) return c;
    const shift = start - c.start;
    return placeCaption(c, roundToMs(start), roundToMs(c.end + shift), shift);
  }));
}

/**
 * Moves one edge of a caption to `time`; `edge` is 'start' or 'end'. The edge
 * stops at the other one. Words the new edge cuts are clamped to it, so a word
 * trimmed out entirely becomes zero length at the edge rather than leaving the
 * caption.
 */
export function trimCaption(doc, id, edge, time) {
  return sortCaptions(doc.map((c) => {
    if (c.id !== id) return c;
    const start = edge === 'start' ? roundToMs(Math.min(time, c.end)) : c.start;
    const end = edge === 'end' ? roundToMs(Math.max(time, c.start)) : c.end;
    return placeCaption(c, start, end);
  }));
}

// Stored values come from old editors and other services, so a time can be a
// string, null or garbage. Anything that isn't a number takes the fallback.
const storedNumber = (v, fallback) => {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

function storedCaption(c, i) {
  const start = Math.max(0, storedNumber(c.start, i * 2));
  const end = Math.max(start + 0.2, storedNumber(c.end, start + 2));
  const out = { ...c, start, end, text: String(c.text ?? '') };
  if (Array.isArray(c.words) && c.words.length) {
    out.words = c.words.map((x) => {
      const ws = storedNumber(x.start, start);
      return { ...x, start: ws, end: storedNumber(x.end, ws) };
    });
  } else {
    delete out.words;
  }
  return out;
}

/** Seconds a transcript-only project is seeded across until the editor knows the video's length. */
export const SEED_DURATION = 14;

/**
 * Reads a stored video document into a Caption document and its project
 * style. The editor, the server and the worker all load projects this way.
 *
 * In order: captions come from the word-level captions, else the SRT, else a
 * seed from the raw transcript; an older project's per-caption style is
 * hoisted to the project style; a style saved before template switching was
 * fixed is repaired.
 *
 * `migrated` is true when the style that loads differs from the stored one,
 * so the stored project would render differently until it is saved.
 * `source` names where the captions came from: captions, srt, transcript or none.
 */
export function fromStored(videoDoc) {
  const v = videoDoc || {};
  const stored = Array.isArray(v.captionsJson) ? v.captionsJson.filter(Boolean) : [];

  let source = 'none';
  let captions = [];
  if (stored.length) {
    source = 'captions';
    captions = stored;
  } else {
    const fromSrt = captionsFromSrt(v.subtitleSrt);
    const seeded = fromSrt.length ? [] : seedCaptions(v.transcription, SEED_DURATION);
    if (fromSrt.length) { source = 'srt'; captions = fromSrt; }
    else if (seeded.length) { source = 'transcript'; captions = seeded; }
  }

  // Older projects stored the same style on every caption, which would
  // override every edit made in the properties panel.
  const perCaption = stored.find((c) => c.style)?.style;
  const hoisted = !v.captionStyle && Boolean(perCaption);
  if (hoisted) captions = captions.map(({ style, ...rest }) => rest); // eslint-disable-line no-unused-vars

  const storedStyle = v.captionStyle || (hoisted ? perCaption : null);
  const style = repairLegacyStyle(storedStyle) || { template: 'classic' };

  return {
    captions: captionDocument(captions.map(storedCaption)),
    style,
    source,
    migrated: hoisted || (Boolean(storedStyle) && style !== storedStyle),
  };
}

const idsOf = (doc) => new Set(doc.map((c) => c.id));

// Line breaks index into a caption's words, so they move with the words when
// words are added at the front or taken away from it.
function shiftBreaks(c, by, count) {
  if (!Array.isArray(c.manualBreaks)) return c;
  const breaks = c.manualBreaks.map((b) => b + by).filter((b) => b > 0 && b < count);
  const { manualBreaks, ...rest } = c; // eslint-disable-line no-unused-vars
  return breaks.length ? { ...rest, manualBreaks: breaks } : rest;
}

// A caption whose words changed: times as given, words clamped into them,
// text rebuilt from the words.
const rebuilt = (c, start, end) => withText(placeCaption(c, roundToMs(start), roundToMs(end)));

/**
 * Splits a caption in two before a word, chosen by `wordIndex` (the caption
 * list's menu) or by `time` (the playhead: the first word starting at or after
 * it). The halves meet where that word starts. The first half keeps the id.
 * Without a word on each side, the document is returned unchanged.
 */
export function splitCaption(doc, id, { time, wordIndex } = {}) {
  const c = doc.find((x) => x.id === id);
  const words = c?.words || [];
  const at = wordIndex ?? words.findIndex((x) => x.start >= time);
  if (!c || !(at > 0 && at < words.length)) return doc;
  const cut = words[at].start;
  const first = rebuilt(shiftBreaks({ ...c, words: words.slice(0, at) }, 0, at), c.start, cut);
  const second = rebuilt(
    shiftBreaks({ ...c, id: newId(idsOf(doc)), words: words.slice(at) }, -at, words.length - at),
    cut, c.end,
  );
  return sortCaptions(doc.flatMap((x) => (x.id === id ? [first, second] : [x])));
}

const isEmphasis = (x) => x.effect === 'emphasize';

/**
 * The emphasis rules templates are drawn for: at most one emphasised word per
 * caption (the first one in time keeps it), and spotlight only on a caption
 * of a single word. A word losing its effect gets `cleared`.
 */
function withEffectRules(c, cleared = null) {
  const words = c.words || [];
  const first = words.findIndex(isEmphasis);
  let changed = false;
  const fixed = words.map((x, i) => {
    const drop = (isEmphasis(x) && i !== first) || (x.effect === 'spotlight' && words.length > 1);
    if (!drop) return x;
    changed = true;
    return { ...x, effect: cleared };
  });
  return changed ? { ...c, words: fixed } : c;
}

const breaksOf = (c) => (Array.isArray(c.manualBreaks) ? c.manualBreaks : []);
const withBreaks = (c, breaks) => {
  const { manualBreaks, ...rest } = c; // eslint-disable-line no-unused-vars
  return breaks.length ? { ...rest, manualBreaks: breaks } : rest;
};

// Moves words from caption `id` into its neighbour: with `up`, words
// 0..wordIndex go to the previous caption; otherwise words wordIndex.. go to
// the next. When every word leaves, the two captions become one, which keeps
// the earlier caption's id, so merging up from the second caption and down
// from the first give the same document.
function transferWords(doc, id, wordIndex, up) {
  const sorted = sortCaptions(doc);
  const i = sorted.findIndex((x) => x.id === id);
  const n = i + (up ? -1 : 1);
  if (i < 0 || n < 0 || n >= sorted.length) return doc;
  const src = sorted[i];
  const dst = sorted[n];
  const words = src.words || [];
  const k = words.length ? Math.min(Math.max(wordIndex, 0), words.length - 1) : 0;
  const moved = up ? words.slice(0, k + 1) : words.slice(k);
  const rest = up ? words.slice(k + 1) : words.slice(0, k);

  let replacement;
  if (!rest.length) {
    const [early, late] = up ? [dst, src] : [src, dst];
    const earlyWords = early.words || [];
    const merged = {
      ...early,
      text: [early.text, late.text].filter(Boolean).join(' '),
      words: [...earlyWords, ...(late.words || [])],
    };
    if (!merged.words.length) delete merged.words;
    const breaks = [...breaksOf(early), ...breaksOf(late).map((b) => b + earlyWords.length)];
    replacement = [withEffectRules(rebuilt(
      withBreaks(merged, breaks),
      Math.min(early.start, late.start), Math.max(early.end, late.end),
    ))];
  } else {
    const dstWords = dst.words || [];
    const joined = up ? [...dstWords, ...moved] : [...moved, ...dstWords];
    const toDst = withEffectRules(rebuilt(
      withBreaks({ ...dst, words: joined }, up ? breaksOf(dst) : breaksOf(dst).map((b) => b + moved.length)),
      Math.min(dst.start, moved[0].start), Math.max(dst.end, moved[moved.length - 1].end),
    ));
    const left = rebuilt(
      shiftBreaks({ ...src, words: rest }, up ? -moved.length : 0, rest.length),
      up ? rest[0].start : src.start, up ? src.end : rest[rest.length - 1].end,
    );
    replacement = up ? [toDst, left] : [left, toDst];
  }
  const out = [...sorted];
  out.splice(Math.min(i, n), 2, ...replacement);
  return sortCaptions(out);
}

/** Moves words 0..wordIndex (all of them by default) into the previous caption. */
export const mergeIntoPrevious = (doc, id, wordIndex = Infinity) => transferWords(doc, id, wordIndex, true);

/** Moves words wordIndex.. (all of them by default) into the next caption. */
export const mergeIntoNext = (doc, id, wordIndex = 0) => transferWords(doc, id, wordIndex, false);

const sameWord = (a, b) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

// Pairs of [old index, new index] for the longest run of words the two texts
// share, in order: the words the creator did not change.
function unchangedWords(oldWords, tokens) {
  const m = oldWords.length;
  const n = tokens.length;
  const len = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      len[i][j] = sameWord(oldWords[i].word, tokens[j]) ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
    }
  }
  const pairs = [];
  for (let i = 0, j = 0; i < m && j < n;) {
    if (sameWord(oldWords[i].word, tokens[j])) { pairs.push([i, j]); i++; j++; }
    else if (len[i + 1][j] >= len[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

// Spreads `tokens` over [start, end] by letter count.
function spread(tokens, start, end) {
  const weights = tokens.map((t) => Math.max(1, t.replace(/[^\p{L}\p{N}]/gu, '').length));
  const total = weights.reduce((a, b) => a + b, 0);
  let cursor = start;
  return tokens.map((word, i) => {
    const next = i === tokens.length - 1 ? end : roundToMs(cursor + ((end - start) * weights[i]) / total);
    const out = { word, start: cursor, end: next };
    cursor = next;
    return out;
  });
}

/**
 * Replaces a caption's text. Words the creator kept keep their timings and
 * effects; a word swapped one for one (a typo fixed) keeps the old word's
 * timing and effect; other new words share the time of the words they
 * replaced, or, when squeezed in between two words, half the previous word.
 */
export function editText(doc, id, text) {
  const c = doc.find((x) => x.id === id);
  if (!c) return doc;
  const tokens = String(text ?? '').split(/\s+/).filter(Boolean);
  const old = c.words || [];
  if (!old.length || !tokens.length) {
    const { words, manualBreaks, ...rest } = c; // eslint-disable-line no-unused-vars
    return doc.map((x) => (x.id === id ? { ...(tokens.length ? c : rest), text: tokens.join(' ') } : x));
  }

  const words = [];
  const anchors = [...unchangedWords(old, tokens), [old.length, tokens.length]];
  let oi = 0;
  let ni = 0;
  for (const [oa, na] of anchors) {
    const gone = old.slice(oi, oa);
    const added = tokens.slice(ni, na);
    if (added.length && added.length === gone.length) {
      added.forEach((word, k) => words.push({ ...gone[k], word }));
    } else if (added.length) {
      let start;
      let end;
      if (gone.length) {
        start = gone[0].start;
        end = gone[gone.length - 1].end;
      } else {
        const before = words[words.length - 1];
        start = before ? before.end : c.start;
        end = oa < old.length ? old[oa].start : c.end;
        if (end - start < 0.05 * added.length && before) {
          // No time free between the two words: take the back half of the one before.
          const mid = roundToMs((before.start + before.end) / 2);
          words[words.length - 1] = { ...before, end: mid };
          start = mid;
        }
      }
      words.push(...spread(added, start, Math.max(start, end)));
    }
    if (oa < old.length) words.push({ ...old[oa], word: tokens[na] });
    oi = oa + 1;
    ni = na + 1;
  }

  const sameCount = words.length === old.length;
  const edited = sameCount ? { ...c, words } : withBreaks({ ...c, words }, []);
  return doc.map((x) => (x.id === id ? withEffectRules(rebuilt(edited, c.start, c.end)) : x));
}

/**
 * Moves one word by `delta` seconds (never before 0). A word pushed past the
 * caption's edge stretches the caption, so the word is never cut off.
 */
export function shiftWordTiming(doc, id, wordIndex, delta) {
  return sortCaptions(doc.map((c) => {
    const x = c.id === id ? c.words?.[wordIndex] : null;
    if (!x) return c;
    const shift = Math.max(delta, -x.start);
    const moved = { ...x, start: roundToMs(x.start + shift), end: roundToMs(x.end + shift) };
    const words = c.words.map((y, i) => (i === wordIndex ? moved : y));
    return placeCaption({ ...c, words }, Math.min(c.start, moved.start), Math.max(c.end, moved.end));
  }));
}

/**
 * Sets one word's effect: 'emphasize', 'spotlight', 'none' or null. Emphasis
 * moves to this word from any other in the caption (which gets `cleared`);
 * spotlight is refused, leaving the document unchanged, unless the caption is
 * a single word.
 */
export function setWordEffect(doc, id, wordIndex, effect, { cleared = null } = {}) {
  const c = doc.find((x) => x.id === id);
  if (!c?.words?.[wordIndex]) return doc;
  if (effect === 'spotlight' && c.words.length !== 1) return doc;
  const words = c.words.map((x, i) => {
    if (i === wordIndex) return { ...x, effect };
    return effect === 'emphasize' && isEmphasis(x) ? { ...x, effect: cleared } : x;
  });
  return doc.map((x) => (x.id === id ? { ...c, words } : x));
}

/**
 * Regroups every word into new captions for a template's grouping (see
 * groupingFor). Word text, timing and effects carry over; line breaks and
 * splits made by hand don't, and the new captions get new ids. Captions
 * without word timings can't be regrouped and are returned unchanged.
 */
export function regroupCaptions(doc, grouping) {
  const words = sortCaptions(doc).flatMap((c) => c.words || []).filter((x) => typeof x?.start === 'number');
  if (!words.length) return doc;
  return captionDocument(groupWords(words, grouping).map(({ id, ...c }) => c)); // eslint-disable-line no-unused-vars
}

const PUNCTUATION = /[.,!?;:'’‘“”…]/g;
const unpunctuated = (s) => String(s).replace(PUNCTUATION, '').replace(/\s+/g, ' ').trim();

/** Strips punctuation from every caption. A word that was only punctuation goes. */
export function removePunctuation(doc) {
  return doc.map((c) => {
    if (!c.words?.length) return { ...c, text: unpunctuated(c.text) };
    const words = c.words.map((x) => ({ ...x, word: unpunctuated(x.word) })).filter((x) => x.word);
    const out = shiftBreaks({ ...c, words }, 0, words.length);
    if (!words.length) delete out.words;
    return withText({ ...out, text: words.map((x) => x.word).join(' ') });
  });
}

/** Starts each caption where the one before it ends, when there's a gap between them. */
export function closeGaps(doc, minGap = 0.02) {
  const list = sortCaptions(doc);
  return list.map((c, i) => {
    const before = list[i - 1];
    return before && c.start > before.end + minGap ? placeCaption(c, before.end, c.end) : c;
  });
}

/**
 * Sets every word's effect to what `mark(word, index, caption)` returns, then
 * holds each caption to the emphasis rules (one emphasis, spotlight only
 * alone), clearing anything past them to `cleared`.
 */
export function applyEmphasis(doc, mark, { cleared = null } = {}) {
  return doc.map((c) => {
    if (!c.words?.length) return c;
    const words = c.words.map((x, i) => ({ ...x, effect: mark(x, i, c) ?? null }));
    return withEffectRules({ ...c, words }, cleared);
  });
}
