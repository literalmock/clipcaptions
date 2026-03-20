/**
 * Sarvam AI Transcription Service
 * ================================
 * Single-step transcription pipeline using Sarvam AI's Saaras v3 model.
 *
 * Architecture:
 *   Audio file → chunk into ≤30s segments (Sarvam REST API limit)
 *   → POST each chunk to /speech-to-text (saaras:v3, mode: translit, with_timestamps)
 *   → Merge word-level timestamps across chunks
 *   → Return { text, words: [{ word, start, end }] }
 *
 * This replaces the old multi-provider pipeline (Groq + ElevenLabs + DeepSeek verification).
 */

import fs from 'fs';
import path from 'path';
import { splitAudioIntoChunks } from './audioChunker.js';

// ── Configuration ─────────────────────────────────────────────────────────────
const SARVAM_API_URL = 'https://api.sarvam.ai/speech-to-text';
const SARVAM_MODEL = 'saaras:v3';
const SARVAM_MODE = 'translit'; // Romanized output for Hinglish captions
const CHUNK_SECONDS = 29; // Just under the 30s REST API limit
const MAX_CONCURRENT_REQUESTS = 3; // Concurrency for chunk processing
const MAX_RETRIES = 2; // Retry failed chunks
const RETRY_DELAY_MS = 1500;

// ── Simple LRU Cache for repeated requests ────────────────────────────────────
const transcriptionCache = new Map();
const CACHE_MAX_SIZE = 50;
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

const getCacheKey = (audioPath) => {
  const stat = fs.statSync(audioPath);
  return `${path.basename(audioPath)}:${stat.size}:${stat.mtimeMs}`;
};

const getCached = (key) => {
  const entry = transcriptionCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
    transcriptionCache.delete(key);
    return null;
  }
  return entry.data;
};

const setCache = (key, data) => {
  // Evict oldest if at capacity
  if (transcriptionCache.size >= CACHE_MAX_SIZE) {
    const oldestKey = transcriptionCache.keys().next().value;
    transcriptionCache.delete(oldestKey);
  }
  transcriptionCache.set(key, { data, timestamp: Date.now() });
};

// ── Helpers ───────────────────────────────────────────────────────────────────

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Maps internal language names to Sarvam BCP-47 language codes.
 */
const getLanguageCode = (language) => {
  const map = {
    english: 'en-IN',
    hindi: 'hi-IN',
    hinglish: 'hi-IN', // Sarvam auto-detects code-mixed speech well with hi-IN
  };
  return map[language] || 'unknown';
};

/**
 * Determines the best Sarvam mode for the given language.
 * - 'translit' for hinglish (produces Romanized output)
 * - 'transcribe' for hindi (produces Devanagari)
 * - 'transcribe' for english
 */
const getMode = (language) => {
  if (language === 'hinglish') return 'translit';
  return 'transcribe';
};

/**
 * Clean up a temporary chunk directory (best-effort).
 */
const removePathSafe = (targetPath) => {
  if (!targetPath || !fs.existsSync(targetPath)) return;
  try {
    fs.rmSync(targetPath, { recursive: true, force: true });
  } catch {
    // best-effort cleanup
  }
};

// ── Core API Call ─────────────────────────────────────────────────────────────

/**
 * Calls Sarvam AI speech-to-text REST API for a single audio chunk.
 *
 * @param {string} audioPath - Path to the audio file (≤30s, WAV preferred)
 * @param {string} language - 'english' | 'hindi' | 'hinglish'
 * @returns {Promise<{ transcript: string, words: Array<{ word: string, start: number, end: number }> }>}
 */
const transcribeChunk = async (audioPath, language = 'hinglish') => {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) {
    throw new Error('SARVAM_API_KEY is not set in the environment');
  }

  const fileBuffer = fs.readFileSync(audioPath);
  const ext = path.extname(audioPath).replace('.', '') || 'wav';
  const mimeMap = { wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg' };
  const mimeType = mimeMap[ext] || 'audio/wav';

  const formData = new FormData();
  formData.append('file', new Blob([fileBuffer], { type: mimeType }), `chunk.${ext}`);
  formData.append('model', SARVAM_MODEL);
  formData.append('language_code', getLanguageCode(language));
  formData.append('mode', getMode(language));
  formData.append('with_timestamps', 'true');

  const response = await fetch(SARVAM_API_URL, {
    method: 'POST',
    headers: {
      'api-subscription-key': apiKey,
    },
    body: formData,
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Sarvam API error ${response.status}: ${errorBody}`);
  }

  const result = await response.json();

  // Parse word-level timestamps from Sarvam response
  // Sarvam returns a timestamps object containing parallel arrays:
  // { words: [...], start_time_seconds: [...], end_time_seconds: [...] }
  const words = [];
  if (result.timestamps && Array.isArray(result.timestamps.words)) {
    const tsWords = result.timestamps.words;
    const tsStarts = result.timestamps.start_time_seconds;
    const tsEnds = result.timestamps.end_time_seconds;

    for (let i = 0; i < tsWords.length; i++) {
      if (tsWords[i] && tsStarts[i] != null && tsEnds[i] != null) {
        // Sometimes Sarvam returns multiple words in a single timestamp element
        const parts = String(tsWords[i]).trim().split(/\s+/).filter(Boolean);
        const duration = tsEnds[i] - tsStarts[i];
        const wordDuration = duration / Math.max(parts.length, 1);
        
        parts.forEach((w, j) => {
          words.push({
            word: w,
            start: tsStarts[i] + (j * wordDuration),
            end: tsStarts[i] + ((j + 1) * wordDuration),
          });
        });
      }
    }
  }

  return {
    transcript: result.transcript || '',
    words,
  };
};

/**
 * Transcribes a single chunk with retry logic.
 */
const transcribeChunkWithRetry = async (audioPath, language, retries = MAX_RETRIES) => {
  let lastError = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await transcribeChunk(audioPath, language);
    } catch (err) {
      lastError = err;
      console.warn(`⚠️ Sarvam chunk transcription attempt ${attempt + 1} failed: ${err.message}`);
      if (attempt < retries) {
        await sleep(RETRY_DELAY_MS * (attempt + 1)); // Linear backoff
      }
    }
  }

  throw lastError;
};

// ── Chunked Processing with Concurrency Control ──────────────────────────────

/**
 * Processes audio chunks with controlled concurrency.
 * Returns merged results sorted by chunk offset.
 */
const processChunksConcurrently = async (chunks, language, concurrency = MAX_CONCURRENT_REQUESTS) => {
  const results = [];
  let activeCount = 0;

  // Process in batches of `concurrency`
  for (let i = 0; i < chunks.length; i += concurrency) {
    const batch = chunks.slice(i, i + concurrency);

    const batchResults = await Promise.all(
      batch.map(async (chunk) => {
        try {
          const result = await transcribeChunkWithRetry(chunk.file, language);
          return { chunk, result, success: true };
        } catch (err) {
          console.error(`❌ Failed to transcribe chunk at offset ${chunk.offset}s: ${err.message}`);
          return { chunk, result: { transcript: '', words: [] }, success: false };
        }
      })
    );

    results.push(...batchResults);
  }

  // Sort by chunk offset to maintain chronological order
  results.sort((a, b) => a.chunk.offset - b.chunk.offset);
  return results;
};

// ── Merge & Format ────────────────────────────────────────────────────────────

/**
 * Normalizes a single timestamp to 1ms precision (3 decimal places).
 * This is the single source of truth for rounding — eliminates floating-point drift.
 */
const roundMs = (v) => Math.round(v * 1000) / 1000;

/**
 * Applies chunk offsets to local timestamps to construct the global timeline coordinates.
 * Normalizes to 1ms precision *inline* during offset application to prevent
 * cumulative floating-point drift that grows with each successive chunk.
 */
const applyOffsets = (chunkResults) => {
  let fullText = '';
  const allWords = [];

  for (const { chunk, result } of chunkResults) {
    if (result.transcript) {
      fullText = `${fullText} ${result.transcript}`.trim();
    }

    // Use exactStartTime when available (VAD chunker), fall back to offset (legacy)
    const offset = typeof chunk.exactStartTime === 'number' ? chunk.exactStartTime : chunk.offset;
    const chunkEnd = typeof chunk.exactEndTime === 'number' ? chunk.exactEndTime : null;

    // Shift word timestamps by chunk offset and normalize inline
    for (const word of result.words) {
      const globalStart = roundMs(word.start + offset);
      const globalEnd   = roundMs(word.end   + offset);

      // Step 6: Tag each word with its distance from chunk boundaries so
      // de-duplication can prefer words that are furthest from a seam
      // (they are transcribed with more context and are more reliable).
      let distanceFromChunkBoundary = globalStart - offset; // distance from chunk start
      if (chunkEnd !== null) {
        distanceFromChunkBoundary = Math.min(
          distanceFromChunkBoundary,
          chunkEnd - globalEnd  // distance from chunk end
        );
      }

      allWords.push({
        word: String(word.word).trim(),
        start: globalStart,
        end: globalEnd,
        distanceFromChunkBoundary,
      });
    }
  }

  return { text: fullText, words: allWords };
};

/**
 * Normalizes all timestamps to 1ms precision.
 */
const processTimestamps = (words) => {
  return words.map((w) => ({
    ...w,
    start: roundMs(w.start),
    end: roundMs(w.end),
  }));
};

/**
 * Eliminates overlapping timescales which occur when AI algorithms backdate clumped syllables
 * or when chunk boundaries create duplicate regions.
 * Truncates current.end to butt up against next.start.
 * Also ensures each word has a minimum duration (20ms) to prevent zero-length words.
 */
const fixOverlaps = (words) => {
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    // Ensure minimum word duration of 20ms
    if (w.end <= w.start) {
      w.end = roundMs(w.start + 0.02);
    }
  }
  for (let i = 0; i < words.length - 1; i++) {
    const current = words[i];
    const next = words[i + 1];
    if (current.end > next.start) {
      // Clamp current.end to the next word's start to remove overlap
      current.end = next.start;
      // Re-enforce minimum duration after clamp
      if (current.end <= current.start) {
        current.end = roundMs(current.start + 0.02);
      }
    }
  }
  return words;
};

/**
 * Absorbs micro-gaps (<80ms) between adjacent words.
 * Connects the boundaries by snapping to the midpoint to prevent harsh flickering,
 * simulating professional Submagic/Instagram seamless fluid tracking.
 */
const smoothGaps = (words) => {
  for (let i = 0; i < words.length - 1; i++) {
    const current = words[i];
    const next = words[i + 1];
    const gap = next.start - current.end;
    if (gap > 0 && gap < 0.08) {
      // Snap to midpoint so neither word's duration is unfairly shortened
      const mid = roundMs(current.end + gap / 2);
      current.end = mid;
      next.start = mid;
    }
  }
  return words;
};

/**
 * Fixes chunk boundaries where the last word of chunk N and the first word
 * of chunk N+1 may overlap or leave a gap due to independent Sarvam processing.
 *
 * Uses time-based boundary detection (from chunk.exactEndTime or chunk.offset)
 * rather than word-count indexing, which breaks after deduplicateWords removes
 * words from the merged array.
 */
const fixChunkBoundaries = (chunkResults, words) => {
  if (chunkResults.length <= 1) return words;

  // Collect the end-time of each chunk except the last
  // (these are the seam points between chunks)
  const boundaryTimes = chunkResults.slice(0, -1).map(({ chunk }) => {
    // Prefer exactEndTime (VAD chunker), fall back to offset + chunk word span
    if (typeof chunk.exactEndTime === 'number') return chunk.exactEndTime;
    // Legacy: estimate boundary as offset of the next chunk
    return chunk.offset; // close enough for the ±0.3s gap fix below
  });

  for (const boundaryTime of boundaryTimes) {
    // Find the last word ending at or before the boundary time
    // Use a linear scan; word count is small enough not to need binary search
    let lastBeforeIdx = -1;
    for (let i = 0; i < words.length; i++) {
      if (words[i].end <= boundaryTime + 0.05) {
        lastBeforeIdx = i;
      } else {
        break;
      }
    }

    if (lastBeforeIdx < 0 || lastBeforeIdx >= words.length - 1) continue;

    const lastWord = words[lastBeforeIdx];
    const firstNextWord = words[lastBeforeIdx + 1];
    const gap = firstNextWord.start - lastWord.end;

    if (gap < 0) {
      // Overlap at chunk boundary — clamp
      lastWord.end = firstNextWord.start;
      if (lastWord.end <= lastWord.start) {
        lastWord.end = roundMs(lastWord.start + 0.02);
      }
    } else if (gap > 0 && gap < 0.3) {
      // Small gap at boundary — extend last word to fill
      lastWord.end = firstNextWord.start;
    }
  }

  return words;
};

// ── Step 6: De-duplication for overlapping chunks ────────────────────────────

/**
 * Removes duplicate words that appear in the overlap region between two chunks.
 * Two words are considered duplicates if they start within 200ms of each other
 * and their text matches case-insensitively.
 * When duplicates are found, the one further from a chunk boundary wins
 * (it was transcribed with more surrounding audio context).
 */
const deduplicateWords = (words) => {
  // Must be sorted by start time before de-duplication
  words.sort((a, b) => a.start - b.start);

  const result = [];
  for (const word of words) {
    const prev = result[result.length - 1];

    if (
      prev &&
      Math.abs(word.start - prev.start) < 0.2 &&
      word.word.toLowerCase().trim() === prev.word.toLowerCase().trim()
    ) {
      // Duplicate found — keep the one with more context (further from any chunk seam)
      const prevDist = prev.distanceFromChunkBoundary ?? 0;
      const currDist = word.distanceFromChunkBoundary ?? 0;
      if (currDist > prevDist) {
        result[result.length - 1] = word;
      }
      // else discard current duplicate — prev is already the better reference
      continue;
    }

    result.push(word);
  }

  return result;
};

// ── Step 7: Timestamp validation ─────────────────────────────────────────────

/**
 * Validates merged timestamps and auto-corrects obvious problems.
 * Logs warnings for any anomalies detected so they can be tracked in production.
 */
const validateTimestamps = (words) => {
  const warnings = [];

  for (let i = 0; i < words.length; i++) {
    const w = words[i];

    // end must be strictly after start
    if (w.end <= w.start) {
      warnings.push(`Word "${w.word}" at ${w.start}: end (${w.end}) <= start — clamped`);
      w.end = roundMs(w.start + 0.1);
    }

    // starts must be monotonically non-decreasing
    if (i > 0 && w.start < words[i - 1].start) {
      warnings.push(`Word "${w.word}" at ${w.start}: not monotonic (prev: ${words[i - 1].start})`);
    }

    // flag suspiciously large gaps (>5s with speech on both sides)
    if (i > 0 && w.start - words[i - 1].end > 5) {
      warnings.push(
        `Gap of ${(w.start - words[i - 1].end).toFixed(2)}s before "${w.word}" — possible missed speech`
      );
    }
  }

  if (warnings.length) {
    console.warn('⚠️  Timestamp validation warnings:', warnings);
  }

  return words;
};

/**
 * Executes the full sequential timestamp alignment pipeline.
 */
const mergeChunkResults = (chunkResults) => {
  let { text, words } = applyOffsets(chunkResults);

  // 1. Normalize precision first
  words = processTimestamps(words);

  // 2. De-duplicate words from overlapping chunk regions
  words = deduplicateWords(words);

  // 3. Fix chunk boundary seams (VAD-aligned joins)
  words = fixChunkBoundaries(chunkResults, words);

  // 4. Fix any remaining overlaps across the entire timeline
  words = fixOverlaps(words);

  // 5. Smooth micro-gaps for fluid word highlighting
  words = smoothGaps(words);

  // 6. Final precision pass after all mutations
  words = processTimestamps(words);

  // 7. Sanity-check and auto-correct anomalies
  words = validateTimestamps(words);

  // Strip internal bookkeeping field before returning to callers
  words = words.map(({ word, start, end }) => ({ word, start, end }));

  return { text, words };
};

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Transcribes an audio file using Sarvam AI's Saaras v3 model.
 *
 * This is the single entry point for the new simplified pipeline.
 * It handles chunking (for files > 30s), concurrent API calls,
 * merging results, and returns structured output ready for the editor.
 *
 * @param {string} audioPath - Path to the audio file
 * @param {'english'|'hindi'|'hinglish'} language - Language of the audio
 * @returns {Promise<{ text: string, words: Array<{ word: string, start: number, end: number }> }>}
 */
export const sarvamTranscribeService = async (audioPath, language = 'hinglish') => {
  console.log(`🚀 Sarvam transcription starting [language: ${language}]`);
  const startTime = Date.now();

  // Check cache first
  const cacheKey = getCacheKey(audioPath);
  const cached = getCached(cacheKey);
  if (cached) {
    console.log('⚡ Returning cached transcription result');
    return cached;
  }

  // Split audio into ≤30s chunks
  const { chunkDir, chunks } = await splitAudioIntoChunks(audioPath, CHUNK_SECONDS, 0);
  console.log(`📦 Audio split into ${chunks.length} chunk(s)`);

  try {
    // Process all chunks concurrently (with limit)
    const chunkResults = await processChunksConcurrently(chunks, language);

    // Check for total failures
    const successCount = chunkResults.filter((r) => r.success).length;
    if (successCount === 0) {
      throw new Error('All audio chunks failed to transcribe');
    }

    if (successCount < chunks.length) {
      console.warn(`⚠️ ${chunks.length - successCount} of ${chunks.length} chunks failed`);
    }

    // Merge results
    const merged = mergeChunkResults(chunkResults);

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`✅ Sarvam transcription complete in ${elapsed}s — ${merged.words.length} words`);

    // Cache result
    setCache(cacheKey, merged);

    return merged;
  } finally {
    // Always clean up chunk directory
    removePathSafe(chunkDir);
  }
};
