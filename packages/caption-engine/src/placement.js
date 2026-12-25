import { classifyAspect, clamp } from './units.js';

// Insets are fractions of the frame that platform UI usually covers.
export const SAFE_ZONE_PRESETS = {
  none: { label: 'None', insets: { top: 0.02, bottom: 0.02, left: 0.02, right: 0.02 } },
  auto: { label: 'Auto' },
  reels: { label: 'Instagram Reels', insets: { top: 0.14, bottom: 0.22, left: 0.05, right: 0.14 } },
  tiktok: { label: 'TikTok', insets: { top: 0.12, bottom: 0.24, left: 0.05, right: 0.16 } },
  shorts: { label: 'YouTube Shorts', insets: { top: 0.1, bottom: 0.2, left: 0.05, right: 0.14 } },
  youtube: { label: 'YouTube', insets: { top: 0.06, bottom: 0.1, left: 0.05, right: 0.05 } },
  square: { label: 'Square feed', insets: { top: 0.06, bottom: 0.1, left: 0.05, right: 0.05 } },
};

const AUTO_BY_ASPECT = { portrait: 'reels', square: 'square', landscape: 'youtube' };

export function safeZoneFor(name, aspect) {
  const key = !name || name === 'auto' ? AUTO_BY_ASPECT[classifyAspect(aspect)] : name;
  return SAFE_ZONE_PRESETS[key] || SAFE_ZONE_PRESETS.youtube;
}

// Rectangle in caption units that captions should stay inside.
export function safeRect(viewport, name) {
  const { insets } = safeZoneFor(name, viewport.aspect);
  const W = viewport.refWidth, H = viewport.refHeight;
  return {
    x: W * insets.left,
    y: H * insets.top,
    w: W * (1 - insets.left - insets.right),
    h: H * (1 - insets.top - insets.bottom),
  };
}

const PRESET_MARGIN = 0.03;
const FRAME_MARGIN = 0.01;

// Frame bounds a caption box may occupy. A caption placed by hand is only
// ever held inside the frame; the safe zone is advice drawn on screen, not a
// constraint, so it can never silently move a caption the user placed.
function frameBounds(viewport, boxW, boxH) {
  const W = viewport.refWidth, H = viewport.refHeight;
  const mx = W * FRAME_MARGIN, my = H * FRAME_MARGIN;
  return {
    minX: Math.min(mx + boxW / 2, W / 2), maxX: Math.max(W - mx - boxW / 2, W / 2),
    minY: Math.min(my + boxH / 2, H / 2), maxY: Math.max(H - my - boxH / 2, H / 2),
  };
}

// Center point (cu) for a caption box of the given size.
export function anchorFor(position, viewport, boxW, boxH) {
  const W = viewport.refWidth, H = viewport.refHeight;
  const safe = safeRect(viewport, position.safeZone);
  const halfH = boxH / 2;
  const margin = H * PRESET_MARGIN;
  let x = W * 0.5;
  let y;
  switch (position.preset) {
    case 'top': y = safe.y + margin + halfH; break;
    case 'center': y = H * 0.5; break;
    case 'custom':
      x = W * (position.x ?? 0.5);
      y = H * (position.y ?? 0.88);
      break;
    case 'bottom':
    default: y = safe.y + safe.h - margin - halfH; break;
  }
  const f = frameBounds(viewport, boxW, boxH);
  return { x: clamp(x, f.minX, f.maxX), y: clamp(y, f.minY, f.maxY) };
}

// Converts a dragged position (fraction of frame) into a stored custom
// position. Held inside the frame only, so dragging always goes where the
// pointer goes. Used by the editor, not the renderer.
export function clampPositionToFrame(x, y, viewport, boxW = 0, boxH = 0) {
  const W = viewport.refWidth, H = viewport.refHeight;
  const f = frameBounds(viewport, boxW, boxH);
  return { x: clamp(x * W, f.minX, f.maxX) / W, y: clamp(y * H, f.minY, f.maxY) / H };
}
