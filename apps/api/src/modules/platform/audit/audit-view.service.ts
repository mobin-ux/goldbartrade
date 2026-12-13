import { Inject, Injectable } from '@nestjs/common';
import {
  AUDIT_SECTION_PREFIXES,
  AUDIT_SECTIONS,
  auditSectionOf,
  type AuditSection,
  type StaffAuditEvent,
  type StaffAuditList,
  type StaffAuditQuery,
} from '@sharghi/contracts';
import { sql, type Expression, type SqlBool } from 'kysely';
import type { RequestMeta } from '../../../common/http.js';
import type { Db } from '../../../db/kysely.js';
import { KYSELY } from '../../../db/tokens.js';
import { toCsv } from '../../control/accounting-reporting/domain/csv.js';
import { AuditService } from './audit.service.js';

/** `yyyy-mm-dd` Tehran day → the timestamptz at its local midnight. */
const tehranMidnight = (day: string) => sql<Date>`(${day}::date)::timestamp AT TIME ZONE 'Asia/Tehran'`;

/** LIKE pattern for a literal prefix (escapes the wildcards). */
const prefixPattern = (prefix: string) => `${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const containsPattern = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Most rows one export writes; the page says so if a range holds more. */
export const AUDIT_EXPORT_MAX_ROWS = 10_000;

interface Row {
  seq: bigint;
  created_at: Date;
  actor_type: StaffAuditEvent['actorType'];
  actor_id: string | null;
  actor_name: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  before_json: unknown;
  after_json: unknown;
  ip: string | null;
}

/**
 * AdminAudit read model: the append-only audit trail filtered by Tehran day range, staff member,
 * section (action prefix) and free text, newest first, with the total for the pager.
 */
@Injectable()
export class AuditViewService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private sectionCondition(section: AuditSection): Expression<SqlBool> {
    const startsWithAny = (prefixes: readonly string[]) =>
      sql<SqlBool>`(${sql.join(
        prefixes.map((p) => sql`e.action LIKE ${prefixPattern(p)}`),
        sql` OR `,
      )})`;
    if (section === 'other') {
      const all = AUDIT_SECTIONS.filter((s): s is Exclude<AuditSection, 'other'> => s !== 'other').flatMap((s) => AUDIT_SECTION_PREFIXES[s]);
      return sql<SqlBool>`NOT ${startsWithAny(all)}`;
    }
    const include = startsWithAny(AUDIT_SECTION_PREFIXES[section]);
    // staff.* is its own section except the sign-in codes, which are `login`
    return section === 'staff' ? sql<SqlBool>`(${include} AND NOT ${startsWithAny(AUDIT_SECTION_PREFIXES.login)})` : include;
  }

  private filtered(q: Omit<StaffAuditQuery, 'offset' | 'limit'>) {
    let query = this.db
      .selectFrom('audit_events as e')
      .leftJoin('staff_users as su', (j) => j.onRef('su.id', '=', 'e.actor_id').on('e.actor_type', '=', 'staff'));
    if (q.from) query = query.where('e.created_at', '>=', tehranMidnight(q.from));
    if (q.to) query = query.where('e.created_at', '<', sql<Date>`${tehranMidnight(q.to)} + interval '1 day'`);
    if (q.actorId) query = query.where('e.actor_type', '=', 'staff').where('e.actor_id', '=', q.actorId);
    if (q.section) query = query.where(this.sectionCondition(q.section));
    if (q.q) {
      const like = containsPattern(q.q);
      query = query.where(
        sql<SqlBool>`(e.action ILIKE ${like} OR e.entity_id ILIKE ${like} OR su.display_name ILIKE ${like}
          OR e.after_json::text ILIKE ${like} OR e.before_json::text ILIKE ${like} OR host(e.ip) = ${q.q})`,
      );
    }
    return query;
  }

  private async rows(q: Omit<StaffAuditQuery, 'offset' | 'limit'>, offset: number, limit: number): Promise<Row[]> {
    return (await this.filtered(q)
      .select([
        'e.seq',
        'e.created_at',
        'e.actor_type',
        'e.actor_id',
        'su.display_name as actor_name',
        'e.action',
        'e.entity_type',
        'e.entity_id',
        'e.before_json',
        'e.after_json',
        sql<string | null>`host(e.ip)`.as('ip'),
      ])
      .orderBy('e.seq', 'desc')
      .offset(offset)
      .limit(limit)
      .execute()) as Row[];
  }

  async list(q: StaffAuditQuery): Promise<StaffAuditList> {
    const [rows, count, staff] = await Promise.all([
      this.rows(q, q.offset, q.limit),
      this.filtered(q).select(sql<string>`count(*)::text`.as('n')).executeTakeFirstOrThrow(),
      this.db.selectFrom('staff_users').select(['id', 'display_name']).orderBy('display_name').execute(),
    ]);
    return {
      total: Number(count.n),
      events: rows.map(toEvent),
      staff: staff.map((s) => ({ id: s.id, name: s.display_name })),
    };
  }

  /** The filtered events as CSV (newest first, at most AUDIT_EXPORT_MAX_ROWS); the export is itself audited. */
  async exportCsv(q: StaffAuditQuery, staffId: string, meta: RequestMeta): Promise<string> {
    const rows = await this.rows(q, 0, AUDIT_EXPORT_MAX_ROWS);
    await this.audit.append({
      actorType: 'staff',
      actorId: staffId,
      action: 'audit.exported',
      entityType: 'audit_export',
      entityId: null,
      after: {
        from: q.from ?? null,
        to: q.to ?? null,
        actorId: q.actorId ?? null,
        section: q.section ?? null,
        q: q.q ?? null,
        rows: rows.length,
      },
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return toCsv(
      ['seq', 'created_at', 'actor_type', 'actor_id', 'actor_name', 'section', 'action', 'entity_type', 'entity_id', 'ip', 'before', 'after'],
      rows.map((r) => [
        r.seq.toString(),
        r.created_at.toISOString(),
        r.actor_type,
        r.actor_id ?? '',
        r.actor_name ?? '',
        auditSectionOf(r.action),
        r.action,
        r.entity_type ?? '',
        r.entity_id ?? '',
        r.ip ?? '',
        r.before_json === null ? '' : JSON.stringify(r.before_json),
        r.after_json === null ? '' : JSON.stringify(r.after_json),
      ]),
    );
  }
}

function toEvent(r: Row): StaffAuditEvent {
  return {
    seq: r.seq.toString(),
    createdAt: r.created_at.toISOString(),
    actorType: r.actor_type,
    actorId: r.actor_id,
    actorName: r.actor_name,
    action: r.action,
    section: auditSectionOf(r.action),
    entityType: r.entity_type,
    entityId: r.entity_id,
    before: r.before_json,
    after: r.after_json,
    ip: r.ip,
  };
}
