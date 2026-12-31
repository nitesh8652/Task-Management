import { useSyncExternalStore } from 'react';

// Chrome and Edge announce once per page load that the app can be installed, maybe before
// React has rendered, so the event is kept here until someone presses the button.
let promptEvent = null;
let installed = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const listeners = new Set();
const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); // our button opens it instead of the browser's own banner
  promptEvent = e;
  installed = false;
  notify();
});
window.addEventListener('appinstalled', () => {
  promptEvent = null;
  installed = true;
  notify();
});

/** Opens the browser's install dialog. Returns false if this browser has none to open. */
export function promptInstall() {
  if (!promptEvent) return false;
  promptEvent.prompt();
  promptEvent = null; // works only once; the browser sends a new event if it is dismissed
  return true;
}

/** True when running as an installed app, or just installed from this page. */
export const useInstalled = () => useSyncExternalStore(subscribe, () => installed);

/** How to install by hand, for browsers that do not let a page open the dialog. */
export function installSteps() {
  if (!window.isSecureContext) {
    return 'Browsers only install apps from a secure address. Open this site with https:// and try again.';
  }
  const ua = navigator.userAgent;
  // An iPad says it is a Mac, but no Mac has a touch screen.
  if (/iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) {
    return 'Open the browser’s Share menu and choose “Add to Home Screen”.';
  }
  if (/Android/.test(ua)) return 'Open the browser’s menu and choose “Install app” or “Add to Home screen”.';
  if (/Firefox/.test(ua)) {
    return 'Firefox may not offer this on your computer. Open this site in Chrome or Edge and choose “Install app” there.';
  }
  if (/Macintosh/.test(ua) && !/Chrome/.test(ua)) return 'In Safari, open the File menu and choose “Add to Dock”.';
  return 'Open the browser’s menu and look for “Install”. In Chrome it is under “Cast, save and share”, in Edge under “Apps”. If the app is already installed, open it from your desktop or Start menu.';
}
