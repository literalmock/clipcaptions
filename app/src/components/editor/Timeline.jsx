/**
 * Timeline.jsx — Full professional timeline with:
 *   - Canvas waveform (500-bar amplitude bars)
 *   - Caption blocks as colored rectangles
 *   - rAF-driven smooth playhead (never lags)
 *   - Time ruler with smart tick density
 *   - Click-to-seek
 *   - Zoom slider (1x → 10x)
 *   - Auto-scroll: playhead stays visible during playback
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, Scissors, MousePointer2 } from 'lucide-react';
import CaptionTrack from './CaptionTrack';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const fmtRuler = (s, dense) => {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  if (!dense) return `${m}:${String(sec).padStart(2, '0')}`;
  const ms = Math.floor((s % 1) * 10); // tenths
  return `${m}:${String(sec).padStart(2, '0')}.${ms}`;
};

// ── Waveform canvas ──────────────────────────────────────────────────────────

const WaveformCanvas = ({ peaks, width, height }) => {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !peaks || !peaks.length) return;

    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);

    const barWidth  = width / peaks.length;
    const barGap    = Math.max(0.5, barWidth * 0.15);
    const midY      = height / 2;

    // Gradient fill
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0,   'rgba(74, 222, 128, 0.90)');
    grad.addColorStop(0.5, 'rgba(74, 222, 128, 0.55)');
    grad.addColorStop(1,   'rgba(74, 222, 128, 0.15)');
    ctx.fillStyle = grad;

    for (let i = 0; i < peaks.length; i++) {
      const peak = peaks[i];
      const barH  = Math.max(1, peak * midY);
      const x     = i * barWidth + barGap / 2;
      const w     = Math.max(1, barWidth - barGap);
      // Mirror top + bottom
      ctx.fillRect(x, midY - barH, w, barH);
      ctx.fillRect(x, midY, w, barH * 0.45);
    }
  }, [peaks, width, height]);

  if (!peaks || !peaks.length) {
    // Flat placeholder — looks like silence, not an error
    return (
      <div style={{ width: '100%', height, display: 'flex', alignItems: 'center', padding: '0 8px' }}>
        <div style={{
          width: '100%', height: 2,
          background: 'linear-gradient(90deg, var(--border) 0%, rgba(255,255,255,0.06) 50%, var(--border) 100%)',
          borderRadius: 1,
        }} />
      </div>
    );
  }


  return (
    <canvas
      ref={canvasRef}
      style={{ display: 'block', width: '100%', height: '100%' }}
    />
  );
};

// ── Timeline ─────────────────────────────────────────────────────────────────

const Timeline = ({
  subtitles,
  duration,
  currentTime,
  isPlaying,
  selectedId,
  waveformPeaks = [],
  onSelect,
  onUpdateSubtitle,
  onSeek,
  syncOffset = 0,
}) => {
  const trackRef     = useRef(null);
  const scrollRef    = useRef(null);
  const playheadRef  = useRef(null);
  const innerRef     = useRef(null);
  const [zoom, setZoom] = useState(1);
  const [innerW, setInnerW] = useState(800); // actual pixel width of inner container

  // Measure inner container width so the waveform canvas can fill it exactly
  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const obs = new ResizeObserver(() => setInnerW(el.clientWidth));
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Auto-scroll: keep playhead in view during playback
  useEffect(() => {
    if (!isPlaying || !duration || !scrollRef.current) return;
    const container  = scrollRef.current;
    const playheadPx = (currentTime / duration) * container.scrollWidth;
    const viewW      = container.clientWidth;
    const sl         = container.scrollLeft;
    if (playheadPx > sl + viewW * 0.8 || playheadPx < sl) {
      container.scrollTo({ left: Math.max(0, playheadPx - viewW / 2), behavior: 'smooth' });
    }
  }, [currentTime, duration, isPlaying]);

  // Keep a ref to currentTime so the rAF loop can read the LIVE value
  // without being a stale closure (the [duration] dep doesn't include currentTime).
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime; // updated synchronously every render

  // rAF-driven playhead — reads via ref so never stale
  useEffect(() => {
    const playhead = playheadRef.current;
    if (!playhead) return;
    let raf;
    const tick = () => {
      if (duration > 0) {
        playhead.style.left = `${(currentTimeRef.current / duration) * 100}%`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [duration]);

  // Unified seek handler: accounts for scroll offset inside the zoomed container
  const handleSeekClick = useCallback((e) => {
    if (!duration || !scrollRef.current || !innerRef.current) return;
    // innerRef is the full zoomed-width container — its rect.left is the actual left edge
    const innerRect = innerRef.current.getBoundingClientRect();
    // clientX minus the inner div's left edge gives absolute pixel position in zoomed space
    const x = e.clientX - innerRect.left;
    // innerRect.width is the full scrollable width at current zoom
    const time = clamp((x / innerRect.width) * duration, 0, duration);
    onSeek(time);
  }, [duration, onSeek]);

  // Ruler ticks
  const ticks = useMemo(() => {
    if (!duration) return [];
    const visibleDur = duration / zoom;
    const step = visibleDur <= 10 ? 1 : visibleDur <= 30 ? 2 : visibleDur <= 90 ? 5 : visibleDur <= 180 ? 10 : 30;
    const result = [];
    for (let t = 0; t <= duration; t += step) result.push(Math.round(t));
    return result;
  }, [duration, zoom]);

  const dense = zoom > 3;
  const playheadPct = duration ? (currentTime / duration) * 100 : 0;

  return (
    <div
      className="bg-surface-800 border-t border-surface-700 shrink-0 flex flex-col select-none"
      style={{ height: 'var(--timeline-h, 180px)', borderTop: '1px solid var(--border)', background: 'var(--bg-primary)' }}
    >
      {/* ── Toolbar ─────────────────────────────────────────────────────── */}
      <div
        className="flex items-center justify-between px-3 shrink-0"
        style={{
          height: 32,
          background: 'var(--bg-secondary)',
          borderBottom: '1px solid var(--border)',
        }}
      >
        <div className="flex items-center gap-1.5">
          <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            Timeline
          </span>
          <div style={{ width: 1, height: 12, background: 'var(--border)', margin: '0 4px' }} />
          <button
            style={{ color: 'var(--text-muted)', padding: '3px 5px', borderRadius: 4, cursor: 'pointer', background: 'none', border: 'none', display: 'flex', alignItems: 'center' }}
            title="Select (V)"
            className="hover:bg-surface-700 transition-colors"
          >
            <MousePointer2 style={{ width: 12, height: 12 }} />
          </button>
          <button
            style={{ color: 'var(--text-muted)', padding: '3px 5px', borderRadius: 4, cursor: 'pointer', background: 'none', border: 'none', display: 'flex', alignItems: 'center' }}
            title="Split (S)"
            className="hover:bg-surface-700 transition-colors"
          >
            <Scissors style={{ width: 12, height: 12 }} />
          </button>
        </div>

        {/* Zoom control */}
        <div className="flex items-center gap-1.5" style={{ background: 'var(--bg-primary)', borderRadius: 8, padding: '3px 8px', border: '1px solid var(--border)' }}>
          <button
            onClick={() => setZoom(z => Math.max(1, parseFloat((z - 0.5).toFixed(1))))}
            style={{ color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', padding: 2 }}
            title="Zoom Out"
          >
            <ZoomOut style={{ width: 12, height: 12 }} />
          </button>
          <input
            type="range" min="1" max="10" step="0.1"
            value={zoom}
            onChange={e => setZoom(parseFloat(e.target.value))}
            style={{ width: 80, height: 3, accentColor: 'var(--accent)', cursor: 'pointer' }}
          />
          <button
            onClick={() => setZoom(z => Math.min(10, parseFloat((z + 0.5).toFixed(1))))}
            style={{ color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', padding: 2 }}
            title="Zoom In"
          >
            <ZoomIn style={{ width: 12, height: 12 }} />
          </button>
          <span style={{ fontSize: 10, color: 'var(--text-muted)', minWidth: 28, textAlign: 'right' }}>
            {zoom.toFixed(1)}×
          </span>
        </div>
      </div>

      {/* ── Scrollable inner ─────────────────────────────────────────────── */}
      <div
        ref={scrollRef}
        style={{ flex: 1, overflowX: 'auto', overflowY: 'hidden', position: 'relative' }}
        className="custom-scrollbar"
      >
        {/* The zoomed inner container */}
        <div
          ref={innerRef}
          style={{ width: `${zoom * 100}%`, height: '100%', display: 'flex', flexDirection: 'column', position: 'relative', minWidth: '100%' }}
        >
          {/* ── Ruler ──────────────────────────────────────────────────── */}
          <div
            onClick={handleSeekClick}
            style={{
              position: 'relative', height: 20, flexShrink: 0,
              background: 'var(--bg-primary)',
              borderBottom: '1px solid var(--border)',
              cursor: 'pointer', overflow: 'hidden',
            }}
          >
            {ticks.map(t => (
              <span
                key={t}
                style={{
                  position: 'absolute', top: 3, transform: 'translateX(-50%)',
                  left: `${(t / duration) * 100}%`,
                  fontSize: 9, color: 'var(--text-muted)', userSelect: 'none',
                  whiteSpace: 'nowrap',
                }}
              >
                {fmtRuler(t, dense)}
              </span>
            ))}
            {ticks.map(t => (
              <div
                key={`tick-${t}`}
                style={{
                  position: 'absolute', top: 0, bottom: 0, width: 1,
                  left: `${(t / duration) * 100}%`,
                  background: 'var(--border)',
                  pointerEvents: 'none',
                }}
              />
            ))}
            {/* Ruler playhead */}
            <div style={{
              position: 'absolute', top: 0, bottom: 0, width: 2,
              left: `${playheadPct}%`,
              background: 'var(--accent)', zIndex: 20, pointerEvents: 'none',
            }} />
          </div>

          {/* ── Tracks area ─────────────────────────────────────────────── */}
          <div
            ref={trackRef}
            style={{ flex: 1, position: 'relative', cursor: 'crosshair' }}
            onClick={handleSeekClick}
          >
            {/* Waveform track */}
            <div style={{ height: 60, position: 'relative', margin: '4px 0 0' }}>
              <div style={{
                position: 'absolute', top: 0, left: 0,
                fontSize: 8, color: 'var(--text-muted)', fontWeight: 600,
                padding: '2px 6px', textTransform: 'uppercase', letterSpacing: '0.06em',
                pointerEvents: 'none', zIndex: 5,
              }}>
                Audio
              </div>
              <div style={{ width: '100%', height: '100%' }}>
                <WaveformCanvas peaks={waveformPeaks} width={innerW} height={60} />
              </div>
            </div>

            {/* Caption track */}
            <div style={{ marginTop: 4 }}>
              <div style={{
                fontSize: 8, color: 'var(--text-muted)', fontWeight: 600,
                padding: '0 6px 2px', textTransform: 'uppercase', letterSpacing: '0.06em',
              }}>
                Captions
              </div>
              <CaptionTrack
                subtitles={subtitles}
                duration={duration}
                selectedId={selectedId}
                onSelect={onSelect}
                onUpdateSubtitle={onUpdateSubtitle}
                syncOffset={syncOffset}
              />
            </div>

            {/* Playhead line */}
            <div
              ref={playheadRef}
              style={{
                position: 'absolute', top: 0, bottom: 0, width: 2,
                left: `${playheadPct}%`,
                background: 'var(--accent)',
                zIndex: 20, pointerEvents: 'none',
                willChange: 'left',
                boxShadow: '0 0 6px rgba(74,222,128,0.6)',
              }}
            >
              {/* Playhead scrubber head */}
              <div style={{
                position: 'absolute', top: -1, left: '50%', transform: 'translateX(-50%)',
                width: 10, height: 10,
                background: 'var(--accent)',
                borderRadius: '2px 2px 50% 50%',
                boxShadow: '0 0 8px rgba(74,222,128,0.8)',
              }} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Timeline;
