/** Short vibrations for what the finger did, where the phone has them (Android). iPhones ignore it. */
const PATTERN = { tap: 8, success: [14, 60, 22], error: [28, 50, 28] } as const;

export function haptic(kind: keyof typeof PATTERN): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  const p = PATTERN[kind];
  navigator.vibrate(typeof p === 'number' ? p : [...p]);
}
