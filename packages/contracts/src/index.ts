import { z } from 'zod';

export { createSseParser, type SseFrame } from './sse.js';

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
  BANK_LINE_MISMATCH: 'BANK_LINE_MISMATCH',
  BANK_LINE_TAKEN: 'BANK_LINE_TAKEN',
  /** P6-63: the account's balance of that day is recorded, so its lines are complete. */
  BANK_DAY_RECORDED: 'BANK_DAY_RECORDED',
  // Phase 3 — trading
  MARKET_CLOSED: 'MARKET_CLOSED',
  SIDE_DISABLED: 'SIDE_DISABLED',
  PRICE_STALE: 'PRICE_STALE',
  /** The new price is further from the price in force than `pricing.manual_max_move_ppm` allows. */
  PRICE_MOVE_TOO_LARGE: 'PRICE_MOVE_TOO_LARGE',
  /** A spread or fee above `pricing.max_spread_fee_ppm`. */
  SPREAD_FEE_TOO_LARGE: 'SPREAD_FEE_TOO_LARGE',
  QUOTE_EXPIRED: 'QUOTE_EXPIRED',
  QUOTE_CONSUMED: 'QUOTE_CONSUMED',
  INSUFFICIENT_CAPACITY: 'INSUFFICIENT_CAPACITY',
  OUT_OF_TOLERANCE: 'OUT_OF_TOLERANCE',
  DEADLINE_PASSED: 'DEADLINE_PASSED',
  NOT_CLAIMANT: 'NOT_CLAIMANT',
  // Phase 4 — company side
  SAFE_SESSION_REQUIRED: 'SAFE_SESSION_REQUIRED',
  DUAL_CONTROL_REQUIRED: 'DUAL_CONTROL_REQUIRED',
  COUNT_IN_PROGRESS: 'COUNT_IN_PROGRESS',
  /** A piece with this assay code from this laboratory is already in the company's hands. */
  PIECE_ALREADY_REGISTERED: 'PIECE_ALREADY_REGISTERED',
  COUNTERPARTY_UNAVAILABLE: 'COUNTERPARTY_UNAVAILABLE',
  LOT_OUT_OF_RANGE: 'LOT_OUT_OF_RANGE',
  CREDIT_LIMIT_EXCEEDED: 'CREDIT_LIMIT_EXCEEDED',
  PURPOSE_CODE_REQUIRED: 'PURPOSE_CODE_REQUIRED',
  ALLOCATION_EXCEEDED: 'ALLOCATION_EXCEEDED',
  // Phase 5 — treasury, finance and control
  SEGREGATION_TOPUP_REQUIRED: 'SEGREGATION_TOPUP_REQUIRED',
  SWEEP_EXCEEDS_EXCESS: 'SWEEP_EXCEEDS_EXCESS',
  TREASURY_SOURCE_INSUFFICIENT: 'TREASURY_SOURCE_INSUFFICIENT',
  FREE_LIQUIDITY_INSUFFICIENT: 'FREE_LIQUIDITY_INSUFFICIENT',
  /** Paying for this sale leaves less company cash than its floor; the approver needs `approve_below_cash_floor`. */
  BELOW_CASH_FLOOR: 'BELOW_CASH_FLOOR',
  STATEMENT_PERIOD_OVERLAP: 'STATEMENT_PERIOD_OVERLAP',
  RECONCILIATION_TOO_EARLY: 'RECONCILIATION_TOO_EARLY',
  /** Something still blocks the business day (open case, overdue carried case, ledger finding, inventory item). */
  RECONCILIATION_BLOCKED: 'RECONCILIATION_BLOCKED',
  /** P5-23: an earlier business day is not closed yet. */
  EARLIER_DAY_OPEN: 'EARLIER_DAY_OPEN',
  /** The case cannot be resolved this way (kind, state or evidence does not fit). */
  CASE_NOT_RESOLVABLE: 'CASE_NOT_RESOLVABLE',
  // Admin slice E2 — staff management
  /** Signed in with a temporary password: only the password change is open until it is replaced. */
  PASSWORD_CHANGE_REQUIRED: 'PASSWORD_CHANGE_REQUIRED',
  /** The change would leave no active general manager. */
  LAST_GENERAL_MANAGER: 'LAST_GENERAL_MANAGER',
  // Phase 6 — price alerts
  ALERT_TARGET_REACHED: 'ALERT_TARGET_REACHED',
  // Phase 6 — physical delivery
  /** Booking is closed until every delivery fee is set (P6-2). */
  DELIVERY_UNAVAILABLE: 'DELIVERY_UNAVAILABLE',
  /** The time slot is not one on offer (closed day, too soon, past the booking window). */
  DELIVERY_SLOT_INVALID: 'DELIVERY_SLOT_INVALID',
  DELIVERY_SLOT_FULL: 'DELIVERY_SLOT_FULL',
  /** The bars / coin batches chosen do not fit the delivery (P6-11, P6-12). */
  DELIVERY_PIECES_INVALID: 'DELIVERY_PIECES_INVALID',
  DELIVERY_CODE_INVALID: 'DELIVERY_CODE_INVALID',
  /** Too many wrong hand-over codes: a new code must be sent first. */
  DELIVERY_CODE_LOCKED: 'DELIVERY_CODE_LOCKED',
  // Phase 6 — security
  /** The passcode is on and this session is locked: only unlock and sign-out are open. */
  PASSCODE_REQUIRED: 'PASSCODE_REQUIRED',
  /** Wrong passcode; `details.attemptsLeft` says how many tries remain before sign-out. */
  PASSCODE_WRONG: 'PASSCODE_WRONG',
  SUPPORT_TICKET_LIMIT: 'SUPPORT_TICKET_LIMIT',
  TICKET_CLOSED: 'TICKET_CLOSED',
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

/** Public sign-in policy shown on the staff sign-in page (values from settings, never hardcoded). */
export const staffLoginPolicySchema = z.object({
  lockoutAttempts: z.number().int().positive(),
  ipAllowlistEnforced: z.boolean(),
});
export type StaffLoginPolicy = z.infer<typeof staffLoginPolicySchema>;

// ---------------------------------------------------------------------------
// Staff management (admin slice E2, P1-14)
// ---------------------------------------------------------------------------
/** Shortest staff password (also enforced by the bootstrap provisioning). */
export const STAFF_PASSWORD_MIN_LENGTH = 12;
/** Lower-case sign-in name: letters, digits, dot, dash, underscore. */
export const staffUsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,64}$/);
export const staffRoleCodeSchema = z.string().regex(/^[A-Z_]{2,40}$/);

/** CREATE_STAFF payload: never a password (the server makes a temporary one on approval). */
export const createStaffPayloadSchema = z
  .object({
    username: staffUsernameSchema,
    displayName: z.string().trim().min(2).max(80),
    roleCode: staffRoleCodeSchema,
  })
  .strict();
export type CreateStaffPayload = z.infer<typeof createStaffPayloadSchema>;

export const changeStaffRolePayloadSchema = z.object({ staffId: z.string().uuid(), roleCode: staffRoleCodeSchema }).strict();
export type ChangeStaffRolePayload = z.infer<typeof changeStaffRolePayloadSchema>;

/** RESET_STAFF_2FA payload: a new authenticator secret, and a temporary password when asked. */
export const resetStaff2faPayloadSchema = z.object({ staffId: z.string().uuid(), newPassword: z.boolean() }).strict();
export type ResetStaff2faPayload = z.infer<typeof resetStaff2faPayloadSchema>;

export const staffRoleChangeSchema = z.object({ roleCode: staffRoleCodeSchema }).strict();
export const staffReset2faSchema = z.object({ newPassword: z.boolean() }).strict();

/** Sign-in security on AdminStaff. Bounds are input sanity limits (OPEN UI-85). */
export const staffSecurityChangeSchema = z
  .object({
    idleLogoutMinutes: z.number().int().min(5).max(1440).optional(),
    lockoutAttempts: z.number().int().min(3).max(20).optional(),
    ipAllowlistEnforced: z.boolean().optional(),
  })
  .strict();
export type StaffSecurityChange = z.infer<typeof staffSecurityChangeSchema>;

export const staffPasswordChangeSchema = z
  .object({
    currentPassword: z.string().min(1).max(256),
    newPassword: z.string().min(STAFF_PASSWORD_MIN_LENGTH).max(256),
  })
  .strict();
export type StaffPasswordChange = z.infer<typeof staffPasswordChangeSchema>;

export const STAFF_PENDING_TYPES = ['CHANGE_STAFF_ROLE', 'RESET_STAFF_2FA'] as const;

export const staffMemberSchema = z.object({
  id: z.string().uuid(),
  username: z.string(),
  displayName: z.string(),
  roleCode: z.string(),
  roleName: z.string(),
  status: z.enum(['ACTIVE', 'DISABLED']),
  totpEnabled: z.boolean(),
  mustChangePassword: z.boolean(),
  lockedUntil: z.string().datetime().nullable(),
  lastSeenAt: z.string().datetime().nullable(),
  pending: z.array(z.object({ approvalId: z.string().uuid(), type: z.enum(STAFF_PENDING_TYPES) })),
});
export type StaffMember = z.infer<typeof staffMemberSchema>;

export const staffManagementViewSchema = z.object({
  viewerId: z.string().uuid(),
  members: z.array(staffMemberSchema),
  /** CREATE_STAFF requests still waiting for a second approval. */
  pendingNew: z.array(
    z.object({ approvalId: z.string().uuid(), username: z.string(), displayName: z.string(), roleCode: z.string(), createdAt: z.string().datetime() }),
  ),
  roles: z.array(z.object({ code: z.string(), name: z.string(), permissions: z.array(z.string()) })),
  /** Permission codes in the order the board lists them. */
  permissions: z.array(z.string()),
  security: z.object({
    /** Always true: staff sign-in has no path without a second factor. */
    totpRequired: z.literal(true),
    ipAllowlistEnforced: z.boolean(),
    idleLogoutMinutes: z.number().int().positive(),
    lockoutAttempts: z.number().int().positive(),
  }),
  /** Sign-in details this viewer approved and has not read yet. */
  handoffs: z.array(
    z.object({
      id: z.string().uuid(),
      staffId: z.string().uuid(),
      username: z.string(),
      displayName: z.string(),
      kind: z.enum(['NEW_STAFF', 'RESET_2FA']),
      expiresAt: z.string().datetime(),
    }),
  ),
});
export type StaffManagementView = z.infer<typeof staffManagementViewSchema>;

/** The sign-in details, returned once. A replay of the same request returns only `revealed`. */
export const staffHandoffRevealSchema = z.object({
  revealed: z.literal(true),
  details: z
    .object({
      username: z.string(),
      displayName: z.string(),
      password: z.string().nullable(),
      totpSecret: z.string(),
      otpauthUri: z.string(),
    })
    .optional(),
});
export type StaffHandoffReveal = z.infer<typeof staffHandoffRevealSchema>;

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
  // Phase 4 (P4-8 / P4-9)
  'SUSPEND_COUNTERPARTY',
  'UPDATE_COUNTERPARTY_CREDIT',
  'HEDGE_DISCREPANCY_SETTLE',
  // Phase 5 (P5-1)
  'TREASURY_TRANSFER',
  'RECORD_EXPENSE',
  'CAPITAL_MOVEMENT',
  // Phase 5 slice 4b (P5-7, P5-8, P5-22)
  'CORRECTING_JOURNAL',
  'CARRY_FORWARD_CASE',
  'CLOSE_BUSINESS_DAY',
  // Admin slice E2: a new authenticator secret (and optionally a temporary password)
  'RESET_STAFF_2FA',
  // P6-65: a manual change of a customer's balance
  'ADJUST_CUSTOMER_BALANCE',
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

/** A maker-checker request as staff see it (`GET /v1/staff/approvals`). */
export const staffApprovalViewSchema = z.object({
  id: z.string().uuid(),
  type: z.enum(APPROVAL_TYPES),
  state: z.enum(['PENDING', 'APPROVED', 'REJECTED']),
  payload: z.record(z.string(), z.unknown()),
  makerId: z.string().uuid(),
  makerName: z.string(),
  checkerId: z.string().uuid().nullable(),
  checkerName: z.string().nullable(),
  outcome: z.string().nullable(),
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
});
export type StaffApprovalView = z.infer<typeof staffApprovalViewSchema>;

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
export type KycDocumentKind = (typeof KYC_DOCUMENT_KINDS)[number];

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

/**
 * Approving a receipt. `withoutBankRecord` states in so many words that nobody saw the payment in the
 * bank (P6-66); without it, a receipt with no bank line is refused.
 */
export const depositApproveSchema = z.object({ withoutBankRecord: z.boolean().optional() }).strict();
export type DepositApprove = z.infer<typeof depositApproveSchema>;

/** Manual change of a customer's free balance (P6-65), in the unit's smallest part (Rial, mg, pieces). */
export const WALLET_ADJUSTMENT_UNITS = ['IRR', 'XAU750_MG', 'EMAMI_PC'] as const;
export type WalletAdjustmentUnit = (typeof WALLET_ADJUSTMENT_UNITS)[number];
export const WALLET_ADJUSTMENT_DIRECTIONS = ['CREDIT', 'DEBIT'] as const;
export const walletAdjustmentRequestSchema = z
  .object({
    unit: z.enum(WALLET_ADJUSTMENT_UNITS),
    direction: z.enum(WALLET_ADJUSTMENT_DIRECTIONS),
    amount: z.string().regex(/^[1-9][0-9]{0,14}$/, 'must be a positive integer'),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();
export type WalletAdjustmentRequest = z.infer<typeof walletAdjustmentRequestSchema>;
/** What waits for approval; the server fills in the customer and checks the name again. */
export const walletAdjustmentPayloadSchema = walletAdjustmentRequestSchema.extend({ customerId: uuidSchema, customerName: z.string().nullable() }).strict();
export type WalletAdjustmentPayload = z.infer<typeof walletAdjustmentPayloadSchema>;

export const walletAdjustmentViewSchema = z.object({
  id: uuidSchema,
  unit: z.enum(WALLET_ADJUSTMENT_UNITS),
  direction: z.enum(WALLET_ADJUSTMENT_DIRECTIONS),
  amount: integerStringSchema,
  createdAt: z.string(),
});
export type WalletAdjustmentView = z.infer<typeof walletAdjustmentViewSchema>;
export const walletAdjustmentListResponseSchema = z.object({ adjustments: z.array(walletAdjustmentViewSchema) });
export const staffWalletAdjustmentSchema = walletAdjustmentViewSchema.extend({ reason: z.string(), requestedByName: z.string(), approvedByName: z.string() });
export type StaffWalletAdjustment = z.infer<typeof staffWalletAdjustmentSchema>;

export const depositRejectSchema = z.object({
  reason: z.enum(DEPOSIT_REJECT_REASONS),
  note: z.string().max(500).optional(),
});
export type DepositReject = z.infer<typeof depositRejectSchema>;

/** AdminDeposits: the three chips of the queue. */
export const STAFF_DEPOSIT_GROUPS = ['pending', 'approved', 'rejected'] as const;
export type StaffDepositGroup = (typeof STAFF_DEPOSIT_GROUPS)[number];

export const staffDepositRowSchema = depositViewSchema.extend({
  /** `WAIVED`: approved without a bank record. Customers read `MATCHED`. */
  statementCheck: z.enum(['PENDING', 'MATCHED', 'AMOUNT_MISMATCH', 'WAIVED']),
  /** Short display reference ("D-" + the id's last six hex digits); the id stays the key. */
  ref: z.string(),
  customerId: uuidSchema,
  customerName: z.string().nullable(),
  customerLevel: z.string(),
  customerMobileMasked: z.string(),
  firstApprovedBy: uuidSchema.nullable(),
  firstApprovedByName: z.string().nullable(),
  approvedBy: uuidSchema.nullable(),
  approvedByName: z.string().nullable(),
  rejectNote: z.string().nullable(),
  /** The company account the customer says they paid into. */
  receivingAccount: z.object({ bankNameFa: z.string(), ibanMasked: z.string() }),
  hasReceipt: z.boolean(),
  /** The bank-statement credit matched to this deposit, if any. */
  statementRow: z
    .object({
      occurredAt: z.string(),
      amountIrr: integerStringSchema,
      /** The number the bank shows; differs from the receipt's when the customer mistyped it. */
      trackingNumber: z.string(),
      payerMasked: z.string().nullable(),
      /** `MANUAL`: typed by a person from the bank's website or app. */
      source: z.enum(['FILE', 'MANUAL']),
      /** A hand-recorded line that a bank file has shown since. */
      confirmedByFile: z.boolean(),
    })
    .nullable(),
  /** Who approved it without a bank record (P6-66), if anyone did. */
  bankWaivedBy: uuidSchema.nullable(),
  bankWaivedByName: z.string().nullable(),
  /** Who linked or typed the bank line by hand. */
  bankLineBy: uuidSchema.nullable(),
  bankLineByName: z.string().nullable(),
  /** Another hand-recorded line of the same amount is not in any bank file yet: could be the same payment. */
  possibleDuplicate: z.boolean(),
});
export type StaffDepositRow = z.infer<typeof staffDepositRowSchema>;

export const staffDepositListSchema = z.object({
  deposits: z.array(staffDepositRowSchema),
  counts: z.object({ pending: z.number().int(), approved: z.number().int(), rejected: z.number().int() }),
  kpis: z.object({
    pendingCount: z.number().int(),
    pendingIrr: integerStringSchema,
    /** Tehran calendar day. */
    approvedTodayCount: z.number().int(),
    approvedTodayIrr: integerStringSchema,
    rejectedTodayCount: z.number().int(),
    topRejectReasonToday: z.enum(DEPOSIT_REJECT_REASONS).nullable(),
    /** Mean time from submission to staff approval, over today's approvals. */
    avgReviewSeconds: z.number().int().nullable(),
  }),
  /** Above this a second, different approver is needed (`payments.single_approver_cap_toman`). */
  singleApproverCapToman: integerStringSchema,
  /** The company accounts customers pay into (a bank file belongs to one of them). */
  receivingAccounts: z.array(z.object({ id: uuidSchema, bankNameFa: z.string(), ibanMasked: z.string() })),
});
export type StaffDepositList = z.infer<typeof staffDepositListSchema>;

export const statementImportSchema = z.object({
  csv: z.string().min(1).max(500_000),
});
export type StatementImport = z.infer<typeof statementImportSchema>;

// The bank's own export (Excel, CSV, or an HTML table named .xls), read with a column mapping
export const BANK_FILE_MAX_BYTES = 4 * 1024 * 1024;
const bankFileDataSchema = z.string().min(4).max(Math.ceil(BANK_FILE_MAX_BYTES / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/);
const fileColumnSchema = z.number().int().min(0).max(59);

/** Which column of the bank's file holds what. Columns and rows count from 0. */
export const bankFileMappingSchema = z.object({
  /** First row under the column titles. */
  firstRow: z.number().int().min(0).max(1_000),
  dateColumn: fileColumnSchema,
  /** When the time is in a column of its own. */
  timeColumn: fileColumnSchema.nullable(),
  trackingColumn: fileColumnSchema,
  /** The credit column, or one amount column (then negative amounts are money out). */
  amountColumn: fileColumnSchema,
  /** A column that says credit / debit in words, for files with one unsigned amount column. */
  directionColumn: fileColumnSchema.nullable(),
  payerColumn: fileColumnSchema.nullable(),
  currency: z.enum(['IRR', 'TOMAN']),
});
export type BankFileMapping = z.infer<typeof bankFileMappingSchema>;

export const bankFileReadSchema = z.object({
  receivingAccountId: uuidSchema,
  dataBase64: bankFileDataSchema,
  mapping: bankFileMappingSchema.optional(),
});
export type BankFileRead = z.infer<typeof bankFileReadSchema>;
export const bankFileImportSchema = bankFileReadSchema.required({ mapping: true });
export type BankFileImport = z.infer<typeof bankFileImportSchema>;

export const BANK_FILE_ROW_PROBLEMS = ['DATE', 'TIME', 'DATE_FUTURE', 'AMOUNT', 'DIRECTION', 'NO_CREDITS'] as const;
export type BankFileRowProblem = (typeof BANK_FILE_ROW_PROBLEMS)[number];

const bankFileSkippedSchema = z.object({
  /** Money out: not a deposit. */
  debits: z.number().int(),
  /** Credits with no usable tracking number: they can never match a receipt by themselves. */
  noTracking: z.number().int(),
  /** Titles, totals and blank rows. */
  other: z.number().int(),
});

/** How the file reads with a mapping: nothing is stored yet. */
export const bankFilePreviewSchema = z.object({
  format: z.enum(['XLSX', 'CSV', 'HTML']),
  rowCount: z.number().int(),
  columnCount: z.number().int(),
  /** The first rows as they are in the file. */
  rows: z.array(z.array(z.string())),
  mapping: bankFileMappingSchema.nullable(),
  mappingSource: z.enum(['GIVEN', 'SAVED', 'SUGGESTED']).nullable(),
  result: z
    .discriminatedUnion('ok', [
      z.object({
        ok: z.literal(true),
        credits: z.number().int(),
        totalIrr: integerStringSchema,
        skipped: bankFileSkippedSchema,
        sample: z.array(z.object({ row: z.number().int(), occurredAt: z.string(), trackingNumber: z.string(), amountIrr: integerStringSchema, payerMasked: z.string().nullable() })),
      }),
      z.object({ ok: z.literal(false), row: z.number().int(), problem: z.enum(BANK_FILE_ROW_PROBLEMS), text: z.string() }),
    ])
    .nullable(),
});
export type BankFilePreview = z.infer<typeof bankFilePreviewSchema>;

export const bankFileImportResultSchema = z.object({
  importId: uuidSchema,
  credits: z.number().int(),
  inserted: z.number().int(),
  alreadyKnown: z.number().int(),
  /** Hand-recorded lines this file has now confirmed. */
  confirmedManual: z.number().int(),
  /** Same tracking number, different figures: each needs a person. */
  conflicts: z.array(z.object({ trackingNumber: z.string(), fileIrr: integerStringSchema, recordedIrr: integerStringSchema, manual: z.boolean() })),
  skipped: bankFileSkippedSchema,
  /** Open receipts whose tracking number is in this file. */
  receiptsFound: z.number().int(),
});
export type BankFileImportResult = z.infer<typeof bankFileImportResultSchema>;

/** Bank lines a person may link to one receipt: free credits of its amount, or with its number. */
export const depositBankLinesSchema = z.object({
  lines: z.array(
    z.object({
      id: uuidSchema,
      occurredAt: z.string(),
      trackingNumber: z.string(),
      amountIrr: integerStringSchema,
      payerMasked: z.string().nullable(),
      source: z.enum(['FILE', 'MANUAL']),
      sameAmount: z.boolean(),
    }),
  ),
});
export type DepositBankLines = z.infer<typeof depositBankLinesSchema>;

/** Confirm one receipt by hand: an imported line, or the line as the bank's website shows it. */
export const depositBankLineSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('EXISTING'), lineId: uuidSchema }),
  z.object({
    kind: z.literal('TYPED'),
    trackingNumber: trackingNumberSchema,
    amountIrr: z.string().regex(/^[1-9]\d{0,17}$/),
    occurredAt: z.string().datetime({ offset: true }),
    /** Paying card or IBAN, when the bank shows it in full. */
    payerRef: z.string().regex(/^(\d{16}|IR\d{24})$/).optional(),
  }),
]);
export type DepositBankLine = z.infer<typeof depositBankLineSchema>;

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
  /** Bank of the destination IBAN (3-digit code), when known; for the bank's name. */
  ibanBankCode: z.string().nullable(),
  holdReason: z.string().nullable(),
  paidTrackingNumber: z.string().nullable(),
  payoutBatchId: z.string().nullable(),
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
});
export type WithdrawalView = z.infer<typeof withdrawalViewSchema>;

/** AdminWithdrawals: the three chips of the list. */
export const STAFF_WITHDRAWAL_GROUPS = ['pending', 'paid', 'returned'] as const;
export type StaffWithdrawalGroup = (typeof STAFF_WITHDRAWAL_GROUPS)[number];

export const staffWithdrawalRowSchema = withdrawalViewSchema.extend({
  /** Short display reference ("W-" + the id's last six hex digits). */
  ref: z.string(),
  customerId: uuidSchema,
  customerName: z.string().nullable(),
  customerMobileMasked: z.string(),
  /** Holder name the bank returned for the destination IBAN. */
  holderName: z.string().nullable(),
  holdUntil: z.string().nullable(),
  firstApprovedBy: uuidSchema.nullable(),
  firstApprovedByName: z.string().nullable(),
  paidByName: z.string().nullable(),
  returnReason: z.string().nullable(),
  /** More than the single-approver cap: a first approval and a different payer. */
  needsSecondApproval: z.boolean(),
});
export type StaffWithdrawalRow = z.infer<typeof staffWithdrawalRowSchema>;

export const staffWithdrawalListSchema = z.object({
  withdrawals: z.array(staffWithdrawalRowSchema),
  counts: z.object({ pending: z.number().int(), paid: z.number().int(), returned: z.number().int() }),
  kpis: z.object({
    pendingCount: z.number().int(),
    pendingIrr: integerStringSchema,
    onHoldCount: z.number().int(),
    /** Sum of the customers' `reserved_withdrawal` ledger balances. */
    reservedIrr: integerStringSchema,
    /** Tehran calendar day. */
    paidTodayCount: z.number().int(),
    paidTodayIrr: integerStringSchema,
  }),
  /** The customer-funds account payouts leave from, and its ledger balance. */
  payoutAccount: z.object({ bankNameFa: z.string(), ibanMasked: z.string(), balanceIrr: integerStringSchema }).nullable(),
  rules: z.object({
    singleApproverCapToman: integerStringSchema,
    noTradeRule: z.enum(['manual_review', 'hold_24h', 'none']),
    noTradeHoldHours: z.number().int(),
  }),
});
export type StaffWithdrawalList = z.infer<typeof staffWithdrawalListSchema>;

export const withdrawalPaySchema = z.object({ trackingNumber: trackingNumberSchema });
export const withdrawalReturnSchema = z.object({ reason: z.string().min(1).max(500) });
export const payoutBatchCreateSchema = z.object({ withdrawalIds: z.array(uuidSchema).min(1).max(500) });

export const kycDecisionSchema = z.object({ reason: z.string().min(1).max(500).optional() });
export const customerStatusChangeSchema = z.object({
  status: z.enum(['ACTIVE', 'RESTRICTED', 'BLOCKED']),
  reason: z.string().min(1).max(500),
});
/** Trade watch list: watched customers never auto-approve (Phase 3). */
/** An internal note on a customer's file (AdminCustomer). */
export const customerNoteSchema = z.object({ text: z.string().trim().min(1).max(1000) });
export const customerTradeWatchSchema = z.object({
  watched: z.boolean(),
  reason: z.string().min(1).max(500).optional(),
});

/**
 * AdminCustomers. The chips partition the directory: blocked, then "verified" (level L2 or above:
 * a bank account in the customer's own name) and "pending" (L0 / L1). See UI-41.
 */
export const STAFF_CUSTOMER_GROUPS = ['all', 'verified', 'pending', 'blocked'] as const;
export type StaffCustomerGroup = (typeof STAFF_CUSTOMER_GROUPS)[number];
export const STAFF_CUSTOMER_SORTS = ['activity', 'gold', 'toman', 'newest'] as const;
export type StaffCustomerSort = (typeof STAFF_CUSTOMER_SORTS)[number];

export const staffCustomerRowSchema = z.object({
  id: uuidSchema,
  name: z.string().nullable(),
  mobileMasked: z.string(),
  level: z.enum(KYC_LEVELS),
  status: z.enum(['ACTIVE', 'RESTRICTED', 'BLOCKED']),
  /** On the trade watch list: every order goes to the desk. */
  watched: z.boolean(),
  /** Available balances, read from the ledger. */
  walletIrr: integerStringSchema,
  goldMg: integerStringSchema,
  coins: integerStringSchema,
  /** Latest of sign-up, a session seen, or an order placed. */
  lastActivityAt: z.string(),
  createdAt: z.string(),
});
export type StaffCustomerRow = z.infer<typeof staffCustomerRowSchema>;

export const staffCustomerListSchema = z.object({
  customers: z.array(staffCustomerRowSchema),
  /** Rows matching the chip, level and search (for the pager). */
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
  /** Per chip, under the current level and search. */
  counts: z.object({ all: z.number().int(), verified: z.number().int(), pending: z.number().int(), blocked: z.number().int() }),
  /** Whole directory, regardless of filters. */
  kpis: z.object({
    total: z.number().int(),
    verified: z.number().int(),
    /** Customers with a completed order since the start of this Jalali month (Tehran). */
    activeThisMonth: z.number().int(),
    signupsToday: z.number().int(),
    /** Of today's sign-ups, those that finished level 1. */
    signupsTodayL1: z.number().int(),
    blocked: z.number().int(),
    watched: z.number().int(),
  }),
});
export type StaffCustomerList = z.infer<typeof staffCustomerListSchema>;

/** An automatic check behind a KYC request: answered, still waiting, or (bank) no account yet. */
export const KYC_CHECK_OUTCOMES = ['match', 'mismatch', 'unknown', 'pending', 'none'] as const;
export type KycCheckOutcome = (typeof KYC_CHECK_OUTCOMES)[number];

const tierLimitsViewSchema = z.object({
  maxOrderMg: integerStringSchema.nullable(),
  dailyBuyToman: integerStringSchema.nullable(),
  /** null: the level may not withdraw. */
  dailyWithdrawalToman: integerStringSchema.nullable(),
});

export const staffKycRequestRowSchema = z.object({
  id: uuidSchema,
  customerId: uuidSchema,
  /** The level asked for, and the level the customer holds now. */
  level: z.enum(['L1', 'L2', 'L3']),
  customerLevel: z.enum(KYC_LEVELS),
  state: z.enum(KYC_REQUEST_STATES),
  checkResult: z.enum(['match', 'mismatch', 'unknown']).nullable(),
  reason: z.string().nullable(),
  name: z.string().nullable(),
  mobileMasked: z.string(),
  nationalIdMasked: z.string().nullable(),
  createdAt: z.string(),
  /** Level 1 inquiries (from the customer's latest level 1 request) and the bank-account inquiry. */
  checks: z.object({
    mobile: z.enum(KYC_CHECK_OUTCOMES),
    registry: z.enum(KYC_CHECK_OUTCOMES),
    bank: z.enum(KYC_CHECK_OUTCOMES),
    inquiredAt: z.string().nullable(),
    bankCheckedAt: z.string().nullable(),
  }),
  /** The customer's latest bank account (not deleted), masked. */
  bank: z.object({ kind: z.enum(['CARD', 'IBAN']), masked: z.string(), holderName: z.string().nullable() }).nullable(),
  documents: z.array(z.object({ kind: z.enum(KYC_DOCUMENT_KINDS), contentType: z.string(), sizeBytes: z.number().int() })),
});
export type StaffKycRequestRow = z.infer<typeof staffKycRequestRowSchema>;

export const staffKycQueueSchema = z.object({
  /** Newest first (the board's order). */
  requests: z.array(staffKycRequestRowSchema),
  kpis: z.object({
    pending: z.number().int(),
    oldestPendingAt: z.string().nullable(),
    /** Tehran today; "auto" were decided by the inquiries, "manual" by a reviewer. */
    approvedTodayAuto: z.number().int(),
    approvedTodayManual: z.number().int(),
    rejectedToday: z.number().int(),
    /** The most common written reason among today's rejections. */
    topRejectReasonToday: z.string().nullable(),
    /** Reviewer decisions today, from request to decision. */
    avgReviewSeconds: z.number().int().nullable(),
  }),
  /** From the kyc.tier_limits setting. */
  tiers: z.object({ L1: tierLimitsViewSchema.nullable(), L2: tierLimitsViewSchema.nullable(), L3: tierLimitsViewSchema.nullable() }),
});
export type StaffKycQueue = z.infer<typeof staffKycQueueSchema>;

/** The review panel's one sensitive field, read on its own so each viewing is audited. */
export const staffKycIdentitySchema = z.object({ id: uuidSchema, birthDate: z.string().nullable() });
export type StaffKycIdentity = z.infer<typeof staffKycIdentitySchema>;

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

// ---------------------------------------------------------------------------
// Phase 3: pricing, market calendar and kill switches
// ---------------------------------------------------------------------------

export const INSTRUMENT_CODES = ['GOLD_750', 'EMAMI_COIN'] as const;
export const instrumentCodeSchema = z.enum(INSTRUMENT_CODES);
export type InstrumentCode = z.infer<typeof instrumentCodeSchema>;

export const TRADE_SIDES = ['BUY', 'SELL'] as const;
export const tradeSideSchema = z.enum(TRADE_SIDES);
export type TradeSide = z.infer<typeof tradeSideSchema>;

/** Parts per million below 100% as an integer string, e.g. "5000" = 0.5%. */
/** A day that exists in the calendar: `2026-02-31` has the right shape but PostgreSQL refuses it. */
const isCalendarDay = (day: string): boolean => {
  const d = new Date(`${day}T00:00:00Z`);
  return !day.startsWith('0000') && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day;
};
/** Tehran calendar day, Gregorian `yyyy-mm-dd`. */
const calendarDaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD').refine(isCalendarDay, 'is not a calendar day');

export const ppmStringSchema = z.string().regex(/^(0|[1-9][0-9]{0,5})$/, 'must be an integer ppm below 1,000,000');

export const PRICE_SOURCE_CODES = ['PRIMARY', 'BACKUP', 'MANUAL'] as const;
export type PriceSourceCode = (typeof PRICE_SOURCE_CODES)[number];

/** One side-appropriate customer price (the customer UI shows a single price per side). */
export const publishedPriceViewSchema = z.object({
  instrument: instrumentCodeSchema,
  side: tradeSideSchema,
  /** Toman per gram (GOLD_750) or per coin (EMAMI_COIN). */
  priceToman: integerStringSchema,
  /** Change against the last price published at least 24 h earlier; null when there is none. */
  change24hToman: integerStringSchema.nullable(),
  publishedAt: z.string(),
  stale: z.boolean(),
});
export type PublishedPriceView = z.infer<typeof publishedPriceViewSchema>;
export const publishedPriceListResponseSchema = z.object({ prices: z.array(publishedPriceViewSchema) });
export const publishedPriceResponseSchema = z.object({ price: publishedPriceViewSchema });

/**
 * PriceDetail.dc.html / PriceCoin.dc.html chart ranges. Each is sampled at fixed steps ending now:
 * day 48 × 30 min, week 42 × 4 h, month 30 × 1 day, year 52 × 1 week.
 */
export const PRICE_HISTORY_RANGES = ['day', 'week', 'month', 'year'] as const;
export const priceHistoryRangeSchema = z.enum(PRICE_HISTORY_RANGES);
export type PriceHistoryRange = z.infer<typeof priceHistoryRangeSchema>;
export const priceHistoryQuerySchema = z.object({ range: priceHistoryRangeSchema.default('day') }).strict();

/** The published BUY price in force at each step (steps before the first publication are left out). */
export const priceHistorySchema = z.object({
  instrument: instrumentCodeSchema,
  range: priceHistoryRangeSchema,
  points: z.array(z.object({ at: z.string(), priceToman: integerStringSchema })),
});
export type PriceHistory = z.infer<typeof priceHistorySchema>;
export const priceHistoryResponseSchema = z.object({ history: priceHistorySchema });

/** PriceAlert.dc.html: tell me when the BUY price goes above / below a target. */
export const PRICE_ALERT_DIRECTIONS = ['ABOVE', 'BELOW'] as const;
export const priceAlertDirectionSchema = z.enum(PRICE_ALERT_DIRECTIONS);
export type PriceAlertDirection = z.infer<typeof priceAlertDirectionSchema>;

/** Whole Toman above zero, at most 15 digits (well inside bigint). */
export const alertTargetTomanSchema = z.string().regex(/^[1-9][0-9]{0,14}$/, 'must be a whole Toman above zero');

export const priceAlertCreateSchema = z
  .object({
    instrument: instrumentCodeSchema,
    direction: priceAlertDirectionSchema,
    targetToman: alertTargetTomanSchema,
  })
  .strict();
export type PriceAlertCreate = z.infer<typeof priceAlertCreateSchema>;

export const priceAlertActiveSchema = z.object({ active: z.boolean() }).strict();

export const priceAlertViewSchema = z.object({
  id: uuidSchema,
  instrument: instrumentCodeSchema,
  direction: priceAlertDirectionSchema,
  targetToman: integerStringSchema,
  active: z.boolean(),
  createdAt: z.string(),
  /** Set when a published price crossed the target (the alert then turned itself off). */
  triggeredAt: z.string().nullable(),
  triggeredPriceToman: integerStringSchema.nullable(),
});
export type PriceAlertView = z.infer<typeof priceAlertViewSchema>;
export const priceAlertListResponseSchema = z.object({
  alerts: z.array(priceAlertViewSchema),
  /** `alerts.max_active_per_customer`. */
  maxActive: z.number().int(),
});
export const priceAlertResponseSchema = z.object({ alert: priceAlertViewSchema });

// ---------------------------------------------------------------------------
// Phase 6 slice b — physical delivery (Delivery, DeliveryDone, AdminDelivery)
// ---------------------------------------------------------------------------
export const DELIVERY_STATUSES = ['REQUESTED', 'READY', 'DELIVERED', 'CANCELLED'] as const;
export const deliveryStatusSchema = z.enum(DELIVERY_STATUSES);
export type DeliveryStatus = z.infer<typeof deliveryStatusSchema>;

/** The gallery where deliveries are collected (`delivery.gallery`; address and hours may be unset). */
export const deliveryGallerySchema = z.object({
  name: z.string(),
  address: z.string().nullable(),
  hours: z.string().nullable(),
});
export type DeliveryGallery = z.infer<typeof deliveryGallerySchema>;

export const deliverySlotSchema = z.object({ start: z.string(), end: z.string(), full: z.boolean() });
/** One open gallery day (Tehran date `yyyy-mm-dd`) and its slots after the minimum lead time. */
export const deliveryDaySchema = z.object({ date: z.string(), slots: z.array(deliverySlotSchema) });
export type DeliveryDay = z.infer<typeof deliveryDaySchema>;

/** What the Delivery board offers this customer now. */
export const deliveryOptionsSchema = z.object({
  /** False until every fee is set (P6-2): the board explains and booking is refused. */
  open: z.boolean(),
  gold: z.object({
    availableMg: integerStringSchema,
    sizes: z.array(z.object({ sizeMg: integerStringSchema, feeToman: integerStringSchema.nullable() })),
  }),
  coin: z.object({ available: integerStringSchema, feeToman: integerStringSchema.nullable() }),
  cashAvailableToman: integerStringSchema,
  maxItems: z.number().int(),
  gallery: deliveryGallerySchema,
  days: z.array(deliveryDaySchema),
});
export type DeliveryOptions = z.infer<typeof deliveryOptionsSchema>;
export const deliveryOptionsResponseSchema = z.object({ options: deliveryOptionsSchema });

const barSizeMgSchema = z.string().regex(/^[1-9][0-9]{0,9}$/, 'must be a whole number of mg');

export const deliveryCreateSchema = z
  .object({
    instrument: instrumentCodeSchema,
    /** Gold only: one of `delivery.bar_sizes_mg`. */
    barSizeMg: barSizeMgSchema.optional(),
    count: z.number().int().min(1).max(100),
    slotStart: z.string().datetime(),
  })
  .strict()
  .refine((v) => (v.instrument === 'GOLD_750') === (v.barSizeMg !== undefined), {
    message: 'barSizeMg is required for gold and not allowed for coins',
    path: ['barSizeMg'],
  });
export type DeliveryCreate = z.infer<typeof deliveryCreateSchema>;
export const deliveryCancelSchema = z.object({}).strict();

export const deliveryViewSchema = z.object({
  id: uuidSchema,
  number: z.number().int(),
  /** `SG-D-<number>`, shown on DeliveryDone. */
  code: z.string(),
  instrument: instrumentCodeSchema,
  barSizeMg: integerStringSchema.nullable(),
  count: z.number().int(),
  /** mg (gold) or pieces (coins) reserved until hand-over. */
  quantity: integerStringSchema,
  feeToman: integerStringSchema,
  status: deliveryStatusSchema,
  slotStart: z.string(),
  slotEnd: z.string(),
  createdAt: z.string(),
  readyAt: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  cancelledBy: z.enum(['customer', 'staff']).nullable(),
});
export type DeliveryView = z.infer<typeof deliveryViewSchema>;
export const deliveryListResponseSchema = z.object({ deliveries: z.array(deliveryViewSchema) });
export const deliveryResponseSchema = z.object({ delivery: deliveryViewSchema, gallery: deliveryGallerySchema });

// ---------------------------------------------------------------------------
// Phase 6 slice c — security, passcode and settings (Security, Passcode, Settings)
// ---------------------------------------------------------------------------

export const passcodeSchema = z.string().regex(/^[0-9]{4}$/);

/** Browser and system read from the session's user agent (never the raw string). */
export const DEVICE_BROWSERS = ['CHROME', 'SAFARI', 'FIREFOX', 'EDGE', 'SAMSUNG', 'OPERA', 'OTHER'] as const;
export const DEVICE_SYSTEMS = ['ANDROID', 'IOS', 'WINDOWS', 'MACOS', 'LINUX', 'OTHER'] as const;
export type DeviceBrowser = (typeof DEVICE_BROWSERS)[number];
export type DeviceSystem = (typeof DEVICE_SYSTEMS)[number];

export const customerDeviceViewSchema = z.object({
  /** The session id; sign-out of one device names it. */
  id: uuidSchema,
  browser: z.enum(DEVICE_BROWSERS),
  system: z.enum(DEVICE_SYSTEMS),
  signedInAt: z.string(),
  lastSeenAt: z.string(),
  current: z.boolean(),
});
export type CustomerDeviceView = z.infer<typeof customerDeviceViewSchema>;

export const securityViewSchema = z.object({
  passcode: z.object({ enabled: z.boolean(), changedAt: z.string().nullable() }),
  /** Minutes without a request before the app asks for the passcode again. */
  relockMinutes: z.number().int().positive(),
  maxAttempts: z.number().int().positive(),
  /** Live sign-ins, this device first, then most recently seen. */
  devices: z.array(customerDeviceViewSchema),
});
export type SecurityView = z.infer<typeof securityViewSchema>;

/** Set or change the passcode: the SMS step-up code (`POST /v1/security/passcode/otp`) and the new passcode. */
export const passcodeSetRequestSchema = z
  .object({ challengeId: uuidSchema, code: z.string().regex(/^[0-9]{6}$/), passcode: passcodeSchema })
  .strict();
export type PasscodeSetRequest = z.infer<typeof passcodeSetRequestSchema>;

export const passcodeOffRequestSchema = z.object({ challengeId: uuidSchema, code: z.string().regex(/^[0-9]{6}$/) }).strict();
export type PasscodeOffRequest = z.infer<typeof passcodeOffRequestSchema>;

export const passcodeUnlockRequestSchema = z.object({ passcode: passcodeSchema }).strict();
export type PasscodeUnlockRequest = z.infer<typeof passcodeUnlockRequestSchema>;

export const passcodeWrongDetailsSchema = z.object({ attemptsLeft: z.number().int().nonnegative() });

export const BUY_UNITS = ['TOMAN', 'GRAM'] as const;
export type BuyUnit = (typeof BUY_UNITS)[number];

export const customerPreferencesSchema = z.object({
  notifyTransactions: z.boolean(),
  notifyPriceAlerts: z.boolean(),
  notifyNews: z.boolean(),
  hideBalances: z.boolean(),
  buyUnit: z.enum(BUY_UNITS),
});
export type CustomerPreferences = z.infer<typeof customerPreferencesSchema>;
export const customerPreferencesResponseSchema = z.object({ preferences: customerPreferencesSchema });

/** Change one or more settings; the rest stay as they are. */
export const customerPreferencesUpdateSchema = customerPreferencesSchema
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to change' });
export type CustomerPreferencesUpdate = z.infer<typeof customerPreferencesUpdateSchema>;

// ───────── Support tickets (Phase 6 slice d: Support.dc.html, AdminSupport.dc.html) ─────────

export const SUPPORT_TOPICS = ['TRADE', 'DEPOSIT', 'WITHDRAWAL', 'KYC', 'DELIVERY', 'ACCOUNT', 'OTHER'] as const;
export type SupportTopic = (typeof SUPPORT_TOPICS)[number];
export const SUPPORT_LINK_TYPES = ['order', 'deposit', 'withdrawal', 'delivery'] as const;
export type SupportLinkType = (typeof SUPPORT_LINK_TYPES)[number];
export const SUPPORT_TICKET_STATUSES = ['OPEN', 'WAITING_CUSTOMER', 'CLOSED'] as const;
export type SupportTicketStatus = (typeof SUPPORT_TICKET_STATUSES)[number];
export const SUPPORT_BODY_MAX = 2000;

const supportTextSchema = z.string().trim().min(1).max(SUPPORT_BODY_MAX);

/** Support.dc.html facts the company fills in AdminSettings; null = not shown (P6-35). */
export const supportContentSchema = z
  .object({
    phone: z.string().trim().regex(/^\+?[0-9]{4,15}$/).nullable(),
    hours: z.string().trim().min(1).max(120).nullable(),
    goldStorage: z.string().trim().min(1).max(1000).nullable(),
    tradingHours: z.string().trim().min(1).max(300).nullable(),
    terms: z.string().trim().min(1).max(20000).nullable(),
    privacy: z.string().trim().min(1).max(20000).nullable(),
  })
  .strict();
export type SupportContent = z.infer<typeof supportContentSchema>;
export const supportInfoResponseSchema = z.object({ content: supportContentSchema });

export const supportLinkSchema = z.object({ type: z.enum(SUPPORT_LINK_TYPES), id: uuidSchema }).strict();

export const supportTicketCreateSchema = z
  .object({
    topic: z.enum(SUPPORT_TOPICS),
    subject: z.string().trim().min(1).max(120),
    body: supportTextSchema,
    link: supportLinkSchema.nullable().optional(),
  })
  .strict();
export type SupportTicketCreate = z.infer<typeof supportTicketCreateSchema>;
export const supportMessageCreateSchema = z.object({ body: supportTextSchema }).strict();
export const supportCloseSchema = z.object({}).strict();

/** What a ticket's link points at, as both sides show it ("سفارش #48222 · در میز"). */
export const supportLinkViewSchema = z.object({
  type: z.enum(SUPPORT_LINK_TYPES),
  id: uuidSchema,
  /** Order code, delivery number; null for deposits and withdrawals. */
  code: z.string().nullable(),
  state: z.string(),
  /** IRR amount for deposits and withdrawals; null otherwise. */
  amountIrr: integerStringSchema.nullable(),
});
export type SupportLinkView = z.infer<typeof supportLinkViewSchema>;

export const supportTicketSummarySchema = z.object({
  id: uuidSchema,
  number: z.string(),
  topic: z.enum(SUPPORT_TOPICS),
  subject: z.string(),
  status: z.enum(SUPPORT_TICKET_STATUSES),
  lastMessageAt: z.string(),
  createdAt: z.string(),
});
export type SupportTicketSummary = z.infer<typeof supportTicketSummarySchema>;
export const supportTicketListResponseSchema = z.object({ tickets: z.array(supportTicketSummarySchema), maxOpen: z.number().int() });
/** Answer to opening, replying to or closing a ticket. */
export const supportTicketSummaryResponseSchema = z.object({ ticket: supportTicketSummarySchema });

/** A message as the customer sees it (internal notes never reach the customer). */
export const supportMessageViewSchema = z.object({
  id: uuidSchema,
  author: z.enum(['customer', 'staff']),
  body: z.string(),
  createdAt: z.string(),
});
export const supportTicketResponseSchema = z.object({
  ticket: supportTicketSummarySchema.extend({ link: supportLinkViewSchema.nullable() }),
  messages: z.array(supportMessageViewSchema),
});
export type SupportTicketResponse = z.infer<typeof supportTicketResponseSchema>;

// Staff (AdminSupport)
export const STAFF_SUPPORT_TABS = ['open', 'mine', 'closed'] as const;
export const staffSupportListQuerySchema = z.object({
  tab: z.enum(STAFF_SUPPORT_TABS).default('open'),
  customerId: uuidSchema.optional(),
  q: z.string().trim().max(60).optional(),
});
/** OVERDUE: open and past its reply deadline (computed on the database clock). */
export const STAFF_SUPPORT_STATES = ['OPEN', 'OVERDUE', 'WAITING_CUSTOMER', 'CLOSED'] as const;
export const staffSupportRowSchema = z.object({
  id: uuidSchema,
  number: z.string(),
  topic: z.enum(SUPPORT_TOPICS),
  subject: z.string(),
  state: z.enum(STAFF_SUPPORT_STATES),
  customer: z.object({ id: uuidSchema, name: z.string().nullable() }),
  assignee: z.object({ id: uuidSchema, name: z.string() }).nullable(),
  lastMessageAt: z.string(),
});
export type StaffSupportRow = z.infer<typeof staffSupportRowSchema>;
export const staffSupportListResponseSchema = z.object({
  kpis: z.object({
    open: z.number().int(),
    overdue: z.number().int(),
    /** Average minutes to the first staff reply over the last 7 days; null with no replies. */
    avgFirstResponseMinutes: z.number().int().nullable(),
    targetMinutes: z.number().int(),
    closedToday: z.number().int(),
  }),
  counts: z.object({ open: z.number().int(), mine: z.number().int(), closed: z.number().int() }),
  tickets: z.array(staffSupportRowSchema),
});
export type StaffSupportList = z.infer<typeof staffSupportListResponseSchema>;
export const staffSupportMessageSchema = z.object({
  id: uuidSchema,
  author: z.enum(['customer', 'staff']),
  staffName: z.string().nullable(),
  internal: z.boolean(),
  body: z.string(),
  createdAt: z.string(),
});
export const staffSupportDetailSchema = z.object({
  ticket: staffSupportRowSchema.extend({
    customer: z.object({ id: uuidSchema, name: z.string().nullable(), level: z.enum(KYC_LEVELS) }),
    replyDueAt: z.string().nullable(),
    replyHours: z.number().int(),
    link: supportLinkViewSchema.nullable(),
    createdAt: z.string(),
  }),
  messages: z.array(staffSupportMessageSchema),
  /** Staff who may answer tickets (the assign menu). */
  agents: z.array(z.object({ id: uuidSchema, name: z.string() })),
});
export type StaffSupportDetail = z.infer<typeof staffSupportDetailSchema>;
export const staffSupportReplySchema = z.object({ body: supportTextSchema }).strict();
export const staffSupportAssignSchema = z.object({ staffId: uuidSchema.nullable() }).strict();
export const cannedReplySchema = z.object({ id: uuidSchema, title: z.string(), body: z.string(), active: z.boolean() });
export type CannedReply = z.infer<typeof cannedReplySchema>;
export const cannedReplyListResponseSchema = z.object({ replies: z.array(cannedReplySchema) });
export const cannedReplyCreateSchema = z
  .object({ title: z.string().trim().min(1).max(60), body: supportTextSchema })
  .strict();
export const cannedReplyUpdateSchema = z
  .object({ title: z.string().trim().min(1).max(60), body: supportTextSchema, active: z.boolean() })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to change' });

// ───────── Broadcasts (Phase 6 slice d, part 2: AdminBroadcast.dc.html) ─────────

/** In-app only for now; the board's SMS options are shown disabled (P6-34). */
export const BROADCAST_CHANNELS = ['IN_APP', 'HOME_BANNER'] as const;
export type BroadcastChannel = (typeof BROADCAST_CHANNELS)[number];
export const BROADCAST_AUDIENCES = ['ALL', 'GOLD_HOLDERS', 'LEVEL_3', 'NO_RECENT_TRADE'] as const;
export type BroadcastAudience = (typeof BROADCAST_AUDIENCES)[number];
export const BROADCAST_STATUSES = ['SCHEDULED', 'SENT', 'CANCELLED'] as const;
export const BROADCAST_TITLE_MAX = 80;
export const BROADCAST_BODY_MAX = 500;

export const broadcastCreateSchema = z
  .object({
    channel: z.enum(BROADCAST_CHANNELS),
    audience: z.enum(BROADCAST_AUDIENCES),
    title: z.string().trim().min(1).max(BROADCAST_TITLE_MAX),
    body: z.string().trim().min(1).max(BROADCAST_BODY_MAX),
    /** null sends it at once. */
    scheduledAt: z.string().datetime({ offset: true }).nullable(),
  })
  .strict();
export type BroadcastCreate = z.infer<typeof broadcastCreateSchema>;
export const broadcastActionSchema = z.object({}).strict();

export const staffBroadcastRowSchema = z.object({
  id: uuidSchema,
  channel: z.enum(BROADCAST_CHANNELS),
  audience: z.enum(BROADCAST_AUDIENCES),
  title: z.string(),
  body: z.string(),
  status: z.enum(BROADCAST_STATUSES),
  /** When it is (or was) due; the moment it was written for a message sent at once. */
  scheduledAt: z.string(),
  sentAt: z.string().nullable(),
  /** Customers it reached; null until it is sent. */
  recipients: z.number().int().nullable(),
  opened: z.number().int(),
  createdBy: z.string(),
});
export type StaffBroadcastRow = z.infer<typeof staffBroadcastRowSchema>;
export const staffBroadcastListSchema = z.object({
  /** Customers each group reaches now (blocked ones and those with news off are left out). */
  audiences: z.record(z.enum(BROADCAST_AUDIENCES), z.number().int()),
  noTradeDays: z.number().int(),
  bannerDays: z.number().int(),
  broadcasts: z.array(staffBroadcastRowSchema),
});
export type StaffBroadcastList = z.infer<typeof staffBroadcastListSchema>;

/** A message as the customer reads it. */
export const customerBroadcastSchema = z.object({ id: uuidSchema, title: z.string(), body: z.string(), sentAt: z.string() });
export type CustomerBroadcast = z.infer<typeof customerBroadcastSchema>;
export const customerBroadcastResponseSchema = z.object({ broadcast: customerBroadcastSchema });
export const homeBannerResponseSchema = z.object({ banner: customerBroadcastSchema.nullable() });

// Staff (AdminDelivery)
export const STAFF_DELIVERY_FILTERS = ['ALL', ...DELIVERY_STATUSES] as const;
export const staffDeliveryListQuerySchema = z.object({
  status: z.enum(STAFF_DELIVERY_FILTERS).default('ALL'),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type StaffDeliveryListQuery = z.infer<typeof staffDeliveryListQuerySchema>;

export const staffDeliveryRowSchema = deliveryViewSchema.extend({
  customer: z.object({ id: uuidSchema, name: z.string().nullable(), mobileMasked: z.string() }),
  /** REQUESTED and the safe has too few free bars of the size / coins to set aside now. */
  stockShort: z.boolean(),
});
export type StaffDeliveryRow = z.infer<typeof staffDeliveryRowSchema>;

export const staffDeliveryListSchema = z.object({
  deliveries: z.array(staffDeliveryRowSchema),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
  counts: z.object({
    ALL: z.number().int(),
    REQUESTED: z.number().int(),
    READY: z.number().int(),
    DELIVERED: z.number().int(),
    CANCELLED: z.number().int(),
  }),
  kpis: z.object({
    requested: z.number().int(),
    requestedShort: z.number().int(),
    ready: z.number().int(),
    nextReadySlot: z.string().nullable(),
    /** Delivered since the start of this Tehran month. */
    monthCount: z.number().int(),
    monthGoldMg: integerStringSchema,
    monthCoins: integerStringSchema,
  }),
});
export type StaffDeliveryList = z.infer<typeof staffDeliveryListSchema>;

export const staffDeliveryPieceSchema = z.object({
  id: uuidSchema,
  code: z.string(),
  kind: z.enum(['DELIVERY_BAR', 'COIN_BATCH']),
  status: z.string(),
  eq750Mg: integerStringSchema.nullable(),
  coinCount: integerStringSchema.nullable(),
  sealNumber: z.string().nullable(),
  location: z.string(),
});
export type StaffDeliveryPiece = z.infer<typeof staffDeliveryPieceSchema>;

export const staffDeliveryDetailSchema = z.object({
  delivery: staffDeliveryRowSchema.extend({
    /** What the customer still holds in the unit after this reservation (available balance). */
    customerAvailable: integerStringSchema,
    pieces: z.array(staffDeliveryPieceSchema),
    codeSentAt: z.string().nullable(),
    codeAttempts: z.number().int(),
    codeMaxAttempts: z.number().int(),
    preparedByName: z.string().nullable(),
    deliveredByName: z.string().nullable(),
    cancelReason: z.string().nullable(),
    hasReceipt: z.boolean(),
  }),
  /** FREE bars of exactly the size, or FREE sealed coin batches, to set aside (REQUESTED only). */
  candidates: z.array(staffDeliveryPieceSchema),
  gallery: deliveryGallerySchema,
  /** Slots staff may move the booking to. */
  days: z.array(deliveryDaySchema),
  /** OPEN OUTBOUND safe sessions (needed to split a coin batch and to hand over). */
  safeSessions: z.array(
    z.object({
      id: uuidSchema,
      note: z.string().nullable(),
      openerName: z.string().nullable(),
      confirmerName: z.string().nullable(),
      openedAt: z.string().nullable(),
    }),
  ),
});
export type StaffDeliveryDetail = z.infer<typeof staffDeliveryDetailSchema>;

export const staffDeliveryPrepareSchema = z
  .object({
    pieceIds: z.array(uuidSchema).min(1).max(100),
    /** Needed only when a coin batch must be split (an OPEN OUTBOUND safe session). */
    safeSessionId: uuidSchema.optional(),
    /** The new seal on the coins that go back into the safe after a split. */
    remainderSealNumber: z.string().trim().min(1).max(64).optional(),
  })
  .strict();
export type StaffDeliveryPrepare = z.infer<typeof staffDeliveryPrepareSchema>;
export const staffDeliveryRescheduleSchema = z.object({ slotStart: z.string().datetime() }).strict();
export const staffDeliveryCancelSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
export const staffDeliveryResendSchema = z.object({}).strict();
export const staffDeliveryHandOverSchema = z
  .object({
    safeSessionId: uuidSchema,
    code: z.string().regex(/^[0-9]{6}$/),
    /** The original national ID card was checked against the KYC photo. */
    idChecked: z.literal(true),
    receipt: z.object({ contentType: z.enum(['image/jpeg', 'image/png']), dataBase64: z.string().min(16).max(950_000) }),
  })
  .strict();
export type StaffDeliveryHandOver = z.infer<typeof staffDeliveryHandOverSchema>;

/** Staff view of the latest published row (both sides plus inputs). */
export const staffPublishedPriceSchema = z.object({
  id: uuidSchema,
  instrument: instrumentCodeSchema,
  midToman: integerStringSchema,
  buySpreadPpm: integerStringSchema,
  sellSpreadPpm: integerStringSchema,
  feePpm: integerStringSchema,
  customerBuyToman: integerStringSchema,
  customerSellToman: integerStringSchema,
  source: z.enum(PRICE_SOURCE_CODES),
  publishedAt: z.string(),
  expiresAt: z.string().nullable(),
  stale: z.boolean(),
});
export type StaffPublishedPrice = z.infer<typeof staffPublishedPriceSchema>;

export const sellCapacityViewSchema = z.object({
  instrument: instrumentCodeSchema,
  unit: z.enum(['XAU750_MG', 'EMAMI_PC']),
  vault: integerStringSchema,
  customerLiabilities: integerStringSchema,
  /** Metal promised to open BUY orders (P3-7). */
  openBuyOrders: integerStringSchema,
  capacity: integerStringSchema,
});
export type SellCapacityView = z.infer<typeof sellCapacityViewSchema>;

/** Spreads and fee that apply to one instrument (UI-21: per instrument since 025). */
export const instrumentSpreadFeeSchema = z.object({
  buySpreadPpm: integerStringSchema,
  sellSpreadPpm: integerStringSchema,
  feePpm: integerStringSchema,
});
export type InstrumentSpreadFee = z.infer<typeof instrumentSpreadFeeSchema>;

export const staffPricingViewSchema = z.object({
  instruments: z.array(
    z.object({
      instrument: instrumentCodeSchema,
      priceStepToman: integerStringSchema,
      settings: instrumentSpreadFeeSchema,
      latest: staffPublishedPriceSchema.nullable(),
      latestTick: z.object({ midToman: integerStringSchema, source: z.enum(PRICE_SOURCE_CODES), observedAt: z.string() }).nullable(),
      manual: z.object({ midToman: integerStringSchema, effectiveUntil: z.string() }).nullable(),
      capacity: sellCapacityViewSchema,
    }),
  ),
  settings: z.object({
    buySpreadPpm: integerStringSchema,
    sellSpreadPpm: integerStringSchema,
    feePpm: integerStringSchema,
    stalenessSeconds: z.number().int(),
    /** Spike filter: a tick moving more than this (ppm) within a minute is refused. */
    spikePpmPerMinute: z.number().int(),
    /** How long a customer quote stays valid (seconds). */
    quoteValiditySeconds: z.number().int(),
    /** How far a price set by hand may be from the price in force (ppm). */
    manualMaxMovePpm: z.number().int(),
    /** The largest spread or fee (ppm). */
    maxSpreadFeePpm: z.number().int(),
  }),
  now: z.string(),
});
export type StaffPricingView = z.infer<typeof staffPricingViewSchema>;

/** Today's mid (Tehran day), the last accepted tick of each hour, oldest first. */
export const staffPricingIntradaySchema = z.object({
  instrument: instrumentCodeSchema,
  points: z.array(z.object({ at: z.string(), midToman: integerStringSchema })),
});
export type StaffPricingIntraday = z.infer<typeof staffPricingIntradaySchema>;

export const PRICING_CHANGE_FIELDS = [
  'buySpreadPpm',
  'sellSpreadPpm',
  'feePpm',
  'stalenessSeconds',
  'spikePpmPerMinute',
  'quoteValiditySeconds',
  'manualMaxMovePpm',
  'maxSpreadFeePpm',
] as const;
export type PricingChangeField = (typeof PRICING_CHANGE_FIELDS)[number];
export const PRICING_CHANGE_STATES = ['PENDING', 'PUBLISHED', 'REJECTED', 'ACTIVE', 'EXPIRED'] as const;
export type PricingChangeState = (typeof PRICING_CHANGE_STATES)[number];

/** One row of AdminPricing's change history (an approval request about prices). */
export const staffPricingChangeSchema = z.object({
  id: uuidSchema,
  at: z.string(),
  kind: z.enum(['SPREAD_FEE', 'MANUAL_PRICE', 'RULE']),
  /** null = every instrument (a shared spread / fee change) or a rule. */
  instrument: instrumentCodeSchema.nullable(),
  fields: z.array(z.object({ field: z.enum(PRICING_CHANGE_FIELDS), from: integerStringSchema.nullable(), to: integerStringSchema })),
  manual: z.object({ midToman: integerStringSchema, effectiveUntil: z.string(), minutes: z.number().int() }).nullable(),
  makerName: z.string(),
  checkerName: z.string().nullable(),
  state: z.enum(PRICING_CHANGE_STATES),
});
export type StaffPricingChange = z.infer<typeof staffPricingChangeSchema>;

/** Everything the admin shell shows on every page (side menu badges, top bar). */
export const staffShellSchema = z.object({
  staff: z.object({ id: uuidSchema, displayName: z.string(), roleNameFa: z.string() }),
  counts: z.object({
    desk: z.number().int(),
    deposits: z.number().int(),
    withdrawals: z.number().int(),
    kyc: z.number().int(),
    approvals: z.number().int(),
    /** New delivery requests (REQUESTED). */
    delivery: z.number().int(),
    /** Support tickets waiting for a staff answer (OPEN). */
    support: z.number().int(),
  }),
  /** Off when the general manager switched the two-person rule off (P1-15). */
  twoPersonRequired: z.boolean(),
  market: z.object({ open: z.boolean(), closesAt: z.string().nullable(), nextOpenAt: z.string().nullable() }),
  prices: z.array(
    z.object({
      instrument: instrumentCodeSchema,
      customerBuyToman: integerStringSchema,
      customerSellToman: integerStringSchema,
      stale: z.boolean(),
    }),
  ),
});
export type StaffShell = z.infer<typeof staffShellSchema>;

export const pricingPublishSchema = z.object({
  /** Omitted = publish every enabled instrument. */
  instrument: instrumentCodeSchema.optional(),
});
export type PricingPublish = z.infer<typeof pricingPublishSchema>;

export const pricingPreviewQuerySchema = z.object({
  instrument: instrumentCodeSchema,
  midToman: z.string().regex(/^[1-9][0-9]{0,15}$/),
  buySpreadPpm: ppmStringSchema,
  sellSpreadPpm: ppmStringSchema,
});

/** UPDATE_SPREAD_FEE approval payload. At least one figure must be present. */
export const updateSpreadFeePayloadSchema = z
  .object({
    buySpreadPpm: ppmStringSchema.optional(),
    sellSpreadPpm: ppmStringSchema.optional(),
    feePpm: ppmStringSchema.optional(),
    /** When set, republish this instrument from the latest fresh tick inside the approval. */
    instrumentCode: instrumentCodeSchema.optional(),
    /** When set, the figures apply to this instrument only; otherwise to every instrument. */
    scope: instrumentCodeSchema.optional(),
  })
  .refine((p) => p.buySpreadPpm !== undefined || p.sellSpreadPpm !== undefined || p.feePpm !== undefined, {
    message: 'at least one of buySpreadPpm, sellSpreadPpm, feePpm is required',
  });
export type UpdateSpreadFeePayload = z.infer<typeof updateSpreadFeePayloadSchema>;

/** SET_MANUAL_PRICE approval payload. */
export const setManualPricePayloadSchema = z.object({
  instrumentCode: instrumentCodeSchema,
  midToman: z.string().regex(/^[1-9][0-9]{0,15}$/),
  effectiveUntil: z.string().datetime({ offset: true }),
});
export type SetManualPricePayload = z.infer<typeof setManualPricePayloadSchema>;

export const KILL_SCOPES = ['GLOBAL', 'INSTRUMENT_SIDE'] as const;
export const MARKET_CLOSED_REASONS = ['HOURS', 'HOLIDAY', 'GLOBAL_KILL'] as const;

export const killSwitchViewSchema = z.object({
  scope: z.enum(KILL_SCOPES),
  instrument: instrumentCodeSchema.nullable(),
  side: tradeSideSchema.nullable(),
  reason: z.string().nullable(),
  setAt: z.string(),
});

export const marketStatusSchema = z.object({
  open: z.boolean(),
  closedReason: z.enum(MARKET_CLOSED_REASONS).nullable(),
  /** End of the current session (open) or null. */
  closesAt: z.string().nullable(),
  /** Start of the next session (closed) or null when none within the look-ahead window. */
  nextOpenAt: z.string().nullable(),
  messageFa: z.string().nullable(),
  /** Calendar extras for the current session (e.g. Friday), integer strings. */
  extraSpreadPpm: integerStringSchema.nullable(),
  orderCapMg: integerStringSchema.nullable(),
  /** Every instrument/side currently disabled (global kill disables all of them). */
  disabledSides: z.array(z.object({ instrument: instrumentCodeSchema, side: tradeSideSchema })),
  now: z.string(),
});
export type MarketStatus = z.infer<typeof marketStatusSchema>;
export const marketStatusResponseSchema = z.object({ market: marketStatusSchema });

export const setKillSwitchSchema = z.discriminatedUnion('scope', [
  z.object({ scope: z.literal('GLOBAL'), enabled: z.boolean(), reason: z.string().min(1).max(500).optional() }),
  z.object({
    scope: z.literal('INSTRUMENT_SIDE'),
    instrument: instrumentCodeSchema,
    side: tradeSideSchema,
    enabled: z.boolean(),
    reason: z.string().min(1).max(500).optional(),
  }),
]);
export type SetKillSwitch = z.infer<typeof setKillSwitchSchema>;

export const staffMarketPatchSchema = z
  .object({
    kill: setKillSwitchSchema.optional(),
    closedMessageFa: z.string().min(1).max(500).optional(),
  })
  .refine((p) => p.kill !== undefined || p.closedMessageFa !== undefined, { message: 'nothing to change' });
export type StaffMarketPatch = z.infer<typeof staffMarketPatchSchema>;

const hhmmSchema = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'must be HH:MM');

export const specialDayUpsertSchema = z
  .object({
    /** Tehran calendar day, Gregorian `yyyy-mm-dd`. */
    day: calendarDaySchema,
    kind: z.enum(['HOLIDAY', 'SPECIAL']),
    openTime: hhmmSchema.optional(),
    closeTime: hhmmSchema.optional(),
    extraSpreadPpm: ppmStringSchema.optional(),
    orderCapMg: z.string().regex(/^[1-9][0-9]{0,12}$/).optional(),
    messageFa: z.string().min(1).max(500).optional(),
  })
  .refine((d) => (d.openTime === undefined) === (d.closeTime === undefined), { message: 'openTime and closeTime go together' })
  .refine((d) => d.openTime === undefined || d.closeTime === undefined || d.openTime < d.closeTime, {
    message: 'openTime must be before closeTime',
  });
export type SpecialDayUpsert = z.infer<typeof specialDayUpsertSchema>;

export const specialDayViewSchema = z.object({
  id: uuidSchema,
  day: z.string(),
  kind: z.enum(['HOLIDAY', 'SPECIAL']),
  openTime: z.string().nullable(),
  closeTime: z.string().nullable(),
  extraSpreadPpm: integerStringSchema.nullable(),
  orderCapMg: integerStringSchema.nullable(),
  messageFa: z.string().nullable(),
});
export type SpecialDayView = z.infer<typeof specialDayViewSchema>;

export const WEEKDAY_CODES = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'] as const;

export const tradingHoursViewSchema = z.object({
  timezone: z.string(),
  weekly: z.array(
    z.object({
      day: z.enum(WEEKDAY_CODES),
      sessions: z.array(
        z.object({
          open: z.string(),
          close: z.string(),
          extraSpreadPpm: integerStringSchema.nullable(),
          orderCapMg: integerStringSchema.nullable(),
        }),
      ),
    }),
  ),
  closedOnOfficialHolidays: z.boolean(),
});
export type TradingHoursView = z.infer<typeof tradingHoursViewSchema>;

export const staffMarketViewSchema = z.object({
  status: marketStatusSchema,
  kills: z.array(killSwitchViewSchema),
  closedMessageFa: z.string(),
  tradingHours: tradingHoursViewSchema,
  specialDays: z.array(specialDayViewSchema),
});
export type StaffMarketView = z.infer<typeof staffMarketViewSchema>;

// ---------------------------------------------------------------------------
// Phase 3: quotes
// ---------------------------------------------------------------------------

export const QUOTE_INPUT_MODES = ['TOMAN', 'QUANTITY'] as const;
export const QUOTE_STATUSES = ['ISSUED', 'CONSUMED', 'EXPIRED'] as const;

/** mg of 750-equivalent gold (GOLD_750) or whole coins (EMAMI_COIN). */
export const quoteQuantitySchema = z.string().regex(/^[1-9][0-9]{0,12}$/, 'must be a positive integer quantity');

/**
 * Quote request. Only preview inputs: the server computes price, fee and totals.
 * SELL is by quantity only (plan §3).
 */
export const createQuoteSchema = z
  .discriminatedUnion('inputMode', [
    z.object({
      instrument: instrumentCodeSchema,
      side: tradeSideSchema,
      inputMode: z.literal('TOMAN'),
      amountToman: tomanAmountSchema,
    }),
    z.object({
      instrument: instrumentCodeSchema,
      side: tradeSideSchema,
      inputMode: z.literal('QUANTITY'),
      quantity: quoteQuantitySchema,
    }),
  ])
  .refine((q) => !(q.side === 'SELL' && q.inputMode === 'TOMAN'), { message: 'SELL quotes are by quantity', path: ['inputMode'] });
export type CreateQuote = z.infer<typeof createQuoteSchema>;

export const quoteViewSchema = z.object({
  id: uuidSchema,
  humanCode: z.string(),
  instrument: instrumentCodeSchema,
  side: tradeSideSchema,
  inputMode: z.enum(QUOTE_INPUT_MODES),
  status: z.enum(QUOTE_STATUSES),
  /** Locked customer price, Toman per gram / per coin (calendar extra included). */
  priceToman: integerStringSchema,
  feePpm: integerStringSchema,
  quantity: integerStringSchema,
  notionalIrr: integerStringSchema,
  feeIrr: integerStringSchema,
  /** Whole-Toman fee for display, ceil(feeIrr / 10). */
  feeToman: integerStringSchema,
  /** BUY: what the customer pays. SELL: what the customer receives. */
  totalIrr: integerStringSchema,
  expiresAt: z.string(),
  createdAt: z.string(),
  /** Server clock, for the countdown. */
  now: z.string(),
});
export type QuoteView = z.infer<typeof quoteViewSchema>;
export const quoteResponseSchema = z.object({ quote: quoteViewSchema });

/**
 * Read-only trade terms for the order form preview (`GET /v1/quotes/terms`). Every figure is the
 * server's current value; the quote issued at confirm stays authoritative.
 */
export const tradeTermsQuerySchema = z.object({ instrument: instrumentCodeSchema, side: tradeSideSchema });
export const tradeTermsViewSchema = z.object({
  instrument: instrumentCodeSchema,
  side: tradeSideSchema,
  /** The side price a quote would lock right now (calendar extra included), Toman per gram / per coin. */
  priceToman: integerStringSchema,
  feePpm: integerStringSchema,
  /** `instruments.min_order`: milligrams for gold, coins for Emami. */
  minQuantity: integerStringSchema,
  /** `trading.min_notional_toman`: quantity × price, before fee. */
  minNotionalToman: integerStringSchema,
  quoteValiditySeconds: z.number().int(),
  /** `trading.desk_review_window_seconds`: how long a submitted order may wait for the desk. */
  reviewWindowSeconds: z.number().int(),
  stale: z.boolean(),
  now: z.string(),
});
export type TradeTermsView = z.infer<typeof tradeTermsViewSchema>;
export const tradeTermsResponseSchema = z.object({ terms: tradeTermsViewSchema });

// ---------------------------------------------------------------------------
// Phase 3: orders (OMS) and the desk
// ---------------------------------------------------------------------------

export const ORDER_STATES = [
  'PENDING_REVIEW',
  'CLAIMED',
  'APPROVING',
  'COMPLETED',
  'REJECTED',
  'EXPIRED',
  'FAILED',
  'MANUAL_REVIEW',
] as const;
export type OrderStateCode = (typeof ORDER_STATES)[number];

export const ORDER_REJECT_REASONS = ['PRICE_MOVE', 'CAPACITY_OR_LIQUIDITY', 'ACCOUNT_RESTRICTION', 'SUSPECTED_FRAUD', 'OTHER'] as const;
export type OrderRejectReasonCode = (typeof ORDER_REJECT_REASONS)[number];

/** What the customer sees: desk-internal states collapse into one waiting state (plan §2). */
export const CUSTOMER_ORDER_STATUSES = ['PENDING', 'COMPLETED', 'FAILED', 'UNDER_REVIEW'] as const;
export type CustomerOrderStatus = (typeof CUSTOMER_ORDER_STATUSES)[number];

/** Customer-safe outcome family for a failed order (fraud/restriction reasons are never shown). */
export const ORDER_OUTCOME_REASONS = ['PRICE_MOVE', 'CAPACITY', 'EXPIRED', 'OTHER'] as const;
export type OrderOutcomeReason = (typeof ORDER_OUTCOME_REASONS)[number];

/** Order submit: the quote is the only input; every figure comes from it server-side. */
export const submitOrderSchema = z.object({ quoteId: uuidSchema });
export type SubmitOrder = z.infer<typeof submitOrderSchema>;

export const orderViewSchema = z.object({
  id: uuidSchema,
  humanCode: z.string(),
  instrument: instrumentCodeSchema,
  side: tradeSideSchema,
  status: z.enum(CUSTOMER_ORDER_STATUSES),
  outcomeReason: z.enum(ORDER_OUTCOME_REASONS).nullable(),
  priceToman: integerStringSchema,
  feePpm: integerStringSchema,
  quantity: integerStringSchema,
  notionalIrr: integerStringSchema,
  feeIrr: integerStringSchema,
  feeToman: integerStringSchema,
  /** BUY: what the customer pays. SELL: what the customer receives. */
  totalIrr: integerStringSchema,
  reviewDeadline: z.string(),
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
  /** Server clock, for the pending countdown. */
  now: z.string(),
});
export type OrderView = z.infer<typeof orderViewSchema>;
export const orderResponseSchema = z.object({ order: orderViewSchema });
export const orderListResponseSchema = z.object({ orders: z.array(orderViewSchema) });

export const deskOrderViewSchema = z.object({
  id: uuidSchema,
  humanCode: z.string(),
  customerId: uuidSchema,
  customerName: z.string().nullable(),
  kycLevel: z.enum(KYC_LEVELS),
  instrument: instrumentCodeSchema,
  side: tradeSideSchema,
  state: z.enum(ORDER_STATES),
  quantity: integerStringSchema,
  priceToman: integerStringSchema,
  referenceMidToman: integerStringSchema,
  feePpm: integerStringSchema,
  notionalIrr: integerStringSchema,
  feeIrr: integerStringSchema,
  totalIrr: integerStringSchema,
  reviewDeadline: z.string(),
  claimedBy: uuidSchema.nullable(),
  claimedByName: z.string().nullable(),
  claimedAt: z.string().nullable(),
  decidedBy: uuidSchema.nullable(),
  rejectReasonCode: z.enum(ORDER_REJECT_REASONS).nullable(),
  /** Failed auto-approval gates (`OVER_AUTO_CAP`, `PRICE_MOVE`, …) plus `adverseMovePpm` at submit. */
  riskFlags: z.record(z.string(), z.union([z.boolean(), z.string()])),
  autoApproved: z.boolean(),
  /** Adverse move of the current mid against the locked reference mid, ppm (company's loss side). */
  adverseMovePpm: integerStringSchema.nullable(),
  withinTolerance: z.boolean().nullable(),
  version: z.number().int(),
  createdAt: z.string(),
  /** Who decided (null for the system: auto-approval or expiry) and when. */
  decidedByName: z.string().nullable(),
  decidedAt: z.string().nullable(),
  /** The customer's completed orders so far, and when the account was opened (AdminDesk "14 trades in 6 months"). */
  customerTrades: z.number().int(),
  customerSince: z.string(),
});
export type DeskOrderView = z.infer<typeof deskOrderViewSchema>;

export const deskQueueSchema = z.object({
  orders: z.array(deskOrderViewSchema),
  /** Recent decisions (newest first) for the "تصمیم‌های اخیر" table. */
  recent: z.array(deskOrderViewSchema),
  strip: z.object({
    capacity: z.array(sellCapacityViewSchema),
    freeLiquidityIrr: integerStringSchema,
    /** Company money still in the customer-funds account: a customer's sale is paid from it first. */
    customerFundsExcessIrr: integerStringSchema,
    /** Below this, a customer's sale needs `approve_below_cash_floor` (P6-60). */
    liquidityFloorIrr: integerStringSchema,
    priceTolerancePpm: integerStringSchema,
    autoApprovalCapMg: integerStringSchema,
    autoApprovalCapCoins: integerStringSchema,
    reviewWindowSeconds: z.number().int(),
    /** P4-7: when true the desk header is red and auto-approval is off. */
    exposureBreached: z.boolean(),
    /** The newest published gold price (mid, its source and when). */
    goldMid: z.object({ midToman: integerStringSchema, source: z.enum(PRICE_SOURCE_CODES), publishedAt: z.string() }).nullable(),
    /** The company's open gold position against its hedging band (mg). */
    goldOpen: z.object({ open: integerStringSchema.nullable(), band: integerStringSchema.nullable(), inBand: z.boolean().nullable() }),
    /** `trading.supervisory_enabled`: approvals are reported to the supervisory system. */
    supervisoryEnabled: z.boolean(),
  }),
  now: z.string(),
});
export type DeskQueue = z.infer<typeof deskQueueSchema>;

export const deskRejectSchema = z.object({
  reason: z.enum(ORDER_REJECT_REASONS),
  note: z.string().min(1).max(1000).optional(),
});
export type DeskReject = z.infer<typeof deskRejectSchema>;

export const deskHandoverSchema = z.object({ toStaffId: uuidSchema });
export type DeskHandover = z.infer<typeof deskHandoverSchema>;

// ---------------------------------------------------------------------------
// Phase 3: staff orders list / detail (AdminOrders, AdminOrderDetail) and the dashboard
// ---------------------------------------------------------------------------

const tehranDaySchema = calendarDaySchema;

/** Filter families shown as tabs on AdminOrders. */
export const STAFF_ORDER_BUCKETS = ['DESK', 'COMPLETED', 'NOT_DONE', 'MANUAL_REVIEW'] as const;
export type StaffOrderBucket = (typeof STAFF_ORDER_BUCKETS)[number];

export const staffOrderListQuerySchema = z.object({
  state: z.enum(ORDER_STATES).optional(),
  bucket: z.enum(STAFF_ORDER_BUCKETS).optional(),
  side: tradeSideSchema.optional(),
  instrument: instrumentCodeSchema.optional(),
  /** Tehran calendar days (inclusive), Gregorian. */
  from: tehranDaySchema.optional(),
  to: tehranDaySchema.optional(),
  /** `SG-…` order code or a customer id. */
  q: z.string().min(1).max(64).optional(),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type StaffOrderListQuery = z.infer<typeof staffOrderListQuerySchema>;

/**
 * AdminAudit: sections group audit actions by their code prefix. A code belongs to the first
 * section whose `include` prefix it starts with and whose `exclude` prefixes it does not.
 */
export const AUDIT_SECTIONS = [
  'login',
  'staff',
  'desk',
  'pricing',
  'deposit',
  'withdrawal',
  'vault',
  'settings',
  'kyc',
  'customers',
  'hedging',
  'reconciliation',
  'finance',
  'approvals',
  'other',
] as const;
export type AuditSection = (typeof AUDIT_SECTIONS)[number];
export const AUDIT_SECTION_PREFIXES: Readonly<Record<Exclude<AuditSection, 'other'>, readonly string[]>> = {
  login: ['staff.login', 'staff.locked', 'staff.logout'],
  staff: ['staff.'],
  desk: ['order.', 'desk.'],
  pricing: ['pricing.'],
  deposit: ['deposit.'],
  withdrawal: ['withdrawal.', 'payout_batch.'],
  vault: ['safe.', 'vault_count.', 'inventory.'],
  settings: ['setting.', 'market.', 'two_person_rule.'],
  kyc: ['kyc.'],
  customers: ['customer.', 'bank_instrument.', 'wallet.'],
  hedging: ['hedge.', 'counterparty.', 'counterparty_statement.'],
  reconciliation: ['reconciliation.', 'business_day.', 'bank_statement.', 'ledger.'],
  finance: ['finance.', 'expense.', 'capital.', 'treasury.', 'report.'],
  approvals: ['approval.'],
};

export function auditSectionOf(action: string): AuditSection {
  for (const section of AUDIT_SECTIONS) {
    if (section === 'other') break;
    if (section === 'staff' && AUDIT_SECTION_PREFIXES.login.some((p) => action.startsWith(p))) continue;
    if (AUDIT_SECTION_PREFIXES[section].some((p) => action.startsWith(p))) return section;
  }
  return 'other';
}

export const staffAuditQuerySchema = z.object({
  /** Tehran calendar days (inclusive), Gregorian. */
  from: tehranDaySchema.optional(),
  to: tehranDaySchema.optional(),
  actorId: uuidSchema.optional(),
  section: z.enum(AUDIT_SECTIONS).optional(),
  q: z.string().trim().min(1).max(64).optional(),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type StaffAuditQuery = z.infer<typeof staffAuditQuerySchema>;

export const staffAuditEventSchema = z.object({
  seq: z.string(),
  createdAt: z.string(),
  actorType: z.enum(['customer', 'staff', 'system', 'anonymous']),
  actorId: z.string().nullable(),
  /** The staff member's display name; null for the system, customers and anonymous callers. */
  actorName: z.string().nullable(),
  action: z.string(),
  section: z.enum(AUDIT_SECTIONS),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  before: z.unknown(),
  after: z.unknown(),
  ip: z.string().nullable(),
});
export type StaffAuditEvent = z.infer<typeof staffAuditEventSchema>;

export const staffAuditListSchema = z.object({
  total: z.number().int().nonnegative(),
  events: z.array(staffAuditEventSchema),
  /** Staff who can be picked in the "who" filter. */
  staff: z.array(z.object({ id: uuidSchema, name: z.string() })),
});
export type StaffAuditList = z.infer<typeof staffAuditListSchema>;

export const staffOrderRowSchema = deskOrderViewSchema.extend({
  decidedByName: z.string().nullable(),
  decidedAt: z.string().nullable(),
  journalId: uuidSchema.nullable(),
  /** "+98912***4510", as in the customer directory (AdminOrders shows it under the name). */
  customerMobileMasked: z.string(),
});
export type StaffOrderRow = z.infer<typeof staffOrderRowSchema>;

export const staffOrderListSchema = z.object({
  orders: z.array(staffOrderRowSchema),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
  /** Counts per tab for the same filters (state/bucket ignored). */
  counts: z.object({ all: z.number().int(), DESK: z.number().int(), COMPLETED: z.number().int(), NOT_DONE: z.number().int(), MANUAL_REVIEW: z.number().int() }),
  /** The AdminOrders cards, for the same filters (every state unless named). */
  kpis: z.object({
    /** Completed value (Rial, sum of totals) and completed BUY / SELL counts. */
    completedValueIrr: integerStringSchema,
    completedBuys: z.number().int(),
    completedSells: z.number().int(),
    /** All orders per side. */
    buys: z.number().int(),
    sells: z.number().int(),
    /** Completed gold quantity per side (mg). */
    completedBuyMg: integerStringSchema,
    completedSellMg: integerStringSchema,
    rejected: z.number().int(),
    expired: z.number().int(),
    failed: z.number().int(),
    /** Sent to manual review because the supervisory system did not confirm (`escalate`, `supervisory_unconfirmed`). */
    supervisoryEscalations: z.number().int(),
  }),
});
export type StaffOrderList = z.infer<typeof staffOrderListSchema>;

export const orderTimelineEventSchema = z.object({
  kind: z.string(),
  actorType: z.enum(['customer', 'staff', 'system']),
  actorName: z.string().nullable(),
  data: z.record(z.string(), z.json()),
  createdAt: z.string(),
});

export const ledgerPreviewLineSchema = z.object({
  ownerType: z.enum(['customer', 'company']),
  accountKind: z.string(),
  unit: z.enum(['IRR', 'XAU750_MG', 'EMAMI_PC']),
  side: z.enum(['debit', 'credit']),
  amount: integerStringSchema,
});

export const orderJournalSchema = z.object({
  id: uuidSchema,
  humanNumber: integerStringSchema,
  type: z.string(),
  createdAt: z.string(),
  lines: z.array(ledgerPreviewLineSchema),
});

export const staffOrderDetailSchema = z.object({
  order: staffOrderRowSchema,
  rejectNote: z.string().nullable(),
  quote: z.object({ id: uuidSchema, humanCode: z.string(), inputMode: z.enum(QUOTE_INPUT_MODES), createdAt: z.string(), expiresAt: z.string() }),
  timeline: z.array(orderTimelineEventSchema),
  /** Every journal caused by the order (hold, settlement or release), oldest first. */
  journals: z.array(orderJournalSchema),
  supervisoryEnabled: z.boolean(),
  /** The customer's Idempotency-Key for the submit; null once the key row is gone. */
  idempotencyKey: uuidSchema.nullable(),
  /** The customer's available balances now (AdminOrderDetail customer card). */
  wallet: z.object({ irr: integerStringSchema, goldMg: integerStringSchema, coins: integerStringSchema }),
  /**
   * What the desk saw when it approved (snapshot written with the approve event); null when no
   * desk approval happened, or for approvals recorded before the snapshot existed.
   */
  approvalChecks: z
    .object({
      adverseMovePpm: integerStringSchema.nullable(),
      tolerancePpm: integerStringSchema.nullable(),
      outOfTolerance: z.boolean(),
      /** BUY: company metal free to settle it (vault less customer liabilities), mg or coins. */
      capacity: integerStringSchema.nullable(),
      /** SELL: free company cash (Rial). */
      freeLiquidityIrr: integerStringSchema.nullable(),
    })
    .nullable(),
  /** Internal staff notes, oldest first; never shown to the customer. */
  notes: z.array(z.object({ authorName: z.string().nullable(), text: z.string(), createdAt: z.string() })),
});
export type StaffOrderDetail = z.infer<typeof staffOrderDetailSchema>;

export const staffOrderNoteSchema = z.object({ text: z.string().trim().min(1).max(1000) });
export type StaffOrderNote = z.infer<typeof staffOrderNoteSchema>;

/** P4-7: reasons an exposure / hedge-book limit stops OMS auto-approval. */
export const EXPOSURE_BREACH_REASONS = [
  'GOLD_BAND',
  'COIN_BAND',
  'MAX_LONG',
  'MAX_SHORT',
  'MAX_EXPOSURE_TOMAN',
  'MAX_OPEN_HOURS',
] as const;
export type ExposureBreachReason = (typeof EXPOSURE_BREACH_REASONS)[number];

/** A company metal position on the dashboard (P5-33): what it owns, and its open position against the band. */
const dashboardPositionSchema = z.object({
  /** Vault less customer liabilities (as P5-28 g); mg for gold, pieces for coins. */
  companyOwned: integerStringSchema,
  /** economic net − target; null while no target is set. */
  open: integerStringSchema.nullable(),
  target: integerStringSchema.nullable(),
  band: integerStringSchema.nullable(),
  inBand: z.boolean().nullable(),
});

/** Dashboard alerts (P5-33); each is read live from existing records, nothing is stored. */
export const DASHBOARD_ALERT_CODES = [
  'SEGREGATION_SHORTFALL',
  'LEDGER_FINDINGS_OPEN',
  'COUNT_DIFF_OPEN',
  'EXPOSURE_BREACHED',
  'DAY_NOT_CLOSED',
  'DEPOSIT_CARD_UNVERIFIED',
  'PRICE_SOURCE_FALLBACK',
  'VAULT_COUNT_PENDING',
] as const;
export type DashboardAlertCode = (typeof DASHBOARD_ALERT_CODES)[number];

export const dashboardAlertSchema = z.discriminatedUnion('code', [
  z.object({ code: z.literal('SEGREGATION_SHORTFALL'), shortfallIrr: integerStringSchema }),
  z.object({ code: z.literal('LEDGER_FINDINGS_OPEN'), count: z.number().int() }),
  z.object({ code: z.literal('COUNT_DIFF_OPEN'), count: z.number().int() }),
  z.object({
    code: z.literal('EXPOSURE_BREACHED'),
    reasons: z.array(z.enum(EXPOSURE_BREACH_REASONS)),
    goldOpenMg: integerStringSchema.nullable(),
    goldBandMg: integerStringSchema.nullable(),
  }),
  /** P5-16: the oldest day still not closed after noon of the next day, and how many such days. */
  z.object({ code: z.literal('DAY_NOT_CLOSED'), businessDate: z.string(), days: z.number().int() }),
  z.object({
    /** A pending deposit whose card owner could not be confirmed (a mismatch is rejected automatically, P2). */
    code: z.literal('DEPOSIT_CARD_UNVERIFIED'),
    depositId: uuidSchema,
    trackingNumber: z.string(),
    customerName: z.string().nullable(),
    amountIrr: integerStringSchema,
  }),
  /** Gold prices published today from a source other than the primary feed, first and last time. */
  z.object({ code: z.literal('PRICE_SOURCE_FALLBACK'), source: z.enum(PRICE_SOURCE_CODES), from: z.string(), to: z.string(), count: z.number().int() }),
  z.object({ code: z.literal('VAULT_COUNT_PENDING') }),
]);
export type DashboardAlert = z.infer<typeof dashboardAlertSchema>;

export const staffDashboardSchema = z.object({
  queues: z.object({
    deskOpen: z.number().int(),
    manualReview: z.number().int(),
    nearestDeadline: z.string().nullable(),
    depositsPending: z.number().int(),
    /** Sum of the pending deposits (Rial). */
    depositsPendingIrr: integerStringSchema,
    withdrawalsPending: z.number().int(),
    withdrawalsPendingIrr: integerStringSchema,
    kycPending: z.number().int(),
    kycOldestAt: z.string().nullable(),
    approvalsPending: z.number().int(),
    approvalsOldestAt: z.string().nullable(),
    /** Delivery requests waiting to be set aside (REQUESTED). */
    deliveriesNew: z.number().int(),
    /** Support tickets waiting for a staff answer (OPEN), and those past their reply deadline. */
    ticketsOpen: z.number().int(),
    ticketsOverdue: z.number().int(),
  }),
  market: marketStatusSchema,
  kills: z.array(killSwitchViewSchema),
  capacity: z.array(
    sellCapacityViewSchema.extend({
      /** vault / customer liabilities in ppm (1,000,000 = 100%); null when there are no liabilities. */
      coveragePpm: integerStringSchema.nullable(),
    }),
  ),
  positions: z.object({ gold: dashboardPositionSchema, coins: dashboardPositionSchema }),
  freeLiquidityIrr: integerStringSchema,
  /**
   * Today in Tehran (P5-33). Orders placed count by when they were placed; completed figures count by
   * their journal, reversed journals excluded, as in the reports (P5-31) and finance (P5-11).
   */
  today: z.object({
    date: z.string(),
    orders: z.number().int(),
    buys: z.number().int(),
    sells: z.number().int(),
    autoApproved: z.number().int(),
    rejected: z.number().int(),
    expired: z.number().int(),
    completed: z.number().int(),
    completedValueIrr: integerStringSchema,
    customerBuyMg: integerStringSchema,
    customerSellMg: integerStringSchema,
    coinBuys: integerStringSchema,
    coinSells: integerStringSchema,
    spreadIrr: integerStringSchema,
    commissionIrr: integerStringSchema,
    /** Mean seconds from placing to a desk decision, over orders a person decided today; null if none. */
    avgDeskDecisionSeconds: z.number().int().nullable(),
  }),
  /** The gold price today: the last published mid of each Tehran hour, and the price now. */
  goldPrice: z.object({
    hourly: z.array(z.object({ at: z.string(), midToman: integerStringSchema })),
    latest: z
      .object({
        midToman: integerStringSchema,
        customerBuyToman: integerStringSchema,
        customerSellToman: integerStringSchema,
        source: z.enum(PRICE_SOURCE_CODES),
        publishedAt: z.string(),
      })
      .nullable(),
  }),
  alerts: z.array(dashboardAlertSchema),
  /** P4-7: exposure / hedge limits breached — desk header turns red. */
  exposureBreached: z.boolean(),
  exposureBreachReasons: z.array(z.enum(EXPOSURE_BREACH_REASONS)),
  now: z.string(),
});
export type StaffDashboard = z.infer<typeof staffDashboardSchema>;

// ---------------------------------------------------------------------------
// Phase 3: server-sent events (P3-11)
// ---------------------------------------------------------------------------

/** Event names on `GET /v1/stream` (customer) and `GET /v1/staff/stream` (staff). */
export const STREAM_EVENT_TYPES = ['price', 'order', 'desk', 'ping'] as const;
export type StreamEventType = (typeof STREAM_EVENT_TYPES)[number];

export const priceStreamEventSchema = z.object({
  instrument: instrumentCodeSchema,
  customerBuyToman: integerStringSchema,
  customerSellToman: integerStringSchema,
  publishedAt: z.string(),
});
/** Customer stream: only the signed-in customer's own orders, customer-safe status. */
export const orderStreamEventSchema = z.object({
  orderId: uuidSchema,
  status: z.enum(CUSTOMER_ORDER_STATUSES),
  outcomeReason: z.enum(ORDER_OUTCOME_REASONS).nullable(),
});
/** Staff stream: something changed in the desk queue; clients refetch. */
export const deskStreamEventSchema = z.object({ orderId: uuidSchema, event: z.string() });

// ---------------------------------------------------------------------------
// Phase 4 slice 1: inventory, dual-control safe, daily count (AdminTreasury)
// ---------------------------------------------------------------------------

export const PIECE_KINDS = ['MELTED', 'DELIVERY_BAR', 'COIN_BATCH', 'HEDGE_IN_TRANSIT'] as const;
export type PieceKind = (typeof PIECE_KINDS)[number];
export const PIECE_STATUSES = ['IN_TRANSIT', 'FREE', 'RESERVED_DELIVERY', 'DELIVERED', 'CONVERTED'] as const;
export type PieceStatus = (typeof PIECE_STATUSES)[number];
/** Filter tabs on AdminTreasury (همه / آبشده / شمش تحویل / سکه / در راه). */
export const PIECE_FILTERS = ['ALL', 'MELTED', 'DELIVERY_BAR', 'COIN_BATCH', 'IN_TRANSIT'] as const;
export type PieceFilter = (typeof PIECE_FILTERS)[number];
export const SAFE_PURPOSES = ['COUNT', 'INTAKE', 'OUTBOUND', 'INSPECT'] as const;
export type SafePurpose = (typeof SAFE_PURPOSES)[number];
export const SAFE_STATES = ['AWAITING_CONFIRM', 'OPEN', 'CLOSED', 'CANCELLED'] as const;
export const VAULT_COUNT_STATES = ['OPEN', 'AWAITING_CONFIRM', 'COMPLETED', 'CANCELLED'] as const;

const positiveIntegerStringSchema = z.string().regex(/^[1-9][0-9]{0,15}$/, 'must be a positive integer');
const nonNegativeIntegerStringSchema = z.string().regex(/^(0|[1-9][0-9]{0,15})$/, 'must be a non-negative integer');
const shortTextSchema = z.string().trim().min(1).max(100);

export const inventoryPieceViewSchema = z.object({
  id: uuidSchema,
  code: z.string(),
  kind: z.enum(PIECE_KINDS),
  status: z.enum(PIECE_STATUSES),
  scaleWeightMg: integerStringSchema.nullable(),
  purityPpt: integerStringSchema.nullable(),
  eq750Mg: integerStringSchema.nullable(),
  coinCount: integerStringSchema.nullable(),
  assayCode: z.string().nullable(),
  lab: z.string().nullable(),
  sealNumber: z.string().nullable(),
  location: z.string(),
  reservedForDeliveryId: uuidSchema.nullable(),
  /** H- pieces: the counterparty of the hedge trade the gold comes from. */
  sourceName: z.string().nullable(),
  /** Counts toward physical T (P4-1): assayed / sealed and FREE or RESERVED_DELIVERY. */
  backing: z.boolean(),
  version: z.number().int(),
  createdAt: z.string(),
});
export type InventoryPieceView = z.infer<typeof inventoryPieceViewSchema>;

export const inventoryPieceListQuerySchema = z.object({
  filter: z.enum(PIECE_FILTERS).default('ALL'),
  status: z.enum(PIECE_STATUSES).optional(),
  /** Piece code or assay / seal mark (AdminTreasury search). */
  q: z.string().trim().max(32).optional(),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type InventoryPieceListQuery = z.infer<typeof inventoryPieceListQuerySchema>;

export const inventoryPieceListSchema = z.object({
  pieces: z.array(inventoryPieceViewSchema),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
  counts: z.object({ ALL: z.number().int(), MELTED: z.number().int(), DELIVERY_BAR: z.number().int(), COIN_BATCH: z.number().int(), IN_TRANSIT: z.number().int() }),
});
export type InventoryPieceList = z.infer<typeof inventoryPieceListSchema>;

/**
 * Piece intake. FREE stock needs an OPEN dual-control INTAKE safe session and a full assay
 * (gold) or seal (coins); the server computes eq750 and posts the vault journal. IN_TRANSIT
 * registers expected gold with no journal.
 */
export const inventoryIntakeSchema = z
  .object({
    kind: z.enum(PIECE_KINDS),
    status: z.enum(['FREE', 'IN_TRANSIT']).default('FREE'),
    scaleWeightMg: positiveIntegerStringSchema.optional(),
    purityPpt: z.string().regex(/^([1-9][0-9]{0,2}|1000)$/, 'must be 1..1000').optional(),
    assayCode: z.string().trim().min(1).max(64).optional(),
    lab: shortTextSchema.optional(),
    sealNumber: z.string().trim().min(1).max(64).optional(),
    coinCount: positiveIntegerStringSchema.optional(),
    location: shortTextSchema,
    safeSessionId: uuidSchema.optional(),
    note: z.string().trim().min(1).max(500).optional(),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.kind === 'COIN_BATCH') {
      if (!v.coinCount) issue('coinCount', 'required for a coin batch');
      if (!v.sealNumber) issue('sealNumber', 'required for a coin batch');
      if (v.scaleWeightMg || v.purityPpt) issue('kind', 'coin batches carry a coin count, not a weight');
      if (v.status !== 'FREE') issue('status', 'coin batches are taken in as FREE');
    } else {
      if (!v.scaleWeightMg) issue('scaleWeightMg', 'required for gold');
      if (v.coinCount) issue('coinCount', 'only for coin batches');
      if (v.status === 'FREE' && (!v.purityPpt || !v.assayCode)) issue('assayCode', 'FREE gold needs purity and an assay code');
      if (v.kind === 'HEDGE_IN_TRANSIT' && v.status !== 'IN_TRANSIT') issue('status', 'H- pieces start IN_TRANSIT');
    }
    if (v.status === 'FREE' && !v.safeSessionId) issue('safeSessionId', 'FREE intake needs an open safe session');
  });
export type InventoryIntake = z.infer<typeof inventoryIntakeSchema>;

/** IN_TRANSIT → FREE: weighed and assayed on arrival, inside an INTAKE safe session. */
export const inventoryReceiveSchema = z.object({
  safeSessionId: uuidSchema,
  scaleWeightMg: positiveIntegerStringSchema,
  purityPpt: z.string().regex(/^([1-9][0-9]{0,2}|1000)$/, 'must be 1..1000'),
  assayCode: z.string().trim().min(1).max(64),
  lab: shortTextSchema.optional(),
  location: shortTextSchema,
});
export type InventoryReceive = z.infer<typeof inventoryReceiveSchema>;

/** FREE → RESERVED_DELIVERY stub (delivery ids arrive with Phase 6). */
export const inventoryReserveSchema = z.object({ deliveryId: uuidSchema });

export const safeOpenSchema = z.object({
  purpose: z.enum(SAFE_PURPOSES),
  note: z.string().trim().min(1).max(500).optional(),
});
export type SafeOpen = z.infer<typeof safeOpenSchema>;

export const safeSessionViewSchema = z.object({
  id: uuidSchema,
  purpose: z.enum(SAFE_PURPOSES),
  state: z.enum(SAFE_STATES),
  openerId: uuidSchema,
  openerName: z.string().nullable(),
  confirmerId: uuidSchema.nullable(),
  confirmerName: z.string().nullable(),
  requestedAt: z.string(),
  openedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  note: z.string().nullable(),
  version: z.number().int(),
});
export type SafeSessionView = z.infer<typeof safeSessionViewSchema>;

export const vaultCountStartSchema = z.object({
  safeSessionId: uuidSchema,
  goldMgCounted: nonNegativeIntegerStringSchema,
  coinsCounted: nonNegativeIntegerStringSchema,
  note: z.string().trim().min(1).max(1000).optional(),
});
export type VaultCountStart = z.infer<typeof vaultCountStartSchema>;

export const vaultCountViewSchema = z.object({
  id: uuidSchema,
  scheduledFor: z.string(),
  state: z.enum(VAULT_COUNT_STATES),
  starterId: uuidSchema,
  starterName: z.string().nullable(),
  confirmerId: uuidSchema.nullable(),
  confirmerName: z.string().nullable(),
  startedAt: z.string(),
  completedAt: z.string().nullable(),
  goldMgCounted: integerStringSchema.nullable(),
  coinsCounted: integerStringSchema.nullable(),
  goldMgSystem: integerStringSchema.nullable(),
  coinsSystem: integerStringSchema.nullable(),
  goldMgLedger: integerStringSchema.nullable(),
  coinsLedger: integerStringSchema.nullable(),
  goldDiffMg: integerStringSchema.nullable(),
  coinDiff: integerStringSchema.nullable(),
  note: z.string().nullable(),
  version: z.number().int(),
});
export type VaultCountView = z.infer<typeof vaultCountViewSchema>;

export const reconciliationItemViewSchema = z.object({
  id: uuidSchema,
  kind: z.enum(['COUNT_DIFF', 'ASSAY_DIFF']),
  state: z.enum(['OPEN', 'WAIVED', 'RESOLVED']),
  refType: z.string(),
  refId: uuidSchema,
  unit: z.enum(['IRR', 'XAU750_MG', 'EMAMI_PC']),
  amount: integerStringSchema,
  note: z.string().nullable(),
  createdAt: z.string(),
});
export type ReconciliationItemView = z.infer<typeof reconciliationItemViewSchema>;

export const reconciliationWaiveSchema = z.object({ note: z.string().trim().min(1).max(1000) });

const treasuryUnitSchema = z.object({
  /** Physical T actually used for sell capacity (P4-1). */
  vault: integerStringSchema,
  /** Sum of backing pieces (eq750 mg or coins). */
  pieceBacked: integerStringSchema,
  backingPieces: z.number().int(),
  ledgerVault: integerStringSchema,
  source: z.enum(['PIECES', 'LEDGER']),
  customerLiabilities: integerStringSchema,
  openBuyOrders: integerStringSchema,
  capacity: integerStringSchema,
  /** vault / liabilities in ppm; null when there are no liabilities. */
  coveragePpm: integerStringSchema.nullable(),
});

export const treasuryViewSchema = z.object({
  gold: treasuryUnitSchema,
  coins: treasuryUnitSchema,
  /** Customers holding any gold (available or reserved). */
  goldHolders: z.number().int(),
  /** P4-4: an OPEN COUNT_DIFF turns auto-approval off until resolved or waived. */
  countDiffOpen: z.boolean(),
  openItems: z.array(reconciliationItemViewSchema),
  activeCount: vaultCountViewSchema.nullable(),
  lastCount: vaultCountViewSchema.nullable(),
  safe: z.object({ active: z.array(safeSessionViewSchema), recent: z.array(safeSessionViewSchema) }),
  deliveryBars: z.array(z.object({ sizeMg: integerStringSchema, free: z.number().int(), reserved: z.number().int() })),
  now: z.string(),
});
export type TreasuryView = z.infer<typeof treasuryViewSchema>;

// ---------------------------------------------------------------------------
// Phase 4 slices 2–4: counterparties, hedge trades + legs, allocations, proposal
// (AdminCounterparties, AdminHedge). Quantities are mg 750-eq (gold) or coins; money is Rial.
// ---------------------------------------------------------------------------

export const COUNTERPARTY_TYPES = ['WHOLESALE', 'MELT_ASSAY', 'COIN'] as const;
export type CounterpartyType = (typeof COUNTERPARTY_TYPES)[number];
export const COUNTERPARTY_STATUSES = ['ACTIVE', 'LIMITED', 'SUSPENDED'] as const;
export type CounterpartyStatus = (typeof COUNTERPARTY_STATUSES)[number];
export const SETTLEMENT_MODES = ['PREPAY', 'DVP', 'PAY_AFTER_DELIVERY'] as const;
/** P4-5: a hedge with no customer-order allocation carries one of these. */
export const HEDGE_PURPOSE_CODES = ['BAND_REBALANCE', 'B2B_FILL', 'COIN_REBALANCE', 'OTHER'] as const;
export type HedgePurposeCode = (typeof HEDGE_PURPOSE_CODES)[number];
export const HEDGE_TRADE_STATES = ['OPEN', 'SETTLED', 'CANCELLED', 'DISCREPANCY'] as const;
export const HEDGE_CASH_LEG_STATES = ['PENDING', 'PAID', 'RECEIVED', 'CANCELLED'] as const;
export const HEDGE_GOLD_LEG_STATES = ['PENDING_DELIVERY', 'DELIVERED', 'DISCREPANCY', 'DISCREPANCY_SETTLED', 'CANCELLED'] as const;
export const HEDGE_POLICIES = ['BACK_TO_BACK', 'NET'] as const;
export type HedgePolicy = (typeof HEDGE_POLICIES)[number];

/** Rial amount (up to 18 digits). */
const irrAmountSchema = z.string().regex(/^(0|[1-9][0-9]{0,17})$/, 'must be a non-negative integer');
const reasonSchema = z.string().trim().min(1).max(500);

export const settlementTermsSchema = z.object({
  mode: z.enum(SETTLEMENT_MODES),
  /** Business days until settlement (0 = same day). */
  settlementDays: z.number().int().min(0).max(30),
  /** Counterparty fee on the notional, ppm. */
  feePpm: z.number().int().min(0).max(100_000),
});
export type SettlementTerms = z.infer<typeof settlementTermsSchema>;

/** P4-12 score inputs. */
export const counterpartyMetricsSchema = z.object({
  fillRatePpm: z.number().int().min(0).max(1_000_000),
  avgDelayHours: z.number().int().min(0).max(100_000),
  assayDiffRatePpm: z.number().int().min(0).max(1_000_000),
  trades: z.number().int().min(0),
});
export type CounterpartyMetrics = z.infer<typeof counterpartyMetricsSchema>;

export const counterpartyCreateSchema = z
  .object({
    name: shortTextSchema,
    type: z.enum(COUNTERPARTY_TYPES),
    settlementTerms: settlementTermsSchema,
    minLot: positiveIntegerStringSchema,
    maxLot: positiveIntegerStringSchema,
    weightToleranceMgPer100g: nonNegativeIntegerStringSchema.default('0'),
    /** When > 0 the server submits an UPDATE_COUNTERPARTY_CREDIT approval (P4-8); the limit starts at 0. */
    creditLimitIrr: irrAmountSchema.optional(),
    /** Track record carried over from before the platform (score input until trades exist). */
    metrics: counterpartyMetricsSchema.partial().optional(),
  })
  .superRefine((v, ctx) => {
    if (BigInt(v.maxLot) < BigInt(v.minLot)) ctx.addIssue({ code: 'custom', path: ['maxLot'], message: 'must be at least minLot' });
  });
export type CounterpartyCreate = z.infer<typeof counterpartyCreateSchema>;

/** Direct edits (no money effect). Credit and suspension go through approvals. */
export const counterpartyUpdateSchema = z.object({
  expectedVersion: z.number().int().min(1),
  name: shortTextSchema.optional(),
  settlementTerms: settlementTermsSchema.optional(),
  minLot: positiveIntegerStringSchema.optional(),
  maxLot: positiveIntegerStringSchema.optional(),
  weightToleranceMgPer100g: nonNegativeIntegerStringSchema.optional(),
  status: z.enum(['ACTIVE', 'LIMITED']).optional(),
  statusReason: reasonSchema.optional(),
});
export type CounterpartyUpdate = z.infer<typeof counterpartyUpdateSchema>;

export const counterpartyCreditRequestSchema = z.object({ creditLimitIrr: irrAmountSchema, reason: reasonSchema });
export const counterpartySuspendRequestSchema = z.object({ reason: reasonSchema });

/** Approval payloads (stored command, executed on second approval). */
export const suspendCounterpartyPayloadSchema = z.object({ counterpartyId: uuidSchema, suspend: z.boolean(), reason: reasonSchema });
export type SuspendCounterpartyPayload = z.infer<typeof suspendCounterpartyPayloadSchema>;
export const updateCounterpartyCreditPayloadSchema = z.object({ counterpartyId: uuidSchema, creditLimitIrr: irrAmountSchema, reason: reasonSchema });
export type UpdateCounterpartyCreditPayload = z.infer<typeof updateCounterpartyCreditPayloadSchema>;

export const counterpartyListQuerySchema = z.object({
  type: z.enum(COUNTERPARTY_TYPES).optional(),
  status: z.enum(COUNTERPARTY_STATUSES).optional(),
});

export const counterpartyViewSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  type: z.enum(COUNTERPARTY_TYPES),
  unit: z.enum(['XAU750_MG', 'EMAMI_PC']),
  settlementTerms: settlementTermsSchema,
  minLot: integerStringSchema,
  maxLot: integerStringSchema,
  creditLimitIrr: integerStringSchema,
  creditUsedIrr: integerStringSchema,
  /** max(0, limit − used). */
  creditHeadroomIrr: integerStringSchema,
  /** used ÷ limit in ppm; null when the limit is 0. */
  creditUsedPpm: integerStringSchema.nullable(),
  weightToleranceMgPer100g: integerStringSchema,
  status: z.enum(COUNTERPARTY_STATUSES),
  statusReason: z.string().nullable(),
  score: z.number().int(),
  metrics: counterpartyMetricsSchema,
  /** Approval requests waiting on a second person for this counterparty. */
  pendingApprovals: z.array(z.object({ id: uuidSchema, type: z.enum(APPROVAL_TYPES), createdAt: z.string() })),
  version: z.number().int(),
  createdAt: z.string(),
});
export type CounterpartyView = z.infer<typeof counterpartyViewSchema>;

// --- hedge trades ---------------------------------------------------------

export const hedgeAllocationInputSchema = z.object({ orderId: uuidSchema, quantity: positiveIntegerStringSchema });
export type HedgeAllocationInput = z.infer<typeof hedgeAllocationInputSchema>;

export const hedgeTradeCreateSchema = z
  .object({
    counterpartyId: uuidSchema,
    /** Company side against the counterparty. */
    side: tradeSideSchema,
    instrument: instrumentCodeSchema,
    quantity: positiveIntegerStringSchema,
    /** Agreed counterparty price, Toman per gram (gold) or per coin. Amounts are computed by the server. */
    priceToman: positiveIntegerStringSchema,
    purposeCode: z.enum(HEDGE_PURPOSE_CODES).optional(),
    note: reasonSchema.optional(),
    allocations: z.array(hedgeAllocationInputSchema).max(50).optional(),
  })
  .superRefine((v, ctx) => {
    if (!v.purposeCode && (!v.allocations || v.allocations.length === 0)) {
      ctx.addIssue({ code: 'custom', path: ['purposeCode'], message: 'a hedge without allocations needs a purpose code' });
    }
  });
export type HedgeTradeCreate = z.infer<typeof hedgeTradeCreateSchema>;

/**
 * Settling a hedge cash leg. `trackingNumber` is the bank tracking number of the real payment on the
 * operating account (P5-19, P5-20): with it the statement line is matched automatically; without it
 * the movement needs a manual match. `operatingAccountId` defaults to the oldest active operating
 * account.
 */
export const hedgeCashSettleSchema = z
  .object({
    bankReference: z.string().trim().min(1).max(64).optional(),
    trackingNumber: trackingNumberSchema.optional(),
    operatingAccountId: z.string().uuid().optional(),
  })
  .refine((b) => b.operatingAccountId === undefined || b.trackingNumber !== undefined, {
    message: 'operatingAccountId needs a trackingNumber',
    path: ['operatingAccountId'],
  });
export type HedgeCashSettle = z.infer<typeof hedgeCashSettleSchema>;

/** One piece weighed / assayed (gold) or sealed (coin batch) on arrival from a counterparty. */
export const hedgeReceivedPieceSchema = z
  .object({
    kind: z.enum(['MELTED', 'DELIVERY_BAR', 'COIN_BATCH']),
    scaleWeightMg: positiveIntegerStringSchema.optional(),
    purityPpt: z.string().regex(/^([1-9][0-9]{0,2}|1000)$/, 'must be 1..1000').optional(),
    assayCode: z.string().trim().min(1).max(64).optional(),
    lab: shortTextSchema.optional(),
    sealNumber: z.string().trim().min(1).max(64).optional(),
    coinCount: positiveIntegerStringSchema.optional(),
    location: shortTextSchema,
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.kind === 'COIN_BATCH') {
      if (!v.coinCount || !v.sealNumber) issue('coinCount', 'a coin batch needs a count and a seal');
      if (v.scaleWeightMg || v.purityPpt) issue('kind', 'coin batches carry a coin count, not a weight');
    } else if (!v.scaleWeightMg || !v.purityPpt || !v.assayCode) {
      issue('assayCode', 'gold needs weight, purity and an assay code');
    }
  });
export type HedgeReceivedPiece = z.infer<typeof hedgeReceivedPieceSchema>;

/** Company BUY: metal arrives into the safe inside an OPEN INTAKE session. */
export const hedgeGoldReceiveSchema = z.object({ safeSessionId: uuidSchema, pieces: z.array(hedgeReceivedPieceSchema).min(1).max(50) });
export type HedgeGoldReceive = z.infer<typeof hedgeGoldReceiveSchema>;
/** Company SELL: FREE pieces leave the safe inside an OPEN OUTBOUND session. */
export const hedgeGoldDeliverSchema = z.object({ safeSessionId: uuidSchema, pieceIds: z.array(uuidSchema).min(1).max(100) });
export type HedgeGoldDeliver = z.infer<typeof hedgeGoldDeliverSchema>;
export const hedgeTradeCancelSchema = z.object({ reason: reasonSchema });
export const hedgeAllocateSchema = z.object({ allocations: z.array(hedgeAllocationInputSchema).min(1).max(50) });
export const hedgeUnallocateSchema = z.object({ reason: reasonSchema, purposeCode: z.enum(HEDGE_PURPOSE_CODES).optional() });

export const hedgeTradeListQuerySchema = z.object({
  state: z.enum(HEDGE_TRADE_STATES).optional(),
  counterpartyId: uuidSchema.optional(),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const hedgeTradeViewSchema = z.object({
  id: uuidSchema,
  humanCode: z.string(),
  counterpartyId: uuidSchema,
  counterpartyName: z.string(),
  side: tradeSideSchema,
  instrument: instrumentCodeSchema,
  unit: z.enum(['XAU750_MG', 'EMAMI_PC']),
  quantity: integerStringSchema,
  priceToman: integerStringSchema,
  feePpm: integerStringSchema,
  notionalIrr: integerStringSchema,
  feeIrr: integerStringSchema,
  totalIrr: integerStringSchema,
  purposeCode: z.enum(HEDGE_PURPOSE_CODES).nullable(),
  state: z.enum(HEDGE_TRADE_STATES),
  settlementDueAt: z.string(),
  note: z.string().nullable(),
  createdBy: uuidSchema,
  createdAt: z.string(),
  version: z.number().int(),
  cashLeg: z.object({
    id: uuidSchema,
    direction: z.enum(['PAY', 'RECEIVE']),
    state: z.enum(HEDGE_CASH_LEG_STATES),
    amountIrr: integerStringSchema,
    settledAt: z.string().nullable(),
    journalId: uuidSchema.nullable(),
    /** Bank tracking number of the real payment (P5-20); null for a leg settled without one. */
    trackingNumber: z.string().nullable(),
  }),
  goldLeg: z.object({
    id: uuidSchema,
    direction: z.enum(['RECEIVE', 'DELIVER']),
    state: z.enum(HEDGE_GOLD_LEG_STATES),
    expectedQty: integerStringSchema,
    actualQty: integerStringSchema.nullable(),
    discrepancyQty: integerStringSchema.nullable(),
    toleranceQty: integerStringSchema.nullable(),
    pieceIds: z.array(uuidSchema),
    deliveredAt: z.string().nullable(),
  }),
  allocations: z.array(z.object({ id: uuidSchema, orderId: uuidSchema, orderCode: z.string(), quantity: integerStringSchema, createdAt: z.string() })),
  allocatedQty: integerStringSchema,
});
export type HedgeTradeView = z.infer<typeof hedgeTradeViewSchema>;

export const counterpartyDetailSchema = counterpartyViewSchema.extend({
  recentTrades: z.array(hedgeTradeViewSchema),
  /** Metal still owed to us / by us on OPEN trades (unit of the counterparty). */
  openReceivableQty: integerStringSchema,
  openPayableQty: integerStringSchema,
  /** Cash we still owe / are owed on OPEN trades. */
  openCashPayableIrr: integerStringSchema,
  openCashReceivableIrr: integerStringSchema,
});
export type CounterpartyDetail = z.infer<typeof counterpartyDetailSchema>;

// --- proposal (slice 4) ---------------------------------------------------

/** A counterparty's quote as taken by the desk (phone / chat); real counterparty APIs are out of scope. */
export const hedgeQuoteSchema = z.object({
  counterpartyId: uuidSchema,
  priceToman: positiveIntegerStringSchema,
  /** Volume the counterparty has ready; defaults to its max lot. */
  availableQty: positiveIntegerStringSchema.optional(),
});
export type HedgeQuote = z.infer<typeof hedgeQuoteSchema>;

export const hedgeProposalRequestSchema = z.object({
  instrument: instrumentCodeSchema,
  side: tradeSideSchema,
  quantity: positiveIntegerStringSchema,
  quotes: z.array(hedgeQuoteSchema).min(1).max(20),
});
export type HedgeProposalRequest = z.infer<typeof hedgeProposalRequestSchema>;

export const hedgeProposalLineSchema = z.object({
  rank: z.number().int(),
  counterpartyId: uuidSchema,
  name: z.string(),
  type: z.enum(COUNTERPARTY_TYPES),
  score: z.number().int(),
  priceToman: integerStringSchema,
  feePpm: integerStringSchema,
  effectivePriceToman: integerStringSchema,
  availableQty: integerStringSchema,
  settlementDays: z.number().int(),
  creditHeadroomIrr: integerStringSchema,
  eligible: z.boolean(),
  ineligibleReason: z.enum(['NOT_ACTIVE', 'WRONG_UNIT', 'BELOW_MIN_LOT', 'NO_CREDIT']).nullable(),
  suggestedQty: integerStringSchema,
  suggestedTotalIrr: integerStringSchema,
});
export type HedgeProposalLine = z.infer<typeof hedgeProposalLineSchema>;

export const hedgeProposalSchema = z.object({
  instrument: instrumentCodeSchema,
  side: tradeSideSchema,
  quantity: integerStringSchema,
  /** P4-6: BACK_TO_BACK above `backToBackAboveMg` (gold), NET otherwise. */
  policy: z.enum(HEDGE_POLICIES),
  backToBackAboveMg: integerStringSchema,
  lines: z.array(hedgeProposalLineSchema),
  suggestedQty: integerStringSchema,
  unfilledQty: integerStringSchema,
  suggestedTotalIrr: integerStringSchema,
  /** Effective price averaged over the suggested split (Toman per unit); null when nothing is suggested. */
  averageEffectivePriceToman: integerStringSchema.nullable(),
});
export type HedgeProposal = z.infer<typeof hedgeProposalSchema>;

export const hedgeProposalAcceptSchema = hedgeProposalRequestSchema.extend({
  chosenPolicy: z.enum(HEDGE_POLICIES),
  /** Required when choosing NET where the proposal says BACK_TO_BACK (P4-6). */
  reason: reasonSchema.optional(),
  purposeCode: z.enum(HEDGE_PURPOSE_CODES),
  /** The manager's split; prices come from `quotes`. */
  lines: z.array(z.object({ counterpartyId: uuidSchema, quantity: positiveIntegerStringSchema })).min(1).max(20),
});
export type HedgeProposalAccept = z.infer<typeof hedgeProposalAcceptSchema>;

// --- hedging overview (exposure stub until slice 5) ----------------------

const exposureUnitSchema = z.object({
  /** Physical T (P4-1). */
  vault: integerStringSchema,
  receivable: integerStringSchema,
  payable: integerStringSchema,
  customerLiabilities: integerStringSchema,
  /** T − payables − L. */
  hardNet: integerStringSchema,
  /** T + receivables − payables − L. */
  economicNet: integerStringSchema,
  target: integerStringSchema.nullable(),
  band: integerStringSchema.nullable(),
  /** economicNet − target. */
  open: integerStringSchema.nullable(),
  inBand: z.boolean().nullable(),
});

export const hedgingOverviewSchema = z.object({
  gold: exposureUnitSchema,
  coins: exposureUnitSchema,
  policy: z.object({
    backToBackAboveMg: integerStringSchema,
    targetMg: integerStringSchema,
    bandMg: integerStringSchema,
    maxLongMg: integerStringSchema,
    maxShortMg: integerStringSchema,
    maxExposureToman: integerStringSchema,
    maxOpenHours: z.number().int(),
  }),
  openTrades: z.number().int(),
  /** The open hedge book the P4-7 limits are checked against (OPEN and DISCREPANCY trades). */
  book: z.object({
    openLongMg: integerStringSchema,
    openShortMg: integerStringSchema,
    openExposureToman: integerStringSchema,
    /** When the oldest open trade was made; null with nothing open. */
    oldestOpenAt: z.string().nullable(),
  }),
  /** P4-7: any band or hedge-book limit breach stops OMS auto-approval. */
  breached: z.boolean(),
  breachReasons: z.array(z.enum(EXPOSURE_BREACH_REASONS)),
  now: z.string(),
});
export type HedgingOverview = z.infer<typeof hedgingOverviewSchema>;

export const hedgeDiscrepancySettlePayloadSchema = z.object({
  tradeId: uuidSchema,
});
export type HedgeDiscrepancySettlePayload = z.infer<typeof hedgeDiscrepancySettlePayloadSchema>;

// ---------------------------------------------------------------------------
// Phase 5 — treasury: segregation of customer funds (P5-1, P5-2)
// ---------------------------------------------------------------------------

/** Positive integer Rial amount as a decimal string (ledger unit; never a float). */
export const rialAmountSchema = z.string().regex(/^[1-9][0-9]{0,18}$/, 'must be a positive integer Rial amount');

export const TREASURY_TRANSFER_DIRECTIONS = ['SWEEP_TO_OPERATING', 'TOP_UP_CUSTOMER_FUNDS'] as const;
export type TreasuryTransferDirection = (typeof TREASURY_TRANSFER_DIRECTIONS)[number];
export const TREASURY_TRANSFER_STATES = ['APPROVED', 'EXECUTED', 'CANCELLED'] as const;

/** Staff request; the accounts default to the first active account of each kind. */
export const treasuryTransferRequestSchema = z.object({
  direction: z.enum(TREASURY_TRANSFER_DIRECTIONS),
  amountIrr: rialAmountSchema,
  customerFundsAccountId: uuidSchema.optional(),
  operatingAccountId: uuidSchema.optional(),
  note: z.string().trim().min(1).max(1000).optional(),
});
export type TreasuryTransferRequest = z.infer<typeof treasuryTransferRequestSchema>;

/** Stored TREASURY_TRANSFER approval command (accounts resolved by the server). */
export const treasuryTransferPayloadSchema = z.object({
  direction: z.enum(TREASURY_TRANSFER_DIRECTIONS),
  amountIrr: rialAmountSchema,
  customerFundsAccountId: uuidSchema,
  operatingAccountId: uuidSchema,
  note: z.string().max(1000).nullable(),
});
export type TreasuryTransferPayload = z.infer<typeof treasuryTransferPayloadSchema>;

export const treasuryTransferExecuteSchema = z.object({ trackingNumber: trackingNumberSchema });
export const treasuryTransferCancelSchema = z.object({ reason: z.string().trim().min(1).max(500) });
export const treasuryTransferListQuerySchema = z.object({ state: z.enum(TREASURY_TRANSFER_STATES).optional() });

export const treasuryTransferViewSchema = z.object({
  id: uuidSchema,
  direction: z.enum(TREASURY_TRANSFER_DIRECTIONS),
  amountIrr: integerStringSchema,
  state: z.enum(TREASURY_TRANSFER_STATES),
  customerFundsIban: z.string(),
  operatingIban: z.string(),
  approvalRequestId: uuidSchema,
  requestedBy: uuidSchema,
  approvedBy: uuidSchema,
  note: z.string().nullable(),
  trackingNumber: z.string().nullable(),
  executedAt: z.string().nullable(),
  cancelReason: z.string().nullable(),
  createdAt: z.string(),
});
export type TreasuryTransferView = z.infer<typeof treasuryTransferViewSchema>;

/** `GET /v1/staff/treasury/segregation`: every figure is an integer Rial string. */
export const segregationViewSchema = z.object({
  customerFundsBankIrr: integerStringSchema,
  operatingBankIrr: integerStringSchema,
  customerLiabilitiesIrr: integerStringSchema,
  /** customer-funds bank − customer Rial liabilities (negative = shortfall). */
  gapIrr: integerStringSchema,
  shortfallIrr: integerStringSchema,
  excessIrr: integerStringSchema,
  /** Excess not yet promised to an approved or pending sweep. */
  sweepableIrr: integerStringSchema,
  counterpartyCashPayableIrr: integerStringSchema,
  freeLiquidityIrr: integerStringSchema,
  accounts: z.object({
    customerFunds: z.array(z.object({ id: uuidSchema, bankNameFa: z.string(), iban: z.string() })),
    operating: z.array(z.object({ id: uuidSchema, bankNameFa: z.string(), iban: z.string() })),
  }),
  transfers: z.array(treasuryTransferViewSchema),
});
export type SegregationView = z.infer<typeof segregationViewSchema>;

// ---------------------------------------------------------------------------
// Phase 5 slice 2 — operating expenses and capital movements (P5-10)
// ---------------------------------------------------------------------------

/** Categories from AdminFinance («حقوق، اجاره، بیمه، پیامک») plus OTHER. */
export const EXPENSE_CATEGORIES = ['SALARY', 'RENT', 'INSURANCE', 'SMS', 'OTHER'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

const expenseFields = {
  category: z.enum(EXPENSE_CATEGORIES),
  amountIrr: rialAmountSchema,
  trackingNumber: trackingNumberSchema,
  paidAt: z.string().datetime({ offset: true }),
  description: z.string().trim().min(1).max(500),
};

/** Staff request; the operating account defaults to the first active one. */
export const expenseRequestSchema = z.object({ ...expenseFields, operatingAccountId: uuidSchema.optional() });
export type ExpenseRequest = z.infer<typeof expenseRequestSchema>;
/** Stored RECORD_EXPENSE approval command. */
export const expensePayloadSchema = z.object({ ...expenseFields, operatingAccountId: uuidSchema });
export type ExpensePayload = z.infer<typeof expensePayloadSchema>;
export const expenseListQuerySchema = z.object({
  category: z.enum(EXPENSE_CATEGORIES).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
});

export const expenseViewSchema = z.object({
  id: uuidSchema,
  category: z.enum(EXPENSE_CATEGORIES),
  amountIrr: integerStringSchema,
  operatingIban: z.string(),
  trackingNumber: z.string(),
  paidAt: z.string(),
  description: z.string(),
  approvalRequestId: uuidSchema,
  requestedBy: uuidSchema,
  approvedBy: uuidSchema,
  journalId: uuidSchema,
  createdAt: z.string(),
});
export type ExpenseView = z.infer<typeof expenseViewSchema>;

export const CAPITAL_DIRECTIONS = ['INJECTION', 'WITHDRAWAL'] as const;
export type CapitalDirection = (typeof CAPITAL_DIRECTIONS)[number];

const capitalFields = {
  direction: z.enum(CAPITAL_DIRECTIONS),
  amountIrr: rialAmountSchema,
  trackingNumber: trackingNumberSchema,
  note: z.string().trim().min(1).max(500),
};
export const capitalMovementRequestSchema = z.object({ ...capitalFields, operatingAccountId: uuidSchema.optional() });
export type CapitalMovementRequest = z.infer<typeof capitalMovementRequestSchema>;
export const capitalMovementPayloadSchema = z.object({ ...capitalFields, operatingAccountId: uuidSchema });
export type CapitalMovementPayload = z.infer<typeof capitalMovementPayloadSchema>;

export const capitalMovementViewSchema = z.object({
  id: uuidSchema,
  direction: z.enum(CAPITAL_DIRECTIONS),
  amountIrr: integerStringSchema,
  operatingIban: z.string(),
  trackingNumber: z.string(),
  note: z.string(),
  approvalRequestId: uuidSchema,
  requestedBy: uuidSchema,
  approvedBy: uuidSchema,
  journalId: uuidSchema,
  createdAt: z.string(),
});
export type CapitalMovementView = z.infer<typeof capitalMovementViewSchema>;

// ---------------------------------------------------------------------------
// Phase 5 slice 3 — bank statements v2 and matching (P5-2, P5-19, P5-20)
// ---------------------------------------------------------------------------

/**
 * A full statement of one company account (customer-funds or operating) for `[periodFrom, periodTo)`.
 * `csv` uses the v2 line format (with `direction`); every line must belong to `companyIban` and fall
 * inside the period, and `opening + credits − debits` must equal `closing`.
 */
export const bankStatementImportSchema = z.object({
  companyIban: ibanSchema,
  periodFrom: z.string().datetime({ offset: true }),
  periodTo: z.string().datetime({ offset: true }),
  openingBalanceIrr: integerStringSchema,
  closingBalanceIrr: integerStringSchema,
  csv: z.string().min(1).max(2_000_000),
});
export type BankStatementImport = z.infer<typeof bankStatementImportSchema>;

/**
 * A day's statement recorded by hand from mobile banking (P6-63). `lines` names the recorded
 * movements the bank shows, by the `ref` of the draft; the server takes their figures from its own
 * records. `otherLines` are movements only the bank knows (a fee, an unknown credit).
 */
export const handStatementQuerySchema = z.object({ companyIban: ibanSchema, date: calendarDaySchema });
export const handStatementSchema = handStatementQuerySchema.extend({
  /** Needed only for the account's first statement; afterwards it is the last closing balance. */
  openingBalanceIrr: z.string().regex(/^-?\d{1,18}$/).nullable(),
  closingBalanceIrr: z.string().regex(/^-?\d{1,18}$/),
  lines: z.array(z.string().min(1).max(80)).max(2_000),
  otherLines: z
    .array(
      z.object({
        direction: z.enum(['CREDIT', 'DEBIT']),
        amountIrr: z.string().regex(/^[1-9]\d{0,17}$/),
        /** Mobile banking does not always show a number. */
        trackingNumber: z.string().regex(/^[A-Za-z0-9-]{4,40}$/).nullable(),
      }),
    )
    .max(50),
});
export type HandStatement = z.infer<typeof handStatementSchema>;

export const bankStatementListQuerySchema = z.object({ companyIban: ibanSchema.optional() });

export const BANK_LEDGER_KINDS = ['customer_funds_bank', 'operating_bank'] as const;
export const STATEMENT_MATCH_KINDS = ['deposit', 'withdrawal', 'treasury_transfer', 'expense', 'capital_movement', 'hedge_cash_leg', 'correcting_journal'] as const;
/** Why a statement line has no matching movement yet. */
export const STATEMENT_UNMATCHED_REASONS = [
  'NO_MOVEMENT',
  'NOT_POSTED',
  'OTHER_ACCOUNT',
  'DIRECTION_MISMATCH',
  'AMOUNT_MISMATCH',
  'AMBIGUOUS',
  'ALREADY_MATCHED',
  /** It fits a movement recorded after the last matching run; re-run matching. */
  'PENDING_REMATCH',
] as const;
export type StatementUnmatchedReason = (typeof STATEMENT_UNMATCHED_REASONS)[number];

export const bankStatementViewSchema = z.object({
  id: uuidSchema,
  companyIban: z.string(),
  bankCode: z.string(),
  ledgerKind: z.enum(BANK_LEDGER_KINDS),
  periodFrom: z.string(),
  periodTo: z.string(),
  openingBalanceIrr: integerStringSchema,
  closingBalanceIrr: integerStringSchema,
  creditTotalIrr: integerStringSchema,
  debitTotalIrr: integerStringSchema,
  lineCount: z.number().int(),
  matchedCount: z.number().int(),
  /** `MANUAL`: recorded by hand from mobile banking (P6-63). */
  source: z.enum(['FILE', 'MANUAL']),
  importedBy: uuidSchema,
  createdAt: z.string(),
});
export type BankStatementView = z.infer<typeof bankStatementViewSchema>;

/** What staff compare with mobile banking before recording a day by hand. */
export const handStatementDraftSchema = z.object({
  companyIban: z.string(),
  /** From the end of the last statement, so days without one are covered too. */
  periodFrom: z.string(),
  periodTo: z.string(),
  /** Null: the account's first statement, so staff type it. */
  openingBalanceIrr: integerStringSchema.nullable(),
  lines: z.array(
    z.object({
      ref: z.string(),
      /** `bank_line`: recorded by hand or by file, but no receipt uses it. */
      kind: z.enum(['deposit', 'withdrawal', 'treasury_transfer', 'expense', 'capital_movement', 'hedge_cash_leg', 'bank_line']),
      direction: z.enum(['CREDIT', 'DEBIT']),
      amountIrr: integerStringSchema,
      trackingNumber: z.string().nullable(),
      at: z.string(),
      /** Recorded after the period ended: only if the bank shows it inside the period. */
      later: z.boolean(),
    }),
  ),
});
export type HandStatementDraft = z.infer<typeof handStatementDraftSchema>;

export const statementLineViewSchema = z.object({
  id: uuidSchema,
  trackingNumber: z.string(),
  direction: z.enum(['CREDIT', 'DEBIT']),
  amountIrr: integerStringSchema,
  occurredAt: z.string(),
  counterpartyMasked: z.string().nullable(),
  match: z.object({ kind: z.enum(STATEMENT_MATCH_KINDS), id: uuidSchema, journalId: uuidSchema, matchedAt: z.string() }).nullable(),
  unmatchedReason: z.enum(STATEMENT_UNMATCHED_REASONS).nullable(),
});
export type StatementLineView = z.infer<typeof statementLineViewSchema>;

/** A journal that moved this account's ledger kind in the period but has no matching statement line. */
export const unmatchedBankJournalViewSchema = z.object({
  journalId: uuidSchema,
  type: z.string(),
  direction: z.enum(['CREDIT', 'DEBIT']),
  amountIrr: integerStringSchema,
  postedAt: z.string(),
});
export type UnmatchedBankJournalView = z.infer<typeof unmatchedBankJournalViewSchema>;

export const bankStatementDetailSchema = z.object({
  statement: bankStatementViewSchema,
  lines: z.array(statementLineViewSchema),
  unmatchedJournals: z.array(unmatchedBankJournalViewSchema),
});
export type BankStatementDetail = z.infer<typeof bankStatementDetailSchema>;

// ---------------------------------------------------------------------------
// Phase 5 slice 4a — business days and nightly reconciliation (P5-4…P5-6, ADR 0010)
// ---------------------------------------------------------------------------

/** An Asia/Tehran business date, `YYYY-MM-DD`. */
export const businessDateSchema = calendarDaySchema;

export const BUSINESS_DAY_STATES = ['OPEN', 'RECONCILED', 'CLOSE_REQUESTED', 'CLOSED'] as const;
export const RECONCILIATION_CASE_KINDS = [
  'BANK_UNMATCHED_LINE',
  'BANK_UNMATCHED_JOURNAL',
  'BANK_BALANCE_DIFF',
  'BANK_STATEMENT_MISSING',
  'SEGREGATION_SHORTFALL',
  'SEGREGATION_EXCESS',
  'VAULT_COUNT_MISSING',
  'LEDGER_SNAPSHOT_DIFF',
  'COUNTERPARTY_DIFF',
  'COUNTERPARTY_STATEMENT_MISSING',
] as const;
export type ReconciliationCaseKind = (typeof RECONCILIATION_CASE_KINDS)[number];
export const RECONCILIATION_CASE_STATES = ['OPEN', 'CARRIED_FORWARD', 'RESOLVED'] as const;

/** The four sources the day is proven against (AdminReconcile cards), plus the ledger's own self-check. */
export const RECONCILIATION_SOURCES = ['bank', 'vault', 'counterparties', 'ledger'] as const;
export type ReconciliationSource = (typeof RECONCILIATION_SOURCES)[number];
export function reconciliationSourceOf(kind: ReconciliationCaseKind): ReconciliationSource {
  if (kind.startsWith('BANK_') || kind.startsWith('SEGREGATION_')) return 'bank';
  if (kind === 'VAULT_COUNT_MISSING') return 'vault';
  if (kind.startsWith('COUNTERPARTY_')) return 'counterparties';
  return 'ledger';
}

export const businessDayListQuerySchema = z.object({ from: businessDateSchema.optional(), to: businessDateSchema.optional() });

export const reconciliationCaseViewSchema = z.object({
  id: uuidSchema,
  businessDate: z.string(),
  kind: z.enum(RECONCILIATION_CASE_KINDS),
  refKey: z.string(),
  unit: z.enum(['IRR', 'XAU750_MG', 'EMAMI_PC']),
  amount: integerStringSchema,
  state: z.enum(RECONCILIATION_CASE_STATES),
  resolution: z.enum(['NO_LONGER_FOUND', 'MATCHED', 'CORRECTED']).nullable(),
  openedRunId: uuidSchema,
  resolvedRunId: uuidSchema.nullable(),
  resolvedAt: z.string().nullable(),
  createdAt: z.string(),
  /** Slice 4b: the person who resolved it, and the evidence (a statement line, correction or transfer). */
  resolvedBy: uuidSchema.nullable(),
  resolvedRef: z.object({ type: z.enum(['bank_statement_row', 'correcting_journal', 'treasury_transfer']), id: uuidSchema }).nullable(),
  carriedUntil: businessDateSchema.nullable(),
  note: z.string().nullable(),
  /** A carried case whose expected date has come: it blocks the close again (P5-22). */
  overdue: z.boolean(),
  /** Slice 4d: what the case is about, for people (its statement line, journal or counterparty). */
  subject: z.object({
    trackingNumber: z.string().nullable(),
    iban: z.string().nullable(),
    journalType: z.string().nullable(),
    counterpartyName: z.string().nullable(),
  }),
});
export type ReconciliationCaseView = z.infer<typeof reconciliationCaseViewSchema>;

export const reconciliationRunViewSchema = z.object({
  id: uuidSchema,
  trigger: z.enum(['SCHEDULE', 'MANUAL']),
  requestedBy: uuidSchema.nullable(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  outcome: z.enum(['RECONCILED', 'OPEN']).nullable(),
  casesOpened: z.number().int().nullable(),
  casesResolved: z.number().int().nullable(),
  blocking: z.number().int().nullable(),
});
export type ReconciliationRunView = z.infer<typeof reconciliationRunViewSchema>;

export const businessDayViewSchema = z.object({
  businessDate: z.string(),
  cutoffFrom: z.string(),
  cutoffTo: z.string(),
  state: z.enum(BUSINESS_DAY_STATES),
  reconciledAt: z.string().nullable(),
  openCases: z.number().int(),
  closeApprovalRequestId: uuidSchema.nullable(),
  closedBy: uuidSchema.nullable(),
  closedByName: z.string().nullable(),
  closedAt: z.string().nullable(),
  /** Live cases per source (AdminReconcile past days). */
  openBySource: z.object({
    bank: z.number().int(),
    vault: z.number().int(),
    counterparties: z.number().int(),
    ledger: z.number().int(),
  }),
  /** Cases of the day already resolved, per source ("۱ مغایرت · بسته شد"). */
  resolvedBySource: z.object({
    bank: z.number().int(),
    vault: z.number().int(),
    counterparties: z.number().int(),
    ledger: z.number().int(),
  }),
});
export type BusinessDayView = z.infer<typeof businessDayViewSchema>;

/** Rial figures at the day's cutoff, from the snapshot (null before the first run). */
export const businessDaySnapshotSchema = z.object({
  customerFundsBankIrr: integerStringSchema,
  operatingBankIrr: integerStringSchema,
  customerLiabilitiesIrr: integerStringSchema,
  segregationGapIrr: integerStringSchema,
});

export const businessDayDetailSchema = z.object({
  day: businessDayViewSchema,
  snapshot: businessDaySnapshotSchema.nullable(),
  cases: z.array(reconciliationCaseViewSchema),
  runs: z.array(reconciliationRunViewSchema),
  /** Blocking items kept by other modules: open ledger findings and inventory differences before the cutoff. */
  openLedgerFindings: z.number().int(),
  openInventoryItems: z.number().int(),
  /** Everything that blocks the close now (P5-6, P5-22): OPEN cases, overdue carried cases (any day up to this one), ledger findings and inventory items. */
  blocking: z.object({
    openCases: z.number().int(),
    overdueCarried: z.number().int(),
    ledgerFindings: z.number().int(),
    inventoryItems: z.number().int(),
    total: z.number().int(),
  }),
  /** Vault at the cutoff, and the day's completed count with the ledger figure it was taken against. */
  vault: z.object({
    goldLedgerMg: integerStringSchema.nullable(),
    coinsLedger: integerStringSchema.nullable(),
    count: z
      .object({
        completedAt: z.string(),
        goldMgCounted: integerStringSchema,
        goldMgLedger: integerStringSchema,
        coinsCounted: integerStringSchema,
        coinsLedger: integerStringSchema,
      })
      .nullable(),
  }),
});
export type BusinessDayDetail = z.infer<typeof businessDayDetailSchema>;

// ---------------------------------------------------------------------------
// Phase 5 slice 4b — resolving cases and closing a day (P5-7, P5-8, P5-22…P5-25, ADR 0011)
// ---------------------------------------------------------------------------

const caseNoteSchema = z.string().trim().min(1).max(1000);

/** Manual match (P5-20 b, c): the line and the movement that caused it; amounts must agree. */
export const MANUAL_MATCH_KINDS = ['deposit', 'withdrawal', 'treasury_transfer', 'expense', 'capital_movement', 'hedge_cash_leg'] as const;
export const caseMatchSchema = z.object({
  lineId: uuidSchema,
  movement: z.object({ kind: z.enum(MANUAL_MATCH_KINDS), id: uuidSchema }),
});
export type CaseMatch = z.infer<typeof caseMatchSchema>;

/** A movement that fits an unmatched line on every rule but the tracking number (manual match picker). */
export const matchCandidateViewSchema = z.object({
  kind: z.enum(MANUAL_MATCH_KINDS),
  id: uuidSchema,
  journalId: uuidSchema,
  journalType: z.string(),
  amountIrr: integerStringSchema,
  postedAt: z.string(),
});
export type MatchCandidateView = z.infer<typeof matchCandidateViewSchema>;

/** P5-25: what a bank correction is booked against. The amount always comes from the case. */
export const CORRECTION_COUNTER_ACCOUNTS = ['suspense', 'expenses'] as const;
export const caseCorrectSchema = z.object({ counterAccount: z.enum(CORRECTION_COUNTER_ACCOUNTS), note: caseNoteSchema });
export type CaseCorrect = z.infer<typeof caseCorrectSchema>;
export const correctingJournalPayloadSchema = z.object({ caseId: uuidSchema, counterAccount: z.enum(CORRECTION_COUNTER_ACCOUNTS), note: caseNoteSchema });
export type CorrectingJournalPayload = z.infer<typeof correctingJournalPayloadSchema>;

/** P5-22: a bank timing item, expected by a date within `reconciliation.carry_forward_max_days`. */
export const caseCarryForwardSchema = z.object({ expectedBy: businessDateSchema, note: caseNoteSchema });
export type CaseCarryForward = z.infer<typeof caseCarryForwardSchema>;
export const carryForwardPayloadSchema = z.object({ caseId: uuidSchema, expectedBy: businessDateSchema, note: caseNoteSchema });
export type CarryForwardPayload = z.infer<typeof carryForwardPayloadSchema>;

/** P5-24: a segregation case settled by an executed treasury transfer after the day's cutoff. */
export const caseTransferSchema = z.object({ transferId: uuidSchema });
export type CaseTransfer = z.infer<typeof caseTransferSchema>;

export const closeBusinessDayPayloadSchema = z.object({ businessDate: businessDateSchema });
export type CloseBusinessDayPayload = z.infer<typeof closeBusinessDayPayloadSchema>;

// ---------------------------------------------------------------------------
// Phase 5 slice 4c — counterparty statements (P5-14, P5-26)
// ---------------------------------------------------------------------------

/**
 * The balance a counterparty states for a business day in one unit, signed like ours: positive when
 * the counterparty owes us, negative when we owe it. Rial or the counterparty's metal unit.
 */
export const counterpartyStatementEntrySchema = z.object({
  counterpartyId: uuidSchema,
  businessDate: businessDateSchema,
  unit: z.enum(['IRR', 'XAU750_MG', 'EMAMI_PC']),
  statedNet: z.string().regex(/^-?(0|[1-9][0-9]{0,18})$/, 'must be a signed integer'),
  note: z.string().trim().min(1).max(1000).optional(),
});
export type CounterpartyStatementEntry = z.infer<typeof counterpartyStatementEntrySchema>;

export const counterpartyStatementListQuerySchema = z.object({
  counterpartyId: uuidSchema.optional(),
  from: businessDateSchema.optional(),
  to: businessDateSchema.optional(),
});

export const counterpartyStatementViewSchema = z.object({
  id: uuidSchema,
  counterpartyId: uuidSchema,
  counterpartyName: z.string(),
  businessDate: z.string(),
  unit: z.enum(['IRR', 'XAU750_MG', 'EMAMI_PC']),
  revision: z.number().int(),
  statedNet: z.string(),
  note: z.string().nullable(),
  enteredBy: uuidSchema,
  createdAt: z.string(),
});
export type CounterpartyStatementView = z.infer<typeof counterpartyStatementViewSchema>;

/** One counterparty and unit on a business day: derived at the cutoff, and what it stated (latest revision). */
export const counterpartyPositionViewSchema = z.object({
  counterpartyId: uuidSchema,
  counterpartyName: z.string(),
  unit: z.enum(['IRR', 'XAU750_MG', 'EMAMI_PC']),
  derivedNet: z.string(),
  statedNet: z.string().nullable(),
  revision: z.number().int().nullable(),
  differenceNet: z.string().nullable(),
});
export type CounterpartyPositionView = z.infer<typeof counterpartyPositionViewSchema>;

// ---------------------------------------------------------------------------
// Phase 5 slice 5a — finance read model and latest journals (P5-11, P5-28)
// ---------------------------------------------------------------------------

/** A finance period of whole Tehran business days, `from` to `to` inclusive. */
export const financeQuerySchema = z
  .object({ from: businessDateSchema, to: businessDateSchema })
  .refine((q) => q.from <= q.to, { message: 'from must not be after to', path: ['from'] });

/** Expense rows by category, plus bank charges from correcting journals and other adjustments (reversals). */
export const FINANCE_EXPENSE_GROUPS = [...EXPENSE_CATEGORIES, 'BANK_CHARGES', 'ADJUSTMENT'] as const;

export const financeViewSchema = z.object({
  period: z.object({ from: businessDateSchema, to: businessDateSchema, startsAt: z.string(), endsAt: z.string() }),
  income: z.object({
    /** Customer spread against the reference mid, signed (P5-28 a). */
    spreadIrr: integerStringSchema,
    /** `fee_revenue` credited in the period. */
    commissionIrr: integerStringSchema,
    /** `delivery_fee_revenue` credited in the period, net of refunds (P6-2). */
    deliveryFeesIrr: integerStringSchema.default('0'),
    /** Hedge prices against the mid at opening, signed. */
    counterpartyImprovementIrr: integerStringSchema,
    ordersCounted: z.number().int(),
    hedgesCounted: z.number().int(),
    /** Hedges opened before migration 023, without a reference mid (P5-28 e). */
    hedgesWithoutMid: z.number().int(),
  }),
  /** Fees paid to counterparties on hedges; shown apart, not in the net (P5-28 b). */
  counterpartyFeesIrr: integerStringSchema,
  expenses: z.object({
    totalIrr: integerStringSchema,
    byGroup: z.array(z.object({ group: z.enum(FINANCE_EXPENSE_GROUPS), amountIrr: integerStringSchema })),
  }),
  /** spread + commission + improvement − expenses (P5-11). Tax is not computed (P5-13). */
  netBeforeTaxIrr: integerStringSchema,
  /** Net ÷ the period-end gold mid: measurement only (P5-11). */
  goldEquivalent: z.object({ mg: integerStringSchema, midToman: integerStringSchema, publishedAt: z.string() }).nullable(),
  /** Delivered gold legs of company-purpose hedge BUYs (P5-28 f). */
  goldAcquiredMg: integerStringSchema,
  /** Vault gold − customer gold liabilities at the start and end of the period (P5-28 g). */
  companyGoldMg: z.object({ start: integerStringSchema, end: integerStringSchema }),
  /** Weighted average cost replay up to the period end (P5-12, P5-29); read model, never posted. */
  wac: z.object({
    units: z.array(
      z.object({
        unit: z.enum(['XAU750_MG', 'EMAMI_PC']),
        /** Company position at the period end (trading position plus owners' metal), signed. */
        quantity: integerStringSchema,
        /** Cost of that position; negative for a short position (what it was paid). */
        basisIrr: integerStringSchema,
        /** Toman per gram or per coin; null when flat. */
        averageCostToman: integerStringSchema.nullable(),
        /** Realised against the average in the period, including assay settlements. */
        realisedIrr: integerStringSchema,
        realisedToDateIrr: integerStringSchema,
        /** Position at the period-end mid, and that value less the basis; null without a mid. */
        markIrr: integerStringSchema.nullable(),
        unrealisedIrr: integerStringSchema.nullable(),
        midToman: integerStringSchema.nullable(),
        events: z.number().int(),
        /** Owners' metal brought in before any mid was published: valued at 0 (P5-29 b). */
        capitalWithoutMid: z.number().int(),
      }),
    ),
    /** Journals whose Rial could not be tied to one metal; left out of the replay and shown. */
    unattributedJournals: z.number().int(),
  }),
});
export type FinanceView = z.infer<typeof financeViewSchema>;

/** Settings keys the treasury policy card edits (P5-30). */
export const TREASURY_POLICY_KEYS = ['treasury.floors', 'hedging.policy'] as const;

const nonNegativeIntegerSchema = z.string().regex(/^(0|[1-9][0-9]{0,14})$/, 'must be a non-negative integer');

/** Treasury policies (brief §12): floors from `treasury.floors`, target and band from `hedging.policy`. */
export const treasuryPoliciesViewSchema = z.object({
  minCompanyGoldMg: integerStringSchema,
  freeLiquidityToman: integerStringSchema,
  /** Share of the net result after the tax reserve that is converted to gold. */
  profitToGoldPpm: integerStringSchema,
  targetMg: integerStringSchema,
  bandMg: integerStringSchema,
  /** No tax rate is set until brief Q5 is answered (P5-13); the profit-to-gold proposal stays disabled. */
  taxRatePpm: integerStringSchema.nullable(),
  /** Policy changes waiting for their second approval. */
  pending: z.array(z.object({ approvalId: uuidSchema, key: z.enum(TREASURY_POLICY_KEYS), createdAt: z.string() })),
});
export type TreasuryPoliciesView = z.infer<typeof treasuryPoliciesViewSchema>;

/** A policy change: the full set of values; only keys whose values change are submitted. */
export const treasuryPoliciesRequestSchema = z
  .object({
    minCompanyGoldMg: nonNegativeIntegerSchema,
    freeLiquidityToman: nonNegativeIntegerSchema,
    profitToGoldPpm: z.string().regex(/^(0|[1-9][0-9]{0,5}|1000000)$/, 'must be an integer ppm up to 1,000,000'),
    targetMg: nonNegativeIntegerSchema,
    bandMg: nonNegativeIntegerSchema,
  })
  .strict();
export type TreasuryPoliciesRequest = z.infer<typeof treasuryPoliciesRequestSchema>;

/**
 * AdminSettings: the settings the board edits, by field. Each maps to one versioned setting key;
 * money settings change through UPDATE_SETTING_MONEY (second approval), the rest at once.
 */
export const ADMIN_SETTING_FIELDS = {
  reviewWindowSeconds: 'trading.desk_review_window_seconds',
  autoApprovalCapMg: 'trading.auto_approval_cap_mg',
  autoApprovalCapCoins: 'trading.auto_approval_cap_coins',
  priceTolerancePpm: 'trading.price_tolerance_ppm',
  expiryAction: 'trading.expiry_action',
  singleApproverCapToman: 'payments.single_approver_cap_toman',
  noTradeRule: 'payments.deposit_withdraw_no_trade_rule',
  supervisoryEnabled: 'trading.supervisory_enabled',
  deliveryFees: 'delivery.fees_toman',
  deliveryGallery: 'delivery.gallery',
  deliveryLeadHours: 'delivery.min_lead_hours',
  supportContent: 'content.support',
} as const;
export type AdminSettingField = keyof typeof ADMIN_SETTING_FIELDS;
export const ADMIN_SETTING_FIELD_NAMES = Object.keys(ADMIN_SETTING_FIELDS) as AdminSettingField[];
export const EXPIRY_ACTIONS = ['auto_reject', 'auto_approve_in_tolerance', 'manual_review'] as const;
export const NO_TRADE_RULES = ['manual_review', 'hold_24h', 'none'] as const;

const wholeNumberString = z.string().regex(/^(0|[1-9][0-9]{0,14})$/, 'must be a whole number');

export const adminSettingValuesSchema = z.object({
  reviewWindowSeconds: z.number().int().min(1).max(86_400),
  autoApprovalCapMg: wholeNumberString,
  autoApprovalCapCoins: wholeNumberString,
  priceTolerancePpm: z.string().regex(/^(0|[1-9][0-9]{0,5}|1000000)$/, 'must be an integer ppm up to 1,000,000'),
  expiryAction: z.enum(EXPIRY_ACTIONS),
  singleApproverCapToman: wholeNumberString,
  noTradeRule: z.enum(NO_TRADE_RULES),
  supervisoryEnabled: z.boolean(),
  /** P6-2: whole Toman per bar (by size in mg) and per coin; null = not set, which keeps booking closed. */
  deliveryFees: z
    .object({
      bars: z.record(z.string().regex(/^[1-9][0-9]{0,9}$/), wholeNumberString.nullable()),
      coin: wholeNumberString.nullable(),
    })
    .strict(),
  deliveryGallery: z
    .object({
      name: z.string().trim().min(1).max(120),
      address: z.string().trim().max(300).nullable(),
      hours: z.string().trim().max(120).nullable(),
    })
    .strict(),
  deliveryLeadHours: z.number().int().min(0).max(336),
  supportContent: supportContentSchema,
});
export type AdminSettingValues = z.infer<typeof adminSettingValuesSchema>;

export const adminSettingsViewSchema = z.object({
  values: adminSettingValuesSchema,
  /** Hours a `hold_24h` withdrawal waits (`payments.no_trade_hold_hours`). */
  noTradeHoldHours: z.number().int().nonnegative(),
  /** Fee per instrument (set on AdminPricing). */
  feePpm: z.record(z.string(), integerStringSchema),
  /** Smallest order per instrument: mg for gold, pieces for coins. */
  minOrder: z.record(z.string(), integerStringSchema),
  tiers: z.record(
    z.string(),
    z.object({
      maxOrderMg: integerStringSchema.nullable(),
      dailyBuyToman: integerStringSchema.nullable(),
      dailyWithdrawalToman: integerStringSchema.nullable(),
    }),
  ),
  receivingAccount: z.object({ ibanLast4: z.string(), holderName: z.string() }).nullable(),
  /** Bar sizes on offer (`delivery.bar_sizes_mg`), in the order the board lists them. */
  deliverySizesMg: z.array(integerStringSchema),
  /** Money settings waiting for their second approval. */
  pending: z.array(z.object({ approvalId: uuidSchema, field: z.enum(ADMIN_SETTING_FIELD_NAMES as [AdminSettingField, ...AdminSettingField[]]), createdAt: z.string() })),
});
export type AdminSettingsView = z.infer<typeof adminSettingsViewSchema>;

/** A save from AdminSettings: only the fields the member changed. */
export const adminSettingsChangeSchema = adminSettingValuesSchema.partial().strict();
export type AdminSettingsChange = z.infer<typeof adminSettingsChangeSchema>;

/** The two-person rule (P1-15): one switch for every process that asks for a second person. */
export const twoPersonRuleViewSchema = z.object({
  required: z.boolean(),
  /** Null until somebody changed it. */
  changedAt: z.string().nullable(),
  changedByName: z.string().nullable(),
  /** The general manager only. */
  canChange: z.boolean(),
});
export type TwoPersonRuleView = z.infer<typeof twoPersonRuleViewSchema>;

/** Switching it off also needs the general manager's authenticator code. */
export const twoPersonRuleChangeSchema = z
  .object({ required: z.boolean(), totp: z.string().regex(/^[0-9]{6}$/, 'must be 6 digits').optional() })
  .strict()
  .refine((b) => b.required || b.totp !== undefined, { message: 'the authenticator code is required to switch the rule off', path: ['totp'] });
export type TwoPersonRuleChange = z.infer<typeof twoPersonRuleChangeSchema>;

export const journalListQuerySchema = z.object({
  /** Journals with a lower number than this (paging back). */
  before: z.string().regex(/^[1-9][0-9]{0,18}$/).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const journalViewSchema = z.object({
  id: uuidSchema,
  number: z.string(),
  type: z.string(),
  createdAt: z.string(),
  actorType: z.enum(['customer', 'staff', 'system']),
  /** The staff member's name; never a customer's. */
  actorName: z.string().nullable(),
  causationType: z.string().nullable(),
  causationId: z.string().nullable(),
  /** Sum of the journal's debit lines per unit. */
  debits: z.array(z.object({ unit: z.enum(['IRR', 'XAU750_MG', 'EMAMI_PC']), amount: integerStringSchema })),
});
export type JournalView = z.infer<typeof journalViewSchema>;

// ---------------------------------------------------------------------------
// Reports (Phase 5 slice 6a, P5-31): read-only analytics over whole Tehran days
// ---------------------------------------------------------------------------

/** Longest report range: a Jalali year to date fits. */
export const REPORT_MAX_DAYS = 400;

export const reportQuerySchema = z
  .object({ from: businessDateSchema, to: businessDateSchema })
  .refine((q) => q.from <= q.to, { message: 'from must not be after to', path: ['from'] })
  .refine((q) => (Date.parse(`${q.to}T00:00:00Z`) - Date.parse(`${q.from}T00:00:00Z`)) / 86_400_000 < REPORT_MAX_DAYS, {
    message: `a report covers at most ${REPORT_MAX_DAYS} days`,
    path: ['to'],
  });
export type ReportQuery = z.infer<typeof reportQuerySchema>;

const reportPeriodSchema = z.object({ from: businessDateSchema, to: businessDateSchema });

/** Customer gold volume per Tehran day: completed GOLD_750 orders by the time their journal posted. */
export const reportVolumeViewSchema = z.object({
  period: reportPeriodSchema,
  days: z.array(z.object({ date: businessDateSchema, buyMg: integerStringSchema, sellMg: integerStringSchema })),
});
export type ReportVolumeView = z.infer<typeof reportVolumeViewSchema>;

/** Desk rejection reasons, plus orders that expired without a decision. */
export const REPORT_REJECTION_REASONS = [...ORDER_REJECT_REASONS, 'EXPIRED'] as const;
export type ReportRejectionReason = (typeof REPORT_REJECTION_REASONS)[number];

/** Orders placed in the period that were rejected or expired, by reason and customer side. */
export const reportRejectionsViewSchema = z.object({
  period: reportPeriodSchema,
  rows: z.array(z.object({ reason: z.enum(REPORT_REJECTION_REASONS), buy: z.number().int().nonnegative(), sell: z.number().int().nonnegative() })),
  /** Every order placed in the period, whatever its state. */
  ordersPlaced: z.number().int().nonnegative(),
});
export type ReportRejectionsView = z.infer<typeof reportRejectionsViewSchema>;

export const REPORT_TOP_CUSTOMERS_LIMIT = 10;

/** Customers by completed volume (notional, both sides, gold and coins) in the period. */
export const reportTopCustomersViewSchema = z.object({
  period: reportPeriodSchema,
  customers: z.array(
    z.object({
      customerId: uuidSchema,
      name: z.string().nullable(),
      level: z.enum(KYC_LEVELS),
      volumeIrr: integerStringSchema,
      trades: z.number().int().positive(),
    }),
  ),
});
export type ReportTopCustomersView = z.infer<typeof reportTopCustomersViewSchema>;

/** Registered customer accounts at the end of each Tehran day. */
export const reportCustomerGrowthViewSchema = z.object({
  period: reportPeriodSchema,
  days: z.array(z.object({ date: businessDateSchema, total: z.number().int().nonnegative() })),
});
export type ReportCustomerGrowthView = z.infer<typeof reportCustomerGrowthViewSchema>;

// ---------------------------------------------------------------------------
// Report files (Phase 5 slice 6b, P5-15, P5-32): CSV in UTF-8 with BOM, kept in object storage
// ---------------------------------------------------------------------------

/** The design's ready reports; physical delivery follows in Phase 6. */
export const REPORT_KINDS = ['DAILY_TRADES', 'FEES', 'INVENTORY_COVERAGE', 'DEPOSITS_WITHDRAWALS', 'STAFF_ACTIVITY'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
export const reportKindSchema = z.enum(REPORT_KINDS);

export const reportRunViewSchema = z.object({
  id: uuidSchema,
  kind: reportKindSchema,
  period: reportPeriodSchema,
  trigger: z.enum(['SCHEDULE', 'STAFF']),
  /** The staff member who asked for it; null for the nightly job. */
  requestedByName: z.string().nullable(),
  rowCount: z.number().int().nonnegative(),
  sizeBytes: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  createdAt: z.string(),
});
export type ReportRunView = z.infer<typeof reportRunViewSchema>;

/** The newest file of each kind, scheduled or asked for. */
export const readyReportsViewSchema = z.array(z.object({ kind: reportKindSchema, latest: reportRunViewSchema.nullable() }));
export type ReadyReportsView = z.infer<typeof readyReportsViewSchema>;
