import { CheckCircle2, Download, Loader2, X } from 'lucide-react';
import { formatDuration } from '../../editor/eta';

// Phases are ordered so the strip can show which stage the job is in.
const PHASES = {
  saving:    { label: 'Saving captions',  step: 1 },
  queued:    { label: 'Waiting for a worker', step: 2 },
  rendering: { label: 'Burning captions into the video', step: 3 },
  uploading: { label: 'Uploading the result', step: 4 },
  recording: { label: 'Recording in real time', step: 1 },
  done:      { label: 'Export complete', step: 5 },
};
const TOTAL_STEPS = 4;

const ExportOverlay = ({ phase, progress, etaSeconds, note, onCancel, onDownload, error }) => {
  if (!phase) return null;
  const info = PHASES[phase] || PHASES.rendering;
  const done = phase === 'done';
  const pct = Math.max(0, Math.min(100, Math.round(progress ?? 0)));
  const eta = formatDuration(etaSeconds);

  return (
    <div className="export-backdrop">
      <div className="export-card">
        <div className="export-head">
          <div className={`export-icon ${done ? 'done' : ''}`}>
            {done ? <CheckCircle2 size={19} /> : <Loader2 size={19} className="animate-spin" />}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="export-title">{done ? 'Export complete' : 'Exporting video'}</div>
            <div className="export-sub">{error || info.label}</div>
          </div>
          {(done || error) && onCancel && (
            <button className="export-close" onClick={onCancel} title="Close"><X size={15} /></button>
          )}
        </div>

        {!done && !error && (
          <>
            <div className="export-bar">
              <div className="export-bar-fill" style={{ width: `${pct}%` }} />
            </div>
            <div className="export-meta">
              <span className="export-pct">{pct}%</span>
              <span className="export-eta">
                {eta ? `about ${eta} remaining` : 'estimating…'}
              </span>
            </div>

            {phase !== 'recording' && (
            <ol className="export-steps">
              {Object.entries(PHASES)
                .filter(([key]) => !['done', 'recording'].includes(key))
                .map(([key, p]) => (
                  <li
                    key={key}
                    className={p.step < info.step ? 'passed' : p.step === info.step ? 'current' : ''}
                  >
                    <span className="export-step-dot" />
                    {p.label}
                  </li>
                ))}
            </ol>
            )}
            {phase !== 'recording' && (
              <div className="export-step-count">Step {Math.min(info.step, TOTAL_STEPS)} of {TOTAL_STEPS}</div>
            )}
          </>
        )}

        {note && !done && <p className="export-note">{note}</p>}

        {done && onDownload && (
          <button className="export-download" onClick={onDownload}>
            <Download size={15} /> Download video
          </button>
        )}
      </div>
    </div>
  );
};

export default ExportOverlay;
