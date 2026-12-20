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

export type InquiryOutcome = 'match' | 'mismatch' | 'unknown';

export interface IdentityInquiryPort {
  matchMobileNationalId(mobile: string, nationalId: string): Promise<InquiryOutcome>;
  /** Civil-registry lookup: national ID + birth date (as entered, `yyyy/mm/dd` Jalali or ISO). */
  civilRegistry(
    nationalId: string,
    birthDate: string,
  ): Promise<{ result: 'match'; firstName: string; lastName: string } | { result: 'mismatch' | 'unknown' }>;
}

/** Ownership inquiry for a card or IBAN: does the account belong to this national ID? */
export interface CardIbanInquiryPort {
  inquire(input: { kind: 'CARD' | 'IBAN'; number: string; nationalId: string }): Promise<{
    result: InquiryOutcome;
    holderName: string | null;
    /** Three-digit bank code (IBAN digits 5–7) when the provider reports it. */
    bankCode: string | null;
  }>;
}

/** A parsed bank-statement line (amounts are integer Rial, always positive; `direction` gives the sign). */
export interface StatementLine {
  trackingNumber: string;
  /** CREDIT = money into the company account, DEBIT = money out. */
  direction: 'CREDIT' | 'DEBIT';
  amountIrr: bigint;
  occurredAt: Date;
  /** Paying card (16 digits) or IBAN (`IR` + 24 digits); null when the bank does not name the payer. */
  counterpartyRef: string | null;
  companyIban: string;
}

export class StatementFormatError extends Error {
  constructor(
    readonly line: number,
    message: string,
  ) {
    super(`Statement line ${line}: ${message}`);
    this.name = 'StatementFormatError';
  }
}

/** Parses a bank-statement export. Pure: no network, so it may run anywhere. */
export interface BankStatementImportPort {
  parse(content: string): StatementLine[];
}

/**
 * Private files (KYC documents, deposit receipts, generated reports). Keys are relative paths of
 * letters, digits, `-`, `_`, `.` and `/`. Files are read back through the API (authorised and
 * audited there), never handed out as public links.
 */
export interface ObjectStoragePort {
  putObject(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** The stored bytes, or null when no object has that key. */
  getObject(key: string): Promise<Uint8Array | null>;
}

/** A storage key: no leading slash, no `..`, no backslash, nothing outside the safe set. */
export function isSafeObjectKey(key: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._/-]{0,511}$/.test(key) && !key.split('/').some((part) => part === '' || part === '.' || part === '..');
}

/** A trade about to settle, as sent to the supervisory system (ids and figures only, no PII). */
export interface SupervisoryTradeReport {
  orderId: string;
  customerId: string;
  instrument: 'GOLD_750' | 'EMAMI_COIN';
  side: 'BUY' | 'SELL';
  quantity: bigint;
  totalIrr: bigint;
}

/** Supervisory (regulator) check before settlement (P3-8). `UNKNOWN` = could not confirm the trade. */
export interface SupervisoryPort {
  checkTrade(report: SupervisoryTradeReport): Promise<'OK' | 'UNKNOWN'>;
}

export const SMS_PORT = Symbol('SMS_PORT');
/** Customer sign-in and sign-up codes; the same instance as SMS_PORT unless LOGIN_SMS_ADAPTER is set. */
export const LOGIN_SMS_PORT = Symbol('LOGIN_SMS_PORT');
export const SUPERVISORY_PORT = Symbol('SUPERVISORY_PORT');
export const PRICE_FEED_PORT = Symbol('PRICE_FEED_PORT');
export const IDENTITY_INQUIRY_PORT = Symbol('IDENTITY_INQUIRY_PORT');
export const OBJECT_STORAGE_PORT = Symbol('OBJECT_STORAGE_PORT');
export const CARD_IBAN_INQUIRY_PORT = Symbol('CARD_IBAN_INQUIRY_PORT');
export const BANK_STATEMENT_IMPORT_PORT = Symbol('BANK_STATEMENT_IMPORT_PORT');
