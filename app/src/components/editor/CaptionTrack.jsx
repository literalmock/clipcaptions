import { useEffect, useRef, useState } from 'react';

const MIN_LEN = 0.15;
const SNAP_PX = 8;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// The nearest target within `range` seconds of `t`, or `t` itself.
const snapTo = (t, targets, range) => {
  let best = t;
  let bestD = range;
  for (const x of targets) {
    const d = Math.abs(x - t);
    if (d < bestD) { best = x; bestD = d; }
  }
  return best;
};

/**
 * Caption clips on the timeline: drag the body to move, an edge to trim.
 * Every mousemove reports where the drag is now through onCaptionDrag
 * ({ id, mode: 'move' | 'start' | 'end', time }); onCaptionDragEnd marks its end.
 * With `snap` on, an edge that comes within SNAP_PX of a neighbouring
 * caption's edge or the playhead lands on it exactly.
 */
const CaptionTrack = ({ subtitles, duration, selectedId, onSelect, onCaptionDrag, onCaptionDragEnd, syncOffset = 0, snap = true, getPlayhead }) => {
  const laneRef = useRef(null);
  const [drag, setDrag] = useState(null);

  useEffect(() => {
    if (!drag) return;

    const onMove = (e) => {
      const lane = laneRef.current;
      if (!lane || !duration) return;

      const w = lane.clientWidth || 1;
      const delta = ((e.clientX - drag.sx) / w) * duration;
      const range = snap && !e.altKey ? (SNAP_PX / w) * duration : 0;
      const targets = drag.targets;
      const s = (t) => (range ? snapTo(t, targets, range) : t);

      if (drag.mode === 'move') {
        const len = drag.oe - drag.os;
        let start = drag.os + delta;
        // Whichever edge is closer to a target decides where the clip lands.
        const byStart = s(start) - start;
        const byEnd = s(start + len) - (start + len);
        if (byStart || byEnd) start += Math.abs(byStart) <= Math.abs(byEnd) && byStart ? byStart : byEnd;
        start = clamp(start, 0, Math.max(0, duration - len));
        onCaptionDrag({ id: drag.id, mode: 'move', time: start });
      } else if (drag.mode === 'left') {
        onCaptionDrag({ id: drag.id, mode: 'start', time: clamp(s(drag.os + delta), 0, drag.oe - MIN_LEN) });
      } else {
        onCaptionDrag({ id: drag.id, mode: 'end', time: clamp(s(drag.oe + delta), drag.os + MIN_LEN, duration) });
      }
    };

    const onUp = () => { setDrag(null); onCaptionDragEnd?.(); };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [drag, duration, onCaptionDrag, onCaptionDragEnd, snap]);

  const begin = (e, id, mode, sub) => {
    e.stopPropagation();
    e.preventDefault();
    onSelect(id);
    // Snap targets are fixed for the length of the drag: the other captions'
    // edges, and the playhead where it stood when the drag began.
    const targets = subtitles.filter((o) => o.id !== id).flatMap((o) => [o.start, o.end]);
    const ph = getPlayhead?.();
    if (Number.isFinite(ph)) targets.push(ph);
    setDrag({ id, mode, sx: e.clientX, os: sub.start, oe: sub.end, targets });
  };

  return (
    <div ref={laneRef} className="tl-lane tl-lane--captions">
      {subtitles.map((sub) => {
        if (!duration) return null;
        const visualStart = Math.max(0, sub.start + syncOffset);
        const visualEnd = Math.max(0, sub.end + syncOffset);
        const left = (visualStart / duration) * 100;
        const w = ((visualEnd - visualStart) / duration) * 100;
        const active = selectedId === sub.id;
        const words = Array.isArray(sub.words) ? sub.words : [];
        const len = Math.max(visualEnd - visualStart, 0.001);

        return (
          <div
            key={sub.id}
            className={`tl-clip${active ? ' is-selected' : ''}${drag?.id === sub.id ? ' is-dragging' : ''}`}
            style={{ left: `${left}%`, width: `${Math.max(0.6, w)}%` }}
            onMouseDown={(e) => begin(e, sub.id, 'move', sub)}
            title={`${sub.text}\n${visualStart.toFixed(2)}s – ${visualEnd.toFixed(2)}s`}
          >
            <span className="tl-clip-label">{sub.text}</span>
            {/* A tick where each word after the first begins. */}
            <span className="tl-clip-ticks" aria-hidden>
              {words.slice(1).map((wd, i) => (
                <i key={i} style={{ left: `${((wd.start + syncOffset - visualStart) / len) * 100}%` }} />
              ))}
            </span>
            <span className="tl-clip-handle l" onMouseDown={(e) => begin(e, sub.id, 'left', sub)} />
            <span className="tl-clip-handle r" onMouseDown={(e) => begin(e, sub.id, 'right', sub)} />
          </div>
        );
      })}
    </div>
  );
};

export default CaptionTrack;
