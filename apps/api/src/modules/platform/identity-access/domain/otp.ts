import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

/** Six-digit one-time code from a CSPRNG. */
export function generateOtpCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

/**
 * Codes are stored as HMAC-SHA256(server key, mobile ":" code) so a database leak alone cannot be
 * brute-forced offline (the code space is only 10^6).
 */
export function hashOtp(key: Buffer, mobileE164: string, code: string): string {
  return createHmac('sha256', key).update(`${mobileE164}:${code}`).digest('hex');
}

export function otpMatches(key: Buffer, mobileE164: string, code: string, storedHash: string): boolean {
  const expected = Buffer.from(hashOtp(key, mobileE164, code), 'hex');
  const actual = Buffer.from(storedHash, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
