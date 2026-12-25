// One rAF loop for the whole editor. Every per-frame consumer (caption
// overlay, timeline playhead, time readout) subscribes here and reads the
// video element directly, so there is a single canonical clock and no
// per-frame React state.

import { useEffect, useRef } from 'react';

const subscribers = new Set();
let rafId = null;

function tick() {
  rafId = requestAnimationFrame(tick);
  for (const fn of subscribers) {
    try { fn(); } catch { /* one bad subscriber must not kill the loop */ }
  }
}

export function subscribeFrame(fn) {
  subscribers.add(fn);
  if (rafId === null) rafId = requestAnimationFrame(tick);
  return () => {
    subscribers.delete(fn);
    if (!subscribers.size && rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };
}

// Subscribes `fn` for as long as the component is mounted. `fn` is kept in a
// ref so callers can pass an inline closure without resubscribing.
export function useFrame(fn, enabled = true) {
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; });
  useEffect(() => {
    if (!enabled) return;
    return subscribeFrame(() => ref.current?.());
  }, [enabled]);
}

// Coarse state updates: calls `fn(time)` at most `hz` times a second, and
// always on the frame after the time jumps (a seek).
export function useCoarseTime(videoRef, fn, hz = 12) {
  const last = useRef(-1);
  const lastEmit = useRef(0);
  const cb = useRef(fn);
  useEffect(() => { cb.current = fn; });
  useFrame(() => {
    const v = videoRef.current;
    if (!v) return;
    const t = v.currentTime;
    const now = performance.now();
    const seeked = Math.abs(t - last.current) > 0.35;
    if (!seeked && now - lastEmit.current < 1000 / hz) return;
    if (t === last.current && !seeked) return;
    last.current = t;
    lastEmit.current = now;
    cb.current(t);
  });
}
