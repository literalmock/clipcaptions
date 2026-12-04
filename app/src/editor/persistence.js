// Keeps the editor's captions and style saved without anyone pressing a key.
//
// Edits used to persist only on ⌘S or an HD export, so Back threw away
// everything since the last one. Now every change is saved once the editing
// settles, one request at a time, and the newest state always wins: a change
// made while a save is in flight is saved again straight after it.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../api/axios';
import { normalizeSubtitle, normalizeToLatin, subtitlesToSrt } from '../utils/subtitles';

const SETTLE_MS = 800;
const RETRY_MS = 4000;

/** The body /video/save-subtitles expects, built the one way every save uses. */
export function buildSavePayload(videoId, subtitles, captionStyle) {
  const normalized = subtitles
    .map((s, i) => normalizeSubtitle({ ...s, id: i + 1, text: normalizeToLatin(s.text) }, i))
    .sort((a, b) => a.start - b.start);
  return { videoId, subtitles: normalized, srt: subtitlesToSrt(normalized), captionStyle };
}

const STORED_BEFORE_MIGRATION = 'stored-before-migration';
const keyOf = (subtitles, captionStyle) => JSON.stringify([subtitles, captionStyle ?? null]);

/**
 * `baseline` names the version of the document the server holds. Changing it
 * (a re-transcribe reloaded what the worker wrote) makes the document on
 * screen the saved one, so autosave never writes an older copy back over it.
 *
 * @returns {{ status: 'saved'|'unsaved'|'saving'|'error', flush: () => Promise<boolean> }}
 *   `flush` saves now if anything is pending and resolves true once the
 *   server holds the latest state.
 */
export function useAutosave({ videoId, captions, captionStyle, ready, migrated = false, baseline = 0 }) {
  const docKey = useMemo(() => keyOf(captions, captionStyle), [captions, captionStyle]);

  // What the server holds. The document the editor opened with is already
  // saved, unless loading migrated it: then the server holds an older shape
  // that matches nothing the editor can show, so the document starts unsaved.
  const [savedKey, setSavedKey] = useState(null);
  if (ready && savedKey === null) setSavedKey(migrated ? STORED_BEFORE_MIGRATION : docKey);
  const [baselineSeen, setBaselineSeen] = useState(baseline);
  if (baseline !== baselineSeen) {
    setBaselineSeen(baseline);
    if (ready) setSavedKey(docKey);
  }
  const [request, setRequest] = useState('idle'); // idle | saving | error

  // Callbacks run outside render, so they read the latest values from refs.
  const latestRef = useRef({ captions, captionStyle, key: docKey });
  const savedKeyRef = useRef(null);
  const inflightRef = useRef(null);
  const timerRef = useRef(null);
  const retryRef = useRef(null);

  useEffect(() => { latestRef.current = { captions, captionStyle, key: docKey }; });
  // saveNow sets the ref with the state; this catches the first load and a
  // new baseline, both of which set only the state.
  useEffect(() => { savedKeyRef.current = savedKey; }, [savedKey]);

  const dirty = useCallback(
    () => savedKeyRef.current !== null && latestRef.current.key !== savedKeyRef.current,
    [],
  );

  // Saves until the server holds the newest state, or a request fails.
  const saveNow = useCallback(async () => {
    if (!videoId) return true;
    if (inflightRef.current) await inflightRef.current;

    while (dirty()) {
      const { captions: s, captionStyle: c, key } = latestRef.current;
      setRequest('saving');
      const run = api.post('/video/save-subtitles', buildSavePayload(videoId, s, c)).then(
        () => { savedKeyRef.current = key; setSavedKey(key); return true; },
        () => false,
      );
      inflightRef.current = run;
      const ok = await run;
      inflightRef.current = null;
      if (!ok) {
        setRequest('error');
        clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => retryRef.current?.(), RETRY_MS);
        return false;
      }
    }
    setRequest('idle');
    return true;
  }, [videoId, dirty]);
  useEffect(() => { retryRef.current = saveNow; }, [saveNow]);

  // Save once the editing settles. An undo back to the saved state cancels it.
  useEffect(() => {
    if (savedKey === null) return;
    clearTimeout(timerRef.current);
    if (docKey === savedKey) return;
    timerRef.current = setTimeout(() => { saveNow(); }, SETTLE_MS);
  }, [docKey, savedKey, saveNow]);

  const flush = useCallback(() => {
    clearTimeout(timerRef.current);
    return saveNow();
  }, [saveNow]);

  // Closing or reloading the tab while the server is behind.
  useEffect(() => {
    const onBeforeUnload = (e) => {
      if (!dirty() && !inflightRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    const onOnline = () => { if (dirty()) saveNow(); };
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('online', onOnline);
    };
  }, [dirty, saveNow]);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const status = request === 'saving' ? 'saving'
    : request === 'error' ? 'error'
    : savedKey !== null && docKey !== savedKey ? 'unsaved'
    : 'saved';

  return { status, flush };
}
