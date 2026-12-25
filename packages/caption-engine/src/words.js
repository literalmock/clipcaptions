export function tokenize(text) {
  return String(text || '').split(/\s+/).filter(Boolean);
}

// Evenly spaced timestamps for captions that have no word data.
export function fallbackWords(caption) {
  const tokens = tokenize(caption.text);
  const start = Number(caption.start) || 0;
  const end = Math.max(start + 0.2, Number(caption.end) || start + 0.2);
  const dur = end - start;
  const n = Math.max(tokens.length, 1);
  return tokens.map((word, i) => ({
    word,
    start: start + (dur * i) / n,
    end: i === tokens.length - 1 ? end : start + (dur * (i + 1)) / n,
  }));
}

export function wordsOf(caption) {
  return Array.isArray(caption.words) && caption.words.length ? caption.words : fallbackWords(caption);
}

export function textMatchesWords(caption) {
  if (!Array.isArray(caption.words) || !caption.words.length) return false;
  const joined = caption.words.map((w) => w.word).join(' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const text = String(caption.text || '').replace(/\s+/g, ' ').trim().toLowerCase();
  return joined === text;
}

// Re-fits edited text onto the existing word timings.
// Same token count: keep every timestamp, swap the text.
// Different count: distribute the old timeline proportionally so a small
// edit (fixing one word) does not reset the whole caption to even spacing.
export function realignWords(caption, newText) {
  const tokens = tokenize(newText);
  const old = Array.isArray(caption.words) ? caption.words : [];
  if (!tokens.length) return [];
  if (old.length === tokens.length) {
    return old.map((w, i) => ({ ...w, word: tokens[i] }));
  }
  const start = old.length ? old[0].start : Number(caption.start) || 0;
  const end = old.length ? old[old.length - 1].end : Math.max(start + 0.2, Number(caption.end) || start + 0.2);
  const total = Math.max(end - start, 0.001);
  const weights = tokens.map((tk) => Math.max(1, tk.replace(/[^\p{L}\p{N}]/gu, '').length));
  const weightSum = weights.reduce((a, b) => a + b, 0);
  let cursor = start;
  return tokens.map((word, i) => {
    const span = (weights[i] / weightSum) * total;
    const w = { word, start: cursor, end: i === tokens.length - 1 ? end : cursor + span };
    const prev = old[i];
    if (prev?.effect && prev.word.toLowerCase() === word.toLowerCase()) w.effect = prev.effect;
    cursor = w.end;
    return w;
  });
}

export function applyTextTransform(text, transform) {
  if (transform === 'uppercase') return text.toLocaleUpperCase();
  if (transform === 'lowercase') return text.toLocaleLowerCase();
  if (transform === 'capitalize') return text.replace(/(^|\s)(\p{L})/gu, (m, sp, ch) => sp + ch.toLocaleUpperCase());
  return text;
}
