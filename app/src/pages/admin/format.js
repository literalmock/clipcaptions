// Formatters and event labels for the admin screens.

export const fmtBytes = (b) => {
  if (b == null) return '—';
  if (b >= 1024 ** 3) return `${(b / 1024 ** 3).toFixed(1)} GB`;
  if (b >= 1024 ** 2) return `${(b / 1024 ** 2).toFixed(0)} MB`;
  return `${Math.round(b / 1024)} KB`;
};

export const fmtSec = (s) => {
  if (s == null) return '—';
  const t = Math.round(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  if (h) return m ? `${h}h ${m}m` : `${h}h`;
  if (m) return sec ? `${m}m ${sec}s` : `${m}m`;
  return `${sec}s`;
};

export const fmtDate = (d) =>
  d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

export const fmtAgo = (d) => {
  if (!d) return '—';
  const mins = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  return days < 30 ? `${days}d ago` : fmtDate(d);
};

export const EVENT_TONE = {
  'account.created': 'info',
  upload: 'neutral',
  'transcribe.completed': 'ok',
  'transcribe.failed': 'bad',
  'transcribe.blocked': 'warn',
  retranscribe: 'neutral',
  'export.requested': 'neutral',
  'export.completed': 'ok',
  'export.failed': 'bad',
  delete: 'neutral',
  'limit.blocked': 'warn',
  'plan.changed': 'marker',
  'account.updated': 'marker',
};

/** One line describing an event's details. */
export const eventSummary = (e) => {
  const d = e.detail || {};
  switch (e.type) {
    case 'upload': return [fmtBytes(e.sizeBytes), e.durationSec && fmtSec(e.durationSec), d.language].filter(Boolean).join(' · ');
    case 'transcribe.completed': return `${fmtSec(e.durationSec)} · charged ${fmtSec(e.chargedSec)} · ${d.provider || ''} · ${d.words ?? '?'} words`;
    case 'transcribe.failed': return `${d.error || 'error'}${d.refundedSec ? ` · refunded ${fmtSec(d.refundedSec)}` : ''}`;
    case 'transcribe.blocked':
    case 'limit.blocked': return `${d.limit ? `${d.limit}: ` : ''}${d.reason || ''}`;
    case 'export.completed': return d.renderMs ? `rendered in ${fmtSec(d.renderMs / 1000)}` : '';
    case 'export.failed': return d.error || '';
    case 'retranscribe': return [d.language, d.provider].filter(Boolean).join(' · ');
    case 'delete': return [d.title, fmtBytes(e.sizeBytes)].filter(Boolean).join(' · ');
    case 'plan.changed': return `${d.from ?? 'none'} → ${d.to} · by ${d.by ?? 'unknown'}`;
    case 'account.updated': return `by ${d.by} · ${Object.keys(d.changes || {}).join(', ')}`;
    case 'account.created': return d.name || '';
    default: return '';
  }
};

