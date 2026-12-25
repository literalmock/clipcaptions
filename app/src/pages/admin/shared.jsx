// Shared admin components: a usage meter, pagination and the daily bar chart.

import { useState } from 'react';

/** used / limit bar; tone turns warn at 80% and bad at 100%. */
export function Meter({ value, max, label }) {
  if (max == null || max <= 0) return <span className="ad-muted">{label ?? 'Unmetered'}</span>;
  const pct = Math.min(1, (value || 0) / max);
  const tone = pct >= 1 ? 'bad' : pct >= 0.8 ? 'warn' : 'ok';
  return (
    <span className="ad-meter" title={`${Math.round(pct * 100)}%`}>
      <span className="ad-meter-track"><i className={`is-${tone}`} style={{ width: `${pct * 100}%` }} /></span>
      {label && <span className="ad-meter-label">{label}</span>}
    </span>
  );
}

export function Pager({ page, pages, total, onPage }) {
  if (pages <= 1) return <p className="ad-muted ad-pager">{total} total</p>;
  return (
    <div className="ad-pager">
      <span className="ad-muted">{total} total · page {page} of {pages}</span>
      <button type="button" className="ad-btn" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <button type="button" className="ad-btn" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  );
}

/**
 * Daily bars for one measure. One series, one ink (no legend: the title names it),
 * thin bars with a 2px gap, a hover/focus tooltip, and the numbers as a table.
 */
export function DailyBars({ title, rows, field, unit = '' }) {
  const [hover, setHover] = useState(null);
  const values = rows.map((r) => r[field] || 0);
  const max = Math.max(1, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  const W = 100 / rows.length;
  const label = (r) => new Date(`${r.day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const shown = hover != null ? rows[hover] : null;

  return (
    <figure className="ad-chart">
      <figcaption>
        <span>{title}</span>
        <b>{Math.round(total * 10) / 10}{unit}</b>
      </figcaption>
      <div className="ad-chart-plot" onMouseLeave={() => setHover(null)}>
        <span className="ad-chart-max" aria-hidden>{max}{unit}</span>
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label={`${title}, ${rows.length} days, total ${total}${unit}`}>
          <line x1="0" y1="40" x2="100" y2="40" className="ad-chart-base" />
          {rows.map((r, i) => {
            const v = r[field] || 0;
            const h = v ? Math.max(1.2, (v / max) * 38) : 0;
            return (
              <g key={r.day}>
                <rect
                  x={i * W} y="0" width={W} height="40" fill="transparent"
                  onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                  tabIndex={0} aria-label={`${label(r)}: ${v}${unit}`}
                />
                {h > 0 && (
                  <rect
                    x={i * W + W * 0.18} y={40 - h} width={W * 0.64} height={h} rx="0.6"
                    className={`ad-chart-bar${hover === i ? ' is-hover' : ''}`} pointerEvents="none"
                  />
                )}
              </g>
            );
          })}
        </svg>
        {shown && (
          <span className="ad-chart-tip" style={{ left: `${(hover + 0.5) * W}%` }}>
            <b>{shown[field] || 0}{unit}</b> {label(shown)}
          </span>
        )}
      </div>
      <div className="ad-chart-axis" aria-hidden><span>{label(rows[0])}</span><span>{label(rows[rows.length - 1])}</span></div>
      <details className="ad-chart-table">
        <summary>Show numbers</summary>
        <table>
          <tbody>
            {rows.filter((r) => r[field]).map((r) => <tr key={r.day}><td>{label(r)}</td><td>{r[field]}{unit}</td></tr>)}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
