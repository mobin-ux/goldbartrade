import { z } from 'zod';

export const ErrorCode = {
  INTERNAL: 'INTERNAL',
  VALIDATION: 'VALIDATION',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  IDEMPOTENCY_KEY_REUSE: 'IDEMPOTENCY_KEY_REUSE',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  IDEMPOTENCY_KEY_REQUIRED: 'IDEMPOTENCY_KEY_REQUIRED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  IP_NOT_ALLOWED: 'IP_NOT_ALLOWED',
  MFA_NOT_ENROLLED: 'MFA_NOT_ENROLLED',
  OTP_INVALID: 'OTP_INVALID',
  OTP_EXPIRED: 'OTP_EXPIRED',
  OTP_ATTEMPTS_EXCEEDED: 'OTP_ATTEMPTS_EXCEEDED',
  RATE_LIMITED: 'RATE_LIMITED',
  MAKER_CHECKER_VIOLATION: 'MAKER_CHECKER_VIOLATION',
  APPROVAL_NOT_PENDING: 'APPROVAL_NOT_PENDING',
  APPROVAL_TYPE_UNSUPPORTED: 'APPROVAL_TYPE_UNSUPPORTED',
  // Phase 2 — onboarding and wallet
  ILLEGAL_STATE: 'ILLEGAL_STATE',
  AMOUNT_BELOW_MINIMUM: 'AMOUNT_BELOW_MINIMUM',
  INSUFFICIENT_FUNDS: 'INSUFFICIENT_FUNDS',
  LIMIT_EXCEEDED: 'LIMIT_EXCEEDED',
  KYC_LEVEL_REQUIRED: 'KYC_LEVEL_REQUIRED',
  CUSTOMER_RESTRICTED: 'CUSTOMER_RESTRICTED',
  NATIONAL_ID_INVALID: 'NATIONAL_ID_INVALID',
  NATIONAL_ID_IN_USE: 'NATIONAL_ID_IN_USE',
  CARD_NUMBER_INVALID: 'CARD_NUMBER_INVALID',
  IBAN_INVALID: 'IBAN_INVALID',
  BANK_INSTRUMENT_DUPLICATE: 'BANK_INSTRUMENT_DUPLICATE',
  BANK_INSTRUMENT_NOT_VERIFIED: 'BANK_INSTRUMENT_NOT_VERIFIED',
  BANK_INSTRUMENT_IN_USE: 'BANK_INSTRUMENT_IN_USE',
  DUPLICATE_TRACKING_NUMBER: 'DUPLICATE_TRACKING_NUMBER',
  CHECKS_NOT_PASSED: 'CHECKS_NOT_PASSED',
  STATEMENT_INVALID: 'STATEMENT_INVALID',
  UPLOAD_REJECTED: 'UPLOAD_REJECTED',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded', 'down']),
  service: z.string(),
  version: z.string(),
  time: z.string().datetime(),
  checks: z
    .object({
      database: z.enum(['up', 'down', 'skipped']).optional(),
      cache: z.enum(['up', 'down', 'skipped']).optional(),
    })
    .optional(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const apiErrorSchema = z.object({
  code: z.enum(ErrorCode),
  message: z.string(),
  details: z.unknown().optional(),
});

export type ApiError = z.infer<typeof apiErrorSchema>;

// ---------------------------------------------------------------------------
// Platform: auth, approvals (Phase 1)
// ---------------------------------------------------------------------------

/** UUIDv7 as required for every `Idempotency-Key` header. */
export const idempotencyKeySchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i, 'must be a UUIDv7');

/**
 * New UUIDv7 for an `Idempotency-Key` (RFC 9562: 48-bit ms timestamp, version 7, variant 10).
 * Uses the platform CSPRNG (`crypto.getRandomValues`, available in browsers and Node).
 */
export function newIdempotencyKey(nowMs: number = Date.now()): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  let ts = BigInt(nowMs);
  for (let i = 5; i >= 0; i -= 1) {
    bytes[i] = Number(ts & 0xffn);
    ts >>= 8n;
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const mobileE164Schema = z.string().regex(/^\+[1-9][0-9]{7,14}$/, 'must be E.164');

export const otpRequestSchema = z.object({
  mobile: mobileE164Schema,
  deviceId: z.string().min(8).max(128).optional(),
});
export type OtpRequest = z.infer<typeof otpRequestSchema>;

export const otpVerifySchema = z.object({
  mobile: mobileE164Schema,
  code: z.string().regex(/^[0-9]{6}$/),
  deviceId: z.string().min(8).max(128).optional(),
});
export type OtpVerify = z.infer<typeof otpVerifySchema>;

export const staffLoginSchema = z.object({
  username: z.string().min(3).max(64),
  password: z.string().min(1).max(256),
  totp: z.string().regex(/^[0-9]{6}$/),
});
export type StaffLogin = z.infer<typeof staffLoginSchema>;

export const APPROVAL_TYPES = [
  'UPDATE_SPREAD_FEE',
  'SET_MANUAL_PRICE',
  'CREATE_STAFF',
  'CHANGE_STAFF_ROLE',
  'UPDATE_SETTING_MONEY',
  'REVERSE_JOURNAL',
  // registered now, handlers land in Phase 2
  'DEPOSIT_SECOND_APPROVAL',
  'WITHDRAWAL_SECOND_APPROVAL',
] as const;
export type ApprovalType = (typeof APPROVAL_TYPES)[number];

export const approvalSubmitSchema = z.object({
  type: z.enum(APPROVAL_TYPES),
  payload: z.record(z.string(), z.unknown()),
});
export type ApprovalSubmit = z.infer<typeof approvalSubmitSchema>;

export const approvalRejectSchema = z.object({
  reason: z.string().min(1).max(500),
});
export type ApprovalReject = z.infer<typeof approvalRejectSchema>;

export const updateSettingMoneyPayloadSchema = z.object({
  key: z.string().min(1).max(128),
  value: z.unknown(),
  effectiveFrom: z.string().datetime().optional(),
});
export type UpdateSettingMoneyPayload = z.infer<typeof updateSettingMoneyPayloadSchema>;

// ---------------------------------------------------------------------------
// Phase 2: onboarding, KYC, bank instruments, wallet, deposits, withdrawals, notifications
// Amounts cross the wire as decimal strings of integers (never JSON numbers).
// ---------------------------------------------------------------------------

/** Integer Toman entered by the customer, e.g. "1500000". */
export const tomanAmountSchema = z.string().regex(/^[1-9][0-9]{0,15}$/, 'must be a positive integer Toman amount');
/** Integer amount as a decimal string (Rial or Toman) in responses. */
export const integerStringSchema = z.string().regex(/^-?[0-9]+$/);
export const uuidSchema = z.string().uuid();
export const trackingNumberSchema = z.string().regex(/^[A-Za-z0-9-]{4,64}$/, 'invalid tracking number');
export const nationalIdSchema = z.string().regex(/^[0-9]{10}$/, 'must be 10 digits');
/** Birth date as entered: Jalali (13xx/14xx) or Gregorian, `yyyy/mm/dd` or `yyyy-mm-dd`. */
export const birthDateSchema = z
  .string()
  .regex(/^(1[34][0-9]{2}|19[0-9]{2}|20[0-9]{2})[-/](0[1-9]|1[0-2])[-/](0[1-9]|[12][0-9]|3[01])$/, 'invalid date');
export const cardNumberSchema = z.string().regex(/^[0-9]{16}$/, 'must be 16 digits');
export const ibanSchema = z.string().regex(/^IR[0-9]{24}$/, 'must be IR followed by 24 digits');

export const KYC_LEVELS = ['L0', 'L1', 'L2', 'L3'] as const;
export type KycLevelCode = (typeof KYC_LEVELS)[number];
export const KYC_REQUEST_STATES = ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'CORRECTION_REQUESTED'] as const;
export const KYC_DOCUMENT_KINDS = ['NATIONAL_ID_CARD', 'SELFIE_VIDEO'] as const;

export const kycL1SubmitSchema = z.object({
  nationalId: nationalIdSchema,
  birthDate: birthDateSchema,
});
export type KycL1Submit = z.infer<typeof kycL1SubmitSchema>;

export const kycDocumentUploadSchema = z.object({
  kind: z.enum(KYC_DOCUMENT_KINDS),
  contentType: z.enum(['image/jpeg', 'image/png', 'video/mp4', 'video/webm']),
  /** Base64 payload; the server sniffs the real type and caps the size. */
  dataBase64: z.string().min(16).max(950_000),
});
export type KycDocumentUpload = z.infer<typeof kycDocumentUploadSchema>;

export const tierLimitSchema = z.object({
  maxOrderMg: integerStringSchema.nullable(),
  dailyBuyToman: integerStringSchema.nullable(),
  dailyWithdrawalToman: integerStringSchema.nullable(),
});

export const kycRequestViewSchema = z.object({
  id: uuidSchema,
  level: z.enum(['L1', 'L2', 'L3']),
  state: z.enum(KYC_REQUEST_STATES),
  checkResult: z.enum(['match', 'mismatch', 'unknown']).nullable(),
  reason: z.string().nullable(),
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
});
export type KycRequestView = z.infer<typeof kycRequestViewSchema>;

export const kycStatusSchema = z.object({
  level: z.enum(KYC_LEVELS),
  /** Tier definitions and limits come from admin settings (OPEN_QUESTIONS #1). */
  tiers: z.record(z.string(), tierLimitSchema),
  requests: z.array(kycRequestViewSchema),
});
export type KycStatus = z.infer<typeof kycStatusSchema>;

export const profileSchema = z.object({
  customerId: uuidSchema,
  mobileMasked: z.string(),
  level: z.enum(KYC_LEVELS),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  nationalIdMasked: z.string().nullable(),
  status: z.enum(['ACTIVE', 'RESTRICTED', 'BLOCKED']),
});
export type Profile = z.infer<typeof profileSchema>;

export const BANK_INSTRUMENT_KINDS = ['CARD', 'IBAN'] as const;
export const BANK_INSTRUMENT_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED', 'UNKNOWN', 'DELETED'] as const;

export const bankInstrumentAddSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('CARD'), number: cardNumberSchema }),
  z.object({ kind: z.literal('IBAN'), number: ibanSchema }),
]);
export type BankInstrumentAdd = z.infer<typeof bankInstrumentAddSchema>;

export const bankInstrumentViewSchema = z.object({
  id: uuidSchema,
  kind: z.enum(BANK_INSTRUMENT_KINDS),
  masked: z.string(),
  bankCode: z.string().nullable(),
  holderName: z.string().nullable(),
  status: z.enum(BANK_INSTRUMENT_STATUSES),
  createdAt: z.string(),
});
export type BankInstrumentView = z.infer<typeof bankInstrumentViewSchema>;

export const walletSchema = z.object({
  irr: z.object({
    available: integerStringSchema,
    reservedWithdrawal: integerStringSchema,
    reservedOrder: integerStringSchema,
    /** Submitted deposits not yet approved. Never part of `available`. */
    pendingDeposits: integerStringSchema,
  }),
  goldMg: z.object({ available: integerStringSchema, reserved: integerStringSchema }),
  coins: z.object({ available: integerStringSchema, reserved: integerStringSchema }),
});
export type Wallet = z.infer<typeof walletSchema>;

export const DEPOSIT_STATES = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'AWAITING_STATEMENT',
  'FIRST_APPROVED',
  'APPROVED',
  'REJECTED',
] as const;
export type DepositStateCode = (typeof DEPOSIT_STATES)[number];
export const DEPOSIT_REJECT_REASONS = [
  'CARD_OWNER_MISMATCH',
  'NOT_IN_STATEMENT',
  'DUPLICATE_TRACKING',
  'AMOUNT_MISMATCH',
  'UNREADABLE_IMAGE',
] as const;
export type DepositRejectReasonCode = (typeof DEPOSIT_REJECT_REASONS)[number];

export const receivingAccountSchema = z.object({
  id: uuidSchema,
  bankCode: z.string(),
  bankNameFa: z.string(),
  cardNumber: z.string(),
  iban: z.string(),
  holderName: z.string(),
});
export const depositInfoSchema = z.object({
  minToman: integerStringSchema,
  accounts: z.array(receivingAccountSchema),
});
export type DepositInfo = z.infer<typeof depositInfoSchema>;

export const depositSubmitSchema = z.object({
  amountToman: tomanAmountSchema,
  sourceCardId: uuidSchema,
  receivingAccountId: uuidSchema,
  trackingNumber: trackingNumberSchema,
  paidAt: z.string().datetime({ offset: true }),
  receipt: z
    .object({ contentType: z.enum(['image/jpeg', 'image/png']), dataBase64: z.string().min(16).max(950_000) })
    .optional(),
});
export type DepositSubmit = z.infer<typeof depositSubmitSchema>;

export const depositViewSchema = z.object({
  id: uuidSchema,
  amountIrr: integerStringSchema,
  amountToman: integerStringSchema,
  state: z.enum(DEPOSIT_STATES),
  trackingNumber: z.string(),
  bankCode: z.string(),
  paidAt: z.string(),
  sourceCardMasked: z.string().nullable(),
  cardCheck: z.enum(['PENDING', 'PASS', 'FAIL', 'UNKNOWN']),
  statementCheck: z.enum(['PENDING', 'MATCHED', 'AMOUNT_MISMATCH']),
  rejectReason: z.enum(DEPOSIT_REJECT_REASONS).nullable(),
  refundToMasked: z.string().nullable(),
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
});
export type DepositView = z.infer<typeof depositViewSchema>;

export const depositRejectSchema = z.object({
  reason: z.enum(DEPOSIT_REJECT_REASONS),
  note: z.string().max(500).optional(),
});
export type DepositReject = z.infer<typeof depositRejectSchema>;

export const statementImportSchema = z.object({
  csv: z.string().min(1).max(500_000),
});
export type StatementImport = z.infer<typeof statementImportSchema>;

export const WITHDRAWAL_STATES = [
  'REQUESTED',
  'ON_HOLD',
  'READY',
  'SECOND_APPROVAL',
  'PAID',
  'RETURNED',
  'CANCELLED',
] as const;
export type WithdrawalStateCode = (typeof WITHDRAWAL_STATES)[number];

export const withdrawOtpRequestSchema = z.object({
  amountToman: tomanAmountSchema,
  ibanId: uuidSchema,
});
export type WithdrawOtpRequest = z.infer<typeof withdrawOtpRequestSchema>;

export const withdrawRequestSchema = z.object({
  amountToman: tomanAmountSchema,
  ibanId: uuidSchema,
  challengeId: uuidSchema,
  code: z.string().regex(/^[0-9]{6}$/),
});
export type WithdrawRequest = z.infer<typeof withdrawRequestSchema>;

export const withdrawalViewSchema = z.object({
  id: uuidSchema,
  amountIrr: integerStringSchema,
  amountToman: integerStringSchema,
  state: z.enum(WITHDRAWAL_STATES),
  ibanMasked: z.string().nullable(),
  holdReason: z.string().nullable(),
  paidTrackingNumber: z.string().nullable(),
  payoutBatchId: z.string().nullable(),
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
});
export type WithdrawalView = z.infer<typeof withdrawalViewSchema>;

export const withdrawalPaySchema = z.object({ trackingNumber: trackingNumberSchema });
export const withdrawalReturnSchema = z.object({ reason: z.string().min(1).max(500) });
export const payoutBatchCreateSchema = z.object({ withdrawalIds: z.array(uuidSchema).min(1).max(500) });

export const kycDecisionSchema = z.object({ reason: z.string().min(1).max(500).optional() });
export const customerStatusChangeSchema = z.object({
  status: z.enum(['ACTIVE', 'RESTRICTED', 'BLOCKED']),
  reason: z.string().min(1).max(500),
});

export const TRANSACTION_KINDS = ['deposit', 'withdraw'] as const;
export const transactionViewSchema = z.object({
  id: uuidSchema,
  kind: z.enum(TRANSACTION_KINDS),
  amountIrr: integerStringSchema,
  amountToman: integerStringSchema,
  state: z.string(),
  createdAt: z.string(),
});
export type TransactionView = z.infer<typeof transactionViewSchema>;

export const notificationViewSchema = z.object({
  id: uuidSchema,
  kind: z.string(),
  data: z.record(z.string(), z.unknown()),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});
export type NotificationView = z.infer<typeof notificationViewSchema>;

// Response envelopes (customer API)
export const profileResponseSchema = z.object({ profile: profileSchema });
export const walletResponseSchema = z.object({ wallet: walletSchema });
export const depositResponseSchema = z.object({ deposit: depositViewSchema });
export const depositListResponseSchema = z.object({ deposits: z.array(depositViewSchema) });
export const withdrawalResponseSchema = z.object({ withdrawal: withdrawalViewSchema });
export const withdrawalListResponseSchema = z.object({ withdrawals: z.array(withdrawalViewSchema) });
export const bankInstrumentListResponseSchema = z.object({ instruments: z.array(bankInstrumentViewSchema) });
export const transactionListResponseSchema = z.object({ transactions: z.array(transactionViewSchema) });
export const notificationListResponseSchema = z.object({
  notifications: z.array(notificationViewSchema),
  unread: z.number().int(),
});
export const withdrawOtpResponseSchema = z.object({
  challengeId: uuidSchema,
  expiresInSeconds: z.number().int(),
  resendAfterSeconds: z.number().int(),
});
