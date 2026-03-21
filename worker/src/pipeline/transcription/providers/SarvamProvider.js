/**
 * SarvamProvider — Sarvam AI Saaras v3
 * ======================================
 * Wraps the existing Sarvam API call that lives in sarvamTranscribeService.js.
 * The API call itself is unchanged — we just moved it here and normalized
 * the response shape to match the unified TranscriptionResult format.
 *
 * Sarvam response shape:
 *   {
 *     transcript: "...",
 *     timestamps: {
 *       words: [...],
 *       start_time_seconds: [...],
 *       end_time_seconds: [...]
 *     }
 *   }
 */

import fs from 'fs';
import path from 'path';
import { TranscriptionProvider } from '../TranscriptionProvider.js';

const SARVAM_API_URL = 'https://api.sarvam.ai/speech-to-text';
const SARVAM_MODEL   = 'saaras:v3';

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
   * This is the exact same API call that was in sarvamTranscribeService.js —
   * refactored into this class without altering the fetch logic.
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

    // ── Exact API call from the original sarvamTranscribeService.js ──────────
    const fileBuffer = fs.readFileSync(audioPath);
    const ext        = path.extname(audioPath).replace('.', '') || 'wav';
    const mimeMap    = { wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg' };
    const mimeType   = mimeMap[ext] || 'audio/wav';

    const formData = new FormData();
    formData.append('file', new Blob([fileBuffer], { type: mimeType }), `chunk.${ext}`);
    formData.append('model', SARVAM_MODEL);
    formData.append('language_code', getLanguageCode(language));
    formData.append('mode', getMode(language));
    formData.append('with_timestamps', 'true');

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
    // ── End of original API call ──────────────────────────────────────────────

    // Normalize Sarvam response → unified TranscriptionResult
    // Sarvam returns: { transcript, timestamps: { words[], start_time_seconds[], end_time_seconds[] } }
    const words = [];
    if (result.timestamps && Array.isArray(result.timestamps.words)) {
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
              start:      tsStarts[i] + j * wordDuration,
              end:        tsStarts[i] + (j + 1) * wordDuration,
              confidence: 1.0,
            });
          });
        }
      }
    }

    return {
      words,
      text:     result.transcript || words.map((w) => w.word).join(' '),
      language: language,
      provider: this.name,
    };
  }
}
