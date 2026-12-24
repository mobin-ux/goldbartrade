import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { expect } from 'vitest';
import { withTransaction, type Db } from '../db/kysely.js';
import type { InstrumentCode } from '../db/types.js';
import { LedgerService } from '../modules/money-core/ledger/application/ledger.service.js';
import type { CustomerAccountKind, LedgerUnit } from '../modules/money-core/ledger/domain/ledger.domain.js';
import { PricingService } from '../modules/money-core/pricing/application/pricing.service.js';
import { FakeSmsAdapter } from '../modules/platform/adapters/fakes.js';
import { SMS_PORT } from '../modules/platform/adapters/ports.js';
import { buildTotp } from '../modules/platform/identity-access/application/staff-auth.service.js';
import { StaffProvisioningService } from '../modules/platform/identity-access/application/staff-provisioning.service.js';
import type { HttpResult, TestApp } from './test-app.js';

const PASSWORD = 'correct horse battery staple';

export interface QuoteJson {
  id: string;
  priceToman: string;
  quantity: string;
  notionalIrr: string;
  feeIrr: string;
  totalIrr: string;
}

export interface OrderJson {
  id: string;
  humanCode: string;
  status: string;
  outcomeReason: string | null;
  quantity: string;
  totalIrr: string;
  reviewDeadline: string;
}

/** 24 h sessions every day so suites do not depend on the wall clock. */
export function allDayHours(extras: { extraSpreadPpm?: number; orderCapMg?: number } = {}): string {
  const session = { open: '00:00', close: '24:00', ...extras };
  const weekly = Object.fromEntries(['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'].map((d) => [d, [session]]));
  return JSON.stringify({ timezone: 'Asia/Tehran', weekly, closedOnOfficialHolidays: true });
}

/** Helpers shared by the OMS and desk suites (real PostgreSQL, full AppModule). */
export class TradingFixture {
  readonly ledger: LedgerService;
  readonly pricing: PricingService;
  private readonly sms: FakeSmsAdapter;
  private seq = 0;

  constructor(
    readonly t: TestApp,
    readonly db: Db,
  ) {
    this.ledger = t.app.get(LedgerService);
    this.pricing = t.app.get(PricingService);
    this.sms = t.app.get<FakeSmsAdapter>(SMS_PORT);
  }

  /** Market open all day, prices fresh for an hour, vault / operating cash seeded, prices published. */
  async init(): Promise<void> {
    await sql`INSERT INTO staff_ip_allowlist (cidr, label) VALUES ('127.0.0.1/32', 'test loopback')`.execute(this.db);
    await this.setSetting('market.trading_hours', allDayHours(), 'json');
    await this.setSetting('pricing.staleness_seconds', '3600', 'integer');
    // Wide band so Phase 3/4 auto-approve suites stay green with a large test vault (P4-7).
    await this.setSetting(
      'hedging.policy',
      JSON.stringify({
        backToBackAboveMg: 50_000,
        targetMg: 10_000_000,
        bandMg: 10_000_000,
        maxLongMg: 60_000_000,
        maxShortMg: 60_000_000,
        maxExposureToman: 50_000_000_000,
        maxOpenHours: 720,
      }),
      'json',
    );
    await this.setSetting('treasury.coin_target', JSON.stringify({ targetCoins: 1000, bandCoins: 1000 }), 'json');
    await this.fundCompany('vault_gold', 'XAU750_MG', 10_000_000n);
    await this.fundCompany('vault_coin', 'EMAMI_PC', 1_000n);
    await this.fundCompany('operating_bank', 'IRR', 50_000_000_000n);
    await this.publish('GOLD_750', 24_700_000n);
    await this.publish('EMAMI_COIN', 85_000_000n);
  }

  async setSetting(key: string, value: string, type: 'integer' | 'json' | 'string' | 'boolean'): Promise<void> {
    await sql`INSERT INTO settings (key, value_json, value_type, affects_money) VALUES (${key}, ${value}::jsonb, ${type}, true)`.execute(this.db);
  }

  /** A fresh feed tick at `mid`, then publish from it (spreads / fee from settings). */
  async publish(instrument: InstrumentCode, mid: bigint): Promise<void> {
    await this.tick(instrument, mid);
    const result = await withTransaction(this.db, (trx) => this.pricing.publishNow(trx, { instrument, actor: { type: 'system' } }));
    expect(result.ok).toBe(true);
  }

  /** A newer market mid without publishing (moves the desk's current mid). */
  async tick(instrument: InstrumentCode, mid: bigint): Promise<void> {
    await sql`INSERT INTO price_ticks (instrument_code, source_code, mid_toman, observed_at) VALUES (${instrument}, 'PRIMARY', ${mid}, clock_timestamp())`.execute(this.db);
  }

  async staff(username: string, roleCode: 'DESK' | 'GENERAL_MANAGER' | 'TREASURY' | 'FINANCE' | 'SUPPORT'): Promise<{ cookie: string; id: string; totp: () => string }> {
    const s = await this.t.app.get(StaffProvisioningService).provision({ username, password: PASSWORD, displayName: username, roleCode });
    const totp = () => buildTotp(s.totpSecretBase32, username).generate();
    const res = await this.t.request('POST', '/v1/staff/auth/login', { body: { username, password: PASSWORD, totp: totp() } });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    const row = await this.db.selectFrom('staff_users').select('id').where('username', '=', username).executeTakeFirstOrThrow();
    return { cookie: res.cookie!, id: row.id, totp };
  }

  /** Signed-in customer at KYC L3 (named, so the desk shows a name). */
  async customer(mobile: string, name = 'مشتری آزمایشی'): Promise<{ cookie: string; id: string }> {
    expect((await this.t.request('POST', '/v1/auth/otp/request', { body: { mobile } })).status).toBe(200);
    const code = [...this.sms.sent].reverse().find((m) => m.mobileE164 === mobile)!.code;
    const verify = await this.t.request('POST', '/v1/auth/otp/verify', { body: { mobile, code } });
    expect(verify.status).toBe(200);
    const c = await this.db.selectFrom('customers').select('id').where('mobile_e164', '=', mobile).executeTakeFirstOrThrow();
    this.seq += 1;
    await sql`
      INSERT INTO customer_profiles (customer_id, kyc_level, national_id_enc, national_id_index, first_name, last_name)
      VALUES (${c.id}, 'L3', 'enc:test', ${`test-index-${c.id}`}, ${name}, ${String(this.seq)})
      ON CONFLICT (customer_id) DO UPDATE SET kyc_level = 'L3'`.execute(this.db);
    await this.ledger.ensureCustomerAccounts(c.id);
    return { cookie: verify.cookie!, id: c.id };
  }

  async fundCompany(kind: string, unit: LedgerUnit, amount: bigint): Promise<void> {
    const [target, capital] = await Promise.all([this.ledger.getCompanyAccountId(kind, unit), this.ledger.getCompanyAccountId('capital', unit)]);
    await this.ledger.postJournal({
      idempotencyKey: uuidv7(),
      type: 'TEST_FUND_COMPANY',
      actor: { type: 'system' },
      lines: [
        { accountId: target, unit, side: 'debit', amount },
        { accountId: capital, unit, side: 'credit', amount },
      ],
    });
  }

  /** Takes stock out of a company account again (the reverse of `fundCompany`). */
  async drainCompany(kind: string, unit: LedgerUnit, amount: bigint): Promise<void> {
    const [target, capital] = await Promise.all([this.ledger.getCompanyAccountId(kind, unit), this.ledger.getCompanyAccountId('capital', unit)]);
    await this.ledger.postJournal({
      idempotencyKey: uuidv7(),
      type: 'TEST_DRAIN_COMPANY',
      actor: { type: 'system' },
      lines: [
        { accountId: capital, unit, side: 'debit', amount },
        { accountId: target, unit, side: 'credit', amount },
      ],
    });
  }

  /** Moves the company's money out of the customer-funds account, as an executed treasury transfer does. */
  async sweepExcess(): Promise<void> {
    const p = await this.ledger.cashPosition();
    const amount = p.customerFundsBank - p.customerLiabilities;
    if (amount <= 0n) return;
    const [operating, customerFunds] = await Promise.all([this.ledger.getCompanyAccountId('operating_bank', 'IRR'), this.ledger.getCompanyAccountId('customer_funds_bank', 'IRR')]);
    await this.ledger.postJournal({
      idempotencyKey: uuidv7(),
      type: 'TREASURY_TRANSFER',
      actor: { type: 'system' },
      lines: [
        { accountId: operating, unit: 'IRR', side: 'debit', amount },
        { accountId: customerFunds, unit: 'IRR', side: 'credit', amount },
      ],
    });
  }

  /** Every journal caused by an order, oldest first (types only). */
  async orderJournals(orderId: string): Promise<string[]> {
    const rows = await this.db
      .selectFrom('ledger_journals')
      .select('type')
      .where('causation_type', '=', 'order')
      .where('causation_id', '=', orderId)
      .orderBy('created_at')
      .orderBy('human_number')
      .execute();
    return rows.map((r) => r.type);
  }

  /** Customer Rial as if a deposit was approved (customer-funds bank ↔ available). */
  async fundIrr(customerId: string, amount: bigint): Promise<void> {
    const [bank, available] = await Promise.all([
      this.ledger.getCompanyAccountId('customer_funds_bank', 'IRR'),
      this.ledger.getCustomerAccountId(customerId, 'available', 'IRR'),
    ]);
    await this.ledger.postJournal({
      idempotencyKey: uuidv7(),
      type: 'DEPOSIT', // the customer-funds guard (P5-1) allows only real deposit-shaped types
      actor: { type: 'system' },
      lines: [
        { accountId: bank, unit: 'IRR', side: 'debit', amount },
        { accountId: available, unit: 'IRR', side: 'credit', amount },
      ],
    });
  }

  /** Customer metal bought earlier (same shape as the golden test precondition). */
  async fundMetal(customerId: string, unit: 'XAU750_MG' | 'EMAMI_PC', amount: bigint): Promise<void> {
    const position = unit === 'XAU750_MG' ? 'trading_position_xau' : 'trading_position_emami';
    const [tp, available] = await Promise.all([
      this.ledger.getCompanyAccountId(position, unit),
      this.ledger.getCustomerAccountId(customerId, 'available', unit),
    ]);
    await this.ledger.postJournal({
      idempotencyKey: uuidv7(),
      type: 'TEST_FUND_METAL',
      actor: { type: 'system' },
      lines: [
        { accountId: tp, unit, side: 'debit', amount },
        { accountId: available, unit, side: 'credit', amount },
      ],
    });
  }

  async balance(customerId: string, kind: CustomerAccountKind, unit: LedgerUnit): Promise<bigint> {
    return this.ledger.getBalance(await this.ledger.getCustomerAccountId(customerId, kind, unit));
  }

  async companyBalance(kind: string, unit: LedgerUnit): Promise<bigint> {
    return this.ledger.getBalance(await this.ledger.getCompanyAccountId(kind, unit));
  }

  async quote(cookie: string, body: Record<string, string>): Promise<QuoteJson> {
    const res = await this.t.request('POST', '/v1/quotes', { cookie, body });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    return res.json['quote'] as QuoteJson;
  }

  submit(cookie: string, quoteId: string, key?: string): Promise<HttpResult> {
    return this.t.request('POST', '/v1/orders', { cookie, body: { quoteId }, ...(key ? { key } : {}) });
  }

  /** Quote + submit; returns the order (asserting 201). */
  async order(cookie: string, body: Record<string, string>): Promise<OrderJson> {
    const q = await this.quote(cookie, body);
    const res = await this.submit(cookie, q.id);
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    return res.json['order'] as OrderJson;
  }

  desk(cookie: string, id: string, action: string, body: unknown = {}, key?: string): Promise<HttpResult> {
    return this.t.request('POST', `/v1/staff/desk/${id}/${action}`, { cookie, body, ...(key ? { key } : {}) });
  }

  async orderRow(id: string) {
    return this.db.selectFrom('orders').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
  }

  /** Every journal balances, cached balances equal their entries, each unit nets to zero. */
  async assertLedgerSound(): Promise<void> {
    expect(await this.ledger.verifyBalances()).toEqual([]);
    const sums = await sql<{ unit: string; net: bigint }>`SELECT * FROM ledger_unit_sums()`.execute(this.db);
    for (const row of sums.rows) expect(row.net).toBe(0n);
    const openWithoutHold = await sql<{ n: string }>`
      SELECT count(*)::text AS n FROM orders o
       WHERE o.state IN ('PENDING_REVIEW', 'CLAIMED', 'APPROVING', 'MANUAL_REVIEW')
         AND NOT EXISTS (SELECT 1 FROM ledger_journals j WHERE j.causation_type = 'order' AND j.causation_id = o.id::text AND j.type = 'HOLD_ORDER')`.execute(this.db);
    expect(openWithoutHold.rows[0]!.n).toBe('0');
  }
}
