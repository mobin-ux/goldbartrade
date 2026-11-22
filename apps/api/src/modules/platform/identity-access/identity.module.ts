import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { CustomerAuthService } from './application/customer-auth.service.js';
import { SessionService } from './application/session.service.js';
import { StaffAuthService } from './application/staff-auth.service.js';
import { StaffProvisioningService } from './application/staff-provisioning.service.js';
import { PasswordHasher } from './infra/password-hasher.js';
import { IDENTITY_SECRETS, loadIdentitySecrets } from './infra/secrets.js';
import { CustomerGuard, StaffGuard } from './http/auth.guards.js';
import { CustomerAuthController } from './http/customer-auth.controller.js';
import { StaffAuthController } from './http/staff-auth.controller.js';

@Module({
  imports: [AuditModule, SettingsModule, IdempotencyModule],
  controllers: [CustomerAuthController, StaffAuthController],
  providers: [
    { provide: IDENTITY_SECRETS, useFactory: () => loadIdentitySecrets() },
    PasswordHasher,
    SessionService,
    CustomerAuthService,
    StaffAuthService,
    StaffProvisioningService,
    StaffGuard,
    CustomerGuard,
  ],
  exports: [
    IDENTITY_SECRETS,
    PasswordHasher,
    SessionService,
    CustomerAuthService,
    StaffAuthService,
    StaffProvisioningService,
    StaffGuard,
    CustomerGuard,
  ],
})
export class IdentityModule {}
