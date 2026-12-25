// A server render in progress, as a quiet chip in the top bar. The render
// does not need the tab, so it no longer blocks the editor behind a modal.

import { Loader2 } from 'lucide-react';
import { Progress } from '../ui/Status';
import { formatDuration } from '../../editor/eta';

const LABELS = {
  saving: 'Saving',
  queued: 'Waiting for a renderer',
  rendering: 'Rendering',
  uploading: 'Finishing up',
};

export default function RenderChip({ phase, progress, etaSeconds }) {
  if (!LABELS[phase]) return null;
  const pct = Math.round(progress || 0);
  const eta = formatDuration(etaSeconds);
  const showPct = phase === 'rendering' || phase === 'uploading';
  return (
    <div className="rc-chip" role="status" aria-live="polite">
      <Loader2 size={14} className="ui-spin" aria-hidden />
      <span className="rc-label">
        <b>{LABELS[phase]}</b>
        {showPct && <> · {pct}%</>}
      </span>
      <Progress value={showPct ? pct : undefined} size="sm" label="Export progress" className="rc-bar" />
      {eta && showPct && <span className="rc-eta">~{eta}</span>}
    </div>
  );
}
