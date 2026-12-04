// Caption list helpers for the editor. Styling lives in the shared engine;
// a caption carries only timing, text, words and an optional style override.

import { captionsToSrt } from '@caption-engine';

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
