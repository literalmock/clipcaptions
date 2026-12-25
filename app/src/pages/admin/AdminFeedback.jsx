import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import api from '../../api/axios';
import { Pill } from '../../components/ui/Status';
import { Button } from '../../components/ui/Button';
import { useToast } from '../../components/ui/toastContext';
import { useAdminData } from './useAdminData';
import { Pager } from './shared';
import { fmtDate } from './format';

const STATUSES = [
  ['new', 'New', 'info'],
  ['read', 'Read', 'neutral'],
  ['in-progress', 'In progress', 'warn'],
  ['resolved', 'Resolved', 'ok'],
  ['wont-fix', "Won't fix", 'neutral'],
];
const TYPE_TONE = { bug: 'bad', feature: 'marker', feedback: 'neutral' };

export default function AdminFeedback() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || '';
  const q = params.get('q') || '';
  const [draft, setDraft] = useState(q);

  const set = (key, value) => {
    const p = new URLSearchParams(params);
    if (value) p.set(key, value); else p.delete(key);
    if (key !== 'page') p.delete('page');
    setParams(p, { replace: true });
  };

  useEffect(() => {
    if (draft === q) return undefined;
    const t = setTimeout(() => set('q', draft.trim()), 300);
    return () => clearTimeout(t);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  const { data, error, reload } = useAdminData(`/api/admin/feedback?${new URLSearchParams(params)}`);
  const counts = data?.counts || {};

  return (
    <div className="ad-stack">
      <div className="ad-filters">
        <div className="ad-seg" role="group" aria-label="Status">
          <button type="button" aria-pressed={!status} onClick={() => set('status', '')}>All</button>
          {STATUSES.map(([v, l]) => (
            <button key={v} type="button" aria-pressed={status === v} onClick={() => set('status', v)}>
              {l} <span className="ad-count">{counts[v] || 0}</span>
            </button>
          ))}
        </div>
        <select value={params.get('type') || ''} onChange={(e) => set('type', e.target.value)} aria-label="Type">
          <option value="">Any type</option>
          <option value="bug">Bugs</option>
          <option value="feature">Feature requests</option>
          <option value="feedback">Feedback</option>
        </select>
        <label className="ad-search">
          <Search size={14} aria-hidden />
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Search message, email or notes" aria-label="Search feedback" />
        </label>
      </div>

      {error && <p className="ad-error">{error}</p>}

      <ul className="ad-feed">
        {data?.feedback.map((f) => <FeedbackItem key={f._id} item={f} onChanged={reload} />)}
        {data && !data.feedback.length && <li className="ad-card ad-empty">Nothing here.</li>}
      </ul>

      {data && <Pager page={data.page} pages={data.pages} total={data.total} onPage={(p) => set('page', String(p))} />}
    </div>
  );
}

function FeedbackItem({ item, onChanged }) {
  const { toast } = useToast();
  const [notes, setNotes] = useState(item.adminNotes || '');
  const [saving, setSaving] = useState(false);

  const save = async (body, message) => {
    setSaving(true);
    try {
      await api.patch(`/api/admin/feedback/${item._id}`, body);
      toast({ tone: 'success', title: message });
      onChanged();
    } catch (err) {
      toast({ tone: 'error', title: 'Could not save', description: err.response?.data?.message || err.message });
    } finally {
      setSaving(false);
    }
  };

  const tone = STATUSES.find(([v]) => v === item.status)?.[2] || 'neutral';

  return (
    <li className={`ad-card ad-feed-item${item.status === 'new' ? ' is-new' : ''}`}>
      <div className="ad-list-top">
        <Pill tone={TYPE_TONE[item.type] || 'neutral'}>{item.type}</Pill>
        <Pill tone={tone}>{STATUSES.find(([v]) => v === item.status)?.[1] || item.status}</Pill>
        {item.email
          ? <Link to={`/admin/users/${encodeURIComponent(item.email)}`}>{item.email}</Link>
          : <span className="ad-muted">Anonymous</span>}
        <span className="ad-muted">{fmtDate(item.createdAt)}</span>
      </div>
      <p className="ad-feed-msg">{item.message}</p>
      {item.url && <p className="ad-muted ad-wrap">From {item.url}</p>}
      <div className="ad-feed-actions">
        <select
          value={item.status}
          disabled={saving}
          aria-label="Set status"
          onChange={(e) => save({ status: e.target.value }, 'Status updated')}
        >
          {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <input
          className="ad-notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Private note for the team"
          aria-label="Admin note"
        />
        <Button size="sm" variant="secondary" disabled={saving || notes === (item.adminNotes || '')} onClick={() => save({ adminNotes: notes }, 'Note saved')}>Save note</Button>
      </div>
    </li>
  );
}
