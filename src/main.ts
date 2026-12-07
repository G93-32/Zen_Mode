import '@fontsource-variable/newsreader';
import '@fontsource-variable/public-sans';
import './styles.css';
import { mountLibrary } from './library';
import { mountReader } from './reader';
import { getSheet, saveSheet } from './store';
import { timer } from './timer';
import { toast } from './ui';

const app = document.getElementById('app')!;
// The reader restores its own position per sheet.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
let cleanup: (() => void) | null = null;
let routeId = 0;

const go = (hash: string) => {
  if (location.hash === hash) void route();
  else location.hash = hash;
};

async function route() {
  const id = ++routeId;
  cleanup?.();
  cleanup = null;
  const m = location.hash.match(/^#\/read\/([\w-]+)$/);
  if (m) {
    const sheet = await getSheet(m[1]);
    if (id !== routeId) return;
    if (sheet) {
      const opened = { ...sheet, opened: Date.now() };
      void saveSheet(opened);
      cleanup = mountReader(app, opened);
      return;
    }
    toast("That sheet isn't saved in this browser.");
    history.replaceState(null, '', '#/');
  }
  const c = await mountLibrary(app, go);
  if (id === routeId) cleanup = c;
  else c();
}

window.addEventListener('hashchange', () => void route());
void route();

if (import.meta.env.DEV) {
  // Lets the acceptance checks fast-forward the 25/5 timer.
  (window as unknown as { __zenTimer: typeof timer }).__zenTimer = timer;
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // Offline after the first visit.
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  });
}
