// A project. The whole card opens the editor — the old one put that behind a
// small ghost button no heavier than Download.
//
// The thumbnail is a frame of the video with the project's own caption style
// drawn over it by the caption engine, so a card is recognisable at a glance
// and shows the look it will export with.

import { useCallback, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Download, Trash2, Play, RefreshCw, Film } from 'lucide-react';
import TemplateThumb from './editor/TemplateThumb';
import { Pill } from './ui/Status';
import { forceDownloadVideo } from '../utils/download';
import { projectState } from '../lib/projectState';
import { failureText } from '../lib/failureText';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000';

const STATE_PILL = {
  transcribing: { tone: 'warn', label: 'Transcribing' },
  ready: { tone: 'marker', label: 'Ready' },
  exported: { tone: 'ok', label: 'Exported' },
  failed: { tone: 'bad', label: 'Failed' },
};

const relativeTime = (iso) => {
  const then = new Date(iso).getTime();
  if (!then) return '';
  const mins = Math.round((Date.now() - then) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

// Free projects are deleted a set time after upload; say when, so nobody is surprised.
const expiryText = (iso) => {
  const at = new Date(iso).getTime();
  if (!at) return '';
  const hours = (at - Date.now()) / 3600000;
  if (hours <= 24) return 'Deletes today';
  const days = Math.ceil(hours / 24);
  return `Deletes in ${days} days`;
};

const VideoCard = ({ video, onDelete, onRetry }) => {
  const state = projectState(video);
  const pill = STATE_PILL[state];
  const videoRef = useRef(null);

  // One caption, in this project's style, drawn by the engine.
  const preview = useMemo(() => {
    const first = Array.isArray(video.captionsJson)
      ? video.captionsJson.find((c) => Array.isArray(c?.words) && c.words.length)
      : null;
    if (!first) return null;
    const start = first.words[0].start;
    return {
      captions: [{ ...first, id: 'thumb' }],
      time: (start + first.words[Math.min(1, first.words.length - 1)].end) / 2,
    };
  }, [video.captionsJson]);

  const hoverPlay = useCallback(() => {
    const el = videoRef.current;
    if (el) { el.currentTime = Math.min(1, el.duration || 1); el.play().catch(() => {}); }
  }, []);
  const hoverStop = useCallback(() => {
    const el = videoRef.current;
    if (el) { el.pause(); el.currentTime = 1; }
  }, []);

  const stop = (fn) => (e) => { e.preventDefault(); e.stopPropagation(); fn(); };

  return (
    <Link
      to={`/editor/${video._id}`}
      className="pc-card"
      onMouseEnter={hoverPlay}
      onMouseLeave={hoverStop}
    >
      <div className="pc-thumb">
        {video._id ? (
          <video
            ref={videoRef}
            className="pc-thumb-video"
            src={`${API}/video/source/${video._id}?variant=preview#t=1`}
            preload="metadata"
            muted
            playsInline
            crossOrigin="anonymous"
          />
        ) : (
          <span className="pc-thumb-empty"><Film size={22} /></span>
        )}
        <span className="pc-scrim" />

        {preview && (
          <span className="pc-caption">
            <TemplateThumb style={video.captionStyle || { template: 'classic' }} captions={preview.captions} time={preview.time} height={56} />
          </span>
        )}

        <span className="pc-state"><Pill tone={pill.tone}>{pill.label}</Pill></span>

        <span className="pc-hover">
          {state === 'exported' && video.outputUrl && (
            <button
              type="button"
              className="pc-act"
              title="Download the exported video"
              aria-label="Download the exported video"
              onClick={stop(() => forceDownloadVideo(video.outputUrl, `${video.title || 'video'}.mp4`))}
            >
              <Download size={15} />
            </button>
          )}
          <button
            type="button"
            className="pc-act pc-act--danger"
            title="Delete project"
            aria-label="Delete project"
            onClick={stop(() => onDelete?.(video))}
          >
            <Trash2 size={15} />
          </button>
        </span>

        {state !== 'transcribing' && state !== 'failed' && (
          <span className="pc-play" aria-hidden><Play size={16} fill="currentColor" /></span>
        )}
      </div>

      <div className="pc-body">
        <span className="pc-title" title={video.title || 'Untitled project'}>{video.title || 'Untitled project'}</span>
        <span className="pc-meta">
          <span>{video.language === 'english' ? 'English' : 'Hinglish'} · {relativeTime(video.updatedAt || video.createdAt)}</span>
          {video.expiresAt && (
            <span title={`Your plan deletes projects automatically. Export the video or download the SRT before ${new Date(video.expiresAt).toLocaleDateString()}.`}>
              {' · '}{expiryText(video.expiresAt)}
            </span>
          )}
        </span>
      </div>

      {state === 'failed' && (
        <div className="pc-failed">
          <span title={failureText(video.errorMessage, 'Transcription stopped')}>{failureText(video.errorMessage, 'Transcription stopped')}</span>
          <button type="button" className="pc-retry" onClick={stop(() => onRetry?.(video))}>
            <RefreshCw size={12} /> Try again
          </button>
        </div>
      )}
    </Link>
  );
};

export default VideoCard;
