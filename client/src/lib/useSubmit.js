import { useState } from 'react';

/** Wraps an async action with busy and error state. */
export function useSubmit(action) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(...args) {
    setBusy(true);
    setError(null);
    try {
      await action(...args);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return { submit, busy, error };
}
