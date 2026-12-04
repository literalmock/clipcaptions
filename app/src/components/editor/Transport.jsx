// Playback controls, directly under the video they control.

import { useRef } from 'react';
import { Play, Pause, ChevronsLeft, ChevronsRight, SquareDashed } from 'lucide-react';
import { useFrame } from '../../editor/clock';
import { IconButton } from '../ui/Button';
import './transport.css';

const SPEEDS = [0.5, 1, 1.5];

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

export default function Transport({ videoRef, duration, isPlaying, onTogglePlay, onSeek, speed, onSpeed, showSafeZone, onToggleSafeZone }) {
  const nudge = (d) => {
    const v = videoRef.current;
    if (v) onSeek(Math.max(0, Math.min(duration || 0, v.currentTime + d)));
  };
  // One pill that steps through the speeds; three buttons didn't fit the column.
  const nextSpeed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? 1;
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
        <button
          type="button"
          className={`tpx-speed ${speed !== 1 ? 'is-changed' : ''}`}
          onClick={() => onSpeed(nextSpeed)}
          aria-label={`Playback speed ${speed}×. Click for ${nextSpeed}×`}
          title={`Playback speed (click for ${nextSpeed}×)`}
        >
          {speed}×
        </button>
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
