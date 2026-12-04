import { ease } from './easing.js';
import { lerp } from './units.js';

// Opacity a dimIn word arrives at.
const DIM_IN_FROM = 0.3;

export const IDENTITY = Object.freeze({ alpha: 1, scale: 1, dx: 0, dy: 0, blur: 0, rotate: 0 });

// Each primitive maps progress p (0 -> 1, already clamped) and its eased
// value e to a partial transform. `fs` is the font size in cu so offsets scale
// with the text. Exits reuse the same primitive with reversed progress.
const PRIMITIVES = {
  none: () => IDENTITY,
  fade: (p) => ({ alpha: p }),
  pop: (p, e) => ({ alpha: Math.min(1, p * 3), scale: lerp(0.55, 1, e) }),
  scale: (p, e) => ({ alpha: Math.min(1, p * 2), scale: lerp(0.86, 1, e) }),
  punch: (p, e) => ({ alpha: Math.min(1, p * 4), scale: lerp(1.32, 1, e) }),
  bounce: (p, e, fs) => ({ alpha: Math.min(1, p * 3), dy: -fs * 0.5 * (1 - e), scale: lerp(0.92, 1, e) }),
  slideUp: (p, e, fs) => ({ alpha: Math.min(1, p * 2.2), dy: fs * 0.6 * (1 - e) }),
  slideDown: (p, e, fs) => ({ alpha: Math.min(1, p * 2.2), dy: -fs * 0.6 * (1 - e) }),
  slideLeft: (p, e, fs) => ({ alpha: Math.min(1, p * 2.2), dx: fs * 0.8 * (1 - e) }),
  slideRight: (p, e, fs) => ({ alpha: Math.min(1, p * 2.2), dx: -fs * 0.8 * (1 - e) }),
  zoom: (p, e) => ({ alpha: Math.min(1, p * 2.5), scale: lerp(1.7, 1, e) }),
  blur: (p, e, fs) => ({ alpha: Math.min(1, p * 1.6), blur: fs * 0.28 * (1 - e), scale: lerp(1.04, 1, e) }),
  spring: (p, e) => ({ alpha: Math.min(1, p * 4), scale: lerp(0.7, 1, e) }),
  rise: (p, e, fs) => ({ alpha: Math.min(1, p * 2), dy: fs * 0.25 * (1 - e), scale: lerp(0.97, 1, e) }),
  shake: (p, e, fs) => ({ dx: Math.sin(p * Math.PI * 6) * fs * 0.06 * (1 - e) }),
  // Arrives already visible but dim, then brightens: the next word "breathes
  // in" rather than popping on. How dim it starts is DIM_IN_FROM.
  dimIn: (p, e) => ({ alpha: lerp(DIM_IN_FROM, 1, e) }),
};

export const PRIMITIVE_NAMES = Object.keys(PRIMITIVES);

function evalPrimitive(name, p, easing, fs) {
  const fn = PRIMITIVES[name] || PRIMITIVES.none;
  const clamped = p <= 0 ? 0 : p >= 1 ? 1 : p;
  return { ...IDENTITY, ...fn(clamped, ease(easing, clamped), fs) };
}

// Transform of an element that lives on [start, end] at time t.
// Very short elements shrink their windows so entry and exit never overlap.
export function transformAt(spec, start, end, t, fs) {
  if (!spec) return IDENTITY;
  const hasIn = spec.in && spec.in !== 'none';
  const hasOut = spec.out && spec.out !== 'none';
  if (!hasIn && !hasOut) return IDENTITY;
  const span = Math.max(end - start, 0.001);
  // outDuration lets a style enter slowly and leave fast (or the reverse);
  // without it both use duration.
  const dur = Math.max(0.001, Math.min(spec.duration || 0.15, span / 2));
  const outDur = Math.max(0.001, Math.min(spec.outDuration ?? spec.duration ?? 0.15, span / 2));
  if (hasIn && t < start + dur) return evalPrimitive(spec.in, (t - start) / dur, spec.easing, fs);
  if (hasOut && t > end - outDur) return evalPrimitive(spec.out, (end - t) / outDur, spec.easing, fs);
  return IDENTITY;
}

// Continuous effects while a word is the active one. Deterministic in t.
export function activeEffectAt(spec, wordStart, wordEnd, t, fs) {
  if (!spec || !spec.effect || spec.effect === 'none') return IDENTITY;
  const age = t - wordStart;
  if (age < 0) return IDENTITY;
  const amount = spec.amount ?? 0.06;
  switch (spec.effect) {
    case 'pulse': {
      const p = Math.min(1, age / 0.22);
      return { ...IDENTITY, scale: 1 + amount * Math.sin(p * Math.PI) };
    }
    case 'shake': {
      const life = Math.max(wordEnd - wordStart, 0.05);
      const fadeOut = 1 - Math.min(1, age / life);
      return { ...IDENTITY, dx: Math.sin(age * 55) * fs * amount * 0.5 * fadeOut, rotate: Math.sin(age * 40) * 0.02 * fadeOut };
    }
    case 'wobble': {
      return { ...IDENTITY, rotate: Math.sin(age * 12) * 0.035, scale: 1 + amount * 0.5 * Math.sin(age * 9) };
    }
    default:
      return IDENTITY;
  }
}

export function combine(a, b) {
  if (a === IDENTITY) return b;
  if (b === IDENTITY) return a;
  return {
    alpha: a.alpha * b.alpha,
    scale: a.scale * b.scale,
    dx: a.dx + b.dx,
    dy: a.dy + b.dy,
    blur: a.blur + b.blur,
    rotate: a.rotate + b.rotate,
  };
}

// Named presets exposed in the editor's Animations tab. Each is a partial
// style patch so a preset can also switch the highlight mode (karaoke).
export const ANIMATION_PRESETS = {
  none: { name: 'None', group: 'line', description: 'Captions cut in and out.', animation: { line: { in: 'none', out: 'none' }, word: { in: 'none', out: 'none' }, active: { effect: 'none' } } },
  fade: { name: 'Fade', group: 'line', description: 'Soft fade in and out.', animation: { line: { in: 'fade', out: 'fade', duration: 0.18, easing: 'easeOutCubic' }, word: { in: 'none' }, active: { effect: 'none' } } },
  pop: { name: 'Pop', group: 'line', description: 'Each caption pops into place.', animation: { line: { in: 'pop', out: 'fade', duration: 0.16, easing: 'easeOutBack' }, word: { in: 'none' }, active: { effect: 'none' } } },
  scale: { name: 'Scale', group: 'line', description: 'Gentle scale up on entry.', animation: { line: { in: 'scale', out: 'fade', duration: 0.18, easing: 'easeOutQuart' }, word: { in: 'none' }, active: { effect: 'none' } } },
  punch: { name: 'Punch', group: 'line', description: 'Lands big, settles fast.', animation: { line: { in: 'punch', out: 'fade', duration: 0.14, easing: 'easeOutCubic' }, word: { in: 'none' }, active: { effect: 'none' } } },
  bounce: { name: 'Bounce', group: 'line', description: 'Drops in with a soft bounce.', animation: { line: { in: 'bounce', out: 'fade', duration: 0.26, easing: 'easeOutBack' }, word: { in: 'none' }, active: { effect: 'none' } } },
  slideUp: { name: 'Slide up', group: 'line', description: 'Rises into position.', animation: { line: { in: 'slideUp', out: 'fade', duration: 0.2, easing: 'easeOutQuart' }, word: { in: 'none' }, active: { effect: 'none' } } },
  zoom: { name: 'Zoom', group: 'line', description: 'Zooms down from large.', animation: { line: { in: 'zoom', out: 'fade', duration: 0.18, easing: 'easeOutQuart' }, word: { in: 'none' }, active: { effect: 'none' } } },
  blur: { name: 'Blur', group: 'line', description: 'Resolves from a blur.', animation: { line: { in: 'blur', out: 'blur', duration: 0.24, easing: 'easeOutCubic' }, word: { in: 'none' }, active: { effect: 'none' } } },
  spring: { name: 'Spring', group: 'line', description: 'Springy overshoot and settle.', animation: { line: { in: 'spring', out: 'fade', duration: 0.34, easing: 'spring' }, word: { in: 'none' }, active: { effect: 'none' } } },
  wordPop: { name: 'Word pop', group: 'word', description: 'Every word pops as it is spoken.', animation: { line: { in: 'fade', out: 'fade', duration: 0.12 }, word: { in: 'pop', out: 'none', duration: 0.14, easing: 'easeOutBack', level: 'word' }, active: { effect: 'none' } } },
  wordBounce: { name: 'Word bounce', group: 'word', description: 'Words drop in one by one.', animation: { line: { in: 'fade', out: 'fade', duration: 0.12 }, word: { in: 'bounce', out: 'none', duration: 0.2, easing: 'easeOutBack', level: 'word' }, active: { effect: 'none' } } },
  wordScale: { name: 'Word scale', group: 'word', description: 'Words grow into place.', animation: { line: { in: 'fade', out: 'fade', duration: 0.12 }, word: { in: 'scale', out: 'none', duration: 0.14, easing: 'easeOutQuart', level: 'word' }, active: { effect: 'none' } } },
  wordSlide: { name: 'Word slide', group: 'word', description: 'Words slide up as spoken.', animation: { line: { in: 'fade', out: 'fade', duration: 0.12 }, word: { in: 'slideUp', out: 'none', duration: 0.16, easing: 'easeOutQuart', level: 'word' }, active: { effect: 'none' } } },
  wordFade: { name: 'Word fade', group: 'word', description: 'Words fade in as spoken.', animation: { line: { in: 'none', out: 'fade', duration: 0.12 }, word: { in: 'fade', out: 'none', duration: 0.18, easing: 'easeOutCubic', level: 'word' }, active: { effect: 'none' } } },
  wordReveal: { name: 'Word reveal', group: 'word', description: 'Each word arrives dim and brightens as it is spoken.', animation: { line: { in: 'none', out: 'fade', duration: 0.12 }, word: { in: 'dimIn', out: 'none', duration: 0.22, easing: 'easeOutCubic', level: 'word' }, active: { effect: 'none' } } },
  wordSpring: { name: 'Word spring', group: 'word', description: 'Springy per-word entry.', animation: { line: { in: 'fade', out: 'fade', duration: 0.12 }, word: { in: 'spring', out: 'none', duration: 0.3, easing: 'springSnappy', level: 'word' }, active: { effect: 'none' } } },
  typewriter: { name: 'Typewriter', group: 'char', description: 'Characters appear as spoken.', animation: { line: { in: 'none', out: 'fade', duration: 0.12 }, word: { in: 'typewriter', out: 'none', duration: 0.2, level: 'char' }, active: { effect: 'none' } } },
  charPop: { name: 'Letter pop', group: 'char', description: 'Each letter pops in turn.', animation: { line: { in: 'fade', out: 'fade', duration: 0.12 }, word: { in: 'pop', out: 'none', duration: 0.2, easing: 'easeOutBack', level: 'char' }, active: { effect: 'none' } } },
  karaoke: { name: 'Karaoke', group: 'highlight', description: 'Colour sweeps across each word.', highlight: { mode: 'karaoke' }, animation: { line: { in: 'fade', out: 'fade', duration: 0.14 }, word: { in: 'none' }, active: { effect: 'none' } } },
  emphasis: { name: 'Emphasis', group: 'highlight', description: 'Active word pulses.', animation: { line: { in: 'fade', out: 'fade', duration: 0.14 }, word: { in: 'none' }, active: { effect: 'pulse', amount: 0.1 } } },
  shake: { name: 'Shake', group: 'highlight', description: 'Subtle shake on the active word.', animation: { line: { in: 'fade', out: 'fade', duration: 0.14 }, word: { in: 'none' }, active: { effect: 'shake', amount: 0.12 } } },
};

export const ANIMATION_PRESET_IDS = Object.keys(ANIMATION_PRESETS);
