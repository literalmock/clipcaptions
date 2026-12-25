import { useCallback, useEffect, useState } from 'react';
import api from '../../api/axios';

/**
 * GET an admin endpoint. Returns { data, loading, error, reload }.
 * State is only set when a request settles; `loading` is derived from whether the
 * last settled response belongs to the current url and reload count.
 */
export function useAdminData(url) {
  const [tick, setTick] = useState(0);
  const [res, setRes] = useState({ key: null, data: null, error: null });
  const key = `${url}#${tick}`;

  useEffect(() => {
    if (!url) return undefined;
    let live = true;
    api.get(url)
      .then(({ data }) => { if (live) setRes({ key, data, error: null }); })
      .catch((err) => { if (live) setRes((r) => ({ key, data: r.data, error: err.response?.data?.message || err.message })); });
    return () => { live = false; };
  }, [url, key]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data: res.data, error: res.key === key ? res.error : null, loading: res.key !== key, reload };
}
