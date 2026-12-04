// Turns a flat list of timestamped words into caption blocks and line breaks.
// Shared by the worker (first transcription), the server (regroup endpoint)
// and the editor (rechunk tool) so all three agree on what a "good" caption is.

export const GROUPING_DEFAULTS = {
  maxWords: 6,
  minWords: 2,
  maxChars: 42,
  maxDuration: 3.5,
  pause: 0.35,
  softPause: 0.15,
  maxLines: 2,
  maxCharsPerLine: 24,
  readingSpeed: 17,
  minDuration: 0.6,
  gap: 0.04,
};

const strip = (w) => String(w || '').toLowerCase().replace(/[.,!?;:।॥—–"'“”‘’()]+$/g, '').replace(/^[("'“‘]+/g, '');
const endsWithPunct = (w) => /[.,!?;:।॥—–]+["'”’)]*$/.test(String(w || ''));
// A trailing comma or full stop settles ambiguous tokens ("the" is an English
// article or Hinglish "थे"): punctuation always allows a break after the word.
const noBreakAfter = (w) => !endsWithPunct(w) && NO_BREAK_AFTER.has(strip(w));

export const NO_BREAK_AFTER = new Set([
  'a', 'an', 'the', 'this', 'that', 'these', 'those', 'my', 'your', 'his', 'her', 'its', 'our', 'their',
  'to', 'for', 'in', 'on', 'at', 'by', 'of', 'with', 'from', 'into', 'onto', 'upon', 'about', 'between',
  'through', 'during', 'before', 'after', 'above', 'below', 'and', 'but', 'or', 'nor', 'so', 'yet',
  'am', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did',
  'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'must', "don't", "won't", "can't", "isn't",
  'ka', 'ki', 'ke', 'ko', 'se', 'me', 'mein', 'ne', 'pe', 'ye', 'wo', 'jo', 'kya', 'kab', 'kaise', 'kyu', 'kyun',
  'aur', 'ya', 'par', 'lekin', 'magar', 'ek', 'is', 'us', 'in', 'un', 'nahi', 'na', 'mat', 'toh', 'bhi', 'hi',
  'sirf', 'apna', 'apni', 'apne', 'mera', 'meri', 'mere', 'tera', 'teri', 'tere', 'uska', 'uski', 'uske',
  'iska', 'iski', 'iske', 'bahut', 'bohot', 'kaafi', 'bilkul', 'agar', 'jab', 'tab', 'phir', 'fir',
  'का', 'की', 'के', 'को', 'से', 'में', 'ने', 'पर', 'और', 'या', 'कि', 'जो', 'यह', 'वह', 'ये', 'वो', 'एक', 'नहीं',
  'भी', 'ही', 'तो', 'अगर', 'जब', 'तब', 'फिर', 'बहुत', 'मेरा', 'मेरी', 'मेरे', 'तेरा', 'तेरी', 'तेरे', 'उसका', 'उसकी', 'उसके',
  'इसका', 'इसकी', 'इसके', 'अपना', 'अपनी', 'अपने', 'सिर्फ', 'क्या', 'कब', 'कैसे', 'क्यों',
]);

// Words that read badly at the start of a block: postpositions and copulas
// that belong with the word before them.
export const NO_BREAK_BEFORE = new Set([
  'hai', 'hain', 'tha', 'thi', 'the', 'hoon', 'ho', 'hoga', 'hogi', 'honge', 'raha', 'rahi', 'rahe',
  'ka', 'ki', 'ke', 'ko', 'se', 'ne', 'pe', 'par', 'mein', 'me', 'wala', 'wali', 'wale', 'tak', 'liye',
  'है', 'हैं', 'था', 'थी', 'थे', 'हूँ', 'हो', 'होगा', 'होगी', 'होंगे', 'रहा', 'रही', 'रहे',
  'का', 'की', 'के', 'को', 'से', 'ने', 'पर', 'में', 'वाला', 'वाली', 'वाले', 'तक', 'लिए',
]);

const SENTENCE_END = /[.!?।॥]+["'”’)]*$/;
const CLAUSE_BREAK = /[,;:—–]+["'”’)]*$/;

// Devanagari matras and other combining marks take no horizontal room, so a
// visual length that ignores them keeps Hindi line balancing honest.
export function visualLength(text) {
  return String(text || '').replace(/\p{M}/gu, '').length;
}

// Speech engines sometimes end a word after the next one has started. Each
// word is cut at the next word's start, so a caption never runs into the one
// after it and two captions are never on screen together.
function untangle(words) {
  for (let i = 0; i < words.length - 1; i++) {
    const next = words[i + 1].start;
    if (words[i].end > next) words[i].end = Math.max(words[i].start, next);
  }
  return words;
}

export function groupWords(rawWords, options = {}) {
  const o = { ...GROUPING_DEFAULTS, ...options };
  const words = [];
  for (const w of rawWords || []) {
    const text = String(w.word ?? w.text ?? '').trim();
    if (!text) continue;
    const start = Number(w.start) || 0;
    const end = Math.max(start, Number(w.end) || start);
    const entry = { word: text, start, end };
    if (w.effect) entry.effect = w.effect;
    words.push(entry);
  }
  if (!words.length) return [];
  untangle(words);

  const blocks = [];
  let group = [];
  let chars = 0;
  const groupChars = (g) => g.reduce((s, w, i) => s + visualLength(w.word) + (i ? 1 : 0), 0);
  const flush = () => {
    if (!group.length) return;
    blocks.push(group);
    group = [];
    chars = 0;
  };
  const breakAllowed = (g, j) => {
    const nxt = j + 1 < g.length ? strip(g[j + 1].word) : '';
    return !noBreakAfter(g[j].word) && !NO_BREAK_BEFORE.has(nxt);
  };
  // A hard limit landing on a function word backs off to the latest clean
  // break so the leftover words open the next block instead.
  const hardFlush = (next) => {
    const last = group.length - 1;
    const nxt = next ? strip(next.word) : '';
    if (!noBreakAfter(group[last].word) && !NO_BREAK_BEFORE.has(nxt)) { flush(); return; }
    for (let j = last - 1; j >= o.minWords - 1; j--) {
      if (breakAllowed(group, j)) {
        const carry = group.slice(j + 1);
        group = group.slice(0, j + 1);
        flush();
        group = carry;
        chars = groupChars(group);
        return;
      }
    }
    flush();
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    group.push(w);
    chars += visualLength(w.word) + (group.length > 1 ? 1 : 0);

    const next = words[i + 1];
    if (!next) break;
    const gap = Math.max(0, next.start - w.end);
    const dur = w.end - group[0].start;
    const nxt = strip(next.word);

    const nextChars = chars + 1 + visualLength(next.word);
    if (group.length >= o.maxWords || dur >= o.maxDuration || nextChars > o.maxChars) { hardFlush(next); continue; }
    // A sentence end always closes the block, even a one-word one; the merge
    // pass below folds a lone sentence tail back into the block before it.
    if (SENTENCE_END.test(w.word)) { flush(); continue; }
    if (group.length < o.minWords) continue;
    if (noBreakAfter(w.word) || NO_BREAK_BEFORE.has(nxt)) continue;
    if (gap >= o.pause) { flush(); continue; }
    if (CLAUSE_BREAK.test(w.word) && group.length >= 3) { flush(); continue; }
    if (group.length >= 4 && gap >= o.softPause) { flush(); continue; }
  }
  flush();

  const merged = [];
  for (const b of blocks) {
    const prev = merged[merged.length - 1];
    // Never pull a word across a sentence end into the previous block.
    const canAbsorb = prev && prev.length + b.length <= o.maxWords &&
      !SENTENCE_END.test(prev[prev.length - 1].word) &&
      b[b.length - 1].end - prev[0].start < o.maxDuration;
    if (b.length === 1 && canAbsorb) prev.push(...b);
    else merged.push(b);
  }

  const captions = merged.map((g, i) => ({
    id: `block_${i}`,
    start: g[0].start,
    end: g[g.length - 1].end,
    text: g.map((w) => w.word).join(' '),
    words: g,
  }));
  return extendForReading(captions, o);
}

/**
 * Builds caption blocks from a split plan (for example one an AI model made)
 * and holds it to the same limits groupWords() keeps:
 *
 *   plan.starts     word indices that open a caption (0 is implied)
 *   plan.emphasize  word indices to mark word.effect = 'emphasize'
 *   plan.spotlight  word indices to mark 'spotlight'; only kept on a word that
 *                   is a caption on its own, otherwise it becomes 'emphasize'
 *
 * The plan is advice, not trusted input: out-of-range or unordered indices are
 * dropped, a sentence end always closes a caption, and a block that breaks
 * maxWords / maxChars / maxDuration is re-split by groupWords() on its own
 * words. One-word captions are allowed unless options.singleWords === false.
 * At most one emphasized word is kept per caption. A word that already has an
 * effect keeps it.
 */
export function captionsFromPlan(rawWords, plan = {}, options = {}) {
  const o = { ...GROUPING_DEFAULTS, ...options };
  const words = [];
  const index = []; // position in rawWords for each kept word
  (rawWords || []).forEach((w, i) => {
    const text = String(w.word ?? w.text ?? '').trim();
    if (!text) return;
    const start = Number(w.start) || 0;
    const end = Math.max(start, Number(w.end) || start);
    const entry = { word: text, start, end };
    if (w.effect) entry.effect = w.effect;
    words.push(entry);
    index.push(i);
  });
  if (!words.length) return [];
  untangle(words);
  const toKept = new Map(index.map((raw, k) => [raw, k]));
  const kept = (list) => new Set((Array.isArray(list) ? list : []).map((i) => toKept.get(Number(i))).filter((k) => k !== undefined));

  const starts = kept(plan.starts);
  starts.add(0);
  for (let k = 0; k < words.length - 1; k++) if (SENTENCE_END.test(words[k].word)) starts.add(k + 1);
  const cuts = [...starts].sort((a, b) => a - b);

  let blocks = [];
  cuts.forEach((from, i) => {
    const g = words.slice(from, cuts[i + 1] ?? words.length);
    if (!g.length) return;
    const chars = g.reduce((s, w, j) => s + visualLength(w.word) + (j ? 1 : 0), 0);
    const tooBig = g.length > o.maxWords || chars > o.maxChars || g[g.length - 1].end - g[0].start > o.maxDuration;
    if (!tooBig) { blocks.push(g); return; }
    // Re-split only this piece with the rules; it keeps word objects intact.
    for (const c of groupWords(g, { ...options })) {
      blocks.push(c.words.map((cw) => g.find((w) => w.start === cw.start && w.word === cw.word) || cw));
    }
  });

  if (o.singleWords === false) {
    const fits = (g, w) => g.length < o.maxWords &&
      g.reduce((s, x) => s + visualLength(x.word) + 1, 0) + visualLength(w.word) <= o.maxChars;
    const merged = [];
    for (const b of blocks) {
      const prev = merged[merged.length - 1];
      if (b.length === 1 && prev && !SENTENCE_END.test(prev[prev.length - 1].word) && fits(prev, b[0])) prev.push(...b);
      else merged.push(b);
    }
    // A lone word left at the front of a sentence joins the block after it.
    blocks = [];
    for (let i = 0; i < merged.length; i++) {
      const b = merged[i];
      const next = merged[i + 1];
      if (b.length === 1 && next && !SENTENCE_END.test(b[0].word) && fits(next, b[0])) { next.unshift(b[0]); continue; }
      blocks.push(b);
    }
  }

  const emphasize = kept(plan.emphasize);
  const spotlight = kept(plan.spotlight);
  const pos = new Map(words.map((w, k) => [w, k]));
  for (const b of blocks) {
    let marked = b.some((w) => w.effect);
    for (const w of b) {
      if (marked) break;
      const k = pos.get(w);
      if (spotlight.has(k) && b.length === 1) { w.effect = 'spotlight'; marked = true; }
      else if (spotlight.has(k) || emphasize.has(k)) { w.effect = 'emphasize'; marked = true; }
    }
  }

  const captions = blocks.map((g, i) => ({
    id: `block_${i}`,
    start: g[0].start,
    end: g[g.length - 1].end,
    text: g.map((w) => w.word).join(' '),
    words: g,
  }));
  return extendForReading(captions, o);
}

// A caption that ends the instant its last word does is unreadable when the
// speaker is fast. Hold it until the next caption starts, up to the reading
// time its length needs.
export function extendForReading(captions, options = {}) {
  const o = { ...GROUPING_DEFAULTS, ...options };
  return captions.map((c, i) => {
    const next = captions[i + 1];
    const need = Math.max(o.minDuration, visualLength(c.text) / o.readingSpeed);
    const wanted = c.start + need;
    const limit = next ? next.start - o.gap : Infinity;
    const end = Math.max(c.end, Math.min(wanted, limit));
    return end === c.end ? c : { ...c, end };
  });
}

// Chooses break indices (word index that starts a new line) that balance line
// lengths by visual character count. Never measures pixels, so browser and
// worker agree.
export function balancedBreaks(words, maxLines = 2, maxCharsPerLine = 24, exactLines = 0) {
  const texts = words.map((w) => (typeof w === 'string' ? w : w.word));
  const n = texts.length;
  if (n < 2 || maxLines < 2) return [];
  const lens = texts.map(visualLength);
  const total = lens.reduce((a, b) => a + b, 0) + (n - 1);
  if (!exactLines && total <= maxCharsPerLine) return [];

  const lineLen = (from, to) => {
    let s = 0;
    for (let i = from; i < to; i++) s += lens[i];
    return s + Math.max(0, to - from - 1);
  };
  const breakPenalty = (i) => {
    let p = 0;
    if (noBreakAfter(texts[i - 1])) p += 40;
    if (NO_BREAK_BEFORE.has(strip(texts[i]))) p += 40;
    if (SENTENCE_END.test(texts[i - 1])) p -= 12;
    else if (CLAUSE_BREAK.test(texts[i - 1])) p -= 6;
    return p;
  };

  const lines = exactLines
    ? Math.min(exactLines, n)
    : Math.min(maxLines, Math.ceil(total / maxCharsPerLine), n);
  if (lines <= 1) return [];

  let best = null;
  const search = (from, remaining, acc, cost) => {
    if (remaining === 1) {
      const len = lineLen(from, n);
      const c = cost + Math.abs(len - total / lines) + (n - from === 1 ? 25 : 0) + (Number.isFinite(maxCharsPerLine) && len > maxCharsPerLine ? (len - maxCharsPerLine) * 3 : 0);
      if (!best || c < best.cost) best = { cost: c, breaks: acc };
      return;
    }
    for (let i = from + 1; i <= n - (remaining - 1); i++) {
      const len = lineLen(from, i);
      const c = cost + Math.abs(len - total / lines) + breakPenalty(i) + (i - from === 1 && from === 0 ? 8 : 0) + (Number.isFinite(maxCharsPerLine) && len > maxCharsPerLine ? (len - maxCharsPerLine) * 3 : 0);
      if (best && c > best.cost) continue;
      search(i, remaining - 1, [...acc, i], c);
    }
  };
  search(0, lines, [], 0);
  return best ? best.breaks : [];
}

export function captionsToSrt(captions) {
  const t = (s) => {
    const v = Math.max(0, Number(s) || 0);
    const h = Math.floor(v / 3600), m = Math.floor((v % 3600) / 60), sec = Math.floor(v % 60), ms = Math.round((v % 1) * 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
  };
  return captions.map((c, i) => `${i + 1}\n${t(c.start)} --> ${t(c.end)}\n${String(c.text || '').replace(/\s+/g, ' ').trim()}`).join('\n\n');
}

const srtSeconds = (stamp) => {
  const [h, m, rest] = stamp.trim().split(':');
  const [s, ms] = (rest || '').split(/[,.]/);
  return Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms || 0) / 1000;
};

/** Reads captions back out of an SRT, the inverse of captionsToSrt. Blocks without a timing line are skipped. */
export function captionsFromSrt(srt) {
  return String(srt || '').replace(/\r/g, '').split(/\n\s*\n/).flatMap((block) => {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const timing = lines.find((l) => l.includes('-->'));
    if (!timing) return [];
    const [start, end] = timing.split('-->').map(srtSeconds);
    const text = lines.filter((l) => l !== timing && !/^\d+$/.test(l)).join(' ');
    return [{ start, end, text }];
  });
}

/**
 * Seeds captions from a transcript that has no timings at all: one caption
 * per sentence, spread across `duration` seconds by word count.
 */
export function seedCaptions(transcript, duration) {
  const source = String(transcript || '').trim();
  const sentences = source.split(/[.!?]\s+/).map((l) => l.trim()).filter(Boolean).slice(0, 40);
  if (!sentences.length) return [];
  const weights = sentences.map((c) => Math.max(1, c.split(/\s+/).length));
  const total = weights.reduce((a, b) => a + b, 0);
  const GAP = 0.05;
  const usable = Math.max(duration - GAP * (sentences.length - 1), sentences.length * 0.5);
  let cursor = 0;
  return extendForReading(sentences.map((text, i) => {
    const start = cursor;
    const end = Math.min(duration, cursor + (weights[i] / total) * usable);
    cursor = end + GAP;
    return { start, end, text };
  }));
}
