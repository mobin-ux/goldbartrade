import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { parseCookies, serializeSessionCookie } from '../../../common/cookies.js';
import { generateOtpCode, hashOtp, otpMatches } from './domain/otp.js';
import { decryptField, encryptField, loadIdentitySecrets } from './infra/secrets.js';
import { StaffGuard } from './http/auth.guards.js';
import type { SessionService } from './application/session.service.js';
import type { StaffAuthService } from './application/staff-auth.service.js';
import { PasswordHasher } from './infra/password-hasher.js';

describe('otp', () => {
  const key = Buffer.alloc(32, 7);

  it('generates six-digit codes', () => {
    for (let i = 0; i < 200; i += 1) {
      expect(generateOtpCode()).toMatch(/^[0-9]{6}$/);
    }
  });

  it('hashes with an HMAC bound to the mobile number', () => {
    const h = hashOtp(key, '+989121234567', '123456');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(otpMatches(key, '+989121234567', '123456', h)).toBe(true);
    expect(otpMatches(key, '+989121234567', '123457', h)).toBe(false);
    expect(otpMatches(key, '+989121234568', '123456', h)).toBe(false);
    expect(otpMatches(Buffer.alloc(32, 8), '+989121234567', '123456', h)).toBe(false);
  });
});

describe('field encryption', () => {
  it('round-trips and uses a fresh IV each time', () => {
    const { fieldKey } = loadIdentitySecrets({ NODE_ENV: 'test' });
    const a = encryptField(fieldKey, 'JBSWY3DPEHPK3PXP');
    const b = encryptField(fieldKey, 'JBSWY3DPEHPK3PXP');
    expect(a).not.toBe(b);
    expect(decryptField(fieldKey, a)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('detects tampering', () => {
    const { fieldKey } = loadIdentitySecrets({ NODE_ENV: 'test' });
    const enc = encryptField(fieldKey, 'secret');
    const parts = enc.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => decryptField(fieldKey, parts.join('.'))).toThrow();
  });

  it('requires real keys in production', () => {
    expect(() => loadIdentitySecrets({ NODE_ENV: 'production' })).toThrow(/required in production/);
    expect(() => loadIdentitySecrets({ NODE_ENV: 'production', FIELD_ENCRYPTION_KEY: 'zz', OTP_HMAC_KEY: 'zz' })).toThrow();
  });
});

describe('cookies', () => {
  it('emits HttpOnly, Secure, SameSite=Strict session cookies', () => {
    const c = serializeSessionCookie('sg_staff_session', 'tok', { maxAgeSeconds: 60 });
    expect(c).toContain('HttpOnly');
    expect(c).toContain('Secure');
    expect(c).toContain('SameSite=Strict');
    expect(c).toContain('Path=/');
  });

  it('parses a cookie header', () => {
    expect(parseCookies('a=1; sg_staff_session=abc%20d; b=2')).toMatchObject({ a: '1', sg_staff_session: 'abc d' });
    expect(parseCookies(undefined)).toEqual({});
  });
});

describe('password hashing', () => {
  it('uses Argon2id', { timeout: 30_000 }, async () => {
    const hasher = new PasswordHasher();
    const hash = await hasher.hash('correct horse battery staple');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await hasher.verify(hash, 'correct horse battery staple')).toBe(true);
    expect(await hasher.verify(hash, 'wrong')).toBe(false);
    expect(await hasher.verify('not-a-hash', 'x')).toBe(false);
  });
});

describe('StaffGuard deny-by-default', () => {
  it('refuses a handler that declares no access policy', async () => {
    const guard = new StaffGuard(new Reflector(), {} as SessionService, {} as StaffAuthService);
    class Unprotected {
      handler(): void {}
    }
    const ctx = {
      getHandler: () => Unprotected.prototype.handler,
      getClass: () => Unprotected,
      switchToHttp: () => ({ getRequest: () => ({ method: 'GET', headers: {} }) }),
    };
    await expect(guard.canActivate(ctx as never)).rejects.toMatchObject({ status: 403 });
  });
});
