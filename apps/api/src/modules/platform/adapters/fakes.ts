import {
  StatementFormatError,
  type BankStatementImportPort,
  type CardIbanInquiryPort,
  type IdentityInquiryPort,
  type InquiryOutcome,
  type ObjectStoragePort,
  type PriceFeedPort,
  type SmsPort,
  type StatementLine,
  type SupervisoryPort,
  type SupervisoryTradeReport,
} from './ports.js';

export class FakeSmsAdapter implements SmsPort {
  readonly sent: Array<{ mobileE164: string; code: string }> = [];

  async sendOtp(mobileE164: string, code: string): Promise<{ providerRef: string }> {
    this.sent.push({ mobileE164, code });
    return { providerRef: `fake-sms-${this.sent.length}` };
  }
}

/** Never settles: simulates a provider that accepted the connection and then went silent. */
const forever = <T>(): Promise<T> => new Promise<T>(() => undefined);

/** Fixed mids. Tests may set `hang` to simulate a feed that never answers (timeout path). */
export class FakePriceFeedAdapter implements PriceFeedPort {
  hang = false;
  /** Test hook: a mid to return instead of the fixed sample one. */
  readonly midOverride: Partial<Record<'GOLD_750' | 'EMAMI_COIN', bigint>> = {};

  async getMidTomanPerGram(instrument: 'GOLD_750' | 'EMAMI_COIN'): Promise<{
    midToman: bigint;
    source: string;
    observedAt: Date;
  }> {
    if (this.hang) return forever();
    const midToman = this.midOverride[instrument] ?? (instrument === 'GOLD_750' ? 24_700_000n : 85_000_000n);
    return { midToman, source: 'fake-primary', observedAt: new Date() };
  }
}

/**
 * Deterministic identity fake: a national ID ending in `0` is a mismatch, ending in `9` is an
 * UNKNOWN outcome (provider timeout); anything else matches.
 */
export class FakeIdentityInquiryAdapter implements IdentityInquiryPort {
  async matchMobileNationalId(_mobile: string, nationalId: string): Promise<InquiryOutcome> {
    if (nationalId.endsWith('0')) return 'mismatch';
    if (nationalId.endsWith('9')) return 'unknown';
    return 'match';
  }

  async civilRegistry(
    nationalId: string,
    _birthDate: string,
  ): Promise<{ result: 'match'; firstName: string; lastName: string } | { result: 'mismatch' | 'unknown' }> {
    const outcome = await this.matchMobileNationalId('', nationalId);
    if (outcome !== 'match') return { result: outcome };
    return { result: 'match', firstName: 'کاربر', lastName: 'آزمایشی' };
  }
}

/**
 * Card / IBAN ownership fake. Defaults to `match`; tests configure individual numbers (or the
 * default) to `mismatch` / `unknown`, or make the next call throw to simulate a timeout.
 */
export class FakeCardIbanInquiryAdapter implements CardIbanInquiryPort {
  defaultOutcome: InquiryOutcome = 'match';
  readonly outcomes = new Map<string, InquiryOutcome>();
  readonly calls: Array<{ kind: 'CARD' | 'IBAN'; number: string }> = [];
  failNext: Error | null = null;

  setOutcome(number: string, outcome: InquiryOutcome): void {
    this.outcomes.set(number, outcome);
  }

  reset(): void {
    this.defaultOutcome = 'match';
    this.outcomes.clear();
    this.calls.length = 0;
    this.failNext = null;
  }

  async inquire(input: { kind: 'CARD' | 'IBAN'; number: string; nationalId: string }): Promise<{
    result: InquiryOutcome;
    holderName: string | null;
    bankCode: string | null;
  }> {
    this.calls.push({ kind: input.kind, number: input.number });
    if (this.failNext) {
      const err = this.failNext;
      this.failNext = null;
      throw err;
    }
    const result = this.outcomes.get(input.number) ?? this.defaultOutcome;
    return {
      result,
      holderName: result === 'match' ? 'کاربر آزمایشی' : result === 'mismatch' ? 'شخص دیگر' : null,
      bankCode: input.kind === 'IBAN' ? input.number.slice(4, 7) : null,
    };
  }
}

export const STATEMENT_CSV_HEADER = 'tracking_number,amount_irr,occurred_at,counterparty_ref,company_iban';
/** v2 (P5-20): both directions, for statements of either company account. */
export const STATEMENT_CSV_HEADER_V2 = 'tracking_number,direction,amount_irr,occurred_at,counterparty_ref,company_iban';

const TRACKING_RE = /^[A-Za-z0-9-]{4,64}$/;
const AMOUNT_RE = /^[1-9][0-9]{0,17}$/;
const CARD_RE = /^[0-9]{16}$/;
const IBAN_RE = /^IR[0-9]{24}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Parser for the locked fixture formats, UTF-8, no quoting, until the bank's real export format is
 * known; tests can inject a failure.
 * - v1 (OPEN_QUESTIONS P2-4): `tracking_number,amount_irr,occurred_at,counterparty_ref,company_iban`,
 *   credit lines only.
 * - v2 (P5-20): the same with `direction` (CREDIT | DEBIT) after the tracking number.
 */
export class FakeBankStatementImportAdapter implements BankStatementImportPort {
  failNext: Error | null = null;

  parse(content: string): StatementLine[] {
    if (this.failNext) {
      const err = this.failNext;
      this.failNext = null;
      throw err;
    }
    const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);
    const header = lines[0]?.trim();
    if (header !== STATEMENT_CSV_HEADER && header !== STATEMENT_CSV_HEADER_V2) {
      throw new StatementFormatError(1, `header must be "${STATEMENT_CSV_HEADER}" or "${STATEMENT_CSV_HEADER_V2}"`);
    }
    const v2 = header === STATEMENT_CSV_HEADER_V2;
    const width = v2 ? 6 : 5;
    const out: StatementLine[] = [];
    for (let i = 1; i < lines.length; i += 1) {
      const raw = lines[i]!.trim();
      if (raw === '') continue;
      const lineNo = i + 1;
      if (raw.includes('"')) {
        throw new StatementFormatError(lineNo, 'quoted fields are not supported');
      }
      const cols = raw.split(',').map((c) => c.trim());
      if (cols.length !== width) {
        throw new StatementFormatError(lineNo, `expected ${width} columns, got ${cols.length}`);
      }
      const direction = v2 ? cols.splice(1, 1)[0]! : 'CREDIT';
      const [trackingNumber, amount, occurredAt, counterpartyRef, companyIban] = cols as [string, string, string, string, string];
      if (!TRACKING_RE.test(trackingNumber)) throw new StatementFormatError(lineNo, 'invalid tracking_number');
      if (direction !== 'CREDIT' && direction !== 'DEBIT') throw new StatementFormatError(lineNo, 'direction must be CREDIT or DEBIT');
      if (!AMOUNT_RE.test(amount)) throw new StatementFormatError(lineNo, 'amount_irr must be a positive integer');
      if (!ISO_RE.test(occurredAt) || Number.isNaN(Date.parse(occurredAt))) {
        throw new StatementFormatError(lineNo, 'occurred_at must be ISO-8601 with a zone');
      }
      if (!CARD_RE.test(counterpartyRef) && !IBAN_RE.test(counterpartyRef)) {
        throw new StatementFormatError(lineNo, 'counterparty_ref must be a 16-digit card or an IR IBAN');
      }
      if (!IBAN_RE.test(companyIban)) throw new StatementFormatError(lineNo, 'invalid company_iban');
      out.push({
        trackingNumber,
        direction,
        amountIrr: BigInt(amount),
        occurredAt: new Date(occurredAt),
        counterpartyRef,
        companyIban,
      });
    }
    return out;
  }
}

/**
 * Supervisory fake (P3-8): answers `outcome` (default OK). Tests may switch it to UNKNOWN or make
 * it hang to exercise the timeout path.
 */
export class FakeSupervisoryAdapter implements SupervisoryPort {
  outcome: 'OK' | 'UNKNOWN' = 'OK';
  hang = false;
  readonly calls: SupervisoryTradeReport[] = [];

  reset(): void {
    this.outcome = 'OK';
    this.hang = false;
    this.calls.length = 0;
  }

  async checkTrade(report: SupervisoryTradeReport): Promise<'OK' | 'UNKNOWN'> {
    this.calls.push(report);
    if (this.hang) return forever();
    return this.outcome;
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
