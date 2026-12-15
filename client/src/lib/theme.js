import { useSyncExternalStore } from 'react';

// <html data-theme> holds the current choice; public/theme.js sets it on page load.
const root = document.documentElement;
const listeners = new Set();

const getTheme = () => root.dataset.theme ?? 'system';
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** theme: 'light', 'dark' or 'system' */
export function setTheme(theme) {
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
  try { localStorage.setItem('theme', theme); } catch { /* lasts until the page is reloaded */ }
  listeners.forEach((listener) => listener());
}

export const useTheme = () => useSyncExternalStore(subscribe, getTheme);
