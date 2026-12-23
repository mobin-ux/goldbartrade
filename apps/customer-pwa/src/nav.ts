import { useRouter, useRouterState, type HistoryState } from '@tanstack/react-router';

/** What this app keeps with one history entry; it comes back when the customer goes back. */
interface EntryState {
  __TSR_index?: number;
  /** This tab was opened from home, so the entry under it is home. */
  overHome?: boolean;
  /** The list filter the customer had chosen here. */
  filter?: string;
}

export const entryState = (location: { state: unknown }): EntryState => (location.state ?? {}) as EntryState;
/** For `navigate({ state })`: the typed history state does not know our own fields. */
export const withEntry = (extra: EntryState): HistoryState => extra as HistoryState;

/** Back to the previous screen, or to `fallback` when the app was opened on this one. */
export function useGoBack(fallback: string): () => void {
  const router = useRouter();
  return () => {
    // Not `history.length`: that counts pages from before the app was opened.
    if (router.history.canGoBack()) router.history.back();
    else void router.navigate({ to: fallback, replace: true });
  };
}

/** A list filter that survives opening an entry and coming back, but not a fresh visit to the list. */
export function useEntryFilter(): [string | undefined, (value: string) => void] {
  const router = useRouter();
  const filter = useRouterState({ select: (s) => entryState(s.location).filter });
  const set = (value: string) => {
    const { href, state } = router.history.location;
    router.history.replace(href, { ...state, filter: value } as Parameters<typeof router.history.replace>[1]);
  };
  return [filter, set];
}

/* ───────── screen transitions ───────── */

export type ScreenMotion = 'none' | 'forward' | 'back' | 'fade';

const TABS: ReadonlySet<string> = new Set(['/', '/assets', '/transactions', '/account']);

interface Place {
  pathname: string;
  state: unknown;
}

/** A step deeper moves in from the inline end, back from the start; a tab or a replaced screen fades. */
export function motionBetween(from: Place | undefined, to: Place): ScreenMotion {
  // The trade menu is a sheet over home, with its own movement.
  if (!from || from.pathname === to.pathname || to.pathname === '/trade') return 'none';
  if (from.pathname === '/trade') return TABS.has(to.pathname) ? 'none' : 'forward';
  if (TABS.has(from.pathname) && TABS.has(to.pathname)) return 'fade';
  const a = entryState(from).__TSR_index ?? 0;
  const b = entryState(to).__TSR_index ?? 0;
  return b > a ? 'forward' : b < a ? 'back' : 'fade';
}

let pending: ScreenMotion = 'none';
export const screenMotion = {
  next(motion: ScreenMotion): void {
    pending = motion;
  },
  /** Read while the new screen draws. */
  current: (): ScreenMotion => pending,
  /** Used once: the same screen drawing again (loading, then loaded) stays still. */
  done(): void {
    pending = 'none';
  },
};
