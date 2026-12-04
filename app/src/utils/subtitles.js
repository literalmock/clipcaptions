// Caption list helpers for the editor. Styling lives in the shared engine;
// a caption carries only timing, text, words and an optional style override.

import { captionsToSrt, captionsFromSrt } from '@caption-engine';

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

export const parseSrtToSubtitles = (srtContent) =>
  captionsFromSrt(srtContent).map((c, i) => normalizeSubtitle({ ...c, id: i + 1 }, i));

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
