import { describe, expect, it } from 'vitest';
import { FakePriceFeedAdapter, FakeSmsAdapter } from './fakes.js';

describe('fake adapters', () => {
  it('records SMS OTP sends', async () => {
    const sms = new FakeSmsAdapter();
    const res = await sms.sendOtp('+989121234567', '123456');
    expect(res.providerRef).toMatch(/^fake-sms-/);
    expect(sms.sent).toHaveLength(1);
  });

  it('returns deterministic fake mids', async () => {
    const feed = new FakePriceFeedAdapter();
    const gold = await feed.getMidTomanPerGram('GOLD_750');
    expect(gold.midToman).toBe(24_700_000n);
  });
});
