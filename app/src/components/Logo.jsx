// ClipCaptions logo. The dark tile holds two lines of caption "words",
// with the word being spoken lit in yellow.

const INK = '#0E1116';
const YELLOW = '#FFD23F';

export function LogoMark({ size = 32, tone = 'dark' }) {
  const dark = tone === 'dark';
  const tile = dark ? INK : YELLOW;
  const active = dark ? YELLOW : INK;
  const second = dark ? '#FFFFFF' : INK;
  const muted = dark ? 'rgba(255,255,255,0.32)' : 'rgba(14,17,22,0.28)';
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <rect x="4" y="4" width="92" height="92" rx="24" fill={tile} />
      {dark && <rect x="4.5" y="4.5" width="91" height="91" rx="23.5" fill="none" stroke="rgba(255,255,255,0.10)" />}
      <rect x="18" y="31" width="40" height="17" rx="8.5" fill={active} />
      <rect x="62" y="31" width="20" height="17" rx="8.5" fill={second} />
      <rect x="18" y="53" width="24" height="17" rx="8.5" fill={muted} />
      <rect x="46" y="53" width="36" height="17" rx="8.5" fill={muted} />
    </svg>
  );
}

export default function Logo({ variant = 'full', on = 'dark', size = 32, className }) {
  const textColor = on === 'dark' ? '#FFFFFF' : INK;
  const tone = on === 'yellow' ? 'yellow' : 'dark';
  return (
    <span
      className={className}
      role="img"
      aria-label="ClipCaptions"
      style={{ display: 'inline-flex', alignItems: 'center', gap: Math.round(size * 0.24), lineHeight: 1 }}
    >
      <LogoMark size={size} tone={tone} />
      {variant === 'full' && (
        <span
          aria-hidden="true"
          style={{
            fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
            fontWeight: 800,
            fontSize: Math.round(size * 0.69),
            letterSpacing: '-0.035em',
            color: textColor,
            whiteSpace: 'nowrap',
          }}
        >
          ClipCaptions
        </span>
      )}
    </span>
  );
}
