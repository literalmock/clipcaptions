import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { Pill } from '../../components/ui/Status';
import { useAdminData } from './useAdminData';
import { Meter, Pager } from './shared';
import { fmtBytes, fmtSec, fmtAgo } from './format';

const PLANS = ['', 'free', 'editor', 'creator', 'beta', 'founder', 'vip'];
const STATUSES = [['', 'Any status'], ['active', 'Active'], ['suspended', 'Suspended'], ['near-limit', 'Near transcription limit']];
const SORTS = [['recent', 'Last active'], ['newest', 'Newest'], ['usage', 'Most transcription']];

export default function AdminUsers() {
  // Filters live in the URL so a filtered view can be bookmarked or shared.
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const [draft, setDraft] = useState(q);
  // When the URL's q changes (back button, a link), show it in the box.
  const [shownQ, setShownQ] = useState(q);
  if (q !== shownQ) { setShownQ(q); setDraft(q); }

  const set = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  // Search as you type, after a short pause.
  useEffect(() => {
    if (draft === q) return undefined;
    const t = setTimeout(() => set('q', draft.trim()), 300);
    return () => clearTimeout(t);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  const qs = new URLSearchParams({ limit: '25', ...Object.fromEntries(params) }).toString();
  const { data, loading, error } = useAdminData(`/api/admin/users?${qs}`);

  return (
    <div className="ad-stack">
      <div className="ad-filters">
        <label className="ad-search">
          <Search size={14} aria-hidden />
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Search email or name" aria-label="Search users" />
        </label>
        <select value={params.get('plan') || ''} onChange={(e) => set('plan', e.target.value)} aria-label="Plan">
          {PLANS.map((p) => <option key={p} value={p}>{p ? `Plan: ${p}` : 'Any plan'}</option>)}
        </select>
        <select value={params.get('status') || ''} onChange={(e) => set('status', e.target.value)} aria-label="Status">
          {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select value={params.get('sort') || 'recent'} onChange={(e) => set('sort', e.target.value)} aria-label="Sort">
          {SORTS.map(([v, l]) => <option key={v} value={v}>Sort: {l}</option>)}
        </select>
      </div>

      {error && <p className="ad-error">{error}</p>}

      <div className="ad-card ad-card--flush">
        <div className="ad-table-wrap">
          <table className="ad-table">
            <thead>
              <tr>
                <th>Account</th><th>Plan</th><th>Transcription</th><th>Storage</th><th>Today</th><th>Videos</th><th>Last active</th>
              </tr>
            </thead>
            <tbody aria-busy={loading}>
              {data?.users.map((u) => (
                <tr key={u.email}>
                  <td>
                    <Link className="ad-user" to={`/admin/users/${encodeURIComponent(u.email)}`}>
                      <b>{u.name || u.email.split('@')[0]}</b>
                      <span>{u.email}</span>
                    </Link>
                  </td>
                  <td>
                    <span className="ad-plan">{u.planName}</span>
                    {!u.isActive && <Pill tone="bad">Suspended</Pill>}
                    {u.role.includes('admin') && <Pill tone="marker">Admin</Pill>}
                  </td>
                  <td>
                    <Meter
                      value={u.transcription.usedSec}
                      max={u.transcription.allowanceSec}
                      label={u.transcription.allowanceSec ? `${fmtSec(u.transcription.usedSec)} / ${fmtSec(u.transcription.allowanceSec)}` : `${fmtSec(u.transcription.usedSec)} · unmetered`}
                    />
                  </td>
                  <td><Meter value={u.storage.usedBytes} max={u.storage.limitBytes} label={`${fmtBytes(u.storage.usedBytes)} / ${fmtBytes(u.storage.limitBytes)}`} /></td>
                  <td className="ad-num">{u.usage.videosToday} up · {u.usage.exportsToday} ex</td>
                  <td className="ad-num">{u.storage.videos}</td>
                  <td className="ad-muted">{fmtAgo(u.lastActiveAt)}</td>
                </tr>
              ))}
              {data && !data.users.length && (
                <tr><td colSpan={7} className="ad-empty">No accounts match these filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {data && <Pager page={data.page} pages={data.pages} total={data.total} onPage={(p) => set('page', String(p))} />}
    </div>
  );
}
