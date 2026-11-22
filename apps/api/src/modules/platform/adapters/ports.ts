/** Ports for outside systems — real implementations behind config later. */

export interface SmsPort {
  sendOtp(mobileE164: string, code: string): Promise<{ providerRef: string }>;
}

export interface PriceFeedPort {
  getMidTomanPerGram(instrument: 'GOLD_750' | 'EMAMI_COIN'): Promise<{
    midToman: bigint;
    source: string;
    observedAt: Date;
  }>;
}

export interface IdentityInquiryPort {
  matchMobileNationalId(mobile: string, nationalId: string): Promise<'match' | 'mismatch' | 'unknown'>;
}

export interface ObjectStoragePort {
  putObject(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  signedGetUrl(key: string, ttlSeconds: number): Promise<string>;
}

export const SMS_PORT = Symbol('SMS_PORT');
export const PRICE_FEED_PORT = Symbol('PRICE_FEED_PORT');
export const IDENTITY_INQUIRY_PORT = Symbol('IDENTITY_INQUIRY_PORT');
export const OBJECT_STORAGE_PORT = Symbol('OBJECT_STORAGE_PORT');
