export const REF_HEIGHT = 1000;

export function makeViewport(width, height) {
  const scale = height / REF_HEIGHT;
  return {
    width,
    height,
    scale,
    refWidth: width / scale,
    refHeight: REF_HEIGHT,
    aspect: width / height,
  };
}

export function classifyAspect(aspect) {
  if (aspect < 0.8) return 'portrait';
  if (aspect < 1.25) return 'square';
  return 'landscape';
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
