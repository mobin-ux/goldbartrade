import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { TradingFixture, type OrderJson } from '../../../test-support/trading-fixture.js';
import { sellCapacity } from '../../money-core/pricing/application/sell-capacity.js';
import { hasOpenCountDiff } from './application/count-flag.js';

/**
 * Phase 4 slice 1: dual-control safe, piece intake with vault journals, piece-backed sell
 * capacity, and the daily-count fixture (zero diff, then a COUNT_DIFF that stops auto-approval).
 */
const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[inventory.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

interface PieceJson {
  id: string;
  code: string;
  status: string;
  eq750Mg: string | null;
  coinCount: string | null;
  backing: boolean;
}
interface CountJson {
  id: string;
  state: string;
  goldDiffMg: string | null;
  coinDiff: string | null;
  goldMgSystem: string | null;
  goldMgLedger: string | null;
}

describe.skipIf(ctx === null)('Phase 4 slice 1: inventory, safe and daily count on real PostgreSQL', () => {
  let t: TestApp;
  let f: TradingFixture;
  let treasury1: { cookie: string; id: string };
  let treasury2: { cookie: string; id: string };
  let finance: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  let gm: { cookie: string; id: string };
  let trader: { cookie: string; id: string };

  const post = (cookie: string, url: string, body: unknown = {}, key?: string) => t.request('POST', url, { cookie, body, ...(key ? { key } : {}) });

  /** treasury1 requests, finance confirms → OPEN session id. */
  async function openSafe(purpose: 'INTAKE' | 'COUNT'): Promise<string> {
    const req = await post(treasury1.cookie, '/v1/staff/safe/open', { purpose });
    expect(req.status, JSON.stringify(req.json)).toBe(201);
    const id = (req.json['session'] as { id: string }).id;
    const ok = await post(finance.cookie, `/v1/staff/safe/${id}/confirm`);
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    return id;
  }

  async function intake(body: Record<string, string>, key?: string) {
    return post(treasury1.cookie, '/v1/staff/inventory/pieces', body, key);
  }

  const backingSum = async () => (await ctx!.db.selectFrom('inventory_backing_totals').selectAll().executeTakeFirstOrThrow());

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    // Start from an empty vault so ledger vault ≡ pieces after intake journals (exit criterion 1).
    await f.drainCompany('vault_gold', 'XAU750_MG', 10_000_000n);
    await f.drainCompany('vault_coin', 'EMAMI_PC', 1_000n);
    treasury1 = await f.staff('inv.treasury1', 'TREASURY');
    treasury2 = await f.staff('inv.treasury2', 'TREASURY');
    finance = await f.staff('inv.finance', 'FINANCE');
    desk = await f.staff('inv.desk', 'DESK');
    gm = await f.staff('inv.gm', 'GENERAL_MANAGER');
    trader = await f.customer('+989127660001', 'سارا محمدی');
    await f.fundIrr(trader.id, 20_000_000_000n);
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('before any piece exists, sell capacity keeps the ledger-vault source', async () => {
    const c = await sellCapacity(ctx!.db, 'GOLD_750');
    expect(c).toMatchObject({ source: 'LEDGER', vault: 0n, ledgerVault: 0n, pieceBacked: 0n });
  });

  describe('dual-control safe (P4-3)', () => {
    it('the opener cannot confirm; desk cannot confirm; finance can', async () => {
      const req = await post(treasury1.cookie, '/v1/staff/safe/open', { purpose: 'INSPECT' });
      expect(req.status).toBe(201);
      const id = (req.json['session'] as { id: string }).id;
      expect((await post(treasury1.cookie, `/v1/staff/safe/${id}/confirm`)).json['code']).toBe('DUAL_CONTROL_REQUIRED');
      expect((await post(desk.cookie, `/v1/staff/safe/${id}/confirm`)).json['code']).toBe('FORBIDDEN');
      const ok = await post(finance.cookie, `/v1/staff/safe/${id}/confirm`);
      expect(ok.json['session']).toMatchObject({ state: 'OPEN', openerId: treasury1.id, confirmerId: finance.id });
      expect((await post(finance.cookie, `/v1/staff/safe/${id}/close`)).json['session']).toMatchObject({ state: 'CLOSED' });
      expect((await post(treasury1.cookie, `/v1/staff/safe/${id}/close`)).json['code']).toBe('ILLEGAL_STATE');
      expect((await post(desk.cookie, '/v1/staff/safe/open', { purpose: 'INSPECT' })).status).toBe(403);
      await expect(sql`UPDATE safe_access_log SET opener_id = confirmer_id WHERE id = ${id}`.execute(ctx!.db)).rejects.toThrow();
      await expect(
        sql`INSERT INTO safe_access_log (purpose, state, opener_id, confirmer_id, opened_at) VALUES ('INSPECT', 'OPEN', ${gm.id}, ${gm.id}, now())`.execute(ctx!.db),
      ).rejects.toThrow();
    });
  });

  describe('intake', () => {
    let session: string;
    beforeAll(async () => {
      session = await openSafe('INTAKE');
    });

    it('FREE intake needs an open session the actor is named on', async () => {
      const body = { kind: 'MELTED', scaleWeightMg: '112340', purityPpt: '740', assayCode: '88120', lab: 'آزمایشگاه الف', location: 'قفسه ۲' };
      expect((await intake(body)).status).toBe(400); // no safeSessionId
      const pending = await post(treasury1.cookie, '/v1/staff/safe/open', { purpose: 'INTAKE' });
      const pendingId = (pending.json['session'] as { id: string }).id;
      expect((await intake({ ...body, safeSessionId: pendingId })).json['code']).toBe('SAFE_SESSION_REQUIRED');
      await post(treasury1.cookie, `/v1/staff/safe/${pendingId}/close`);
      const outsider = await post(treasury2.cookie, '/v1/staff/inventory/pieces', { ...body, safeSessionId: session });
      expect(outsider.status).toBe(403);
      expect(outsider.json['code']).toBe('SAFE_SESSION_REQUIRED');
      expect((await t.request('POST', '/v1/staff/inventory/pieces', { cookie: treasury1.cookie, body: { ...body, safeSessionId: session }, key: null })).json['code']).toBe(
        'IDEMPOTENCY_KEY_REQUIRED',
      );
      expect((await ctx!.db.selectFrom('inventory_pieces').select('id').execute()).length).toBe(0);
    });

    it('posts Dr vault_gold / Cr capital for floor eq750; a replay posts nothing more', async () => {
      const key = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f5a01';
      const body = { kind: 'MELTED', scaleWeightMg: '112340', purityPpt: '740', assayCode: '88120', lab: 'آزمایشگاه الف', location: 'قفسه ۲', safeSessionId: session };
      const first = await intake(body, key);
      expect(first.status, JSON.stringify(first.json)).toBe(201);
      const piece = first.json['piece'] as PieceJson;
      expect(piece).toMatchObject({ code: 'P-0001', status: 'FREE', eq750Mg: '110842', backing: true });
      const replay = await intake(body, key);
      expect(replay.headers['idempotency-replayed']).toBe('true');
      expect(await f.companyBalance('vault_gold', 'XAU750_MG')).toBe(110_842n);
      const journals = await ctx!.db.selectFrom('ledger_journals').select('type').where('causation_type', '=', 'inventory_piece').where('causation_id', '=', piece.id).execute();
      expect(journals.map((j) => j.type)).toEqual(['INVENTORY_INTAKE']);
      const c = await sellCapacity(ctx!.db, 'GOLD_750');
      expect(c).toMatchObject({ source: 'PIECES', vault: 110_842n, pieceBacked: 110_842n, backingPieces: 1 });
      await f.assertLedgerSound();
    });

    it('takes in a bar and a sealed coin batch', async () => {
      const bar = await intake({ kind: 'DELIVERY_BAR', scaleWeightMg: '2500', purityPpt: '750', assayCode: '31044', location: 'کشوی تحویل', safeSessionId: session });
      expect(bar.json['piece']).toMatchObject({ code: 'B-0001', eq750Mg: '2500' });
      const coins = await intake({ kind: 'COIN_BATCH', coinCount: '64', sealNumber: '5510', location: 'صندوق سکه', safeSessionId: session });
      expect(coins.status, JSON.stringify(coins.json)).toBe(201);
      expect(coins.json['piece']).toMatchObject({ code: 'C-0001', coinCount: '64', eq750Mg: null, backing: true });
      expect(await f.companyBalance('vault_coin', 'EMAMI_PC')).toBe(64n);
      expect((await sellCapacity(ctx!.db, 'EMAMI_COIN')).vault).toBe(64n);
      expect((await intake({ kind: 'COIN_BATCH', coinCount: '1', location: 'x', safeSessionId: session })).status).toBe(400); // no seal
    });

    it('IN_TRANSIT gold posts nothing until received and assayed inside the session', async () => {
      const before = await f.companyBalance('vault_gold', 'XAU750_MG');
      const h = await intake({ kind: 'HEDGE_IN_TRANSIT', status: 'IN_TRANSIT', scaleWeightMg: '25000', location: 'از کارگاه آبشده نیکان' });
      expect(h.status, JSON.stringify(h.json)).toBe(201);
      const piece = h.json['piece'] as PieceJson;
      expect(piece).toMatchObject({ code: 'H-0001', status: 'IN_TRANSIT', eq750Mg: null, backing: false });
      expect(await f.companyBalance('vault_gold', 'XAU750_MG')).toBe(before);
      const received = await post(treasury1.cookie, `/v1/staff/inventory/pieces/${piece.id}/receive`, {
        safeSessionId: session,
        scaleWeightMg: '25010',
        purityPpt: '748',
        assayCode: '88200',
        location: 'قفسه ۱',
      });
      expect(received.status, JSON.stringify(received.json)).toBe(200);
      expect(received.json['piece']).toMatchObject({ status: 'FREE', eq750Mg: '24943', backing: true }); // floor(25010 × 748 / 750)
      expect(await f.companyBalance('vault_gold', 'XAU750_MG')).toBe(before + 24_943n);
      expect((await post(treasury1.cookie, `/v1/staff/inventory/pieces/${piece.id}/receive`, { safeSessionId: session, scaleWeightMg: '1', purityPpt: '750', assayCode: 'x', location: 'y' })).json['code']).toBe('ILLEGAL_STATE');
    });

    it('reserve / unreserve stub keeps the piece backing; the database freezes stock weight and the timeline', async () => {
      const bar = (await ctx!.db.selectFrom('inventory_pieces').selectAll().where('code', '=', 'B-0001').executeTakeFirstOrThrow());
      const reserved = await post(treasury1.cookie, `/v1/staff/inventory/pieces/${bar.id}/reserve`, { deliveryId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f7712' });
      expect(reserved.json['piece']).toMatchObject({ status: 'RESERVED_DELIVERY', backing: true });
      expect((await post(treasury1.cookie, `/v1/staff/inventory/pieces/${bar.id}/reserve`, { deliveryId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f7712' })).json['code']).toBe('ILLEGAL_STATE');
      expect((await post(treasury1.cookie, `/v1/staff/inventory/pieces/${bar.id}/unreserve`)).json['piece']).toMatchObject({ status: 'FREE' });

      await expect(sql`UPDATE inventory_pieces SET scale_weight_mg = 3000, eq750_mg = 3000, version = version + 1 WHERE id = ${bar.id}`.execute(ctx!.db)).rejects.toThrow();
      await expect(sql`UPDATE inventory_pieces SET status = 'DELIVERED', version = version + 1 WHERE id = ${bar.id}`.execute(ctx!.db)).rejects.toThrow();
      await expect(sql`DELETE FROM inventory_pieces WHERE id = ${bar.id}`.execute(ctx!.db)).rejects.toThrow();
      await expect(sql`UPDATE inventory_piece_events SET kind = 'x' WHERE piece_id = ${bar.id}`.execute(ctx!.db)).rejects.toThrow();
      await expect(
        sql`INSERT INTO inventory_pieces (code, kind, status, scale_weight_mg, purity_ppt, eq750_mg, assay_code, location)
            VALUES ('P-9999', 'MELTED', 'FREE', 1000, 740, 987, 'a', 'b')`.execute(ctx!.db),
      ).rejects.toThrow(); // eq750 must be floor(1000 × 740 / 750) = 986
      const events = await ctx!.db.selectFrom('inventory_piece_events').select('kind').where('piece_id', '=', bar.id).orderBy('created_at').orderBy('id').execute();
      expect(events.map((e) => e.kind)).toEqual(['intake', 'reserve', 'unreserve']);
    });

    it('lists pieces with filter counts', async () => {
      const res = await t.request('GET', '/v1/staff/inventory/pieces?filter=MELTED', { cookie: desk.cookie });
      expect(res.status).toBe(200);
      expect((res.json['pieces'] as PieceJson[]).map((p) => p.code)).toEqual(['P-0001']);
      expect(res.json['counts']).toMatchObject({ ALL: 4, MELTED: 1, DELIVERY_BAR: 1, COIN_BATCH: 1, IN_TRANSIT: 0 });
      // AdminTreasury search: piece code or assay / seal mark, case-insensitive; LIKE characters are literal
      const byCode = await t.request('GET', '/v1/staff/inventory/pieces?q=p-0001', { cookie: desk.cookie });
      expect((byCode.json['pieces'] as PieceJson[]).map((p) => p.code)).toEqual(['P-0001']);
      expect((byCode.json['pieces'] as Array<{ sourceName: string | null }>)[0]!.sourceName).toBeNull();
      const none = await t.request('GET', '/v1/staff/inventory/pieces?q=%25', { cookie: desk.cookie });
      expect(none.json['pieces']).toEqual([]);
      expect(none.json['total']).toBe(0);
      expect((await post(treasury1.cookie, `/v1/staff/safe/${session}/close`)).status).toBe(200);
    });
  });

  describe('daily count fixture (exit 1, partial)', () => {
    // Fixture: P-0001 110.842 + B-0001 2.500 + H-0001 24.943 = 138.285 g eq750; 64 coins.
    const FIXTURE = { goldMg: 138_285n, coins: 64n };

    it('a matching dual-control count completes with zero diff; ledger vault ≡ pieces', async () => {
      const totals = await backingSum();
      expect([totals.gold_mg, totals.coins]).toEqual([FIXTURE.goldMg, FIXTURE.coins]);
      expect(await f.companyBalance('vault_gold', 'XAU750_MG')).toBe(FIXTURE.goldMg);

      const session = await openSafe('COUNT');
      const started = await post(treasury1.cookie, '/v1/staff/vault-counts', { safeSessionId: session, goldMgCounted: FIXTURE.goldMg.toString(), coinsCounted: '64' });
      expect(started.status, JSON.stringify(started.json)).toBe(201);
      const count = started.json['count'] as CountJson;
      expect(count.state).toBe('AWAITING_CONFIRM');
      expect((await post(treasury1.cookie, '/v1/staff/vault-counts', { safeSessionId: session, goldMgCounted: '1', coinsCounted: '1' })).json['code']).toBe('COUNT_IN_PROGRESS');
      expect((await post(treasury1.cookie, `/v1/staff/vault-counts/${count.id}/confirm`)).json['code']).toBe('DUAL_CONTROL_REQUIRED');
      const done = await post(finance.cookie, `/v1/staff/vault-counts/${count.id}/confirm`);
      expect(done.status, JSON.stringify(done.json)).toBe(200);
      expect(done.json['count']).toMatchObject({ state: 'COMPLETED', goldDiffMg: '0', coinDiff: '0', goldMgSystem: '138285', goldMgLedger: '138285' });
      expect(await hasOpenCountDiff(ctx!.db)).toBe(false);
      await post(treasury1.cookie, `/v1/staff/safe/${session}/close`);
    });

    it('a short count opens COUNT_DIFF, stops auto-approval until a general manager waives it', async () => {
      const session = await openSafe('COUNT');
      const started = await post(treasury1.cookie, '/v1/staff/vault-counts', { safeSessionId: session, goldMgCounted: '137983', coinsCounted: '64' });
      const count = started.json['count'] as CountJson;
      const done = await post(finance.cookie, `/v1/staff/vault-counts/${count.id}/confirm`);
      expect(done.json['count']).toMatchObject({ state: 'COMPLETED', goldDiffMg: '-302', coinDiff: '0' });
      const items = await ctx!.db.selectFrom('reconciliation_items').selectAll().where('ref_id', '=', count.id).execute();
      expect(items.map((i) => [i.kind, i.state, i.unit, i.amount])).toEqual([['COUNT_DIFF', 'OPEN', 'XAU750_MG', -302n]]);
      expect(await hasOpenCountDiff(ctx!.db)).toBe(true);
      // the ledger is never adjusted by a count
      expect(await f.companyBalance('vault_gold', 'XAU750_MG')).toBe(138_285n);

      const BUY = { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '1000' };
      const blocked = await f.order(trader.cookie, BUY);
      expect(blocked.status).toBe('PENDING');
      expect(JSON.parse(JSON.stringify((await f.orderRow(blocked.id)).risk_flags))).toMatchObject({ COUNT_OPEN_DIFF: true });

      const treasury = await t.request('GET', '/v1/staff/treasury', { cookie: desk.cookie });
      expect(treasury.status).toBe(200);
      expect(treasury.json['treasury']).toMatchObject({ countDiffOpen: true, gold: { source: 'PIECES', vault: '138285', ledgerVault: '138285' } });
      expect((treasury.json['treasury'] as { goldHolders: number }).goldHolders).toBeGreaterThanOrEqual(0);
      // every bar size on offer is listed, in stock or not
      const bars = (treasury.json['treasury'] as { deliveryBars: Array<{ sizeMg: string; free: number }> }).deliveryBars;
      expect(bars.map((b) => b.sizeMg)).toEqual(expect.arrayContaining(['1000', '2500', '5000', '10000', '20000']));
      expect(bars.find((b) => b.sizeMg === '10000')?.free).toBe(0);

      expect((await post(finance.cookie, `/v1/staff/vault-counts/reconciliation/${items[0]!.id}/waive`, { note: 'شمارش مجدد' })).json['code']).toBe('FORBIDDEN');
      const waived = await post(gm.cookie, `/v1/staff/vault-counts/reconciliation/${items[0]!.id}/waive`, { note: 'شمارش مجدد درست بود' });
      expect(waived.status, JSON.stringify(waived.json)).toBe(200);
      expect(await hasOpenCountDiff(ctx!.db)).toBe(false);
      const auto = await f.order(trader.cookie, BUY);
      expect((auto as OrderJson).status).toBe('COMPLETED');
      await post(treasury1.cookie, `/v1/staff/safe/${session}/close`);
      await f.assertLedgerSound();
    });
  });

  it('treasury read needs a staff session; mutations need open_safe', async () => {
    expect((await t.request('GET', '/v1/staff/treasury', { cookie: trader.cookie })).status).toBe(401);
    expect((await post(desk.cookie, '/v1/staff/inventory/pieces', { kind: 'MELTED', scaleWeightMg: '1', location: 'x', status: 'IN_TRANSIT' })).status).toBe(403);
  });

  // last: it adds a piece, and the counts above are exact
  describe('duplicate pieces', () => {
    it('registers one gold piece once: same assay code and laboratory (P4-41)', async () => {
      const session = await openSafe('INTAKE');
      const vault = await f.companyBalance('vault_gold', 'XAU750_MG');
      const journals = async () => (await ctx!.db.selectFrom('ledger_journals').select('id').execute()).length;
      const before = await journals();
      const body = { kind: 'MELTED', scaleWeightMg: '112340', purityPpt: '740', location: 'قفسه ۲', safeSessionId: session };
      for (const same of [
        { assayCode: '88120', lab: 'آزمایشگاه الف' },
        { assayCode: ' ۸۸۱۲۰', lab: 'آزمايشگاه  الف' }, // Persian digits, an Arabic yeh, spaces
        { assayCode: '88120' }, // no laboratory named: it may be the same piece
      ]) {
        const res = await intake({ ...body, ...same });
        expect(res.status, JSON.stringify(res.json)).toBe(409);
        expect(res.json).toMatchObject({ code: 'PIECE_ALREADY_REGISTERED', details: { pieceCode: 'P-0001' } });
      }
      const both = await Promise.all([1, 2].map(() => intake({ ...body, kind: 'DELIVERY_BAR', scaleWeightMg: '2500', purityPpt: '750', assayCode: '70001' })));
      expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await journals()).toBe(before + 1);
      expect(await f.companyBalance('vault_gold', 'XAU750_MG')).toBe(vault + 2_500n);
      await f.assertLedgerSound();
    });
  });
});
