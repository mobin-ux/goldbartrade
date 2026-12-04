/**
 * Phase 5 exit (brief §19, PHASE_5_PLAN §7.8) against real PostgreSQL: a simulated month of 26
 * business days runs with zero unexplained differences.
 *
 * A seeded generator drives deposits, withdrawals, gold and coin orders, hedges with both legs,
 * expenses, treasury transfers, vault counts and counterparty statements through the real API. A fake
 * bank books every real money movement on the two company accounts and sends one statement per account
 * and day; day cutoffs are captured timestamps (P5-4). Four faults are injected and each is cleared the
 * way a person would clear it; on every other day the run must find nothing at all.
 */
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../test-support/test-db.js';
import { card, iban, nationalId } from '../../test-support/test-identifiers.js';
import { TradingFixture, type OrderJson } from '../../test-support/trading-fixture.js';
import { FakeSmsAdapter } from '../platform/adapters/fakes.js';
import { SMS_PORT } from '../platform/adapters/ports.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[control.exit] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

const CUSTOMER_FUNDS = 'IR760170000000000000000001';
const OPERATING = 'IR760170000000000000000002';
const STATEMENT_HEADER = 'tracking_number,direction,amount_irr,occurred_at,counterparty_ref,company_iban';
const DEPOSIT_HEADER = 'tracking_number,amount_irr,occurred_at,counterparty_ref,company_iban';
const PAYEE = 'IR550560000000000000000123';
const DAYS = 26;
const SEED = 1405;
const dateOf = (n: number): string => `2024-04-${String(n).padStart(2, '0')}`;

// Injected faults (plan §7.8), by day number.
/** The bank books an expense a day late: a timing item carried forward, cleared the next day. */
const LATE_LINE_DAY = 5;
/** The count is 0.300 g short: the general manager waives it (how pieces are corrected is P5-18). */
const COUNT_DIFF_DAY = 9;
/** A hedge delivers 0.120 g short: settled in Rial through HEDGE_DISCREPANCY_SETTLE. */
const ASSAY_DAY = 13;
/** Heavy customer selling after the daily sweep: the shortfall is covered by a top-up. */
const SHORTFALL_DAY = 18;
const COUNT_SHORT_MG = 300n;
const ASSAY_QTY = 10_000n;
const ASSAY_SHORT_MG = 120n;
const ASSAY_PRICE = 24_640_000n;
/** 120 mg × 24,640,000 Toman per gram, in Rial: what the counterparty owes once the difference is settled. */
const SETTLED_IRR = 29_568_000n;
/** Days a hedge is traded; on some of them the gold arrives the next day. */
const HEDGE_DAYS = new Set([2, 6, 10, 16, 21, 24]);

type Direction = 'CREDIT' | 'DEBIT';
type Res = { status: number; json: Record<string, unknown> };
type Case = { id: string; kind: string; amount: string; state: string; resolution: string | null; resolvedRef: { type: string; id: string } | null };
type Detail = { day: { businessDate: string; state: string }; cases: Case[]; blocking: { total: number } };
type Unit = 'IRR' | 'XAU750_MG';

interface Customer {
  id: string;
  cookie: string;
  mobile: string;
  cardId: string;
  cardNumber: string;
  ibanId: string;
}

/** Deterministic random numbers (mulberry32), so every run simulates the same month. */
function generator(seed: number) {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4_294_967_296;
  };
  return {
    chance: (p: number): boolean => next() < p,
    int: (lo: number, hi: number): number => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!,
  };
}

interface BankLine {
  tracking: string;
  direction: Direction;
  amount: bigint;
  at: Date;
  ref: string;
}

/**
 * The bank: it books every real movement on a company account when it happens and sends one statement
 * per account and day. A movement it books late is held back and appears on the next statement.
 */
class FakeBank {
  private readonly booked = new Map<string, BankLine[]>([
    [CUSTOMER_FUNDS, []],
    [OPERATING, []],
  ]);
  private readonly held = new Map<string, BankLine[]>([
    [CUSTOMER_FUNDS, []],
    [OPERATING, []],
  ]);
  readonly balance = new Map<string, bigint>();

  book(account: string, line: BankLine, late = false): void {
    (late ? this.held : this.booked).get(account)!.push(line);
  }

  /** Lines of [from, to): what was held back from an earlier day first, then what happened in the window. */
  statement(account: string, from: Date, to: Date): BankLine[] {
    const held = this.held.get(account)!;
    const released = held.filter((l) => l.at < from).map((l, i) => ({ ...l, at: new Date(from.getTime() + 1 + i) }));
    this.held.set(account, held.filter((l) => l.at >= from));
    return [...released, ...this.booked.get(account)!.filter((l) => l.at >= from && l.at < to)];
  }
}

describe.skipIf(ctx === null)('Phase 5 exit: a simulated month closes every day with zero unexplained differences', () => {
  let t: TestApp;
  let f: TradingFixture;
  let sms: FakeSmsAdapter;
  let fin: { cookie: string; id: string };
  let gm: { cookie: string; id: string };
  let treasury: { cookie: string; id: string };
  let receivingAccountId: string;
  let amin: string;
  let nikan: string;
  const customers: Customer[] = [];
  const bank = new FakeBank();
  const rng = generator(SEED);
  const cuts: Date[] = [];
  /** What each counterparty's own books say it owes us at the latest cutoff, per unit. */
  const counterpartyBook = new Map<string, Record<Unit, bigint>>();
  /** Hedges paid for whose gold arrives the next day. */
  const goldDue: Array<{ tradeId: string; counterpartyId: string; quantity: bigint }> = [];
  let serial = 0;
  const next = (prefix: string): string => `${prefix}-${String(++serial).padStart(5, '0')}`;
  // carried between the days of a fault
  let lateCaseId = '';
  let lateExpenseIrr = 0n;
  let assayTradeId = '';

  const post = (cookie: string, url: string, body: Record<string, unknown> = {}): Promise<Res> => t.request('POST', url, { cookie, body });
  const dbNow = async (): Promise<Date> => (await sql<{ now: Date }>`SELECT clock_timestamp() AS now`.execute(ctx!.db)).rows[0]!.now;
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const lastCode = (mobile: string): string => [...sms.sent].reverse().find((m) => m.mobileE164 === mobile)!.code;
  const live = (d: Detail) => d.cases.filter((c) => c.state !== 'RESOLVED');
  const approvalId = (res: Res): string => (res.json['approval'] as { id: string }).id;

  /** A second person (the general manager) approves what was requested. */
  async function approve(res: Res, status = 202): Promise<void> {
    expect(res.status, JSON.stringify(res.json)).toBe(status);
    const ok = await post(gm.cookie, `/v1/staff/approvals/${approvalId(res)}/approve`);
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
  }

  // ---------------------------------------------------------------------------
  // Customers, money in and out, orders
  // ---------------------------------------------------------------------------

  /** Sign in, pass L1, register a verified card and IBAN (L2), all through the customer API. */
  async function onboard(n: number): Promise<Customer> {
    const mobile = `+98912750${String(n).padStart(4, '0')}`;
    expect((await t.request('POST', '/v1/auth/otp/request', { body: { mobile } })).status).toBe(200);
    const verify = await t.request('POST', '/v1/auth/otp/verify', { body: { mobile, code: lastCode(mobile) } });
    expect(verify.status, JSON.stringify(verify.json)).toBe(200);
    const cookie = verify.cookie!;
    const l1 = await post(cookie, '/v1/kyc/l1', { nationalId: nationalId(500 + n * 31), birthDate: '1368/04/12' });
    expect(l1.status, JSON.stringify(l1.json)).toBe(201);
    const cardNumber = card(700_000 + n);
    const c = await post(cookie, '/v1/bank-accounts', { kind: 'CARD', number: cardNumber });
    expect(c.status, JSON.stringify(c.json)).toBe(201);
    const i = await post(cookie, '/v1/bank-accounts', { kind: 'IBAN', number: iban(700_000 + n) });
    expect(i.status, JSON.stringify(i.json)).toBe(201);
    return {
      id: (verify.json['customer'] as { id: string }).id,
      cookie,
      mobile,
      cardId: (c.json['instrument'] as { id: string }).id,
      cardNumber,
      ibanId: (i.json['instrument'] as { id: string }).id,
    };
  }

  /** The customer pays in by card; the bank's line arrives through the deposit import; finance approves. */
  async function deposit(c: Customer, toman: bigint): Promise<void> {
    const tracking = next('DEP');
    const irr = toman * 10n;
    const at = await dbNow();
    const res = await post(c.cookie, '/v1/deposits', { amountToman: toman.toString(), sourceCardId: c.cardId, receivingAccountId, trackingNumber: tracking, paidAt: at.toISOString() });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    bank.book(CUSTOMER_FUNDS, { tracking, direction: 'CREDIT', amount: irr, at, ref: c.cardNumber });
    const imported = await post(fin.cookie, '/v1/staff/deposits/statements', { csv: [DEPOSIT_HEADER, `${tracking},${irr},${at.toISOString()},${c.cardNumber},${CUSTOMER_FUNDS}`].join('\n') });
    expect(imported.status, JSON.stringify(imported.json)).toBe(201);
    const ok = await post(fin.cookie, `/v1/staff/deposits/${(res.json['deposit'] as { id: string }).id}/approve`);
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    expect((ok.json['deposit'] as { state: string }).state).toBe('APPROVED');
  }

  /** Step-up code, request, release a no-trade hold, payout batch, paid with the bank's tracking number. */
  async function withdraw(c: Customer, toman: bigint): Promise<void> {
    const otp = await post(c.cookie, '/v1/withdrawals/otp', { amountToman: toman.toString(), ibanId: c.ibanId });
    expect(otp.status, JSON.stringify(otp.json)).toBe(200);
    const res = await post(c.cookie, '/v1/withdrawals', { amountToman: toman.toString(), ibanId: c.ibanId, challengeId: otp.json['challengeId'], code: lastCode(c.mobile) });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const wd = res.json['withdrawal'] as { id: string; state: string };
    if (wd.state === 'ON_HOLD') expect((await post(fin.cookie, `/v1/staff/withdrawals/${wd.id}/release`)).status).toBe(200);
    const batch = await post(fin.cookie, '/v1/staff/withdrawals/payout-batches', { withdrawalIds: [wd.id] });
    expect(batch.status, JSON.stringify(batch.json)).toBe(201);
    const tracking = next('PAY');
    const paid = await post(fin.cookie, `/v1/staff/withdrawals/${wd.id}/pay`, { trackingNumber: tracking });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    bank.book(CUSTOMER_FUNDS, { tracking, direction: 'DEBIT', amount: toman * 10n, at: await dbNow(), ref: c.cardNumber });
  }

  /** Quote and order; an order the desk must see is claimed and approved by a person. */
  async function trade(c: Customer, instrument: 'GOLD_750' | 'EMAMI_COIN', side: 'BUY' | 'SELL', quantity: bigint): Promise<void> {
    const q = await f.quote(c.cookie, { instrument, side, inputMode: 'QUANTITY', quantity: quantity.toString() });
    if (side === 'BUY' && BigInt(q.totalIrr) > (await f.balance(c.id, 'available', 'IRR'))) return; // cannot afford it today
    const res = await f.submit(c.cookie, q.id);
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const order = res.json['order'] as OrderJson;
    if ((await f.orderRow(order.id)).state !== 'COMPLETED') {
      expect((await f.desk(gm.cookie, order.id, 'claim')).status).toBe(200);
      const approved = await f.desk(gm.cookie, order.id, 'approve');
      expect(approved.status, JSON.stringify(approved.json)).toBe(200);
    }
    expect((await f.orderRow(order.id)).state).toBe('COMPLETED');
  }

  // ---------------------------------------------------------------------------
  // Company money: expenses, capital, transfers, hedges
  // ---------------------------------------------------------------------------

  async function expense(amount: bigint, late: boolean): Promise<void> {
    const tracking = next('EXP');
    await approve(await post(fin.cookie, '/v1/staff/expenses', { category: 'OTHER', amountIrr: amount.toString(), trackingNumber: tracking, paidAt: (await dbNow()).toISOString(), description: 'هزینه جاری' }));
    bank.book(OPERATING, { tracking, direction: 'DEBIT', amount, at: await dbNow(), ref: PAYEE }, late);
  }

  async function capital(amount: bigint): Promise<void> {
    const tracking = next('CAP');
    await approve(await post(fin.cookie, '/v1/staff/capital-movements', { direction: 'INJECTION', amountIrr: amount.toString(), trackingNumber: tracking, note: 'افزایش سرمایه' }));
    bank.book(OPERATING, { tracking, direction: 'CREDIT', amount, at: await dbNow(), ref: PAYEE });
  }

  /** Requested by finance, approved by the general manager, executed with one tracking number on both statements. */
  async function transfer(direction: 'TOP_UP_CUSTOMER_FUNDS' | 'SWEEP_TO_OPERATING', amount: bigint): Promise<string> {
    const req = await post(fin.cookie, '/v1/staff/treasury/transfers', { direction, amountIrr: amount.toString() });
    await approve(req);
    const row = await ctx!.db.selectFrom('treasury_transfers').select('id').where('approval_request_id', '=', approvalId(req)).executeTakeFirstOrThrow();
    const tracking = next('TRF');
    const done = await post(fin.cookie, `/v1/staff/treasury/transfers/${row.id}/execute`, { trackingNumber: tracking });
    expect(done.status, JSON.stringify(done.json)).toBe(200);
    const at = await dbNow();
    const [out, into] = direction === 'TOP_UP_CUSTOMER_FUNDS' ? [OPERATING, CUSTOMER_FUNDS] : [CUSTOMER_FUNDS, OPERATING];
    bank.book(out, { tracking, direction: 'DEBIT', amount, at, ref: into });
    bank.book(into, { tracking, direction: 'CREDIT', amount, at, ref: out });
    return row.id;
  }

  async function segregationGap(): Promise<bigint> {
    const res = await t.request('GET', '/v1/staff/treasury/segregation', { cookie: fin.cookie });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    return BigInt((res.json['segregation'] as { gapIrr: string }).gapIrr);
  }

  /** End of day treasury (P5-1, P5-3): sweep the excess or top up the shortfall so the gap is zero. */
  async function rebalance(): Promise<void> {
    const gap = await segregationGap();
    if (gap > 0n) await transfer('SWEEP_TO_OPERATING', gap);
    if (gap < 0n) await transfer('TOP_UP_CUSTOMER_FUNDS', -gap);
    expect(await segregationGap()).toBe(0n);
  }

  async function openSafe(purpose: 'INTAKE' | 'COUNT'): Promise<string> {
    const req = await post(treasury.cookie, '/v1/staff/safe/open', { purpose });
    expect(req.status, JSON.stringify(req.json)).toBe(201);
    const id = (req.json['session'] as { id: string }).id;
    expect((await post(fin.cookie, `/v1/staff/safe/${id}/confirm`)).status).toBe(200);
    return id;
  }

  const book = (counterpartyId: string): Record<Unit, bigint> => counterpartyBook.get(counterpartyId)!;

  /** A BUY hedge paid in advance (PREPAY) from the operating account. */
  async function hedge(counterpartyId: string, quantity: bigint, priceToman: bigint): Promise<string> {
    const res = await post(treasury.cookie, '/v1/staff/hedging/trades', { side: 'BUY', instrument: 'GOLD_750', priceToman: priceToman.toString(), counterpartyId, quantity: quantity.toString(), purposeCode: 'BAND_REBALANCE' });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const opened = res.json['trade'] as { id: string; totalIrr: string };
    const tracking = next('HDG');
    const paid = await post(treasury.cookie, `/v1/staff/hedging/trades/${opened.id}/cash/pay`, { trackingNumber: tracking });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    bank.book(OPERATING, { tracking, direction: 'DEBIT', amount: BigInt(opened.totalIrr), at: await dbNow(), ref: PAYEE });
    return opened.id;
  }

  /** The gold arrives as one melted piece of 750 purity inside an INTAKE safe session. */
  async function receiveGold(tradeId: string, weightMg: bigint): Promise<string> {
    const session = await openSafe('INTAKE');
    const res = await post(treasury.cookie, `/v1/staff/hedging/trades/${tradeId}/gold/receive`, {
      safeSessionId: session,
      pieces: [{ kind: 'MELTED', scaleWeightMg: weightMg.toString(), purityPpt: '750', assayCode: String(80_000 + serial++), location: 'قفسه ۲' }],
    });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    expect((await post(treasury.cookie, `/v1/staff/safe/${session}/close`)).status).toBe(200);
    return (res.json['trade'] as { state: string }).state;
  }

  /** Treasury counts the vault inside a COUNT session, finance confirms. */
  async function count(shortMg: bigint): Promise<void> {
    const session = await openSafe('COUNT');
    const system = await ctx!.db.selectFrom('inventory_backing_totals').select(['gold_mg', 'coins']).executeTakeFirstOrThrow();
    const started = await post(treasury.cookie, '/v1/staff/vault-counts', { safeSessionId: session, goldMgCounted: (system.gold_mg - shortMg).toString(), coinsCounted: system.coins.toString() });
    expect(started.status, JSON.stringify(started.json)).toBe(201);
    const confirmed = await post(fin.cookie, `/v1/staff/vault-counts/${(started.json['count'] as { id: string }).id}/confirm`);
    expect(confirmed.status, JSON.stringify(confirmed.json)).toBe(200);
    expect((await post(treasury.cookie, `/v1/staff/safe/${session}/close`)).status).toBe(200);
  }

  // ---------------------------------------------------------------------------
  // The day's close
  // ---------------------------------------------------------------------------

  async function statement(account: string, from: Date, to: Date): Promise<void> {
    const lines = bank.statement(account, from, to);
    const opening = bank.balance.get(account)!;
    const closing = lines.reduce((s, l) => (l.direction === 'CREDIT' ? s + l.amount : s - l.amount), opening);
    const res = await post(fin.cookie, '/v1/staff/bank-statements', {
      companyIban: account,
      periodFrom: from.toISOString(),
      periodTo: to.toISOString(),
      openingBalanceIrr: opening.toString(),
      closingBalanceIrr: closing.toString(),
      csv: [STATEMENT_HEADER, ...lines.map((l) => `${l.tracking},${l.direction},${l.amount},${l.at.toISOString()},${l.ref},${account}`)].join('\n'),
    });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    bank.balance.set(account, closing);
  }

  /** Each counterparty states what it is owed or owes per unit, from its own books. */
  async function counterpartyStatements(date: string): Promise<void> {
    for (const [counterpartyId, owed] of counterpartyBook) {
      for (const unit of ['IRR', 'XAU750_MG'] as const) {
        if (owed[unit] === 0n) continue;
        const res = await post(fin.cookie, '/v1/staff/counterparty-statements', { counterpartyId, businessDate: date, unit, statedNet: owed[unit].toString() });
        expect(res.status, JSON.stringify(res.json)).toBe(201);
      }
    }
  }

  async function run(date: string): Promise<Detail> {
    const res = await post(fin.cookie, `/v1/staff/reconciliation/days/${date}/run`);
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    return res.json as unknown as Detail;
  }

  async function detail(date: string): Promise<Detail> {
    const res = await t.request('GET', `/v1/staff/reconciliation/days/${date}`, { cookie: fin.cookie });
    expect(res.status).toBe(200);
    return res.json as unknown as Detail;
  }

  async function openItems(kind: 'COUNT_DIFF' | 'ASSAY_DIFF'): Promise<Array<{ id: string; amount: bigint }>> {
    return ctx!.db.selectFrom('reconciliation_items').select(['id', 'amount']).where('kind', '=', kind).where('state', '=', 'OPEN').execute();
  }

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    sms = t.app.get<FakeSmsAdapter>(SMS_PORT);
    await f.init();
    await f.setSetting('reconciliation.cutoff_settle_seconds', '0', 'integer');
    // one IP and a few phones sign in and confirm withdrawals all month within one real hour
    await f.setSetting('security.otp_max_requests_per_hour_per_ip', '10000', 'integer');
    await f.setSetting('security.otp_max_requests_per_hour_per_mobile', '10000', 'integer');
    await f.setSetting('security.otp_resend_cooldown_seconds', '0', 'integer');
    fin = await f.staff('ex.fin', 'FINANCE');
    gm = await f.staff('ex.gm', 'GENERAL_MANAGER');
    treasury = await f.staff('ex.treasury', 'TREASURY');
    receivingAccountId = (await ctx!.db.selectFrom('company_receiving_accounts').select('id').where('iban', '=', CUSTOMER_FUNDS).executeTakeFirstOrThrow()).id;

    for (const [name, feePpm] of [['زرگری امین', 1000], ['کارگاه آبشده نیکان', 0]] as const) {
      const res = await post(treasury.cookie, '/v1/staff/counterparties', {
        name,
        type: 'WHOLESALE',
        settlementTerms: { mode: 'PREPAY', settlementDays: 1, feePpm },
        minLot: '1000',
        maxLot: '50000',
        weightToleranceMgPer100g: '50',
        creditLimitIrr: '30000000000',
      });
      expect(res.status, JSON.stringify(res.json)).toBe(201);
      expect((await post(fin.cookie, `/v1/staff/approvals/${approvalId(res)}/approve`)).status).toBe(200);
      counterpartyBook.set((res.json['counterparty'] as { id: string }).id, { IRR: 0n, XAU750_MG: 0n });
    }
    [amin, nikan] = [...counterpartyBook.keys()] as [string, string];
    for (let n = 1; n <= 4; n += 1) customers.push(await onboard(n));

    // The month starts here: the bank's opening balances are the ledger's.
    await pause(20);
    cuts.push(await dbNow());
    bank.balance.set(CUSTOMER_FUNDS, await f.companyBalance('customer_funds_bank', 'IRR'));
    bank.balance.set(OPERATING, await f.companyBalance('operating_bank', 'IRR'));
  }, 180_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  for (let n = 1; n <= DAYS; n += 1) {
    const date = dateOf(n);
    it(`day ${n} (${date}) reconciles and closes`, async () => {
      const from = cuts[n - 1]!;
      const mid = 24_700_000n + BigInt(rng.int(-150, 150)) * 1_000n;
      await f.publish('GOLD_750', mid);
      await f.publish('EMAMI_COIN', 85_000_000n + BigInt(rng.int(-20, 20)) * 100_000n);

      // gold owed since yesterday arrives in full
      for (const due of goldDue.splice(0)) {
        expect(await receiveGold(due.tradeId, due.quantity)).toBe('SETTLED');
        book(due.counterpartyId).XAU750_MG -= due.quantity;
      }
      if (n === 1) await capital(5_000_000_000n);

      for (const c of customers) {
        if (n === 1) await deposit(c, BigInt(rng.int(150, 250)) * 1_000_000n);
        else if (rng.chance(0.3)) await deposit(c, BigInt(rng.int(20, 120)) * 1_000_000n);
      }

      const orders = rng.int(2, 5);
      for (let k = 0; k < orders; k += 1) {
        const c = rng.pick(customers);
        const coin = rng.chance(0.15);
        const quantity = coin ? 1n : BigInt(rng.int(5, 40)) * 100n;
        const held = await f.balance(c.id, 'available', coin ? 'EMAMI_PC' : 'XAU750_MG');
        const sell = held >= quantity && rng.chance(0.4);
        await trade(c, coin ? 'EMAMI_COIN' : 'GOLD_750', sell ? 'SELL' : 'BUY', quantity);
      }

      if (rng.chance(0.4)) {
        const c = rng.pick(customers);
        const availableToman = (await f.balance(c.id, 'available', 'IRR')) / 10n;
        const toman = ((availableToman * BigInt(rng.int(5, 20))) / 100n / 1_000n) * 1_000n;
        if (toman >= 100_000n) await withdraw(c, toman);
      }

      if (n === ASSAY_DAY) {
        // the counterparty delivers 9,880 mg against 10,000: −120 mg, tolerance floor(10,000 × 50 / 100,000) = 5
        assayTradeId = await hedge(nikan, ASSAY_QTY, ASSAY_PRICE);
        expect(await receiveGold(assayTradeId, ASSAY_QTY - ASSAY_SHORT_MG)).toBe('DISCREPANCY');
      } else if (HEDGE_DAYS.has(n)) {
        const quantity = BigInt(rng.int(5, 30)) * 1_000n;
        const tradeId = await hedge(amin, quantity, mid - 60_000n);
        if (rng.chance(0.5)) {
          goldDue.push({ tradeId, counterpartyId: amin, quantity });
          book(amin).XAU750_MG += quantity;
        } else {
          expect(await receiveGold(tradeId, quantity)).toBe('SETTLED');
        }
      }

      if (n === LATE_LINE_DAY || rng.chance(0.3)) {
        const amount = BigInt(rng.int(5, 200)) * 100_000n;
        if (n === LATE_LINE_DAY) lateExpenseIrr = amount;
        await expense(amount, n === LATE_LINE_DAY);
      }

      await count(n === COUNT_DIFF_DAY ? COUNT_SHORT_MG : 0n);
      await rebalance();

      let shortfall = 0n;
      if (n === SHORTFALL_DAY) {
        for (const c of customers) {
          const held = await f.balance(c.id, 'available', 'XAU750_MG');
          if (held >= 1_000n) await trade(c, 'GOLD_750', 'SELL', held > 50_000n ? 50_000n : held);
        }
        shortfall = await segregationGap();
        expect(shortfall).toBeLessThan(0n);
      }

      // ---- the cutoff; everything after it belongs to the next day ----
      await pause(20);
      const to = await dbNow();
      cuts.push(to);
      await statement(CUSTOMER_FUNDS, from, to);
      await statement(OPERATING, from, to);
      await sql`INSERT INTO business_days (business_date, cutoff_from, cutoff_to) VALUES (${date}::date, ${from}, ${to})`.execute(ctx!.db);
      // A vault count is stamped with the real date it was taken and cannot be moved (migration 009), so
      // a simulated date can never own one. Marking it a holiday keeps the missing-count rule out; the
      // counts above still run every day and a difference still blocks the day.
      await sql`INSERT INTO market_special_days (day, kind, created_by) VALUES (${date}::date, 'HOLIDAY', ${gm.id})`.execute(ctx!.db);
      await counterpartyStatements(date);

      const first = await run(date);
      const expected =
        n === LATE_LINE_DAY ? [['BANK_UNMATCHED_JOURNAL', (-lateExpenseIrr).toString()]] : n === SHORTFALL_DAY ? [['SEGREGATION_SHORTFALL', shortfall.toString()]] : [];
      expect(live(first).map((c) => [c.kind, c.amount])).toEqual(expected);
      expect(first.day.state).toBe([LATE_LINE_DAY, COUNT_DIFF_DAY, ASSAY_DAY, SHORTFALL_DAY].includes(n) ? 'OPEN' : 'RECONCILED');

      if (n === LATE_LINE_DAY) {
        // the bank will book it tomorrow: a timing item, carried to the next day through second approval
        lateCaseId = live(first)[0]!.id;
        await approve(await post(fin.cookie, `/v1/staff/reconciliation/cases/${lateCaseId}/carry-forward`, { expectedBy: dateOf(n + 1), note: 'بانک فردا ثبت می‌کند' }));
      }
      if (n === LATE_LINE_DAY + 1) {
        expect((await detail(dateOf(LATE_LINE_DAY))).cases.find((c) => c.id === lateCaseId)).toMatchObject({ state: 'RESOLVED', resolution: 'NO_LONGER_FOUND' });
      }
      if (n === COUNT_DIFF_DAY) {
        const items = await openItems('COUNT_DIFF');
        expect(items.map((i) => i.amount)).toEqual([-COUNT_SHORT_MG]);
        const waived = await post(gm.cookie, `/v1/staff/vault-counts/reconciliation/${items[0]!.id}/waive`, { note: 'شمارش مجدد؛ اختلاف ترازو' });
        expect(waived.status, JSON.stringify(waived.json)).toBe(200);
      }
      if (n === ASSAY_DAY) {
        expect((await openItems('ASSAY_DIFF')).map((i) => i.amount)).toEqual([-ASSAY_SHORT_MG]);
        await approve(await post(treasury.cookie, '/v1/staff/approvals', { type: 'HEDGE_DISCREPANCY_SETTLE', payload: { tradeId: assayTradeId } }), 201);
        expect(await openItems('ASSAY_DIFF')).toEqual([]);
        // from now on the counterparty owes us the missing gold in Rial (P5-27: no payment path yet)
        book(nikan).IRR += SETTLED_IRR;
      }
      if (n === SHORTFALL_DAY) {
        const shortCase = live(first)[0]!;
        const transferId = await transfer('TOP_UP_CUSTOMER_FUNDS', -shortfall);
        const settled = await post(fin.cookie, `/v1/staff/reconciliation/cases/${shortCase.id}/transfer`, { transferId });
        expect(settled.status, JSON.stringify(settled.json)).toBe(200);
      }

      const d = await run(date);
      expect(live(d).filter((c) => c.state === 'OPEN')).toEqual([]);
      expect(d.blocking.total).toBe(0);
      expect(d.day.state).toBe('RECONCILED');
      await approve(await post(fin.cookie, `/v1/staff/reconciliation/days/${date}/close`));
      expect((await detail(date)).day.state).toBe('CLOSED');
      await f.assertLedgerSound();
    }, 180_000);
  }

  it('ends with every day closed, nothing left open, every bank line matched and the bank equal to the ledger', async () => {
    const days = await ctx!.db.selectFrom('business_days').select(sql<string>`business_date::text`.as('d')).where('state', '=', 'CLOSED').orderBy('business_date').execute();
    expect(days.map((r) => r.d)).toEqual(Array.from({ length: DAYS }, (_, i) => dateOf(i + 1)));
    const cases = await ctx!.db.selectFrom('reconciliation_cases').select(['kind', 'state', 'resolution', 'resolved_ref_type']).orderBy('business_date').execute();
    // only the injected faults ever became cases, and each was explained
    expect(cases).toEqual([
      { kind: 'BANK_UNMATCHED_JOURNAL', state: 'RESOLVED', resolution: 'NO_LONGER_FOUND', resolved_ref_type: null },
      { kind: 'SEGREGATION_SHORTFALL', state: 'RESOLVED', resolution: 'CORRECTED', resolved_ref_type: 'treasury_transfer' },
    ]);
    const items = await ctx!.db.selectFrom('reconciliation_items').select(['kind', 'state']).orderBy('created_at').execute();
    expect(items).toEqual([
      { kind: 'COUNT_DIFF', state: 'WAIVED' },
      { kind: 'ASSAY_DIFF', state: 'RESOLVED' },
    ]);
    const unmatched = await sql<{ n: string }>`
      SELECT count(*)::text AS n FROM bank_statement_rows WHERE statement_id IS NOT NULL AND matched_journal_id IS NULL`.execute(ctx!.db);
    expect(unmatched.rows[0]!.n).toBe('0');
    expect(bank.balance.get(CUSTOMER_FUNDS)).toBe(await f.companyBalance('customer_funds_bank', 'IRR'));
    expect(bank.balance.get(OPERATING)).toBe(await f.companyBalance('operating_bank', 'IRR'));
    // the month really ran: money in and out, both kinds of order, hedges and a statement every day
    const activity = await sql<{ deposits: string; payouts: string; orders: string; hedges: string; statements: string; counts: string }>`
      SELECT (SELECT count(*) FROM deposits WHERE state = 'APPROVED')::text AS deposits,
             (SELECT count(*) FROM withdrawals WHERE paid_tracking_number IS NOT NULL)::text AS payouts,
             (SELECT count(DISTINCT side) FROM orders WHERE state = 'COMPLETED')::text AS orders,
             (SELECT count(*) FROM hedge_trades WHERE state = 'SETTLED')::text AS hedges,
             (SELECT count(*) FROM bank_statements)::text AS statements,
             (SELECT count(*) FROM vault_counts WHERE state = 'COMPLETED')::text AS counts`.execute(ctx!.db);
    const a = activity.rows[0]!;
    expect(Number(a.deposits)).toBeGreaterThan(DAYS / 2);
    expect(Number(a.payouts)).toBeGreaterThan(3);
    expect(a.orders).toBe('2');
    expect(Number(a.hedges)).toBeGreaterThanOrEqual(HEDGE_DAYS.size);
    expect(a.statements).toBe(String(DAYS * 2));
    expect(a.counts).toBe(String(DAYS));
    await f.assertLedgerSound();
  });
});
