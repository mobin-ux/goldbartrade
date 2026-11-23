import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import {
  inventoryIntakeSchema,
  inventoryPieceListQuerySchema,
  inventoryReceiveSchema,
  inventoryReserveSchema,
  reconciliationWaiveSchema,
  safeOpenSchema,
  vaultCountStartSchema,
} from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { parseId } from '../../../customer-access/common/http-helpers.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffAuthenticated, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { InventoryService } from '../application/inventory.service.js';
import { SafeAccessService } from '../application/safe-access.service.js';
import { TreasuryService } from '../application/treasury.service.js';
import { VaultCountService } from '../application/vault-count.service.js';
import { actorOf, requestOf, runIdempotent } from './idempotent-staff.js';

/** AdminTreasury KPIs (read). */
@Controller('v1/staff/treasury')
@UseGuards(StaffGuard)
export class StaffTreasuryController {
  constructor(@Inject(TreasuryService) private readonly treasury: TreasuryService) {}

  @Get()
  @RequirePermission('view_dashboard_reports')
  async view(): Promise<JsonValue> {
    return { treasury: await this.treasury.view() };
  }
}

/** Pieces: list (read), intake / receive / reserve stub (open_safe, inside a dual-control session). */
@Controller('v1/staff/inventory/pieces')
@UseGuards(StaffGuard)
export class StaffInventoryController {
  constructor(
    @Inject(InventoryService) private readonly inventory: InventoryService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('view_dashboard_reports')
  async list(@Query() raw: unknown): Promise<JsonValue> {
    return this.inventory.list(parseBody(inventoryPieceListQuerySchema, raw));
  }

  @Post()
  @RequirePermission('open_safe')
  async intake(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Body() raw: unknown): Promise<JsonValue> {
    const body = parseBody(inventoryIntakeSchema, raw);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, 'POST /v1/staff/inventory/pieces', requestOf(body), (trx) =>
      this.inventory.intake(trx, actorOf(staff), body, meta),
    );
  }

  @Post(':id/receive')
  @RequirePermission('open_safe')
  async receive(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(inventoryReceiveSchema, raw);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, `POST /v1/staff/inventory/pieces/${id}/receive`, requestOf({ id, ...body }), (trx) =>
      this.inventory.receive(trx, actorOf(staff), id, body, meta),
    );
  }

  @Post(':id/reserve')
  @RequirePermission('open_safe')
  async reserve(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(inventoryReserveSchema, raw);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, `POST /v1/staff/inventory/pieces/${id}/reserve`, { id, ...body }, (trx) =>
      this.inventory.reserve(trx, actorOf(staff), id, body.deliveryId, meta),
    );
  }

  @Post(':id/unreserve')
  @RequirePermission('open_safe')
  async unreserve(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const id = parseId(rawId);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, `POST /v1/staff/inventory/pieces/${id}/unreserve`, { id }, (trx) =>
      this.inventory.unreserve(trx, actorOf(staff), id, meta),
    );
  }
}

/** Dual-control safe sessions (P4-3). Confirm / close check the second person's rights in the service. */
@Controller('v1/staff/safe')
@UseGuards(StaffGuard)
export class StaffSafeController {
  constructor(
    @Inject(SafeAccessService) private readonly safe: SafeAccessService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('view_dashboard_reports')
  async list(): Promise<JsonValue> {
    return { safe: await this.safe.list() };
  }

  @Post('open')
  @RequirePermission('open_safe')
  async open(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Body() raw: unknown): Promise<JsonValue> {
    const body = parseBody(safeOpenSchema, raw);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, 'POST /v1/staff/safe/open', { purpose: body.purpose, note: body.note ?? null }, (trx) =>
      this.safe.open(trx, actorOf(staff), { purpose: body.purpose, note: body.note ?? null }, meta),
    );
  }

  @Post(':id/confirm')
  @StaffAuthenticated()
  async confirm(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const id = parseId(rawId);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, `POST /v1/staff/safe/${id}/confirm`, { id }, (trx) => this.safe.confirm(trx, actorOf(staff), id, meta));
  }

  @Post(':id/close')
  @StaffAuthenticated()
  async close(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const id = parseId(rawId);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, `POST /v1/staff/safe/${id}/close`, { id }, (trx) => this.safe.close(trx, actorOf(staff), id, meta));
  }
}

/** Daily count: start (open_safe, inside a COUNT session) → confirm by another person → COMPLETED. */
@Controller('v1/staff/vault-counts')
@UseGuards(StaffGuard)
export class StaffVaultCountsController {
  constructor(
    @Inject(VaultCountService) private readonly counts: VaultCountService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('view_dashboard_reports')
  async overview(): Promise<JsonValue> {
    return { counts: await this.counts.overview() };
  }

  @Post()
  @RequirePermission('open_safe')
  async start(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Body() raw: unknown): Promise<JsonValue> {
    const body = parseBody(vaultCountStartSchema, raw);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, 'POST /v1/staff/vault-counts', requestOf(body), (trx) => this.counts.start(trx, actorOf(staff), body, meta));
  }

  @Post(':id/confirm')
  @StaffAuthenticated()
  async confirm(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const id = parseId(rawId);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, `POST /v1/staff/vault-counts/${id}/confirm`, { id }, (trx) => this.counts.confirm(trx, actorOf(staff), id, meta));
  }

  @Post(':id/cancel')
  @RequirePermission('open_safe')
  async cancel(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const id = parseId(rawId);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, `POST /v1/staff/vault-counts/${id}/cancel`, { id }, (trx) => this.counts.cancel(trx, actorOf(staff), id, meta));
  }

  @Post('reconciliation/:id/waive')
  @RequirePermission('second_approval_money_price')
  async waive(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(reconciliationWaiveSchema, raw);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, `POST /v1/staff/vault-counts/reconciliation/${id}/waive`, { id, note: body.note }, (trx) =>
      this.counts.waive(trx, actorOf(staff), id, body.note, meta),
    );
  }
}
