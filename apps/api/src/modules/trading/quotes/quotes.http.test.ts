import { asPpm, computeBuyByToman, computeSell, publishCustomerPrices } from '@sharghi/money';
import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../../db/kysely.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { FakeSmsAdapter } from '../../platform/adapters/fakes.js';
import { SMS_PORT } from '../../platform/adapters/ports.js';
import { buildTotp } from '../../platform/identity-access/application/staff-auth.service.js';
import { StaffProvisioningService } from '../../platform/identity-access/application/staff-provisioning.service.js';
import { QuoteService } from './application/quote.service.js';

/**
 * Phase 3 slice 2: quotes on real PostgreSQL (skips cleanly without one). Trading hours are
 * overridden to a 24 h session so the suite does not depend on the wall clock.
 */
const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[quotes.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

const PASSWORD = 'correct horse battery staple';
/** FakePriceFeedAdapter mids and seeded spreads / fee. */
const GOLD = publishCustomerPrices(24_700_000n, asPpm(5000n), asPpm(5000n), 1000n);
const COIN = publishCustomerPrices(85_000_000n, asPpm(5000n), asPpm(5000n), 100_000n);
const FEE = asPpm(5000n);

interface QuoteJson {
  id: string;
  humanCode: string;
  status: string;
  priceToman: string;
  quantity: string;
  notionalIrr: string;
  feeIrr: string;
  feeToman: string;
  totalIrr: string;
  expiresAt: string;
  createdAt: string;
}

function allDayHours(extra?: { extraSpreadPpm: number }): string {
  const session = { open: '00:00', close: '24:00', ...(extra ?? {}) };
  const weekly = Object.fromEntries(['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'].map((d) => [d, [session]]));
  return JSON.stringify({ timezone: 'Asia/Tehran', weekly, closedOnOfficialHolidays: true });
}

describe.skipIf(ctx === null)('Phase 3 slice 2: quotes on real PostgreSQL', () => {
  let t: TestApp;
  let sms: FakeSmsAdapter;
  let deskCookie: string;
  let customerCookie: string;
  let otherCookie: string;
  let customerId: string;

  async function setSetting(key: string, value: string, type: 'integer' | 'json'): Promise<void> {
    await sql`INSERT INTO settings (key, value_json, value_type, affects_money) VALUES (${key}, ${value}::jsonb, ${type}, true)`.execute(ctx!.db);
  }

  async function login(mobile: string): Promise<string> {
    expect((await t.request('POST', '/v1/auth/otp/request', { body: { mobile } })).status).toBe(200);
    const code = [...sms.sent].reverse().find((m) => m.mobileE164 === mobile)!.code;
    const verify = await t.request('POST', '/v1/auth/otp/verify', { body: { mobile, code } });
    expect(verify.status).toBe(200);
    return verify.cookie!;
  }

  const quote = (body: unknown, opts: { cookie?: string; key?: string | null } = {}) =>
    t.request('POST', '/v1/quotes', { cookie: opts.cookie ?? customerCookie, body, ...(opts.key !== undefined ? { key: opts.key } : {}) });

  const kill = (body: unknown) => t.request('PATCH', '/v1/staff/market', { cookie: deskCookie, body: { kill: body } });

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    sms = t.app.get<FakeSmsAdapter>(SMS_PORT);
    await sql`INSERT INTO staff_ip_allowlist (cidr, label) VALUES ('127.0.0.1/32', 'test loopback')`.execute(ctx!.db);
    const desk = await t.app.get(StaffProvisioningService).provision({ username: 'quote.desk', password: PASSWORD, displayName: 'desk', roleCode: 'DESK' });
    const res = await t.request('POST', '/v1/staff/auth/login', {
      body: { username: 'quote.desk', password: PASSWORD, totp: buildTotp(desk.totpSecretBase32, 'quote.desk').generate() },
    });
    expect(res.status).toBe(200);
    deskCookie = res.cookie!;

    await setSetting('market.trading_hours', allDayHours(), 'json');
    const published = await t.request('POST', '/v1/staff/pricing/publish', { cookie: deskCookie, body: {} });
    expect(published.status, JSON.stringify(published.json)).toBe(201);

    customerCookie = await login('+989127229001');
    otherCookie = await login('+989127229002');
    const c = await ctx!.db.selectFrom('customers').select('id').where('mobile_e164', '=', '+989127229001').executeTakeFirstOrThrow();
    customerId = c.id;
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  describe('issue', () => {
    it('BUY gold by Toman: server figures, 30 s validity, no internal mid, idempotent replay', async () => {
      const key = uuidv7();
      const body = { instrument: 'GOLD_750', side: 'BUY', inputMode: 'TOMAN', amountToman: '10000000', totalIrr: '1', priceToman: '1' };
      const res = await quote(body, { key });
      expect(res.status, JSON.stringify(res.json)).toBe(201);
      const q = res.json['quote'] as QuoteJson;
      const expected = computeBuyByToman({ payToman: 10_000_000n, priceTomanPerUnit: GOLD.customerBuyToman, feePpm: FEE, unit: 'GOLD' });
      expect(q).toMatchObject({
        status: 'ISSUED',
        priceToman: GOLD.customerBuyToman.toString(),
        quantity: expected.quantity.toString(),
        notionalIrr: expected.grossIrr.toString(),
        feeIrr: expected.feeIrr.toString(),
        feeToman: expected.feeTomanDisplay.toString(),
        totalIrr: '100000000',
      });
      expect(q.humanCode).toMatch(/^Q-[0-9A-F]{12}$/);
      expect(Date.parse(q.expiresAt) - Date.parse(q.createdAt)).toBe(30_000);
      expect(Object.keys(q)).not.toContain('referenceMidToman');

      const replay = await quote(body, { key });
      expect(replay.status).toBe(201);
      expect(replay.headers['idempotency-replayed']).toBe('true');
      expect(replay.json).toEqual(res.json);
      const rows = await ctx!.db.selectFrom('quotes').selectAll().where('customer_id', '=', customerId).execute();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ reference_mid_toman: 24_700_000n, fee_ppm: 5000n, calendar_extra_ppm: 0n, input_mode: 'TOMAN' });
    });

    it('BUY coins by Toman charges only the coins bought, never the leftover (P3-21)', async () => {
      const res = await quote({ instrument: 'EMAMI_COIN', side: 'BUY', inputMode: 'TOMAN', amountToman: '170000000' });
      expect(res.status, JSON.stringify(res.json)).toBe(201);
      const byAmount = res.json['quote'] as QuoteJson;
      const one = (await quote({ instrument: 'EMAMI_COIN', side: 'BUY', inputMode: 'QUANTITY', quantity: '1' })).json['quote'] as QuoteJson;
      expect(byAmount).toMatchObject({ quantity: '1', notionalIrr: one.notionalIrr, feeIrr: one.feeIrr, totalIrr: one.totalIrr });
      expect(BigInt(byAmount.totalIrr)).toBeLessThan(1_000_000_000n);
    });

    it('SELL coin by quantity returns the net the customer receives', async () => {
      const res = await quote({ instrument: 'EMAMI_COIN', side: 'SELL', inputMode: 'QUANTITY', quantity: '2' });
      expect(res.status, JSON.stringify(res.json)).toBe(201);
      const expected = computeSell({ quantity: 2n, priceTomanPerUnit: COIN.customerSellToman, feePpm: FEE, unit: 'COIN' });
      expect(res.json['quote']).toMatchObject({
        priceToman: COIN.customerSellToman.toString(),
        quantity: '2',
        notionalIrr: expected.grossIrr.toString(),
        totalIrr: expected.totalIrr.toString(),
      });
    });

    it('requires an Idempotency-Key, a session and valid inputs', async () => {
      const body = { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '1000' };
      const noKey = await quote(body, { key: null });
      expect(noKey.status).toBe(400);
      expect(noKey.json['code']).toBe('IDEMPOTENCY_KEY_REQUIRED');
      expect((await t.request('POST', '/v1/quotes', { body })).status).toBe(401);
      expect((await quote({ ...body, side: 'SELL', inputMode: 'TOMAN', amountToman: '1000000' })).status).toBe(400);
    });

    it('enforces the instrument minimum and the minimum notional', async () => {
      const tooFewMg = await quote({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '99' });
      expect(tooFewMg.status).toBe(422);
      expect(tooFewMg.json['code']).toBe('AMOUNT_BELOW_MINIMUM');
      const lessThanACoin = await quote({ instrument: 'EMAMI_COIN', side: 'BUY', inputMode: 'TOMAN', amountToman: '50000000' });
      expect(lessThanACoin.json['code']).toBe('AMOUNT_BELOW_MINIMUM');
      await setSetting('trading.min_notional_toman', '3000000', 'integer');
      const belowNotional = await quote({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '100' });
      expect(belowNotional.json['code']).toBe('AMOUNT_BELOW_MINIMUM');
      await setSetting('trading.min_notional_toman', '100000', 'integer');
      expect((await quote({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '100' })).status).toBe(201);
    });

    it('refuses a killed side and a closed market', async () => {
      expect((await kill({ scope: 'INSTRUMENT_SIDE', instrument: 'GOLD_750', side: 'BUY', enabled: true })).status).toBe(200);
      const killed = await quote({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '1000' });
      expect(killed.status).toBe(409);
      expect(killed.json['code']).toBe('SIDE_DISABLED');
      expect((await quote({ instrument: 'GOLD_750', side: 'SELL', inputMode: 'QUANTITY', quantity: '1000' })).status).toBe(201);
      await kill({ scope: 'INSTRUMENT_SIDE', instrument: 'GOLD_750', side: 'BUY', enabled: false });

      await kill({ scope: 'GLOBAL', enabled: true });
      const closed = await quote({ instrument: 'EMAMI_COIN', side: 'BUY', inputMode: 'QUANTITY', quantity: '1' });
      expect(closed.status).toBe(409);
      expect(closed.json['code']).toBe('MARKET_CLOSED');
      await kill({ scope: 'GLOBAL', enabled: false });
    });

    it('refuses a stale published price', async () => {
      await setSetting('pricing.staleness_seconds', '0', 'integer');
      await new Promise((r) => setTimeout(r, 20));
      const stale = await quote({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '1000' });
      expect(stale.status).toBe(409);
      expect(stale.json['code']).toBe('PRICE_STALE');
      await setSetting('pricing.staleness_seconds', '60', 'integer');
    });

    it('bakes the session calendar extra into the quoted side price', async () => {
      await setSetting('market.trading_hours', allDayHours({ extraSpreadPpm: 2000 }), 'json');
      const buy = await quote({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '1000' });
      expect(buy.status, JSON.stringify(buy.json)).toBe(201);
      const withExtra = publishCustomerPrices(24_700_000n, asPpm(7000n), asPpm(7000n), 1000n);
      expect((buy.json['quote'] as QuoteJson).priceToman).toBe(withExtra.customerBuyToman.toString());
      const sell = await quote({ instrument: 'GOLD_750', side: 'SELL', inputMode: 'QUANTITY', quantity: '1000' });
      expect((sell.json['quote'] as QuoteJson).priceToman).toBe(withExtra.customerSellToman.toString());
      const row = await ctx!.db.selectFrom('quotes').select('calendar_extra_ppm').where('id', '=', (sell.json['quote'] as QuoteJson).id).executeTakeFirstOrThrow();
      expect(row.calendar_extra_ppm).toBe(2000n);
      await setSetting('market.trading_hours', allDayHours(), 'json');
    });
  });

  describe('terms', () => {
    it('previews the lockable side price, fee and minimums without issuing a quote', async () => {
      const before = await ctx!.db.selectFrom('quotes').select('id').execute();
      const buy = await t.request('GET', '/v1/quotes/terms?instrument=GOLD_750&side=BUY', { cookie: customerCookie });
      expect(buy.status, JSON.stringify(buy.json)).toBe(200);
      expect(buy.json['terms']).toMatchObject({
        instrument: 'GOLD_750',
        side: 'BUY',
        priceToman: GOLD.customerBuyToman.toString(),
        feePpm: '5000',
        minQuantity: '100',
        minNotionalToman: '100000',
        quoteValiditySeconds: 30,
        reviewWindowSeconds: 120,
        stale: false,
      });
      const sell = await t.request('GET', '/v1/quotes/terms?instrument=EMAMI_COIN&side=SELL', { cookie: customerCookie });
      expect(sell.json['terms']).toMatchObject({ priceToman: COIN.customerSellToman.toString(), minQuantity: '1' });
      expect(await ctx!.db.selectFrom('quotes').select('id').execute()).toHaveLength(before.length);
    });

    it('includes the session calendar extra, and needs a session and valid inputs', async () => {
      await setSetting('market.trading_hours', allDayHours({ extraSpreadPpm: 2000 }), 'json');
      const res = await t.request('GET', '/v1/quotes/terms?instrument=GOLD_750&side=BUY', { cookie: customerCookie });
      const withExtra = publishCustomerPrices(24_700_000n, asPpm(7000n), asPpm(7000n), 1000n);
      expect((res.json['terms'] as { priceToman: string }).priceToman).toBe(withExtra.customerBuyToman.toString());
      await setSetting('market.trading_hours', allDayHours(), 'json');
      expect((await t.request('GET', '/v1/quotes/terms?instrument=GOLD_750&side=BUY')).status).toBe(401);
      expect((await t.request('GET', '/v1/quotes/terms?instrument=SILVER&side=BUY', { cookie: customerCookie })).status).toBe(400);
    });
  });

  describe('read and consume', () => {
    it('GET is scoped to the owner', async () => {
      const created = await quote({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '500' });
      const id = (created.json['quote'] as QuoteJson).id;
      const own = await t.request('GET', `/v1/quotes/${id}`, { cookie: customerCookie });
      expect(own.status).toBe(200);
      expect(own.json['quote']).toEqual({ ...(created.json['quote'] as object), now: (own.json['quote'] as { now: string }).now });
      expect((await t.request('GET', `/v1/quotes/${id}`, { cookie: otherCookie })).status).toBe(404);
      expect((await t.request('GET', '/v1/quotes/not-a-uuid', { cookie: customerCookie })).status).toBe(400);
    });

    it('requireLive + markConsumed use a quote exactly once; figures are immutable', async () => {
      const service = t.app.get(QuoteService);
      const created = await quote({ instrument: 'GOLD_750', side: 'SELL', inputMode: 'QUANTITY', quantity: '1000' });
      const id = (created.json['quote'] as QuoteJson).id;
      const orderId = uuidv7();
      // consumed_order_id references orders (007): a minimal order row for this quote
      await sql`
        INSERT INTO orders (id, human_code, customer_id, quote_id, instrument_code, side, state, quantity, locked_price_toman,
                            reference_mid_toman, fee_ppm, notional_irr, fee_irr, total_irr, review_deadline)
        SELECT ${orderId}::uuid, 'SG-' || upper(right(replace(${orderId}, '-', ''), 12)), customer_id, id, instrument_code, side,
               'PENDING_REVIEW', quantity, locked_price_toman, reference_mid_toman, fee_ppm, notional_irr, fee_irr, total_irr,
               now() + interval '2 minutes'
          FROM quotes WHERE id = ${id}`.execute(ctx!.db);

      const otherCustomer = await withTransaction(ctx!.db, (trx) => service.requireLive(trx, id, uuidv7()));
      expect(otherCustomer).toMatchObject({ ok: false, status: 404 });

      await withTransaction(ctx!.db, async (trx) => {
        const live = await service.requireLive(trx, id, customerId);
        expect(live.ok).toBe(true);
        await service.markConsumed(trx, id, orderId);
      });
      const again = await withTransaction(ctx!.db, (trx) => service.requireLive(trx, id, customerId));
      expect(again).toMatchObject({ ok: false, code: 'QUOTE_CONSUMED' });
      await expect(withTransaction(ctx!.db, (trx) => service.markConsumed(trx, id, uuidv7()))).rejects.toThrow('Quote has already been used');
      expect((await t.request('GET', `/v1/quotes/${id}`, { cookie: customerCookie })).json['quote']).toMatchObject({ status: 'CONSUMED' });

      await expect(sql`UPDATE quotes SET total_irr = total_irr + 1 WHERE id = ${id}`.execute(ctx!.db)).rejects.toThrow(/immutable/);
      await expect(sql`DELETE FROM quotes WHERE id = ${id}`.execute(ctx!.db)).rejects.toThrow();
    });

    it('expires by the database clock', async () => {
      await setSetting('trading.quote_validity_seconds', '1', 'integer');
      const created = await quote({ instrument: 'EMAMI_COIN', side: 'BUY', inputMode: 'QUANTITY', quantity: '1' });
      expect(created.status, JSON.stringify(created.json)).toBe(201);
      const id = (created.json['quote'] as QuoteJson).id;
      await setSetting('trading.quote_validity_seconds', '30', 'integer');
      await new Promise((r) => setTimeout(r, 1_100));
      const service = t.app.get(QuoteService);
      const expired = await withTransaction(ctx!.db, (trx) => service.requireLive(trx, id, customerId));
      expect(expired).toMatchObject({ ok: false, code: 'QUOTE_EXPIRED' });
      expect((await t.request('GET', `/v1/quotes/${id}`, { cookie: customerCookie })).json['quote']).toMatchObject({ status: 'EXPIRED' });
    });
  });
});
