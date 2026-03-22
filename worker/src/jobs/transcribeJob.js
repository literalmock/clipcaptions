/**
 * Transcription Job Handler (Multi-Provider Pipeline)
 * =====================================================
 * Pipeline flow:
 *   1. Download video (or reuse cached audio from R2)
 *   2. Create preview for editor (if not already cached)
 *   3. Extract audio from video
 *   4. Transcribe each VAD chunk with the selected provider
 *   5. Build captions from word-level timestamps
 *   6. Generate SRT and save to MongoDB
 *
 * Provider selection order (first match wins):
 *   job.data.provider → process.env.DEFAULT_TRANSCRIBER → 'sarvam'
 */

import Video from '../models/Video.js';
import path from 'path';
import fs from 'fs';
import { spawn, execFile as execFileCb } from 'child_process';
import { promisify } from 'util';
import { downloadVideo } from '../pipeline/download.js';
import { createPreview } from '../pipeline/createPreview.js';
import { extractAudio } from '../pipeline/extractAudio.js';
import { uploadVideoAssetToR2 } from '../config/r2.js';
import { cleanup } from '../utils/cleanup.js';
import { splitAudioIntoChunks } from '../pipeline/audioChunker.js';
import { createTranscriber } from '../pipeline/transcription/TranscriberFactory.js';
import ffmpegStatic from 'ffmpeg-static';

const MAX_RETRIES = 3;
const execFile = promisify(execFileCb);

/**
 * Extract waveform peaks from an audio file using FFmpeg PCM decode.
 * Returns 500 normalized floats (0-1) representing amplitude over time.
 * Fully asynchronous — will not block the event loop.
 *
 * @param {string} audioPath
 * @param {number} [numBars=500]
 * @returns {Promise<number[]>}
 */
const extractWaveformPeaks = (audioPath, numBars = 500) =>
  new Promise((resolve) => {
    const chunks = [];
    const ffmpeg = spawn(ffmpegStatic, [
      '-i', audioPath,
      '-ac', '1',          // mono
      '-ar', '8000',       // low sample rate — fast decode
      '-f', 'f32le',       // raw 32-bit little-endian floats
      '-acodec', 'pcm_f32le',
      'pipe:1',
    ], { stdio: ['ignore', 'pipe', 'ignore'] });

    ffmpeg.stdout.on('data', (chunk) => chunks.push(chunk));
    ffmpeg.on('close', (code) => {
      if (code !== 0 || !chunks.length) { resolve([]); return; }
      const buf = Buffer.concat(chunks);
      const samples = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
      const samplesPerBar = Math.max(1, Math.floor(samples.length / numBars));
      const peaks = [];
      for (let i = 0; i < numBars; i++) {
        const start = i * samplesPerBar;
        const end   = Math.min(start + samplesPerBar, samples.length);
        let max = 0;
        for (let j = start; j < end; j++) {
          const abs = Math.abs(samples[j]);
          if (abs > max) max = abs;
        }
        peaks.push(max);
      }
      const maxPeak = Math.max(...peaks, 1e-6);
      resolve(peaks.map((p) => Math.round((p / maxPeak) * 1000) / 1000));
    });
    ffmpeg.on('error', () => resolve([]));
  });


/**
 * How long to wait between chunk API calls, per provider.
 * Keeps us within free-tier rate limits.
 */
const PROVIDER_INTER_CHUNK_DELAY_MS = {
  groq: 1000, // Groq free tier: 20 req/min
  openai: 200,
  sarvam: 500,
  hinglish: 1500, // Makes 1 Groq call + 1 LLM call per chunk (rate-limit safe)
};

// ── Smart Caption Grouping ────────────────────────────────────────────────────

const MAX_WORDS_PER_BLOCK  = 6;
const MIN_WORDS_PER_BLOCK  = 2;
const MAX_BLOCK_DURATION   = 3.5;  // seconds
const MAX_BLOCK_CHARS      = 42;   // characters (keeps line readable on screen)
const PAUSE_THRESHOLD      = 0.35; // seconds — gap strongly suggesting a breath
const SOFT_PAUSE_THRESHOLD = 0.15; // seconds — minor gap usable as fallback break

/**
 * Words/tokens that must NEVER end a caption block.
 * Breaking after these leaves a dangling grammatical dependency on the next block.
 */
const NO_BREAK_AFTER = new Set([
  // English articles & determiners
  'a', 'an', 'the', 'this', 'that', 'these', 'those',
  'my', 'your', 'his', 'her', 'its', 'our', 'their',
  // Prepositions
  'to', 'for', 'in', 'on', 'at', 'by', 'of', 'with',
  'from', 'into', 'onto', 'upon', 'about', 'between',
  'through', 'during', 'before', 'after', 'above', 'below',
  // Conjunctions
  'and', 'but', 'or', 'nor', 'so', 'yet',
  // Auxiliary / modal verbs
  'am', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did',
  'will', 'would', 'shall', 'should', 'can', 'could',
  'may', 'might', 'must', "don't", "won't", "can't", "isn't",
  // Common Hinglish function words
  'ka', 'ki', 'ke', 'ko', 'se', 'me', 'ne', 'pe',
  'hai', 'hain', 'tha', 'thi', 'the',
  'ye', 'wo', 'jo', 'kya', 'kab', 'kaise',
  'aur', 'ya', 'par', 'lekin', 'magar',
  'ek', 'is', 'us', 'in', 'un',
  'nahi', 'na', 'mat',
  'toh', 'bhi', 'hi', 'sirf',
  'apna', 'apni', 'apne',
  'mera', 'meri', 'mere', 'tera', 'teri', 'tere',
  'uska', 'uski', 'uske', 'iska', 'iski', 'iske',
]);

const SENTENCE_END  = /[.!?।॥]+$/;    // Hard sentence boundary
const CLAUSE_BREAK  = /[,;:—–]+$/;    // Soft clause boundary

/**
 * Group word-level timestamps into natural, phrase-aware caption blocks.
 *
 * Decision priority (per word position):
 *   1. MUST break: hard word/duration/character limits
 *   2. MUST NOT break if fewer than MIN words accumulated
 *   3. MUST NOT end on a determiner / preposition / auxiliary
 *   4. SHOULD break: sentence-end punctuation
 *   5. SHOULD break: significant pause (≥ PAUSE_THRESHOLD)
 *   6. SHOULD break: clause punctuation with ≥3 words
 *   7. CAN break: ≥4 words + minor pause (≥ SOFT_PAUSE_THRESHOLD)
 *
 * After grouping: single-word blocks are merged into the previous block
 * (up to the word limit) to avoid orphans.
 *
 * @param {Array<{ word: string, start: number, end: number }>} words
 * @returns {Array<{ id: string, text: string, start: number, end: number, words: Array }>}
 */
const createSmartCaptionBlocks = (words) => {
  if (!words || !words.length) return [];

  const blocks = [];
  let group   = [];  // accumulator of current block's words
  let groupChars = 0;

  const flushGroup = () => {
    if (!group.length) return;
    blocks.push({
      id:    `block_${blocks.length}`,
      start: group[0].start,
      end:   group[group.length - 1].end,
      text:  group.map((w) => w.word).join(' ').trim(),
      words: group.map((w, idx) => ({ ...w, index: idx })),
    });
    group      = [];
    groupChars = 0;
  };

  for (let i = 0; i < words.length; i++) {
    const word     = words[i];
    const wordText = String(word.word || '').trim();
    if (!wordText) continue;

    const normalized = {
      word:  wordText,
      start: Number(word.start) || 0,
      end:   Number(word.end)   || Number(word.start) || 0,
    };

    group.push(normalized);
    groupChars += wordText.length + 1; // +1 for the space between words

    const nextWord     = words[i + 1];
    const gapToNext    = nextWord ? Math.max(0, nextWord.start - normalized.end) : 999;
    const blockDur     = normalized.end - group[0].start;
    const wordLower    = wordText.toLowerCase().replace(/[.,!?;:।॥—–]+$/, '');
    const atMinWords   = group.length < MIN_WORDS_PER_BLOCK;
    const blockedBreak = NO_BREAK_AFTER.has(wordLower);

    // ── 1. MUST-break: hard limits ─────────────────────────────────────────
    if (group.length >= MAX_WORDS_PER_BLOCK || blockDur >= MAX_BLOCK_DURATION || groupChars >= MAX_BLOCK_CHARS) {
      flushGroup();
      continue;
    }

    // ── 2 & 3. DON'T break: too few words or dangling article/preposition ──
    if (atMinWords || blockedBreak) continue;

    // ── 4. SHOULD break: sentence-ending punctuation ────────────────────────
    if (SENTENCE_END.test(wordText)) {
      flushGroup();
      continue;
    }

    // ── 5. SHOULD break: long natural pause (breath / thought boundary) ────
    if (gapToNext >= PAUSE_THRESHOLD) {
      flushGroup();
      continue;
    }

    // ── 6. SHOULD break: clause punctuation with ≥3 words ──────────────────
    if (CLAUSE_BREAK.test(wordText) && group.length >= 3) {
      flushGroup();
      continue;
    }

    // ── 7. CAN break: ≥4 words + minor pause hints at a phrase boundary ────
    if (group.length >= 4 && gapToNext >= SOFT_PAUSE_THRESHOLD) {
      flushGroup();
      continue;
    }
  }

  flushGroup(); // emit any trailing words

  // ── Post-pass: merge orphan single-word blocks into their neighbour ───────
  const merged = [];
  for (const block of blocks) {
    const prev = merged[merged.length - 1];
    const isSingleWord = block.words.length === 1;
    const prevCanAbsorb = prev &&
      prev.words.length < MAX_WORDS_PER_BLOCK &&
      (block.end - prev.start) < MAX_BLOCK_DURATION;

    if (isSingleWord && prevCanAbsorb) {
      prev.words.push({ ...block.words[0], index: prev.words.length });
      prev.text = prev.words.map((w) => w.word).join(' ');
      prev.end  = block.end;
    } else {
      merged.push({ ...block }); // clone to avoid mutating loops
    }
  }

  // Logging
  console.log(`[GROUPING] ${words.length} words → ${merged.length} caption blocks`);
  if (merged.length > 0) {
    const avgWords = (words.length / merged.length).toFixed(1);
    console.log(`[GROUPING] Average ${avgWords} words/block`);
    merged.slice(0, 3).forEach((b, i) => {
      console.log(`[GROUPING]   [${i}] "${b.text}" (${b.words.length}w, ${(b.end - b.start).toFixed(2)}s)`);
    });
  }

  return merged;
};

/**
 * Converts captions array to SRT format.
 */
const captionsToSrt = (captions) => {
  const toSrtTime = (seconds) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    const ms = Math.round((seconds % 1) * 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
  };

  return captions
    .map((cap, i) => `${i + 1}\n${toSrtTime(cap.start)} --> ${toSrtTime(cap.end)}\n${cap.text}`)
    .join('\n\n');
};

// ── Helpers ──────────────────────────────────────────────────────────────────

const roundMs = (v) => Math.round(v * 1000) / 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Removes duplicate words at chunk seam boundaries */
const deduplicateWords = (words) => {
  words.sort((a, b) => a.start - b.start);
  const result = [];
  for (const word of words) {
    const prev = result[result.length - 1];
    if (
      prev &&
      Math.abs(word.start - prev.start) < 0.2 &&
      word.word.toLowerCase().trim() === prev.word.toLowerCase().trim()
    ) {
      const prevDist = prev.distanceFromChunkBoundary ?? 0;
      const currDist = word.distanceFromChunkBoundary ?? 0;
      if (currDist > prevDist) result[result.length - 1] = word;
      continue;
    }
    result.push(word);
  }
  return result;
};

// ── Core Transcription ───────────────────────────────────────────────────────

/**
 * Transcribes an audio file using the selected provider.
 *
 * Handles:
 *   - VAD-based chunking (via splitAudioIntoChunks)
 *   - Per-provider inter-chunk delay
 *   - Sarvam fallback when non-Sarvam provider fails a chunk
 *   - Word deduplication across chunk seams
 *
 * @param {string} audioPath
 * @param {{ provider?: string, language?: string }} options
 * @returns {Promise<{ text: string, words: Array<{ word, start, end }> }>}
 */
const transcribeAudio = async (audioPath, options = {}) => {
  const providerName = options.provider || process.env.DEFAULT_TRANSCRIBER || 'sarvam';
  const language = options.language || 'hinglish';

  const transcriber = createTranscriber(providerName);

  // Use the same VAD chunker the old pipeline used (chunk size is provider-agnostic)
  const CHUNK_SECONDS = 29;
  const { chunkDir, chunks } = await splitAudioIntoChunks(audioPath, CHUNK_SECONDS, 0);
  console.log(`📦 Audio split into ${chunks.length} chunk(s) for ${transcriber.name}`);

  let chunkDir_ = chunkDir;
  const allWords = [];
  let fullText = '';

  const removePathSafe = (p) => {
    if (!p || !fs.existsSync(p)) return;
    try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* best-effort */ }
  };

  try {
    const delayMs = PROVIDER_INTER_CHUNK_DELAY_MS[providerName] ?? 500;

    // Safety: ensure chunks are sorted by start time
    chunks.sort((a, b) => (a.exactStartTime ?? a.offset ?? 0) - (b.exactStartTime ?? b.offset ?? 0));

    // Validate chunk 0
    if (chunks.length > 0) {
      const c0Start = chunks[0].exactStartTime ?? chunks[0].offset ?? 0;
      if (c0Start > 0.5) {
        console.error(`[PIPELINE] ⚠️ CHUNK 0 STARTS AT ${c0Start}s NOT 0 — forcing to 0`);
        chunks[0].exactStartTime = 0;
        chunks[0].offset = 0;
      }
      if ((chunks[0].index ?? 0) !== 0) {
        console.error(`[PIPELINE] ⚠️ First chunk has index ${chunks[0].index} not 0!`);
      }
    }

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];

      if (i > 0 && delayMs > 0) {
        await sleep(delayMs);
      }

      // ── Chunk-level diagnostics ────────────────────────────────────────────
      const chunkSizeKB = Math.round(fs.statSync(chunk.file).size / 1024);
      const chunkStart  = chunk.exactStartTime ?? chunk.offset ?? 0;
      const chunkEnd    = chunk.exactEndTime ?? null;
      const chunkDur    = chunkEnd != null ? (chunkEnd - chunkStart).toFixed(2) : '?';
      console.log(
        `[PIPELINE] ──────────────────────────────────────────────\n` +
        `[PIPELINE] Chunk ${chunk.index ?? i}: ${chunkStart.toFixed(2)}s → ${chunkEnd?.toFixed(2) ?? '?'}s` +
        ` (dur=${chunkDur}s, size=${chunkSizeKB}KB)\n` +
        `[PIPELINE] File: ${chunk.file}`
      );

      // Skip genuinely empty files (< 5KB = < 0.1s of 16kHz mono PCM)
      if (chunkSizeKB < 5) {
        console.warn(`[PIPELINE] Chunk ${chunk.index ?? i} is too small (${chunkSizeKB}KB) — skipping`);
        continue;
      }

      // ── Transcribe ────────────────────────────────────────────────────────
      let result;
      try {
        result = await transcriber.transcribe(chunk.file, { language });
      } catch (err) {
        const status = err.response?.status;
        console.error(`[PIPELINE] Chunk ${chunk.index ?? i} FAILED (${transcriber.name}): ${err.message}`);
        if (err.response?.data) {
          console.error(`[PIPELINE] API error body:`, JSON.stringify(err.response.data).slice(0, 400));
        }

        if (status === 400) {
          // ── Retry as MP3 ────────────────────────────────────────────────
          console.log(`[PIPELINE] 400 — retrying chunk ${chunk.index ?? i} as MP3…`);
          const mp3Path = chunk.file.replace(/\.wav$/, '_retry.mp3');
          try {
            await execFile(ffmpegStatic, [
              '-y', '-i', chunk.file,
              '-acodec', 'libmp3lame', '-ar', '16000', '-ac', '1', '-b:a', '64k',
              mp3Path,
            ]);
            result = await transcriber.transcribe(mp3Path, { language });
            console.log(`[PIPELINE] MP3 retry OK for chunk ${chunk.index ?? i}: ${result.words?.length ?? 0} words`);
            try { fs.unlinkSync(mp3Path); } catch { /* best-effort */ }
          } catch (retryErr) {
            console.error(`[PIPELINE] MP3 retry FAILED for chunk ${chunk.index ?? i}: ${retryErr.message}`);
            try { fs.unlinkSync(mp3Path); } catch { /* best-effort */ }

            if (providerName !== 'sarvam' && process.env.SARVAM_API_KEY) {
              console.log(`[PIPELINE] Sarvam fallback for chunk ${chunk.index ?? i}…`);
              try {
                result = await createTranscriber('sarvam').transcribe(chunk.file, { language });
                console.log(`[PIPELINE] Sarvam fallback OK: ${result.words?.length ?? 0} words`);
              } catch (fbErr) {
                console.error(`[PIPELINE] ALL retries exhausted for chunk ${chunk.index ?? i}: ${fbErr.message}`);
                result = { words: [], text: '' };
              }
            } else {
              result = { words: [], text: '' };
            }
          }
        } else {
          if (providerName !== 'sarvam' && process.env.SARVAM_API_KEY) {
            console.log(`[PIPELINE] Sarvam fallback for chunk ${chunk.index ?? i}…`);
            try {
              result = await createTranscriber('sarvam').transcribe(chunk.file, { language });
              console.log(`[PIPELINE] Sarvam fallback OK: ${result.words?.length ?? 0} words`);
            } catch (fbErr) {
              console.error(`[PIPELINE] Fallback FAILED for chunk ${chunk.index ?? i}: ${fbErr.message}`);
              result = { words: [], text: '' };
            }
          } else {
            result = { words: [], text: '' };
          }
        }
      }

      // Guard: result should always be set
      if (!result) result = { words: [], text: '' };

      if (result.text) {
        fullText = `${fullText} ${result.text}`.trim();
      }

      // ── Log raw provider output ────────────────────────────────────────────
      const rawWords = result.words ?? [];
      if (rawWords.length > 0) {
        const fw = rawWords[0];
        const lw = rawWords[rawWords.length - 1];
        console.log(
          `[PIPELINE] Chunk ${chunk.index ?? i} raw: ${rawWords.length} words` +
          ` | first="${fw.word}" LOCAL[${fw.start?.toFixed(3)}→${fw.end?.toFixed(3)}]` +
          ` | last="${lw.word}" LOCAL[${lw.start?.toFixed(3)}→${lw.end?.toFixed(3)}]`
        );
      } else {
        console.warn(`[PIPELINE] Chunk ${chunk.index ?? i} returned 0 words`);
      }

      // ── Apply offset (ALWAYS — every code path reaches here) ──────────────
      const offset = typeof chunk.exactStartTime === 'number' ? chunk.exactStartTime : (chunk.offset ?? 0);
      const chunkEndTime = typeof chunk.exactEndTime === 'number' ? chunk.exactEndTime : null;

      let firstGlobal = null;
      let lastGlobal  = null;

      for (const w of rawWords) {
        const globalStart = roundMs(w.start + offset);
        const globalEnd   = roundMs(w.end   + offset);

        let distanceFromChunkBoundary = globalStart - offset;
        if (chunkEndTime !== null) {
          distanceFromChunkBoundary = Math.min(distanceFromChunkBoundary, chunkEndTime - globalEnd);
        }

        const entry = {
          word: String(w.word).trim(),
          start: globalStart,
          end:   globalEnd,
          distanceFromChunkBoundary,
        };

        allWords.push(entry);
        if (!firstGlobal) firstGlobal = entry;
        lastGlobal = entry;
      }

      if (firstGlobal) {
        console.log(
          `[PIPELINE] Chunk ${chunk.index ?? i} global: offset=${offset.toFixed(2)}s` +
          ` | first="${firstGlobal.word}" GLOBAL[${firstGlobal.start.toFixed(3)}→${firstGlobal.end.toFixed(3)}]` +
          ` | last="${lastGlobal.word}" GLOBAL[${lastGlobal.start.toFixed(3)}→${lastGlobal.end.toFixed(3)}]`
        );
      }
    }
  } finally {
    removePathSafe(chunkDir_);
  }

  // Deduplicate seams, then strip the internal bookkeeping field
  const merged = deduplicateWords(allWords).map(({ word, start, end }) => ({ word, start, end }));

  // ── Post-merge validation ──────────────────────────────────────────────────
  if (merged.length > 0) {
    console.log(`\n[PIPELINE] ═══════════ Merged word timeline ═══════════`);
    console.log(`[PIPELINE] Total words: ${merged.length}`);
    console.log(`[PIPELINE] First word: "${merged[0].word}" at ${merged[0].start.toFixed(3)}s`);
    console.log(`[PIPELINE] Last word:  "${merged[merged.length - 1].word}" at ${merged[merged.length - 1].end.toFixed(3)}s`);

    // Print first 30 words with timestamps
    const preview = merged.slice(0, 30);
    console.log(`[PIPELINE] First 30 words:`);
    preview.forEach((w, idx) =>
      console.log(`  [${idx}] "${w.word}" ${w.start.toFixed(3)}→${w.end.toFixed(3)}`)
    );

    // Check for large gaps in the opening
    for (let i = 1; i < Math.min(merged.length, 30); i++) {
      const gap = merged[i].start - merged[i - 1].end;
      if (gap > 3) {
        console.warn(
          `[PIPELINE] ⚠️ Gap of ${gap.toFixed(2)}s between` +
          ` "${merged[i-1].word}"(${merged[i-1].end.toFixed(2)}s) → "${merged[i].word}"(${merged[i].start.toFixed(2)}s)`
        );
      }
    }

    if (merged[0].start > 5) {
      console.error(`[PIPELINE] ⚠️ FIRST WORD STARTS AT ${merged[0].start.toFixed(2)}s — chunk 0 likely missing or offset broken!`);
    }
    console.log(`[PIPELINE] ═══════════════════════════════════════════════\n`);
  }

  console.log(`✅ Transcription complete — ${merged.length} words total (provider: ${transcriber.name})`);
  return { text: fullText, words: merged };
};


// ── Job Processor ────────────────────────────────────────────────────────────

/**
 * Processes a transcription job.
 */
export const processTranscribeJob = async (job) => {
  const {
    videoId,
    originalUrl,
    language = 'hinglish',
    provider = process.env.DEFAULT_TRANSCRIBER || 'sarvam',
    // Cached assets for re-transcription
    audioUrl: cachedAudioUrl = null,
    audioPublicId: cachedAudioPublicId = null,
    previewUrl: existingPreviewUrl = null,
    previewPublicId: existingPreviewPublicId = null,
  } = job.data;

  console.log(`\n🎬 Transcribe job ${job.id} | videoId: ${videoId} | language: ${language} | provider: ${provider}`);

  // 1. Check retry limit
  const videoDoc = await Video.findById(videoId);
  if (!videoDoc) {
    throw new Error(`Video ${videoId} not found`);
  }

  if ((videoDoc.failureCount || 0) >= MAX_RETRIES) {
    console.error(`❌ Video ${videoId} has failed too many times (${videoDoc.failureCount}) — aborting`);
    await Video.findByIdAndUpdate(videoId, {
      status: 'failed',
      errorMessage: `Transcription failed ${videoDoc.failureCount} consecutive times. Stopped retrying.`,
    });
    return { success: false, reason: 'max_retries_exceeded' };
  }

  let inputPath, audioPath, previewPath;
  let previewAsset = {
    url: existingPreviewUrl || videoDoc.previewUrl || null,
    key: existingPreviewPublicId || videoDoc.previewPublicId || null,
  };
  let audioAsset = {
    url: cachedAudioUrl || videoDoc.audioUrl || null,
    key: cachedAudioPublicId || videoDoc.audioPublicId || null,
  };

  try {
    await Video.findByIdAndUpdate(videoId, { status: 'processing' });
    await job.updateProgress(5);

    // 2. Get audio — reuse cached audio from R2 if available
    if (audioAsset.url) {
      console.log('⚡ Reusing cached audio for transcription…');
      audioPath = await downloadVideo(audioAsset.url);
      await job.updateProgress(30);
    } else {
      // Download original video
      console.log('⬇️  Downloading original video…');
      inputPath = await downloadVideo(originalUrl);
      await job.updateProgress(20);

      // Create preview for editor playback (once)
      if (!previewAsset.url) {
        console.log('🎞️  Creating preview video…');
        previewPath = await createPreview(inputPath);
        previewAsset = await uploadVideoAssetToR2({
          filePath: previewPath,
          originalName: `${path.parse(inputPath).name}-preview.mp4`,
          prefix: 'previews',
          mimeType: 'video/mp4',
        });
      }
      await job.updateProgress(30);

      // Extract audio
      console.log('🎵 Extracting audio…');
      audioPath = await extractAudio(inputPath);
      audioAsset = await uploadVideoAssetToR2({
        filePath: audioPath,
        originalName: `${path.parse(inputPath).name}-audio.wav`,
        prefix: 'audio',
        mimeType: 'audio/wav',
      });
      await job.updateProgress(40);
    }

    // 3. Transcribe
    console.log(`🚀 Transcribing audio with provider: ${provider}…`);
    const transcription = await transcribeAudio(audioPath, { provider, language });
    await job.updateProgress(75);

    if (!transcription || (!transcription.text && !transcription.words?.length)) {
      throw new Error('Transcription returned empty result');
    }

    console.log(
      `📝 Transcription: ${transcription.text?.length || 0} chars, ` +
      `${transcription.words?.length || 0} words`
    );

    // 4. Build captions from word-level timestamps
    console.log('✂️  Building captions from word timestamps…');
    const captions = createSmartCaptionBlocks(transcription.words);

    if (!captions.length) {
      throw new Error('Transcription produced zero valid captions');
    }

    const srt = captionsToSrt(captions);
    await job.updateProgress(90);

    // 5. Save results to MongoDB
    await Video.findByIdAndUpdate(videoId, {
      status: 'completed',
      transcription: transcription.text,
      subtitleSrt: srt,
      captionsJson: captions,
      previewUrl: previewAsset.url,
      previewPublicId: previewAsset.key,
      audioUrl: audioAsset.url,
      audioPublicId: audioAsset.key,
      transcriptionEngine: provider,
      failureCount: 0,
      errorMessage: null,
    });

    await job.updateProgress(100);
    console.log(`✅ Transcription job completed (${captions.length} captions)`);

    // 6. Extract waveform peaks (fire-and-forget — never blocks the job)
    if (audioPath && fs.existsSync(audioPath)) {
      extractWaveformPeaks(audioPath).then((peaks) => {
        if (peaks.length > 0) {
          Video.findByIdAndUpdate(videoId, { waveformPeaks: peaks }).catch(() => {});
          console.log(`🎵 Waveform: saved ${peaks.length} peaks for video ${videoId}`);
        }
      }).catch(() => {});
    }

    return { success: true, captions };
  } catch (err) {
    console.error(`❌ Transcribe job failed:`, err.message);
    const newCount = (videoDoc.failureCount || 0) + 1;
    await Video.findByIdAndUpdate(videoId, {
      status: 'failed',
      errorMessage: err.message,
      failureCount: newCount,
      previewUrl: previewAsset.url || videoDoc.previewUrl || null,
      previewPublicId: previewAsset.key || videoDoc.previewPublicId || null,
      audioUrl: audioAsset.url || videoDoc.audioUrl || null,
      audioPublicId: audioAsset.key || videoDoc.audioPublicId || null,
    });
    throw err;
  } finally {
    cleanup(inputPath, audioPath, previewPath);
  }
};
