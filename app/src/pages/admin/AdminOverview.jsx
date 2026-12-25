import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Pill } from '../../components/ui/Status';
import { useAdminData } from './useAdminData';
import { DailyBars, Meter } from './shared';
import { fmtSec, fmtAgo } from './format';

const RANGES = [7, 30, 90];
const PLAN_ORDER = ['free', 'editor', 'creator', 'beta', 'founder', 'vip'];

export default function AdminOverview() {
  const [days, setDays] = useState(30);
  const { data, loading, error, reload } = useAdminData(`/api/admin/overview?days=${days}`);

  if (error) return <p className="ad-error">{error} <button type="button" className="ad-btn" onClick={reload}>Retry</button></p>;
  if (!data) return <p className="ad-muted">{loading ? 'Loading…' : ''}</p>;

  const { totals, series, nearLimit, recentFailures } = data;
  const plans = Object.entries(totals.byPlan).sort(([a], [b]) => PLAN_ORDER.indexOf(a) - PLAN_ORDER.indexOf(b));

  return (
    <div className="ad-stack">
      <section className="ad-tiles" aria-label="Totals">
        <Tile label="Accounts" value={totals.users} sub={`${totals.newThisWeek} new this week`} to="/admin/users" />
        <Tile label="Active today" value={totals.activeToday} sub={`${totals.active} active, ${totals.suspended} suspended`} />
        <Tile label="New feedback" value={totals.newFeedback} sub="waiting to be read" to="/admin/feedback?status=new" />
        <div className="ad-tile">
          <span className="ad-tile-label">By plan</span>
          <ul className="ad-plans">
            {plans.map(([plan, n]) => (
              <li key={plan}><Link to={`/admin/users?plan=${plan}`}>{plan}</Link><b>{n}</b></li>
            ))}
          </ul>
        </div>
      </section>

      <section className="ad-card">
        <div className="ad-card-head">
          <h2>Daily activity</h2>
          <div className="ad-seg" role="group" aria-label="Range">
            {RANGES.map((r) => (
              <button key={r} type="button" aria-pressed={days === r} onClick={() => setDays(r)}>{r} days</button>
            ))}
          </div>
        </div>
        <div className="ad-charts">
          <DailyBars title="Uploads" rows={series} field="uploads" />
          <DailyBars title="Transcription" rows={series} field="transcriptionMin" unit=" min" />
          <DailyBars title="Exports" rows={series} field="exports" />
          <DailyBars title="Signups" rows={series} field="signups" />
          <DailyBars title="Failures" rows={series} field="failures" />
          <DailyBars title="Refused by plan limits" rows={series} field="blocked" />
        </div>
        <p className="ad-muted ad-note">Uploads and signups go back as far as your data does. Transcription, exports, failures and refusals start from when event logging went live.</p>
      </section>

      <div className="ad-two">
        <section className="ad-card">
          <h2>Close to their transcription limit</h2>
          {nearLimit.length ? (
            <table className="ad-table">
              <thead><tr><th>Account</th><th>Plan</th><th>Used</th></tr></thead>
              <tbody>
                {nearLimit.map((u) => (
                  <tr key={u.email}>
                    <td><Link to={`/admin/users/${encodeURIComponent(u.email)}`}>{u.email}</Link></td>
                    <td>{u.plan}</td>
                    <td><Meter value={u.usedSec} max={u.allowanceSec} label={`${fmtSec(u.usedSec)} / ${fmtSec(u.allowanceSec)}`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="ad-muted">Nobody is above 80% of their allowance.</p>}
        </section>

        <section className="ad-card">
          <h2>Recent failed videos</h2>
          {recentFailures.length ? (
            <ul className="ad-list">
              {recentFailures.map((f) => (
                <li key={f.videoId}>
                  <div className="ad-list-top">
                    <Pill tone="bad">Failed</Pill>
                    <b>{f.title}</b>
                    <span className="ad-muted">{fmtAgo(f.at)}</span>
                  </div>
                  <p className="ad-muted">{f.error || 'No error message'}</p>
                  {f.email && <Link to={`/admin/users/${encodeURIComponent(f.email)}`}>{f.email}</Link>}
                </li>
              ))}
            </ul>
          ) : <p className="ad-muted">No failed videos.</p>}
        </section>
      </div>
    </div>
  );
}

function Tile({ label, value, sub, to }) {
  const body = (
    <>
      <span className="ad-tile-label">{label}</span>
      <span className="ad-tile-value">{value}</span>
      <span className="ad-muted">{sub}</span>
    </>
  );
  return to ? <Link className="ad-tile is-link" to={to}>{body}</Link> : <div className="ad-tile">{body}</div>;
}
