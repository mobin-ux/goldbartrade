import { Inject, Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type CannedReply,
  type StaffSupportDetail,
  type StaffSupportList,
  type StaffSupportRow,
  type SupportContent,
  type SupportLinkType,
  type SupportLinkView,
  type SupportTicketCreate,
  type SupportTicketResponse,
  type SupportTicketSummary,
} from '@sharghi/contracts';
import { sql } from 'kysely';
import type { RequestMeta } from '../../../../common/http.js';
import { errorBody } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { SupportTicketStatus, SupportTopic } from '../../../../db/types.js';
import { NotificationService } from '../../../customer-access/notifications/notification.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { supportContentOf } from '../../../platform/settings/support-content.js';

export interface SupportStaff {
  id: string;
}

interface TicketRow {
  id: string;
  number: bigint;
  customer_id: string;
  topic: SupportTopic;
  subject: string;
  link_type: SupportLinkType | null;
  link_id: string | null;
  status: SupportTicketStatus;
  assignee_id: string | null;
  reply_due_at: Date | null;
  last_message_at: Date;
  created_at: Date;
}

const refuse = (status: number, code: ErrorCode, message: string): HandlerResult => ({ status, body: errorBody(code, message) });
const nameOf = (first: string | null, last: string | null): string | null => [first, last].filter(Boolean).join(' ') || null;
/** LIKE pattern for a search term, with the wildcard characters taken literally. */
const likeOf = (q: string): string => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Support tickets (brief §6 Control, Phase 6 slice d). Customers open a ticket, write and close it;
 * staff with `answer_tickets` reply, note, assign and close. Expected refusals are returned (so the
 * idempotency record and audit rows commit); every staff action is audited. Ticket text never goes
 * to logs or audit rows.
 */
@Injectable()
export class SupportService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(NotificationService) private readonly notifications: NotificationService,
  ) {}

  /* ───────── customer ───────── */

  async content(): Promise<SupportContent> {
    return supportContentOf((await this.settings.require('content.support')).value);
  }

  async listForCustomer(customerId: string): Promise<{ tickets: SupportTicketSummary[]; maxOpen: number }> {
    const [rows, maxOpen] = await Promise.all([
      this.db
        .selectFrom('support_tickets')
        .selectAll()
        .where('customer_id', '=', customerId)
        .orderBy('last_message_at', 'desc')
        .limit(100)
        .execute(),
      this.settings.getInt('support.max_open_tickets'),
    ]);
    return { tickets: rows.map((r) => summary(r)), maxOpen };
  }

  async getForCustomer(customerId: string, id: string): Promise<SupportTicketResponse | null> {
    const row = await this.db.selectFrom('support_tickets').selectAll().where('id', '=', id).where('customer_id', '=', customerId).executeTakeFirst();
    if (!row) return null;
    const messages = await this.db
      .selectFrom('support_messages')
      .select(['id', 'author_type', 'body', 'created_at'])
      .where('ticket_id', '=', id)
      .where('internal', '=', false)
      .orderBy('created_at')
      .orderBy('id')
      .execute();
    return {
      ticket: { ...summary(row), link: await this.linkView(this.db, row.customer_id, row.link_type, row.link_id) },
      messages: messages.map((m) => ({ id: m.id, author: m.author_type, body: m.body, createdAt: m.created_at.toISOString() })),
    };
  }

  async create(trx: Db, customerId: string, body: SupportTicketCreate, meta: RequestMeta): Promise<HandlerResult> {
    // one open-ticket count at a time per customer, so two requests never both pass the limit
    await sql`SELECT pg_advisory_xact_lock(hashtext(${`support:${customerId}`}))`.execute(trx);
    const [maxOpen, replyHours] = await Promise.all([this.settings.getInt('support.max_open_tickets', trx), this.settings.getInt('support.reply_hours', trx)]);
    const open = await trx
      .selectFrom('support_tickets')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('customer_id', '=', customerId)
      .where('status', '<>', 'CLOSED')
      .executeTakeFirstOrThrow();
    if (Number(open.n) >= maxOpen) {
      return refuse(422, ErrorCode.SUPPORT_TICKET_LIMIT, `At most ${maxOpen} tickets may be open at once`);
    }
    const link = body.link ?? null;
    if (link && !(await this.linkView(trx, customerId, link.type, link.id))) {
      return refuse(422, ErrorCode.VALIDATION, 'The linked item was not found');
    }
    const ticket = await trx
      .insertInto('support_tickets')
      .values({
        customer_id: customerId,
        topic: body.topic,
        subject: body.subject,
        link_type: link?.type ?? null,
        link_id: link?.id ?? null,
        status: 'OPEN',
        reply_due_at: sql<Date>`now() + make_interval(hours => ${replyHours})`,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await trx.insertInto('support_messages').values({ ticket_id: ticket.id, author_type: 'customer', staff_id: null, body: body.body }).execute();
    await this.audit.append(
      { actorType: 'customer', actorId: customerId, action: 'customer.ticket_opened', entityType: 'support_ticket', entityId: ticket.id, after: { topic: body.topic, linked: link?.type ?? null }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return { status: 201, body: { ticket: summary(ticket) } };
  }

  async addCustomerMessage(trx: Db, customerId: string, id: string, text: string, meta: RequestMeta): Promise<HandlerResult> {
    const row = await this.lockTicket(trx, id, customerId);
    if (!row) return refuse(404, ErrorCode.NOT_FOUND, 'Ticket not found');
    if (row.status === 'CLOSED') return refuse(422, ErrorCode.TICKET_CLOSED, 'This ticket is closed');
    const replyHours = await this.settings.getInt('support.reply_hours', trx);
    await trx.insertInto('support_messages').values({ ticket_id: id, author_type: 'customer', staff_id: null, body: text }).execute();
    // a deadline already running keeps its time; otherwise the clock starts now
    const updated = await trx
      .updateTable('support_tickets')
      .set({
        status: 'OPEN',
        reply_due_at:
          row.status === 'OPEN' && row.reply_due_at ? row.reply_due_at : sql<Date>`now() + make_interval(hours => ${replyHours})`,
        last_message_at: sql<Date>`now()`,
        updated_at: sql<Date>`now()`,
        version: sql<number>`version + 1`,
      })
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await this.audit.append(
      { actorType: 'customer', actorId: customerId, action: 'customer.ticket_message', entityType: 'support_ticket', entityId: id, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return { status: 200, body: { ticket: summary(updated) } };
  }

  async closeByCustomer(trx: Db, customerId: string, id: string, meta: RequestMeta): Promise<HandlerResult> {
    const row = await this.lockTicket(trx, id, customerId);
    if (!row) return refuse(404, ErrorCode.NOT_FOUND, 'Ticket not found');
    const updated = row.status === 'CLOSED' ? row : await this.closeRow(trx, id, 'customer');
    if (row.status !== 'CLOSED') {
      await this.audit.append(
        { actorType: 'customer', actorId: customerId, action: 'customer.ticket_closed', entityType: 'support_ticket', entityId: id, ip: meta.ip, userAgent: meta.userAgent },
        trx,
      );
    }
    return { status: 200, body: { ticket: summary(updated) } };
  }

  /* ───────── staff ───────── */

  async staffList(staff: SupportStaff, query: { tab: 'open' | 'mine' | 'closed'; customerId?: string | undefined; q?: string | undefined }): Promise<StaffSupportList> {
    const base = () => {
      let qb = this.db
        .selectFrom('support_tickets as t')
        .leftJoin('customer_profiles as p', 'p.customer_id', 't.customer_id');
      if (query.customerId) qb = qb.where('t.customer_id', '=', query.customerId);
      const q = query.q?.trim();
      if (q) {
        const digits = q.replace(/[^0-9]/g, '');
        qb = qb.where((eb) =>
          eb.or([
            eb('t.subject', 'ilike', likeOf(q)),
            eb(sql<string>`concat_ws(' ', p.first_name, p.last_name)`, 'ilike', likeOf(q)),
            ...(digits.length > 0 && digits.length <= 18 ? [eb(sql<string>`t.number::text`, '=', digits)] : []),
          ]),
        );
      }
      return qb;
    };
    const tabbed = (tab: 'open' | 'mine' | 'closed') => {
      const qb = base();
      if (tab === 'closed') return qb.where('t.status', '=', 'CLOSED');
      if (tab === 'mine') return qb.where('t.status', '<>', 'CLOSED').where('t.assignee_id', '=', staff.id);
      return qb.where('t.status', '<>', 'CLOSED');
    };
    const count = async (tab: 'open' | 'mine' | 'closed') =>
      Number((await tabbed(tab).select((eb) => eb.fn.countAll<string>().as('n')).executeTakeFirstOrThrow()).n);

    const [rows, open, mine, closed, kpi, target] = await Promise.all([
      tabbed(query.tab)
        .leftJoin('staff_users as s', 's.id', 't.assignee_id')
        .selectAll('t')
        .select(['p.first_name', 'p.last_name', 's.display_name as assignee_name', sql<boolean>`t.status = 'OPEN' AND t.reply_due_at < now()`.as('overdue')])
        .orderBy(query.tab === 'closed' ? 't.closed_at' : 't.last_message_at', 'desc')
        .limit(100)
        .execute(),
      count('open'),
      count('mine'),
      count('closed'),
      sql<{ open: string; overdue: string; avg_minutes: string | null; closed_today: string }>`
        SELECT
          count(*) FILTER (WHERE status <> 'CLOSED') AS open,
          count(*) FILTER (WHERE status = 'OPEN' AND reply_due_at < now()) AS overdue,
          round(avg(extract(epoch FROM first_response_at - created_at) / 60)
            FILTER (WHERE first_response_at >= now() - interval '7 days'))::text AS avg_minutes,
          count(*) FILTER (WHERE closed_at >= ((now() AT TIME ZONE 'Asia/Tehran')::date)::timestamp AT TIME ZONE 'Asia/Tehran') AS closed_today
        FROM support_tickets`.execute(this.db),
      this.settings.getInt('support.first_response_target_minutes'),
    ]);
    const k = kpi.rows[0]!;
    return {
      kpis: {
        open: Number(k.open),
        overdue: Number(k.overdue),
        avgFirstResponseMinutes: k.avg_minutes === null ? null : Number(k.avg_minutes),
        targetMinutes: target,
        closedToday: Number(k.closed_today),
      },
      counts: { open, mine, closed },
      tickets: rows.map((r) => staffRow(r, nameOf(r.first_name, r.last_name), r.assignee_name, r.overdue)),
    };
  }

  async staffDetail(id: string): Promise<StaffSupportDetail | null> {
    const row = await this.db
      .selectFrom('support_tickets as t')
      .leftJoin('customer_profiles as p', 'p.customer_id', 't.customer_id')
      .leftJoin('staff_users as s', 's.id', 't.assignee_id')
      .selectAll('t')
      .select(['p.first_name', 'p.last_name', 'p.kyc_level', 's.display_name as assignee_name', sql<boolean>`t.status = 'OPEN' AND t.reply_due_at < now()`.as('overdue')])
      .where('t.id', '=', id)
      .executeTakeFirst();
    if (!row) return null;
    const [messages, agents, replyHours, link] = await Promise.all([
      this.db
        .selectFrom('support_messages as m')
        .leftJoin('staff_users as s', 's.id', 'm.staff_id')
        .select(['m.id', 'm.author_type', 'm.internal', 'm.body', 'm.created_at', 's.display_name'])
        .where('m.ticket_id', '=', id)
        .orderBy('m.created_at')
        .orderBy('m.id')
        .execute(),
      this.agents(this.db),
      this.settings.getInt('support.reply_hours'),
      this.linkView(this.db, row.customer_id, row.link_type, row.link_id),
    ]);
    const base = staffRow(row, nameOf(row.first_name, row.last_name), row.assignee_name, row.overdue);
    return {
      ticket: {
        ...base,
        customer: { ...base.customer, level: row.kyc_level ?? 'L0' },
        replyDueAt: row.reply_due_at?.toISOString() ?? null,
        replyHours,
        link,
        createdAt: row.created_at.toISOString(),
      },
      messages: messages.map((m) => ({
        id: m.id,
        author: m.author_type,
        staffName: m.author_type === 'staff' ? m.display_name : null,
        internal: m.internal,
        body: m.body,
        createdAt: m.created_at.toISOString(),
      })),
      agents,
    };
  }

  async reply(trx: Db, staff: SupportStaff, id: string, text: string, meta: RequestMeta): Promise<HandlerResult> {
    const row = await this.lockTicket(trx, id);
    if (!row) return refuse(404, ErrorCode.NOT_FOUND, 'Ticket not found');
    if (row.status === 'CLOSED') return refuse(422, ErrorCode.TICKET_CLOSED, 'This ticket is closed');
    await trx.insertInto('support_messages').values({ ticket_id: id, author_type: 'staff', staff_id: staff.id, internal: false, body: text }).execute();
    await trx
      .updateTable('support_tickets')
      .set({
        status: 'WAITING_CUSTOMER',
        reply_due_at: null,
        first_response_at: sql<Date>`coalesce(first_response_at, now())`,
        // an unassigned ticket belongs to whoever answers it first
        assignee_id: row.assignee_id ?? staff.id,
        last_message_at: sql<Date>`now()`,
        updated_at: sql<Date>`now()`,
        version: sql<number>`version + 1`,
      })
      .where('id', '=', id)
      .execute();
    await this.notifications.create(trx, { customerId: row.customer_id, kind: 'SUPPORT_REPLY', data: { ticketId: id, number: Number(row.number) } });
    await this.staffAudit(trx, staff, 'staff.ticket_replied', id, meta);
    return { status: 200, body: { ok: true } };
  }

  async note(trx: Db, staff: SupportStaff, id: string, text: string, meta: RequestMeta): Promise<HandlerResult> {
    const row = await this.lockTicket(trx, id);
    if (!row) return refuse(404, ErrorCode.NOT_FOUND, 'Ticket not found');
    await trx.insertInto('support_messages').values({ ticket_id: id, author_type: 'staff', staff_id: staff.id, internal: true, body: text }).execute();
    await trx.updateTable('support_tickets').set({ updated_at: sql<Date>`now()`, version: sql<number>`version + 1` }).where('id', '=', id).execute();
    await this.staffAudit(trx, staff, 'staff.ticket_noted', id, meta);
    return { status: 200, body: { ok: true } };
  }

  async assign(trx: Db, staff: SupportStaff, id: string, staffId: string | null, meta: RequestMeta): Promise<HandlerResult> {
    const row = await this.lockTicket(trx, id);
    if (!row) return refuse(404, ErrorCode.NOT_FOUND, 'Ticket not found');
    if (staffId !== null && !(await this.agents(trx)).some((a) => a.id === staffId)) {
      return refuse(422, ErrorCode.VALIDATION, 'That staff member cannot answer tickets');
    }
    await trx
      .updateTable('support_tickets')
      .set({ assignee_id: staffId, updated_at: sql<Date>`now()`, version: sql<number>`version + 1` })
      .where('id', '=', id)
      .execute();
    await this.audit.append(
      { actorType: 'staff', actorId: staff.id, action: 'staff.ticket_assigned', entityType: 'support_ticket', entityId: id, before: { assigneeId: row.assignee_id }, after: { assigneeId: staffId }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return { status: 200, body: { ok: true } };
  }

  async closeByStaff(trx: Db, staff: SupportStaff, id: string, meta: RequestMeta): Promise<HandlerResult> {
    const row = await this.lockTicket(trx, id);
    if (!row) return refuse(404, ErrorCode.NOT_FOUND, 'Ticket not found');
    if (row.status !== 'CLOSED') {
      await this.closeRow(trx, id, 'staff');
      await this.staffAudit(trx, staff, 'staff.ticket_closed', id, meta);
    }
    return { status: 200, body: { ok: true } };
  }

  async cannedReplies(): Promise<CannedReply[]> {
    const rows = await this.db
      .selectFrom('support_canned_replies')
      .select(['id', 'title', 'body', 'active'])
      .orderBy('active', 'desc')
      .orderBy('title')
      .execute();
    return rows;
  }

  async createCanned(trx: Db, staff: SupportStaff, body: { title: string; body: string }, meta: RequestMeta): Promise<HandlerResult> {
    const row = await trx
      .insertInto('support_canned_replies')
      .values({ title: body.title, body: body.body, created_by: staff.id })
      .returning(['id', 'title', 'body', 'active'])
      .executeTakeFirstOrThrow();
    await this.audit.append(
      { actorType: 'staff', actorId: staff.id, action: 'staff.canned_reply_created', entityType: 'support_canned_reply', entityId: row.id, after: { title: row.title }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return { status: 201, body: { reply: row } };
  }

  async updateCanned(
    trx: Db,
    staff: SupportStaff,
    id: string,
    change: { title?: string | undefined; body?: string | undefined; active?: boolean | undefined },
    meta: RequestMeta,
  ): Promise<HandlerResult> {
    const before = await trx.selectFrom('support_canned_replies').select(['title', 'active']).where('id', '=', id).forUpdate().executeTakeFirst();
    if (!before) return refuse(404, ErrorCode.NOT_FOUND, 'Reply not found');
    const row = await trx
      .updateTable('support_canned_replies')
      .set({
        ...(change.title !== undefined ? { title: change.title } : {}),
        ...(change.body !== undefined ? { body: change.body } : {}),
        ...(change.active !== undefined ? { active: change.active } : {}),
        updated_at: sql<Date>`now()`,
      })
      .where('id', '=', id)
      .returning(['id', 'title', 'body', 'active'])
      .executeTakeFirstOrThrow();
    await this.audit.append(
      { actorType: 'staff', actorId: staff.id, action: 'staff.canned_reply_changed', entityType: 'support_canned_reply', entityId: id, before, after: { title: row.title, active: row.active }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return { status: 200, body: { reply: row } };
  }

  /* ───────── shared ───────── */

  /** Active staff whose role may answer tickets (the assign menu). */
  private async agents(db: Db): Promise<Array<{ id: string; name: string }>> {
    const rows = await db
      .selectFrom('staff_users as s')
      .innerJoin('role_permissions as rp', 'rp.role_id', 's.role_id')
      .select(['s.id', 's.display_name'])
      .where('rp.permission_code', '=', 'answer_tickets')
      .where('s.status', '=', 'ACTIVE')
      .orderBy('s.display_name')
      .execute();
    return rows.map((r) => ({ id: r.id, name: r.display_name }));
  }

  private async lockTicket(trx: Db, id: string, customerId?: string): Promise<TicketRow | undefined> {
    let qb = trx.selectFrom('support_tickets').selectAll().where('id', '=', id);
    if (customerId !== undefined) qb = qb.where('customer_id', '=', customerId);
    return qb.forUpdate().executeTakeFirst();
  }

  private async closeRow(trx: Db, id: string, by: 'customer' | 'staff'): Promise<TicketRow> {
    return trx
      .updateTable('support_tickets')
      .set({
        status: 'CLOSED',
        reply_due_at: null,
        closed_at: sql<Date>`now()`,
        closed_by_type: by,
        updated_at: sql<Date>`now()`,
        version: sql<number>`version + 1`,
      })
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  private async staffAudit(trx: Db, staff: SupportStaff, action: string, id: string, meta: RequestMeta): Promise<void> {
    await this.audit.append({ actorType: 'staff', actorId: staff.id, action, entityType: 'support_ticket', entityId: id, ip: meta.ip, userAgent: meta.userAgent }, trx);
  }

  /** The linked item, only if it belongs to this customer. */
  private async linkView(db: Db, customerId: string, type: SupportLinkType | null, id: string | null): Promise<SupportLinkView | null> {
    if (type === null || id === null) return null;
    switch (type) {
      case 'order': {
        const r = await db.selectFrom('orders').select(['human_code', 'state']).where('id', '=', id).where('customer_id', '=', customerId).executeTakeFirst();
        return r ? { type, id, code: r.human_code, state: r.state, amountIrr: null } : null;
      }
      case 'deposit': {
        const r = await db.selectFrom('deposits').select(['amount_irr', 'state']).where('id', '=', id).where('customer_id', '=', customerId).executeTakeFirst();
        return r ? { type, id, code: null, state: r.state, amountIrr: r.amount_irr.toString() } : null;
      }
      case 'withdrawal': {
        const r = await db.selectFrom('withdrawals').select(['amount_irr', 'state']).where('id', '=', id).where('customer_id', '=', customerId).executeTakeFirst();
        return r ? { type, id, code: null, state: r.state, amountIrr: r.amount_irr.toString() } : null;
      }
      case 'delivery': {
        const r = await db.selectFrom('deliveries').select(['number', 'status']).where('id', '=', id).where('customer_id', '=', customerId).executeTakeFirst();
        return r ? { type, id, code: `SG-D-${r.number.toString()}`, state: r.status, amountIrr: null } : null;
      }
    }
  }
}

function summary(r: Pick<TicketRow, 'id' | 'number' | 'topic' | 'subject' | 'status' | 'last_message_at' | 'created_at'>): SupportTicketSummary {
  return {
    id: r.id,
    number: r.number.toString(),
    topic: r.topic,
    subject: r.subject,
    status: r.status,
    lastMessageAt: r.last_message_at.toISOString(),
    createdAt: r.created_at.toISOString(),
  };
}

function staffRow(r: TicketRow, customerName: string | null, assigneeName: string | null, overdue: boolean): StaffSupportRow {
  return {
    id: r.id,
    number: r.number.toString(),
    topic: r.topic,
    subject: r.subject,
    state: r.status === 'OPEN' && overdue ? 'OVERDUE' : r.status,
    customer: { id: r.customer_id, name: customerName },
    assignee: r.assignee_id && assigneeName ? { id: r.assignee_id, name: assigneeName } : null,
    lastMessageAt: r.last_message_at.toISOString(),
  };
}
