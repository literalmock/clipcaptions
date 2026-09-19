// One Export button. The main half starts the video export, which is what
// most people want; the chevron opens every option, each saying what it does
// — the three unexplained buttons this replaces left "Quick" to be the slow one.

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Clapperboard, FileText, Circle } from 'lucide-react';

export default function ExportMenu({ disabled, busy, onExportVideo, onExportSrt, onRecord }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (!rootRef.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const pick = (fn) => () => { setOpen(false); fn(); };

  const options = [
    {
      id: 'video',
      icon: Clapperboard,
      title: 'Video with captions',
      body: 'Rendered on our servers at your video\'s full resolution. Keep editing, or close the tab, while it runs.',
      onClick: onExportVideo,
      disabled: busy,
    },
    {
      id: 'srt',
      icon: FileText,
      title: 'Subtitle file (.srt)',
      body: 'Your edited text and timings, for YouTube or your own editing software. Downloads straight away.',
      onClick: onExportSrt,
    },
    {
      id: 'record',
      icon: Circle,
      title: 'Record in this browser',
      body: 'Plays the video once in real time and records it as WebM. Useful when the render queue is busy.',
      onClick: onRecord,
      disabled: busy,
    },
  ];

  return (
    <div className="xm-root" ref={rootRef}>
      <div className="xm-split">
        <button type="button" className="ui-btn ui-btn--primary ui-btn--md xm-main" onClick={onExportVideo} disabled={disabled || busy} title="Export video (⌘E)">
          Export
        </button>
        <button
          type="button"
          className="ui-btn ui-btn--primary ui-btn--md xm-more"
          onClick={() => setOpen((v) => !v)}
          disabled={disabled}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="More export options"
        >
          <ChevronDown size={14} className={open ? 'xm-chev is-open' : 'xm-chev'} />
        </button>
      </div>

      {open && (
        <div className="xm-pop" role="menu">
          {options.map(({ id, icon: Icon, title, body, onClick, disabled: off }) => (
            <button key={id} type="button" role="menuitem" className="xm-opt" onClick={pick(onClick)} disabled={off}>
              <span className="xm-opt-icon"><Icon size={16} /></span>
              <span className="xm-opt-text">
                <b>{title}</b>
                <span>{body}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
