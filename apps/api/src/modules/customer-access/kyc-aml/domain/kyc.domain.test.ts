import { describe, expect, it } from 'vitest';
import { IllegalTransitionError } from '../../common/state-machine.js';
import {
  ibanBankCode,
  isValidCardNumber,
  isValidIranIban,
  isValidNationalId,
  maskCard,
  maskIban,
  maskNationalId,
  normaliseDigits,
} from '../../common/identifiers.js';
import { checkUpload, sniffContentType } from '../../common/uploads.js';
import { dailyWithdrawalCapToman, decideL1, kycMachine, levelAfterApproval } from './kyc.state-machine.js';

describe('KYC state machine', () => {
  it('auto-approves or escalates a fresh request; staff decide only from UNDER_REVIEW', () => {
    expect(kycMachine.next('SUBMITTED', 'autoApprove')).toBe('APPROVED');
    expect(kycMachine.next('SUBMITTED', 'escalate')).toBe('UNDER_REVIEW');
    expect(kycMachine.next('UNDER_REVIEW', 'approve')).toBe('APPROVED');
    expect(kycMachine.next('UNDER_REVIEW', 'requestCorrection')).toBe('CORRECTION_REQUESTED');
    expect(() => kycMachine.next('SUBMITTED', 'approve')).toThrow(IllegalTransitionError);
    expect(() => kycMachine.next('APPROVED', 'reject')).toThrow(IllegalTransitionError);
  });

  it('is automatic only when both identity answers match', () => {
    expect(decideL1('match', 'match')).toBe('autoApprove');
    expect(decideL1('match', 'unknown')).toBe('escalate');
    expect(decideL1('mismatch', 'match')).toBe('escalate');
  });

  it('raises the level one step at a time', () => {
    expect(levelAfterApproval('L0', 'L1')).toBe('L1');
    expect(levelAfterApproval('L1', 'L3')).toBe('L1');
    expect(levelAfterApproval('L2', 'L3')).toBe('L3');
  });

  it('reads the daily withdrawal cap from tier settings; "none" means no withdrawal', () => {
    const tiers = {
      L1: { maxOrderMg: 10000, dailyBuyToman: 200000000, dailyWithdrawalToman: null },
      L2: { maxOrderMg: 50000, dailyBuyToman: 2000000000, dailyWithdrawalToman: 500000000 },
    };
    expect(dailyWithdrawalCapToman(tiers, 'L1')).toBeNull();
    expect(dailyWithdrawalCapToman(tiers, 'L2')).toBe(500_000_000n);
    expect(dailyWithdrawalCapToman(tiers, 'L0')).toBeNull();
  });
});

describe('identifiers', () => {
  it('validates national IDs (mod 11)', () => {
    expect(isValidNationalId('0499370899')).toBe(true);
    expect(isValidNationalId('0499370898')).toBe(false);
    expect(isValidNationalId('1111111111')).toBe(false);
    expect(isValidNationalId('12345')).toBe(false);
  });

  it('validates cards (Luhn) and IBANs (mod 97)', () => {
    expect(isValidCardNumber('6037990000000006')).toBe(true);
    expect(isValidCardNumber('6037990000000007')).toBe(false);
    expect(isValidIranIban('IR760170000000000000000001')).toBe(true);
    expect(isValidIranIban('IR770170000000000000000001')).toBe(false);
    expect(ibanBankCode('IR760170000000000000000001')).toBe('017');
  });

  it('masks identifiers', () => {
    expect(maskCard('6037990000001234')).toBe('6037-99**-****-1234');
    expect(maskIban('IR760170000000000000000001')).toBe('IR76-****-****-0001');
    expect(maskNationalId('0499370899')).toBe('049-****-899');
  });

  it('normalises Persian and Arabic digits', () => {
    expect(normaliseDigits('۰۴۹۹٣٧٠899')).toBe('0499370899');
  });
});

describe('uploads', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString('base64');

  it('sniffs the real type and refuses a declared/real mismatch', () => {
    expect(sniffContentType(Buffer.from(png, 'base64'))).toBe('image/png');
    expect(checkUpload(png, 'image/png', ['image/png'])?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(checkUpload(png, 'image/jpeg', ['image/jpeg', 'image/png'])).toBeNull();
    expect(checkUpload(Buffer.from('hello world!').toString('base64'), 'image/png', ['image/png'])).toBeNull();
  });
});
