// Status is always colour, a dot and a word — never colour alone.

export function Pill({ tone = 'info', children, className = '' }) {
  return (
    <span className={`ui-pill ui-pill--${tone} ${className}`}>
      <i aria-hidden />
      {children}
    </span>
  );
}

/**
 * Determinate when `value` (0–100) is given, indeterminate otherwise — for
 * work whose length nobody reports, which should not pretend to a percentage.
 */
export function Progress({ value, label, size = 'md', className = '' }) {
  const determinate = typeof value === 'number' && Number.isFinite(value);
  const pct = determinate ? Math.max(0, Math.min(100, value)) : undefined;
  return (
    <div
      className={`ui-progress ui-progress--${size}${determinate ? '' : ' is-indeterminate'} ${className}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={determinate ? Math.round(pct) : undefined}
    >
      <i style={determinate ? { width: `${pct}%` } : undefined} />
    </div>
  );
}

/** Placeholder shaped like the content it stands in for. */
export function Skeleton({ width = '100%', height = 10, radius, className = '' }) {
  return <span className={`ui-skeleton ${className}`} style={{ width, height, borderRadius: radius }} aria-hidden />;
}
