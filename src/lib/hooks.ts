import { useCallback, useEffect, useRef, useState } from 'react';
import { api, recent } from './api';

/** Load JSON from the API; `reload()` refetches. */
export function useApi<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!path);
  const seq = useRef(0);

  const reload = useCallback(async () => {
    if (!path) return;
    const n = ++seq.current;
    setLoading(true);
    try {
      const d = await api<T>(path);
      if (n === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (n === seq.current) setError((e as Error).message);
    } finally {
      if (n === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);

  useEffect(() => {
    const kept = path ? recent<T>(path) : null;
    if (kept) {
      seq.current++;
      setData(kept);
      setError(null);
      setLoading(false);
    } else reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload]);

  // The Android app says when it comes back to the front, so its pages are never old.
  useEffect(() => {
    window.addEventListener('zen:resume', reload);
    return () => window.removeEventListener('zen:resume', reload);
  }, [reload]);

  return { data, setData, error, loading, reload };
}

export function useMediaQuery(q: string) {
  const [match, setMatch] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const fn = () => setMatch(m.matches);
    m.addEventListener('change', fn);
    return () => m.removeEventListener('change', fn);
  }, [q]);
  return match;
}
