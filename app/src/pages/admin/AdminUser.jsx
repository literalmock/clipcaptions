import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import api from '../../api/axios';
import { Button } from '../../components/ui/Button';
import { Pill } from '../../components/ui/Status';
import { Dialog } from '../../components/ui/Dialog';
import { useToast } from '../../components/ui/toastContext';
import { useAdminData } from './useAdminData';
import { Meter } from './shared';
import { fmtBytes, fmtSec, fmtDate, fmtAgo, EVENT_TONE, eventSummary } from './format';

const GB = 1024 ** 3;
// Edited in friendly units, stored in the server's units.
const LIMIT_FIELDS = [
  { key: 'transcriptionSeconds', label: 'Transcription allowance', unit: 'min', toUi: (v) => (v == null ? '' : v / 60), toApi: (v) => (v === '' ? null : Number(v) * 60), hint: 'Empty = unmetered' },
  { key: 'maxVideoDurationSec', label: 'Longest video', unit: 'min', toUi: (v) => v / 60, toApi: (v) => Number(v) * 60 },
  { key: 'maxFileSizeMB', label: 'Largest file', unit: 'MB', toUi: (v) => v, toApi: Number },
  { key: 'maxStorageBytes', label: 'Storage', unit: 'GB', toUi: (v) => v / GB, toApi: (v) => Math.round(Number(v) * GB) },
  { key: 'maxStoredProjects', label: 'Stored projects', unit: '', toUi: (v) => v, toApi: Number },
  { key: 'maxVideosPerDay', label: 'Uploads per day', unit: '', toUi: (v) => v, toApi: Number },
  { key: 'maxExportsPerDay', label: 'Exports per day', unit: '', toUi: (v) => v, toApi: Number },
  { key: 'projectRetentionDays', label: 'Delete projects after', unit: 'days', toUi: (v) => (v == null ? '' : v), toApi: (v) => (v === '' ? null : Number(v)), hint: 'Empty = keep forever' },
];

const VIDEO_TONE = { completed: 'ok', failed: 'bad', processing: 'warn', queued: 'neutral', uploading: 'neutral' };

export default function AdminUser() {
  const { email } = useParams();
  const { toast } = useToast();
  const { data, error, loading, reload } = useAdminData(`/api/admin/users/${encodeURIComponent(email)}`);
  const [tab, setTab] = useState('events');
  const [confirm, setConfirm] = useState(null); // { title, description, run }
  const [busy, setBusy] = useState(false);

  const act = async (fn, success) => {
    setBusy(true);
    try {
      await fn();
      toast({ tone: 'success', title: success });
      reload();
    } catch (err) {
      toast({ tone: 'error', title: 'That did not work', description: err.response?.data?.message || err.message });
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  if (error) return <p className="ad-error">{error}</p>;
  if (!data) return <p className="ad-muted">{loading ? 'Loading…' : ''}</p>;

  const { user: u, videos, events, feedback, plans } = data;
  const patch = (body) => api.patch(`/api/admin/users/${encodeURIComponent(u.email)}`, body);

  return (
    <div className="ad-stack">
      <Link to="/admin/users" className="ad-back"><ArrowLeft size={14} aria-hidden /> All users</Link>

      <section className="ad-card ad-profile">
        <div>
          <h2>{u.name || u.email}</h2>
          <p className="ad-muted">{u.email} · joined {fmtDate(u.createdAt)} · last active {fmtAgo(u.lastActiveAt)}</p>
          <div className="ad-badges">
            <span className="ad-plan">{u.planName} plan</span>
            {u.isActive ? <Pill tone="ok">Active</Pill> : <Pill tone="bad">Suspended</Pill>}
            {u.role.includes('admin') && <Pill tone="marker">Admin</Pill>}
            {u.banned && <Pill tone="bad">Banned from sign-in</Pill>}
            {u.inviteCode && <Pill tone="neutral">Code {u.inviteCode}</Pill>}
          </div>
        </div>
        <div className="ad-actions">
          <label className="ad-inline">
            Plan
            <select
              value={plans[u.plan] ? u.plan : ''}
              disabled={busy}
              onChange={(e) => {
                const plan = e.target.value;
                setConfirm({
                  title: `Move to ${plans[plan].name}?`,
                  description: 'This replaces all limits with the plan\'s and starts a fresh transcription period (used time goes back to 0).',
                  run: () => act(() => api.post(`/api/admin/users/${encodeURIComponent(u.email)}/plan`, { plan }), `Moved to ${plans[plan].name}`),
                });
              }}
            >
              {!plans[u.plan] && <option value="">{u.plan} (legacy)</option>}
              {Object.entries(plans).map(([id, p]) => <option key={id} value={id}>{p.name}</option>)}
            </select>
          </label>
          {u.isActive ? (
            <Button variant="secondary" disabled={busy} onClick={() => setConfirm({
              title: 'Suspend this account?',
              description: 'They can still sign in, but uploads and exports are refused until you restore the account.',
              danger: true,
              run: () => act(() => patch({ isActive: false }), 'Account suspended'),
            })}>Suspend</Button>
          ) : (
            <Button variant="primary" loading={busy} onClick={() => act(() => patch({ isActive: true }), 'Account restored')}>Restore</Button>
          )}
        </div>
      </section>

      <section className="ad-tiles">
        <div className="ad-tile">
          <span className="ad-tile-label">Transcription {u.transcription.period === 'month' ? 'this month' : u.transcription.period === 'lifetime' ? '(lifetime)' : ''}</span>
          <span className="ad-tile-value">{fmtSec(u.transcription.usedSec)}</span>
          <Meter value={u.transcription.usedSec} max={u.transcription.allowanceSec} label={u.transcription.allowanceSec ? `of ${fmtSec(u.transcription.allowanceSec)} · ${fmtSec(u.transcription.leftSec)} left` : 'Unmetered'} />
          {u.transcription.usedSec > 0 && (
            <button type="button" className="ad-link" disabled={busy} onClick={() => setConfirm({
              title: 'Reset transcription time?',
              description: `Sets used time from ${fmtSec(u.transcription.usedSec)} back to 0 and starts a new period.`,
              run: () => act(() => patch({ reset: 'transcription' }), 'Transcription time reset'),
            })}>Reset to 0</button>
          )}
        </div>
        <div className="ad-tile">
          <span className="ad-tile-label">Storage</span>
          <span className="ad-tile-value">{fmtBytes(u.storage.usedBytes)}</span>
          <Meter value={u.storage.usedBytes} max={u.storage.limitBytes} label={`of ${fmtBytes(u.storage.limitBytes)} · ${u.storage.videos} videos`} />
        </div>
        <div className="ad-tile">
          <span className="ad-tile-label">Today</span>
          <span className="ad-tile-value">{u.usage.videosToday} / {u.limits.maxVideosPerDay}</span>
          <span className="ad-muted">uploads · {u.usage.exportsToday} / {u.limits.maxExportsPerDay} exports</span>
          {(u.usage.videosToday > 0 || u.usage.exportsToday > 0) && (
            <button type="button" className="ad-link" disabled={busy} onClick={() => act(() => patch({ reset: 'daily' }), 'Daily counters reset')}>Reset today</button>
          )}
        </div>
        <div className="ad-tile">
          <span className="ad-tile-label">All time</span>
          <span className="ad-tile-value">{u.usage.totalVideos}</span>
          <span className="ad-muted">uploads · {u.usage.totalExports} exports</span>
        </div>
      </section>

      <LimitsEditor key={JSON.stringify(u.limits)} u={u} busy={busy} onSave={(limits) => act(() => patch({ limits }), 'Limits saved')} />

      <section className="ad-card ad-card--flush">
        <div className="ad-subtabs" role="tablist">
          {[['events', `Activity (${events.length})`], ['videos', `Videos (${videos.length})`], ['feedback', `Feedback (${feedback.length})`]].map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>

        {tab === 'events' && <EventRows events={events} empty="No activity recorded yet." />}

        {tab === 'videos' && (
          <div className="ad-table-wrap">
            <table className="ad-table">
              <thead><tr><th>Video</th><th>Status</th><th>Length</th><th>Size</th><th>Engine</th><th>Uploaded</th></tr></thead>
              <tbody>
                {videos.map((v) => (
                  <tr key={v._id}>
                    <td><b>{v.title}</b>{v.errorMessage && <p className="ad-muted ad-wrap">{v.errorMessage}</p>}</td>
                    <td><Pill tone={VIDEO_TONE[v.status] || 'neutral'}>{v.status}</Pill></td>
                    <td className="ad-num">{fmtSec(v.durationSec)}</td>
                    <td className="ad-num">{fmtBytes(v.sizeBytes)}</td>
                    <td>{v.transcriptionEngine || '—'}</td>
                    <td className="ad-muted">{fmtDate(v.createdAt)}</td>
                  </tr>
                ))}
                {!videos.length && <tr><td colSpan={6} className="ad-empty">No videos.</td></tr>}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'feedback' && (
          <ul className="ad-list ad-list--pad">
            {feedback.map((f) => (
              <li key={f._id}>
                <div className="ad-list-top"><Pill tone="neutral">{f.type}</Pill><Pill tone="info">{f.status}</Pill><span className="ad-muted">{fmtDate(f.createdAt)}</span></div>
                <p className="ad-wrap">{f.message}</p>
              </li>
            ))}
            {!feedback.length && <li className="ad-empty">No feedback from this account.</li>}
          </ul>
        )}
      </section>

      <Dialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        title={confirm?.title}
        description={confirm?.description}
        actions={(
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant={confirm?.danger ? 'danger' : 'primary'} loading={busy} onClick={() => confirm?.run()}>Confirm</Button>
          </>
        )}
      />
    </div>
  );
}

function LimitsEditor({ u, busy, onSave }) {
  const initial = Object.fromEntries(LIMIT_FIELDS.map((f) => [f.key, String(f.toUi(u.limits[f.key]) ?? '')]));
  const [form, setForm] = useState(initial);
  const changed = LIMIT_FIELDS.filter((f) => form[f.key] !== initial[f.key]);

  return (
    <section className="ad-card">
      <div className="ad-card-head">
        <h2>Limits</h2>
        <span className="ad-muted">Custom values stay until the plan is changed again.</span>
      </div>
      <form
        className="ad-limits"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(Object.fromEntries(changed.map((f) => [f.key, f.toApi(form[f.key])])));
        }}
      >
        {LIMIT_FIELDS.map((f) => (
          <label key={f.key} className={form[f.key] !== initial[f.key] ? 'is-changed' : ''}>
            <span>{f.label}</span>
            <span className="ad-input">
              <input
                type="number" min="0" step="any" inputMode="decimal"
                value={form[f.key]}
                placeholder={f.hint ? 'Unmetered' : ''}
                required={!f.hint}
                onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))}
              />
              {f.unit && <i>{f.unit}</i>}
            </span>
          </label>
        ))}
        <div className="ad-limits-actions">
          <Button type="submit" variant="primary" disabled={!changed.length} loading={busy}>Save {changed.length ? `${changed.length} change${changed.length > 1 ? 's' : ''}` : ''}</Button>
          {changed.length > 0 && <Button variant="ghost" onClick={() => setForm(initial)}>Discard</Button>}
        </div>
      </form>
    </section>
  );
}

export function EventRows({ events, empty, showEmail = false }) {
  if (!events.length) return <p className="ad-empty">{empty}</p>;
  return (
    <div className="ad-table-wrap">
      <table className="ad-table ad-events">
        <thead><tr><th>When</th>{showEmail && <th>Account</th>}<th>Event</th><th>Details</th></tr></thead>
        <tbody>
          {events.map((e) => (
            <tr key={e._id}>
              <td className="ad-muted ad-nowrap" title={new Date(e.createdAt).toLocaleString()}>{fmtDate(e.createdAt)}</td>
              {showEmail && <td><Link to={`/admin/users/${encodeURIComponent(e.email)}`}>{e.email}</Link></td>}
              <td><Pill tone={EVENT_TONE[e.type] || 'neutral'}>{e.type}</Pill></td>
              <td className="ad-wrap">{eventSummary(e)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
