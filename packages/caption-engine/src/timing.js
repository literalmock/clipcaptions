// Captions are kept sorted by start. All lookups are O(log n).

export function sortCaptions(captions) {
  return [...captions].sort((a, b) => a.start - b.start || a.end - b.end);
}

export function lastStartedIndex(captions, t) {
  let lo = 0, hi = captions.length - 1, best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (captions[mid].start <= t) { best = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return best;
}

export function findCaptionAt(captions, t) {
  const i = lastStartedIndex(captions, t);
  if (i < 0) return null;
  const c = captions[i];
  return t <= c.end ? c : null;
}

// Captions whose visible window [start, end + tail] contains t. `tail` covers
// exit animations that keep drawing after `end`. Overlapping captions all
// render, in start order.
export function visibleCaptionsAt(captions, t, tail = 0, lookback = 8) {
  const out = [];
  const i = lastStartedIndex(captions, t);
  const from = Math.max(0, i - lookback);
  for (let k = from; k <= i; k++) {
    const c = captions[k];
    if (t >= c.start && t <= c.end + tail) out.push(c);
  }
  return out;
}

export function activeWordIndexAt(words, t) {
  let lo = 0, hi = words.length - 1, idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (words[mid].start <= t) { idx = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return idx;
}

export function wordProgress(word, t, fallbackDuration = 0.2) {
  const dur = Math.max(word.end - word.start, 0.001);
  return Math.min(1, Math.max(0, (t - word.start) / (dur || fallbackDuration)));
}
