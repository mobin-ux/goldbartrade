import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../test-support/test-app.js';
import { setupTestDb } from '../../test-support/test-db.js';
import { TradingFixture } from '../../test-support/trading-fixture.js';
import { OrderService } from './oms/application/order.service.js';

const test = await setupTestDb();

/**
 * Many customers trading at the same moment (the CI-sized part of `tools/scale-test`). What must
 * hold is stated on the whole company, not on one order: shared cash and shared stock.
 */
describe.skipIf(test === null)('trading at scale (PostgreSQL)', () => {
  let t: TestApp;
  let f: TradingFixture;

  beforeAll(async () => {
    t = await createTestApp(test!.url);
    f = new TradingFixture(t, test!.db);
    await f.init();
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await test?.close();
  });

  it('gold and coin sales at the same moment share one cash floor: together they never go below it', async () => {
    const db = test!.db;
    const orders = t.app.get(OrderService);
    const floor = 10_000_000_000n; // treasury.floors.freeLiquidityToman in Rial
    const sellers = await Promise.all(
      Array.from({ length: 8 }, async (_, i) => {
        const gold = i % 2 === 0;
        const c = await f.customer(`+98912100${String(1000 + i)}`);
        await f.fundMetal(c.id, gold ? 'XAU750_MG' : 'EMAMI_PC', gold ? 100_000n : 100n);
        return { ...c, gold };
      }),
    );
    for (let round = 0; round < 6; round += 1) {
      // room for exactly one sale of about 850 M Rial above the floor
      const room = (await orders.freeLiquidityIrr(db)) - floor - 900_000_000n;
      if (room > 0n) await f.drainCompany('operating_bank', 'IRR', room);
      else if (room < 0n) await f.fundCompany('operating_bank', 'IRR', -room);

      const quotes = await Promise.all(
        sellers.map((s) =>
          f.quote(s.cookie, s.gold ? { instrument: 'GOLD_750', side: 'SELL', inputMode: 'QUANTITY', quantity: '3400' } : { instrument: 'EMAMI_COIN', side: 'SELL', inputMode: 'QUANTITY', quantity: '1' }),
        ),
      );
      const results = await Promise.all(sellers.map((s, i) => f.submit(s.cookie, quotes[i]!.id)));
      for (const r of results) expect(r.status, JSON.stringify(r.json)).toBe(201);
      const free = await orders.freeLiquidityIrr(db);
      expect(free >= floor, `round ${round}: free cash ${free} is below the floor ${floor}`).toBe(true);
    }
    await f.assertLedgerSound();
  }, 60_000);
});
