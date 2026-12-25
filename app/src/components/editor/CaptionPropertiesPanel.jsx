import { useMemo, useState } from 'react';
import { RotateCcw, Sparkles, Flame } from 'lucide-react';
import { TEMPLATES, TEMPLATE_IDS, ANIMATION_PRESETS, FONT_FAMILIES, SAFE_ZONE_PRESETS, resolveStyle } from '@caption-engine';
import TemplatePreview from './TemplatePreview';
import TemplateOptions from './TemplateOptions';
import './templatePicker.css';

// Templates first: most people pick a look, then adjust it.
const TABS = [
  { id: 'templates', label: 'Templates' },
  { id: 'style', label: 'Style' },
  { id: 'layout', label: 'Layout' },
  { id: 'motion', label: 'Motion' },
];

const FONT_WEIGHTS = [
  { label: 'Light', value: 300 },
  { label: 'Regular', value: 400 },
  { label: 'Medium', value: 500 },
  { label: 'Semi Bold', value: 600 },
  { label: 'Bold', value: 700 },
  { label: 'Extra Bold', value: 800 },
  { label: 'Black', value: 900 },
];

const POSITIONS = [
  { id: 'top', label: 'Top' },
  { id: 'center', label: 'Middle' },
  { id: 'bottom', label: 'Bottom' },
];

const ANIMATION_GROUPS = [
  { id: 'line', label: 'Line' },
  { id: 'word', label: 'Word' },
  { id: 'char', label: 'Character' },
  { id: 'highlight', label: 'Highlight' },
];

const Row = ({ label, children, hint }) => (
  <div className="prop-row">
    <div className="prop-row-head">
      <span className="prop-label">{label}</span>
      {hint && <span className="prop-hint">{hint}</span>}
    </div>
    {children}
  </div>
);

const Slider = ({ label, value, onChange, min, max, step = 1, suffix = '', resetValue }) => (
  <div className="prop-row">
    <div className="prop-row-head">
      <span className="prop-label">{label}</span>
      <div className="prop-value-group">
        <input
          type="number" min={min} max={max} step={step} value={Number(value.toFixed ? value.toFixed(2) : value)}
          onChange={(e) => onChange(Number(e.target.value))}
          className="prop-number"
        />
        {suffix && <span className="prop-suffix">{suffix}</span>}
        {resetValue !== undefined && (
          <button className="prop-reset" onClick={() => onChange(resetValue)} title={`Reset to ${resetValue}${suffix}`} aria-label={`Reset ${label}`}><RotateCcw size={12} /></button>
        )}
      </div>
    </div>
    <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="prop-range" />
  </div>
);

const Toggle = ({ label, checked, onChange }) => (
  <button className={`prop-toggle ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)} role="switch" aria-checked={checked}>
    <span className="prop-label">{label}</span>
    <span className="prop-toggle-track"><span className="prop-toggle-thumb" /></span>
  </button>
);

const ColorField = ({ label, value, onChange, fallback = '#ffffff' }) => {
  const hex = (value || fallback).toString();
  return (
    <div className="prop-color">
      <span className="prop-label">{label}</span>
      <input type="color" value={hex.startsWith('#') ? hex.slice(0, 7) : fallback} onChange={(e) => onChange(e.target.value)} className="prop-swatch" />
      <input
        type="text" maxLength={7} value={hex}
        onChange={(e) => {
          const v = e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`;
          if (/^#[0-9a-fA-F]{6}$/.test(v)) onChange(v);
        }}
        className="prop-hex"
      />
    </div>
  );
};

const SegmentedControl = ({ options, value, onChange, ariaLabel }) => (
  <div className="prop-segmented" role="group" aria-label={ariaLabel}>
    {options.map((o) => (
      <button key={o.id} className={value === o.id ? 'active' : ''} onClick={() => onChange(o.id)} title={o.title || o.label}>
        {o.icon || o.label}
      </button>
    ))}
  </div>
);

/* ── Style: type, colour, outline ──────────────────────────────────────── */
const StyleTab = ({ resolved, set }) => (
  <div className="prop-body">
    <div className="prop-grid-2">
      <Row label="Font">
        <select className="prop-select" value={resolved.font.family} onChange={(e) => set({ fontFamily: e.target.value })}>
          {FONT_FAMILIES.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
      </Row>
      <Row label="Weight">
        <select className="prop-select" value={resolved.font.weight} onChange={(e) => set({ fontWeight: Number(e.target.value) })}>
          {FONT_WEIGHTS.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}
        </select>
      </Row>
    </div>

    <Slider label="Size" value={resolved.font.size} onChange={(v) => set({ fontSize: v })} min={16} max={160} step={1} resetValue={TEMPLATES[resolved.template]?.font?.size ?? 48} />

    <Row label="Emphasis">
      <div className="prop-btn-row">
        {[
          { key: 'bold', label: 'B', name: 'Bold', active: resolved.font.weight >= 700, onClick: () => set({ fontWeight: resolved.font.weight >= 700 ? 400 : 700 }), style: { fontWeight: 800 } },
          { key: 'italic', label: 'I', name: 'Italic', active: resolved.font.italic, onClick: () => set({ fontStyle: resolved.font.italic ? 'normal' : 'italic' }), style: { fontStyle: 'italic' } },
          { key: 'underline', label: 'U', name: 'Underline', active: resolved.font.underline, onClick: () => set({ textDecoration: resolved.font.underline ? 'none' : 'underline' }), style: { textDecoration: 'underline' } },
          { key: 'caps', label: 'AA', name: 'All caps', active: resolved.font.transform === 'uppercase', onClick: () => set({ textTransform: resolved.font.transform === 'uppercase' ? 'none' : 'uppercase' }) },
        ].map((b) => (
          <button key={b.key} className={`prop-icon-btn ${b.active ? 'active' : ''}`} onClick={b.onClick} style={b.style} title={b.name} aria-label={b.name} aria-pressed={b.active}>{b.label}</button>
        ))}
      </div>
    </Row>

    <div className="prop-divider" />

    <ColorField label="Text" value={resolved.color} onChange={(v) => set({ color: v })} />
    <ColorField label="Highlight" value={resolved.highlight.active.color || resolved.color} onChange={(v) => set({ highlightColor: v })} fallback="#ffe600" />

    <div className="prop-divider" />

    <div className="prop-toggles">
      <Toggle label="Drop shadow" checked={Boolean(resolved.shadow)} onChange={(v) => set({ dropShadow: v })} />
      <Toggle label="Outline" checked={Boolean(resolved.stroke)} onChange={(v) => set({ textStroke: v })} />
    </div>
    {resolved.stroke && (
      <Slider label="Outline width" value={resolved.stroke.width} onChange={(v) => set({ strokeWidth: v })} min={0.5} max={12} step={0.5} resetValue={3} />
    )}

    <Slider label="Letter spacing" value={resolved.font.letterSpacing} onChange={(v) => set({ letterSpacing: v })} min={-4} max={16} step={0.5} resetValue={0} />
  </div>
);

/* ── Layout: where captions sit and how they wrap ──────────────────────── */
const LayoutTab = ({ resolved, set }) => (
  <div className="prop-body">
    <Row label="Position">
      <SegmentedControl ariaLabel="Position" value={resolved.position.preset} onChange={(v) => set({ position: v })} options={POSITIONS} />
    </Row>

    <Row label="Safe zone" hint="Keeps captions clear of platform buttons">
      <select className="prop-select" value={resolved.position.safeZone} onChange={(e) => set({ safeZone: e.target.value })}>
        {Object.entries(SAFE_ZONE_PRESETS).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}
      </select>
    </Row>

    <Row label="Alignment">
      <SegmentedControl
        ariaLabel="Text alignment"
        value={resolved.font.align}
        onChange={(v) => set({ textAlign: v })}
        options={[{ id: 'left', label: 'Left' }, { id: 'center', label: 'Center' }, { id: 'right', label: 'Right' }]}
      />
    </Row>

    <div className="prop-divider" />

    <Slider label="Max width" value={Math.round(resolved.layout.maxWidth * 100)} onChange={(v) => set({ maxWidth: v / 100 })} min={15} max={100} step={1} suffix="%" resetValue={86} />
    <Slider label="Max lines" value={resolved.layout.maxLines} onChange={(v) => set({ maxLines: v })} min={1} max={4} step={1} resetValue={2} />
    <Slider label="Line height" value={resolved.font.lineHeight} onChange={(v) => set({ lineSpacing: v })} min={0.85} max={2.2} step={0.05} resetValue={1.3} />

    <p className="prop-note">Drag the captions on the video to place them anywhere. Pull a corner to resize, or a side to change how wide they run.</p>
  </div>
);

/* ── Templates ─────────────────────────────────────────────────────────── */
// One style object per template for the whole session, so a card's preview
// isn't restarted every time the panel re-renders.
const TEMPLATE_STYLES = Object.fromEntries(TEMPLATE_IDS.map((id) => [id, { template: id }]));

// Pro first, then creator styles (the 'popular' tier), then the plain classic
// ones. Iman Gadzhi leads every list it is in and Ali Abdaal sits in the
// middle of it. The filter narrows the grid to one tier.
const TIER_ORDER = { premium: 0, popular: 1, classic: 2 };
const LEAD = 'imanGadzhi';
const MIDDLE = 'aliAbdaal';
function arrange(ids) {
  const rest = ids.filter((id) => id !== LEAD && id !== MIDDLE);
  const out = ids.includes(LEAD) ? [LEAD, ...rest] : rest;
  if (ids.includes(MIDDLE)) out.splice(Math.floor(out.length / 2), 0, MIDDLE);
  return out;
}
const BY_TIER = [...TEMPLATE_IDS].sort((a, b) => TIER_ORDER[TEMPLATES[a].tier] - TIER_ORDER[TEMPLATES[b].tier]);
const LISTS = {
  all: arrange(BY_TIER),
  ...Object.fromEntries(Object.keys(TIER_ORDER).map((tier) => [tier, arrange(BY_TIER.filter((id) => TEMPLATES[id].tier === tier))])),
};
const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'premium', label: 'Pro', icon: <Sparkles size={12} strokeWidth={2.2} /> },
  { id: 'popular', label: 'Creators', icon: <Flame size={12} strokeWidth={2.2} /> },
  { id: 'classic', label: 'Classic' },
];
const TIER_MARKS = {
  premium: { label: 'Pro template', Icon: Sparkles },
  popular: { label: 'Creator template', Icon: Flame },
};
const TILE_PREVIEW_H = 84;

const TemplateTile = ({ id, active, set }) => {
  const tpl = TEMPLATES[id];
  const mark = TIER_MARKS[tpl.tier];
  return (
    <button
      className={`tpl-tile ${active ? 'active' : ''}`}
      onClick={() => { if (!active) set({ template: id }); }}
      aria-pressed={active}
    >
      <div className="tpl-tile-stage">
        <TemplatePreview style={TEMPLATE_STYLES[id]} height={TILE_PREVIEW_H} />
        {mark && <span className={`tpl-tile-tier ${tpl.tier}`} title={mark.label} aria-label={mark.label}><mark.Icon size={12} strokeWidth={2.2} /></span>}
      </div>
      <span className="tpl-tile-name">{tpl.name}</span>
    </button>
  );
};

const TemplatesTab = ({ resolved, set }) => {
  const [filter, setFilter] = useState('all');
  const ids = LISTS[filter];
  return (
    <div className="tpl-browser">
      <div className="tpl-filter" role="group" aria-label="Show templates">
        {FILTERS.map((f) => (
          <button key={f.id} className={filter === f.id ? 'active' : ''} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
            {f.icon}{f.label}
          </button>
        ))}
      </div>
      <div className="tpl-tiles">
        {ids.map((id) => <TemplateTile key={id} id={id} active={resolved.template === id} set={set} />)}
      </div>
    </div>
  );
};

/* ── Animations ────────────────────────────────────────────────────────── */
const MotionTab = ({ style, resolved, set }) => {
  const current = style.animation || 'none';
  return (
    <div className="prop-body">
      <p className="prop-note top">Animations run off real word timestamps, so preview and export match.</p>

      {ANIMATION_GROUPS.map((group) => {
        const items = Object.entries(ANIMATION_PRESETS).filter(([, p]) => p.group === group.id);
        if (!items.length) return null;
        return (
          <div key={group.id} className="anim-group">
            <span className="anim-group-label">{group.label}</span>
            <div className="anim-grid">
              {items.map(([id, preset]) => (
                <button
                  key={id}
                  className={`anim-card ${current === id ? 'active' : ''}`}
                  onClick={() => set({ animation: id })}
                  title={preset.description}
                >
                  <span className="anim-name">{preset.name}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}

      <div className="prop-divider" />
      <Slider
        label="Duration"
        value={resolved.animation.line.duration}
        onChange={(v) => set({ animationDuration: v })}
        min={0.06} max={0.8} step={0.02} suffix="s" resetValue={0.16}
      />
      <p className="prop-note">{ANIMATION_PRESETS[current]?.description || 'Captions cut in and out.'}</p>
    </div>
  );
};

/* ── Panel ─────────────────────────────────────────────────────────────── */
const CaptionPropertiesPanel = ({ captionStyle, onUpdateStyle, activeTab, onTabChange }) => {
  const style = captionStyle || {};
  const resolved = useMemo(() => resolveStyle(style), [style]);
  const set = (patch) => onUpdateStyle(patch);

  return (
    <div className="props-root">
      <div className="props-tabs" role="tablist" aria-label="Caption settings">
        {TABS.map((tab) => (
          <button key={tab.id} role="tab" aria-selected={activeTab === tab.id} className={activeTab === tab.id ? 'active' : ''} onClick={() => onTabChange(tab.id)}>
            {tab.label}
          </button>
        ))}
      </div>

      <div className="props-scroll">
        {activeTab === 'templates' && <TemplatesTab resolved={resolved} set={set} />}
        {activeTab === 'style' && <StyleTab resolved={resolved} set={set} />}
        {activeTab === 'layout' && <LayoutTab resolved={resolved} set={set} />}
        {activeTab === 'motion' && <MotionTab style={style} resolved={resolved} set={set} />}
      </div>
      {/* The chosen template's own settings stay pinned under the grid. */}
      {activeTab === 'templates' && <TemplateOptions captionStyle={style} onUpdateStyle={set} />}
    </div>
  );
};

export default CaptionPropertiesPanel;
