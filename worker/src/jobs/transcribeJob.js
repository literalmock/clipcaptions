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
import { downloadVideo } from '../pipeline/download.js';
import { createPreview } from '../pipeline/createPreview.js';
import { extractAudio } from '../pipeline/extractAudio.js';
import { uploadVideoAssetToR2 } from '../config/r2.js';
import { cleanup } from '../utils/cleanup.js';
import { splitAudioIntoChunks } from '../pipeline/audioChunker.js';
import { createTranscriber } from '../pipeline/transcription/TranscriberFactory.js';

const MAX_RETRIES = 3;
const WORDS_PER_CAPTION = 4;
const MAX_CAPTION_DURATION = 2.5; // seconds
const WORD_PAUSE_THRESHOLD = 0.4; // seconds – break caption on 0.4s gap

/**
 * How long to wait between chunk API calls, per provider.
 * Keeps us within free-tier rate limits.
 */
const PROVIDER_INTER_CHUNK_DELAY_MS = {
  groq:     1000, // Groq free tier: 20 req/min
  openai:   200,
  sarvam:   500,
  hinglish: 1500, // Makes 2 concurrent calls (Groq + Sarvam) per chunk
};

// ── Caption Building ─────────────────────────────────────────────────────────

/**
 * Converts word-level timestamps into caption groups.
 *
 * @param {Array<{ word: string, start: number, end: number }>} words
 * @returns {Array<{ text: string, start: number, end: number, words: Array }>}
 */
const buildCaptionsFromWords = (words) => {
  if (!words || !words.length) return [];

  const captions = [];
  let group = [];

  const flush = () => {
    if (!group.length) return;
    captions.push({
      start: group[0].start,
      end:   group[group.length - 1].end,
      text:  group.map((w) => w.word).join(' ').trim(),
      words: [...group],
    });
    group = [];
  };

  for (const word of words) {
    const current = {
      word:  String(word.word || '').trim(),
      start: Number(word.start) || 0,
      end:   Number(word.end)   || Number(word.start) || 0,
    };
    if (!current.word) continue;

    const prev              = group[group.length - 1];
    const gap               = prev ? current.start - prev.end : 0;
    const wouldExceedDuration = prev && current.end - group[0].start > MAX_CAPTION_DURATION;

    if (group.length && (gap >= WORD_PAUSE_THRESHOLD || wouldExceedDuration)) {
      flush();
    }

    group.push(current);

    if (group.length >= WORDS_PER_CAPTION || /[.!?]$/.test(current.word)) {
      flush();
    }
  }

  flush();
  return captions;
};

/**
 * Converts captions array to SRT format.
 */
const captionsToSrt = (captions) => {
  const toSrtTime = (seconds) => {
    const h  = Math.floor(seconds / 3600);
    const m  = Math.floor((seconds % 3600) / 60);
    const s  = Math.floor(seconds % 60);
    const ms = Math.round((seconds % 1) * 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
  };

  return captions
    .map((cap, i) => `${i + 1}\n${toSrtTime(cap.start)} --> ${toSrtTime(cap.end)}\n${cap.text}`)
    .join('\n\n');
};

// ── Helpers ──────────────────────────────────────────────────────────────────

const roundMs = (v) => Math.round(v * 1000) / 1000;
const sleep   = (ms) => new Promise((r) => setTimeout(r, ms));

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
  const language     = options.language || 'hinglish';

  const transcriber = createTranscriber(providerName);

  // Use the same VAD chunker the old pipeline used (chunk size is provider-agnostic)
  const CHUNK_SECONDS = 29;
  const { chunkDir, chunks } = await splitAudioIntoChunks(audioPath, CHUNK_SECONDS, 0);
  console.log(`📦 Audio split into ${chunks.length} chunk(s) for ${transcriber.name}`);

  let chunkDir_ = chunkDir;
  const allWords = [];
  let fullText   = '';

  const removePathSafe = (p) => {
    if (!p || !fs.existsSync(p)) return;
    try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* best-effort */ }
  };

  try {
    const delayMs = PROVIDER_INTER_CHUNK_DELAY_MS[providerName] ?? 500;

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];

      if (i > 0 && delayMs > 0) {
        await sleep(delayMs);
      }

      console.log(`[TRANSCRIBE] Chunk ${chunk.index}: sending to ${transcriber.name}…`);

      let result;
      try {
        result = await transcriber.transcribe(chunk.file, { language });
      } catch (err) {
        console.error(`[TRANSCRIBE] Chunk ${chunk.index} failed with ${transcriber.name}: ${err.message}`);

        // Fallback: retry this chunk with Sarvam if a different provider was being used
        if (providerName !== 'sarvam' && process.env.SARVAM_API_KEY) {
          console.log(`[TRANSCRIBE] Retrying chunk ${chunk.index} with sarvam (fallback)…`);
          try {
            const fallback = createTranscriber('sarvam');
            result = await fallback.transcribe(chunk.file, { language });
            console.log(`[TRANSCRIBE] Fallback succeeded for chunk ${chunk.index}`);
          } catch (fallbackErr) {
            console.error(`[TRANSCRIBE] Fallback also failed for chunk ${chunk.index}: ${fallbackErr.message}`);
            result = { words: [], text: '' };
          }
        } else {
          result = { words: [], text: '' };
        }
      }

      if (result.text) {
        fullText = `${fullText} ${result.text}`.trim();
      }

      // Apply chunk offset and tag words with boundary distance for deduplication
      const offset   = typeof chunk.exactStartTime === 'number' ? chunk.exactStartTime : chunk.offset;
      const chunkEnd = typeof chunk.exactEndTime   === 'number' ? chunk.exactEndTime   : null;

      for (const w of result.words) {
        const globalStart = roundMs(w.start + offset);
        const globalEnd   = roundMs(w.end   + offset);

        let distanceFromChunkBoundary = globalStart - offset;
        if (chunkEnd !== null) {
          distanceFromChunkBoundary = Math.min(distanceFromChunkBoundary, chunkEnd - globalEnd);
        }

        allWords.push({
          word:  String(w.word).trim(),
          start: globalStart,
          end:   globalEnd,
          distanceFromChunkBoundary,
        });
      }

      console.log(`[TRANSCRIBE] Chunk ${chunk.index}: ${result.words.length} words`);
    }
  } finally {
    removePathSafe(chunkDir_);
  }

  // Deduplicate seams, then strip the internal bookkeeping field
  const merged = deduplicateWords(allWords).map(({ word, start, end }) => ({ word, start, end }));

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
    language     = 'hinglish',
    provider     = process.env.DEFAULT_TRANSCRIBER || 'sarvam',
    // Cached assets for re-transcription
    audioUrl:          cachedAudioUrl          = null,
    audioPublicId:     cachedAudioPublicId     = null,
    previewUrl:        existingPreviewUrl       = null,
    previewPublicId:   existingPreviewPublicId  = null,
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
      status:       'failed',
      errorMessage: `Transcription failed ${videoDoc.failureCount} consecutive times. Stopped retrying.`,
    });
    return { success: false, reason: 'max_retries_exceeded' };
  }

  let inputPath, audioPath, previewPath;
  let previewAsset = {
    url: existingPreviewUrl || videoDoc.previewUrl  || null,
    key: existingPreviewPublicId || videoDoc.previewPublicId || null,
  };
  let audioAsset = {
    url: cachedAudioUrl  || videoDoc.audioUrl  || null,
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
        previewPath  = await createPreview(inputPath);
        previewAsset = await uploadVideoAssetToR2({
          filePath:     previewPath,
          originalName: `${path.parse(inputPath).name}-preview.mp4`,
          prefix:       'previews',
          mimeType:     'video/mp4',
        });
      }
      await job.updateProgress(30);

      // Extract audio
      console.log('🎵 Extracting audio…');
      audioPath  = await extractAudio(inputPath);
      audioAsset = await uploadVideoAssetToR2({
        filePath:     audioPath,
        originalName: `${path.parse(inputPath).name}-audio.wav`,
        prefix:       'audio',
        mimeType:     'audio/wav',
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
    const captions = buildCaptionsFromWords(transcription.words);

    if (!captions.length) {
      throw new Error('Transcription produced zero valid captions');
    }

    const srt = captionsToSrt(captions);
    await job.updateProgress(90);

    // 5. Save results to MongoDB
    await Video.findByIdAndUpdate(videoId, {
      status:              'completed',
      transcription:       transcription.text,
      subtitleSrt:         srt,
      captionsJson:        captions,
      previewUrl:          previewAsset.url,
      previewPublicId:     previewAsset.key,
      audioUrl:            audioAsset.url,
      audioPublicId:       audioAsset.key,
      transcriptionEngine: provider,
      failureCount:        0,
      errorMessage:        null,
    });

    await job.updateProgress(100);
    console.log(`✅ Transcription job completed (${captions.length} captions)`);
    return { success: true, captions };
  } catch (err) {
    console.error(`❌ Transcribe job failed:`, err.message);
    const newCount = (videoDoc.failureCount || 0) + 1;
    await Video.findByIdAndUpdate(videoId, {
      status:          'failed',
      errorMessage:    err.message,
      failureCount:    newCount,
      previewUrl:      previewAsset.url  || videoDoc.previewUrl  || null,
      previewPublicId: previewAsset.key  || videoDoc.previewPublicId || null,
      audioUrl:        audioAsset.url    || videoDoc.audioUrl    || null,
      audioPublicId:   audioAsset.key    || videoDoc.audioPublicId || null,
    });
    throw err;
  } finally {
    cleanup(inputPath, audioPath, previewPath);
  }
};
