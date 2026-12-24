/** Manual changes of a customer's balance (P6-65), against real PostgreSQL. */
import { staffWalletAdjustmentSchema, walletAdjustmentListResponseSchema } from '@sharghi/contracts';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';
import { OutboxDispatcher } from '../../platform/outbox/outbox-dispatcher.service.js';

const ctx: TestDb | null = await setupTestDb();
type Staff = { cookie: string; id: string; totp: () => string };

describe.skipIf(ctx === null)('manual wallet adjustments (PostgreSQL)', () => {
  let t: TestApp;
  let f: TradingFixture;
  let gm: Staff;
  let fin: Staff;
  let desk: Staff;
  let c: { cookie: string; id: string };

  const post = (s: Staff, url: string, body: unknown = {}, key?: string) => t.request('POST', url, { cookie: s.cookie, body, ...(key ? { key } : {}) });
  const ask = (s: Staff, body: Record<string, string>, id = c.id) => post(s, `/v1/staff/customers/${id}/wallet-adjustments`, { reason: 'اصلاح آزمایشی', ...body });
  const approvalId = (json: Record<string, unknown>) => (json['approval'] as { id: string }).id;
  async function adjust(body: Record<string, string>) {
    const res = await ask(fin, body);
    expect(res.status, JSON.stringify(res.json)).toBe(202);
    return post(gm, `/v1/staff/approvals/${approvalId(res.json)}/approve`);
  }

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    gm = await f.staff('adj.gm', 'GENERAL_MANAGER');
    fin = await f.staff('adj.fin', 'FINANCE');
    desk = await f.staff('adj.desk', 'DESK');
    c = await f.customer('+989125550001', 'رضا حسینی');
  }, 120_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('nothing moves until a second person approves; then one journal, one row, and both sides agree', async () => {
    const res = await ask(fin, { unit: 'IRR', direction: 'CREDIT', amount: '5000000' });
    expect(res.status, JSON.stringify(res.json)).toBe(202);
    expect(await f.balance(c.id, 'available', 'IRR')).toBe(0n);
    const id = approvalId(res.json);
    const listed = ((await t.request('GET', '/v1/staff/approvals?state=PENDING', { cookie: gm.cookie })).json['approvals'] as Array<{ id: string; payload: unknown }>).find((a) => a.id === id)!;
    expect(listed.payload).toMatchObject({ customerId: c.id, customerName: 'رضا حسینی 1', unit: 'IRR', direction: 'CREDIT', amount: '5000000' });
    expect((await post(fin, `/v1/staff/approvals/${id}/approve`)).json['code']).toBe('MAKER_CHECKER_VIOLATION');
    expect((await post(gm, `/v1/staff/approvals/${id}/approve`)).status).toBe(200);
    expect(await f.balance(c.id, 'available', 'IRR')).toBe(5_000_000n);
    expect(await f.companyBalance('customer_adjustments', 'IRR')).toBe(5_000_000n);
    // the bank did not move, so finance sees that much missing from the customer-funds account
    expect(await f.companyBalance('customer_funds_bank', 'IRR')).toBe(0n);
    expect((await adjust({ unit: 'IRR', direction: 'DEBIT', amount: '2000000' })).status).toBe(200);
    expect(await f.balance(c.id, 'available', 'IRR')).toBe(3_000_000n);
    expect(await f.companyBalance('customer_adjustments', 'IRR')).toBe(3_000_000n);
    await f.assertLedgerSound();
  });

  it('takes only free balance, when asked and again when approved', async () => {
    const over = await ask(fin, { unit: 'IRR', direction: 'DEBIT', amount: '3000001' });
    expect([over.status, over.json['code']]).toEqual([422, 'INSUFFICIENT_FUNDS']);
    const a = await ask(fin, { unit: 'IRR', direction: 'DEBIT', amount: '3000000' });
    const b = await ask(fin, { unit: 'IRR', direction: 'DEBIT', amount: '1' });
    expect((await post(gm, `/v1/staff/approvals/${approvalId(a.json)}/approve`)).status).toBe(200);
    const late = await post(gm, `/v1/staff/approvals/${approvalId(b.json)}/approve`);
    expect([late.status, late.json['code']]).toEqual([422, 'INSUFFICIENT_FUNDS']);
    expect(await f.balance(c.id, 'available', 'IRR')).toBe(0n);
    expect((await post(gm, `/v1/staff/approvals/${approvalId(b.json)}/reject`, { reason: 'موجودی ندارد' })).status).toBe(200);
  });

  it('gold and coins come from metal the vault holds beyond what customers own', async () => {
    const position = await f.companyBalance('trading_position_xau', 'XAU750_MG');
    expect((await adjust({ unit: 'XAU750_MG', direction: 'CREDIT', amount: '10000000' })).status).toBe(200);
    expect(await f.balance(c.id, 'available', 'XAU750_MG')).toBe(10_000_000n);
    expect(await f.companyBalance('trading_position_xau', 'XAU750_MG')).not.toBe(position);
    const more = await ask(fin, { unit: 'XAU750_MG', direction: 'CREDIT', amount: '1' });
    expect([more.status, more.json['code']]).toEqual([409, 'INSUFFICIENT_CAPACITY']);
    expect((await adjust({ unit: 'XAU750_MG', direction: 'DEBIT', amount: '10000000' })).status).toBe(200);
    expect(await f.companyBalance('trading_position_xau', 'XAU750_MG')).toBe(position);
    expect((await adjust({ unit: 'EMAMI_PC', direction: 'CREDIT', amount: '3' })).status).toBe(200);
    expect(await f.balance(c.id, 'available', 'EMAMI_PC')).toBe(3n);
    await f.assertLedgerSound();
  });

  it('refuses who may not, a customer who is not there, and a request that names someone else', async () => {
    const body = { unit: 'IRR', direction: 'CREDIT', amount: '10' };
    expect((await ask(desk, body)).status).toBe(403);
    expect((await ask(fin, body, '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0001')).status).toBe(404);
    for (const bad of [{ amount: '0' }, { amount: '1.5' }, { amount: '-5' }, { reason: '' }, { unit: 'USD' }]) {
      expect((await ask(fin, { ...body, ...bad })).status, JSON.stringify(bad)).toBe(400);
    }
    const forged = await post(fin, '/v1/staff/approvals', { type: 'ADJUST_CUSTOMER_BALANCE', payload: { ...body, reason: 'آزمایش', customerId: c.id, customerName: 'کس دیگر' } });
    expect(forged.status).toBe(400);
  });

  it('the customer sees what changed, staff also why and by whom', async () => {
    const mine = walletAdjustmentListResponseSchema.parse((await t.request('GET', '/v1/wallet/adjustments', { cookie: c.cookie })).json);
    expect(mine.adjustments).toHaveLength(6);
    expect(mine.adjustments[0]).toMatchObject({ unit: 'EMAMI_PC', direction: 'CREDIT', amount: '3' });
    expect(JSON.stringify(mine)).not.toContain('اصلاح آزمایشی');
    const other = await f.customer('+989125550002');
    expect((await t.request('GET', '/v1/wallet/adjustments', { cookie: other.cookie })).json['adjustments']).toEqual([]);
    const file = z.array(staffWalletAdjustmentSchema).parse((await t.request('GET', `/v1/staff/customers/${c.id}`, { cookie: desk.cookie })).json['adjustments']);
    expect(file[0]).toMatchObject({ reason: 'اصلاح آزمایشی', requestedByName: 'adj.fin', approvedByName: 'adj.gm' });

    await t.app.get(OutboxDispatcher).dispatchOnce();
    const notes = (await t.request('GET', '/v1/notifications', { cookie: c.cookie })).json['notifications'] as Array<{ kind: string; data: unknown }>;
    expect(notes.filter((n) => n.kind === 'WALLET_ADJUSTED')).toHaveLength(6);
    expect(notes.find((n) => n.kind === 'WALLET_ADJUSTED')!.data).toMatchObject({ unit: expect.any(String), direction: expect.any(String), amount: expect.any(String) });
  });

  it('rows are never changed, and a repeated request adjusts once', async () => {
    await expect(sql`UPDATE wallet_adjustments SET amount = 1`.execute(ctx!.db)).rejects.toThrow();
    await expect(sql`DELETE FROM wallet_adjustments`.execute(ctx!.db)).rejects.toThrow();
    expect((await post(gm, '/v1/staff/settings/two-person', { required: false, totp: gm.totp() })).status).toBe(200);
    const key = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0aaa';
    const body = { unit: 'IRR', direction: 'CREDIT', amount: '700', reason: 'هدیه' };
    const url = `/v1/staff/customers/${c.id}/wallet-adjustments`;
    const [a, b] = await Promise.all([post(fin, url, body, key), post(fin, url, body, key)]);
    expect([a, b].some((r) => r.status === 202 && (r.json['approval'] as { state: string }).state === 'APPROVED')).toBe(true);
    await post(fin, url, body, key);
    expect(await f.balance(c.id, 'available', 'IRR')).toBe(700n);
  });
});
