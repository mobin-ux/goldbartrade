import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

// The manager assumes a connection until an event says otherwise; an app opened offline has to know at once.
if (typeof navigator !== 'undefined' && navigator.onLine === false) onlineManager.setOnline(false);

const subscribe = (notify: () => void) => onlineManager.subscribe(notify);
const isOnline = () => onlineManager.isOnline();

/**
 * Whether the phone has a connection (brief §15.4: a clear offline state, no trading while offline).
 * Offline, reads wait and refetch by themselves on reconnect; writes are refused, never queued.
 */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, isOnline, () => true);
}
