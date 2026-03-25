/**
 * clientExport.js
 *
 * Client-side video export — plays the video in real-time, composites
 * caption frames using the SAME CanvasCaptionRenderer as the preview,
 * and records the output with MediaRecorder.
 *
 * The result is a WebM blob that is visually pixel-identical to what
 * the user sees in the editor canvas overlay.
 *
 * IMPORTANT:
 *  - Uses the exact same renderer class and template descriptors as
 *    CanvasSubtitleOverlay.jsx — do NOT create a second renderer.
 *  - Do NOT modify CanvasSubtitleOverlay.jsx or CanvasCaptionRenderer.js.
 *  - Video must have crossOrigin="anonymous" on the video element.
 */

import { CanvasCaptionRenderer } from '../renderer/CanvasCaptionRenderer';
import { getTemplateDescriptor, applyStyleOverrides } from '../renderer/templateDescriptors';

// Visual lead (seconds) — matches the OFFSET constant in CanvasSubtitleOverlay
const RENDER_OFFSET = 0.08;

/**
 * Fallback word generator, exactly matches CanvasCaptionRenderer._fallbackWords
 */
function fallbackWords(sub) {
  const tokens = String(sub.text || '').split(/\s+/).filter(Boolean);
  const start  = Number(sub.start) || 0;
  const end    = Math.max(start + 0.2, Number(sub.end) || start + 0.2);
  const dur    = end - start;
  return tokens.map((word, i) => ({
    word,
    start: start + (dur * i) / Math.max(tokens.length, 1),
    end:   i === tokens.length - 1 ? end : start + (dur * (i + 1)) / Math.max(tokens.length, 1),
  }));
}

/**
 * Find the subtitle active at `time` using a simple linear scan.
 * Includes a ±300ms epsilon window.
 */
function findActiveSubtitle(subtitles, time) {
  const EPSILON = 0.3;
  for (const sub of subtitles) {
    if (time >= sub.start - EPSILON && time <= sub.end + EPSILON) {
      return sub;
    }
  }
  return null;
}

/**
 * Find the active word index within a subtitle's word array at `time`.
 */
function findActiveWordIndex(time, words) {
  if (!words || !words.length) return -1;
  let idx = -1;
  for (let i = 0; i < words.length; i++) {
    if (time >= words[i].start) idx = i;
    else break;
  }
  return idx;
}

/**
 * Export the video with captions burned via CanvasCaptionRenderer.
 *
 * @param {object}   options
 * @param {HTMLVideoElement} options.videoElement   — the <video> in the editor
 * @param {object[]} options.subtitles             — full caption array (same format as editor)
 * @param {function} [options.onProgress]          — (pct: number) => void
 * @returns {Promise<Blob>}                         — a WebM blob ready for download
 */
export async function clientSideExport({ videoElement, subtitles, onProgress }) {
  return new Promise(async (resolve, reject) => {
    if (!subtitles || !subtitles.length) {
      return reject(new Error('No captions to export'));
    }

    try {
      const videoWidth  = videoElement.videoWidth;
      const videoHeight = videoElement.videoHeight;
      if (!videoWidth || !videoHeight) return reject(new Error('Video dimensions not available'));

      const canvas = document.createElement('canvas');
      canvas.width  = videoWidth;
      canvas.height = videoHeight;
      const ctx = canvas.getContext('2d');

      const renderers = new Map();
      const themeKeys = [...new Set(subtitles.map((s) => s.style?.theme || 'classic'))];

      for (const themeKey of themeKeys) {
        const tmpl     = getTemplateDescriptor(themeKey);
        const renderer = new CanvasCaptionRenderer(tmpl);
        await renderer.loadFonts();
        renderers.set(themeKey, renderer);
      }

      const stream = canvas.captureStream(30);
      let audioCtx = null, source = null;
      try {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        source   = audioCtx.createMediaElementSource(videoElement);
        const dest = audioCtx.createMediaStreamDestination();
        source.connect(dest);
        source.connect(audioCtx.destination);
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      } catch {
        console.warn('⚠️ clientExport: could not capture audio');
      }

      const mimeType = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ].find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 });
      const chunks = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      recorder.onstop = () => {
        if (source)   try { source.disconnect(); } catch {}
        if (audioCtx) try { audioCtx.close();    } catch {}
        resolve(new Blob(chunks, { type: mimeType }));
      };
      recorder.onerror = (e) => reject(e.error || new Error('MediaRecorder error'));

      videoElement.currentTime = 0;
      await new Promise((r) => { videoElement.onseeked = r; });

      const duration = videoElement.duration;
      recorder.start(100);
      await videoElement.play();

      let rafId;
      const renderLoop = () => {
        if (videoElement.ended || videoElement.paused) {
          cancelAnimationFrame(rafId);
          setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, 200);
          return;
        }

        const currentTime = videoElement.currentTime;
        const lookAhead   = currentTime + RENDER_OFFSET;

        ctx.drawImage(videoElement, 0, 0, videoWidth, videoHeight);

        const activeSub = findActiveSubtitle(subtitles, lookAhead);
        if (activeSub) {
          const themeKey = activeSub.style?.theme || 'classic';
          const renderer = renderers.get(themeKey);

          if (renderer) {
            const tmpl = getTemplateDescriptor(themeKey);
            renderer.template = applyStyleOverrides(tmpl, activeSub.style || {});

            let wordsList = Array.isArray(activeSub.words) && activeSub.words.length > 0
              ? activeSub.words
              : fallbackWords(activeSub);

            const wordIdx = findActiveWordIndex(lookAhead, wordsList);

            if (tmpl.text.textTransform === 'uppercase') {
              wordsList = wordsList.map((w) => ({ ...w, word: w.word.toUpperCase() }));
            }

            renderer.renderFrame(
              ctx,
              { ...activeSub, words: wordsList },
              wordIdx,
              { width: videoWidth, height: videoHeight },
              currentTime  // ← animation state driven by real video time
            );
          }
        }

        if (onProgress && duration > 0) onProgress(Math.min(99, Math.round((currentTime / duration) * 100)));
        rafId = requestAnimationFrame(renderLoop);
      };

      rafId = requestAnimationFrame(renderLoop);

      videoElement.addEventListener('ended', () => {
        cancelAnimationFrame(rafId);
        setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, 300);
      }, { once: true });

    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Trigger a browser download of a Blob.
 *
 * @param {Blob}   blob
 * @param {string} [filename]
 */
export function downloadBlob(blob, filename = 'clipcaptions-export.webm') {
  const url = URL.createObjectURL(blob);
  const a   = document.createElement('a');
  a.href    = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
