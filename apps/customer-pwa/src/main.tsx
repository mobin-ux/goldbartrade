import '@sharghi/ui/polyfills';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { watchForUpdates } from './app-update.js';
import { preloadScreens } from './router.js';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root not found');

/** Runs `next` once the first screen shows its figures (no placeholder left), or after 8 s at the latest. */
function afterFirstScreen(next: () => void): void {
  const started = Date.now();
  const check = () => {
    const drawn = document.querySelector('main') && !document.querySelector('.sg-skeleton');
    if (drawn || Date.now() - started > 8_000) next();
    else setTimeout(check, 250);
  };
  setTimeout(check, 500);
}

if (import.meta.env.PROD) {
  watchForUpdates();
  // On a slow line these would compete with the balances and prices the customer is waiting for.
  afterFirstScreen(() => {
    preloadScreens();
    // The offline copy of the app (vite-plugin-pwa writes sw.js; `injectRegister` is off for this).
    void navigator.serviceWorker?.register('/sw.js', { scope: '/' }).catch(() => undefined);
  });
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
