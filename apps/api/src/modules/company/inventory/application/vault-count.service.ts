import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, type ReconciliationItemView, type VaultCountStart, type VaultCountView } from '@sharghi/contracts';
import { sql, type Selectable } from 'kysely';
import type { RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { ReconciliationItemsTable, VaultCountsTable } from '../../../../db/types.js';
import { concurrentModification, iso, okResult, refusal } from '../../../customer-access/common/results.js';
import { LedgerService } from '../../../money-core/ledger/application/ledger.service.js';
import { lockAllCapacityGuards } from '../../../money-core/pricing/application/sell-capacity.js';
import { twoPersonRequired } from '../../../platform/approvals/application/two-person.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { countDiff } from '../domain/piece.js';
import { canConfirm } from '../domain/safe.js';
import { SafeAccessService } from './safe-access.service.js';
import type { TreasuryStaff } from './staff-actor.js';

type CountRow = Selectable<VaultCountsTable>;
type CountViewRow = CountRow & { starter_name: string | null; confirmer_name: string | null; scheduled_day: string };

const s = (v: bigint | null): string | null => (v === null ? null : v.toString());

function countView(r: CountViewRow): VaultCountView {
  return {
    id: r.id,
    scheduledFor: r.scheduled_day,
    state: r.state,
    starterId: r.starter_id,
    starterName: r.starter_name,
    confirmerId: r.confirmer_id,
    confirmerName: r.confirmer_name,
    startedAt: r.started_at.toISOString(),
    completedAt: iso(r.completed_at),
    goldMgCounted: s(r.gold_mg_counted),
    coinsCounted: s(r.coins_counted),
    goldMgSystem: s(r.gold_mg_system),
    coinsSystem: s(r.coins_system),
    goldMgLedger: s(r.gold_mg_ledger),
    coinsLedger: s(r.coins_ledger),
    goldDiffMg: s(r.gold_diff_mg),
    coinDiff: s(r.coin_diff),
    note: r.note,
    version: r.version,
  };
}

export function reconciliationView(r: Selectable<ReconciliationItemsTable>): ReconciliationItemView {
  return {
    id: r.id,
    kind: r.kind,
    state: r.state,
    refType: r.ref_type,
    refId: r.ref_id,
    unit: r.unit,
    amount: r.amount.toString(),
    note: r.note,
    createdAt: r.created_at.toISOString(),
  };
}

/** System T from the backing pieces (P4-1) and the ledger vault, read under the capacity guards. */
export async function systemTotals(trx: Db, ledger: LedgerService): Promise<{ goldMg: bigint; coins: bigint; goldLedger: bigint; coinsLedger: bigint }> {
  const [backing, goldVault, coinVault] = await Promise.all([
    trx.selectFrom('inventory_backing_totals').select(['gold_mg', 'coins']).executeTakeFirstOrThrow(),
    ledger.getCompanyAccountId('vault_gold', 'XAU750_MG', trx),
    ledger.getCompanyAccountId('vault_coin', 'EMAMI_PC', trx),
  ]);
  const [goldLedger, coinsLedger] = await Promise.all([ledger.getBalance(goldVault, trx), ledger.getBalance(coinVault, trx)]);
  return { goldMg: backing.gold_mg, coins: backing.coins, goldLedger, coinsLedger };
}

/**
 * Daily vault / coin count (plan §2). The starter records the counted figures inside an OPEN
 * COUNT safe session; a different person confirms; on COMPLETED the counted figures are compared
 * with system T and any difference opens a COUNT_DIFF item (P4-4, no ledger adjustment).
 */
@Injectable()
export class VaultCountService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SafeAccessService) private readonly safe: SafeAccessService,
  ) {}

  private rows(db: Db) {
    return db
      .selectFrom('vault_counts as v')
      .leftJoin('staff_users as a', 'a.id', 'v.starter_id')
      .leftJoin('staff_users as b', 'b.id', 'v.confirmer_id')
      .selectAll('v')
      .select(['a.display_name as starter_name', 'b.display_name as confirmer_name', sql<string>`v.scheduled_for::text`.as('scheduled_day')]);
  }

  async view(db: Db, id: string): Promise<VaultCountView | null> {
    const row = await this.rows(db).where('v.id', '=', id).executeTakeFirst();
    return row ? countView(row) : null;
  }

  async overview(db: Db = this.db): Promise<{ active: VaultCountView | null; last: VaultCountView | null; recent: VaultCountView[]; openItems: ReconciliationItemView[] }> {
    const [active, last, recent, items] = await Promise.all([
      this.rows(db).where('v.state', 'in', ['OPEN', 'AWAITING_CONFIRM']).executeTakeFirst(),
      this.rows(db).where('v.state', '=', 'COMPLETED').orderBy('v.completed_at', 'desc').limit(1).executeTakeFirst(),
      this.rows(db).orderBy('v.started_at', 'desc').limit(10).execute(),
      db.selectFrom('reconciliation_items').selectAll().where('state', '=', 'OPEN').orderBy('created_at', 'desc').limit(50).execute(),
    ]);
    return {
      active: active ? countView(active) : null,
      last: last ? countView(last) : null,
      recent: recent.map(countView),
      openItems: items.map(reconciliationView),
    };
  }

  private lock(trx: Db, id: string): Promise<CountRow | undefined> {
    return trx.selectFrom('vault_counts').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
  }

  private async answer(trx: Db, id: string, status = 200): Promise<HandlerResult> {
    return okResult(status, { count: await this.view(trx, id) });
  }

  async start(trx: Db, staff: TreasuryStaff, input: VaultCountStart, meta: RequestMeta): Promise<HandlerResult> {
    const refused = await this.safe.requireOpen(trx, input.safeSessionId, 'COUNT', staff.id);
    if (refused) return refused;
    const row = await trx
      .insertInto('vault_counts')
      .values({
        state: 'AWAITING_CONFIRM',
        safe_session_id: input.safeSessionId,
        starter_id: staff.id,
        gold_mg_counted: BigInt(input.goldMgCounted),
        coins_counted: BigInt(input.coinsCounted),
        note: input.note ?? null,
      })
      .onConflict((oc) => oc.doNothing())
      .returning('id')
      .executeTakeFirst();
    if (!row) return refusal(409, ErrorCode.COUNT_IN_PROGRESS, 'Another vault count is in progress');
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staff.id,
        action: 'vault_count.started',
        entityType: 'vault_count',
        entityId: row.id,
        after: { goldMgCounted: input.goldMgCounted, coinsCounted: input.coinsCounted, safeSessionId: input.safeSessionId },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return this.answer(trx, row.id, 201);
  }

  async confirm(trx: Db, staff: TreasuryStaff, id: string, meta: RequestMeta): Promise<HandlerResult> {
    const c = await this.lock(trx, id);
    if (!c) return refusal(404, ErrorCode.NOT_FOUND, 'Vault count not found');
    if (c.state !== 'AWAITING_CONFIRM') return refusal(409, ErrorCode.ILLEGAL_STATE, `Vault count is ${c.state}`);
    if (c.starter_id === staff.id && (await twoPersonRequired(trx))) return refusal(403, ErrorCode.DUAL_CONTROL_REQUIRED, 'A different person must confirm the count');
    if (!canConfirm(staff.permissions)) return refusal(403, ErrorCode.FORBIDDEN, 'open_safe or second_approval_money_price required to confirm');
    // Same global order as approvals and intake (gold, then coins): T cannot move under the snapshot.
    await lockAllCapacityGuards(trx);
    const system = await systemTotals(trx, this.ledger);
    const diff = countDiff({ goldMg: c.gold_mg_counted ?? 0n, coins: c.coins_counted ?? 0n }, system);
    const updated = await trx
      .updateTable('vault_counts')
      .set({
        state: 'COMPLETED',
        confirmer_id: staff.id,
        completed_at: sql<Date>`now()`,
        gold_mg_system: system.goldMg,
        coins_system: system.coins,
        gold_mg_ledger: system.goldLedger,
        coins_ledger: system.coinsLedger,
        gold_diff_mg: diff.goldDiffMg,
        coin_diff: diff.coinDiff,
        version: c.version + 1,
        updated_at: sql<Date>`now()`,
      })
      .where('id', '=', id)
      .where('version', '=', c.version)
      .executeTakeFirst();
    if (updated.numUpdatedRows !== 1n) throw concurrentModification();
    const items = [
      { unit: 'XAU750_MG' as const, amount: diff.goldDiffMg },
      { unit: 'EMAMI_PC' as const, amount: diff.coinDiff },
    ].filter((i) => i.amount !== 0n);
    for (const item of items) {
      await trx
        .insertInto('reconciliation_items')
        .values({ kind: 'COUNT_DIFF', state: 'OPEN', ref_type: 'vault_count', ref_id: id, unit: item.unit, amount: item.amount })
        .execute();
    }
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staff.id,
        action: 'vault_count.completed',
        entityType: 'vault_count',
        entityId: id,
        before: { state: c.state },
        after: {
          state: 'COMPLETED',
          starterId: c.starter_id,
          goldDiffMg: diff.goldDiffMg.toString(),
          coinDiff: diff.coinDiff.toString(),
          goldMgSystem: system.goldMg.toString(),
          goldMgLedger: system.goldLedger.toString(),
        },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return this.answer(trx, id);
  }

  async cancel(trx: Db, staff: TreasuryStaff, id: string, meta: RequestMeta): Promise<HandlerResult> {
    const c = await this.lock(trx, id);
    if (!c) return refusal(404, ErrorCode.NOT_FOUND, 'Vault count not found');
    if (c.state !== 'OPEN' && c.state !== 'AWAITING_CONFIRM') return refusal(409, ErrorCode.ILLEGAL_STATE, `Vault count is ${c.state}`);
    const updated = await trx
      .updateTable('vault_counts')
      .set({ state: 'CANCELLED', version: c.version + 1, updated_at: sql<Date>`now()` })
      .where('id', '=', id)
      .where('version', '=', c.version)
      .executeTakeFirst();
    if (updated.numUpdatedRows !== 1n) throw concurrentModification();
    await this.audit.append(
      { actorType: 'staff', actorId: staff.id, action: 'vault_count.cancelled', entityType: 'vault_count', entityId: id, before: { state: c.state }, after: { state: 'CANCELLED' }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return this.answer(trx, id);
  }

  /** P4-4: a general manager may waive an open count difference (re-enables auto-approval). */
  async waive(trx: Db, staff: TreasuryStaff, itemId: string, note: string, meta: RequestMeta): Promise<HandlerResult> {
    if (staff.roleCode !== 'GENERAL_MANAGER') return refusal(403, ErrorCode.FORBIDDEN, 'Only a general manager may waive a count difference');
    const item = await trx.selectFrom('reconciliation_items').selectAll().where('id', '=', itemId).forUpdate().executeTakeFirst();
    if (!item) return refusal(404, ErrorCode.NOT_FOUND, 'Reconciliation item not found');
    if (item.state !== 'OPEN') return refusal(409, ErrorCode.ILLEGAL_STATE, `Item is ${item.state}`);
    const row = await trx
      .updateTable('reconciliation_items')
      .set({ state: 'WAIVED', note, resolved_by: staff.id, resolved_at: sql<Date>`now()`, version: item.version + 1, updated_at: sql<Date>`now()` })
      .where('id', '=', itemId)
      .where('version', '=', item.version)
      .returningAll()
      .executeTakeFirst();
    if (!row) throw concurrentModification();
    await this.audit.append(
      { actorType: 'staff', actorId: staff.id, action: 'reconciliation.waived', entityType: 'reconciliation_item', entityId: itemId, before: { state: 'OPEN', amount: item.amount.toString(), unit: item.unit }, after: { state: 'WAIVED', note }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return okResult(200, { item: reconciliationView(row) });
  }
}
