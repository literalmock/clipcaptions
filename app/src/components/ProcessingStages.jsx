// What is happening to a video after it is uploaded.
//
// Only the stages the server actually reports are shown, and none of them
// claims a percentage: transcription reports no progress, so a number here
// would be invented. The stage that is running says so, and says whether it
// is safe to leave.

import { Check, Loader2, AlertCircle } from 'lucide-react';
import { failureText } from '../lib/failureText';

const STAGES = [
  { id: 'uploaded', label: 'Uploaded' },
  { id: 'queued', label: 'Waiting for a transcriber' },
  { id: 'transcribing', label: 'Transcribing and timing every word' },
  { id: 'ready', label: 'Captions ready' },
];

// status → the stage that is running now
const CURRENT = { uploading: 'uploaded', queued: 'queued', processing: 'transcribing', completed: 'ready' };

export default function ProcessingStages({ status, errorMessage, language }) {
  const failed = status === 'failed';
  const current = CURRENT[status] || 'queued';
  const currentIdx = STAGES.findIndex((s) => s.id === current);

  return (
    <div className="ps-root">
      <ol className="ps-list">
        {STAGES.map((stage, i) => {
          const done = i < currentIdx || status === 'completed';
          const now = i === currentIdx && status !== 'completed';
          const stopped = failed && i === currentIdx;
          return (
            <li key={stage.id} className={`ps-step${done ? ' is-done' : ''}${now && !failed ? ' is-now' : ''}${stopped ? ' is-failed' : ''}`}>
              <span className="ps-mark">
                {stopped ? <AlertCircle size={13} />
                  : done ? <Check size={12} strokeWidth={3} />
                  : now ? <Loader2 size={12} className="ui-spin" />
                  : null}
              </span>
              <span className="ps-label">
                {stage.id === 'transcribing' && language ? `Transcribing ${language} and timing every word` : stage.label}
              </span>
            </li>
          );
        })}
      </ol>
      {failed
        ? <p className="ps-note is-error">{failureText(errorMessage, 'The transcriber stopped with an error.')}</p>
        : status !== 'completed' && <p className="ps-note">You can close this tab — the project will be waiting under Projects.</p>}
    </div>
  );
}
