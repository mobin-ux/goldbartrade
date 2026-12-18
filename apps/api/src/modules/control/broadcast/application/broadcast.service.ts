import { Inject, Injectable } from '@nestjs/common';
import {
  BROADCAST_AUDIENCES,
  ErrorCode,
  type BroadcastAudience,
  type BroadcastCreate,
  type CustomerBroadcast,
  type StaffBroadcastList,
  type StaffBroadcastRow,
} from '@sharghi/contracts';
import { sql, type RawBuilder } from 'kysely';
import { errorBody, type RequestMeta } from '../../../../common/http.js';
import { withTransaction, type Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { BroadcastChannel } from '../../../../db/types.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';

const refuse = (status: number, code: ErrorCode, message: string): HandlerResult => ({ status, body: errorBody(code, message) });

/** Who sent it: a staff member now, or the worker at the scheduled time. */
type Sender = { type: 'staff'; id: string; meta: RequestMeta } | { type: 'system' };

/**
 * Broadcasts (brief §6 Control, Phase 6 slice d): one message from staff to a group of customers,
 * as an in-app notification or a home banner. Nothing here leaves the app (no SMS, P6-34), so a
 * send is one set-based statement inside its transaction. Every create, send and cancel is audited.
 */
@Injectable()
export class BroadcastService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  /* ───────── staff ───────── */

  async staffList(): Promise<StaffBroadcastList> {
    const [noTradeDays, bannerDays] = await Promise.all([this.settings.getInt('broadcast.no_trade_days'), this.settings.getInt('broadcast.banner_days')]);
    const [counts, broadcasts] = await Promise.all([
      Promise.all(BROADCAST_AUDIENCES.map(async (a) => [a, await this.count(this.db, a, noTradeDays)] as const)),
      this.rows(this.db),
    ]);
    return { audiences: Object.fromEntries(counts) as Record<BroadcastAudience, number>, noTradeDays, bannerDays, broadcasts };
  }

  async create(trx: Db, staff: { id: string }, body: BroadcastCreate, meta: RequestMeta): Promise<HandlerResult> {
    const { channel, audience, title, scheduledAt } = body;
    if (scheduledAt !== null) {
      const due = await sql<{ later: boolean }>`SELECT ${scheduledAt}::timestamptz > now() AS later`.execute(trx);
      if (!due.rows[0]?.later) return refuse(422, ErrorCode.VALIDATION, 'The send time must be in the future');
    } else {
      const noTradeDays = await this.settings.getInt('broadcast.no_trade_days', trx);
      if ((await this.count(trx, audience, noTradeDays)) === 0) return refuse(422, ErrorCode.VALIDATION, 'No customer is in this group');
    }
    const row = await trx
      .insertInto('broadcasts')
      .values({ channel, audience, title, body: body.body, created_by: staff.id, ...(scheduledAt === null ? {} : { scheduled_at: scheduledAt }) })
      .returning(['id', 'channel', 'audience', 'title', 'body'])
      .executeTakeFirstOrThrow();
    if (scheduledAt === null) await this.deliver(trx, row, { type: 'staff', id: staff.id, meta });
    else await this.staffAudit(trx, staff.id, 'staff.broadcast_scheduled', row.id, meta, { channel, audience, scheduledAt });
    return { status: 201, body: { broadcast: await this.row(trx, row.id) } };
  }

  async cancel(trx: Db, staff: { id: string }, id: string, meta: RequestMeta): Promise<HandlerResult> {
    const row = await trx.selectFrom('broadcasts').select('status').where('id', '=', id).forUpdate().executeTakeFirst();
    if (!row) return refuse(404, ErrorCode.NOT_FOUND, 'Broadcast not found');
    if (row.status !== 'SCHEDULED') return refuse(409, ErrorCode.ILLEGAL_STATE, 'Only a scheduled message can be cancelled');
    await trx
      .updateTable('broadcasts')
      .set({ status: 'CANCELLED', cancelled_at: sql<Date>`now()`, cancelled_by: staff.id, updated_at: sql<Date>`now()` })
      .where('id', '=', id)
      .execute();
    await this.staffAudit(trx, staff.id, 'staff.broadcast_cancelled', id, meta);
    return { status: 200, body: { broadcast: await this.row(trx, id) } };
  }

  /* ───────── worker ───────── */

  /** Sends every scheduled message whose time has come (database clock), one transaction each. */
  async sendDue(limit = 20): Promise<{ sent: number; failed: number }> {
    const failed: string[] = [];
    let sent = 0;
    while (sent + failed.length < limit) {
      let current: string | undefined;
      try {
        const delivered = await withTransaction(this.db, async (trx) => {
          let next = trx
            .selectFrom('broadcasts')
            .select(['id', 'channel', 'audience', 'title', 'body'])
            .where('status', '=', 'SCHEDULED')
            .where('scheduled_at', '<=', sql<Date>`now()`)
            .orderBy('scheduled_at')
            .limit(1)
            .forUpdate()
            .skipLocked();
          if (failed.length > 0) next = next.where('id', 'not in', failed);
          const row = await next.executeTakeFirst();
          if (!row) return false;
          current = row.id;
          await this.deliver(trx, row, { type: 'system' });
          return true;
        });
        if (!delivered) break;
        sent += 1;
      } catch (err) {
        // nothing in hand: the database itself failed, so the loop logs it and tries again
        if (current === undefined) throw err;
        failed.push(current);
      }
    }
    return { sent, failed: failed.length };
  }

  /* ───────── customer ───────── */

  /** The newest banner still up for this customer. */
  async banner(customerId: string): Promise<CustomerBroadcast | null> {
    const row = await this.received(customerId)
      .where('r.dismissed_at', 'is', null)
      .where('b.channel', '=', 'HOME_BANNER')
      .where('b.banner_until', '>', sql<Date>`now()`)
      .orderBy('b.sent_at', 'desc')
      .limit(1)
      .executeTakeFirst();
    return row ? view(row) : null;
  }

  async getForCustomer(customerId: string, id: string): Promise<CustomerBroadcast | null> {
    const row = await this.received(customerId).where('b.id', '=', id).executeTakeFirst();
    return row ? view(row) : null;
  }

  /** The customer read the full message: counts as "opened" once, and reads its notification. */
  async open(trx: Db, customerId: string, id: string): Promise<HandlerResult> {
    const row = await trx
      .updateTable('broadcast_recipients')
      .set({ opened_at: sql<Date>`coalesce(opened_at, now())` })
      .where('broadcast_id', '=', id)
      .where('customer_id', '=', customerId)
      .returning('notification_id')
      .executeTakeFirst();
    if (!row) return refuse(404, ErrorCode.NOT_FOUND, 'Message not found');
    if (row.notification_id) {
      await trx
        .updateTable('customer_notifications')
        .set({ read_at: sql<Date>`now()` })
        .where('id', '=', row.notification_id)
        .where('customer_id', '=', customerId)
        .where('read_at', 'is', null)
        .execute();
    }
    return { status: 200, body: { ok: true } };
  }

  /** The customer closed the banner: it does not come back. */
  async dismiss(trx: Db, customerId: string, id: string): Promise<HandlerResult> {
    const row = await trx
      .updateTable('broadcast_recipients')
      .set({ dismissed_at: sql<Date>`coalesce(dismissed_at, now())` })
      .where('broadcast_id', '=', id)
      .where('customer_id', '=', customerId)
      .returning('broadcast_id')
      .executeTakeFirst();
    if (!row) return refuse(404, ErrorCode.NOT_FOUND, 'Message not found');
    return { status: 200, body: { ok: true } };
  }

  /* ───────── helpers ───────── */

  private received(customerId: string) {
    return this.db
      .selectFrom('broadcast_recipients as r')
      .innerJoin('broadcasts as b', 'b.id', 'r.broadcast_id')
      .select(['b.id', 'b.title', 'b.body', 'b.sent_at'])
      .where('r.customer_id', '=', customerId);
  }

  /**
   * Fixes the recipients of a SCHEDULED row this transaction holds, writes their notifications or
   * banner rows in one statement, then marks it SENT.
   */
  private async deliver(
    trx: Db,
    row: { id: string; channel: BroadcastChannel; audience: BroadcastAudience; title: string; body: string },
    sender: Sender,
  ): Promise<void> {
    const noTradeDays = await this.settings.getInt('broadcast.no_trade_days', trx);
    const bannerDays = await this.settings.getInt('broadcast.banner_days', trx);
    const who = audienceSql(row.audience, noTradeDays);
    const data = JSON.stringify({ broadcastId: row.id, title: row.title, body: row.body });
    const written =
      row.channel === 'IN_APP'
        ? await sql`
            WITH notes AS (
              INSERT INTO customer_notifications (customer_id, kind, data_json)
              SELECT w.id, 'BROADCAST', ${data}::jsonb FROM (${who}) w
              RETURNING id, customer_id
            )
            INSERT INTO broadcast_recipients (broadcast_id, customer_id, notification_id)
            SELECT ${row.id}::uuid, customer_id, id FROM notes`.execute(trx)
        : await sql`
            INSERT INTO broadcast_recipients (broadcast_id, customer_id)
            SELECT ${row.id}::uuid, w.id FROM (${who}) w`.execute(trx);
    const recipients = Number(written.numAffectedRows ?? 0n);
    await trx
      .updateTable('broadcasts')
      .set({
        status: 'SENT',
        sent_at: sql<Date>`now()`,
        recipients,
        banner_until: row.channel === 'HOME_BANNER' ? sql<Date>`now() + make_interval(days => ${bannerDays})` : null,
        updated_at: sql<Date>`now()`,
      })
      .where('id', '=', row.id)
      .execute();
    const after = { channel: row.channel, audience: row.audience, recipients };
    if (sender.type === 'staff') await this.staffAudit(trx, sender.id, 'staff.broadcast_sent', row.id, sender.meta, after);
    else await this.audit.append({ actorType: 'system', action: 'system.broadcast_sent', entityType: 'broadcast', entityId: row.id, after }, trx);
  }

  private async count(db: Db, audience: BroadcastAudience, noTradeDays: number): Promise<number> {
    const res = await sql<{ n: string }>`SELECT count(*)::text AS n FROM (${audienceSql(audience, noTradeDays)}) w`.execute(db);
    return Number(res.rows[0]!.n);
  }

  private async row(db: Db, id: string): Promise<StaffBroadcastRow> {
    return (await this.rows(db, id))[0]!;
  }

  /** Waiting messages first (soonest on top), then the rest, newest first. */
  private async rows(db: Db, id?: string): Promise<StaffBroadcastRow[]> {
    let q = db
      .selectFrom('broadcasts as b')
      .innerJoin('staff_users as s', 's.id', 'b.created_by')
      .selectAll('b')
      .select([
        's.display_name as author',
        sql<string>`(SELECT count(*) FROM broadcast_recipients r WHERE r.broadcast_id = b.id AND r.opened_at IS NOT NULL)::text`.as('opened'),
      ])
      .orderBy(sql`CASE WHEN b.status = 'SCHEDULED' THEN b.scheduled_at END`, (o) => o.asc().nullsLast())
      .orderBy('b.created_at', 'desc')
      .limit(50);
    if (id) q = q.where('b.id', '=', id);
    return (await q.execute()).map((b) => ({
      id: b.id,
      channel: b.channel,
      audience: b.audience,
      title: b.title,
      body: b.body,
      status: b.status,
      scheduledAt: b.scheduled_at.toISOString(),
      sentAt: b.sent_at?.toISOString() ?? null,
      recipients: b.recipients,
      opened: Number(b.opened),
      createdBy: b.author,
    }));
  }

  private async staffAudit(trx: Db, staffId: string, action: string, id: string, meta: RequestMeta, after?: Record<string, string | number>): Promise<void> {
    await this.audit.append(
      { actorType: 'staff', actorId: staffId, action, entityType: 'broadcast', entityId: id, ...(after ? { after } : {}), ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
  }
}

/** Only sent messages have recipients, so `sent_at` is always set here. */
const view = (b: { id: string; title: string; body: string; sent_at: Date | null }): CustomerBroadcast => ({
  id: b.id,
  title: b.title,
  body: b.body,
  sentAt: b.sent_at!.toISOString(),
});

/**
 * The customer ids of a group. Blocked customers and those who turned news off in Settings (P6-28)
 * are never in it. "Gold holders" hold 750 gold, free or reserved; coins alone do not count (P6-47).
 */
function audienceSql(audience: BroadcastAudience, noTradeDays: number): RawBuilder<{ id: string }> {
  const group: Record<BroadcastAudience, RawBuilder<unknown>> = {
    ALL: sql`true`,
    GOLD_HOLDERS: sql`EXISTS (
      SELECT 1 FROM ledger_accounts a JOIN ledger_account_balances lb ON lb.account_id = a.id
       WHERE a.owner_type = 'customer' AND a.owner_id = c.id AND a.unit = 'XAU750_MG' AND lb.balance > 0)`,
    LEVEL_3: sql`EXISTS (SELECT 1 FROM customer_profiles p WHERE p.customer_id = c.id AND p.kyc_level = 'L3')`,
    NO_RECENT_TRADE: sql`NOT EXISTS (
      SELECT 1 FROM orders o
       WHERE o.customer_id = c.id AND o.state = 'COMPLETED' AND o.decided_at > now() - make_interval(days => ${noTradeDays}))`,
  };
  return sql<{ id: string }>`
    SELECT c.id FROM customers c
      LEFT JOIN customer_preferences pr ON pr.customer_id = c.id
     WHERE c.status <> 'BLOCKED' AND coalesce(pr.notify_news, true) AND ${group[audience]}`;
}
