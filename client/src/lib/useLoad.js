import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

/** Loads a GET path, keeps the old data while reloading, and ignores stale answers. loadFrom: the same data from another address. */
export function useLoad(path) {
  const [state, setState] = useState({ data: null, error: null });
  const latest = useRef(0);

  const loadFrom = useCallback(async (address) => {
    const request = ++latest.current;
    try {
      const data = await api.get(address);
      if (request === latest.current) setState({ data, error: null });
    } catch (err) {
      if (request === latest.current) setState((s) => ({ ...s, error: err.message }));
    }
  }, []);
  const reload = useCallback(() => loadFrom(path), [loadFrom, path]);

  useEffect(() => {
    reload();
    return () => { latest.current++; };
  }, [reload]);

  return { ...state, reload, loadFrom };
}
