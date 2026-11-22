import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

export const IDENTITY_SECRETS = Symbol('IDENTITY_SECRETS');

export interface IdentitySecrets {
  /** AES-256 key for field-level encryption (TOTP secrets, later national ID / IBAN). */
  fieldKey: Buffer;
  /** HMAC key for OTP hashes. */
  otpKey: Buffer;
}

function keyFromEnv(env: NodeJS.ProcessEnv, name: string, devLabel: string): Buffer {
  const hex = env[name];
  if (hex) {
    if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
      throw new Error(`${name} must be 64 hex characters (32 bytes)`);
    }
    return Buffer.from(hex, 'hex');
  }
  if (env['NODE_ENV'] === 'production') {
    throw new Error(`${name} is required in production`);
  }
  // Deterministic development-only key. Never used when NODE_ENV=production.
  return createHash('sha256').update(`sharghi-dev-only:${devLabel}`).digest();
}

export function loadIdentitySecrets(env: NodeJS.ProcessEnv = process.env): IdentitySecrets {
  return {
    fieldKey: keyFromEnv(env, 'FIELD_ENCRYPTION_KEY', 'field'),
    otpKey: keyFromEnv(env, 'OTP_HMAC_KEY', 'otp'),
  };
}

/** AES-256-GCM envelope: `v1.<iv>.<tag>.<ciphertext>` (base64url). */
export function encryptField(key: Buffer, plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), ct.toString('base64url')].join('.');
}

export function decryptField(key: Buffer, payload: string): string {
  const [version, iv, tag, ct] = payload.split('.');
  if (version !== 'v1' || !iv || !tag || !ct) {
    throw new Error('Unsupported encrypted field format');
  }
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
}
