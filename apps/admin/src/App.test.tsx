import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { createAppRouter } from './router.js';

describe('admin smoke', () => {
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

  it('renders sidebar groups and header health status', async () => {
    const router = createAppRouter(createMemoryHistory({ initialEntries: ['/'] }));
    render(<App router={router} />);

    const nav = await screen.findByRole('navigation');
    for (const label of ['داشبورد', 'میز معاملات', 'سفارش‌ها', 'قیمت‌گذاری', 'مشتریان', 'تنظیمات']) {
      expect(nav.textContent).toContain(label);
    }
    expect(await screen.findByText('سامانه در دسترس است')).toBeTruthy();
  });
});
