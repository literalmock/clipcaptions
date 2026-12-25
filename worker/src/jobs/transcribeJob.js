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
import { splitAudioIntoChunks, getAudioDuration } from '../pipeline/audioChunker.js';
import { reserveTranscription, refundTranscription } from '../utils/planUsage.js';
import { recordEvent } from '../utils/usageEvents.js';
import { createTranscriber } from '../pipeline/transcription/TranscriberFactory.js';
import { splitCaptions } from '../pipeline/aiSplitter.js';
import ffmpegStatic from 'ffmpeg-static';
import { groupingFor, captionsToSrt } from '../../../packages/caption-engine/src/index.js';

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
  const CHUNK_SECONDS = 28; // + 0.5s cap + 1s silence pad (SarvamProvider) stays under the 30s limit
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
    email = null, // set by the server; older jobs without it are not metered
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
  let charged = 0;
  let durationSec = null;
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

    // 3. Charge the plan for the real length before spending engine time
    durationSec = await getAudioDuration(audioPath);
    await Video.findByIdAndUpdate(videoId, { durationSec });
    if (email) {
      const reservation = await reserveTranscription(email, durationSec);
      if (!reservation.ok) {
        console.warn(`⛔ Plan limit for ${email}: ${reservation.reason}`);
        await Video.findByIdAndUpdate(videoId, {
          status: 'failed',
          errorMessage: reservation.reason,
          previewUrl: previewAsset.url,
          previewPublicId: previewAsset.key,
          audioUrl: audioAsset.url,
          audioPublicId: audioAsset.key,
        });
        await recordEvent({ email, type: 'transcribe.blocked', videoId, durationSec, detail: { reason: reservation.reason } });
        return { success: false, reason: 'plan_limit' }; // not retried
      }
      charged = reservation.charged;
      console.log(`⏱️  Charged ${charged}s of transcription to ${email}`);
    }

    // 4. Transcribe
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
    // Group the way the project's template shows captions (a re-transcribe
    // keeps the template the user already picked).
    // An AI model picks the breaks and emphasis; the template's limits and the
    // rule-based fallback live in the caption engine (see aiSplitter.js).
    const { captions, splitter } = await splitCaptions(transcription.words, groupingFor(videoDoc.captionStyle));
    console.log(`[GROUPING] ${transcription.words?.length || 0} words → ${captions.length} caption blocks (${splitter})`);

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
    await recordEvent({
      email, type: 'transcribe.completed', videoId, durationSec, chargedSec: charged,
      detail: { provider, language, words: transcription.words?.length || 0, captions: captions.length, attempt: (videoDoc.failureCount || 0) + 1 },
    });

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
    // The user did not get captions, so they do not pay for the time.
    await refundTranscription(email, charged);
    await recordEvent({
      email, type: 'transcribe.failed', videoId, durationSec, chargedSec: 0,
      detail: { provider, language, error: err.message, refundedSec: charged, attempt: (videoDoc.failureCount || 0) + 1 },
    });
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
