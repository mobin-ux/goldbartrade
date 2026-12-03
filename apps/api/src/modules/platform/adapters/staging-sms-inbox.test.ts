import { describe, expect, it } from 'vitest';
import { inboxMobileE164, StagingSmsInbox, stagingSmsInboxEnabled } from './staging-sms-inbox.js';

describe('staging SMS inbox', () => {
  it('keeps codes newest first, per number, and only within the retention window', async () => {
    let now = new Date('2026-12-03T00:00:00Z');
    const inbox = new StagingSmsInbox(() => now, 60_000, 10);
    await inbox.sendOtp('+989119131298', '111111');
    now = new Date(now.getTime() + 30_000);
    await inbox.sendOtp('+989121111111', '222222');
    await inbox.sendOtp('+989119131298', '333333');
    expect(inbox.list('+989119131298').map((m) => m.code)).toEqual(['333333', '111111']);
    expect(inbox.list().map((m) => m.code)).toEqual(['333333', '222222', '111111']);
    now = new Date(now.getTime() + 31_000);
    expect(inbox.list().map((m) => m.code)).toEqual(['333333', '222222']);
  });

  it('keeps at most its capacity', async () => {
    const inbox = new StagingSmsInbox(() => new Date(), 60_000, 3);
    for (const c of ['1', '2', '3', '4', '5']) await inbox.sendOtp('+989119131298', c);
    expect(inbox.list().map((m) => m.code)).toEqual(['5', '4', '3']);
  });

  it('is enabled only with DEPLOY_ENV=staging; production refuses to start with it', () => {
    expect(stagingSmsInboxEnabled({})).toBe(false);
    expect(stagingSmsInboxEnabled({ SMS_ADAPTER: 'staging-inbox', DEPLOY_ENV: 'staging' })).toBe(true);
    expect(() => stagingSmsInboxEnabled({ SMS_ADAPTER: 'staging-inbox', DEPLOY_ENV: 'production' })).toThrow(/only allowed/);
    expect(() => stagingSmsInboxEnabled({ SMS_ADAPTER: 'staging-inbox' })).toThrow(/only allowed/);
    expect(() => stagingSmsInboxEnabled({ SMS_ADAPTER: 'kavenegar' })).toThrow(/Unknown/);
  });

  it('reads Iranian mobile numbers as typed', () => {
    expect(inboxMobileE164('09119131298')).toBe('+989119131298');
    expect(inboxMobileE164('۰۹۱۱ ۹۱۳ ۱۲۹۸')).toBe('+989119131298');
    expect(inboxMobileE164('989119131298')).toBe('+989119131298');
    expect(inboxMobileE164('+989119131298')).toBe('+989119131298');
    expect(inboxMobileE164('12345')).toBeNull();
  });
});
