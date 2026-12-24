import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, type TwoPersonRuleChange, type TwoPersonRuleView } from '@sharghi/contracts';
import { sql } from 'kysely';
import { errorBody, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import { TWO_PERSON_SETTING, twoPersonRequired } from '../../approvals/application/two-person.js';
import { AuditService } from '../../audit/audit.service.js';
import type { HandlerResult } from '../../idempotency/idempotency.service.js';
import { StaffAuthService } from '../../identity-access/application/staff-auth.service.js';
import type { StaffPrincipal } from '../../identity-access/domain/principal.js';
import { SettingsService } from '../../settings/settings.service.js';

const OWNER_ROLE = 'GENERAL_MANAGER';

/**
 * The general manager's switch for the two-person rule (P1-15). It takes effect at once and needs no
 * second approval. Switching it off lets one session move money alone, so that direction also asks
 * for the authenticator code: a session left open or stolen is not enough.
 */
@Injectable()
export class TwoPersonRuleService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(StaffAuthService) private readonly auth: StaffAuthService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async view(staff: Pick<StaffPrincipal, 'roleCode' | 'permissions'>, db: Db = this.db): Promise<TwoPersonRuleView> {
    const [required, row] = await Promise.all([
      twoPersonRequired(db),
      db
        .selectFrom('settings as s')
        .leftJoin('staff_users as u', 'u.id', 's.created_by')
        .select(['s.effective_from', 'u.display_name'])
        .where('s.key', '=', TWO_PERSON_SETTING)
        .where('s.effective_from', '<=', sql<Date>`now()`)
        .orderBy('s.effective_from', 'desc')
        .limit(1)
        .executeTakeFirst(),
    ]);
    return {
      required,
      // the migration's own first row was changed by nobody
      changedAt: row?.display_name ? row.effective_from.toISOString() : null,
      changedByName: row?.display_name ?? null,
      canChange: this.mayChange(staff),
    };
  }

  async change(trx: Db, staff: StaffPrincipal, body: TwoPersonRuleChange, meta: RequestMeta): Promise<HandlerResult> {
    if (!this.mayChange(staff)) {
      return { status: 403, body: errorBody(ErrorCode.FORBIDDEN, 'Only the general manager may change the two-person rule') };
    }
    await sql`SELECT pg_advisory_xact_lock(hashtext(${TWO_PERSON_SETTING}))`.execute(trx);
    const current = await twoPersonRequired(trx);
    if (current === body.required) {
      return { status: 409, body: errorBody(ErrorCode.CONFLICT, `The two-person rule is already ${current ? 'on' : 'off'}`) };
    }
    if (!body.required) {
      const refused = await this.auth.checkTotp(trx, staff, body.totp ?? '', 'two_person_rule', meta);
      if (refused) return refused;
    }
    await this.settings.setTwoPersonRule(trx, { key: TWO_PERSON_SETTING, required: body.required, actorStaffId: staff.id });
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staff.id,
        action: body.required ? 'two_person_rule.on' : 'two_person_rule.off',
        entityType: 'setting',
        entityId: TWO_PERSON_SETTING,
        before: { required: current },
        after: { required: body.required },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return { status: 200, body: { twoPerson: { ...(await this.view(staff, trx)) } } };
  }

  private mayChange(staff: Pick<StaffPrincipal, 'roleCode' | 'permissions'>): boolean {
    return staff.roleCode === OWNER_ROLE && staff.permissions.has('settings_staff');
  }
}
