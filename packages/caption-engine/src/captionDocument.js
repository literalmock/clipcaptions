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
import { captionsFromSrt, seedCaptions } from './grouping.js';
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
  } else if (v.subtitleSrt && captionsFromSrt(v.subtitleSrt).length) {
    source = 'srt';
    captions = captionsFromSrt(v.subtitleSrt);
  } else if (seedCaptions(v.transcription, SEED_DURATION).length) {
    source = 'transcript';
    captions = seedCaptions(v.transcription, SEED_DURATION);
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
