/**
 * Audio Chunker — VAD-based silence splitting
 * ============================================
 * Replaces fixed 30-second segments with smart silence-boundary splits to
 * eliminate cumulative timestamp drift that grew by ~20-50ms per chunk.
 *
 * Algorithm:
 *  1. Run ffmpeg silencedetect to find all silence regions in the audio.
 *  2. Walk the timeline in target-sized windows (default ~29s for Sarvam), snapping
 *     each split point to the nearest silence midpoint within ±7s of the target boundary.
 *  3. If no silence is near a boundary, use a 2s overlap so the next chunk
 *     can cover the transition and de-duplication can sort it out.
 *  4. Split audio with exact -ss/-t timestamps (no FFmpeg segment muxer drift).
 *  5. Store exactStartTime / exactEndTime on every chunk object so offset
 *     application in the transcription service uses real timestamps, not
 *     estimates like (chunkIndex * 30).
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import { promisify } from 'util';
import { execFile } from 'child_process';
import ffmpegStatic from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CHUNKS_ROOT_DIR = path.resolve(__dirname, '../../tmp/chunks');
const FFPROBE_BIN = ffprobeStatic.path || 'ffprobe';
const FFMPEG_BIN = ffmpegStatic;

const ensureDir = (dirPath) => {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
};

// ── Step 8: Accurate duration via ffprobe ────────────────────────────────────

/**
 * Gets the exact audio duration using ffprobe.
 * This eliminates guessing duration from chunk count and is always accurate.
 *
 * @param {string} audioPath
 * @returns {number} duration in seconds
 */
const getAudioDuration = async (audioPath) => {
  const { stdout } = await execFileAsync(FFPROBE_BIN, [
    '-v', 'quiet',
    '-show_entries', 'format=duration',
    '-of', 'csv=p=0',
    audioPath,
  ], { encoding: 'utf-8' });

  const duration = parseFloat(stdout.trim());
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error(`Unable to determine audio duration for: ${audioPath}`);
  }
  return duration;
};

// ── Step 2: Silence detection ─────────────────────────────────────────────────

/**
 * Runs ffmpeg silencedetect and parses the output into silence regions.
 * Each region has { start, end, midpoint } in seconds.
 *
 * @param {string} audioPath
 * @returns {Array<{ start: number, end: number, midpoint: number }>}
 */
const findSilenceBoundaries = async (audioPath) => {
  // silencedetect logs to stderr. We spawn asynchronously to avoid blocking the Node.js event loop
  // which would otherwise cause BullMQ lock renewal failures on large files.
  return new Promise((resolve, reject) => {
    let output = '';
    const child = spawn(FFMPEG_BIN, [
      '-i', audioPath,
      '-af', 'silencedetect=noise=-35dB:d=0.3',
      '-f', 'null',
      '-'
    ]);

    child.stdout.on('data', (data) => { output += data.toString(); });
    child.stderr.on('data', (data) => { output += data.toString(); });

    child.on('error', (err) => reject(new Error(`Failed to start ffmpeg: ${err.message}`)));

    child.on('close', () => {
      const silences = [];
      const lines = output.split('\n');
      let currentStart = null;

      for (const line of lines) {
        const startMatch = line.match(/silence_start:\s*([\d.]+)/);
        const endMatch = line.match(/silence_end:\s*([\d.]+)/);

        if (startMatch) {
          currentStart = parseFloat(startMatch[1]);
        }
        if (endMatch && currentStart !== null) {
          const end = parseFloat(endMatch[1]);
          silences.push({
            start: currentStart,
            end,
            midpoint: (currentStart + end) / 2,
          });
          currentStart = null;
        }
      }

      console.log(`🔇 Detected ${silences.length} silence region(s) for smart chunking`);
      resolve(silences);
    });
  });
};

// ── Step 3: Smart chunk boundaries ───────────────────────────────────────────

/**
 * Computes chunk {startTime, endTime, hasOverlap} objects from silence midpoints.
 * Targets ~28–29s chunks (caller passes Sarvam-safe target), searching ±7s around each target.
 * Falls back to forced split with 2s overlap if no silence is found nearby.
 *
 * @param {number} audioDuration
 * @param {Array<{ start: number, end: number, midpoint: number }>} silences
 * @param {number} [targetChunkSize=28]
 * @param {number} [maxChunkSize=29] — Sarvam REST STT limit is ~30s; never exceed this
 * @returns {Array<{ startTime: number, endTime: number, hasOverlap: boolean }>}
 */
const createSmartChunks = (audioDuration, silences, targetChunkSize = 28, maxChunkSize = 29) => {
  const chunks = [];
  let currentStart = 0;

  while (currentStart < audioDuration) {
    const targetEnd = currentStart + targetChunkSize;
    const hardMaxEnd = currentStart + maxChunkSize;

    if (targetEnd >= audioDuration) {
      // Last chunk — take everything remaining
      chunks.push({ startTime: currentStart, endTime: audioDuration, hasOverlap: false });
      break;
    }

    // Silence midpoints near the target, but never past Sarvam's max segment length
    const candidates = silences.filter(
      (s) =>
        s.midpoint > currentStart &&
        s.midpoint >= targetEnd - 7 &&
        s.midpoint <= targetEnd + 7 &&
        s.midpoint <= hardMaxEnd
    );

    let splitPoint;
    let hasOverlap = false;

    if (candidates.length > 0) {
      candidates.sort(
        (a, b) => Math.abs(a.midpoint - targetEnd) - Math.abs(b.midpoint - targetEnd)
      );
      splitPoint = candidates[0].midpoint;
    } else {
      // No usable silence before the hard cap — split on time (optionally with overlap)
      splitPoint = Math.min(targetEnd, hardMaxEnd);
      hasOverlap = true;
    }

    // Safety: never emit a segment longer than maxChunkSize (API limit)
    if (splitPoint - currentStart > maxChunkSize) {
      splitPoint = currentStart + maxChunkSize;
      hasOverlap = true;
    }

    if (hasOverlap) {
      const overlapEnd = Math.min(
        splitPoint + 2,
        currentStart + maxChunkSize,
        audioDuration
      );
      chunks.push({
        startTime: currentStart,
        endTime: overlapEnd,
        hasOverlap: true,
      });
    } else {
      chunks.push({ startTime: currentStart, endTime: splitPoint, hasOverlap: false });
    }

    currentStart = splitPoint;
  }

  return chunks;
};

// ── Step 4: Physical file splitting ──────────────────────────────────────────

/**
 * Splits the audio file into chunk WAVs using exact -ss/-t timestamps.
 * Returns chunk descriptor objects including exactStartTime for correct offset application.
 *
 * @param {string} audioPath
 * @param {Array<{ startTime: number, endTime: number, hasOverlap: boolean }>} smartChunks
 * @param {string} runDir
 * @returns {Promise<Array<{
 *   file: string,
 *   offset: number,        // alias for exactStartTime — consumed by sarvamTranscribeService
 *   exactStartTime: number,
 *   exactEndTime: number,
 *   duration: number,
 *   hasOverlap: boolean,
 *   index: number,
 * }>>}
 */
const splitAudioSmartly = async (audioPath, smartChunks, runDir) => {
  const chunkPaths = [];

  for (let i = 0; i < smartChunks.length; i++) {
    const chunk = smartChunks[i];
    const outputPath = path.join(runDir, `chunk_${String(i).padStart(3, '0')}.wav`);
    const duration = chunk.endTime - chunk.startTime;

    // Input first, then -ss/-t (output-side seek) for sample-accurate cuts; -ss before -i
    // is faster but can drift vs. wall-clock timeline — we need exact alignment to offsets.
    await execFileAsync(FFMPEG_BIN, [
      '-y',
      '-i', audioPath,
      '-ss', String(chunk.startTime),
      '-t', String(duration),
      '-acodec', 'pcm_s16le',
      '-ar', '16000',
      '-ac', '1',
      outputPath,
    ]);

    chunkPaths.push({
      file: outputPath,
      offset: chunk.startTime,       // consumed by applyOffsets() in sarvamTranscribeService
      exactStartTime: chunk.startTime,
      exactEndTime: chunk.endTime,
      duration,
      hasOverlap: chunk.hasOverlap,
      index: i,
    });
  }

  return chunkPaths;
};

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Splits audio into smart VAD-aligned chunks and returns descriptors with
 * exact timestamps for drift-free offset application.
 *
 * Drop-in replacement for the old fixed-segment splitAudioIntoChunks().
 * The returned shape is identical: { chunkDir, chunks } where each chunk has
 * at minimum { file, offset, index } — plus extra fields for de-duplication.
 *
 * @param {string} audioPath
 * @param {number} [targetChunkSize=28]   target chunk length in seconds
 * @param {number} [_overlapSeconds=0]    ignored (overlap is VAD-driven); kept for API compat
 * @returns {Promise<{ chunkDir: string, chunks: Array<ChunkDescriptor> }>}
 */
export const splitAudioIntoChunks = async (audioPath, targetChunkSize = 28, _overlapSeconds = 0) => {
  ensureDir(CHUNKS_ROOT_DIR);

  const runDir = path.join(
    CHUNKS_ROOT_DIR,
    `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
  ensureDir(runDir);

  // Step 8: Get exact duration from ffprobe
  const audioDuration = await getAudioDuration(audioPath);
  console.log(`⏱️  Audio duration: ${audioDuration.toFixed(3)}s`);

  // Short audio — single chunk, no splitting needed
  if (audioDuration <= targetChunkSize) {
    console.log('📦 Audio fits in a single chunk — skipping VAD split');
    const outputPath = path.join(runDir, 'chunk_000.wav');
    await execFileAsync(FFMPEG_BIN, [
      '-y',
      '-i', audioPath,
      '-acodec', 'pcm_s16le',
      '-ar', '16000',
      '-ac', '1',
      outputPath,
    ]);
    return {
      chunkDir: runDir,
      chunks: [{
        file: outputPath,
        offset: 0,
        exactStartTime: 0,
        exactEndTime: audioDuration,
        duration: audioDuration,
        hasOverlap: false,
        index: 0,
      }],
    };
  }

  // Step 2: Detect silence boundaries
  const silences = await findSilenceBoundaries(audioPath);

  // Step 3: Compute smart split points aligned to silences. The hard cap sits
  // half a second over the target; SarvamProvider pads each chunk with up to 1s
  // of silence, and the padded file must stay under Sarvam's 30.0s limit.
  const smartChunks = createSmartChunks(audioDuration, silences, targetChunkSize, targetChunkSize + 0.5);
  console.log(`📦 VAD chunking: ${smartChunks.length} chunk(s) from ${audioDuration.toFixed(1)}s audio`);
  smartChunks.forEach((c, i) =>
    console.log(
      `  Chunk ${i}: ${c.startTime.toFixed(3)}s → ${c.endTime.toFixed(3)}s` +
      ` (${(c.endTime - c.startTime).toFixed(3)}s)${c.hasOverlap ? ' [overlap]' : ''}`
    )
  );

  // Step 4: Create physical WAV files with exact timestamps
  const chunks = await splitAudioSmartly(audioPath, smartChunks, runDir);

  if (!chunks.length) {
    throw new Error('No audio chunks were generated');
  }

  return { chunkDir: runDir, chunks };
};
