import type {
  IdentityInquiryPort,
  ObjectStoragePort,
  PriceFeedPort,
  SmsPort,
} from './ports.js';

export class FakeSmsAdapter implements SmsPort {
  readonly sent: Array<{ mobileE164: string; code: string }> = [];

  async sendOtp(mobileE164: string, code: string): Promise<{ providerRef: string }> {
    this.sent.push({ mobileE164, code });
    return { providerRef: `fake-sms-${this.sent.length}` };
  }
}

export class FakePriceFeedAdapter implements PriceFeedPort {
  async getMidTomanPerGram(instrument: 'GOLD_750' | 'EMAMI_COIN'): Promise<{
    midToman: bigint;
    source: string;
    observedAt: Date;
  }> {
    const midToman = instrument === 'GOLD_750' ? 24_700_000n : 85_000_000n;
    return { midToman, source: 'fake-primary', observedAt: new Date() };
  }
}

export class FakeIdentityInquiryAdapter implements IdentityInquiryPort {
  async matchMobileNationalId(
    _mobile: string,
    nationalId: string,
  ): Promise<'match' | 'mismatch' | 'unknown'> {
    return nationalId.endsWith('0') ? 'mismatch' : 'match';
  }
}

export class FakeObjectStorageAdapter implements ObjectStoragePort {
  readonly objects = new Map<string, { bytes: Uint8Array; contentType: string }>();

  async putObject(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    this.objects.set(key, { bytes, contentType });
  }

  async signedGetUrl(key: string, _ttlSeconds: number): Promise<string> {
    if (!this.objects.has(key)) {
      throw new Error(`Object not found: ${key}`);
    }
    return `https://storage.local/fake/${encodeURIComponent(key)}?sig=fake`;
  }
}
