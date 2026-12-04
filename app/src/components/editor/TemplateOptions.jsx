// Controls shown under the selected template. Which controls appear is derived
// from the template's own resolved style, so a template that has no box shows
// no box controls and a new template gets the right controls for free.

import { useMemo, useState } from 'react';
import { resolveStyle, getTemplate, TEMPLATE_OWNED_KEYS, extrusionColor } from '@caption-engine';

const rgbaToHex = (color) => {
  if (!color) return '#000000';
  if (color.startsWith('#')) return color.slice(0, 7);
  const m = color.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
  if (!m) return '#000000';
  return `#${[m[1], m[2], m[3]].map((v) => Math.round(+v).toString(16).padStart(2, '0')).join('')}`;
};

const alphaOf = (color, fallback = 0.92) => {
  const m = String(color || '').match(/rgba\([^)]*,\s*([\d.]+)\s*\)$/);
  return m ? Number(m[1]) : fallback;
};

// Text fields keep a local draft while focused. Fully controlling them from the
// resolved style meant every keystroke that was not yet a valid value snapped
// back to the old one, so the field could not be typed into at all.
const HexField = ({ value, onChange }) => {
  const [draft, setDraft] = useState(null);
  const commit = (raw) => {
    const v = raw.startsWith('#') ? raw : `#${raw}`;
    if (/^#[0-9a-fA-F]{6}$/.test(v)) onChange(v.toLowerCase());
    setDraft(null);
  };
  return (
    <input
      type="text"
      className="tpl-opt-hex"
      maxLength={7}
      value={draft ?? value.toUpperCase()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { commit(e.target.value); e.target.blur(); }
        if (e.key === 'Escape') { setDraft(null); e.target.blur(); }
      }}
    />
  );
};

const NumField = ({ value, onChange, min, max, step }) => {
  const [draft, setDraft] = useState(null);
  const commit = (raw) => {
    const n = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
    setDraft(null);
  };
  return (
    <input
      type="number"
      className="tpl-opt-num"
      min={min} max={max} step={step}
      value={draft ?? (Math.round(value * 100) / 100)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { commit(e.target.value); e.target.blur(); }
        if (e.key === 'Escape') { setDraft(null); e.target.blur(); }
      }}
    />
  );
};

const Swatch = ({ label, value, onChange, onReset, changed }) => (
  <div className="tpl-opt-row">
    <span className="tpl-opt-label">{label}</span>
    <div className="tpl-opt-color">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="tpl-opt-swatch" />
      <HexField value={value} onChange={onChange} />
      <button className={`tpl-opt-reset ${changed ? 'on' : ''}`} onClick={onReset} title="Back to template default">⟳</button>
    </div>
  </div>
);

const Range = ({ label, value, onChange, onReset, min, max, step = 1, changed }) => (
  <div className="tpl-opt-row">
    <span className="tpl-opt-label">{label}</span>
    <div className="tpl-opt-color">
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="tpl-opt-range" />
      <NumField value={value} onChange={onChange} min={min} max={max} step={step} />
      <button className={`tpl-opt-reset ${changed ? 'on' : ''}`} onClick={onReset} title="Back to template default">⟳</button>
    </div>
  </div>
);

const TemplateOptions = ({ captionStyle, onUpdateStyle }) => {
  const style = captionStyle || {};
  const resolved = useMemo(() => resolveStyle(style), [style]);
  const templateId = resolved.template;
  const defaults = useMemo(() => resolveStyle({ template: templateId }), [templateId]);
  const template = getTemplate(templateId);

  const set = (patch) => onUpdateStyle(patch);
  const clear = (...keys) => onUpdateStyle(Object.fromEntries(keys.map((k) => [k, undefined])));

  const hasBox = Boolean(defaults.box);
  const hasStroke = Boolean(defaults.stroke);
  const hasExtrusion = Boolean(defaults.extrusion);
  const hasActiveGlow = defaults.highlight.active.glow > 0;
  const hasNeon = Boolean(defaults.neon);
  const isProgressive = defaults.highlight.mode === 'progressive';
  const hasHighlight = defaults.highlight.mode !== 'none';
  const usesGlow = defaults.emphasis.emphasize.glow >= 0.5;

  const boxPad = resolved.box?.padding ?? { top: 12, left: 24 };

  // Resetting clears everything the template owns, including the font and size
  // set on the Text tab, so there is always a way back to the template's look.
  const ownedKeys = TEMPLATE_OWNED_KEYS.filter((k) => k !== 'theme');
  const isDirty = ownedKeys.some((k) => style[k] !== undefined);

  return (
    <div className="tpl-opts">
      <div className="tpl-opts-head">
        <span>{template.name} options</span>
        {isDirty && (
          <button className="tpl-opts-reset-all" onClick={() => clear(...ownedKeys)}>Reset to template</button>
        )}
      </div>

      <div className="tpl-opts-group">
        <span className="tpl-opts-group-label">Colours</span>
        <Swatch
          label={isProgressive ? 'Spoken' : 'Text'}
          value={rgbaToHex(isProgressive ? resolved.highlight.spoken.color : resolved.color)}
          changed={style[isProgressive ? 'spokenColor' : 'color'] !== undefined}
          onChange={(v) => set(isProgressive ? { spokenColor: v } : { color: v })}
          onReset={() => clear(isProgressive ? 'spokenColor' : 'color')}
        />
        {isProgressive && (
          <Swatch
            label="Upcoming"
            value={rgbaToHex(resolved.highlight.upcoming.color || resolved.color)}
            changed={style.secondaryColor !== undefined}
            onChange={(v) => set({ secondaryColor: v })}
            onReset={() => clear('secondaryColor')}
          />
        )}
        {hasHighlight && !isProgressive && (
          <Swatch
            label="Active word"
            value={rgbaToHex(resolved.highlight.active.color || resolved.color)}
            changed={style.highlightColor !== undefined}
            onChange={(v) => set({ highlightColor: v })}
            onReset={() => clear('highlightColor')}
          />
        )}
        {hasBox && (
          <Swatch
            label="Background"
            value={rgbaToHex(resolved.box.color)}
            changed={style.bgColor !== undefined}
            onChange={(v) => set({ bgColor: v })}
            onReset={() => clear('bgColor')}
          />
        )}
        {hasStroke && (
          <Swatch
            label="Outline"
            value={rgbaToHex(resolved.stroke.color)}
            changed={style.stroke !== undefined}
            onChange={(v) => set({ stroke: v })}
            onReset={() => clear('stroke')}
          />
        )}
      </div>

      {hasBox && (
        <div className="tpl-opts-group">
          <span className="tpl-opts-group-label">Box</span>
          <Range
            label="Vertical" min={0} max={80} value={boxPad.top}
            changed={style.paddingVertical !== undefined}
            onChange={(v) => set({ paddingVertical: v })}
            onReset={() => clear('paddingVertical')}
          />
          <Range
            label="Horizontal" min={0} max={120} value={boxPad.left}
            changed={style.paddingHorizontal !== undefined}
            onChange={(v) => set({ paddingHorizontal: v })}
            onReset={() => clear('paddingHorizontal')}
          />
          <Range
            label="Corners" min={0} max={60} value={resolved.box.radius}
            changed={style.bgRadius !== undefined}
            onChange={(v) => set({ bgRadius: v })}
            onReset={() => clear('bgRadius')}
          />
          <Range
            label="Opacity" min={0} max={1} step={0.02} value={alphaOf(resolved.box.color, alphaOf(defaults.box.color))}
            changed={style.bgOpacity !== undefined}
            onChange={(v) => set({ bgOpacity: v })}
            onReset={() => clear('bgOpacity')}
          />
        </div>
      )}

      {hasStroke && (
        <div className="tpl-opts-group">
          <span className="tpl-opts-group-label">Outline</span>
          <Range
            label="Width" min={0} max={14} step={0.5} value={resolved.stroke.width}
            changed={style.strokeWidth !== undefined}
            onChange={(v) => set({ strokeWidth: v })}
            onReset={() => clear('strokeWidth')}
          />
        </div>
      )}

      {hasExtrusion && (
        <div className="tpl-opts-group">
          <span className="tpl-opts-group-label">Extrusion</span>
          <Range
            label="Depth" min={0} max={30} value={resolved.extrusion?.depth ?? 0}
            changed={style.extrusionDepth !== undefined}
            onChange={(v) => set({ extrusionDepth: v })}
            onReset={() => clear('extrusionDepth')}
          />
          <Range
            label="Angle" min={0} max={360} step={5} value={resolved.extrusion?.angle ?? defaults.extrusion.angle}
            changed={style.extrusionAngle !== undefined}
            onChange={(v) => set({ extrusionAngle: v })}
            onReset={() => clear('extrusionAngle')}
          />
          <Swatch
            label="Side"
            value={rgbaToHex(extrusionColor(resolved, resolved.color))}
            changed={style.extrusionColor !== undefined}
            onChange={(v) => set({ extrusionColor: v })}
            onReset={() => clear('extrusionColor')}
          />
        </div>
      )}

      {hasNeon && (
        <div className="tpl-opts-group">
          <span className="tpl-opts-group-label">Neon</span>
          <Swatch
            label="Tube"
            value={rgbaToHex(resolved.neon?.color ?? defaults.neon.color)}
            changed={style.neonColor !== undefined}
            onChange={(v) => set({ neonColor: v })}
            onReset={() => clear('neonColor')}
          />
        </div>
      )}

      {hasActiveGlow && (
        <div className="tpl-opts-group">
          <span className="tpl-opts-group-label">Active word glow</span>
          <Range
            label="Strength" min={0} max={1.5} step={0.05} value={resolved.highlight.active.glow}
            changed={style.activeGlow !== undefined}
            onChange={(v) => set({ activeGlow: v })}
            onReset={() => clear('activeGlow')}
          />
          <Swatch
            label="Glow"
            value={rgbaToHex(resolved.highlight.active.glowColor)}
            changed={style.activeGlowColor !== undefined}
            onChange={(v) => set({ activeGlowColor: v })}
            onReset={() => clear('activeGlowColor')}
          />
        </div>
      )}

      <div className="tpl-opts-group">
        <span className="tpl-opts-group-label">{usesGlow ? 'Emphasis (glowing)' : 'Emphasis'}</span>
        <Swatch
          label="Emphasize"
          value={rgbaToHex(resolved.emphasis.emphasize.color)}
          changed={style.emphasizeColor !== undefined}
          onChange={(v) => set({ emphasizeColor: v })}
          onReset={() => clear('emphasizeColor')}
        />
        <Swatch
          label="Spotlight"
          value={rgbaToHex(resolved.emphasis.spotlight.color)}
          changed={style.spotlightColor !== undefined}
          onChange={(v) => set({ spotlightColor: v })}
          onReset={() => clear('spotlightColor')}
        />
        <p className="tpl-opts-note">Right-click a word in the caption list to mark it.</p>
      </div>
    </div>
  );
};

export default TemplateOptions;
