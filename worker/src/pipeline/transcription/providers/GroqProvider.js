/**
 * GroqProvider — Groq Whisper
 * ============================
 * Uses Groq's OpenAI-compatible transcription endpoint with the
 * whisper-large-v3-turbo model (fastest option on Groq Cloud).
 *
 * Groq verbose_json response shape:
 *   {
 *     text: "full transcript",
 *     words: [
 *       { word: "hello", start: 0.0, end: 0.5 },
 *       ...
 *     ],
 *     language: "en"
 *   }
 *
 * Rate limits (free tier): 20 requests/min, 2000 requests/day.
 * The pipeline adds a configurable inter-chunk delay to stay within limits.
 */

import fs from 'fs';
import FormData from 'form-data';
import axios from 'axios';
import { TranscriptionProvider } from '../TranscriptionProvider.js';

const GROQ_API_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';

// Max file size Groq accepts per request
const MAX_CHUNK_MB = 25;

export class GroqProvider extends TranscriptionProvider {
  constructor(config = {}) {
    super(config);
    this._apiKey = config.apiKey || process.env.GROQ_API_KEY;
    this.model = config.model || process.env.GROQ_MODEL || 'whisper-large-v3';
    // Options: 'whisper-large-v3' | 'whisper-large-v3-turbo' | 'distil-whisper-large-v3-en'
  }

  get name() { return 'groq'; }

  get apiKey() { return this._apiKey; }

  get supportedLanguages() {
    // Whisper supports 97+ languages; listing the ones most relevant for this app
    return [
      'en', 'hi', 'hinglish', 'hindi', 'english',
      'es', 'fr', 'de', 'it', 'pt', 'nl', 'ja', 'ko', 'zh',
      'ar', 'bn', 'gu', 'kn', 'ml', 'mr', 'pa', 'ta', 'te', 'ur',
      'ru', 'tr', 'pl', 'uk', 'vi', 'th', 'id', 'ms', 'fi', 'sv', 'da', 'no',
    ];
  }

  /**
   * @param {string} audioPath
   * @param {{ language?: string }} options
   * @returns {Promise<import('../TranscriptionProvider.js').TranscriptionResult>}
   */
  async transcribe(audioPath, options = {}) {
    if (!this._apiKey) {
      throw new Error('GroqProvider: GROQ_API_KEY is not set');
    }

    // Guard: Groq rejects files over 25 MB
    const stats = fs.statSync(audioPath);
    const sizeMB = stats.size / (1024 * 1024);
    if (sizeMB > MAX_CHUNK_MB) {
      throw new Error(
        `GroqProvider: audio chunk is ${sizeMB.toFixed(1)} MB — ` +
        `exceeds Groq's ${MAX_CHUNK_MB} MB limit. Reduce chunk duration.`
      );
    }

    // Map internal language names → ISO-639-1 codes Whisper understands
    const langMap = { hinglish: 'hi', hindi: 'hi', english: 'en' };
    // If language is explicitly null or not provided → auto-detect (omit the field)
    const rawLang = options.language;
    const langCode = rawLang
      ? ((langMap[rawLang] || rawLang))
      : null; // null = auto-detect

    const form = new FormData();
    form.append('file', fs.createReadStream(audioPath), {
      filename: 'chunk.wav',
      contentType: 'audio/wav',
    });
    form.append('model', this.model);
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'word');
    if (langCode) {
      form.append('language', langCode);
    }
    form.append('temperature', '0');

    if (options.prompt) {
      form.append('prompt', options.prompt);
    }

    const response = await axios.post(GROQ_API_URL, form, {
      headers: {
        'Authorization': `Bearer ${this._apiKey}`,
        ...form.getHeaders(),
      },
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
      timeout: 120_000, // 2 min
    });

    const data = response.data;

    // Normalize → unified format
    let rawWords = [];
    if (data.words && data.words.length > 0) {
      rawWords = data.words;
    } else if (data.segments && data.segments.length > 0) {
      // Fallback: API ignored timestamp_granularities, gave us segments
      rawWords = data.segments.map(s => ({ word: s.text, start: s.start, end: s.end }));
    }

    const words = [];
    for (const w of rawWords) {
      const parts = String(w.word || '').trim().split(/\\s+/).filter(Boolean);
      if (!parts.length) continue;
      const duration = (w.end || 0) - (w.start || 0);
      const wordDuration = duration / parts.length;
      parts.forEach((p, j) => {
        words.push({
          word: p,
          start: (w.start || 0) + (j * wordDuration),
          end: (w.start || 0) + ((j + 1) * wordDuration),
          confidence: 1.0,
        });
      });
    }

    return {
      words,
      text: data.text || words.map((w) => w.word).join(' '),
      language: data.language || langCode || 'unknown',
      provider: this.name,
    };
  }
}
