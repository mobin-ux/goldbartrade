import { asPpm, publishCustomerPrices } from '@sharghi/money';
import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { FakeSmsAdapter } from '../../platform/adapters/fakes.js';
import { SMS_PORT } from '../../platform/adapters/ports.js';
import { buildTotp } from '../../platform/identity-access/application/staff-auth.service.js';
import { StaffProvisioningService } from '../../platform/identity-access/application/staff-provisioning.service.js';
import { LedgerService } from '../ledger/application/ledger.service.js';

/**
 * Phase 3 slice 1: pricing publish / read APIs, spread and manual-price approvals, sell capacity,
 * market status and kill switches. Runs on real PostgreSQL (skips cleanly without one).
 */
const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[pricing.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

const PASSWORD = 'correct horse battery staple';
/** FakePriceFeedAdapter mids. */
const FEED_MID = { GOLD_750: 24_700_000n, EMAMI_COIN: 85_000_000n } as const;
const STEP = { GOLD_750: 1000n, EMAMI_COIN: 100_000n } as const;

interface Staff {
  id: string;
  username: string;
  secret: string;
  cookie?: string;
}

interface StaffPrice {
  instrument: 'GOLD_750' | 'EMAMI_COIN';
  midToman: string;
  buySpreadPpm: string;
  customerBuyToman: string;
  customerSellToman: string;
  source: string;
  stale: boolean;
}

describe.skipIf(ctx === null)('Phase 3 slice 1: pricing and market calendar on real PostgreSQL', () => {
  let t: TestApp;
  let sms: FakeSmsAdapter;
  let ledger: LedgerService;
  const staff: Record<string, Staff> = {};
  let customerCookie: string;

  async function provision(username: string, roleCode: string): Promise<Staff> {
    const p = await t.app.get(StaffProvisioningService).provision({ username, password: PASSWORD, displayName: username, roleCode });
    return { id: p.id, username, secret: p.totpSecretBase32 };
  }

  async function cookieOf(s: Staff): Promise<string> {
    if (s.cookie) return s.cookie;
    const res = await t.request('POST', '/v1/staff/auth/login', {
      body: { username: s.username, password: PASSWORD, totp: buildTotp(s.secret, s.username).generate() },
    });
    expect(res.status).toBe(200);
    s.cookie = res.cookie!;
    return s.cookie;
  }

  async function staffPricing() {
    const res = await t.request('GET', '/v1/staff/pricing', { cookie: await cookieOf(staff['gm']!) });
    expect(res.status).toBe(200);
    return res.json['pricing'] as {
      instruments: Array<{
        instrument: string;
        latest: StaffPrice | null;
        settings: { buySpreadPpm: string; sellSpreadPpm: string; feePpm: string };
        capacity: { vault: string; customerLiabilities: string; capacity: string };
      }>;
      settings: { buySpreadPpm: string; sellSpreadPpm: string; feePpm: string; stalenessSeconds: number; spikePpmPerMinute: number; quoteValiditySeconds: number };
    };
  }

  async function approveViaMakerChecker(type: string, payload: Record<string, unknown>) {
    const submitted = await t.request('POST', '/v1/staff/approvals', { cookie: await cookieOf(staff['gm']!), body: { type, payload } });
    expect(submitted.status, JSON.stringify(submitted.json)).toBe(201);
    const id = (submitted.json['approval'] as { id: string }).id;
    const approved = await t.request('POST', `/v1/staff/approvals/${id}/approve`, { cookie: await cookieOf(staff['gm2']!) });
    expect(approved.status, JSON.stringify(approved.json)).toBe(200);
    return approved.json['approval'] as { state: string; outcome: string };
  }

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    sms = t.app.get<FakeSmsAdapter>(SMS_PORT);
    ledger = t.app.get(LedgerService);
    await sql`INSERT INTO staff_ip_allowlist (cidr, label) VALUES ('127.0.0.1/32', 'test loopback')`.execute(ctx!.db);
    staff['gm'] = await provision('price.gm', 'GENERAL_MANAGER');
    staff['gm2'] = await provision('price.gm2', 'GENERAL_MANAGER');
    staff['desk'] = await provision('price.desk', 'DESK');
    staff['fin'] = await provision('price.fin', 'FINANCE');

    const mobile = '+989127119001';
    expect((await t.request('POST', '/v1/auth/otp/request', { body: { mobile } })).status).toBe(200);
    const code = [...sms.sent].reverse().find((m) => m.mobileE164 === mobile)!.code;
    const verify = await t.request('POST', '/v1/auth/otp/verify', { body: { mobile, code } });
    expect(verify.status).toBe(200);
    customerCookie = verify.cookie!;
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  // -------------------------------------------------------------------------
  describe('publish', () => {
    it('starts with no published price and refuses customers on staff routes', async () => {
      const view = await staffPricing();
      expect(view.instruments.map((i) => i.latest)).toEqual([null, null]);
      expect(view.settings).toMatchObject({ buySpreadPpm: '5000', sellSpreadPpm: '5000', feePpm: '5000' });
      expect((await t.request('GET', '/v1/prices', { cookie: customerCookie })).json['prices']).toEqual([]);
      expect((await t.request('GET', '/v1/staff/pricing', { cookie: customerCookie })).status).toBe(401);
    });

    it('requires an Idempotency-Key and the price permission', async () => {
      const desk = await cookieOf(staff['desk']!);
      const noKey = await t.request('POST', '/v1/staff/pricing/publish', { cookie: desk, body: {}, key: null });
      expect(noKey.status).toBe(400);
      expect(noKey.json['code']).toBe('IDEMPOTENCY_KEY_REQUIRED');
      const fin = await t.request('POST', '/v1/staff/pricing/publish', { cookie: await cookieOf(staff['fin']!), body: {} });
      expect(fin.status).toBe(403);
    });

    it('fetches a fresh mid, publishes both instruments with @sharghi/money rounding, and replays idempotently', async () => {
      const key = uuidv7();
      const desk = await cookieOf(staff['desk']!);
      const res = await t.request('POST', '/v1/staff/pricing/publish', { cookie: desk, body: {}, key });
      expect(res.status, JSON.stringify(res.json)).toBe(201);
      const prices = res.json['prices'] as StaffPrice[];
      expect(prices).toHaveLength(2);
      for (const p of prices) {
        const expected = publishCustomerPrices(FEED_MID[p.instrument], asPpm(5000n), asPpm(5000n), STEP[p.instrument]);
        expect(p).toMatchObject({
          midToman: FEED_MID[p.instrument].toString(),
          customerBuyToman: expected.customerBuyToman.toString(),
          customerSellToman: expected.customerSellToman.toString(),
          source: 'PRIMARY',
          stale: false,
        });
      }

      const replay = await t.request('POST', '/v1/staff/pricing/publish', { cookie: desk, body: {}, key });
      expect(replay.status).toBe(201);
      expect(replay.headers['idempotency-replayed']).toBe('true');
      expect(replay.json).toEqual(res.json);
      const count = await ctx!.db.selectFrom('published_prices').select(sql<string>`count(*)::text`.as('n')).executeTakeFirstOrThrow();
      expect(count.n).toBe('2');

      const reuse = await t.request('POST', '/v1/staff/pricing/publish', { cookie: desk, body: { instrument: 'GOLD_750' }, key });
      expect(reuse.status).toBe(422);

      const audit = await ctx!.db.selectFrom('audit_events').select('entity_id').where('action', '=', 'pricing.published').execute();
      expect(audit.map((a) => a.entity_id).sort()).toEqual(prices.map((p) => (p as unknown as { id: string }).id).sort());
    });

    it('records feed ticks on ingest', async () => {
      const res = await t.request('POST', '/v1/staff/pricing/ingest', { cookie: await cookieOf(staff['desk']!), body: { instrument: 'GOLD_750' } });
      expect(res.status).toBe(201);
      expect(res.json['ticks']).toMatchObject([{ instrument: 'GOLD_750', midToman: '24700000', source: 'PRIMARY' }]);
    });
  });

  // -------------------------------------------------------------------------
  describe('customer prices', () => {
    it('shows one side-appropriate price per instrument', async () => {
      const list = await t.request('GET', '/v1/prices', { cookie: customerCookie });
      expect(list.status).toBe(200);
      const buy = publishCustomerPrices(FEED_MID.GOLD_750, asPpm(5000n), asPpm(5000n), STEP.GOLD_750);
      const prices = list.json['prices'] as Array<{ instrument: string; side: string; priceToman: string; stale: boolean; change24hToman: string | null }>;
      expect(prices.find((p) => p.instrument === 'GOLD_750')).toMatchObject({ side: 'BUY', priceToman: buy.customerBuyToman.toString(), stale: false, change24hToman: null });

      const sell = await t.request('GET', '/v1/prices/GOLD_750?side=SELL', { cookie: customerCookie });
      expect(sell.status).toBe(200);
      expect(sell.json['price']).toMatchObject({ side: 'SELL', priceToman: buy.customerSellToman.toString() });
      expect(Object.keys(sell.json['price'] as object)).not.toContain('midToman');

      expect((await t.request('GET', '/v1/prices/SILVER', { cookie: customerCookie })).status).toBe(400);
      expect((await t.request('GET', '/v1/prices')).status).toBe(401);
    });
  });

  // -------------------------------------------------------------------------
  describe('approvals', () => {
    it('UPDATE_SPREAD_FEE changes the setting and republishes from the latest fresh tick', async () => {
      const desk = await cookieOf(staff['desk']!);
      const direct = await t.request('POST', '/v1/staff/approvals', { cookie: desk, body: { type: 'UPDATE_SPREAD_FEE', payload: { buySpreadPpm: 4500 } } });
      expect(direct.status).toBe(400);

      const decided = await approveViaMakerChecker('UPDATE_SPREAD_FEE', { buySpreadPpm: '4500', instrumentCode: 'GOLD_750' });
      expect(decided.state).toBe('APPROVED');
      expect(decided.outcome).toContain('republished GOLD_750');
      const view = await staffPricing();
      expect(view.settings.buySpreadPpm).toBe('4500');
      const gold = view.instruments.find((i) => i.instrument === 'GOLD_750')!.latest!;
      const expected = publishCustomerPrices(FEED_MID.GOLD_750, asPpm(4500n), asPpm(5000n), STEP.GOLD_750);
      expect(gold).toMatchObject({ buySpreadPpm: '4500', customerBuyToman: expected.customerBuyToman.toString() });
    });

    it('refuses a manual price too far from the current one, when asked and again when approved (P3-55)', async () => {
      const until = new Date(Date.now() + 3_600_000).toISOString();
      const ask = async (midToman: string) =>
        t.request('POST', '/v1/staff/approvals', { cookie: await cookieOf(staff['gm']!), body: { type: 'SET_MANUAL_PRICE', payload: { instrumentCode: 'GOLD_750', midToman, effectiveUntil: until } } });
      // two digits too many, one digit missing, and just beyond 5 %
      for (const mid of ['2470000000', '2470000', '25935001', '23464999']) {
        const res = await ask(mid);
        expect(res.status, mid).toBe(422);
        expect(res.json).toMatchObject({ code: 'PRICE_MOVE_TOO_LARGE', details: { currentMidToman: '24700000', midToman: mid, limitPpm: '50000' } });
      }
      const waiting = await ctx!.db.selectFrom('approval_requests').select('id').where('type', '=', 'SET_MANUAL_PRICE').execute();
      expect(waiting).toEqual([]);

      // exactly 5 % may be asked for; with a tighter limit by then, the approval itself is refused
      const asked = await ask('25935000');
      expect(asked.status, JSON.stringify(asked.json)).toBe(201);
      const id = (asked.json['approval'] as { id: string }).id;
      await approveViaMakerChecker('UPDATE_SETTING_MONEY', { key: 'pricing.manual_max_move_ppm', value: 10_000 });
      const approved = await t.request('POST', `/v1/staff/approvals/${id}/approve`, { cookie: await cookieOf(staff['gm2']!) });
      expect(approved.status).toBe(422);
      expect(approved.json['code']).toBe('PRICE_MOVE_TOO_LARGE');
      expect(await ctx!.db.selectFrom('manual_prices').select('id').execute()).toEqual([]);
      await t.request('POST', `/v1/staff/approvals/${id}/reject`, { cookie: await cookieOf(staff['gm2']!), body: { reason: 'test' } });
    });

    it('caps spreads and fees, whichever request sets them (P3-56)', async () => {
      const ask = async (type: string, payload: Record<string, unknown>) => t.request('POST', '/v1/staff/approvals', { cookie: await cookieOf(staff['gm']!), body: { type, payload } });
      for (const res of [
        await ask('UPDATE_SPREAD_FEE', { feePpm: '900000' }),
        await ask('UPDATE_SPREAD_FEE', { sellSpreadPpm: '50001', scope: 'GOLD_750' }),
        await ask('UPDATE_SETTING_MONEY', { key: 'fees.commission_ppm', value: 900_000 }),
        await ask('UPDATE_SETTING_MONEY', { key: 'pricing.sell_spread_ppm.EMAMI_COIN', value: -1 }),
      ]) {
        expect(res.status, JSON.stringify(res.json)).toBe(422);
        expect(res.json['code']).toBe('SPREAD_FEE_TOO_LARGE');
      }
    });

    it('SET_MANUAL_PRICE activates a manual mid and publishes from MANUAL (AdminPricing coin sample)', async () => {
      // the board's coin price is three times the fake feed's: a move that large needs the limit raised first
      await approveViaMakerChecker('UPDATE_SETTING_MONEY', { key: 'pricing.manual_max_move_ppm', value: 2_000_000 });
      const until = new Date(Date.now() + 3_600_000).toISOString();
      const decided = await approveViaMakerChecker('SET_MANUAL_PRICE', { instrumentCode: 'EMAMI_COIN', midToman: '253350000', effectiveUntil: until });
      expect(decided.state).toBe('APPROVED');
      const coin = (await staffPricing()).instruments.find((i) => i.instrument === 'EMAMI_COIN')!.latest!;
      // buy spread is 4500 after the previous test; sell 5000 -> 252,100,000
      const expected = publishCustomerPrices(253_350_000n, asPpm(4500n), asPpm(5000n), STEP.EMAMI_COIN);
      expect(coin).toMatchObject({ source: 'MANUAL', midToman: '253350000', customerSellToman: '252100000' });
      expect(coin.customerBuyToman).toBe(expected.customerBuyToman.toString());

      const manual = await ctx!.db.selectFrom('manual_prices').select(['state', 'created_by', 'approved_by']).execute();
      expect(manual).toEqual([{ state: 'ACTIVE', created_by: staff['gm']!.id, approved_by: staff['gm2']!.id }]);

      // a direct publish keeps using the active manual mid, without calling the feed for the coin
      const again = await t.request('POST', '/v1/staff/pricing/publish', { cookie: await cookieOf(staff['desk']!), body: { instrument: 'EMAMI_COIN' } });
      expect(again.status).toBe(201);
      expect((again.json['prices'] as StaffPrice[])[0]).toMatchObject({ source: 'MANUAL', midToman: '253350000' });
      await approveViaMakerChecker('UPDATE_SETTING_MONEY', { key: 'pricing.manual_max_move_ppm', value: 50_000 });
    });

    it('refuses a manual price whose window already passed (approval stays pending)', async () => {
      const submitted = await t.request('POST', '/v1/staff/approvals', {
        cookie: await cookieOf(staff['gm']!),
        body: { type: 'SET_MANUAL_PRICE', payload: { instrumentCode: 'GOLD_750', midToman: '24000000', effectiveUntil: '2020-01-01T00:00:00Z' } },
      });
      const id = (submitted.json['approval'] as { id: string }).id;
      const approved = await t.request('POST', `/v1/staff/approvals/${id}/approve`, { cookie: await cookieOf(staff['gm2']!) });
      expect(approved.status).toBe(409);
      const row = await ctx!.db.selectFrom('approval_requests').select('state').where('id', '=', id).executeTakeFirstOrThrow();
      expect(row.state).toBe('PENDING');
    });
  });

  // -------------------------------------------------------------------------
  describe('sell capacity and staleness', () => {
    it('derives sell capacity from the vault minus customer holdings', async () => {
      const before = (await staffPricing()).instruments.find((i) => i.instrument === 'GOLD_750')!.capacity;
      const vault = await ledger.getCompanyAccountId('vault_gold', 'XAU750_MG');
      const capital = await ledger.getCompanyAccountId('capital', 'XAU750_MG');
      await ledger.postJournal({
        idempotencyKey: uuidv7(),
        type: 'TEST_VAULT_FUNDING',
        actor: { type: 'system' },
        lines: [
          { accountId: vault, unit: 'XAU750_MG', side: 'debit', amount: 10_000n },
          { accountId: capital, unit: 'XAU750_MG', side: 'credit', amount: 10_000n },
        ],
      });
      const after = (await staffPricing()).instruments.find((i) => i.instrument === 'GOLD_750')!.capacity;
      expect(BigInt(after.vault) - BigInt(before.vault)).toBe(10_000n);
      expect(BigInt(after.capacity)).toBe(BigInt(after.vault) - BigInt(after.customerLiabilities));
    });

    it('marks feed prices stale after pricing.staleness_seconds (manual prices stay valid)', async () => {
      await sql`INSERT INTO settings (key, value_json, value_type, affects_money) VALUES ('pricing.staleness_seconds', '0', 'integer', true)`.execute(ctx!.db);
      await new Promise((r) => setTimeout(r, 20));
      const prices = (await t.request('GET', '/v1/prices', { cookie: customerCookie })).json['prices'] as Array<{ instrument: string; stale: boolean }>;
      expect(prices.find((p) => p.instrument === 'GOLD_750')!.stale).toBe(true);
      expect(prices.find((p) => p.instrument === 'EMAMI_COIN')!.stale).toBe(false);
      await sql`INSERT INTO settings (key, value_json, value_type, affects_money) VALUES ('pricing.staleness_seconds', '60', 'integer', true)`.execute(ctx!.db);
    });
  });

  // -------------------------------------------------------------------------
  describe('market status and kill switches', () => {
    type Status = { open: boolean; closedReason: string | null; messageFa: string | null; disabledSides: Array<{ instrument: string; side: string }> };
    const status = async (): Promise<Status> => {
      const res = await t.request('GET', '/v1/market/status', { cookie: customerCookie });
      expect(res.status).toBe(200);
      return res.json['market'] as Status;
    };
    const patch = async (body: unknown, who = 'desk') =>
      t.request('PATCH', '/v1/staff/market', { cookie: await cookieOf(staff[who]!), body });

    it('reports the calendar with no kills', async () => {
      const s = await status();
      expect(s.disabledSides).toEqual([]);
      expect(s.closedReason === null).toBe(s.open);
    });

    it('kills one side, then clears it; repeats are no-ops', async () => {
      const kill = { kill: { scope: 'INSTRUMENT_SIDE', instrument: 'GOLD_750', side: 'BUY', enabled: true, reason: 'اختلال درگاه' } };
      const first = await patch(kill);
      expect(first.status, JSON.stringify(first.json)).toBe(200);
      expect(first.json['changed']).toBe(true);
      expect((await patch(kill)).json['changed']).toBe(false);
      expect((await status()).disabledSides).toEqual([{ instrument: 'GOLD_750', side: 'BUY' }]);

      const cleared = await patch({ kill: { scope: 'INSTRUMENT_SIDE', instrument: 'GOLD_750', side: 'BUY', enabled: false } });
      expect(cleared.json['changed']).toBe(true);
      expect((await status()).disabledSides).toEqual([]);
      const actions = await ctx!.db.selectFrom('audit_events').select('action').where('action', 'like', 'market.kill%').orderBy('seq').execute();
      expect(actions.map((a) => a.action)).toEqual(['market.kill_set', 'market.kill_cleared']);
    });

    it('a global kill closes the market with the closed message', async () => {
      expect((await patch({ closedMessageFa: 'بازار موقتاً بسته است' })).status).toBe(200);
      expect((await patch({ kill: { scope: 'GLOBAL', enabled: true } })).status).toBe(200);
      const s = await status();
      expect(s).toMatchObject({ open: false, closedReason: 'GLOBAL_KILL', messageFa: 'بازار موقتاً بسته است' });
      expect(s.disabledSides).toHaveLength(4);
      expect((await patch({ kill: { scope: 'GLOBAL', enabled: false } })).json['changed']).toBe(true);
      expect((await status()).closedReason).not.toBe('GLOBAL_KILL');
    });

    it('validates input and permissions', async () => {
      expect((await patch({})).status).toBe(400);
      expect((await patch({ kill: { scope: 'GLOBAL', instrument: 'GOLD_750', enabled: true } })).status).toBe(200);
      expect((await patch({ kill: { scope: 'GLOBAL', enabled: false } }, 'fin')).status).toBe(403);
      await patch({ kill: { scope: 'GLOBAL', enabled: false } });
    });

    it('saves, updates and deletes a special day', async () => {
      const desk = await cookieOf(staff['desk']!);
      const day = { day: '2030-03-20', kind: 'HOLIDAY', messageFa: 'تعطیل رسمی' };
      const saved = await t.request('POST', '/v1/staff/market/special-days', { cookie: desk, body: day });
      expect(saved.status, JSON.stringify(saved.json)).toBe(200);
      const id = (saved.json['specialDay'] as { id: string }).id;
      const updated = await t.request('POST', '/v1/staff/market/special-days', {
        cookie: desk,
        body: { day: '2030-03-20', kind: 'SPECIAL', openTime: '09:00', closeTime: '14:00', orderCapMg: '100000' },
      });
      expect(updated.json['specialDay']).toMatchObject({ id, kind: 'SPECIAL', openTime: '09:00', closeTime: '14:00', orderCapMg: '100000' });
      const bad = await t.request('POST', '/v1/staff/market/special-days', { cookie: desk, body: { day: '2030-03-21', kind: 'SPECIAL', openTime: '14:00', closeTime: '09:00' } });
      expect(bad.status).toBe(400);

      const view = await t.request('GET', '/v1/staff/market', { cookie: desk });
      expect((view.json['market'] as { specialDays: unknown[] }).specialDays).toHaveLength(1);
      expect(((view.json['market'] as { tradingHours: { weekly: Array<{ day: string; sessions: unknown[] }> } }).tradingHours.weekly.find((d) => d.day === 'fri'))!.sessions).toEqual([
        { open: '10:00', close: '14:00', extraSpreadPpm: '2000', orderCapMg: '50000' },
      ]);

      expect((await t.request('DELETE', `/v1/staff/market/special-days/${id}`, { cookie: desk })).status).toBe(200);
      expect((await t.request('DELETE', `/v1/staff/market/special-days/${id}`, { cookie: desk })).status).toBe(404);
    });
  });
  // -------------------------------------------------------------------------
  describe('admin slice A: per-instrument spreads, chart, change history, shell', () => {
    it("reports each instrument's own spreads and fee, and the pricing rules", async () => {
      const view = await staffPricing();
      for (const i of view.instruments) {
        expect(i.settings).toMatchObject({ sellSpreadPpm: '5000', feePpm: '5000' });
      }
      expect(view.settings).toMatchObject({ stalenessSeconds: 60, spikePpmPerMinute: 15000, quoteValiditySeconds: 30, manualMaxMovePpm: 50000, maxSpreadFeePpm: 50000 });
    });

    it('a scoped UPDATE_SPREAD_FEE changes that instrument only', async () => {
      const before = await staffPricing();
      const coinBefore = before.instruments.find((i) => i.instrument === 'EMAMI_COIN')!.settings;
      const decided = await approveViaMakerChecker('UPDATE_SPREAD_FEE', { feePpm: '6000', scope: 'GOLD_750' });
      expect(decided.state).toBe('APPROVED');
      const after = await staffPricing();
      expect(after.instruments.find((i) => i.instrument === 'GOLD_750')!.settings.feePpm).toBe('6000');
      expect(after.instruments.find((i) => i.instrument === 'EMAMI_COIN')!.settings).toEqual(coinBefore);
      expect(after.settings.feePpm).toBe(before.settings.feePpm);
    });

    it('lists price changes with the figures before and after, and who made and approved them', async () => {
      const res = await t.request('GET', '/v1/staff/pricing/changes', { cookie: await cookieOf(staff['desk']!) });
      expect(res.status).toBe(200);
      const changes = res.json['changes'] as Array<Record<string, unknown>>;
      expect(changes[0]).toMatchObject({
        kind: 'SPREAD_FEE',
        instrument: 'GOLD_750',
        fields: [{ field: 'feePpm', from: '5000', to: '6000' }],
        makerName: 'price.gm',
        checkerName: 'price.gm2',
        state: 'PUBLISHED',
      });
      const manual = changes.filter((c) => c['kind'] === 'MANUAL_PRICE');
      expect(manual.map((c) => c['state'])).toEqual(expect.arrayContaining(['ACTIVE', 'PENDING']));
      const shared = changes.find((c) => c['kind'] === 'SPREAD_FEE' && c['instrument'] === null)!;
      expect(shared['fields']).toEqual([{ field: 'buySpreadPpm', from: '5000', to: '4500' }]);
    });

    it('names the maker and checker on the approvals list', async () => {
      const res = await t.request('GET', '/v1/staff/approvals?state=APPROVED', { cookie: await cookieOf(staff['gm']!) });
      expect(res.status).toBe(200);
      const [latest] = res.json['approvals'] as Array<{ makerName: string; checkerName: string | null }>;
      expect(latest).toMatchObject({ makerName: 'price.gm', checkerName: 'price.gm2' });
    });

    it("returns today's mids for the chart, oldest first", async () => {
      const gm = await cookieOf(staff['gm']!);
      const res = await t.request('GET', '/v1/staff/pricing/intraday?instrument=GOLD_750', { cookie: gm });
      expect(res.status).toBe(200);
      const points = (res.json['intraday'] as { points: Array<{ at: string; midToman: string }> }).points;
      expect(points.length).toBeGreaterThan(0);
      expect(points.map((p) => p.at)).toEqual([...points.map((p) => p.at)].sort());
      expect(points.at(-1)!.midToman).toBe(FEED_MID.GOLD_750.toString());
      expect((await t.request('GET', '/v1/staff/pricing/intraday?instrument=SILVER', { cookie: gm })).status).toBe(400);
    });

    it('serves the admin shell to any signed-in staff member, never to customers', async () => {
      const res = await t.request('GET', '/v1/staff/dashboard/shell', { cookie: await cookieOf(staff['fin']!) });
      expect(res.status, JSON.stringify(res.json)).toBe(200);
      const shell = res.json['shell'] as { staff: unknown; counts: { approvals: number }; prices: Array<{ instrument: string }> };
      expect(shell.staff).toEqual({ id: staff['fin']!.id, displayName: 'price.fin', roleNameFa: 'مالی' });
      expect(shell.counts.approvals).toBeGreaterThanOrEqual(1);
      expect(shell.prices.map((p) => p.instrument)).toEqual(['GOLD_750', 'EMAMI_COIN']);
      expect((await t.request('GET', '/v1/staff/dashboard/shell', { cookie: customerCookie })).status).toBe(401);
    });
  });
});
