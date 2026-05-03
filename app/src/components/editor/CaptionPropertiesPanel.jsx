import { useState } from 'react';
import { CAPTION_THEMES, THEME_KEYS } from '../../utils/captionThemes';
import { TEXT_EFFECTS, TEXT_EFFECT_KEYS } from '../../utils/textEffects';

const FONTS = ['Poppins', 'Inter', 'Montserrat', 'Arial', 'Helvetica', 'Georgia', 'Verdana', 'Courier New'];

const FONT_WEIGHTS = [
  { label: 'Light',      value: '300' },
  { label: 'Regular',    value: '400' },
  { label: 'Semi Bold',  value: '600' },
  { label: 'Bold',       value: '700' },
  { label: 'Extra Bold', value: '800' },
];

const TABS = [
  { id: 'text', label: 'Text' },
  { id: 'templates', label: 'Templates' },
  { id: 'transitions', label: 'Transitions' },
];

const Field = ({ label, children }) => (
  <label className="block text-xs text-surface-400">
    {label}
    <div className="mt-1">{children}</div>
  </label>
);

const inputCls =
  'w-full rounded-lg bg-surface-900 border border-surface-700 px-3 py-1.5 text-sm text-white focus:outline-none focus:border-primary-500 transition-colors';

/* ── Inline number input with slider ── */
const SliderWithInput = ({ label, value, onChange, min, max, step = 1, resetValue }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between">
      <span className="text-xs text-surface-400">{label}</span>
      <div className="flex items-center gap-1.5">
        <input
          type="range"
          min={min} max={max} step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-20 accent-primary-500"
          style={{ height: 16 }}
        />
        <input
          type="number"
          min={min} max={max} step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-14 rounded-md bg-surface-900 border border-surface-700 px-1.5 py-1 text-xs text-white text-center focus:outline-none focus:border-primary-500"
        />
        {resetValue !== undefined && (
          <button
            onClick={() => onChange(resetValue)}
            className="text-surface-500 hover:text-surface-300 transition-colors"
            title="Reset"
            style={{ fontSize: 12, lineHeight: 1 }}
          >⟳</button>
        )}
      </div>
    </div>
  </div>
);

/* ── Toggle switch ── */
const Toggle = ({ label, checked, onChange }) => (
  <div className="flex items-center justify-between">
    <span className="text-xs text-surface-400">{label}</span>
    <button
      onClick={() => onChange(!checked)}
      className={`relative w-9 h-5 rounded-full transition-colors ${checked ? 'bg-primary-500' : 'bg-surface-700'}`}
    >
      <span
        className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform"
        style={{ transform: checked ? 'translateX(16px)' : 'translateX(0)' }}
      />
    </button>
  </div>
);

/* ─────────────────────────────────────────────────────────
   TEXT TAB — Premium text controls
───────────────────────────────────────────────────────── */
const TextTab = ({ subtitle, onUpdateSubtitle, onUpdateStyle }) => {
  const st = subtitle.style || {};
  return (
    <div className="space-y-3.5 px-4 py-3">
      {/* Caption Text */}
      <Field label="Caption Text">
        <textarea
          value={subtitle.text}
          onChange={(e) => onUpdateSubtitle(subtitle.id, { text: e.target.value })}
          rows={2}
          className={`${inputCls} resize-none`}
        />
      </Field>

      {/* Timing */}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Start (s)">
          <input
            type="number" step="0.1" min="0"
            value={subtitle.start}
            onChange={(e) => onUpdateSubtitle(subtitle.id, { start: Number(e.target.value) })}
            className={inputCls}
          />
        </Field>
        <Field label="End (s)">
          <input
            type="number" step="0.1" min="0"
            value={subtitle.end}
            onChange={(e) => onUpdateSubtitle(subtitle.id, { end: Number(e.target.value) })}
            className={inputCls}
          />
        </Field>
      </div>

      <div className="h-px bg-surface-700" />

      {/* ── Font & Weight row ── */}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Fonts">
          <select
            value={st.fontFamily || 'Poppins'}
            onChange={(e) => onUpdateStyle(subtitle.id, { fontFamily: e.target.value })}
            className={inputCls}
          >
            {FONTS.map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
        </Field>
        <Field label="Font Face">
          <select
            value={st.fontWeight || '700'}
            onChange={(e) => onUpdateStyle(subtitle.id, { fontWeight: e.target.value })}
            className={inputCls}
          >
            {FONT_WEIGHTS.map((fw) => (
              <option key={fw.value} value={fw.value}>{fw.label}</option>
            ))}
          </select>
        </Field>
      </div>

      {/* Font Size */}
      <SliderWithInput
        label="Font Size"
        value={st.fontSize || 48}
        onChange={(v) => onUpdateStyle(subtitle.id, { fontSize: v })}
        min={16} max={120} step={1}
        resetValue={48}
      />

      {/* Position — X / Y */}
      <div>
        <span className="text-xs text-surface-400 block mb-1.5">Position</span>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-surface-500 font-medium w-3">X</span>
            <input
              type="number" min="0" max="100"
              value={Math.round((st.xPct ?? 0.5) * 100)}
              onChange={(e) => onUpdateStyle(subtitle.id, { xPct: Number(e.target.value) / 100, position: 'custom' })}
              className="flex-1 rounded-md bg-surface-900 border border-surface-700 px-2 py-1 text-xs text-white text-center focus:outline-none focus:border-primary-500"
            />
            <span className="text-[10px] text-surface-500">%</span>
            <button
              onClick={() => onUpdateStyle(subtitle.id, { xPct: 0.5, position: 'custom' })}
              className="text-surface-500 hover:text-surface-300 text-xs"
              title="Reset"
            >⟳</button>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-surface-500 font-medium w-3">Y</span>
            <input
              type="number" min="0" max="100"
              value={Math.round((st.yPct ?? 0.9) * 100)}
              onChange={(e) => onUpdateStyle(subtitle.id, { yPct: Number(e.target.value) / 100, position: 'custom' })}
              className="flex-1 rounded-md bg-surface-900 border border-surface-700 px-2 py-1 text-xs text-white text-center focus:outline-none focus:border-primary-500"
            />
            <span className="text-[10px] text-surface-500">%</span>
            <button
              onClick={() => onUpdateStyle(subtitle.id, { yPct: 0.9, position: 'custom' })}
              className="text-surface-500 hover:text-surface-300 text-xs"
              title="Reset"
            >⟳</button>
          </div>
        </div>
      </div>

      {/* Color */}
      <div className="flex items-center gap-3">
        <span className="text-xs text-surface-400 shrink-0">Color</span>
        <input
          type="color"
          value={st.color || '#ffffff'}
          onChange={(e) => onUpdateStyle(subtitle.id, { color: e.target.value })}
          className="h-7 w-7 rounded-md bg-surface-900 border border-surface-700 p-0.5 cursor-pointer shrink-0"
        />
        <span className="text-xs text-surface-500">#</span>
        <input
          type="text"
          value={(st.color || '#ffffff').replace('#', '')}
          onChange={(e) => {
            const hex = e.target.value.replace(/[^0-9a-fA-F]/g, '').slice(0, 6);
            if (hex.length === 6) onUpdateStyle(subtitle.id, { color: `#${hex}` });
          }}
          className="flex-1 rounded-md bg-surface-900 border border-surface-700 px-2 py-1 text-xs text-white focus:outline-none focus:border-primary-500"
          maxLength={6}
        />
      </div>

      <div className="h-px bg-surface-700" />

      {/* Letter Spacing */}
      <SliderWithInput
        label="Letter Spacing"
        value={st.letterSpacing ?? 0}
        onChange={(v) => onUpdateStyle(subtitle.id, { letterSpacing: v })}
        min={-5} max={10} step={0.5}
        resetValue={0}
      />

      {/* Line Spacing */}
      <SliderWithInput
        label="Line Spacing"
        value={st.lineSpacing ?? 1.35}
        onChange={(v) => onUpdateStyle(subtitle.id, { lineSpacing: v })}
        min={0.8} max={3.0} step={0.05}
        resetValue={1.35}
      />

      <div className="h-px bg-surface-700" />

      {/* Styles toggle row */}
      <div>
        <span className="text-xs text-surface-400 block mb-1.5">Styles</span>
        <div className="flex gap-1.5">
          {[
            { icon: 'B', title: 'Bold', isActive: st.fontWeight === '700' || st.fontWeight === '800',
              onClick: () => onUpdateStyle(subtitle.id, { fontWeight: (st.fontWeight === '700' || st.fontWeight === '800') ? '400' : '700' }) },
            { icon: 'I', title: 'Italic', isActive: st.fontStyle === 'italic', style: { fontStyle: 'italic' },
              onClick: () => onUpdateStyle(subtitle.id, { fontStyle: st.fontStyle === 'italic' ? 'normal' : 'italic' }) },
            { icon: 'U', title: 'Underline', isActive: st.textDecoration === 'underline', style: { textDecoration: 'underline' },
              onClick: () => onUpdateStyle(subtitle.id, { textDecoration: st.textDecoration === 'underline' ? 'none' : 'underline' }) },
            { icon: 'TT', title: 'Uppercase', isActive: st.textTransform === 'uppercase',
              onClick: () => onUpdateStyle(subtitle.id, { textTransform: st.textTransform === 'uppercase' ? 'none' : 'uppercase' }) },
          ].map(({ icon, title, isActive, style, onClick }) => (
            <button
              key={title}
              onClick={onClick}
              title={title}
              className={`flex-1 py-2 rounded-lg text-xs font-semibold border transition-all ${
                isActive
                  ? 'bg-primary-600/20 border-primary-500 text-primary-300'
                  : 'bg-surface-800 border-surface-700 text-surface-400 hover:text-white hover:border-surface-500'
              }`}
              style={style}
            >
              {icon}
            </button>
          ))}
        </div>
      </div>

      {/* Text Alignment */}
      <div>
        <span className="text-xs text-surface-400 block mb-1.5">Text Alignment</span>
        <div className="flex gap-1.5">
          {[
            { icon: '☰', value: 'left',   title: 'Left' },
            { icon: '☰', value: 'center', title: 'Center' },
            { icon: '☰', value: 'right',  title: 'Right' },
          ].map(({ value, title }) => {
            const isActive = (st.textAlign || 'center') === value;
            return (
              <button
                key={value}
                onClick={() => onUpdateStyle(subtitle.id, { textAlign: value })}
                title={title}
                className={`flex-1 py-2 rounded-lg text-xs font-semibold border transition-all flex items-center justify-center gap-1 ${
                  isActive
                    ? 'bg-primary-600/20 border-primary-500 text-primary-300'
                    : 'bg-surface-800 border-surface-700 text-surface-400 hover:text-white hover:border-surface-500'
                }`}
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                  {value === 'left' && (<><line x1="2" y1="3" x2="14" y2="3"/><line x1="2" y1="7" x2="10" y2="7"/><line x1="2" y1="11" x2="12" y2="11"/></>)}
                  {value === 'center' && (<><line x1="2" y1="3" x2="14" y2="3"/><line x1="4" y1="7" x2="12" y2="7"/><line x1="3" y1="11" x2="13" y2="11"/></>)}
                  {value === 'right' && (<><line x1="2" y1="3" x2="14" y2="3"/><line x1="6" y1="7" x2="14" y2="7"/><line x1="4" y1="11" x2="14" y2="11"/></>)}
                </svg>
              </button>
            );
          })}
        </div>
      </div>

      <div className="h-px bg-surface-700" />

      {/* Toggles */}
      <div className="space-y-3">
        <Toggle
          label="Drop Shadow"
          checked={st.dropShadow !== false && st.dropShadow !== undefined ? st.dropShadow : true}
          onChange={(v) => onUpdateStyle(subtitle.id, { dropShadow: v })}
        />
        <Toggle
          label="Text Stroke"
          checked={st.textStroke !== false && st.textStroke !== undefined ? st.textStroke : true}
          onChange={(v) => onUpdateStyle(subtitle.id, { textStroke: v })}
        />
      </div>

      <p className="text-[10px] text-surface-600 leading-relaxed pt-0.5">
        Drag captions in the preview to reposition.
      </p>
    </div>
  );
};


/* ─────────────────────────────────────────────────────────
   TEMPLATES TAB
   Shows caption themes incluing Ali Abdaal
───────────────────────────────────────────────────────── */
const TemplatesTab = ({ subtitle, onUpdateStyle, onRemoveEmphasis }) => {
  const st = subtitle.style || {};
  const activeTheme = st.theme || 'classic';

  return (
    <div className="px-4 py-3 space-y-3">
      <p className="text-[11px] text-surface-500 leading-relaxed">
        Choose a caption style. Each template sets font, size, colour, and layout.
      </p>

      <div className="grid grid-cols-2 gap-2">
        {THEME_KEYS.map((key) => {
          const theme = CAPTION_THEMES[key];
          const isActive = activeTheme === key;

          // Pick a representative font family string for the mini preview
          const previewFont = theme.fontFamily;
          const isAliAbdaal = key === 'aliAbdaal';

          return (
            <button
              key={key}
              onClick={() => {
                onUpdateStyle(subtitle.id, {
                  theme: key,
                  fontSize: theme.fontSize,
                  color: theme.color,
                  stroke: theme.stroke,
                  fontFamily:
                    key === 'classic'     ? 'Poppins'
                    : key === 'viral'     ? 'Anton'
                    : key === 'aliAbdaal' ? 'Inter'
                    : key === 'glowCaption' ? 'Montserrat'
                    : 'Impact',
                });
              }}
              className={`relative rounded-xl border-2 py-4 px-2 flex flex-col items-center gap-2 transition-all ${
                isActive
                  ? 'border-primary-500 bg-primary-600/15'
                  : 'border-surface-700 bg-surface-800 hover:border-surface-500 hover:bg-surface-750'
              }`}
            >
              {/* Mini preview */}
              <div
                className="flex items-center justify-center rounded-lg w-full overflow-hidden"
                style={{
                  background: isAliAbdaal
                    ? 'transparent'
                    : theme.background
                    ? theme.background
                    : 'rgba(0,0,0,0.5)',
                  minHeight: 44,
                  padding: '4px',
                }}
              >
                {isAliAbdaal ? (
                  // Progressive mode preview: spoken=black, active=black bold, unspoken=gray
                  <div style={{
                    background: 'rgba(255,255,255,0.90)',
                    borderRadius: '8px',
                    padding: '6px 10px',
                    display: 'inline-block',
                    boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
                  }}>
                    {/* Spoken word — dark black */}
                    <span style={{ fontFamily: '"Inter", sans-serif', fontSize: '11px', fontWeight: '700', color: '#000000', lineHeight: 1 }}>
                      The{' '}
                    </span>
                    {/* Active word — same dark black + bold (currently being said) */}
                    <span style={{ fontFamily: '"Inter", sans-serif', fontSize: '11px', fontWeight: '700', color: '#000000', lineHeight: 1 }}>
                      quick{' '}
                    </span>
                    {/* Unspoken word — faded gray */}
                    <span style={{ fontFamily: '"Inter", sans-serif', fontSize: '11px', fontWeight: '600', color: '#9ca3af', opacity: 0.6, lineHeight: 1 }}>
                      fox
                    </span>
                  </div>
                ) : key === 'glowCaption' ? (
                  // Glow Caption preview: neon green active word, white inactive, dark BG
                  <div style={{
                    background: 'rgba(0,0,0,0.85)',
                    borderRadius: '8px',
                    padding: '6px 10px',
                    display: 'inline-block',
                    textTransform: 'uppercase',
                    letterSpacing: '1px',
                  }}>
                    <span style={{ fontFamily: '"Montserrat", sans-serif', fontSize: '10px', fontWeight: '900', color: '#FFFFFF', textShadow: '0 0 6px rgba(255,255,255,0.5)', lineHeight: 1 }}>
                      NCR KI{' '}
                    </span>
                    <span style={{ fontFamily: '"Montserrat", sans-serif', fontSize: '10px', fontWeight: '900', color: '#A3FF3F', textShadow: '0 0 8px rgba(163,255,63,0.9), 0 0 16px rgba(163,255,63,0.5)', lineHeight: 1 }}>
                      TARAF
                    </span>
                  </div>
                ) : (
                  <span
                    style={{
                      fontFamily: previewFont,
                      fontSize: '12px',
                      fontWeight: theme.fontWeight || '700',
                      color: theme.color,
                      WebkitTextStroke: `0.5px ${theme.stroke}`,
                      paintOrder: 'stroke fill',
                      textTransform: theme.textTransform || 'none',
                      lineHeight: 1,
                      letterSpacing: theme.letterSpacing || '0px',
                    }}
                  >
                    Hello World
                  </span>
                )}
              </div>

              <span className="text-[10px] font-medium text-surface-300">{theme.label}</span>

              {(isAliAbdaal || key === 'glowCaption') && (
                <span className="absolute top-1.5 right-1.5 text-[8px] bg-primary-600 text-white px-1.5 py-0.5 rounded-full font-semibold tracking-wide uppercase">
                  New
                </span>
              )}

              {isActive && (
                <span className="absolute top-1.5 left-1.5 w-2 h-2 rounded-full bg-primary-500" />
              )}
            </button>
          );
        })}
      </div>

      {activeTheme === 'aliAbdaal' && (
        <div className="mt-1 rounded-lg bg-surface-800 border border-surface-700 p-3">
          <p className="text-[10px] text-surface-400 leading-relaxed">
            <span className="text-primary-400 font-semibold">Ali Abdaal style</span> — white rounded box.
            Words <strong className="text-white">fill in dark</strong> left-to-right as they are spoken.
            Words not yet spoken stay <span style={{ color: '#9ca3af' }}>faded gray</span>.
          </p>
        </div>
      )}

      {activeTheme === 'glowCaption' && (
        <div className="mt-1 rounded-lg border p-3" style={{ background: 'rgba(0,0,0,0.6)', borderColor: 'rgba(163,255,63,0.3)' }}>
          <p className="text-[10px] leading-relaxed" style={{ color: '#a3d98f' }}>
            <span style={{ color: '#A3FF3F', fontWeight: 700 }}>Clipcaptions Glow Effect</span> — neon green active word with layered outer halo + inner core glow.
            Inactive words stay <strong style={{ color: '#FFFFFF' }}>white</strong>.
            Works on any video background — both preview and export are pixel-identical.
          </p>
        </div>
      )}

      {/* ═══ EMPHASIS SECTION (Kalakar-style) ═══════════════════════════════ */}
      {(() => {
        const emphColor = st.emphasizeColor || '#a3ff12';
        const spotColor = st.spotlightColor || '#fbbf24';
        return (
          <div className="rounded-xl overflow-hidden border border-surface-700">
            <div className="px-3 py-2.5 bg-surface-800 border-b border-surface-700">
              <span className="text-xs font-semibold text-white">Emphasis</span>
              <p className="text-[10px] text-surface-500 mt-0.5">Colors used when words are marked via right-click</p>
            </div>
            <div className="bg-surface-800/50 px-3 py-3 space-y-3">
              {/* Emphasize */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-2">
                    <span style={{ width:8, height:8, borderRadius:'50%', background: emphColor, boxShadow:`0 0 6px ${emphColor}`, display:'inline-block', flexShrink:0 }} />
                    <span className="text-xs text-surface-300 font-medium">Emphasize</span>
                  </div>
                  <button onClick={() => onUpdateStyle(subtitle.id, { emphasizeColor: '#a3ff12' })} className="text-surface-500 hover:text-surface-300 text-xs">⟳</button>
                </div>
                <div className="flex items-center gap-2">
                  <input type="color" value={emphColor}
                    onChange={(e) => onUpdateStyle(subtitle.id, { emphasizeColor: e.target.value })}
                    className="h-7 w-7 rounded-md border border-surface-600 p-0.5 cursor-pointer bg-surface-900 flex-shrink-0" />
                  <span className="text-surface-500 text-xs">#</span>
                  <input type="text" value={emphColor.replace('#','').toUpperCase()} maxLength={6}
                    onChange={(e) => { const h=e.target.value.replace(/[^0-9a-fA-F]/g,'').slice(0,6); if(h.length===6) onUpdateStyle(subtitle.id,{emphasizeColor:`#${h}`}); }}
                    className="flex-1 rounded-md bg-surface-900 border border-surface-700 px-2 py-1 text-xs text-white font-mono focus:outline-none focus:border-primary-500" />
                  <span className="text-surface-500 text-xs font-mono">A</span>
                </div>
              </div>
              {/* Spotlight */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-2">
                    <span style={{ width:8, height:8, borderRadius:'50%', background: spotColor, boxShadow:`0 0 6px ${spotColor}`, display:'inline-block', flexShrink:0 }} />
                    <span className="text-xs text-surface-300 font-medium">Spotlight</span>
                  </div>
                  <button onClick={() => onUpdateStyle(subtitle.id, { spotlightColor: '#fbbf24' })} className="text-surface-500 hover:text-surface-300 text-xs">⟳</button>
                </div>
                <div className="flex items-center gap-2">
                  <input type="color" value={spotColor}
                    onChange={(e) => onUpdateStyle(subtitle.id, { spotlightColor: e.target.value })}
                    className="h-7 w-7 rounded-md border border-surface-600 p-0.5 cursor-pointer bg-surface-900 flex-shrink-0" />
                  <span className="text-surface-500 text-xs">#</span>
                  <input type="text" value={spotColor.replace('#','').toUpperCase()} maxLength={6}
                    onChange={(e) => { const h=e.target.value.replace(/[^0-9a-fA-F]/g,'').slice(0,6); if(h.length===6) onUpdateStyle(subtitle.id,{spotlightColor:`#${h}`}); }}
                    className="flex-1 rounded-md bg-surface-900 border border-surface-700 px-2 py-1 text-xs text-white font-mono focus:outline-none focus:border-primary-500" />
                  <span className="text-surface-500 text-xs font-mono">A</span>
                </div>
              </div>
            </div>
            <div className="px-3 pb-3 bg-surface-800/50">
              <button
                onClick={() => typeof onRemoveEmphasis === 'function' && onRemoveEmphasis()}
                style={{ width:'100%', padding:'8px', borderRadius:8, background:'rgba(239,68,68,0.10)', border:'1px solid rgba(239,68,68,0.25)', color:'#f87171', fontSize:12, fontWeight:600, cursor:'pointer', transition:'background 0.15s' }}
                onMouseEnter={e => { e.currentTarget.style.background='rgba(239,68,68,0.22)'; }}
                onMouseLeave={e => { e.currentTarget.style.background='rgba(239,68,68,0.10)'; }}
              >
                Remove Style
              </button>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

/* ─────────────────────────────────────────────────────────
   TRANSITIONS TAB
───────────────────────────────────────────────────────── */
const TransitionsTab = ({ subtitle, onUpdateSubtitle }) => {
  const activeEffect = subtitle.effect || 'fade';

  return (
    <div className="px-4 py-3 space-y-3">
      <p className="text-[11px] text-surface-500 leading-relaxed">
        Controls how each caption animates in when it appears.
      </p>

      <div className="grid grid-cols-2 gap-2">
        {TEXT_EFFECT_KEYS.map((key) => {
          const effect = TEXT_EFFECTS[key];
          const isActive = activeEffect === key;
          const isAliAbdaal = key === 'aliAbdaal';

          return (
            <button
              key={key}
              onClick={() => onUpdateSubtitle(subtitle.id, { effect: key })}
              className={`relative rounded-xl border-2 py-3 px-2 flex flex-col items-center gap-1.5 transition-all ${
                isActive
                  ? 'border-primary-500 bg-primary-600/15'
                  : 'border-surface-700 bg-surface-800 hover:border-surface-500'
              }`}
            >
              {/* Icon / mini animation name */}
              <span className="text-base select-none">
                {key === 'none'           && '✕'}
                {key === 'fade'           && '◌'}
                {key === 'slideUp'        && '↑'}
                {key === 'wordPop'        && '◉'}
                {key === 'highlightSweep' && '✦'}
                {key === 'aliAbdaal'      && '✶'}
              </span>
              <span className={`text-[10px] font-medium text-center leading-tight ${isActive ? 'text-primary-300' : 'text-surface-300'}`}>
                {effect.name}
              </span>

              {isAliAbdaal && (
                <span className="absolute top-1.5 right-1.5 text-[8px] bg-primary-600 text-white px-1 py-0.5 rounded-full font-semibold tracking-wide uppercase leading-none">
                  New
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Short description of selected effect */}
      <div className="rounded-lg bg-surface-800 border border-surface-700 p-3">
        <p className="text-[10px] text-surface-400 leading-relaxed">
          <span className="text-white font-medium">{TEXT_EFFECTS[activeEffect]?.name}</span>
          {' — '}
          {TEXT_EFFECTS[activeEffect]?.description}
        </p>
      </div>
    </div>
  );
};

/* ─────────────────────────────────────────────────────────
   MAIN PANEL
───────────────────────────────────────────────────────── */
const CaptionPropertiesPanel = ({
  subtitle,
  onUpdateSubtitle,
  onUpdateStyle,
  onRemoveEmphasis,
  activeTab,
  onTabChange,
}) => {
  if (!subtitle) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-6 gap-3">
        <div className="w-10 h-10 rounded-full bg-surface-800 flex items-center justify-center text-surface-500 text-lg">
          ✦
        </div>
        <p className="text-sm text-surface-500 text-center leading-relaxed">
          Select a caption to edit its properties.
        </p>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Tab bar — matches the screenshot design */}
      <div className="flex items-center border-b border-surface-700 shrink-0 bg-surface-900">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => onTabChange(tab.id)}
              className={`flex-1 py-3 text-[12px] font-semibold tracking-wide transition-all relative ${
                isActive
                  ? 'text-white'
                  : 'text-surface-500 hover:text-surface-300'
              }`}
            >
              {tab.label}
              {isActive && (
                <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-primary-500" />
              )}
            </button>
          );
        })}
      </div>

      {/* Tab content */}
      <div className="flex-1 overflow-y-auto">
        {activeTab === 'text' && (
          <TextTab
            subtitle={subtitle}
            onUpdateSubtitle={onUpdateSubtitle}
            onUpdateStyle={onUpdateStyle}
          />
        )}
        {activeTab === 'templates' && (
          <TemplatesTab
            subtitle={subtitle}
            onUpdateStyle={onUpdateStyle}
            onRemoveEmphasis={onRemoveEmphasis}
          />
        )}
        {activeTab === 'transitions' && (
          <TransitionsTab
            subtitle={subtitle}
            onUpdateSubtitle={onUpdateSubtitle}
          />
        )}
      </div>
    </div>
  );
};

export default CaptionPropertiesPanel;
