import { Inject, Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type HedgeProposal,
  type HedgeProposalAccept,
  type HedgeProposalRequest,
} from '@sharghi/contracts';
import { hedgeAveragePriceToman } from '@sharghi/money';
import { uuidv7 } from 'uuidv7';
import { ApiException, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { JsonValue, MetalUnit } from '../../../../db/types.js';
import { okResult, refusal } from '../../../customer-access/common/results.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { creditHeadroom, parseTerms } from '../../counterparties/domain/counterparty.js';
import type { TreasuryStaff } from '../../inventory/application/staff-actor.js';
import { buildProposal, type Proposal, type ProposalCandidate } from '../domain/proposal.js';
import { HedgeService } from './hedge.service.js';

const UNIT_OF = { GOLD_750: 'XAU750_MG', EMAMI_COIN: 'EMAMI_PC' } as const satisfies Record<string, MetalUnit>;

function proposalJson(req: HedgeProposalRequest, backToBackAboveMg: bigint, p: Proposal): HedgeProposal {
  return {
    instrument: req.instrument,
    side: req.side,
    quantity: req.quantity,
    policy: p.policy,
    backToBackAboveMg: backToBackAboveMg.toString(),
    lines: p.lines.map((l) => ({
      rank: l.rank,
      counterpartyId: l.counterpartyId,
      name: l.name,
      type: l.type,
      score: l.score,
      priceToman: l.priceToman.toString(),
      feePpm: l.feePpm.toString(),
      effectivePriceToman: l.effectivePriceToman.toString(),
      availableQty: l.availableQty.toString(),
      settlementDays: l.settlementDays,
      creditHeadroomIrr: l.creditHeadroomIrr.toString(),
      eligible: l.eligible,
      ineligibleReason: l.ineligibleReason,
      suggestedQty: l.suggestedQty.toString(),
      suggestedTotalIrr: l.suggestedTotalIrr.toString(),
    })),
    suggestedQty: p.suggestedQty.toString(),
    unfilledQty: p.unfilledQty.toString(),
    suggestedTotalIrr: p.suggestedTotalIrr.toString(),
    averageEffectivePriceToman:
      hedgeAveragePriceToman(
        p.lines.map((l) => ({
          priceTomanPerUnit: l.effectivePriceToman,
          quantity: l.suggestedQty,
        })),
      )?.toString() ?? null,
  };
}

/**
 * Counterparty split proposal (Phase 4 slice 4). The server ranks the desk's counterparty quotes
 * and suggests a split; the manager decides, and accepting records the decision and opens the
 * hedge trades in one transaction.
 */
@Injectable()
export class ProposalService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(HedgeService) private readonly hedges: HedgeService,
  ) {}

  private async compute(db: Db, req: HedgeProposalRequest): Promise<{ proposal: HedgeProposal; raw: Proposal } | { missing: string }> {
    const ids = [...new Set(req.quotes.map((q) => q.counterpartyId))];
    const rows = await db.selectFrom('counterparties').selectAll().where('id', 'in', ids).execute();
    const candidates: ProposalCandidate[] = [];
    for (const q of req.quotes) {
      const cp = rows.find((r) => r.id === q.counterpartyId);
      if (!cp) return { missing: q.counterpartyId };
      const terms = parseTerms(cp.settlement_terms_json);
      candidates.push({
        counterpartyId: cp.id,
        name: cp.name,
        type: cp.type,
        status: cp.status,
        unit: cp.unit,
        score: cp.score,
        minLot: cp.min_lot,
        maxLot: cp.max_lot,
        feePpm: BigInt(terms.feePpm),
        settlementDays: terms.settlementDays,
        creditHeadroomIrr: creditHeadroom(cp.credit_limit_irr, cp.credit_used_irr),
        priceToman: BigInt(q.priceToman),
        availableQty: q.availableQty ? BigInt(q.availableQty) : cp.max_lot,
      });
    }
    const policy = await this.hedges.policy(db);
    const raw = buildProposal(req.side, UNIT_OF[req.instrument], BigInt(req.quantity), policy.backToBackAboveMg, candidates);
    return { proposal: proposalJson(req, policy.backToBackAboveMg, raw), raw };
  }

  async propose(req: HedgeProposalRequest): Promise<{ status: number; body: JsonValue }> {
    if (new Set(req.quotes.map((q) => q.counterpartyId)).size !== req.quotes.length) {
      throw new ApiException(422, ErrorCode.VALIDATION, 'One quote per counterparty');
    }
    const r = await this.compute(this.db, req);
    if ('missing' in r) throw new ApiException(404, ErrorCode.NOT_FOUND, `Counterparty ${r.missing} not found`);
    return { status: 200, body: { proposal: r.proposal } };
  }

  async accept(trx: Db, staff: TreasuryStaff, input: HedgeProposalAccept, meta: RequestMeta): Promise<HandlerResult> {
    const quoteIds = input.quotes.map((q) => q.counterpartyId);
    if (new Set(quoteIds).size !== quoteIds.length) return refusal(422, ErrorCode.VALIDATION, 'One quote per counterparty');
    const lineIds = input.lines.map((l) => l.counterpartyId);
    if (new Set(lineIds).size !== lineIds.length) return refusal(422, ErrorCode.VALIDATION, 'One line per counterparty');
    if (lineIds.some((id) => !quoteIds.includes(id))) return refusal(422, ErrorCode.VALIDATION, 'Every accepted line needs a quote from that counterparty');
    const accepted = input.lines.reduce((s, l) => s + BigInt(l.quantity), 0n);
    if (accepted > BigInt(input.quantity)) return refusal(422, ErrorCode.VALIDATION, 'The split exceeds the proposal quantity');

    const r = await this.compute(trx, input);
    if ('missing' in r) return refusal(404, ErrorCode.NOT_FOUND, `Counterparty ${r.missing} not found`);
    const { proposal, raw } = r;
    if (raw.policy === 'BACK_TO_BACK' && input.chosenPolicy === 'NET' && !input.reason) {
      return refusal(422, ErrorCode.VALIDATION, 'A net trade above the back-to-back threshold needs a reason (P4-6)');
    }
    const suggested = new Map(raw.lines.filter((l) => l.suggestedQty > 0n).map((l) => [l.counterpartyId, l.suggestedQty]));
    const deviates = suggested.size !== input.lines.length || input.lines.some((l) => suggested.get(l.counterpartyId) !== BigInt(l.quantity));

    const decisionId = uuidv7();
    await trx
      .insertInto('hedge_proposal_decisions')
      .values({
        id: decisionId,
        instrument_code: input.instrument,
        side: input.side,
        quantity: BigInt(input.quantity),
        suggested_policy: raw.policy,
        chosen_policy: input.chosenPolicy,
        back_to_back_above: BigInt(proposal.backToBackAboveMg),
        reason: input.reason ?? null,
        quotes_json: JSON.stringify(input.quotes),
        proposal_json: JSON.stringify(proposal),
        accepted_json: JSON.stringify(input.lines),
        deviates_from_proposal: deviates,
        decided_by: staff.id,
      })
      .execute();

    const tradeIds: string[] = [];
    for (const line of input.lines) {
      const quote = input.quotes.find((q) => q.counterpartyId === line.counterpartyId)!;
      const created = await this.hedges.create(
        trx,
        staff,
        { counterpartyId: line.counterpartyId, side: input.side, instrument: input.instrument, quantity: line.quantity, priceToman: quote.priceToman, purposeCode: input.purposeCode },
        meta,
        decisionId,
      );
      if (created.status >= 300) {
        const body = created.body as { code: ErrorCode; message: string };
        throw new ApiException(created.status, body.code, body.message);
      }
      tradeIds.push(((created.body as { trade: { id: string } }).trade).id);
    }
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staff.id,
        action: 'hedge.proposal_accepted',
        entityType: 'hedge_proposal_decision',
        entityId: decisionId,
        after: { suggestedPolicy: raw.policy, chosenPolicy: input.chosenPolicy, reason: input.reason ?? null, deviates, tradeIds },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    const trades = await Promise.all(tradeIds.map((id) => this.hedges.view(trx, id)));
    return okResult(201, { decision: { id: decisionId, suggestedPolicy: raw.policy, chosenPolicy: input.chosenPolicy, deviatesFromProposal: deviates }, proposal, trades });
  }
}
