import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.js';
import { createAppRouter } from '../router.js';
import { SHELL } from '../test-shell.js';

/* AdminBroadcast.dc.html (Phase 6d, part 2). */

const ID = (n: number) => `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f${String(n).padStart(4, '0')}`;
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

type Call = { method: string; path: string; body: unknown; idempotencyKey: string | null };

const row = (n: number, over: Record<string, unknown> = {}) => ({
  id: ID(n),
  channel: 'IN_APP',
  audience: 'ALL',
  title: `پیام ${n}`,
  body: 'متن',
  status: 'SENT',
  scheduledAt: inHours(-30),
  sentAt: inHours(-30),
  recipients: 200,
  opened: 50,
  createdBy: 'الهام رستمی',
  ...over,
});
const LIST = {
  audiences: { ALL: 4812, GOLD_HOLDERS: 310, LEVEL_3: 0, NO_RECENT_TRADE: 1204 },
  noTradeDays: 30,
  bannerDays: 7,
  broadcasts: [row(1, { title: 'ساعت معامله جمعه', status: 'SCHEDULED', scheduledAt: inHours(20), sentAt: null, recipients: null, opened: 0 }), row(2, { title: 'تحویل شمش', channel: 'HOME_BANNER' })],
};

function open(list: unknown = LIST, post: (call: Call) => [number, unknown] = () => [201, { broadcast: row(9) }]): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const call: Call = { method: init?.method ?? 'GET', path, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null, idempotencyKey: headers['Idempotency-Key'] ?? null };
      calls.push(call);
      if (call.method === 'POST') {
        const [status, body] = post(call);
        return Response.json(body, { status });
      }
      if (path === '/health') return Response.json({ status: 'ok', service: 'api', version: '0', time: new Date().toISOString() });
      if (path === '/v1/staff/broadcasts') return Response.json(list);
      return Response.json(SHELL);
    }),
  );
  render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/broadcast'] }))} />);
  return calls;
}

const posts = (calls: Call[]) => calls.filter((c) => c.method === 'POST');
const write = () => {
  fireEvent.change(screen.getByLabelText('عنوان'), { target: { value: ' بازار جمعه ' } });
  fireEvent.change(screen.getByLabelText('متن'), { target: { value: 'بازار جمعه باز است.' } });
};

describe('AdminBroadcast', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows the recipient count of the chosen group, the preview and SMS as not yet available', async () => {
    open();
    expect(await screen.findByText('۴٬۸۱۲ گیرنده')).toBeTruthy();
    const channel = screen.getByLabelText('کانال') as HTMLSelectElement;
    expect([...channel.options].filter((o) => o.disabled).map((o) => o.textContent)).toEqual(['پیامک (بعداً)', 'اعلان و پیامک (بعداً)']);
    fireEvent.change(screen.getByLabelText('گیرندگان'), { target: { value: 'NO_RECENT_TRADE' } });
    expect(screen.getByText('۱٬۲۰۴ گیرنده')).toBeTruthy();
    expect(screen.getByRole('option', { name: 'بدون معامله در ۳۰ روز' })).toBeTruthy();

    write();
    expect(screen.getByText('۱۹ نویسه از ۵۰۰')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'پیش‌نمایش اعلان' })).getByText('بازار جمعه')).toBeTruthy();
    fireEvent.change(channel, { target: { value: 'HOME_BANNER' } });
    expect(within(screen.getByRole('region', { name: 'پیش‌نمایش بنر خانه' })).getByText(/تا ۷ روز/)).toBeTruthy();
  });

  it('asks before sending now, then sends once with an idempotency key and clears the form', async () => {
    const calls = open();
    const send = (await screen.findByRole('button', { name: 'ارسال پیام' })) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    write();
    fireEvent.click(send);
    const dialog = await screen.findByRole('alertdialog', { name: 'ارسال به ۴٬۸۱۲ مشتری؟' });
    expect(posts(calls)).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'ارسال پیام' }));
    expect(await screen.findByText('پیام فرستاده شد')).toBeTruthy();
    expect(posts(calls)).toHaveLength(1);
    expect(posts(calls)[0]).toMatchObject({
      path: '/v1/staff/broadcasts',
      body: { channel: 'IN_APP', audience: 'ALL', title: 'بازار جمعه', body: 'بازار جمعه باز است.', scheduledAt: null },
    });
    expect(posts(calls)[0]!.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect((screen.getByLabelText('عنوان') as HTMLInputElement).value).toBe('');
  });

  it('does not send to an empty group', async () => {
    open();
    await screen.findByText('۴٬۸۱۲ گیرنده');
    write();
    fireEvent.change(screen.getByLabelText('گیرندگان'), { target: { value: 'LEVEL_3' } });
    expect((screen.getByRole('button', { name: 'ارسال پیام' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('schedules for a Tehran date and time and refuses one that has passed', async () => {
    const calls = open();
    await screen.findByText('۴٬۸۱۲ گیرنده');
    write();
    fireEvent.change(screen.getByLabelText('زمان ارسال'), { target: { value: 'later' } });
    const at = screen.getByLabelText('تاریخ و ساعت');
    const schedule = screen.getByRole('button', { name: 'زمان‌بندی پیام' }) as HTMLButtonElement;
    expect(schedule.disabled).toBe(false); // a future hour is suggested
    expect((at as HTMLInputElement).value).toMatch(/:۰۰$/);
    fireEvent.change(at, { target: { value: '۱۴۰۴/۰۱/۰۱ ۱۰:۰۰' } });
    expect(schedule.disabled).toBe(true);
    expect(at.getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(at, { target: { value: '۱۴۴۰/۰۱/۰۱ ۱۸:۳۰' } });
    fireEvent.click(schedule);
    expect(await screen.findByText('پیام زمان‌بندی شد')).toBeTruthy();
    expect((posts(calls)[0]!.body as { scheduledAt: string }).scheduledAt).toMatch(/T15:00:00\.000Z$/); // 18:30 in Tehran
  });

  it('lists sent and waiting messages and cancels a waiting one', async () => {
    const calls = open();
    const table = await screen.findByRole('table', { name: 'پیام‌های ارسال‌شده' });
    const sent = within(table).getByText('تحویل شمش').closest('tr')!;
    expect(sent.textContent).toContain('بنر خانه');
    expect(sent.textContent).toContain('۲۰۰');
    expect(sent.textContent).toContain('۲۵٪');
    const waiting = within(table).getByText('ساعت معامله جمعه').closest('tr')!;
    expect(waiting.textContent).toContain('زمان‌بندی:');
    fireEvent.click(within(waiting).getByRole('button', { name: /لغو ارسال/ }));
    await waitFor(() => expect(posts(calls).map((c) => c.path)).toEqual([`/v1/staff/broadcasts/${ID(1)}/cancel`]));
    expect(await screen.findByText('پیام زمان‌بندی‌شده لغو شد')).toBeTruthy();
  });

  it('shows the automatic messages without letting anyone change them', async () => {
    open();
    const card = await screen.findByRole('region', { name: 'پیام‌های خودکار' });
    const switches = within(card).getAllByRole('switch') as HTMLInputElement[];
    expect(switches).toHaveLength(6);
    expect(switches.every((s) => s.disabled)).toBe(true);
    // no such message is sent yet, so it is not shown as on
    expect((within(card).getByRole('switch', { name: 'بازار بسته یا متوقف شد' }) as HTMLInputElement).checked).toBe(false);
  });
});
