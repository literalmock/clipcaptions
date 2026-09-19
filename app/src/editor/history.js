// Undo and redo for the caption document: the captions and the project style.
//
// It watches the two pieces of state rather than wrapping every setter, so each
// of the editor's many edit paths (typing, splitting, merging, dragging,
// template switches, tools) is undoable without being rewritten. A burst of
// changes with no pause longer than BURST_MS — a slider drag, a caption being
// dragged or resized — is one step.

import { useCallback, useEffect, useRef, useState } from 'react';

const BURST_MS = 450;
const LIMIT = 100;

export function useHistory({ subtitles, captionStyle, setSubtitles, setCaptionStyle, ready }) {
  const past = useRef([]);
  const future = useRef([]);
  const current = useRef(null);      // the document as of the last change
  const applying = useRef(false);    // the next change is our own undo/redo
  const burst = useRef(null);
  const [depth, setDepth] = useState({ undo: 0, redo: 0 });

  const sync = () => setDepth({ undo: past.current.length, redo: future.current.length });

  useEffect(() => {
    const doc = { subtitles, captionStyle };
    if (!ready) return;
    // What the editor opened with is where history starts.
    if (current.current === null) { current.current = doc; return; }
    if (applying.current) { applying.current = false; current.current = doc; return; }
    if (doc.subtitles === current.current.subtitles && doc.captionStyle === current.current.captionStyle) return;

    if (!burst.current) {
      past.current.push(current.current);
      if (past.current.length > LIMIT) past.current.shift();
      future.current = [];
      sync();
    }
    clearTimeout(burst.current);
    burst.current = setTimeout(() => { burst.current = null; }, BURST_MS);
    current.current = doc;
  }, [subtitles, captionStyle, ready]);

  const apply = useCallback((doc) => {
    const cur = current.current;
    const changes = doc.subtitles !== cur.subtitles || doc.captionStyle !== cur.captionStyle;
    clearTimeout(burst.current);
    burst.current = null;
    current.current = doc;
    if (!changes) return;
    applying.current = true;
    setSubtitles(doc.subtitles);
    setCaptionStyle(doc.captionStyle);
  }, [setSubtitles, setCaptionStyle]);

  const undo = useCallback(() => {
    if (!past.current.length || !current.current) return;
    future.current.push(current.current);
    apply(past.current.pop());
    sync();
  }, [apply]);

  const redo = useCallback(() => {
    if (!future.current.length || !current.current) return;
    past.current.push(current.current);
    apply(future.current.pop());
    sync();
  }, [apply]);

  useEffect(() => () => clearTimeout(burst.current), []);

  return { undo, redo, canUndo: depth.undo > 0, canRedo: depth.redo > 0 };
}
