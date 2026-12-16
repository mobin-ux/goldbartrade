import { asPpm, publishCustomerPrices } from '@sharghi/money';
import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { PricingService } from '../../money-core/pricing/application/pricing.service.js';
import { FakeSmsAdapter } from '../../platform/adapters/fakes.js';
import { SMS_PORT } from '../../platform/adapters/ports.js';
import { OutboxDispatcher } from '../../platform/outbox/outbox-dispatcher.service.js';

/**
 * Phase 6 slice a: the customer price chart (PriceDetail / PriceCoin) and price alerts
 * (PriceAlert). Runs on real PostgreSQL (skips cleanly without one).
 */
const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[price-alerts.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

const GOLD_STEP = 1000n;
const buyOf = (mid: bigint) => publishCustomerPrices(mid, asPpm(5000n), asPpm(5000n), GOLD_STEP).customerBuyToman;

interface Alert {
  id: string;
  instrument: string;
  direction: 'ABOVE' | 'BELOW';
  targetToman: string;
  active: boolean;
  triggeredAt: string | null;
  triggeredPriceToman: string | null;
}

describe.skipIf(ctx === null)('Phase 6 slice a: price chart and price alerts on real PostgreSQL', () => {
  let t: TestApp;
  let sms: FakeSmsAdapter;
  let alice: string;
  let bob: string;

  async function signIn(mobile: string): Promise<string> {
    expect((await t.request('POST', '/v1/auth/otp/request', { body: { mobile } })).status).toBe(200);
    const code = [...sms.sent].reverse().find((m) => m.mobileE164 === mobile)!.code;
    const verify = await t.request('POST', '/v1/auth/otp/verify', { body: { mobile, code } });
    expect(verify.status).toBe(200);
    return verify.cookie!;
  }

  async function publishGold(mid: bigint): Promise<bigint> {
    const pricing = t.app.get(PricingService);
    const res = await ctx!.db
      .transaction()
      .execute((trx) => pricing.publishNow(trx, { instrument: 'GOLD_750', actor: { type: 'system' }, mid: { midToman: mid, source: 'MANUAL', expiresAt: null } }));
    expect(res.ok).toBe(true);
    return buyOf(mid);
  }

  async function alerts(cookie: string) {
    const res = await t.request('GET', '/v1/price-alerts', { cookie });
    expect(res.status).toBe(200);
    return res.json as { alerts: Alert[]; maxActive: number };
  }

  const create = (cookie: string, body: Record<string, unknown>, key?: string) =>
    t.request('POST', '/v1/price-alerts', { cookie, body, ...(key ? { key } : {}) });

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    sms = t.app.get<FakeSmsAdapter>(SMS_PORT);
    alice = await signIn('+989127119601');
    bob = await signIn('+989127119602');
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('serves the BUY price over each range, ending with the latest one', async () => {
    const empty = await t.request('GET', '/v1/prices/GOLD_750/history?range=day', { cookie: alice });
    expect(empty.status).toBe(200);
    expect((empty.json['history'] as { points: unknown[] }).points).toEqual([]);

    const buy = await publishGold(24_700_000n);
    for (const range of ['day', 'week', 'month', 'year']) {
      const res = await t.request('GET', `/v1/prices/GOLD_750/history?range=${range}`, { cookie: alice });
      expect(res.status, range).toBe(200);
      const h = res.json['history'] as { instrument: string; range: string; points: Array<{ at: string; priceToman: string }> };
      expect(h).toMatchObject({ instrument: 'GOLD_750', range });
      // Only the step that ends now is after the first publication.
      expect(h.points.at(-1)!.priceToman).toBe(buy.toString());
    }
    expect((await t.request('GET', '/v1/prices/GOLD_750/history', { cookie: alice })).json['history']).toMatchObject({ range: 'day' });
    expect((await t.request('GET', '/v1/prices/GOLD_750/history?range=decade', { cookie: alice })).status).toBe(400);
    expect((await t.request('GET', '/v1/prices/SILVER/history', { cookie: alice })).status).toBe(400);
    expect((await t.request('GET', '/v1/prices/GOLD_750/history')).status).toBe(401);
  });

  it('creates alerts only on the far side of the price, idempotently, within the cap', async () => {
    const buy = (await t.request('GET', '/v1/prices/GOLD_750', { cookie: alice })).json['price'] as { priceToman: string };
    const now = BigInt(buy.priceToman);

    const key = uuidv7();
    const above = await create(alice, { instrument: 'GOLD_750', direction: 'ABOVE', targetToman: (now + 50_000n).toString() }, key);
    expect(above.status, JSON.stringify(above.json)).toBe(201);
    const replay = await create(alice, { instrument: 'GOLD_750', direction: 'ABOVE', targetToman: (now + 50_000n).toString() }, key);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect((await create(alice, { instrument: 'GOLD_750', direction: 'BELOW', targetToman: (now - 50_000n).toString() })).status).toBe(201);

    const reached = await create(alice, { instrument: 'GOLD_750', direction: 'ABOVE', targetToman: now.toString() });
    expect(reached.status).toBe(422);
    expect(reached.json['code']).toBe('ALERT_TARGET_REACHED');
    expect((await create(alice, { instrument: 'GOLD_750', direction: 'BELOW', targetToman: (now + 1n).toString() })).json['code']).toBe('ALERT_TARGET_REACHED');
    // No published coin price yet.
    expect((await create(alice, { instrument: 'EMAMI_COIN', direction: 'ABOVE', targetToman: '300000000' })).json['code']).toBe('PRICE_STALE');
    // Malformed bodies never reach the service.
    for (const body of [
      { instrument: 'GOLD_750', direction: 'ABOVE', targetToman: '0' },
      { instrument: 'GOLD_750', direction: 'ABOVE', targetToman: '12.5' },
      { instrument: 'GOLD_750', direction: 'SIDEWAYS', targetToman: '1' },
      { instrument: 'GOLD_750', direction: 'ABOVE', targetToman: '1', extra: true },
    ]) {
      expect((await create(alice, body)).status, JSON.stringify(body)).toBe(400);
    }

    await sql`INSERT INTO settings (key, value_json, value_type, affects_money) VALUES ('alerts.max_active_per_customer', '2', 'integer', false)`.execute(ctx!.db);
    const capped = await create(alice, { instrument: 'GOLD_750', direction: 'ABOVE', targetToman: (now + 90_000n).toString() });
    expect(capped.status).toBe(409);
    expect(capped.json['code']).toBe('LIMIT_EXCEEDED');

    const list = await alerts(alice);
    expect(list.maxActive).toBe(2);
    expect(list.alerts.map((a) => [a.direction, a.active])).toEqual([
      ['BELOW', true],
      ['ABOVE', true],
    ]);
    expect((await alerts(bob)).alerts).toEqual([]);

    const audits = await ctx!.db.selectFrom('audit_events').select('action').where('action', '=', 'price_alert.created').execute();
    expect(audits).toHaveLength(2);
  });

  it('fires a crossed alert once, turns it off and leaves an in-app notification', async () => {
    const before = await alerts(alice);
    const above = before.alerts.find((a) => a.direction === 'ABOVE')!;
    const below = before.alerts.find((a) => a.direction === 'BELOW')!;
    const smsBefore = sms.sent.length;

    const buy = await publishGold(24_800_000n);
    expect(buy >= BigInt(above.targetToman)).toBe(true);
    await t.app.get(OutboxDispatcher).dispatchOnce(1000);
    await t.app.get(OutboxDispatcher).dispatchOnce(1000);

    const after = await alerts(alice);
    expect(after.alerts.find((a) => a.id === above.id)).toMatchObject({ active: false, triggeredPriceToman: buy.toString() });
    expect(after.alerts.find((a) => a.id === below.id)).toMatchObject({ active: true, triggeredAt: null });

    const notes = await t.request('GET', '/v1/notifications', { cookie: alice });
    const fired = (notes.json['notifications'] as Array<{ kind: string; data: Record<string, unknown> }>).filter((n) => n.kind === 'PRICE_ALERT');
    expect(fired).toHaveLength(1);
    expect(fired[0]!.data).toMatchObject({ alertId: above.id, instrument: 'GOLD_750', direction: 'ABOVE', targetToman: above.targetToman, priceToman: buy.toString() });
    // In-app only (P6-3): no SMS was sent.
    expect(sms.sent.length).toBe(smsBefore);
  });

  it('turns alerts off and on for their owner only, never past the price', async () => {
    const list = await alerts(alice);
    const above = list.alerts.find((a) => a.direction === 'ABOVE')!;
    const below = list.alerts.find((a) => a.direction === 'BELOW')!;

    // The price is still above the fired alert's target: turning it back on would fire at once.
    const again = await t.request('POST', `/v1/price-alerts/${above.id}/active`, { cookie: alice, body: { active: true } });
    expect(again.status).toBe(422);
    expect(again.json['code']).toBe('ALERT_TARGET_REACHED');

    expect((await t.request('POST', `/v1/price-alerts/${below.id}/active`, { cookie: bob, body: { active: false } })).status).toBe(404);
    const off = await t.request('POST', `/v1/price-alerts/${below.id}/active`, { cookie: alice, body: { active: false } });
    expect(off.status).toBe(200);
    expect((off.json['alert'] as Alert).active).toBe(false);
    const on = await t.request('POST', `/v1/price-alerts/${below.id}/active`, { cookie: alice, body: { active: true } });
    expect((on.json['alert'] as Alert).active).toBe(true);

    // Back below the target: the fired alert may be turned on again, and its last trigger is cleared.
    await publishGold(24_600_000n);
    await t.app.get(OutboxDispatcher).dispatchOnce(1000);
    const relisted = await alerts(alice);
    const belowNow = relisted.alerts.find((a) => a.id === below.id)!;
    expect(belowNow.active).toBe(BigInt(below.targetToman) < buyOf(24_600_000n));
    const reopened = await t.request('POST', `/v1/price-alerts/${above.id}/active`, { cookie: alice, body: { active: true } });
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    expect(reopened.json['alert']).toMatchObject({ active: true, triggeredAt: null, triggeredPriceToman: null });
    expect((await t.request('POST', `/v1/price-alerts/${uuidv7()}/active`, { cookie: alice, body: { active: true } })).status).toBe(404);
  });
});
