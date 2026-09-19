// Caption list helpers for the editor. Styling lives in the shared engine;
// a caption carries only timing, text, words and an optional style override.

import { captionsToSrt, extendForReading } from '@caption-engine';

export const normalizeToLatin = (value) =>
  String(value || '')
    .replace(/\r?\n+/g, ' ')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[/|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\s+/, '');

const toNumber = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

export const normalizeSubtitle = (subtitle, index = 0) => {
  const start = Math.max(0, toNumber(subtitle.start, index * 2));
  const end = Math.max(start + 0.2, toNumber(subtitle.end, start + 2));
  const out = {
    id: subtitle.id ?? index + 1,
    start,
    end,
    text: normalizeToLatin(String(subtitle.text || '')),
  };
  if (Array.isArray(subtitle.words) && subtitle.words.length) out.words = subtitle.words;
  if (Array.isArray(subtitle.manualBreaks) && subtitle.manualBreaks.length) out.manualBreaks = subtitle.manualBreaks;
  if (subtitle.style && Object.keys(subtitle.style).length) out.style = subtitle.style;
  return out;
};

export const subtitlesToSrt = (subtitles) => captionsToSrt(subtitles);

export const parseSrtToSubtitles = (srtContent) => {
  const blocks = String(srtContent || '').replace(/\r/g, '').split('\n\n').map((b) => b.trim()).filter(Boolean);
  const toSeconds = (t) => {
    const [h, m, secMs] = t.split(':');
    const [s, ms] = secMs.split(',');
    return Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000;
  };
  return blocks.map((block, index) => {
    const lines = block.split('\n');
    const timeLine = lines.find((l) => l.includes('-->')) || '';
    const textLines = lines.filter((l) => l !== timeLine && !/^\d+$/.test(l));
    const [startRaw, endRaw] = timeLine.split('-->').map((p) => p.trim());
    return normalizeSubtitle({ id: index + 1, start: toSeconds(startRaw), end: toSeconds(endRaw), text: textLines.join(' ') }, index);
  });
};

// Used only when a video has a transcript but no timings at all.
export const generateSeedSubtitles = (text, duration = 12) => {
  const source = (text || '').trim();
  if (!source) return [normalizeSubtitle({ id: 1, start: 0, end: Math.max(2, duration * 0.5), text: 'Edit your first caption' }, 0)];

  const chunks = source.split(/[.!?]\s+/).map((l) => l.trim()).filter(Boolean).slice(0, 40);
  if (!chunks.length) return [normalizeSubtitle({ id: 1, start: 0, end: Math.max(2, duration * 0.5), text: source }, 0)];

  const weights = chunks.map((c) => Math.max(1, c.split(/\s+/).length));
  const total = weights.reduce((a, b) => a + b, 0);
  const GAP = 0.05;
  const usable = Math.max(duration - GAP * (chunks.length - 1), chunks.length * 0.5);

  let cursor = 0;
  const seeded = chunks.map((chunk, i) => {
    const start = cursor;
    const end = Math.min(duration, cursor + (weights[i] / total) * usable);
    cursor = end + GAP;
    return normalizeSubtitle({ id: i + 1, start, end, text: chunk }, i);
  });
  return extendForReading(seeded);
};

/**
 * Splits a caption before word `wordIdx`, returning the two halves, or null
 * when there is nothing on one side of the split. Used by the word menu and
 * by the timeline's Split at playhead.
 */
export const splitCaptionAt = (sub, wordIdx) => {
  const words = Array.isArray(sub?.words) ? sub.words : [];
  if (wordIdx <= 0 || wordIdx >= words.length) return null;
  const a = words.slice(0, wordIdx);
  const b = words.slice(wordIdx);
  return [
    { ...sub, end: a[a.length - 1].end, text: a.map((w) => w.word).join(' '), words: a },
    { ...sub, id: `${sub.id}_split_${Date.now()}`, start: b[0].start, text: b.map((w) => w.word).join(' '), words: b },
  ];
};
