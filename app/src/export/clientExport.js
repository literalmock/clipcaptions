// Browser export: plays the video, composites caption frames with the SAME
// engine the worker uses, records with MediaRecorder. Output is a WebM whose
// captions are identical to the editor preview.

import { CaptionRenderer, makeViewport, sortCaptions } from '@caption-engine';
import { ensureFonts } from '../editor/engine';

export async function clientSideExport({ videoElement, captions, captionStyle, onProgress, signal }) {
  if (!captions?.length) throw new Error('No captions to export');
  const width = videoElement.videoWidth;
  const height = videoElement.videoHeight;
  if (!width || !height) throw new Error('Video dimensions not available');

  await ensureFonts();

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  const viewport = makeViewport(width, height);
  const renderer = new CaptionRenderer();
  const scene = { captions: sortCaptions(captions), style: captionStyle || {} };

  const stream = canvas.captureStream(0);
  const videoTrack = stream.getVideoTracks()[0];
  let audioCtx = null;
  let source = null;
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    source = audioCtx.createMediaElementSource(videoElement);
    const dest = audioCtx.createMediaStreamDestination();
    source.connect(dest);
    source.connect(audioCtx.destination);
    dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
  } catch {
    // Playing through the editor already consumed the element in this tab.
    // Export continues without audio rather than failing outright.
  }

  const mimeType = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ].find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 12_000_000 });
  const chunks = [];
  recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };

  const finished = new Promise((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    recorder.onerror = (e) => reject(e.error || new Error('MediaRecorder failed'));
  });

  const cleanup = () => {
    try { source?.disconnect(); } catch { /* already gone */ }
    try { audioCtx?.close(); } catch { /* already gone */ }
  };

  videoElement.pause();
  videoElement.currentTime = 0;
  await new Promise((r) => {
    const done = () => { videoElement.removeEventListener('seeked', done); r(); };
    videoElement.addEventListener('seeked', done);
  });

  const duration = videoElement.duration || 0;
  recorder.start(250);
  await videoElement.play();

  let rafId = 0;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(rafId);
    videoElement.pause();
    setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, 250);
  };

  const loop = () => {
    if (signal?.aborted) { stop(); return; }
    if (videoElement.ended) { draw(); stop(); return; }
    draw();
    rafId = requestAnimationFrame(loop);
  };

  const draw = () => {
    const t = videoElement.currentTime;
    ctx.drawImage(videoElement, 0, 0, width, height);
    renderer.renderFrame(ctx, scene, t, viewport);
    videoTrack.requestFrame?.();
    if (onProgress && duration > 0) onProgress(Math.min(99, Math.round((t / duration) * 100)));
  };

  videoElement.addEventListener('ended', stop, { once: true });
  rafId = requestAnimationFrame(loop);

  try {
    const blob = await finished;
    onProgress?.(100);
    return blob;
  } finally {
    cleanup();
    cancelAnimationFrame(rafId);
  }
}

export function downloadBlob(blob, filename = 'clipcaptions-export.webm') {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
