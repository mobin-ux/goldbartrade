import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { createAppRouter } from './router.js';

/* Slice 6d, part 2: staff messages as a home banner, a notification and a full page. */

const ID = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0777';
const AT = '2026-12-01T10:00:00.000Z';
const MESSAGE = { id: ID, title: 'ساعت معامله جمعه', body: 'بازار جمعه از ساعت ۱۰ تا ۱۴ باز است.', sentAt: AT };

interface Call {
  method: string;
  path: string;
  key: string | null;
}

/** GETs come from the table (anything else is empty but signed in); POSTs answer `post`. */
function open(at: string, routes: Record<string, unknown>, post = 200) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = new URL(url).pathname;
      const method = init.method ?? 'GET';
      calls.push({ method, path, key: ((init.headers ?? {}) as Record<string, string>)['Idempotency-Key'] ?? null });
      if (path === '/health') return Response.json({ status: 'ok', service: 'api', version: '0', time: AT });
      if (method === 'POST') return Response.json(post === 200 ? { ok: true } : { code: 'INTERNAL', message: 'x' }, { status: post });
      if (path in routes) return Response.json(routes[path]);
      return Response.json({ code: 'NOT_FOUND', message: 'x' }, { status: 404 });
    }),
  );
  const router = createAppRouter(createMemoryHistory({ initialEntries: [at] }));
  render(<App router={router} />);
  return { router, posts: () => calls.filter((c) => c.method === 'POST') };
}

describe('staff messages', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows the banner on home and closes it for good', async () => {
    const { posts } = open('/', { '/v1/broadcasts/banner': { banner: MESSAGE } });
    expect(await screen.findByText('ساعت معامله جمعه')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'بستن پیام' }));
    await waitFor(() => expect(screen.queryByText('ساعت معامله جمعه')).toBeNull());
    expect(posts().map((c) => c.path)).toEqual([`/v1/broadcasts/${ID}/dismiss`]);
    expect(posts()[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('brings the banner back when closing it was not saved', async () => {
    const { posts } = open('/', { '/v1/broadcasts/banner': { banner: MESSAGE } }, 500);
    fireEvent.click(await screen.findByRole('button', { name: 'بستن پیام' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(await screen.findByText('ساعت معامله جمعه')).toBeTruthy();
  });

  it('opens the full message from the banner and reports it as opened', async () => {
    const { router, posts } = open('/', { '/v1/broadcasts/banner': { banner: MESSAGE }, [`/v1/broadcasts/${ID}`]: { broadcast: MESSAGE } });
    fireEvent.click(await screen.findByRole('button', { name: /ساعت معامله جمعه/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/news/${ID}`));
    expect(await screen.findByRole('heading', { name: 'ساعت معامله جمعه' })).toBeTruthy();
    await waitFor(() => expect(posts().map((c) => c.path)).toEqual([`/v1/broadcasts/${ID}/open`]));
  });

  it('lists the message in notifications with its own title and text, and opens it', async () => {
    const { router } = open('/notifications', {
      '/v1/notifications': { unread: 1, notifications: [{ id: ID, kind: 'BROADCAST', data: { broadcastId: ID, title: MESSAGE.title, body: MESSAGE.body }, readAt: null, createdAt: AT }] },
      [`/v1/broadcasts/${ID}`]: { broadcast: MESSAGE },
    });
    expect(await screen.findByText(MESSAGE.body)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /ساعت معامله جمعه/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/news/${ID}`));
  });

  it('says so when the message is not this customer’s', async () => {
    const { posts } = open(`/news/${ID}`, {});
    expect(await screen.findByRole('button', { name: 'تلاش دوباره' })).toBeTruthy();
    expect(posts()).toHaveLength(0);
  });
});
