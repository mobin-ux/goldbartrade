import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, type InventoryIntake, type InventoryPieceList, type InventoryPieceListQuery, type InventoryPieceView, type InventoryReceive } from '@sharghi/contracts';
import { sql, type RawBuilder, type Selectable, type UpdateObject } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { ApiException, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { Database, InstrumentCode, InventoryPiecesTable, JsonValue, PieceKind } from '../../../../db/types.js';
import { concurrentModification, mapDomainErrors, okResult, refusal } from '../../../customer-access/common/results.js';
import { LedgerService } from '../../../money-core/ledger/application/ledger.service.js';
import { lockCapacityGuard } from '../../../money-core/pricing/application/sell-capacity.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { CODE_PREFIX, isBacking, pieceCode, pieceEq750, pieceStateMachine, vaultAccountOf, type PieceEvent } from '../domain/piece.js';
import { SafeAccessService } from './safe-access.service.js';
import type { TreasuryStaff } from './staff-actor.js';

export type PieceRow = Selectable<InventoryPiecesTable>;
type PiecePatch = UpdateObject<Database, 'inventory_pieces'>;

/** Who moved a piece: a staff member, or the system (a customer cancelling a prepared delivery). */
export type PieceActor = { type: 'staff'; id: string } | { type: 'system'; id: null };
const staffActor = (s: TreasuryStaff): PieceActor => ({ type: 'staff', id: s.id });

/** A piece weighed / assayed (gold) or sealed (coins) on arrival from a hedge counterparty. */
export interface HedgeIntakePiece {
  kind: 'MELTED' | 'DELIVERY_BAR' | 'COIN_BATCH';
  scaleWeightMg: bigint | null;
  purityPpt: bigint | null;
  eq750Mg: bigint | null;
  coinCount: bigint | null;
  assayCode: string | null;
  lab: string | null;
  sealNumber: string | null;
  location: string;
}

export function pieceView(r: PieceRow, sourceName: string | null = null): InventoryPieceView {
  const s = (v: bigint | null) => (v === null ? null : v.toString());
  return {
    id: r.id,
    code: r.code,
    kind: r.kind,
    status: r.status,
    scaleWeightMg: s(r.scale_weight_mg),
    purityPpt: s(r.purity_ppt),
    eq750Mg: s(r.eq750_mg),
    coinCount: s(r.coin_count),
    assayCode: r.assay_code,
    lab: r.lab,
    sealNumber: r.seal_number,
    location: r.location,
    reservedForDeliveryId: r.reserved_for_delivery_id,
    sourceName,
    backing: isBacking(r),
    version: r.version,
    createdAt: r.created_at.toISOString(),
  };
}

/** Next P-/B-/C-/H- code (P4-10); the counter row lock makes allocation gapless per transaction. */
export async function allocatePieceCode(trx: Db, kind: PieceKind): Promise<string> {
  const row = await trx
    .updateTable('inventory_code_counters')
    .set({ last_value: sql<bigint>`last_value + 1` })
    .where('prefix', '=', CODE_PREFIX[kind])
    .returning('last_value')
    .executeTakeFirstOrThrow();
  return pieceCode(kind, row.last_value);
}

/** Letters and digits as one spelling: staff type assay codes on Persian and Latin keyboards. */
const normal = (text: RawBuilder<unknown>): RawBuilder<string> =>
  sql<string>`translate(lower(regexp_replace(${text}, '\\s+', '', 'g')), '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩يك', '01234567890123456789یک')`;

const INSTRUMENT_OF = (kind: PieceKind): InstrumentCode => (kind === 'COIN_BATCH' ? 'EMAMI_COIN' : 'GOLD_750');

/**
 * Piece-level inventory (Phase 4 slice 1). Stock enters the safe only inside an OPEN
 * dual-control INTAKE session; each FREE intake posts Dr vault / Cr capital for exactly the
 * piece's eq750 (or coin count), so ledger vault and backing pieces stay equal (P4-1).
 */
@Injectable()
export class InventoryService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SafeAccessService) private readonly safe: SafeAccessService,
  ) {}

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------
  async list(q: InventoryPieceListQuery): Promise<InventoryPieceList> {
    const db = this.db;
    let base = db.selectFrom('inventory_pieces');
    if (q.filter === 'IN_TRANSIT') base = base.where('status', '=', 'IN_TRANSIT');
    else if (q.filter !== 'ALL')
      base = base.where('kind', '=', q.filter).where('status', 'in', ['FREE', 'RESERVED_DELIVERY']);
    else if (!q.status) base = base.where('status', 'not in', ['DELIVERED', 'CONVERTED']);
    if (q.status) base = base.where('status', '=', q.status);
    if (q.q) {
      const like = `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      base = base.where((eb) =>
        eb.or([
          eb('code', 'ilike', like),
          eb('assay_code', 'ilike', like),
          eb('seal_number', 'ilike', like),
        ]),
      );
    }
    const [rows, total, counts] = await Promise.all([
      base.selectAll().orderBy('created_at', 'desc').orderBy('code', 'desc').offset(q.offset).limit(q.limit).execute(),
      base.select(sql<string>`count(*)::text`.as('n')).executeTakeFirstOrThrow(),
      db
        .selectFrom('inventory_pieces')
        .select([
          sql<string>`count(*) FILTER (WHERE status NOT IN ('DELIVERED', 'CONVERTED'))::text`.as('all'),
          sql<string>`count(*) FILTER (WHERE kind = 'MELTED' AND status IN ('FREE', 'RESERVED_DELIVERY'))::text`.as('melted'),
          sql<string>`count(*) FILTER (WHERE kind = 'DELIVERY_BAR' AND status IN ('FREE', 'RESERVED_DELIVERY'))::text`.as('bars'),
          sql<string>`count(*) FILTER (WHERE kind = 'COIN_BATCH' AND status IN ('FREE', 'RESERVED_DELIVERY'))::text`.as('coins'),
          sql<string>`count(*) FILTER (WHERE status = 'IN_TRANSIT')::text`.as('transit'),
        ])
        .executeTakeFirstOrThrow(),
    ]);
    const legIds = rows.map((r) => r.source_hedge_leg_id).filter((x): x is string => x !== null);
    const sources = legIds.length
      ? await db
          .selectFrom('hedge_gold_legs as l')
          .innerJoin('hedge_trades as h', 'h.id', 'l.hedge_trade_id')
          .innerJoin('counterparties as c', 'c.id', 'h.counterparty_id')
          .select(['l.id', 'c.name'])
          .where('l.id', 'in', legIds)
          .execute()
      : [];
    const sourceOf = new Map(sources.map((x) => [x.id, x.name]));
    return {
      pieces: rows.map((r) =>
        pieceView(r, r.source_hedge_leg_id ? (sourceOf.get(r.source_hedge_leg_id) ?? null) : null),
      ),
      total: Number(total.n),
      offset: q.offset,
      limit: q.limit,
      counts: { ALL: Number(counts.all), MELTED: Number(counts.melted), DELIVERY_BAR: Number(counts.bars), COIN_BATCH: Number(counts.coins), IN_TRANSIT: Number(counts.transit) },
    };
  }

  async view(db: Db, id: string): Promise<InventoryPieceView | null> {
    const row = await db.selectFrom('inventory_pieces').selectAll().where('id', '=', id).executeTakeFirst();
    return row ? pieceView(row) : null;
  }

  private lock(trx: Db, id: string): Promise<PieceRow | undefined> {
    return trx.selectFrom('inventory_pieces').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
  }

  private async appendEvent(
    trx: Db,
    pieceId: string,
    kind: string,
    from: PieceRow['status'] | null,
    to: PieceRow['status'] | null,
    actor: PieceActor,
    extra: { safeSessionId?: string | null; journalId?: string | null; data?: Record<string, JsonValue> } = {},
  ): Promise<void> {
    await trx
      .insertInto('inventory_piece_events')
      .values({
        piece_id: pieceId,
        kind,
        from_status: from,
        to_status: to,
        actor_type: actor.type,
        actor_id: actor.id,
        safe_session_id: extra.safeSessionId ?? null,
        journal_id: extra.journalId ?? null,
        data_json: JSON.stringify(extra.data ?? {}),
      })
      .execute();
  }

  /** Dr vault / Cr capital for the stock entering the safe. Caller holds the capacity guard. */
  private async postIntakeJournal(trx: Db, pieceId: string, kind: PieceKind, amount: bigint, staff: TreasuryStaff): Promise<string> {
    const vault = vaultAccountOf(kind);
    const [vaultId, capitalId] = await Promise.all([
      this.ledger.getCompanyAccountId(vault.kind, vault.unit, trx),
      this.ledger.getCompanyAccountId('capital', vault.unit, trx),
    ]);
    const posted = await this.ledger.postJournal(
      {
        idempotencyKey: uuidv7(),
        type: 'INVENTORY_INTAKE',
        causation: { type: 'inventory_piece', id: pieceId },
        actor: { type: 'staff', id: staff.id },
        lines: [
          { accountId: vaultId, unit: vault.unit, side: 'debit', amount },
          { accountId: capitalId, unit: vault.unit, side: 'credit', amount },
        ],
      },
      trx,
    );
    return posted.journalId;
  }

  /**
   * One gold piece is registered once (P4-41): the same assay code from the same laboratory may not
   * enter again while the first is still in the company's hands. A piece that left (DELIVERED) may be
   * bought back. Without a laboratory name any piece with that code counts, so staff must name it.
   * Digits compare the same in Persian and Latin. Throws, so whatever was already written rolls back.
   */
  private async assertNotRegistered(trx: Db, p: { kind: PieceKind; assayCode?: string | null | undefined; lab?: string | null | undefined; exceptId?: string }): Promise<void> {
    if (p.kind === 'COIN_BATCH' || !p.assayCode) return;
    const code = normal(sql`${p.assayCode}::text`);
    await sql`SELECT pg_advisory_xact_lock(hashtextextended('assay:' || ${code}, 0))`.execute(trx);
    const { rows } = await sql<{ code: string }>`
      SELECT code FROM inventory_pieces
       WHERE ${normal(sql`assay_code`)} = ${code}
         AND kind <> 'COIN_BATCH' AND status IN ('IN_TRANSIT', 'FREE', 'RESERVED_DELIVERY')
         AND id IS DISTINCT FROM ${p.exceptId ?? null}::uuid
         AND (${p.lab ?? null}::text IS NULL OR ${normal(sql`lab`)} = ${normal(sql`${p.lab ?? null}::text`)})
       ORDER BY created_at LIMIT 1`.execute(trx);
    const same = rows[0];
    if (same) {
      throw new ApiException(409, ErrorCode.PIECE_ALREADY_REGISTERED, `Piece ${same.code} already has this assay code; give the laboratory name if this is another piece`, { pieceCode: same.code });
    }
  }

  // -------------------------------------------------------------------------
  // Commands
  // -------------------------------------------------------------------------
  async intake(trx: Db, staff: TreasuryStaff, input: InventoryIntake, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const coin = input.kind === 'COIN_BATCH';
      const weight = input.scaleWeightMg === undefined ? null : BigInt(input.scaleWeightMg);
      const purity = input.purityPpt === undefined ? null : BigInt(input.purityPpt);
      const eq750 = !coin && weight !== null && purity !== null ? pieceEq750(weight, purity) : null;
      const stockAmount = coin ? BigInt(input.coinCount ?? '0') : (eq750 ?? 0n);
      if (input.status === 'FREE') {
        if (!input.safeSessionId) return refusal(409, ErrorCode.SAFE_SESSION_REQUIRED, 'FREE intake needs an open safe session');
        const refused = await this.safe.requireOpen(trx, input.safeSessionId, 'INTAKE', staff.id);
        if (refused) return refused;
        if (stockAmount <= 0n) return refusal(422, ErrorCode.VALIDATION, 'Piece is too light to carry any 750-equivalent gold');
        await lockCapacityGuard(trx, INSTRUMENT_OF(input.kind));
      }
      await this.assertNotRegistered(trx, input);
      const id = uuidv7();
      const code = await allocatePieceCode(trx, input.kind);
      const journalId = input.status === 'FREE' ? await this.postIntakeJournal(trx, id, input.kind, stockAmount, staff) : null;
      const row = await trx
        .insertInto('inventory_pieces')
        .values({
          id,
          code,
          kind: input.kind,
          status: input.status,
          scale_weight_mg: weight,
          purity_ppt: purity,
          eq750_mg: eq750,
          coin_count: coin ? stockAmount : null,
          assay_code: input.assayCode ?? null,
          lab: input.lab ?? null,
          seal_number: input.sealNumber ?? null,
          location: input.location,
          intake_journal_id: journalId,
          created_by: staff.id,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.appendEvent(trx, id, 'intake', null, row.status, staffActor(staff), {
        safeSessionId: input.safeSessionId ?? null,
        journalId,
        data: input.note ? { note: input.note } : {},
      });
      await this.audit.append(
        {
          actorType: 'staff',
          actorId: staff.id,
          action: 'inventory.intake',
          entityType: 'inventory_piece',
          entityId: id,
          after: { code, kind: row.kind, status: row.status, eq750Mg: row.eq750_mg?.toString() ?? null, coinCount: row.coin_count?.toString() ?? null, journalId, safeSessionId: input.safeSessionId ?? null },
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
        trx,
      );
      return okResult(201, { piece: pieceView(row) });
    });
  }

  private async transition(
    trx: Db,
    p: PieceRow,
    event: PieceEvent,
    patch: PiecePatch,
    actor: TreasuryStaff | PieceActor,
    extra: { safeSessionId?: string | null; journalId?: string | null; data?: Record<string, JsonValue>; kind?: string },
    meta: RequestMeta,
  ): Promise<PieceRow> {
    const who: PieceActor = 'type' in actor ? actor : staffActor(actor);
    const kind = extra.kind ?? event;
    const to = pieceStateMachine.next(p.status, event);
    const updated = await trx
      .updateTable('inventory_pieces')
      .set({ ...patch, status: to, version: p.version + 1, updated_at: sql<Date>`now()` })
      .where('id', '=', p.id)
      .where('version', '=', p.version)
      .returningAll()
      .executeTakeFirst();
    if (!updated) throw concurrentModification();
    await this.appendEvent(trx, p.id, kind, p.status, to, who, extra);
    await this.audit.append(
      { actorType: who.type, actorId: who.id, action: `inventory.${kind}`, entityType: 'inventory_piece', entityId: p.id, before: { status: p.status }, after: { status: to, ...(extra.data ?? {}) }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return updated;
  }

  /** IN_TRANSIT → FREE: weighed and assayed on arrival inside an INTAKE session; posts the vault journal. */
  async receive(trx: Db, staff: TreasuryStaff, id: string, input: InventoryReceive, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const p = await this.lock(trx, id);
      if (!p) return refusal(404, ErrorCode.NOT_FOUND, 'Piece not found');
      if (!pieceStateMachine.can(p.status, 'receive')) return refusal(409, ErrorCode.ILLEGAL_STATE, `Piece is ${p.status}`);
      const refused = await this.safe.requireOpen(trx, input.safeSessionId, 'INTAKE', staff.id);
      if (refused) return refused;
      const weight = BigInt(input.scaleWeightMg);
      const purity = BigInt(input.purityPpt);
      const eq750 = pieceEq750(weight, purity);
      if (eq750 <= 0n) return refusal(422, ErrorCode.VALIDATION, 'Piece is too light to carry any 750-equivalent gold');
      await lockCapacityGuard(trx, INSTRUMENT_OF(p.kind));
      await this.assertNotRegistered(trx, { kind: p.kind, assayCode: input.assayCode, lab: input.lab, exceptId: p.id });
      const journalId = await this.postIntakeJournal(trx, p.id, p.kind, eq750, staff);
      const expected = p.eq750_mg;
      const row = await this.transition(
        trx,
        p,
        'receive',
        { scale_weight_mg: weight, purity_ppt: purity, eq750_mg: eq750, assay_code: input.assayCode, lab: input.lab ?? null, location: input.location, intake_journal_id: journalId },
        staff,
        { safeSessionId: input.safeSessionId, journalId, data: { eq750Mg: eq750.toString(), expectedEq750Mg: expected?.toString() ?? null } },
        meta,
      );
      return okResult(200, { piece: pieceView(row) });
    });
  }

  // -------------------------------------------------------------------------
  // Hedge gold legs (slice 3). The hedging module posts the leg journal; pieces reference it.
  // -------------------------------------------------------------------------

  /**
   * Metal bought from a counterparty arrives in an OPEN INTAKE session: FREE pieces linked to the
   * gold leg and its journal (Dr vault for exactly their eq750 / coin count, so ledger ↔ pieces hold).
   */
  async intakeFromHedge(
    trx: Db,
    staff: TreasuryStaff,
    args: { legId: string; journalId: string; safeSessionId: string; pieces: readonly HedgeIntakePiece[] },
    meta: RequestMeta,
  ): Promise<PieceRow[]> {
    const out: PieceRow[] = [];
    for (const p of args.pieces) {
      await this.assertNotRegistered(trx, p);
      const id = uuidv7();
      const code = await allocatePieceCode(trx, p.kind);
      const row = await trx
        .insertInto('inventory_pieces')
        .values({
          id,
          code,
          kind: p.kind,
          status: 'FREE',
          scale_weight_mg: p.scaleWeightMg,
          purity_ppt: p.purityPpt,
          eq750_mg: p.eq750Mg,
          coin_count: p.coinCount,
          assay_code: p.assayCode,
          lab: p.lab,
          seal_number: p.sealNumber,
          location: p.location,
          source_hedge_leg_id: args.legId,
          intake_journal_id: args.journalId,
          created_by: staff.id,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.appendEvent(trx, id, 'hedge_receive', null, 'FREE', staffActor(staff), { safeSessionId: args.safeSessionId, journalId: args.journalId, data: { hedgeGoldLegId: args.legId } });
      await this.audit.append(
        {
          actorType: 'staff',
          actorId: staff.id,
          action: 'inventory.hedge_receive',
          entityType: 'inventory_piece',
          entityId: id,
          after: { code, kind: row.kind, eq750Mg: row.eq750_mg?.toString() ?? null, coinCount: row.coin_count?.toString() ?? null, journalId: args.journalId, hedgeGoldLegId: args.legId },
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
        trx,
      );
      out.push(row);
    }
    return out;
  }

  /** Locks pieces in id order (deadlock-free); missing ids are simply absent from the result. */
  async lockPieces(trx: Db, ids: readonly string[]): Promise<PieceRow[]> {
    if (ids.length === 0) return [];
    return trx.selectFrom('inventory_pieces').selectAll().where('id', 'in', [...ids]).orderBy('id').forUpdate().execute();
  }

  /** Metal sold to a counterparty leaves the safe: FREE → RESERVED_DELIVERY (for the leg) → DELIVERED. */
  async deliverToHedge(trx: Db, staff: TreasuryStaff, pieces: readonly PieceRow[], args: { legId: string; journalId: string; safeSessionId: string }, meta: RequestMeta): Promise<void> {
    for (const p of pieces) {
      const data = { hedgeGoldLegId: args.legId };
      const reserved = await this.transition(trx, p, 'reserve', { reserved_for_delivery_id: args.legId }, staff, { safeSessionId: args.safeSessionId, data }, meta);
      await this.transition(trx, reserved, 'deliver', {}, staff, { safeSessionId: args.safeSessionId, journalId: args.journalId, data }, meta);
    }
  }

  /** FREE → RESERVED_DELIVERY (stub until Phase 6 delivery ids exist). No ledger effect. */
  async reserve(trx: Db, staff: TreasuryStaff, id: string, deliveryId: string, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const p = await this.lock(trx, id);
      if (!p) return refusal(404, ErrorCode.NOT_FOUND, 'Piece not found');
      if (!pieceStateMachine.can(p.status, 'reserve')) return refusal(409, ErrorCode.ILLEGAL_STATE, `Piece is ${p.status}`);
      const row = await this.transition(trx, p, 'reserve', { reserved_for_delivery_id: deliveryId }, staff, { data: { deliveryId } }, meta);
      return okResult(200, { piece: pieceView(row) });
    });
  }

  async unreserve(trx: Db, staff: TreasuryStaff, id: string, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const p = await this.lock(trx, id);
      if (!p) return refusal(404, ErrorCode.NOT_FOUND, 'Piece not found');
      if (!pieceStateMachine.can(p.status, 'unreserve')) return refusal(409, ErrorCode.ILLEGAL_STATE, `Piece is ${p.status}`);
      const row = await this.transition(trx, p, 'unreserve', { reserved_for_delivery_id: null }, staff, { data: { deliveryId: p.reserved_for_delivery_id } }, meta);
      return okResult(200, { piece: pieceView(row) });
    });
  }
  // -------------------------------------------------------------------------
  // Customer delivery (Phase 6 slice b). The delivery service owns the ledger; pieces follow it.
  // -------------------------------------------------------------------------

  /** FREE → RESERVED_DELIVERY for one delivery (bars or coin batches set aside, P6-11 / P6-12). */
  async setAsideForDelivery(trx: Db, staff: TreasuryStaff, pieces: readonly PieceRow[], deliveryId: string, safeSessionId: string | null, meta: RequestMeta): Promise<PieceRow[]> {
    const out: PieceRow[] = [];
    for (const p of pieces) {
      out.push(await this.transition(trx, p, 'reserve', { reserved_for_delivery_id: deliveryId }, staff, { safeSessionId, data: { deliveryId } }, meta));
    }
    return out;
  }

  /**
   * P6-12: a sealed coin batch is split inside an OPEN OUTBOUND session. The old batch is closed
   * (FREE → CONVERTED) and two batches take its place: `take` coins under the old seal (for the
   * customer) and the rest under a new seal back in stock. Total coins in the safe do not change,
   * so no journal is posted.
   */
  async splitCoinBatch(
    trx: Db,
    staff: TreasuryStaff,
    p: PieceRow,
    args: { take: bigint; remainderSealNumber: string; safeSessionId: string; deliveryId: string },
    meta: RequestMeta,
  ): Promise<{ taken: PieceRow; remainder: PieceRow }> {
    const count = p.coin_count ?? 0n;
    if (p.kind !== 'COIN_BATCH' || p.status !== 'FREE' || args.take <= 0n || args.take >= count) {
      throw new Error(`Piece ${p.code} cannot be split for ${args.take} coins`);
    }
    const data = { deliveryId: args.deliveryId, take: args.take.toString(), remainder: (count - args.take).toString() };
    await this.transition(trx, p, 'convert', {}, staff, { safeSessionId: args.safeSessionId, data, kind: 'split' }, meta);
    const make = async (coins: bigint, seal: string | null): Promise<PieceRow> => {
      const code = await allocatePieceCode(trx, 'COIN_BATCH');
      const row = await trx
        .insertInto('inventory_pieces')
        .values({ code, kind: 'COIN_BATCH', status: 'FREE', scale_weight_mg: null, purity_ppt: null, eq750_mg: null, coin_count: coins, seal_number: seal, location: p.location, split_from_id: p.id, created_by: staff.id })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.appendEvent(trx, row.id, 'split_from', null, 'FREE', staffActor(staff), { safeSessionId: args.safeSessionId, data: { fromCode: p.code, deliveryId: args.deliveryId } });
      await this.audit.append(
        { actorType: 'staff', actorId: staff.id, action: 'inventory.split_from', entityType: 'inventory_piece', entityId: row.id, after: { code, fromCode: p.code, coinCount: coins.toString(), safeSessionId: args.safeSessionId }, ip: meta.ip, userAgent: meta.userAgent },
        trx,
      );
      return row;
    };
    const taken = await make(args.take, p.seal_number);
    const remainder = await make(count - args.take, args.remainderSealNumber);
    return { taken, remainder };
  }

  /** Pieces set aside for a delivery, locked in id order. */
  lockDeliveryPieces(trx: Db, deliveryId: string): Promise<PieceRow[]> {
    return trx
      .selectFrom('inventory_pieces')
      .selectAll()
      .where('reserved_for_delivery_id', '=', deliveryId)
      .where('status', '=', 'RESERVED_DELIVERY')
      .orderBy('id')
      .forUpdate()
      .execute();
  }

  /** RESERVED_DELIVERY → FREE for every piece of a cancelled delivery. */
  async releaseFromDelivery(trx: Db, actor: TreasuryStaff | PieceActor, deliveryId: string, meta: RequestMeta): Promise<number> {
    const pieces = await this.lockDeliveryPieces(trx, deliveryId);
    for (const p of pieces) {
      await this.transition(trx, p, 'unreserve', { reserved_for_delivery_id: null }, actor, { data: { deliveryId } }, meta);
    }
    return pieces.length;
  }

  /** RESERVED_DELIVERY → DELIVERED at the counter, linked to the hand-over journal. */
  async handOverForDelivery(trx: Db, staff: TreasuryStaff, pieces: readonly PieceRow[], args: { deliveryId: string; journalId: string; safeSessionId: string }, meta: RequestMeta): Promise<void> {
    for (const p of pieces) {
      await this.transition(trx, p, 'deliver', {}, staff, { safeSessionId: args.safeSessionId, journalId: args.journalId, data: { deliveryId: args.deliveryId } }, meta);
    }
  }
}
