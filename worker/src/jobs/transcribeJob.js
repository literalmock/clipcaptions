/**
 * Transcription Job Handler (Simplified Pipeline)
 * =================================================
 * Pipeline flow:
 *   1. Download video (or reuse cached audio from R2)
 *   2. Create preview for editor (if not already cached)
 *   3. Extract audio from video
 *   4. Send audio to Sarvam AI (single-step transcription)
 *   5. Build captions from word-level timestamps
 *   6. Generate SRT and save to MongoDB
 *
 * Removed:
 *   - DeepSeek / Gemini Hinglish verification
 *   - Multi-source transcription (Groq + ElevenLabs cross-check)
 *   - Quality heuristics / approval gate
 *   - Recovery passes / scoring
 */

import Video from '../models/Video.js';
import path from 'path';
import fs from 'fs';
import { downloadVideo } from '../pipeline/download.js';
import { createPreview } from '../pipeline/createPreview.js';
import { extractAudio } from '../pipeline/extractAudio.js';
import { uploadVideoAssetToR2 } from '../config/r2.js';
import { cleanup } from '../utils/cleanup.js';
import { sarvamTranscribeService } from '../pipeline/sarvamTranscribeService.js';

const MAX_RETRIES = 3;
const WORDS_PER_CAPTION = 4;
const MAX_CAPTION_DURATION = 2.5; // seconds
const WORD_PAUSE_THRESHOLD = 0.4; // seconds – break caption on 0.4s gaps

// ── Caption Building ────────────────────────────────────────────────────────

/**
 * Converts word-level timestamps into caption groups.
 * Groups words based on count, duration, and pause detection.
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
      end: group[group.length - 1].end,
      text: group.map((w) => w.word).join(' ').trim(),
      words: [...group], // Pass word-level data directly to editor
    });
    group = [];
  };

  for (const word of words) {
    const current = {
      word: String(word.word || '').trim(),
      start: Number(word.start) || 0,
      end: Number(word.end) || Number(word.start) || 0,
    };
    if (!current.word) continue;

    const prev = group[group.length - 1];
    const gap = prev ? current.start - prev.end : 0;
    const wouldExceedDuration = prev && current.end - group[0].start > MAX_CAPTION_DURATION;

    // Break caption on word pause or duration limit
    if (group.length && (gap >= WORD_PAUSE_THRESHOLD || wouldExceedDuration)) {
      flush();
    }

    group.push(current);

    // Break caption on word count limit or sentence-ending punctuation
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

// ── Job Processor ───────────────────────────────────────────────────────────

/**
 * Processes a transcription job.
 * Simplified single-step pipeline using Sarvam AI.
 */
export const processTranscribeJob = async (job) => {
  const {
    videoId,
    originalUrl,
    language = 'hinglish',
    // Cached assets for re-transcription
    audioUrl: cachedAudioUrl = null,
    audioPublicId: cachedAudioPublicId = null,
    previewUrl: existingPreviewUrl = null,
    previewPublicId: existingPreviewPublicId = null,
  } = job.data;

  console.log(`\n🎬 Transcribe job ${job.id} | videoId: ${videoId} | language: ${language} | provider: sarvam`);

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

    // 3. Transcribe with Sarvam AI (single-step, no verification layers)
    console.log('🚀 Transcribing audio with Sarvam AI…');
    const transcription = await sarvamTranscribeService(audioPath, language);
    await job.updateProgress(75);

    if (!transcription || (!transcription.text && !transcription.words?.length)) {
      throw new Error('Sarvam AI returned empty transcription result');
    }

    console.log(`📝 Transcription: ${transcription.text?.length || 0} chars, ${transcription.words?.length || 0} words`);

    // 4. Build captions directly from word-level timestamps (no intermediate formatting layers)
    console.log('✂️  Building captions from word timestamps…');
    const captions = buildCaptionsFromWords(transcription.words);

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
      transcriptionEngine: 'sarvam',
      failureCount: 0,
      errorMessage: null,
    });

    await job.updateProgress(100);
    console.log(`✅ Transcription job completed (${captions.length} captions)`);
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
