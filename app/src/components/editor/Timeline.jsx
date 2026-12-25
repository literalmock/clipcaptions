/**
 * Timeline — the full width under the caption list and the canvas.
 *
 *   toolbar   Snap, Split at playhead · zoom out, zoom in, Fit
 *   labels    a fixed column naming each row (Caption, Audio)
 *   ruler     time labels, click to seek
 *   captions  caption clips: move, trim, word ticks (CaptionTrack)
 *   audio     waveform
 *
 * Zoom is pixels per second. It opens at a readable scale worked out from the
 * captions themselves (a typical caption gets ~110px), never tighter than
 * fitting the whole video, so short videos still fit and long ones scroll.
 *
 * The playhead reads the video element on the shared frame clock, like the
 * canvas does, so it glides instead of stepping at React's update rate.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, Scissors, Magnet, Maximize2 } from 'lucide-react';
import CaptionTrack from './CaptionTrack';
import { useFrame } from '../../editor/clock';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const WAVE_COLOR = 'rgba(96, 140, 210, 0.7)';
const TARGET_CLIP_PX = 110; // a typical caption should be about this wide
const MAX_PPS = 400;
const ZOOM_STEP = 1.25;
const WAVE_H = 40;

const fmtClock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const fmtRuler = (s, dense) => (dense ? `${fmtClock(s)}.${Math.floor((s % 1) * 10)}` : fmtClock(s));

const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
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

    // Thin bars with a gap, never wider than 3px, so a zoomed-in waveform
    // stays a waveform instead of turning into blocks.
    const barWidth = width / peaks.length;
    const drawW = clamp(barWidth * 0.6, 1, 3);
    const midY = height / 2;
    for (let i = 0; i < peaks.length; i++) {
      const barH = Math.max(1, peaks[i] * (midY - 2));
      ctx.fillRect(i * barWidth + (barWidth - drawW) / 2, midY - barH, drawW, barH * 2);
    }
  }, [peaks, width, height]);

  if (!peaks || !peaks.length) return <div className="tl-wave-empty" />;
  return <canvas ref={canvasRef} className="tl-wave" style={{ height }} />;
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
  const phTimeRef = useRef(null);
  const [viewW, setViewW] = useState(0);
  // Pixels per second the user chose with the zoom controls; null = the opening scale.
  const [userPps, setUserPps] = useState(null);
  const [snap, setSnap] = useState(true);

  // A different video starts again from its own opening scale.
  const [zoomFor, setZoomFor] = useState(duration);
  if (duration !== zoomFor) { setZoomFor(duration); setUserPps(null); }

  // Width of the visible area (not the scrolled content).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const obs = new ResizeObserver(() => setViewW(el.clientWidth));
    obs.observe(el);
    setViewW(el.clientWidth);
    return () => obs.disconnect();
  }, []);

  const fitPps = duration && viewW ? viewW / duration : 0;

  // A scale where captions can be read: the median caption gets ~TARGET_CLIP_PX.
  const readablePps = useMemo(() => {
    const lens = subtitles.map((s) => s.end - s.start).filter((d) => d > 0.05);
    const m = median(lens);
    return m ? clamp(TARGET_CLIP_PX / m, 30, 160) : 60;
  }, [subtitles]);

  // Opening scale: readable, but never tighter than fitting the whole video.
  const scale = userPps ?? (fitPps ? Math.max(fitPps, subtitles.length ? readablePps : fitPps) : 0);
  const innerW = duration && scale ? Math.max(viewW, duration * scale) : viewW;

  // Zoom keeping one moment (a time) under the same screen x.
  const zoomTo = useCallback((nextPps, anchorX) => {
    const el = scrollRef.current;
    if (!el || !duration || !fitPps) return;
    const next = clamp(nextPps, fitPps, Math.max(fitPps, MAX_PPS));
    const x = anchorX ?? el.clientWidth / 2;
    const tAtAnchor = (el.scrollLeft + x) / Math.max(viewW, duration * scale);
    setUserPps(next);
    requestAnimationFrame(() => {
      const w = Math.max(viewW, duration * next);
      el.scrollLeft = Math.max(0, tAtAnchor * w - x);
    });
  }, [duration, fitPps, scale, viewW]);

  // Ctrl/⌘ + wheel (and trackpad pinch) zooms around the pointer.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoomTo(scale * Math.exp(-e.deltaY * 0.004), e.clientX - rect.left);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [scale, zoomTo]);

  // Keep the playhead in view while playing.
  useEffect(() => {
    if (!isPlaying || !duration || !scrollRef.current) return;
    const container = scrollRef.current;
    const x = (currentTime / duration) * container.scrollWidth;
    const w = container.clientWidth;
    const sl = container.scrollLeft;
    if (x > sl + w * 0.85 || x < sl) {
      container.scrollTo({ left: Math.max(0, x - w * 0.25), behavior: 'smooth' });
    }
  }, [currentTime, duration, isPlaying]);

  const lastPct = useRef(-1);
  const lastSec = useRef(-1);
  useFrame(() => {
    const el = playheadRef.current;
    const v = videoRef?.current;
    if (!el || !duration) return;
    const t = v ? v.currentTime : currentTime;
    const pct = clamp((t / duration) * 100, 0, 100);
    if (Math.abs(pct - lastPct.current) >= 0.001) {
      lastPct.current = pct;
      el.style.left = `${pct}%`;
    }
    const sec = Math.floor(t);
    if (sec !== lastSec.current && phTimeRef.current) {
      lastSec.current = sec;
      phTimeRef.current.textContent = fmtClock(t);
    }
  });

  const handleSeekClick = useCallback((e) => {
    if (!duration || !innerRef.current) return;
    const rect = innerRef.current.getBoundingClientRect();
    onSeek(clamp(((e.clientX - rect.left) / rect.width) * duration, 0, duration));
  }, [duration, onSeek]);

  const ticks = useMemo(() => {
    if (!duration || !scale) return [];
    // Aim for a label roughly every 90px.
    const steps = [0.5, 1, 2, 5, 10, 15, 30, 60];
    const step = steps.find((s) => s * scale >= 90) ?? 120;
    const out = [];
    for (let t = 0; t <= duration + 1e-6; t += step) out.push(Math.round(t * 10) / 10);
    return out;
  }, [duration, scale]);

  const getPlayhead = useCallback(() => videoRef?.current?.currentTime, [videoRef]);
  const dense = scale >= 180;
  const atFit = !fitPps || scale <= fitPps * 1.001;

  return (
    <div className="tl-root">
      <div className="tl-toolbar">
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

        <div className="tl-zoom" role="group" aria-label="Timeline zoom">
          <button type="button" onClick={() => zoomTo(scale / ZOOM_STEP)} disabled={atFit} aria-label="Zoom out" title="Zoom out (Ctrl/⌘ + scroll)">
            <Minus size={14} />
          </button>
          <button type="button" onClick={() => zoomTo(scale * ZOOM_STEP)} disabled={scale >= MAX_PPS} aria-label="Zoom in" title="Zoom in (Ctrl/⌘ + scroll)">
            <Plus size={14} />
          </button>
          <button type="button" className="tl-fit" onClick={() => zoomTo(fitPps, 0)} disabled={atFit} title="Fit the whole video">
            <Maximize2 size={12} /> Fit
          </button>
        </div>
      </div>

      <div className="tl-body">
        <div className="tl-labels" aria-hidden>
          <span className="tl-label tl-label--ruler" />
          <span className="tl-label tl-label--captions">Caption</span>
          <span className="tl-label tl-label--audio">Audio</span>
        </div>

        <div ref={scrollRef} className="tl-scroll custom-scrollbar">
          <div ref={innerRef} className="tl-inner" style={{ width: innerW || '100%' }}>
            <div className="tl-ruler" onClick={handleSeekClick}>
              {ticks.map((t) => (
                <span key={t} className="tl-tick" style={{ left: `${(t / duration) * 100}%` }}>
                  <em>{fmtRuler(t, dense)}</em>
                </span>
              ))}
            </div>

            <div className="tl-tracks" onClick={handleSeekClick}>
              <div className="tl-track tl-track--captions">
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
                <div className="tl-lane tl-lane--audio">
                  <WaveformCanvas peaks={waveformPeaks} width={innerW} height={WAVE_H} />
                </div>
              </div>
            </div>

            <div ref={playheadRef} className="tl-playhead" aria-hidden>
              <span ref={phTimeRef} className="tl-ph-time">0:00</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Timeline;
