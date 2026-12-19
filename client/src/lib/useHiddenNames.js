import { useState } from 'react';

function read(key) {
  try {
    const names = JSON.parse(localStorage.getItem(key));
    return new Set(Array.isArray(names) ? names : []);
  } catch { return new Set(); }
}

/** Names this person does not want to see, remembered in this browser. Names, because the keys of the CRM's team can change. */
export function useHiddenNames(userId) {
  const key = `chores-hidden-${userId}`;
  const [hidden, setHidden] = useState(() => read(key));
  const hide = (names) => {
    setHidden(new Set(names));
    try { localStorage.setItem(key, JSON.stringify([...names])); } catch { /* lasts until the page is reloaded */ }
  };
  return [hidden, hide];
}
