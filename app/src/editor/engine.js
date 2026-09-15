// Browser-side setup for the shared caption engine: load the font files the
// worker also uses, then tell every live renderer to drop cached measurements.

import { loadFontsInBrowser } from '@caption-engine';

const listeners = new Set();
let ready = false;
let started = null;

export function fontsReady() {
  return ready;
}

export function ensureFonts() {
  if (started) return started;
  started = loadFontsInBrowser('/fonts')
    .catch(() => {})
    .then(() => {
      ready = true;
      for (const fn of listeners) fn();
    });
  return started;
}

export function onFontsReady(fn) {
  if (ready) { fn(); return () => {}; }
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setupCanvas(canvas, width, height) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}
