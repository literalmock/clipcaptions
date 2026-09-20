// Follows one video until it is transcribed. Polls only while it has to: it
// stops on completion or failure, and pauses while the tab is in the
// background, where nobody is watching the answer.

import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../api/axios';

const INTERVAL_MS = 2500;

export function useVideoStatus(videoId, { enabled = true, onDone } = {}) {
  const [video, setVideo] = useState(null);
  const [error, setError] = useState(null);
  const onDoneRef = useRef(onDone);
  useEffect(() => { onDoneRef.current = onDone; });

  const fetchOnce = useCallback(async () => {
    if (!videoId) return null;
    try {
      const { data } = await api.get(`/video/status/${videoId}`);
      setVideo(data.video);
      setError(null);
      return data.video;
    } catch (err) {
      setError(err.response?.data?.message || 'Lost contact with the server');
      return null;
    }
  }, [videoId]);

  useEffect(() => {
    if (!videoId || !enabled) return;
    let timer = null;
    let stopped = false;

    const settled = (v) => v?.status === 'completed' || v?.status === 'failed';

    const tick = async () => {
      if (stopped || document.hidden) return schedule();
      const v = await fetchOnce();
      if (stopped) return;
      if (settled(v)) { onDoneRef.current?.(v); return; }
      schedule();
    };
    const schedule = () => { timer = setTimeout(tick, INTERVAL_MS); };

    // A tab brought back to the front should not wait out the interval.
    const onVisible = () => { if (!document.hidden && !stopped) { clearTimeout(timer); tick(); } };
    document.addEventListener('visibilitychange', onVisible);
    tick();

    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [videoId, enabled, fetchOnce]);

  return { video, error, refresh: fetchOnce };
}
