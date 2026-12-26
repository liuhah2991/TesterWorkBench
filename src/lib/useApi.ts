/** 轻量数据请求 hook（不引入 TanStack Query）。 */
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';

export function useApi<T>(url: string | null, deps: (string | number | null | undefined)[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const depKey = deps.join('|');

  const refresh = useCallback(() => setTick((v) => v + 1), []);

  useEffect(() => {
    let alive = true;
    if (!url) {
      setLoading(false);
      setData(null);
      return;
    }
    setLoading(true);
    setError('');
    api.get<T>(url)
      .then((result) => { if (alive) setData(result); })
      .catch((err: Error) => { if (alive) setError(err.message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, depKey, tick]);

  return { data, loading, error, refresh, setData };
}
