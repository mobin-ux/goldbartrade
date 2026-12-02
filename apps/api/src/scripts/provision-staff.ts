/**
 * Operator command: create one staff user in any environment, including production. Used to create
 * the first General Manager of a new installation; later staff are created from the admin panel.
 *
 *   node dist/scripts/provision-staff.js
 *
 * Env:
 *   DATABASE_URL, FIELD_ENCRYPTION_KEY, OTP_HMAC_KEY   as for the API
 *   STAFF_USERNAME, STAFF_DISPLAY_NAME, STAFF_ROLE     who to create (role code, e.g. GENERAL_MANAGER)
 *   STAFF_ALLOW_CIDR                                   optional: add this address to the staff IP allow-list
 *   CREDENTIALS_FILE                                   where to write the password and TOTP URI
 *
 * The secrets are never printed: they go to CREDENTIALS_FILE, created with mode 0600, which must
 * not exist yet. Refuses an existing username. Every step is audited by the provisioning service.
 */
import { randomBytes } from 'node:crypto';
import { open } from 'node:fs/promises';
import { sql } from 'kysely';
import { createKysely } from '../db/kysely.js';
import { createPool } from '../db/pool.js';
import { AuditService } from '../modules/platform/audit/audit.service.js';
import { StaffProvisioningService } from '../modules/platform/identity-access/application/staff-provisioning.service.js';
import { PasswordHasher } from '../modules/platform/identity-access/infra/password-hasher.js';
import { loadIdentitySecrets } from '../modules/platform/identity-access/infra/secrets.js';

function required(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`${name} is required`);
  return v;
}

async function main(): Promise<void> {
  const username = required('STAFF_USERNAME').toLowerCase();
  const displayName = required('STAFF_DISPLAY_NAME');
  const roleCode = required('STAFF_ROLE');
  const credentialsFile = required('CREDENTIALS_FILE');
  const cidr = process.env['STAFF_ALLOW_CIDR']?.trim();

  const pool = createPool({ max: 2 });
  const db = createKysely(pool);
  try {
    if (await db.selectFrom('staff_users').select('id').where('username', '=', username).executeTakeFirst()) {
      throw new Error(`staff user "${username}" already exists`);
    }
    // Create the file first: if it cannot be written, no account exists whose secret is lost.
    const file = await open(credentialsFile, 'wx', 0o600);
    try {
      const password = randomBytes(18).toString('base64url');
      const provisioning = new StaffProvisioningService(db, new AuditService(db), new PasswordHasher(), loadIdentitySecrets());
      const staff = await provisioning.provision({ username, password, displayName, roleCode });
      if (cidr) {
        await sql`INSERT INTO staff_ip_allowlist (cidr, label)
                  SELECT ${cidr}::cidr, ${`provisioned with ${username}`}
                   WHERE NOT EXISTS (SELECT 1 FROM staff_ip_allowlist WHERE cidr = ${cidr}::cidr)`.execute(db);
      }
      await file.writeFile(
        [
          `username: ${username}`,
          `role: ${roleCode}`,
          `password: ${password}`,
          `totp (add to an authenticator app): ${staff.otpauthUri}`,
          cidr ? `staff IP allow-list: ${cidr}` : 'staff IP allow-list: unchanged',
          '',
        ].join('\n'),
      );
    } finally {
      await file.close();
    }
    console.log(`created ${roleCode} "${username}"; credentials written to ${credentialsFile}`);
  } finally {
    await db.destroy();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : 'provisioning failed');
  process.exit(1);
});
