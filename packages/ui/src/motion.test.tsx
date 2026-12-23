import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionSheet, PriceTile } from './index.js';

describe('motion', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('marks a price that rose or fell for a moment, and not the first one shown', () => {
    const tile = (price: string | null) => <PriceTile icon={null} name="x" price={price} unit="u" change={null} />;
    const { rerender, container } = render(tile(null));
    const flash = () => container.querySelector('.sg-price-tile__price')?.getAttribute('data-flash');
    rerender(tile('۹۹۹٬۰۰۰'));
    expect(flash()).toBeNull();
    rerender(tile('۱٬۰۰۰٬۰۰۰'));
    expect(flash()).toBe('up');
    act(() => vi.advanceTimersByTime(1_300));
    expect(flash()).toBeNull();
    rerender(tile('۹۹۸٬۰۰۰'));
    expect(flash()).toBe('down');
  });

  it('a busy sheet cannot be closed by its button, by Escape or by pulling it down', () => {
    const onClose = vi.fn();
    const sheet = (busy: boolean) => (
      <ActionSheet isOpen busy={busy} title="t" closeLabel="close" onClose={onClose}>
        body
      </ActionSheet>
    );
    const pull = () => {
      const area = document.querySelector('.sg-action-sheet__drag')!;
      fireEvent.pointerDown(area, { pointerId: 1, isPrimary: true, button: 0, clientY: 0 });
      fireEvent.pointerUp(area, { pointerId: 1, isPrimary: true, button: 0, clientY: 400 });
      act(() => vi.advanceTimersByTime(200));
    };
    const { rerender } = render(sheet(true));
    fireEvent.click(screen.getByRole('button', { name: 'close' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    pull();
    expect(onClose).not.toHaveBeenCalled();
    rerender(sheet(false));
    pull();
    expect(onClose).toHaveBeenCalledOnce();
  });
});
