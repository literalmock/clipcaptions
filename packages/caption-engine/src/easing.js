const c1 = 1.70158;
const c3 = c1 + 1;
const c4 = (2 * Math.PI) / 3;

export const EASINGS = {
  linear: (t) => t,
  easeOutCubic: (t) => 1 - Math.pow(1 - t, 3),
  easeInCubic: (t) => t * t * t,
  easeInOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  easeOutQuart: (t) => 1 - Math.pow(1 - t, 4),
  easeOutQuint: (t) => 1 - Math.pow(1 - t, 5),
  easeOutExpo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  easeOutBack: (t) => 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2),
  easeOutSoftBack: (t) => {
    const k = 1.2;
    return 1 + (k + 1) * Math.pow(t - 1, 3) + k * Math.pow(t - 1, 2);
  },
  easeOutElastic: (t) =>
    t <= 0 ? 0 : t >= 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1,
  spring: (t) => springValue(t, 12, 0.62),
  springSoft: (t) => springValue(t, 9, 0.8),
  springSnappy: (t) => springValue(t, 16, 0.55),
};

// Closed-form under-damped spring settling from 0 to 1 over t in [0, 1].
// omega is the natural frequency across the unit interval, zeta the damping ratio.
export function springValue(t, omega = 12, zeta = 0.62) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const wd = omega * Math.sqrt(1 - zeta * zeta);
  const decay = Math.exp(-zeta * omega * t);
  return 1 - decay * (Math.cos(wd * t) + ((zeta * omega) / wd) * Math.sin(wd * t));
}

export function ease(name, t) {
  const fn = EASINGS[name] || EASINGS.easeOutCubic;
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return fn(t);
}

export const EASING_NAMES = Object.keys(EASINGS);
