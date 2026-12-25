import { BASE_STYLE, getTemplate } from './templates.js';
import { ANIMATION_PRESETS } from './animation.js';

// What an extrusion uses for anything its template or overrides leave unset.
const EXTRUSION_DEFAULTS = { angle: 90, color: null };
// Neon: how many glow passes and how far each spreads (blur per pass as a
// fraction of the font size).
const NEON_DEFAULTS = { layers: 3, spread: 0.12 };
// Motion trail: how far apart the ghosts sit (as a fraction of the word's
// current slide offset) and how strong the nearest one is.
const TRAIL_DEFAULTS = { spacing: 0.4, alpha: 0.5 };

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

export function deepMerge(base, patch) {
  if (!isObj(patch)) return patch === undefined ? base : patch;
  const out = isObj(base) ? { ...base } : {};
  for (const key of Object.keys(patch)) {
    const val = patch[key];
    out[key] = isObj(val) && isObj(out[key]) ? deepMerge(out[key], val) : val;
  }
  return out;
}

const hexToRgba = (hex, alpha) => {
  const h = String(hex || '').replace('#', '');
  if (h.length !== 6 && h.length !== 3) return hex;
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const r = parseInt(full.slice(0, 2), 16), g = parseInt(full.slice(2, 4), 16), b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
};

// Flat override keys are what the editor stores in `captionStyle` and what
// older `captionsJson` entries carry per caption. This is the only place that
// knows how they map onto the nested style tree.
export function overridesToPatch(o) {
  if (!o) return {};
  const p = { font: {}, layout: {}, position: {}, highlight: { active: {}, spoken: {}, upcoming: {} }, emphasis: { emphasize: {}, spotlight: {} }, animation: {} };

  if (o.fontFamily) p.font.family = o.fontFamily;
  if (o.fontSize !== undefined) p.font.size = Number(o.fontSize);
  if (o.fontWeight !== undefined) p.font.weight = Number(o.fontWeight);
  if (o.fontStyle) p.font.italic = o.fontStyle === 'italic';
  if (o.letterSpacing !== undefined) p.font.letterSpacing = Number(o.letterSpacing);
  if (o.lineSpacing !== undefined) p.font.lineHeight = Number(o.lineSpacing);
  if (o.textTransform) p.font.transform = o.textTransform;
  if (o.textDecoration) p.font.underline = o.textDecoration === 'underline';
  if (o.textAlign) p.font.align = o.textAlign;

  if (o.color) p.color = o.color;
  if (o.highlightColor) p.highlight.active.color = o.highlightColor;
  if (o.neonColor) p.neon = { color: o.neonColor };
  if (o.gradientTop || o.gradientBottom) {
    p.gradient = {};
    if (o.gradientTop) p.gradient.top = o.gradientTop;
    if (o.gradientBottom) p.gradient.bottom = o.gradientBottom;
  }
  if (o.activeGlow !== undefined) p.highlight.active.glow = Number(o.activeGlow);
  if (o.activeGlowColor) p.highlight.active.glowColor = o.activeGlowColor;
  if (o.secondaryColor) p.highlight.upcoming.color = o.secondaryColor;
  // Progressive templates name their own colour for words already spoken.
  if (o.spokenColor) { p.highlight.spoken.color = o.spokenColor; p.highlight.active.color = o.spokenColor; }

  if (o.textStroke === false) p.stroke = null;
  if (o.textStroke === true) p.stroke = { color: o.stroke || '#000000', width: 3 };
  if (o.stroke && typeof o.stroke === 'string' && o.textStroke !== false) p.stroke = { color: o.stroke, width: o.strokeWidth ?? 3 };
  if (o.strokeWidth !== undefined && p.stroke) p.stroke.width = Number(o.strokeWidth);

  if (o.dropShadow === false) p.shadow = null;
  if (o.dropShadow === true) p.shadow = { color: 'rgba(0,0,0,0.85)', blur: 8, x: 0, y: 3 };

  if (o.extrusionDepth !== undefined || o.extrusionAngle !== undefined || o.extrusionColor) {
    p.extrusion = {};
    if (o.extrusionDepth !== undefined) p.extrusion.depth = Number(o.extrusionDepth);
    if (o.extrusionAngle !== undefined) p.extrusion.angle = Number(o.extrusionAngle);
    if (o.extrusionColor) p.extrusion.color = o.extrusionColor;
  }

  // Box keys are independent so changing only the padding or the radius keeps
  // the template's own colour, and vice versa.
  if (o.bgColor) p.box = { color: hexToRgba(o.bgColor, o.bgOpacity ?? 0.92) };
  if (o.bgOpacity !== undefined && !o.bgColor) p.box = deepMerge(p.box || {}, { opacity: Number(o.bgOpacity) });
  if (o.bgRadius !== undefined) p.box = deepMerge(p.box || {}, { radius: Number(o.bgRadius) });
  if (o.paddingVertical !== undefined) p.box = deepMerge(p.box || {}, { padding: { top: Number(o.paddingVertical), bottom: Number(o.paddingVertical) } });
  if (o.paddingHorizontal !== undefined) p.box = deepMerge(p.box || {}, { padding: { left: Number(o.paddingHorizontal), right: Number(o.paddingHorizontal) } });
  if (o.box === null) p.box = null;

  if (o.position && o.position !== 'custom') p.position.preset = o.position;
  if (o.position === 'custom' || o.xPct !== undefined || o.yPct !== undefined) p.position.preset = 'custom';
  if (o.xPct !== undefined) p.position.x = Number(o.xPct);
  if (o.yPct !== undefined) p.position.y = Number(o.yPct);
  if (o.safeZone) p.position.safeZone = o.safeZone;

  if (o.highlightMode) p.highlight.mode = o.highlightMode;
  if (o.maxLines !== undefined) p.layout.maxLines = Number(o.maxLines);
  if (o.wordsPerLine !== undefined) p.layout.wordsPerLine = Number(o.wordsPerLine);
  if (o.maxWidth !== undefined) p.layout.maxWidth = Number(o.maxWidth);

  if (o.emphasizeColor) p.emphasis.emphasize.color = o.emphasizeColor;
  if (o.spotlightColor) p.emphasis.spotlight.color = o.spotlightColor;

  if (o.animation && ANIMATION_PRESETS[o.animation]) {
    const preset = ANIMATION_PRESETS[o.animation];
    if (preset.animation) p.animation = deepMerge(p.animation, preset.animation);
    if (preset.highlight) p.highlight = deepMerge(p.highlight, preset.highlight);
  }
  if (o.motionTrail !== undefined) p.animation = deepMerge(p.animation, { word: { trail: { ghosts: Number(o.motionTrail) } } });
  if (o.animationDuration !== undefined) {
    p.animation = deepMerge(p.animation, { line: { duration: Number(o.animationDuration) }, word: { duration: Number(o.animationDuration) } });
  }
  return p;
}

// Override keys a template controls. Anything not listed here (placement,
// alignment, safe zone) is the user's own choice and survives a template
// change. One list, used both when switching template and when resetting back
// to it, so the two can never disagree.
export const TEMPLATE_OWNED_KEYS = [
  'theme',
  'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineSpacing',
  'textTransform', 'textDecoration',
  'color', 'spokenColor', 'highlightColor', 'secondaryColor', 'highlightMode',
  'stroke', 'strokeWidth', 'textStroke', 'dropShadow',
  'extrusionDepth', 'extrusionAngle', 'extrusionColor',
  'activeGlow', 'activeGlowColor',
  'neonColor', 'gradientTop', 'gradientBottom', 'motionTrail',
  'bgColor', 'bgOpacity', 'bgRadius', 'paddingVertical', 'paddingHorizontal', 'box',
  'maxLines', 'wordsPerLine', 'maxWidth',
  'emphasizeColor', 'spotlightColor',
  'animation', 'animationDuration',
];

/** Drops every template-owned override, keeping the template id and the user's own choices. */
export function clearTemplateOverrides(style) {
  const out = { ...(style || {}) };
  for (const key of TEMPLATE_OWNED_KEYS) delete out[key];
  if (style?.template) out.template = style.template;
  return out;
}

/**
 * Repairs a style saved before template switching cleared the old template's
 * look. Such a style still names the theme it came from, so when that theme
 * disagrees with the current template the overrides belong to the old one and
 * are dropped.
 */
export function repairLegacyStyle(style) {
  if (!style?.theme || !style.template || style.theme === style.template) return style;
  return clearTemplateOverrides(style);
}

const resolvedCache = new WeakMap();

// resolveStyle(global) or resolveStyle(global, perCaptionOverride).
// `global` is the flat override object stored on the project. Results are
// memoised by object identity so the renderer can use them as cache keys.
export function resolveStyle(global, captionOverride) {
  const g = global || {};
  let inner = resolvedCache.get(g);
  if (!inner) { inner = new Map(); resolvedCache.set(g, inner); }
  const key = captionOverride || null;
  let byOverride = inner.get(key);
  if (byOverride) return byOverride;

  const templateId = captionOverride?.template || captionOverride?.theme || g.template || g.theme || 'classic';
  const template = getTemplate(templateId);
  let style = deepMerge(BASE_STYLE, { ...template, template: template.id });
  style = deepMerge(style, overridesToPatch(g));
  if (captionOverride) style = deepMerge(style, overridesToPatch(captionOverride));
  if (style.box && style.box.opacity !== undefined && template.box?.color) {
    style.box.color = template.box.color.replace(/[\d.]+\)$/, `${style.box.opacity})`);
  }
  if (style.box && !style.box.color) style.box = null;
  // Ghosts make a motion trail; zero ghosts is off.
  const trail = style.animation.word.trail;
  style.animation = { ...style.animation, word: { ...style.animation.word, trail: trail?.ghosts > 0 ? { ...TRAIL_DEFAULTS, ...trail } : null } };
  // A colour makes neon; a gradient needs a colour at either end.
  style.neon = style.neon?.color ? { ...NEON_DEFAULTS, ...style.neon } : null;
  style.gradient = style.gradient?.top || style.gradient?.bottom
    ? { top: style.gradient.top || style.color, bottom: style.gradient.bottom || style.color }
    : null;
  // An active glow with no colour of its own glows in the active colour.
  const active = style.highlight.active;
  if (active.glow > 0 && !active.glowColor) {
    style.highlight = { ...style.highlight, active: { ...active, glowColor: active.color || style.color } };
  }
  // Turning the drop shadow back on restores a template's own shadow list (a
  // ledge under a soft shadow) instead of swapping it for the generic shadow.
  // Single-shadow templates keep today's behaviour so saved projects export
  // as they did.
  const dropShadowOn = (captionOverride?.dropShadow ?? g.dropShadow) === true;
  if (dropShadowOn && Array.isArray(template.shadow)) style.shadow = template.shadow;
  // A depth makes an extrusion; anything else set without one stays off.
  style.extrusion = style.extrusion?.depth > 0 ? { ...EXTRUSION_DEFAULTS, ...style.extrusion } : null;
  style.templateName = template.name;
  Object.freeze(style);
  inner.set(key, style);
  return style;
}

const GROUPING_KEYS = ['maxWords', 'minWords', 'maxChars', 'maxDuration', 'maxLines', 'maxCharsPerLine'];

/**
 * The groupWords() options a project's template asks for. Only the template
 * decides grouping, so user overrides on the style never change it. Returns {}
 * for templates without their own rules, which means GROUPING_DEFAULTS.
 */
export function groupingFor(captionStyle) {
  const grouping = resolveStyle(captionStyle || {}).grouping || {};
  const out = {};
  for (const key of GROUPING_KEYS) {
    const value = Number(grouping[key]);
    if (Number.isFinite(value) && value > 0) out[key] = value;
  }
  // false: no one-word captions when a split plan is used (captionsFromPlan)
  if (grouping.singleWords === false) out.singleWords = false;
  return out;
}

/** True when two styles group words the same way, so switching between them needs no regroup. */
export function sameGrouping(a, b) {
  const ga = groupingFor(a), gb = groupingFor(b);
  return [...GROUPING_KEYS, 'singleWords'].every((key) => ga[key] === gb[key]);
}

export function exitTail(style) {
  const line = style.animation.line;
  return line.out && line.out !== 'none' ? (line.outDuration ?? line.duration) : 0;
}
