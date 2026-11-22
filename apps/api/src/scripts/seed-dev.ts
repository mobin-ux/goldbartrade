/**
 * LOCAL DEVELOPMENT ONLY: creates a General Manager and allow-lists loopback so you can sign in to
 * the admin panel. Refuses to run with NODE_ENV=production.
 *
 *   pnpm --filter @sharghi/api db:seed-dev
 *
 * Env: DATABASE_URL, SEED_ADMIN_USERNAME (default "admin"), SEED_ADMIN_PASSWORD (default: random,
 * printed once). The TOTP secret is printed once as an otpauth:// URI for your authenticator app.
 */
import { randomBytes } from 'node:crypto';
import { sql } from 'kysely';
import { createKysely } from '../db/kysely.js';
import { createPool } from '../db/pool.js';
import { AuditService } from '../modules/platform/audit/audit.service.js';
import { StaffProvisioningService } from '../modules/platform/identity-access/application/staff-provisioning.service.js';
import { PasswordHasher } from '../modules/platform/identity-access/infra/password-hasher.js';
import { loadIdentitySecrets } from '../modules/platform/identity-access/infra/secrets.js';

async function main(): Promise<void> {
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('seed-dev refuses to run with NODE_ENV=production');
  }
  const pool = createPool({ max: 2 });
  const db = createKysely(pool);
  try {
    const username = (process.env['SEED_ADMIN_USERNAME'] ?? 'admin').toLowerCase();
    const existing = await db.selectFrom('staff_users').select('id').where('username', '=', username).executeTakeFirst();
    if (existing) {
      console.log(`staff user "${username}" already exists; nothing to do`);
    } else {
      const password = process.env['SEED_ADMIN_PASSWORD'] ?? randomBytes(18).toString('base64url');
      const provisioning = new StaffProvisioningService(
        db,
        new AuditService(db),
        new PasswordHasher(),
        loadIdentitySecrets(),
      );
      const staff = await provisioning.provision({
        username,
        password,
        displayName: 'Dev General Manager',
        roleCode: 'GENERAL_MANAGER',
      });
      console.log(`created General Manager "${username}"`);
      if (!process.env['SEED_ADMIN_PASSWORD']) {
        console.log(`password: ${password}`);
      }
      console.log(`TOTP (add to your authenticator app): ${staff.otpauthUri}`);
    }
    for (const [cidr, label] of [
      ['127.0.0.1/32', 'dev loopback v4'],
      ['::1/128', 'dev loopback v6'],
    ] as const) {
      await sql`INSERT INTO staff_ip_allowlist (cidr, label)
                SELECT ${cidr}::cidr, ${label}
                 WHERE NOT EXISTS (SELECT 1 FROM staff_ip_allowlist WHERE cidr = ${cidr}::cidr)`.execute(db);
    }
    console.log('loopback addresses are on the staff IP allow-list');
  } finally {
    await db.destroy();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
