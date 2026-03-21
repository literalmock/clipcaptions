/**
 * OpenAIProvider — OpenAI Whisper-1
 * ===================================
 * Uses OpenAI's audio transcription endpoint.  The response format is
 * identical to Groq's verbose_json, so the normalization logic is the same.
 *
 * Timeout is set generously (5 min) as OpenAI can be slower than Groq.
 * Max file size: 25 MB per request.
 */

import fs from 'fs';
import FormData from 'form-data';
import axios from 'axios';
import { TranscriptionProvider } from '../TranscriptionProvider.js';

const OPENAI_API_URL = 'https://api.openai.com/v1/audio/transcriptions';
const MAX_CHUNK_MB   = 25;

export class OpenAIProvider extends TranscriptionProvider {
  constructor(config = {}) {
    super(config);
    this._apiKey = config.apiKey || process.env.OPENAI_API_KEY;
    this.model   = config.model || process.env.OPENAI_MODEL || 'whisper-1';
  }

  get name() { return 'openai'; }

  get apiKey() { return this._apiKey; }

  get supportedLanguages() {
    return [
      'en', 'hi', 'hinglish', 'hindi', 'english',
      'es', 'fr', 'de', 'it', 'pt', 'nl', 'ja', 'ko', 'zh',
      'ar', 'bn', 'gu', 'kn', 'ml', 'mr', 'pa', 'ta', 'te', 'ur',
      'ru', 'tr', 'pl', 'uk', 'vi', 'th', 'id', 'ms',
    ];
  }

  /**
   * @param {string} audioPath
   * @param {{ language?: string }} options
   * @returns {Promise<import('../TranscriptionProvider.js').TranscriptionResult>}
   */
  async transcribe(audioPath, options = {}) {
    if (!this._apiKey) {
      throw new Error('OpenAIProvider: OPENAI_API_KEY is not set');
    }

    // Guard: OpenAI rejects files over 25 MB
    const stats  = fs.statSync(audioPath);
    const sizeMB = stats.size / (1024 * 1024);
    if (sizeMB > MAX_CHUNK_MB) {
      throw new Error(
        `OpenAIProvider: audio chunk is ${sizeMB.toFixed(1)} MB — ` +
        `exceeds OpenAI's ${MAX_CHUNK_MB} MB limit. Reduce chunk duration.`
      );
    }

    // Map internal language names → ISO-639-1 codes Whisper understands
    const langMap  = { hinglish: 'hi', hindi: 'hi', english: 'en' };
    const langCode = (options.language && langMap[options.language]) ||
                     options.language ||
                     'hi';

    const form = new FormData();
    form.append('file',   fs.createReadStream(audioPath), {
      filename:    'chunk.wav',
      contentType: 'audio/wav',
    });
    form.append('model',           this.model);
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'word');
    form.append('language',    langCode);
    form.append('temperature', '0');

    if (options.prompt) {
      form.append('prompt', options.prompt);
    }

    const response = await axios.post(OPENAI_API_URL, form, {
      headers: {
        'Authorization': `Bearer ${this._apiKey}`,
        ...form.getHeaders(),
      },
      maxContentLength: Infinity,
      maxBodyLength:    Infinity,
      timeout:          300_000, // 5 min — OpenAI can be slower
    });

    const data = response.data;

    // Normalize → unified format (identical shape to Groq verbose_json)
    let rawWords = [];
    if (data.words && data.words.length > 0) {
      rawWords = data.words;
    } else if (data.segments && data.segments.length > 0) {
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
      text:     data.text || words.map((w) => w.word).join(' '),
      language: data.language || langCode,
      provider: this.name,
    };
  }
}
