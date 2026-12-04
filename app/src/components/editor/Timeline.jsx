/**
 * Timeline — the full width under the caption list and the canvas.
 *
 *   toolbar   Snap, Split at playhead, zoom
 *   ruler     time labels, click to seek
 *   captions  caption clips: move, trim, word ticks (CaptionTrack)
 *   audio     waveform
 *
 * The playhead reads the video element on the shared frame clock, like the
 * canvas does, so it glides instead of stepping at React's update rate.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, Scissors, Magnet } from 'lucide-react';
import CaptionTrack from './CaptionTrack';
import { useFrame } from '../../editor/clock';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const WAVE_COLOR = 'rgba(96, 140, 210, 0.75)';

const fmtRuler = (s, dense) => {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  if (!dense) return `${m}:${String(sec).padStart(2, '0')}`;
  return `${m}:${String(sec).padStart(2, '0')}.${Math.floor((s % 1) * 10)}`;
};

const WaveformCanvas = ({ peaks, width, height }) => {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !peaks || !peaks.length || width <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = WAVE_COLOR;

    const barWidth = width / peaks.length;
    const gap = Math.max(0.5, barWidth * 0.2);
    const midY = height / 2;
    for (let i = 0; i < peaks.length; i++) {
      const barH = Math.max(1, peaks[i] * (midY - 2));
      ctx.fillRect(i * barWidth + gap / 2, midY - barH, Math.max(1, barWidth - gap), barH * 2);
    }
  }, [peaks, width, height]);

  if (!peaks || !peaks.length) return <div className="tl-wave-empty" />;
  return <canvas ref={canvasRef} className="tl-wave" />;
};

const Timeline = ({
  subtitles,
  duration,
  currentTime,
  isPlaying,
  selectedId,
  waveformPeaks = [],
  videoRef,
  onSelect,
  onCaptionDrag,
  onCaptionDragEnd,
  onSeek,
  onSplit,
  canSplit = false,
  syncOffset = 0,
}) => {
  const scrollRef = useRef(null);
  const innerRef = useRef(null);
  const playheadRef = useRef(null);
  const [zoom, setZoom] = useState(1);
  const [snap, setSnap] = useState(true);
  const [innerW, setInnerW] = useState(800);

  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const obs = new ResizeObserver(() => setInnerW(el.clientWidth));
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Keep the playhead in view while playing.
  useEffect(() => {
    if (!isPlaying || !duration || !scrollRef.current) return;
    const container = scrollRef.current;
    const x = (currentTime / duration) * container.scrollWidth;
    const viewW = container.clientWidth;
    const sl = container.scrollLeft;
    if (x > sl + viewW * 0.85 || x < sl) {
      container.scrollTo({ left: Math.max(0, x - viewW * 0.25), behavior: 'smooth' });
    }
  }, [currentTime, duration, isPlaying]);

  const lastPct = useRef(-1);
  useFrame(() => {
    const el = playheadRef.current;
    const v = videoRef?.current;
    if (!el || !duration) return;
    const t = v ? v.currentTime : currentTime;
    const pct = clamp((t / duration) * 100, 0, 100);
    if (Math.abs(pct - lastPct.current) < 0.001) return;
    lastPct.current = pct;
    el.style.left = `${pct}%`;
  });

  const handleSeekClick = useCallback((e) => {
    if (!duration || !innerRef.current) return;
    const rect = innerRef.current.getBoundingClientRect();
    onSeek(clamp(((e.clientX - rect.left) / rect.width) * duration, 0, duration));
  }, [duration, onSeek]);

  const ticks = useMemo(() => {
    if (!duration) return [];
    const visible = duration / zoom;
    const step = visible <= 10 ? 1 : visible <= 30 ? 2 : visible <= 90 ? 5 : visible <= 180 ? 10 : 30;
    const out = [];
    for (let t = 0; t <= duration; t += step) out.push(Math.round(t));
    return out;
  }, [duration, zoom]);

  const getPlayhead = useCallback(() => videoRef?.current?.currentTime, [videoRef]);
  const dense = zoom > 3;

  return (
    <div className="tl-root">
      <div className="tl-toolbar">
        <span className="tl-title">Timeline</span>
        <button
          type="button"
          className={`tl-tool${snap ? ' is-on' : ''}`}
          onClick={() => setSnap((v) => !v)}
          aria-pressed={snap}
          title="Snap edges to other captions and the playhead (hold Alt to drag freely)"
        >
          <Magnet size={13} /> Snap
        </button>
        <button
          type="button"
          className="tl-tool"
          onClick={onSplit}
          disabled={!canSplit}
          title={canSplit ? 'Split the caption at the playhead (S)' : 'Put the playhead inside a caption, between two words, to split it'}
        >
          <Scissors size={13} /> Split
        </button>

        <span className="tl-spacer" />

        <div className="tl-zoom">
          <button type="button" onClick={() => setZoom((z) => Math.max(1, +(z - 0.5).toFixed(1)))} aria-label="Zoom out" title="Zoom out">
            <ZoomOut size={13} />
          </button>
          <input
            type="range" min="1" max="10" step="0.1" value={zoom}
            onChange={(e) => setZoom(parseFloat(e.target.value))}
            aria-label="Timeline zoom"
          />
          <button type="button" onClick={() => setZoom((z) => Math.min(10, +(z + 0.5).toFixed(1)))} aria-label="Zoom in" title="Zoom in">
            <ZoomIn size={13} />
          </button>
          <span className="tl-zoom-value">{zoom.toFixed(1)}×</span>
        </div>
      </div>

      <div ref={scrollRef} className="tl-scroll custom-scrollbar">
        <div ref={innerRef} className="tl-inner" style={{ width: `${zoom * 100}%` }}>
          <div className="tl-ruler" onClick={handleSeekClick}>
            {ticks.map((t) => (
              <span key={t} className="tl-tick" style={{ left: `${(t / duration) * 100}%` }}>
                <em>{fmtRuler(t, dense)}</em>
              </span>
            ))}
          </div>

          <div className="tl-tracks" onClick={handleSeekClick}>
            <div className="tl-track">
              <span className="tl-track-label">Captions</span>
              <CaptionTrack
                subtitles={subtitles}
                duration={duration}
                selectedId={selectedId}
                onSelect={onSelect}
                onCaptionDrag={onCaptionDrag}
                onCaptionDragEnd={onCaptionDragEnd}
                syncOffset={syncOffset}
                snap={snap}
                getPlayhead={getPlayhead}
              />
            </div>
            <div className="tl-track tl-track--audio">
              <span className="tl-track-label">Audio</span>
              <div className="tl-lane">
                <WaveformCanvas peaks={waveformPeaks} width={innerW} height={44} />
              </div>
            </div>
          </div>

          <div ref={playheadRef} className="tl-playhead" aria-hidden />
        </div>
      </div>
    </div>
  );
};

export default Timeline;
