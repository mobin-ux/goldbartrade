import type { DeviceBrowser, DeviceSystem } from '@sharghi/contracts';

/**
 * Names a sign-in for Security.dc.html's device list ("Chrome روی Android") from its user agent.
 * Only these two words leave the server; the raw user agent is never shown to the customer.
 * Order matters: Edge, Samsung and Opera also say "Chrome", and Chrome says "Safari".
 */
export function browserOf(userAgent: string | null): DeviceBrowser {
  const ua = userAgent ?? '';
  if (/\bEdg(e|A|iOS)?\//.test(ua)) return 'EDGE';
  if (/SamsungBrowser\//.test(ua)) return 'SAMSUNG';
  if (/\b(OPR|OPiOS|Opera)\//.test(ua)) return 'OPERA';
  if (/\b(Firefox|FxiOS)\//.test(ua)) return 'FIREFOX';
  if (/\b(Chrome|CriOS|Chromium)\//.test(ua)) return 'CHROME';
  if (/\bSafari\//.test(ua) && /\bVersion\//.test(ua)) return 'SAFARI';
  return 'OTHER';
}

export function systemOf(userAgent: string | null): DeviceSystem {
  const ua = userAgent ?? '';
  if (/Android/i.test(ua)) return 'ANDROID';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'IOS';
  if (/Windows/i.test(ua)) return 'WINDOWS';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'MACOS';
  if (/Linux|CrOS/i.test(ua)) return 'LINUX';
  return 'OTHER';
}
