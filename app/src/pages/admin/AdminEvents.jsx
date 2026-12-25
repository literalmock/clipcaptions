import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import api from '../../api/axios';
import { EventRows } from './AdminUser';

const TYPES = [
  ['', 'All events'],
  ['account', 'Accounts (signups, admin edits)'],
  ['upload', 'Uploads'],
  ['transcribe', 'Transcription (all)'],
  ['transcribe.failed', 'Transcription failed'],
  ['export', 'Exports (all)'],
  ['export.failed', 'Exports failed'],
  ['limit.blocked', 'Refused by plan limits'],
  ['plan.changed', 'Plan changes'],
  ['delete', 'Deletes'],
];

export default function AdminEvents() {
  const [params, setParams] = useSearchParams();
  const email = params.get('email') || '';
  const type = params.get('type') || '';
  const since = params.get('since') || '';
  const [draft, setDraft] = useState(email);
  const [rows, setRows] = useState([]);
  const [next, setNext] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const set = (key, value) => {
    const p = new URLSearchParams(params);
    if (value) p.set(key, value); else p.delete(key);
    setParams(p, { replace: true });
  };

  useEffect(() => {
    if (draft === email) return undefined;
    const t = setTimeout(() => set('email', draft.trim()), 400);
    return () => clearTimeout(t);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  const query = (before) => {
    const p = new URLSearchParams({ limit: '50' });
    if (email) p.set('email', email);
    if (type) p.set('type', type);
    if (since) p.set('since', new Date(`${since}T00:00:00`).toISOString());
    if (before) p.set('before', before);
    return `/api/admin/events?${p}`;
  };

  // New filters: start over from the newest event.
  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    api.get(query())
      .then(({ data }) => { if (live) { setRows(data.events); setNext(data.next); } })
      .catch((err) => { if (live) setError(err.response?.data?.message || err.message); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [email, type, since]); // eslint-disable-line react-hooks/exhaustive-deps

  const more = async () => {
    setLoading(true);
    try {
      const { data } = await api.get(query(next));
      setRows((r) => [...r, ...data.events]);
      setNext(data.next);
    } catch (err) {
      setError(err.response?.data?.message || err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ad-stack">
      <div className="ad-filters">
        <label className="ad-search">
          <Search size={14} aria-hidden />
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Exact account email" aria-label="Filter by email" />
        </label>
        <select value={type} onChange={(e) => set('type', e.target.value)} aria-label="Event type">
          {TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <label className="ad-inline">
          Since
          <input type="date" value={since} onChange={(e) => set('since', e.target.value)} />
        </label>
      </div>

      {error && <p className="ad-error">{error}</p>}

      <div className="ad-card ad-card--flush">
        <EventRows events={rows} showEmail empty={loading ? 'Loading…' : 'No events match these filters.'} />
      </div>

      {next && (
        <div className="ad-pager">
          <span className="ad-muted">{rows.length} shown</span>
          <button type="button" className="ad-btn" disabled={loading} onClick={more}>Load older</button>
        </div>
      )}
    </div>
  );
}
