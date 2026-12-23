import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';

/**
 * Which way a displayed figure just moved, for a second and a bit after it changes, else undefined.
 * Compares the formatted text: same digits and separators, so longer is larger, then by character.
 */
export function useChangeFlash(text: string | null): 'up' | 'down' | undefined {
  const previous = useRef(text);
  const [direction, setDirection] = useState<'up' | 'down' | undefined>(undefined);
  useEffect(() => {
    const before = previous.current;
    previous.current = text;
    if (before === null || text === null || before === text) return;
    setDirection(text.length === before.length ? (text > before ? 'up' : 'down') : text.length > before.length ? 'up' : 'down');
    const timer = setTimeout(() => setDirection(undefined), 1_200);
    return () => clearTimeout(timer);
  }, [text]);
  return direction;
}

/** Past a quarter of its height, or flicked faster than this (px per ms), a dragged sheet closes. */
const CLOSE_SHARE = 0.25;
const FLICK = 0.5;

/**
 * Pull a bottom sheet down by its handle or title to close it. The sheet follows the finger through
 * `--_drag` (used in its transform); let go early and it settles back. Buttons in the area still tap.
 */
export function useSheetDrag(sheet: RefObject<HTMLElement | null>, onClose: () => void, enabled = true) {
  const start = useRef<{ y: number; at: number; id: number } | null>(null);
  const move = (px: number) => sheet.current?.style.setProperty('--_drag', `${Math.max(0, px)}px`);
  const settle = (el: HTMLElement) => {
    el.removeAttribute('data-dragging');
    move(0);
  };
  if (!enabled) return {};
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (!e.isPrimary || e.button !== 0 || (e.target as Element).closest('button')) return;
      start.current = { y: e.clientY, at: e.timeStamp, id: e.pointerId };
      e.currentTarget.setPointerCapture?.(e.pointerId);
      sheet.current?.setAttribute('data-dragging', '');
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (start.current?.id === e.pointerId) move(e.clientY - start.current.y);
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const from = start.current;
      const el = sheet.current;
      if (!from || !el || from.id !== e.pointerId) return;
      start.current = null;
      const distance = e.clientY - from.y;
      const speed = distance / Math.max(1, e.timeStamp - from.at);
      if (distance > el.offsetHeight * CLOSE_SHARE || (distance > 24 && speed > FLICK)) {
        el.removeAttribute('data-dragging');
        move(el.offsetHeight);
        setTimeout(() => {
          onClose();
          // still open (the owner refused): bring it back
          requestAnimationFrame(() => settle(el));
        }, 160);
      } else {
        settle(el);
      }
    },
    onPointerCancel: () => {
      start.current = null;
      if (sheet.current) settle(sheet.current);
    },
  };
}
