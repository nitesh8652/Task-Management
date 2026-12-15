import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

/** Loads a GET path, keeps the old data while reloading, and ignores stale answers. */
export function useLoad(path) {
  const [state, setState] = useState({ data: null, error: null });
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    try {
      const data = await api.get(path);
      if (request === latest.current) setState({ data, error: null });
    } catch (err) {
      if (request === latest.current) setState((s) => ({ ...s, error: err.message }));
    }
  }, [path]);

  useEffect(() => {
    reload();
    return () => { latest.current++; };
  }, [reload]);

  return { ...state, reload };
}
