import { Inject, Injectable } from '@nestjs/common';
import * as OTPAuth from 'otpauth';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import { AuditService } from '../../audit/audit.service.js';
import { PasswordHasher } from '../infra/password-hasher.js';
import { encryptField, IDENTITY_SECRETS, type IdentitySecrets } from '../infra/secrets.js';
import { buildTotp } from './staff-auth.service.js';

export const MIN_STAFF_PASSWORD_LENGTH = 12;

export interface ProvisionedStaff {
  id: string;
  /** Shown once so the member can enrol an authenticator app. */
  totpSecretBase32: string;
  otpauthUri: string;
}

/**
 * BOOTSTRAP-ONLY staff creation (first manager, local seed, tests). It is deliberately NOT exposed
 * over HTTP: in production staff are added through the CREATE_STAFF approval (second approval).
 */
@Injectable()
export class StaffProvisioningService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(PasswordHasher) private readonly hasher: PasswordHasher,
    @Inject(IDENTITY_SECRETS) private readonly secrets: IdentitySecrets,
  ) {}

  async provision(
    input: { username: string; password: string; displayName: string; roleCode: string },
    trx?: Db,
  ): Promise<ProvisionedStaff> {
    if (input.password.length < MIN_STAFF_PASSWORD_LENGTH) {
      throw new Error(`Password must be at least ${MIN_STAFF_PASSWORD_LENGTH} characters`);
    }
    const db = trx ?? this.db;
    const username = input.username.trim().toLowerCase();
    const role = await db.selectFrom('roles').select('id').where('code', '=', input.roleCode).executeTakeFirst();
    if (!role) {
      throw new Error(`Unknown role ${input.roleCode}`);
    }
    const secret = new OTPAuth.Secret({ size: 20 }).base32;
    const row = await db
      .insertInto('staff_users')
      .values({
        username,
        password_hash: await this.hasher.hash(input.password),
        display_name: input.displayName,
        role_id: role.id,
        totp_secret_enc: encryptField(this.secrets.fieldKey, secret),
        totp_enabled: true,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await this.audit.append(
      {
        actorType: 'system',
        action: 'staff.provisioned',
        entityType: 'staff_user',
        entityId: row.id,
        after: { username, role: input.roleCode },
      },
      db,
    );
    return {
      id: row.id,
      totpSecretBase32: secret,
      otpauthUri: buildTotp(secret, username).toString(),
    };
  }
}
