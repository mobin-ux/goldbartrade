/** Screens with nothing typed or half done, so a reload there loses nothing. */
const SAFE_PATHS: ReadonlySet<string> = new Set(['/', '/assets', '/transactions', '/account']);
const CHECK_EVERY_MS = 60 * 60_000;

/**
 * An installed app stays open for days. Ask for a new version when it comes back to the front (at
 * most hourly), and once the new one has taken over, load it on the next return to a plain tab —
 * never in the middle of an order or a form.
 */
export function watchForUpdates(reload: () => void = () => window.location.reload()): void {
  const sw = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker;
  if (!sw) return;
  const hadVersion = Boolean(sw.controller);
  let updated = false;
  let checkedAt = Date.now();
  sw.addEventListener('controllerchange', () => {
    // The very first install also takes control; the page is already that version.
    updated = hadVersion;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (updated && navigator.onLine && SAFE_PATHS.has(window.location.pathname) && !document.querySelector('[role="dialog"],[role="alertdialog"]')) {
      reload();
      return;
    }
    if (Date.now() - checkedAt < CHECK_EVERY_MS) return;
    checkedAt = Date.now();
    void sw.getRegistration().then((r) => r?.update()).catch(() => undefined);
  });
}
