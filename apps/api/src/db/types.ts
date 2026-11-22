import type { ColumnType, Generated } from 'kysely';

/** jsonb read as parsed JSON; always write `JSON.stringify(value)` (arrays would otherwise become PG arrays). */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonColumn = ColumnType<JsonValue, string, string>;
export type NullableJsonColumn = ColumnType<JsonValue | null, string | null | undefined, string | null>;

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;
type NullableTimestamp = ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;

export type LedgerUnit = 'IRR' | 'XAU750_MG' | 'EMAMI_PC';
export type EntrySide = 'debit' | 'credit';
export type ActorType = 'customer' | 'staff' | 'system' | 'anonymous';

export interface CustomersTable {
  id: Generated<string>;
  mobile_e164: string;
  status: Generated<'ACTIVE' | 'RESTRICTED' | 'BLOCKED'>;
  created_at: Generated<Date>;
}

export interface RolesTable {
  id: Generated<number>;
  code: string;
  name_fa: string;
}

export interface PermissionsTable {
  code: string;
  description: string;
}

export interface RolePermissionsTable {
  role_id: number;
  permission_code: string;
}

export interface StaffUsersTable {
  id: Generated<string>;
  username: string;
  password_hash: string;
  display_name: string;
  role_id: number;
  totp_secret_enc: string | null;
  totp_enabled: Generated<boolean>;
  status: Generated<'ACTIVE' | 'DISABLED'>;
  failed_login_count: Generated<number>;
  locked_until: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  created_at: Generated<Date>;
}

export interface SessionsTable {
  id: Generated<string>;
  actor_type: 'customer' | 'staff';
  actor_id: string;
  token_hash: string;
  device_binding: string | null;
  ip: string | null;
  user_agent: string | null;
  created_at: Generated<Date>;
  last_seen_at: ColumnType<Date, Date | string | undefined, Date | string>;
  expires_at: Timestamp;
  rotated_from: string | null;
  revoked_at: NullableTimestamp;
}

export interface CustomerOtpChallengesTable {
  id: Generated<string>;
  mobile_e164: string;
  code_hash: string;
  expires_at: Timestamp;
  attempts: Generated<number>;
  consumed_at: NullableTimestamp;
  ip: string | null;
  device_id: string | null;
  created_at: Generated<Date>;
}

export interface StaffIpAllowlistTable {
  id: Generated<string>;
  cidr: string;
  label: string;
  enabled: Generated<boolean>;
}

export interface AuditEventsTable {
  id: Generated<string>;
  /** Assigned by the chain trigger. */
  seq: Generated<bigint>;
  prev_hash: Generated<string>;
  row_hash: Generated<string>;
  actor_type: ActorType;
  actor_id: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  before_json: NullableJsonColumn;
  after_json: NullableJsonColumn;
  ip: string | null;
  user_agent: string | null;
  created_at: Generated<Date>;
}

export interface SettingsTable {
  id: Generated<string>;
  key: string;
  value_json: JsonColumn;
  value_type: 'integer' | 'boolean' | 'string' | 'json';
  affects_money: Generated<boolean>;
  effective_from: Generated<Date>;
  created_by: string | null;
  approval_request_id: string | null;
  created_at: Generated<Date>;
}

export type ApprovalState = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface ApprovalRequestsTable {
  id: Generated<string>;
  type: string;
  state: Generated<ApprovalState>;
  payload_json: JsonColumn;
  maker_id: string;
  checker_id: string | null;
  outcome: string | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  decided_at: NullableTimestamp;
}

export interface IdempotencyKeysTable {
  key: string;
  actor_type: ActorType;
  actor_id: string;
  endpoint: string;
  request_hash: string;
  response_status: number | null;
  response_body: NullableJsonColumn;
  created_at: Generated<Date>;
}

export interface OutboxEventsTable {
  id: Generated<string>;
  type: string;
  aggregate_type: string | null;
  aggregate_id: string | null;
  payload_json: JsonColumn;
  created_at: Generated<Date>;
  available_at: Generated<Date>;
  published_at: NullableTimestamp;
  attempts: Generated<number>;
  last_error: string | null;
}

export interface InstrumentsTable {
  code: 'GOLD_750' | 'EMAMI_COIN';
  unit: 'XAU750_MG' | 'EMAMI_PC';
  name_fa: string;
  price_step_toman: bigint;
  min_order: bigint;
  enabled: boolean;
}

export interface LedgerAccountsTable {
  id: Generated<string>;
  owner_type: 'customer' | 'company';
  owner_id: string | null;
  kind: string;
  unit: LedgerUnit;
  normal_side: EntrySide;
  can_go_negative: Generated<boolean>;
  created_at: Generated<Date>;
}

export interface LedgerAccountBalancesTable {
  account_id: string;
  unit: LedgerUnit;
  balance: bigint;
  can_go_negative: boolean;
  updated_at: ColumnType<Date, never, Date | string>;
}

export interface LedgerJournalsTable {
  id: Generated<string>;
  human_number: Generated<bigint>;
  type: string;
  idempotency_key: string;
  causation_type: string | null;
  causation_id: string | null;
  actor_type: 'customer' | 'staff' | 'system';
  actor_id: string | null;
  reverses_journal_id: string | null;
  created_at: Generated<Date>;
}

export interface LedgerEntriesTable {
  id: Generated<bigint>;
  journal_id: string;
  account_id: string;
  unit: LedgerUnit;
  side: EntrySide;
  amount: bigint;
  created_at: Generated<Date>;
}

export interface PriceSourcesTable {
  code: 'PRIMARY' | 'BACKUP' | 'MANUAL';
  adapter_key: string;
  enabled: boolean;
  priority: number;
}

export interface PriceTicksTable {
  id: Generated<bigint>;
  instrument_code: string;
  source_code: string;
  mid_toman: bigint;
  observed_at: Timestamp;
  ingested_at: Generated<Date>;
}

export interface PublishedPricesTable {
  id: Generated<string>;
  instrument_code: string;
  mid_toman: bigint;
  buy_spread_ppm: bigint;
  sell_spread_ppm: bigint;
  fee_ppm: bigint;
  customer_buy_toman: bigint;
  customer_sell_toman: bigint;
  source_code: string;
  published_at: Generated<Date>;
  expires_at: NullableTimestamp;
}

export interface ManualPricesTable {
  id: Generated<string>;
  instrument_code: string;
  mid_toman: bigint;
  state: Generated<'PENDING_APPROVAL' | 'ACTIVE' | 'EXPIRED' | 'CANCELLED'>;
  created_by: string;
  approved_by: string | null;
  effective_until: Timestamp;
  approval_request_id: string | null;
  created_at: Generated<Date>;
}

// ---------------------------------------------------------------------------
// Phase 2 — customer access (004_customer_access.sql)
// ---------------------------------------------------------------------------
export type KycLevel = 'L0' | 'L1' | 'L2' | 'L3';
export type KycRequestLevel = 'L1' | 'L2' | 'L3';
export type KycRequestState = 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'CORRECTION_REQUESTED';
export type InquiryResult = 'match' | 'mismatch' | 'unknown';
export type BankInstrumentKind = 'CARD' | 'IBAN';
export type BankInstrumentStatus = 'PENDING' | 'VERIFIED' | 'REJECTED' | 'UNKNOWN' | 'DELETED';
export type DepositState =
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'AWAITING_STATEMENT'
  | 'FIRST_APPROVED'
  | 'APPROVED'
  | 'REJECTED';
export type DepositCardCheck = 'PENDING' | 'PASS' | 'FAIL' | 'UNKNOWN';
export type DepositStatementCheck = 'PENDING' | 'MATCHED' | 'AMOUNT_MISMATCH';
export type DepositRejectReason =
  | 'CARD_OWNER_MISMATCH'
  | 'NOT_IN_STATEMENT'
  | 'DUPLICATE_TRACKING'
  | 'AMOUNT_MISMATCH'
  | 'UNREADABLE_IMAGE';
export type WithdrawalState =
  | 'REQUESTED'
  | 'ON_HOLD'
  | 'READY'
  | 'SECOND_APPROVAL'
  | 'PAID'
  | 'RETURNED'
  | 'CANCELLED';

export interface CustomerProfilesTable {
  customer_id: string;
  kyc_level: Generated<KycLevel>;
  national_id_enc: string | null;
  national_id_index: string | null;
  national_id_masked: string | null;
  birth_date_enc: string | null;
  first_name: string | null;
  last_name: string | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface KycRequestsTable {
  id: Generated<string>;
  customer_id: string;
  level: KycRequestLevel;
  state: Generated<KycRequestState>;
  check_result: InquiryResult | null;
  reason: string | null;
  reviewed_by: string | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
  decided_at: NullableTimestamp;
}

export interface KycDocumentsTable {
  id: Generated<string>;
  kyc_request_id: string;
  customer_id: string;
  kind: 'NATIONAL_ID_CARD' | 'SELFIE_VIDEO';
  object_key: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  created_at: Generated<Date>;
}

export interface BankInstrumentsTable {
  id: Generated<string>;
  customer_id: string;
  kind: BankInstrumentKind;
  number_enc: string;
  number_index: string;
  masked: string;
  bank_code: string | null;
  holder_name: string | null;
  status: Generated<BankInstrumentStatus>;
  inquiry_result: InquiryResult | null;
  verified_at: NullableTimestamp;
  deleted_at: NullableTimestamp;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface CompanyReceivingAccountsTable {
  id: Generated<string>;
  bank_code: string;
  bank_name_fa: string;
  card_number: string;
  iban: string;
  holder_name: string;
  active: Generated<boolean>;
  created_at: Generated<Date>;
}

export interface DepositsTable {
  id: Generated<string>;
  customer_id: string;
  amount_irr: bigint;
  source_instrument_id: string;
  receiving_account_id: string;
  bank_code: string;
  tracking_number: string;
  paid_at: Timestamp;
  receipt_object_key: string | null;
  state: Generated<DepositState>;
  card_check: Generated<DepositCardCheck>;
  statement_check: Generated<DepositStatementCheck>;
  statement_row_id: string | null;
  reject_reason: DepositRejectReason | null;
  reject_note: string | null;
  refund_to_masked: string | null;
  first_approved_by: string | null;
  approved_by: string | null;
  journal_id: string | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
  decided_at: NullableTimestamp;
}

export interface BankStatementRowsTable {
  id: Generated<string>;
  import_id: string;
  bank_code: string;
  tracking_number: string;
  amount_irr: bigint;
  occurred_at: Timestamp;
  counterparty_enc: string;
  counterparty_index: string;
  counterparty_masked: string;
  company_iban: string;
  matched_deposit_id: string | null;
  imported_by: string | null;
  created_at: Generated<Date>;
}

export interface PayoutBatchesTable {
  id: Generated<string>;
  created_by: string;
  item_count: number;
  total_irr: bigint;
  file_sha256: string;
  created_at: Generated<Date>;
}

export interface WithdrawalsTable {
  id: string;
  customer_id: string;
  amount_irr: bigint;
  bank_instrument_id: string;
  state: WithdrawalState;
  hold_reason: string | null;
  hold_until: NullableTimestamp;
  payout_batch_id: string | null;
  paid_bank_code: string | null;
  paid_tracking_number: string | null;
  first_approved_by: string | null;
  paid_by: string | null;
  return_reason: string | null;
  hold_journal_id: string;
  settle_journal_id: string | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
  decided_at: NullableTimestamp;
}

export interface CustomerStepUpChallengesTable {
  id: Generated<string>;
  customer_id: string;
  purpose: 'WITHDRAWAL';
  context_hash: string;
  code_hash: string;
  expires_at: Timestamp;
  attempts: Generated<number>;
  consumed_at: NullableTimestamp;
  created_at: Generated<Date>;
}

export interface CustomerNotificationsTable {
  id: Generated<string>;
  customer_id: string;
  kind: string;
  data_json: ColumnType<JsonValue, string | undefined, string>;
  source_event_id: string | null;
  read_at: NullableTimestamp;
  created_at: Generated<Date>;
}

export interface Database {
  customers: CustomersTable;
  roles: RolesTable;
  permissions: PermissionsTable;
  role_permissions: RolePermissionsTable;
  staff_users: StaffUsersTable;
  sessions: SessionsTable;
  customer_otp_challenges: CustomerOtpChallengesTable;
  staff_ip_allowlist: StaffIpAllowlistTable;
  audit_events: AuditEventsTable;
  settings: SettingsTable;
  approval_requests: ApprovalRequestsTable;
  idempotency_keys: IdempotencyKeysTable;
  outbox_events: OutboxEventsTable;
  instruments: InstrumentsTable;
  ledger_accounts: LedgerAccountsTable;
  ledger_account_balances: LedgerAccountBalancesTable;
  ledger_journals: LedgerJournalsTable;
  ledger_entries: LedgerEntriesTable;
  price_sources: PriceSourcesTable;
  price_ticks: PriceTicksTable;
  published_prices: PublishedPricesTable;
  manual_prices: ManualPricesTable;
  customer_profiles: CustomerProfilesTable;
  kyc_requests: KycRequestsTable;
  kyc_documents: KycDocumentsTable;
  bank_instruments: BankInstrumentsTable;
  company_receiving_accounts: CompanyReceivingAccountsTable;
  deposits: DepositsTable;
  bank_statement_rows: BankStatementRowsTable;
  payout_batches: PayoutBatchesTable;
  withdrawals: WithdrawalsTable;
  customer_step_up_challenges: CustomerStepUpChallengesTable;
  customer_notifications: CustomerNotificationsTable;
}
