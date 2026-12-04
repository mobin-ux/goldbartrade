import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, type CounterpartyPositionView, type CounterpartyStatementEntry, type CounterpartyStatementView } from '@sharghi/contracts';
import { sql } from 'kysely';
import type { RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { JsonValue, LedgerUnit } from '../../../../db/types.js';
import { okResult, refusal } from '../../../customer-access/common/results.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { ReconciliationRunService } from './reconciliation-run.service.js';

interface StatementRow {
  id: string;
  counterparty_id: string;
  name: string;
  business_date: string;
  unit: LedgerUnit;
  revision: number;
  stated_net: bigint;
  note: string | null;
  entered_by: string;
  created_at: Date;
}

/**
 * Counterparty statements (P5-14, P5-26): finance enters the balance each counterparty states for a
 * business day, per unit, signed like ours (positive: it owes us). Entries are evidence and are
 * never changed; a typo is fixed by a new revision, and the nightly run reads the latest one.
 */
@Injectable()
export class CounterpartyStatementService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(ReconciliationRunService) private readonly runs: ReconciliationRunService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(filter: { counterpartyId?: string | undefined; from?: string | undefined; to?: string | undefined }): Promise<CounterpartyStatementView[]> {
    const { rows } = await sql<StatementRow>`
      SELECT s.id, s.counterparty_id, c.name, s.business_date::text AS business_date, s.unit, s.revision, s.stated_net,
             s.note, s.entered_by, s.created_at
        FROM counterparty_statements s
        JOIN counterparties c ON c.id = s.counterparty_id
       WHERE (${filter.counterpartyId ?? null}::uuid IS NULL OR s.counterparty_id = ${filter.counterpartyId ?? null}::uuid)
         AND (${filter.from ?? null}::date IS NULL OR s.business_date >= ${filter.from ?? null}::date)
         AND (${filter.to ?? null}::date IS NULL OR s.business_date <= ${filter.to ?? null}::date)
       ORDER BY s.business_date DESC, c.name, s.unit, s.revision DESC
       LIMIT 500`.execute(this.db);
    return rows.map(statementView);
  }

  async enter(trx: Db, staffId: string, body: CounterpartyStatementEntry, meta: RequestMeta): Promise<HandlerResult> {
    const cp = await trx.selectFrom('counterparties').select(['id', 'name', 'unit']).where('id', '=', body.counterpartyId).executeTakeFirst();
    if (!cp) return refusal(404, ErrorCode.NOT_FOUND, 'Counterparty not found');
    if (body.unit !== 'IRR' && body.unit !== cp.unit) return refusal(422, ErrorCode.VALIDATION, `This counterparty trades ${cp.unit}, not ${body.unit}`);
    const { rows: dayRows } = await sql<{ future: boolean; state: string | null }>`
      SELECT ${body.businessDate}::date > (now() AT TIME ZONE 'Asia/Tehran')::date AS future,
             (SELECT state FROM business_days WHERE business_date = ${body.businessDate}::date) AS state`.execute(trx);
    if (dayRows[0]?.future === true) return refusal(422, ErrorCode.VALIDATION, 'A statement cannot be for a future business day');
    if (dayRows[0]?.state === 'CLOSED') return refusal(409, ErrorCode.ILLEGAL_STATE, `Business day ${body.businessDate} is closed`);

    // One revision at a time per counterparty, day and unit.
    await sql`SELECT pg_advisory_xact_lock(hashtext(${`cp-statement:${cp.id}:${body.businessDate}:${body.unit}`}))`.execute(trx);
    const { rows: last } = await sql<{ revision: number | null }>`
      SELECT max(revision) AS revision FROM counterparty_statements
       WHERE counterparty_id = ${cp.id} AND business_date = ${body.businessDate}::date AND unit = ${body.unit}`.execute(trx);
    const revision = (last[0]?.revision ?? 0) + 1;
    const row = await trx
      .insertInto('counterparty_statements')
      .values({
        counterparty_id: cp.id,
        business_date: body.businessDate,
        unit: body.unit,
        revision,
        stated_net: BigInt(body.statedNet),
        note: body.note ?? null,
        entered_by: staffId,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staffId,
        action: 'counterparty_statement.entered',
        entityType: 'counterparty',
        entityId: cp.id,
        after: { statementId: row.id, businessDate: body.businessDate, unit: body.unit, revision, statedNet: body.statedNet },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    const { rows } = await sql<StatementRow>`
      SELECT s.id, s.counterparty_id, ${cp.name}::text AS name, s.business_date::text AS business_date, s.unit, s.revision, s.stated_net,
             s.note, s.entered_by, s.created_at
        FROM counterparty_statements s WHERE s.id = ${row.id}`.execute(trx);
    return okResult(201, { statement: statementView(rows[0]!) } as unknown as JsonValue);
  }

  /** Counterparties of a business day: derived at its cutoff, stated, and the difference (P5-26). */
  async positions(date: string): Promise<CounterpartyPositionView[] | null> {
    const day = await this.runs.day(this.db, date, false);
    if (!day) return null;
    const positions = await this.runs.counterpartyPositions(this.db, date, day.cutoff_to);
    return positions
      .filter((p) => p.derivedNet !== 0n || p.statedNet !== null)
      .map((p) => ({
        counterpartyId: p.counterpartyId,
        counterpartyName: p.counterpartyName,
        unit: p.unit,
        derivedNet: p.derivedNet.toString(),
        statedNet: p.statedNet?.toString() ?? null,
        revision: p.revision,
        differenceNet: p.statedNet === null ? null : (p.statedNet - p.derivedNet).toString(),
      }));
  }
}

function statementView(r: StatementRow): CounterpartyStatementView {
  return {
    id: r.id,
    counterpartyId: r.counterparty_id,
    counterpartyName: r.name,
    businessDate: r.business_date,
    unit: r.unit,
    revision: r.revision,
    statedNet: r.stated_net.toString(),
    note: r.note,
    enteredBy: r.entered_by,
    createdAt: r.created_at.toISOString(),
  };
}
