import { Inject, Injectable } from '@nestjs/common';
import type { StaffCustomerGroup, StaffCustomerSort } from '@sharghi/contracts';
import { sql, type Expression, type SqlBool } from 'kysely';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { JsonValue, KycLevel } from '../../../../db/types.js';
import { maskMobile, normaliseDigits } from '../../common/identifiers.js';
import { PiiCipher } from '../../common/pii-cipher.js';

const VERIFIED: readonly KycLevel[] = ['L2', 'L3'];
const escapeLike = (s: string): string => s.replace(/[\\%_]/g, (ch) => `\\${ch}`);

const persianDay = new Intl.DateTimeFormat('en-US-u-ca-persian', { timeZone: 'UTC', day: 'numeric' });
const addDays = (date: string, n: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** First day (Gregorian ISO) of the Jalali month that contains `date`. */
export function jalaliMonthStartOf(date: string): string {
  let d = date;
  for (let i = 0; i < 31 && Number(persianDay.format(new Date(`${d}T12:00:00Z`))) !== 1; i += 1) d = addDays(d, -1);
  return d;
}

const tehranMidnight = (day: string) => sql<Date>`(${day}::date)::timestamp AT TIME ZONE 'Asia/Tehran'`;

// available balances and last activity, per customer row `c`
const balance = (unit: 'IRR' | 'XAU750_MG' | 'EMAMI_PC') =>
  sql<string>`coalesce((SELECT b.balance FROM ledger_accounts a JOIN ledger_account_balances b ON b.account_id = a.id
    WHERE a.owner_type = 'customer' AND a.owner_id = c.id AND a.kind = 'available' AND a.unit = ${unit}), 0)`;
const lastActivity = sql<Date>`greatest(c.created_at,
  (SELECT max(s.last_seen_at) FROM sessions s WHERE s.actor_type = 'customer' AND s.actor_id = c.id),
  (SELECT max(o.created_at) FROM orders o WHERE o.customer_id = c.id))`;

const verified = sql<SqlBool>`c.status <> 'BLOCKED' AND coalesce(p.kyc_level, 'L0') IN (${sql.join([...VERIFIED])})`;
const pending = sql<SqlBool>`c.status <> 'BLOCKED' AND coalesce(p.kyc_level, 'L0') NOT IN (${sql.join([...VERIFIED])})`;
const blocked = sql<SqlBool>`c.status = 'BLOCKED'`;

export interface CustomerListFilter {
  group: StaffCustomerGroup;
  level?: 'L1' | 'L2' | 'L3' | undefined;
  sort: StaffCustomerSort;
  q?: string | undefined;
  offset: number;
  limit: number;
}

/** AdminCustomers read model: the directory with balances, chip counts and the four figures. Identifiers stay masked. */
@Injectable()
export class StaffCustomersView {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(PiiCipher) private readonly pii: PiiCipher,
  ) {}

  /** Search by name, mobile (whole or part) or national ID (exact, through its blind index). */
  private searchWhere(raw: string): Expression<SqlBool> {
    const term = normaliseDigits(raw.trim());
    if (/^\+?[0-9]{4,15}$/.test(term)) {
      const digits = term.replace(/^\+?98/, '').replace(/^0/, '');
      const ors = [sql<SqlBool>`c.mobile_e164 LIKE ${`%${escapeLike(digits)}%`}`];
      if (/^[0-9]{10}$/.test(term)) ors.push(sql<SqlBool>`p.national_id_index = ${this.pii.blindIndex('national_id', term)}`);
      return sql<SqlBool>`(${sql.join(ors, sql` OR `)})`;
    }
    if (term.length < 2) return sql<SqlBool>`false`;
    return sql<SqlBool>`concat_ws(' ', p.first_name, p.last_name) ILIKE ${`%${escapeLike(term)}%`}`;
  }

  private base(filter: { level?: string | undefined; q?: string | undefined }) {
    let query = this.db.selectFrom('customers as c').leftJoin('customer_profiles as p', 'p.customer_id', 'c.id');
    if (filter.level) query = query.where(sql<SqlBool>`coalesce(p.kyc_level, 'L0') = ${filter.level}`);
    if (filter.q?.trim()) query = query.where(this.searchWhere(filter.q));
    return query;
  }

  /** One page of the directory under the chip, level, search and sort. */
  private page(filter: CustomerListFilter) {
    const sortBy = {
      activity: lastActivity,
      gold: sql`${balance('XAU750_MG')}::bigint`,
      toman: sql`${balance('IRR')}::bigint`,
      newest: sql`c.created_at`,
    }[filter.sort];
    return this.base(filter)
      .where({ all: sql<SqlBool>`true`, verified, pending, blocked }[filter.group])
      .select([
        'c.id',
        'c.mobile_e164',
        'c.status',
        'c.created_at',
        'p.kyc_level',
        'p.first_name',
        'p.last_name',
        sql<boolean>`EXISTS (SELECT 1 FROM customer_trade_watch w WHERE w.customer_id = c.id)`.as('watched'),
        balance('IRR').as('wallet_irr'),
        balance('XAU750_MG').as('gold_mg'),
        balance('EMAMI_PC').as('coins'),
        lastActivity.as('last_activity'),
      ])
      .orderBy(sortBy, 'desc')
      .orderBy('c.id', 'desc')
      .offset(filter.offset)
      .limit(filter.limit)
      .execute()
      .then((rows) =>
        rows.map((r) => ({
          id: r.id,
          name: [r.first_name, r.last_name].filter(Boolean).join(' ') || null,
          mobileMasked: maskMobile(r.mobile_e164),
          level: r.kyc_level ?? 'L0',
          status: r.status,
          watched: Boolean(r.watched),
          walletIrr: String(r.wallet_irr),
          goldMg: String(r.gold_mg),
          coins: String(r.coins),
          lastActivityAt: new Date(r.last_activity).toISOString(),
          createdAt: r.created_at.toISOString(),
        })),
      );
  }

  /** The filtered directory as CSV (masked mobiles; cells that a spreadsheet would run as formulas are quoted out). */
  async exportCsv(filter: Omit<CustomerListFilter, 'offset' | 'limit'>): Promise<string> {
    const rows = await this.page({ ...filter, offset: 0, limit: 5_000 });
    const cell = (v: string) => {
      const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
      return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const header = 'customer_id,name,mobile_masked,level,status,watched,wallet_irr,gold_mg,coins,last_activity_at,created_at';
    const lines = rows.map((r) =>
      [r.id, r.name ?? '', r.mobileMasked.replace(/^\+98/, '0'), r.level, r.status, r.watched ? 'yes' : 'no', r.walletIrr, r.goldMg, r.coins, r.lastActivityAt, r.createdAt].map(cell).join(','),
    );
    return [header, ...lines].join('\n');
  }

  async list(filter: CustomerListFilter): Promise<JsonValue> {
    const { today } = await sql<{ today: string }>`SELECT ((now() AT TIME ZONE 'Asia/Tehran')::date)::text AS today`.execute(this.db).then((r) => r.rows[0]!);
    const monthStart = jalaliMonthStartOf(today);

    const [customers, counts, kpis, active] = await Promise.all([
      this.page(filter),
      this.base(filter)
        .select([
          sql<string>`count(*)`.as('all'),
          sql<string>`count(*) FILTER (WHERE ${verified})`.as('verified'),
          sql<string>`count(*) FILTER (WHERE ${pending})`.as('pending'),
          sql<string>`count(*) FILTER (WHERE ${blocked})`.as('blocked'),
        ])
        .executeTakeFirstOrThrow(),
      this.db
        .selectFrom('customers as c')
        .leftJoin('customer_profiles as p', 'p.customer_id', 'c.id')
        .select([
          sql<string>`count(*)`.as('total'),
          sql<string>`count(*) FILTER (WHERE ${verified})`.as('verified'),
          sql<string>`count(*) FILTER (WHERE c.created_at >= ${tehranMidnight(today)})`.as('signups_today'),
          sql<string>`count(*) FILTER (WHERE c.created_at >= ${tehranMidnight(today)} AND coalesce(p.kyc_level, 'L0') <> 'L0')`.as('signups_today_l1'),
          sql<string>`count(*) FILTER (WHERE ${blocked})`.as('blocked'),
          sql<string>`(SELECT count(*) FROM customer_trade_watch)`.as('watched'),
        ])
        .executeTakeFirstOrThrow(),
      this.db
        .selectFrom('orders')
        .select(sql<string>`count(DISTINCT customer_id)`.as('n'))
        .where('state', '=', 'COMPLETED')
        .where('created_at', '>=', tehranMidnight(monthStart))
        .executeTakeFirstOrThrow(),
    ]);

    const total = Number({ all: counts.all, verified: counts.verified, pending: counts.pending, blocked: counts.blocked }[filter.group]);
    return {
      customers,
      total,
      offset: filter.offset,
      limit: filter.limit,
      counts: { all: Number(counts.all), verified: Number(counts.verified), pending: Number(counts.pending), blocked: Number(counts.blocked) },
      kpis: {
        total: Number(kpis.total),
        verified: Number(kpis.verified),
        activeThisMonth: Number(active.n),
        signupsToday: Number(kpis.signups_today),
        signupsTodayL1: Number(kpis.signups_today_l1),
        blocked: Number(kpis.blocked),
        watched: Number(kpis.watched),
      },
    };
  }
}
