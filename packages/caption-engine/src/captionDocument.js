// The Caption document: the sorted list of captions a project shows, and the
// edits that change it. Every edit is a pure function from document to a new
// document, and every edit returns a document that holds these invariants:
//
//   - captions are sorted by start
//   - each caption's words lie within [start, end]
//   - a caption with words has its text rebuilt from them
//   - every caption has an id, and an edit never changes an existing one
//
// Caption: { id, start, end, text, words, manualBreaks }
// Word:    { word, start, end, effect }

// Milliseconds: repeated drags would otherwise collect float noise.
const ms = (t) => Math.round(t * 1000) / 1000;

function settle(captions) {
  return [...captions].sort((x, y) => x.start - y.start);
}

// Rebuilt when a caption enters the document. Edits that change a word's text
// rebuild it again; move and trim leave word text alone, so they don't.
function withText(c) {
  if (!c.words?.length) return c;
  const text = c.words.map((x) => x.word).join(' ');
  return text === c.text ? c : { ...c, text };
}

let issued = 0;
const newId = (taken) => {
  let id;
  do id = `caption_${Date.now().toString(36)}_${(issued++).toString(36)}`; while (taken.has(id));
  return id;
};

/**
 * Builds a document from stored or freshly grouped captions. Captions without
 * an id get one here; every edit after this keeps it.
 */
export function captionDocument(captions) {
  const list = captions || [];
  const taken = new Set(list.map((c) => c.id).filter((id) => id !== undefined && id !== null));
  return settle(list.map((c) => withText(c.id !== undefined && c.id !== null ? c : { ...c, id: newId(taken) })));
}

/** Moves a caption to start at `start`, keeping its length; its words move with it. */
export function moveCaption(doc, id, start) {
  return settle(doc.map((c) => {
    if (c.id !== id) return c;
    const delta = start - c.start;
    return {
      ...c,
      start: ms(c.start + delta),
      end: ms(c.end + delta),
      words: c.words?.map((x) => ({ ...x, start: ms(x.start + delta), end: ms(x.end + delta) })),
    };
  }));
}

const clampWord = (x, start, end) => ({
  ...x,
  start: Math.min(Math.max(x.start, start), end),
  end: Math.min(Math.max(x.end, start), end),
});

/**
 * Moves one edge of a caption to `time`; `edge` is 'start' or 'end'. The edge
 * stops at the other one. Words the new edge cuts are clamped to it, so a word
 * trimmed out entirely becomes zero length at the edge rather than leaving the
 * caption.
 */
export function trimCaption(doc, id, edge, time) {
  return settle(doc.map((c) => {
    if (c.id !== id) return c;
    const start = edge === 'start' ? ms(Math.min(time, c.end)) : c.start;
    const end = edge === 'end' ? ms(Math.max(time, c.start)) : c.end;
    return { ...c, start, end, words: c.words?.map((x) => clampWord(x, start, end)) };
  }));
}
