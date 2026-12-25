/**
 * SarvamProvider — Sarvam AI Saaras v4
 * ======================================
 * Sends one audio chunk (<= ~29s, the REST limit is 30s) to Sarvam speech-to-text
 * and normalizes the result to the unified TranscriptionResult shape.
 *
 * saaras:v4 with timestamp_granularity=word returns a real timing per word:
 *   { transcript, words: [{ text, start, end }], ... }
 * saaras:v3 only returned one span for the whole chunk, so its "word" timings
 * were the chunk duration spread evenly over the words. That path is kept as a
 * fallback for SARVAM_MODEL=saaras:v3.
 *
 * Trailing silence: with word timestamps on, Sarvam drops a word that is cut
 * off at the very end of the file (measured 2026-12-01: "Start your" vanished
 * from a clip cut mid-word, and came back with 1s of silence appended). So the
 * chunk is padded with TAIL_PAD_SECONDS of silence before upload; the chunker
 * keeps chunks short enough that the padded file stays under the 30s limit.
 */

import fs from 'fs';
import path from 'path';
import { TranscriptionProvider } from '../TranscriptionProvider.js';

const SARVAM_API_URL = 'https://api.sarvam.ai/speech-to-text';
const SARVAM_MODEL   = process.env.SARVAM_MODEL || 'saaras:v4';
const WORD_TIMESTAMPS = !/^saaras:v3$/.test(SARVAM_MODEL);
export const TAIL_PAD_SECONDS = 1;
const MAX_UPLOAD_SECONDS = 29.9; // Sarvam REST rejects anything over 30.0s

// Appends `seconds` of silence to a PCM WAV buffer. Anything that isn't plain
// PCM WAV (mp3 retry files, odd headers) is returned unchanged.
const padWavWithSilence = (buf, seconds) => {
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return buf;
  let pos = 12, fmt = null;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (id === 'fmt ') {
      fmt = { format: buf.readUInt16LE(pos + 8), byteRate: buf.readUInt32LE(pos + 16), blockAlign: buf.readUInt16LE(pos + 20) };
    } else if (id === 'data') {
      if (!fmt || fmt.format !== 1) return buf;
      const dataEnd = Math.min(pos + 8 + size, buf.length);
      let padBytes = Math.round(fmt.byteRate * seconds);
      padBytes -= padBytes % fmt.blockAlign;
      const out = Buffer.concat([buf.subarray(0, dataEnd), Buffer.alloc(padBytes)]);
      out.writeUInt32LE(dataEnd - pos - 8 + padBytes, pos + 4);
      out.writeUInt32LE(out.length - 8, 4);
      return out;
    }
    pos += 8 + size + (size % 2);
  }
  return buf;
};

const wavDurationSeconds = (buf) => {
  try {
    if (buf.toString('ascii', 0, 4) !== 'RIFF') return null;
    let pos = 12, byteRate = null;
    while (pos + 8 <= buf.length) {
      const id = buf.toString('ascii', pos, pos + 4);
      const size = buf.readUInt32LE(pos + 4);
      if (id === 'fmt ') byteRate = buf.readUInt32LE(pos + 16);
      if (id === 'data') return byteRate ? Math.min(size, buf.length - pos - 8) / byteRate : null;
      pos += 8 + size + (size % 2);
    }
  } catch { /* not a wav */ }
  return null;
};

// ── Language helpers (copied verbatim from sarvamTranscribeService.js) ────────

const getLanguageCode = (language) => {
  const map = {
    english:  'en-IN',
    hindi:    'hi-IN',
    hinglish: 'hi-IN', // Sarvam auto-detects code-mixed speech well with hi-IN
  };
  return map[language] || 'unknown';
};

const getMode = (language) => {
  if (language === 'hinglish') return 'translit';
  return 'transcribe';
};

// ── Provider ──────────────────────────────────────────────────────────────────

export class SarvamProvider extends TranscriptionProvider {
  constructor(config = {}) {
    super(config);
    this._apiKey = config.apiKey || process.env.SARVAM_API_KEY;
  }

  get name() { return 'sarvam'; }

  get apiKey() { return this._apiKey; }

  get supportedLanguages() {
    return ['hi', 'en', 'hinglish', 'hindi', 'english', 'bn', 'gu', 'kn', 'ml', 'mr', 'od', 'pa', 'ta', 'te'];
  }

  /**
   * Transcribes a single audio chunk via Sarvam AI.
   *
   * @param {string} audioPath
   * @param {{ language?: string }} options
   * @returns {Promise<import('../TranscriptionProvider.js').TranscriptionResult>}
   */
  async transcribe(audioPath, options = {}) {
    const language = options.language || 'hinglish';
    const apiKey   = this._apiKey;

    if (!apiKey) {
      throw new Error('SarvamProvider: SARVAM_API_KEY is not set');
    }

    const rawBuffer  = fs.readFileSync(audioPath);
    const ext        = path.extname(audioPath).replace('.', '') || 'wav';
    const realDuration = ext === 'wav' ? wavDurationSeconds(rawBuffer) : null;
    const pad = realDuration != null ? Math.max(0, Math.min(TAIL_PAD_SECONDS, MAX_UPLOAD_SECONDS - realDuration)) : 0;
    const fileBuffer = pad > 0 ? padWavWithSilence(rawBuffer, pad) : rawBuffer;
    const mimeMap    = { wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg' };
    const mimeType   = mimeMap[ext] || 'audio/wav';

    const formData = new FormData();
    formData.append('file', new Blob([fileBuffer], { type: mimeType }), `chunk.${ext}`);
    formData.append('model', SARVAM_MODEL);
    formData.append('language_code', getLanguageCode(language));
    formData.append('mode', getMode(language));
    formData.append('with_timestamps', 'true');
    if (WORD_TIMESTAMPS) formData.append('timestamp_granularity', 'word');

    const response = await fetch(SARVAM_API_URL, {
      method: 'POST',
      headers: { 'api-subscription-key': apiKey },
      body: formData,
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`Sarvam API error ${response.status}: ${errorBody}`);
    }

    const result = await response.json();

    // Normalize Sarvam response → unified TranscriptionResult
    const words = [];
    // Words land in the padded silence only by rounding; keep them inside the real audio.
    const clamp = (t) => (realDuration != null ? Math.min(t, realDuration) : t);
    if (Array.isArray(result.words) && result.words.length) {
      // saaras:v4 word granularity: { text, start, end } per word
      for (const w of result.words) {
        const text = String(w.text ?? w.word ?? '').trim();
        const start = Number(w.start), end = Number(w.end);
        if (!text || !Number.isFinite(start) || !Number.isFinite(end)) continue;
        words.push({ word: text, start: clamp(start), end: clamp(Math.max(start, end)), confidence: 1.0 });
      }
    } else if (result.timestamps && Array.isArray(result.timestamps.words)) {
      // saaras:v3: { timestamps: { words[], start_time_seconds[], end_time_seconds[] } },
      // often one span per chunk, spread evenly over its words.
      const tsWords  = result.timestamps.words;
      const tsStarts = result.timestamps.start_time_seconds;
      const tsEnds   = result.timestamps.end_time_seconds;

      for (let i = 0; i < tsWords.length; i++) {
        if (tsWords[i] && tsStarts[i] != null && tsEnds[i] != null) {
          // Sarvam sometimes packs multiple words in one timestamp element
          const parts        = String(tsWords[i]).trim().split(/\s+/).filter(Boolean);
          const duration     = tsEnds[i] - tsStarts[i];
          const wordDuration = duration / Math.max(parts.length, 1);

          parts.forEach((w, j) => {
            words.push({
              word:       w,
              start:      clamp(tsStarts[i] + j * wordDuration),
              end:        clamp(tsStarts[i] + (j + 1) * wordDuration),
              confidence: 1.0,
            });
          });
        }
      }
    }

    return {
      words,
      text:     (result.transcript || words.map((w) => w.word).join(' ')).replace(/\s*\n\s*/g, ' '),
      language: language,
      provider: this.name,
    };
  }
}
