import type { StaffManagementView, StaffMember } from '@sharghi/contracts';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { lastSeenText, memberStatus, staffError } from './pages/staff.js';
import { createAppRouter } from './router.js';
import { SHELL } from './test-shell.js';

type Call = { method: string; path: string; body: unknown; idempotencyKey: string | null };

function stubApi(routes: Record<string, unknown>, post: Record<string, { status: number; body: unknown }> = {}): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      const method = init?.method ?? 'GET';
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ method, path, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null, idempotencyKey: headers['Idempotency-Key'] ?? null });
      if (method === 'POST' && path in post) {
        const r = post[path];
        return Response.json(r?.body, { status: r?.status ?? 200 });
      }
      if (path === '/health') return Response.json({ status: 'ok', service: 'api', version: '0', time: new Date().toISOString() });
      if (path in routes) return Response.json(routes[path]);
      if (path === '/v1/staff/dashboard/shell') return Response.json(SHELL);
      return Response.json({ code: 'UNAUTHORIZED', message: 'x' }, { status: 401 });
    }),
  );
  return calls;
}

const VIEWER = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f00aa';
const NIMA = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f00bb';
const BAHRAM = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f00cc';

const member = (over: Partial<StaffMember>): StaffMember => ({
  id: VIEWER,
  username: 'elham',
  displayName: 'الهام رستمی',
  roleCode: 'GENERAL_MANAGER',
  roleName: 'مدیر کل',
  status: 'ACTIVE',
  totpEnabled: true,
  mustChangePassword: false,
  lockedUntil: null,
  lastSeenAt: new Date().toISOString(),
  pending: [],
  ...over,
});

const VIEW: StaffManagementView = {
  viewerId: VIEWER,
  members: [
    member({}),
    member({ id: NIMA, username: 'nima', displayName: 'نیما احمدی', roleCode: 'DESK', roleName: 'میز معاملات', pending: [{ approvalId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0e01', type: 'CHANGE_STAFF_ROLE' }] }),
    member({ id: BAHRAM, username: 'bahram', displayName: 'بهرام نیک‌نام', roleCode: 'COMPLIANCE', roleName: 'انطباق', totpEnabled: false, lastSeenAt: null }),
  ],
  pendingNew: [{ approvalId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0e02', username: 'shima', displayName: 'شیما زارعی', roleCode: 'TREASURY', createdAt: new Date().toISOString() }],
  roles: [
    { code: 'GENERAL_MANAGER', name: 'مدیر کل', permissions: ['view_dashboard_reports', 'settings_staff'] },
    { code: 'DESK', name: 'میز معاملات', permissions: ['view_dashboard_reports'] },
  ],
  permissions: ['view_dashboard_reports', 'settings_staff'],
  security: { totpRequired: true, ipAllowlistEnforced: true, idleLogoutMinutes: 30, lockoutAttempts: 5 },
  handoffs: [],
};

describe('staff helpers', () => {
  it('orders the status: disabled, locked, no 2FA, password change, active', () => {
    expect(memberStatus(member({ status: 'DISABLED', totpEnabled: false })).text).toBe('غیرفعال');
    expect(memberStatus(member({ lockedUntil: new Date().toISOString() })).tone).toBe('danger');
    expect(memberStatus(member({ totpEnabled: false })).text).toBe('بدون تأیید دومرحله‌ای');
    expect(memberStatus(member({ mustChangePassword: true })).text).toBe('در انتظار تغییر رمز');
    expect(memberStatus(member({})).tone).toBe('success');
    const now = '2026-12-14T10:00:00.000Z';
    expect(lastSeenText('2026-12-14T09:59:30.000Z', now)).toBe('اکنون');
    expect(lastSeenText('2026-12-14T09:45:00.000Z', now)).toBe('۱۵ دقیقه پیش');
    expect(lastSeenText(null, now)).toBe('—');
    expect(staffError('LAST_GENERAL_MANAGER: x')).toBe('دست‌کم یک مدیر کل فعال باید بماند.');
    expect(staffError('SOMETHING: x')).toBe('انجام نشد. دوباره تلاش کنید.');
  });
});

describe('admin slice E2', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('staff: members, statuses, read-only matrix, add request and disable (AdminStaff)', async () => {
    const calls = stubApi(
      { '/v1/staff/staff': { staff: VIEW }, '/v1/staff/staff/handoffs': { handoffs: [] } },
      {
        '/v1/staff/staff': { status: 202, body: { approval: { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0e03', type: 'CREATE_STAFF', state: 'PENDING' } } },
        [`/v1/staff/staff/${BAHRAM}/disable`]: { status: 200, body: { staffId: BAHRAM, status: 'DISABLED' } },
      },
    );
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/staff'] }))} />);
    const bahram = await screen.findByTestId('staff-bahram');
    expect(bahram.textContent).toContain('انطباق و احراز هویت');
    expect(bahram.textContent).toContain('خاموش');
    expect(bahram.textContent).toContain('بدون تأیید دومرحله‌ای');
    expect(screen.getByTestId('staff-nima').textContent).toContain('تغییر نقش در انتظار تأیید');
    expect(screen.getByTestId('staff-pending-shima').textContent).toContain('در انتظار تأیید دوم');
    // my own row has no options
    expect((screen.getByRole('button', { name: 'گزینه‌های الهام رستمی' }) as HTMLButtonElement).disabled).toBe(true);
    // the matrix is read-only: no edit button, a check and a dash per cell
    const matrix = screen.getByRole('table', { name: 'نقش‌ها و دسترسی‌ها' });
    expect(within(matrix).getAllByRole('img', { name: 'دارد' })).toHaveLength(3);
    expect(within(matrix).getAllByLabelText('ندارد')).toHaveLength(1);
    expect(screen.queryByText('ویرایش نقش‌ها')).toBeNull();
    // 2FA for everyone is on and cannot be turned off
    expect((screen.getByRole('switch', { name: 'الزام تأیید دومرحله‌ای' }) as HTMLInputElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'افزودن کارمند' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('نام و نام خانوادگی'), { target: { value: 'کاوه مرادی' } });
    fireEvent.change(within(dialog).getByLabelText(/نام کاربری/), { target: { value: 'Kaveh.M' } });
    fireEvent.change(within(dialog).getByLabelText('نقش'), { target: { value: 'DESK' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'ارسال برای تأیید دوم' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/v1/staff/staff')).toBe(true));
    const add = calls.find((c) => c.method === 'POST' && c.path === '/v1/staff/staff')!;
    // never a password from the browser
    expect(add.body).toEqual({ username: 'kaveh.m', displayName: 'کاوه مرادی', roleCode: 'DESK' });
    expect(add.idempotencyKey).toBeTruthy();
    expect(await screen.findByText('درخواست برای تأیید دوم فرستاده شد')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'گزینه‌های بهرام نیک‌نام' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'غیرفعال کردن' }));
    const confirm = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirm).getByRole('button', { name: 'غیرفعال کردن' }));
    await waitFor(() => expect(calls.some((c) => c.path === `/v1/staff/staff/${BAHRAM}/disable`)).toBe(true));
    expect(await screen.findByText('حساب غیرفعال شد')).toBeTruthy();
  });

  it('staff: security saves only what changed', async () => {
    const calls = stubApi(
      { '/v1/staff/staff': { staff: VIEW }, '/v1/staff/staff/handoffs': { handoffs: [] } },
      { '/v1/staff/staff/security': { status: 200, body: { security: VIEW.security } } },
    );
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/staff'] }))} />);
    const idle = await screen.findByLabelText('خروج خودکار پس از');
    expect((idle as HTMLInputElement).value).toBe('۳۰');
    const save = screen.getByRole('button', { name: 'ذخیره' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(idle, { target: { value: '2' } });
    expect(await screen.findByText('خروج خودکار ۵ تا ۱۴۴۰ دقیقه و قفل ۳ تا ۲۰ بار.')).toBeTruthy();
    expect(save.disabled).toBe(true);
    fireEvent.change(idle, { target: { value: '۴۵' } });
    fireEvent.click(save);
    await waitFor(() => expect(calls.some((c) => c.path === '/v1/staff/staff/security')).toBe(true));
    expect(calls.find((c) => c.path === '/v1/staff/staff/security')!.body).toEqual({ idleLogoutMinutes: 45 });
  });

  it('handoff: the approver reads the sign-in details once', async () => {
    const handoff = { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0e04', staffId: NIMA, username: 'kaveh', displayName: 'کاوه مرادی', kind: 'NEW_STAFF', expiresAt: new Date(Date.now() + 3_600_000).toISOString() };
    const calls = stubApi(
      { '/v1/staff/staff': { staff: VIEW }, '/v1/staff/staff/handoffs': { handoffs: [handoff] } },
      {
        [`/v1/staff/staff/handoffs/${handoff.id}/reveal`]: {
          status: 200,
          body: { revealed: true, details: { username: 'kaveh', displayName: 'کاوه مرادی', password: 'Abcd2345Efgh6789', totpSecret: 'JBSWY3DPEHPK3PXP', otpauthUri: 'otpauth://totp/x' } },
        },
      },
    );
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/staff'] }))} />);
    expect(await screen.findByText('کارمند تازه: کاوه مرادی')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'نمایش یک‌باره' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByTestId('handoff-password').textContent).toBe('Abcd2345Efgh6789');
    expect(within(dialog).getByTestId('handoff-secret').textContent).toBe('JBSWY3DPEHPK3PXP');
    expect(dialog.textContent).toContain('در نخستین ورود باید رمز را عوض کند.');
    expect(calls.find((c) => c.path.endsWith('/reveal'))!.idempotencyKey).toBeTruthy();
  });

  it('first sign-in: a temporary password leads to the password change', async () => {
    const calls = stubApi(
      { '/v1/staff/auth/policy': { lockoutAttempts: 5, ipAllowlistEnforced: false } },
      {
        '/v1/staff/auth/login': { status: 200, body: { staff: { id: NIMA, mustChangePassword: true } } },
        '/v1/staff/auth/password': { status: 200, body: { ok: true } },
      },
    );
    const router = createAppRouter(createMemoryHistory({ initialEntries: ['/login'] }));
    const { container } = render(<App router={router} />);
    await waitFor(() => expect(container.querySelector('#lu')).toBeTruthy());
    fireEvent.change(container.querySelector('#lu')!, { target: { value: 'nima' } });
    fireEvent.change(container.querySelector('#lp')!, { target: { value: 'Abcd2345Efgh6789' } });
    fireEvent.change(container.querySelector('#l2')!, { target: { value: '123456' } });
    fireEvent.submit(container.querySelector('form')!);
    await waitFor(() => expect(router.state.location.pathname).toBe('/password'));
    expect(await screen.findByText('تغییر رمز عبور')).toBeTruthy();
    fireEvent.change(container.querySelector('#pc')!, { target: { value: 'Abcd2345Efgh6789' } });
    fireEvent.change(container.querySelector('#pn')!, { target: { value: 'a-new-long-password' } });
    fireEvent.change(container.querySelector('#pr')!, { target: { value: 'a-different-one' } });
    expect(screen.getByText('دو رمز تازه یکی نیستند.')).toBeTruthy();
    fireEvent.change(container.querySelector('#pr')!, { target: { value: 'a-new-long-password' } });
    fireEvent.submit(container.querySelector('form')!);
    await waitFor(() => expect(calls.some((c) => c.path === '/v1/staff/auth/password')).toBe(true));
    expect(calls.find((c) => c.path === '/v1/staff/auth/password')!.body).toEqual({ currentPassword: 'Abcd2345Efgh6789', newPassword: 'a-new-long-password' });
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });
});
