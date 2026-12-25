// Playback controls, directly under the video they control.

import { useEffect, useRef, useState } from 'react';
import { Play, Pause, ChevronsLeft, ChevronsRight, SquareDashed, ChevronDown, Check } from 'lucide-react';
import { useFrame } from '../../editor/clock';
import { IconButton } from '../ui/Button';
import './transport.css';

const SPEEDS = [1, 1.5, 2];

const fmt = (s) => {
  const t = Math.max(0, s || 0);
  const m = Math.floor(t / 60);
  return `${m}:${(t % 60).toFixed(2).padStart(5, '0')}`;
};

// Written straight into the DOM on the frame clock: to the hundredth, without
// re-rendering the editor sixty times a second.
function Timecode({ videoRef, duration }) {
  const ref = useRef(null);
  const last = useRef('');
  useFrame(() => {
    const el = ref.current;
    const v = videoRef.current;
    if (!el || !v) return;
    const text = fmt(v.currentTime);
    if (text !== last.current) { last.current = text; el.textContent = text; }
  });
  return (
    <span className="tpx-time">
      <span ref={ref}>0:00.00</span>
      <span className="tpx-time-total"> / {fmt(duration)}</span>
    </span>
  );
}

// Speed picker: a small button that opens a menu upward (the bar sits at the
// bottom of the column). Closes on choice, outside click or Escape.
function SpeedMenu({ speed, onSpeed }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!root.current?.contains(e.target)) setOpen(false); };
    const key = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('pointerdown', away); window.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <div className="tpx-speed-wrap" ref={root}>
      <button
        type="button"
        className={`tpx-speed ${speed !== 1 ? 'is-changed' : ''} ${open ? 'is-open' : ''}`}
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Playback speed ${speed}×`}
        title="Playback speed"
      >
        {speed}×<ChevronDown size={12} strokeWidth={2.4} aria-hidden />
      </button>
      {open && (
        <div className="tpx-speed-menu" role="menu" aria-label="Playback speed">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              role="menuitemradio"
              aria-checked={speed === s}
              className={speed === s ? 'is-on' : ''}
              onClick={() => { onSpeed(s); setOpen(false); }}
            >
              {s}×{speed === s && <Check size={13} strokeWidth={2.4} aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Transport({ videoRef, duration, isPlaying, onTogglePlay, onSeek, speed, onSpeed, showSafeZone, onToggleSafeZone }) {
  const nudge = (d) => {
    const v = videoRef.current;
    if (v) onSeek(Math.max(0, Math.min(duration || 0, v.currentTime + d)));
  };
  return (
    <div className="tpx-bar">
      <Timecode videoRef={videoRef} duration={duration} />

      <div className="tpx-controls">
        <IconButton icon={ChevronsLeft} label="Back 5 seconds" shortcut="←" onClick={() => nudge(-5)} />
        <button
          type="button"
          className="tpx-play"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
        >
          {isPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" style={{ marginLeft: 2 }} />}
        </button>
        <IconButton icon={ChevronsRight} label="Forward 5 seconds" shortcut="→" onClick={() => nudge(5)} />
      </div>

      <div className="tpx-tools">
        <SpeedMenu speed={speed} onSpeed={onSpeed} />
        <IconButton
          icon={SquareDashed}
          label={showSafeZone ? 'Hide safe zone (where TikTok, Reels and Shorts cover the video)' : 'Show safe zone (where TikTok, Reels and Shorts cover the video)'}
          active={showSafeZone}
          onClick={onToggleSafeZone}
        />
      </div>
    </div>
  );
}
