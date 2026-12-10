/**
 * Runtime gaps on the oldest phones the apps support (iOS 14+), filled before anything renders.
 * Import once, first, from each app's entry: `import '@sharghi/ui/polyfills';`
 *
 * AbortSignal.timeout (Safari 16): react-aria calls it while an overlay (sheet, dialog) is open;
 * without it the overlay throws on iOS 14–15.
 */
if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout !== 'function') {
  AbortSignal.timeout = (ms: number): AbortSignal => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException('signal timed out', 'TimeoutError')), ms);
    return controller.signal;
  };
}

export {};
