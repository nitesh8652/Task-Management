import { useEffect } from 'react';

/** Loads again every minute while `active` and the page is visible. */
export function usePolling(reload, active) {
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => { if (!document.hidden) reload(); }, 60_000);
    return () => clearInterval(timer);
  }, [reload, active]);
}
