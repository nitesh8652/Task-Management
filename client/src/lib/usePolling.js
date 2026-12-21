import { useEffect } from 'react';

/** Loads again every minute, or every `ms`, while `active` and the page is visible. */
export function usePolling(reload, active, ms = 60_000) {
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => { if (!document.hidden) reload(); }, ms);
    return () => clearInterval(timer);
  }, [reload, active, ms]);
}
