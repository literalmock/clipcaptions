// Estimates time remaining from progress samples.
//
// A naive "elapsed / pct * (100 - pct)" is dominated by whatever happened at
// the start, so it stays wrong long after the job settles into a steady rate.
// This fits the rate over a recent window and smooths it, so the estimate
// reacts to a slowdown without flickering on every sample.

const WINDOW_MS = 20000;
const SMOOTHING = 0.3;

export function createEta() {
  let samples = [];
  let rate = 0; // percent per millisecond
  let lastPct = -1;

  return {
    reset() { samples = []; rate = 0; lastPct = -1; },

    /** @param {number} pct 0-100 @returns {number|null} seconds remaining */
    update(pct, now = Date.now()) {
      if (!Number.isFinite(pct)) return null;
      if (pct !== lastPct) {
        samples.push({ t: now, pct });
        lastPct = pct;
      }
      samples = samples.filter((s) => now - s.t <= WINDOW_MS);
      if (samples.length < 2) return null;

      const first = samples[0];
      const last = samples[samples.length - 1];
      const dt = last.t - first.t;
      const dp = last.pct - first.pct;
      if (dt <= 0 || dp <= 0) return null;

      const observed = dp / dt;
      rate = rate > 0 ? rate + (observed - rate) * SMOOTHING : observed;
      if (rate <= 0) return null;

      return Math.max(0, ((100 - last.pct) / rate) / 1000);
    },
  };
}

export function formatDuration(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return null;
  const s = Math.max(0, Math.round(seconds));
  if (s < 5) return 'a few seconds';
  if (s < 60) return `${Math.round(s / 5) * 5}s`;
  const m = Math.floor(s / 60);
  const rem = Math.round((s % 60) / 15) * 15;
  if (rem === 60 || m >= 5) return `${m + (rem === 60 ? 1 : 0)} min`;
  return rem ? `${m}m ${rem}s` : `${m} min`;
}
