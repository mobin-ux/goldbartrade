import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';
import type { FakeSmsAdapter } from '../../platform/adapters/fakes.js';
import { SMS_PORT } from '../../platform/adapters/ports.js';

/**
 * Phase 6 slice b against real PostgreSQL: booking reserves the metal and takes the fee in one
 * journal; cancelling reverses it; staff set bars / coins aside (coin batches split, P6-12), a
 * code goes out by SMS, and the hand-over inside an OUTBOUND safe session posts
 * Dr reserved_delivery / Cr vault while the pieces leave inventory.
 */
const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[delivery.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

interface DeliveryJson {
  id: string;
  number: number;
  code: string;
  status: string;
  quantity: string;
  feeToman: string;
  slotStart: string;
}
interface DayJson {
  date: string;
  slots: Array<{ start: string; end: string; full: boolean }>;
}
interface PieceJson {
  id: string;
  code: string;
  status: string;
}

// a 1x1 PNG
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe.skipIf(ctx === null)('Phase 6 slice b: physical delivery on real PostgreSQL', () => {
  let t: TestApp;
  let f: TradingFixture;
  let sms: FakeSmsAdapter;
  let treasury: { cookie: string; id: string };
  let finance: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  let buyer: { cookie: string; id: string };
  const buyerMobile = '+989127661001';

  const post = (cookie: string, url: string, body: unknown = {}, key?: string) => t.request('POST', url, { cookie, body, ...(key ? { key } : {}) });
  const get = (cookie: string, url: string) => t.request('GET', url, { cookie });

  async function openSafe(purpose: 'INTAKE' | 'OUTBOUND'): Promise<string> {
    const req = await post(treasury.cookie, '/v1/staff/safe/open', { purpose });
    expect(req.status, JSON.stringify(req.json)).toBe(201);
    const id = (req.json['session'] as { id: string }).id;
    const ok = await post(finance.cookie, `/v1/staff/safe/${id}/confirm`);
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    return id;
  }

  async function options(): Promise<{ open: boolean; days: DayJson[]; gold: { availableMg: string } }> {
    const res = await get(buyer.cookie, '/v1/deliveries/options');
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    return res.json['options'] as { open: boolean; days: DayJson[]; gold: { availableMg: string } };
  }

  /** The n-th slot on offer that still has room. */
  async function slot(n = 0): Promise<string> {
    const free = (await options()).days.flatMap((d) => d.slots).filter((s) => !s.full);
    expect(free.length).toBeGreaterThan(n);
    return free[n]!.start;
  }

  const lastCode = () => [...sms.sent].reverse().find((m) => m.mobileE164 === buyerMobile)!.code;

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    sms = t.app.get<FakeSmsAdapter>(SMS_PORT);
    treasury = await f.staff('dlv.treasury', 'TREASURY');
    finance = await f.staff('dlv.finance', 'FINANCE');
    desk = await f.staff('dlv.desk', 'DESK');
    buyer = await f.customer(buyerMobile, 'سارا محمدی');
    await f.fundIrr(buyer.id, 50_000_000n); // 5,000,000 Toman
    await f.fundMetal(buyer.id, 'XAU750_MG', 6_200n); // 6.2 g as on the board
    await f.fundMetal(buyer.id, 'EMAMI_PC', 3n);
    // every day open, bookable right away, so the suite does not depend on the clock
    await f.setSetting('delivery.open_weekdays', '[0, 1, 2, 3, 4, 5, 6]', 'json');
    await f.setSetting('delivery.min_lead_hours', '0', 'integer');
    await f.setSetting('delivery.slots', '[{"start": "00:00", "end": "23:58"}, {"start": "23:58", "end": "23:59"}]', 'json');
    await f.setSetting('delivery.booking_days', '3', 'integer');
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('booking stays closed until every fee is set (P6-2)', async () => {
    const o = await options();
    expect(o.open).toBe(false);
    expect(o.gold.availableMg).toBe('6200');
    const res = await post(buyer.cookie, '/v1/deliveries', { instrument: 'GOLD_750', barSizeMg: '5000', count: 1, slotStart: await slot() });
    expect(res.json['code']).toBe('DELIVERY_UNAVAILABLE');
    await f.setSetting(
      'delivery.fees_toman',
      '{"bars": {"1000": 100000, "2500": 150000, "5000": 200000, "10000": 300000, "20000": 400000}, "coin": 50000}',
      'json',
    );
    expect((await options()).open).toBe(true);
  });

  it('refuses a slot not on offer, a size not on offer, and more gold than held', async () => {
    const start = await slot();
    expect((await post(buyer.cookie, '/v1/deliveries', { instrument: 'GOLD_750', barSizeMg: '5000', count: 1, slotStart: '2020-01-01T06:30:00.000Z' })).json['code']).toBe('DELIVERY_SLOT_INVALID');
    expect((await post(buyer.cookie, '/v1/deliveries', { instrument: 'GOLD_750', barSizeMg: '3000', count: 1, slotStart: start })).json['code']).toBe('VALIDATION');
    expect((await post(buyer.cookie, '/v1/deliveries', { instrument: 'GOLD_750', barSizeMg: '5000', count: 2, slotStart: start })).json['code']).toBe('INSUFFICIENT_FUNDS');
    expect((await post(buyer.cookie, '/v1/deliveries', { instrument: 'EMAMI_COIN', barSizeMg: '5000', count: 1, slotStart: start })).status).toBe(400);
  });

  it('a booking reserves the metal and takes the fee in one journal; cancelling gives both back', async () => {
    const irr0 = await f.balance(buyer.id, 'available', 'IRR');
    const revenue0 = await f.companyBalance('delivery_fee_revenue', 'IRR');
    const res = await post(buyer.cookie, '/v1/deliveries', { instrument: 'GOLD_750', barSizeMg: '5000', count: 1, slotStart: await slot() });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const d = res.json['delivery'] as DeliveryJson;
    expect(d).toMatchObject({ status: 'REQUESTED', quantity: '5000', feeToman: '200000', code: `SG-D-${d.number}` });
    expect(res.json['gallery']).toMatchObject({ name: 'گالری شرقی گلد، اصفهان' });
    expect(await f.balance(buyer.id, 'available', 'XAU750_MG')).toBe(1_200n);
    expect(await f.balance(buyer.id, 'reserved_delivery', 'XAU750_MG')).toBe(5_000n);
    expect(await f.balance(buyer.id, 'available', 'IRR')).toBe(irr0 - 2_000_000n);
    expect(await f.companyBalance('delivery_fee_revenue', 'IRR')).toBe(revenue0 + 2_000_000n);

    const cancel = await post(buyer.cookie, `/v1/deliveries/${d.id}/cancel`);
    expect(cancel.status, JSON.stringify(cancel.json)).toBe(200);
    expect(cancel.json['delivery']).toMatchObject({ status: 'CANCELLED', cancelledBy: 'customer' });
    expect(await f.balance(buyer.id, 'available', 'XAU750_MG')).toBe(6_200n);
    expect(await f.balance(buyer.id, 'reserved_delivery', 'XAU750_MG')).toBe(0n);
    expect(await f.balance(buyer.id, 'available', 'IRR')).toBe(irr0);
    expect(await f.companyBalance('delivery_fee_revenue', 'IRR')).toBe(revenue0);
    expect((await post(buyer.cookie, `/v1/deliveries/${d.id}/cancel`)).json['code']).toBe('ILLEGAL_STATE');
    await f.assertLedgerSound();
  });

  it('a full slot is refused', async () => {
    await f.setSetting('delivery.slot_capacity', '1', 'integer');
    const start = await slot();
    const first = await post(buyer.cookie, '/v1/deliveries', { instrument: 'GOLD_750', barSizeMg: '1000', count: 1, slotStart: start });
    expect(first.status).toBe(201);
    const second = await post(buyer.cookie, '/v1/deliveries', { instrument: 'GOLD_750', barSizeMg: '1000', count: 1, slotStart: start });
    expect(second.json['code']).toBe('DELIVERY_SLOT_FULL');
    const days = (await options()).days;
    expect(days.flatMap((x) => x.slots).find((s) => s.start === start)?.full).toBe(true);
    await post(buyer.cookie, `/v1/deliveries/${(first.json['delivery'] as DeliveryJson).id}/cancel`);
    await f.setSetting('delivery.slot_capacity', '2', 'integer');
  });

  it('gold end to end: set two bars aside, send the code, hand over inside OUTBOUND', async () => {
    // two 2.5 g bars of 750 and one bar a little heavier (not the size, P6-11)
    const intakeSession = await openSafe('INTAKE');
    const bar = async (mg: string) => {
      const r = await post(treasury.cookie, '/v1/staff/inventory/pieces', { kind: 'DELIVERY_BAR', scaleWeightMg: mg, purityPpt: '750', assayCode: `A-${mg}-${Math.random()}`, lab: 'آزمایشگاه', location: 'کشوی شمش', safeSessionId: intakeSession });
      expect(r.status, JSON.stringify(r.json)).toBe(201);
      return (r.json['piece'] as PieceJson).id;
    };
    const b1 = await bar('2500');
    const b2 = await bar('2500');
    const heavy = await bar('2512');
    await post(treasury.cookie, `/v1/staff/safe/${intakeSession}/close`);

    const booked = await post(buyer.cookie, '/v1/deliveries', { instrument: 'GOLD_750', barSizeMg: '2500', count: 2, slotStart: await slot() });
    expect(booked.status, JSON.stringify(booked.json)).toBe(201);
    const d = booked.json['delivery'] as DeliveryJson;

    // the queue shows it as new; desk may read but not act
    const list = await get(treasury.cookie, '/v1/staff/deliveries?status=REQUESTED');
    expect(list.status).toBe(200);
    expect((list.json['deliveries'] as Array<{ id: string; stockShort: boolean }>).find((x) => x.id === d.id)?.stockShort).toBe(false);
    expect((await post(desk.cookie, `/v1/staff/deliveries/${d.id}/prepare`, { pieceIds: [b1, b2] })).status).toBe(403);

    const detail = await get(treasury.cookie, `/v1/staff/deliveries/${d.id}`);
    const candidates = (detail.json['candidates'] as PieceJson[]).map((p) => p.id);
    expect(candidates).toEqual(expect.arrayContaining([b1, b2]));
    expect(candidates).not.toContain(heavy);

    expect((await post(treasury.cookie, `/v1/staff/deliveries/${d.id}/prepare`, { pieceIds: [b1, heavy] })).json['code']).toBe('DELIVERY_PIECES_INVALID');
    expect((await post(treasury.cookie, `/v1/staff/deliveries/${d.id}/prepare`, { pieceIds: [b1] })).json['code']).toBe('DELIVERY_PIECES_INVALID');
    const sent = sms.sent.length;
    const ready = await post(treasury.cookie, `/v1/staff/deliveries/${d.id}/prepare`, { pieceIds: [b1, b2] });
    expect(ready.status, JSON.stringify(ready.json)).toBe(200);
    expect((ready.json['delivery'] as { status: string; pieces: PieceJson[] }).status).toBe('READY');
    expect((ready.json['delivery'] as { pieces: PieceJson[] }).pieces.map((p) => p.status)).toEqual(['RESERVED_DELIVERY', 'RESERVED_DELIVERY']);
    expect(sms.sent.length).toBe(sent + 1);
    const code = lastCode();
    const note = await ctx!.db.selectFrom('customer_notifications').select('kind').where('customer_id', '=', buyer.id).where('kind', '=', 'DELIVERY_READY').executeTakeFirst();
    expect(note).toBeDefined();

    // the code is stored only as an HMAC
    const row = await ctx!.db.selectFrom('deliveries').select(['code_hash']).where('id', '=', d.id).executeTakeFirstOrThrow();
    expect(row.code_hash).not.toContain(code);

    const vault0 = await f.companyBalance('vault_gold', 'XAU750_MG');
    const backing0 = await ctx!.db.selectFrom('inventory_backing_totals').selectAll().executeTakeFirstOrThrow();
    const handOver = (session: string, c: string) =>
      post(treasury.cookie, `/v1/staff/deliveries/${d.id}/hand-over`, { safeSessionId: session, code: c, idChecked: true, receipt: { contentType: 'image/png', dataBase64: PNG } });

    const intakeAgain = await openSafe('INTAKE');
    expect((await handOver(intakeAgain, code)).json['code']).toBe('SAFE_SESSION_REQUIRED'); // wrong purpose
    await post(treasury.cookie, `/v1/staff/safe/${intakeAgain}/close`);
    const outbound = await openSafe('OUTBOUND');
    const wrong = code === '000000' ? '111111' : '000000';
    expect((await handOver(outbound, wrong)).json['code']).toBe('DELIVERY_CODE_INVALID');
    expect((await ctx!.db.selectFrom('deliveries').select('code_attempts').where('id', '=', d.id).executeTakeFirstOrThrow()).code_attempts).toBe(1);
    expect((await post(treasury.cookie, `/v1/staff/deliveries/${d.id}/hand-over`, { safeSessionId: outbound, code, idChecked: false, receipt: { contentType: 'image/png', dataBase64: PNG } })).status).toBe(400);

    const done = await handOver(outbound, code);
    expect(done.status, JSON.stringify(done.json)).toBe(200);
    expect((done.json['delivery'] as { status: string; hasReceipt: boolean })).toMatchObject({ status: 'DELIVERED', hasReceipt: true });
    expect(await f.balance(buyer.id, 'reserved_delivery', 'XAU750_MG')).toBe(0n);
    expect(await f.balance(buyer.id, 'available', 'XAU750_MG')).toBe(1_200n);
    expect(await f.companyBalance('vault_gold', 'XAU750_MG')).toBe(vault0 - 5_000n);
    const backing1 = await ctx!.db.selectFrom('inventory_backing_totals').selectAll().executeTakeFirstOrThrow();
    expect(backing1.gold_mg).toBe(backing0.gold_mg - 5_000n);
    const pieces = await ctx!.db.selectFrom('inventory_pieces').select(['id', 'status']).where('id', 'in', [b1, b2]).execute();
    expect(pieces.every((p) => p.status === 'DELIVERED')).toBe(true);
    const receipt = await t.request('GET', `/v1/staff/deliveries/${d.id}/receipt`, { cookie: treasury.cookie });
    expect(receipt.status).toBe(200);
    expect(receipt.headers['content-type']).toBe('image/png');
    expect((await post(buyer.cookie, `/v1/deliveries/${d.id}/cancel`)).json['code']).toBe('ILLEGAL_STATE');
    await post(treasury.cookie, `/v1/staff/safe/${outbound}/close`);
    await f.assertLedgerSound();
  });

  it('coins: a sealed batch is split inside OUTBOUND; a staff cancel releases the coins and refunds the fee', async () => {
    const intakeSession = await openSafe('INTAKE');
    const batch = await post(treasury.cookie, '/v1/staff/inventory/pieces', { kind: 'COIN_BATCH', coinCount: '10', sealNumber: 'S-9001', location: 'صندوق سکه', safeSessionId: intakeSession });
    expect(batch.status, JSON.stringify(batch.json)).toBe(201);
    const batchId = (batch.json['piece'] as PieceJson).id;
    await post(treasury.cookie, `/v1/staff/safe/${intakeSession}/close`);
    const coins0 = (await ctx!.db.selectFrom('inventory_backing_totals').selectAll().executeTakeFirstOrThrow()).coins;

    const irr0 = await f.balance(buyer.id, 'available', 'IRR');
    const booked = await post(buyer.cookie, '/v1/deliveries', { instrument: 'EMAMI_COIN', count: 3, slotStart: await slot(1) });
    expect(booked.status, JSON.stringify(booked.json)).toBe(201);
    const d = booked.json['delivery'] as DeliveryJson;
    expect(d).toMatchObject({ quantity: '3', feeToman: '150000' });

    expect((await post(treasury.cookie, `/v1/staff/deliveries/${d.id}/prepare`, { pieceIds: [batchId] })).json['code']).toBe('SAFE_SESSION_REQUIRED');
    const outbound = await openSafe('OUTBOUND');
    expect((await post(treasury.cookie, `/v1/staff/deliveries/${d.id}/prepare`, { pieceIds: [batchId], safeSessionId: outbound })).json['code']).toBe('VALIDATION');
    const ready = await post(treasury.cookie, `/v1/staff/deliveries/${d.id}/prepare`, { pieceIds: [batchId], safeSessionId: outbound, remainderSealNumber: 'S-9002' });
    expect(ready.status, JSON.stringify(ready.json)).toBe(200);
    await post(treasury.cookie, `/v1/staff/safe/${outbound}/close`);

    const split = await ctx!.db.selectFrom('inventory_pieces').select(['id', 'status', 'coin_count', 'seal_number', 'split_from_id']).where('split_from_id', '=', batchId).orderBy('coin_count').execute();
    expect(split.map((p) => [p.coin_count, p.seal_number, p.status])).toEqual([
      [3n, 'S-9001', 'RESERVED_DELIVERY'],
      [7n, 'S-9002', 'FREE'],
    ]);
    expect((await ctx!.db.selectFrom('inventory_pieces').select('status').where('id', '=', batchId).executeTakeFirstOrThrow()).status).toBe('CONVERTED');
    expect((await ctx!.db.selectFrom('inventory_backing_totals').selectAll().executeTakeFirstOrThrow()).coins).toBe(coins0);

    // staff move the booking, then cancel it
    const other = (await get(treasury.cookie, `/v1/staff/deliveries/${d.id}`)).json['days'] as DayJson[];
    const target = other.flatMap((x) => x.slots).find((s) => s.start !== d.slotStart && !s.full)!.start;
    const moved = await post(treasury.cookie, `/v1/staff/deliveries/${d.id}/reschedule`, { slotStart: target });
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    expect((moved.json['delivery'] as { slotStart: string }).slotStart).toBe(target);

    const cancel = await post(treasury.cookie, `/v1/staff/deliveries/${d.id}/cancel`, { reason: 'مشتری مراجعه نکرد' });
    expect(cancel.status, JSON.stringify(cancel.json)).toBe(200);
    expect(cancel.json['delivery']).toMatchObject({ status: 'CANCELLED', cancelledBy: 'staff', cancelReason: 'مشتری مراجعه نکرد' });
    expect(await f.balance(buyer.id, 'available', 'EMAMI_PC')).toBe(3n);
    expect(await f.balance(buyer.id, 'reserved_delivery', 'EMAMI_PC')).toBe(0n);
    expect(await f.balance(buyer.id, 'available', 'IRR')).toBe(irr0);
    const released = await ctx!.db.selectFrom('inventory_pieces').select(['status', 'reserved_for_delivery_id']).where('split_from_id', '=', batchId).where('coin_count', '=', 3n).executeTakeFirstOrThrow();
    expect(released).toEqual({ status: 'FREE', reserved_for_delivery_id: null });
    const kinds = await ctx!.db.selectFrom('customer_notifications').select('kind').where('customer_id', '=', buyer.id).execute();
    expect(kinds.map((k) => k.kind)).toEqual(expect.arrayContaining(['DELIVERY_RESCHEDULED', 'DELIVERY_CANCELLED']));
    await f.assertLedgerSound();
  });

  it('the database keeps a booking immutable and never deletes it', async () => {
    const any = await ctx!.db.selectFrom('deliveries').select(['id']).where('status', '=', 'REQUESTED').executeTakeFirst();
    const booked = any ?? { id: ((await post(buyer.cookie, '/v1/deliveries', { instrument: 'GOLD_750', barSizeMg: '1000', count: 1, slotStart: await slot() })).json['delivery'] as DeliveryJson).id };
    await expect(sql`UPDATE deliveries SET quantity = 1, version = version + 1 WHERE id = ${booked.id}`.execute(ctx!.db)).rejects.toThrow();
    await expect(sql`UPDATE deliveries SET status = 'DELIVERED', version = version + 1 WHERE id = ${booked.id}`.execute(ctx!.db)).rejects.toThrow();
    await expect(sql`DELETE FROM deliveries WHERE id = ${booked.id}`.execute(ctx!.db)).rejects.toThrow();
    const counts = (await get(treasury.cookie, '/v1/staff/deliveries')).json['counts'] as Record<string, number>;
    expect(counts['DELIVERED']).toBeGreaterThanOrEqual(1);
    expect(counts['CANCELLED']).toBeGreaterThanOrEqual(2);
    const shell = await get(treasury.cookie, '/v1/staff/dashboard/shell');
    expect(shell.status).toBe(200);
    expect((shell.json['shell'] as { counts: Record<string, number> }).counts['delivery']).toBe(counts['REQUESTED']);
  });
});
