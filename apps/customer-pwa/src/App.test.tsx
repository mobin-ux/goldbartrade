import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { createAppRouter } from './router.js';

describe('customer-pwa smoke', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          status: 'ok',
          service: 'api',
          version: '0.0.0',
          time: new Date().toISOString(),
        }),
      ),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders the 5-tab bottom nav and no banner while the server is up', async () => {
    const router = createAppRouter(createMemoryHistory({ initialEntries: ['/'] }));
    render(<App router={router} />);

    const nav = await screen.findByRole('navigation');
    for (const label of ['خانه', 'دارایی‌ها', 'معامله', 'تراکنش‌ها', 'حساب']) {
      expect(nav.textContent).toContain(label);
    }
    expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe('خانه');
    expect(screen.queryByText('سامانه در دسترس است')).toBeNull();
  });
});
