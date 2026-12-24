import type { ColumnType, Generated, GeneratedAlways } from 'kysely';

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
  must_change_password: Generated<boolean>;
  created_at: Generated<Date>;
}

/** Sign-in details for the approver to read once (migration 029). */
export interface StaffCredentialHandoffsTable {
  id: Generated<string>;
  staff_id: string;
  issued_to: string;
  approval_request_id: string;
  kind: 'NEW_STAFF' | 'RESET_2FA';
  secret_enc: string | null;
  created_at: Generated<Date>;
  expires_at: Timestamp;
  revealed_at: NullableTimestamp;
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
  /** Customer sessions with the passcode on: locked until the passcode is entered (032). */
  locked_at: NullableTimestamp;
  unlock_failures: Generated<number>;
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
  /** 015: set when the spike filter refused the tick (never a baseline, never published). */
  rejected_reason: 'SPIKE' | null;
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
/** `WAIVED` (039): approved without a bank record, see `bank_waived_by`. */
export type DepositStatementCheck = 'PENDING' | 'MATCHED' | 'AMOUNT_MISMATCH' | 'WAIVED';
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
  /** Each automatic check of the request, e.g. {"mobile":"match","registry":"unknown"} (migration 027). */
  check_detail: NullableJsonColumn;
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
  /** 035: who linked or typed the bank line by hand. */
  bank_line_by: string | null;
  /** 039: who approved it without a bank record. */
  bank_waived_by: string | null;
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
  /** Many bank files do not name the payer. */
  counterparty_enc: string | null;
  counterparty_index: string | null;
  counterparty_masked: string | null;
  company_iban: string;
  matched_deposit_id: string | null;
  imported_by: string | null;
  created_at: Generated<Date>;
  direction: Generated<StatementDirection>;
  statement_id: string | null;
  matched_kind: StatementMatchKind | null;
  matched_id: string | null;
  matched_journal_id: string | null;
  matched_at: NullableTimestamp;
  /** Phase 5 slice 4b: who matched the line by hand; NULL = matched automatically. */
  matched_by: string | null;
  /** 035: `MANUAL` = typed by a person from the bank's website; confirmed once a bank file shows it. */
  source: Generated<'FILE' | 'MANUAL'>;
  confirmed_import_id: string | null;
  confirmed_at: NullableTimestamp;
}

export interface BankFileImportsTable {
  id: Generated<string>;
  receiving_account_id: string;
  file_sha256: string;
  file_format: 'XLSX' | 'CSV' | 'HTML';
  mapping_json: ColumnType<JsonValue, string, never>;
  credit_lines: number;
  inserted: number;
  already_known: number;
  conflicts: number;
  skipped: number;
  imported_by: string;
  created_at: Generated<Date>;
}

export type StatementDirection = 'CREDIT' | 'DEBIT';
export type BankLedgerKind = 'customer_funds_bank' | 'operating_bank';
export type StatementMatchKind = 'deposit' | 'withdrawal' | 'treasury_transfer' | 'expense' | 'capital_movement' | 'hedge_cash_leg' | 'correcting_journal';

export interface BankStatementsTable {
  id: Generated<string>;
  company_iban: string;
  bank_code: string;
  ledger_kind: BankLedgerKind;
  period_from: Timestamp;
  period_to: Timestamp;
  opening_balance_irr: bigint;
  closing_balance_irr: bigint;
  credit_total_irr: bigint;
  debit_total_irr: bigint;
  line_count: number;
  file_sha256: string;
  imported_by: string;
  created_at: Generated<Date>;
  /** 037: `MANUAL` = recorded by hand from mobile banking. */
  source: Generated<'FILE' | 'MANUAL'>;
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
  purpose: 'WITHDRAWAL' | 'PASSCODE';
  context_hash: string;
  code_hash: string;
  expires_at: Timestamp;
  attempts: Generated<number>;
  consumed_at: NullableTimestamp;
  created_at: Generated<Date>;
}

/** One row while the customer's app passcode is on (032). */
export interface CustomerPasscodesTable {
  customer_id: string;
  passcode_hash: string;
  changed_at: ColumnType<Date, Date | string | undefined, Date | string>;
  created_at: Generated<Date>;
}

/** Settings.dc.html choices (032); defaults apply when there is no row. */
export interface CustomerPreferencesTable {
  customer_id: string;
  notify_transactions: Generated<boolean>;
  notify_price_alerts: Generated<boolean>;
  notify_news: Generated<boolean>;
  hide_balances: Generated<boolean>;
  buy_unit: ColumnType<'TOMAN' | 'GRAM', 'TOMAN' | 'GRAM' | undefined, 'TOMAN' | 'GRAM'>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export type SupportTopic = 'TRADE' | 'DEPOSIT' | 'WITHDRAWAL' | 'KYC' | 'DELIVERY' | 'ACCOUNT' | 'OTHER';
export type SupportLinkType = 'order' | 'deposit' | 'withdrawal' | 'delivery';
export type SupportTicketStatus = 'OPEN' | 'WAITING_CUSTOMER' | 'CLOSED';

export interface SupportTicketsTable {
  id: Generated<string>;
  number: GeneratedAlways<bigint>;
  customer_id: string;
  topic: SupportTopic;
  subject: string;
  link_type: SupportLinkType | null;
  link_id: string | null;
  status: ColumnType<SupportTicketStatus, SupportTicketStatus | undefined, SupportTicketStatus>;
  assignee_id: string | null;
  reply_due_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  first_response_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  last_message_at: Timestamp;
  closed_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  closed_by_type: 'customer' | 'staff' | null;
  version: Generated<number>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface SupportMessagesTable {
  id: Generated<string>;
  ticket_id: string;
  author_type: 'customer' | 'staff';
  staff_id: string | null;
  internal: Generated<boolean>;
  body: string;
  created_at: Timestamp;
}

export interface SupportCannedRepliesTable {
  id: Generated<string>;
  title: string;
  body: string;
  active: Generated<boolean>;
  created_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type BroadcastChannel = 'IN_APP' | 'HOME_BANNER';
export type BroadcastAudience = 'ALL' | 'GOLD_HOLDERS' | 'LEVEL_3' | 'NO_RECENT_TRADE';
export type BroadcastStatus = 'SCHEDULED' | 'SENT' | 'CANCELLED';

/** 034: one staff message to a group of customers (AdminBroadcast.dc.html). */
export interface BroadcastsTable {
  id: Generated<string>;
  channel: BroadcastChannel;
  audience: BroadcastAudience;
  title: string;
  body: string;
  status: ColumnType<BroadcastStatus, BroadcastStatus | undefined, BroadcastStatus>;
  scheduled_at: Timestamp;
  sent_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  recipients: ColumnType<number | null, number | null | undefined, number | null>;
  banner_until: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  created_by: string;
  cancelled_by: ColumnType<string | null, string | null | undefined, string | null>;
  cancelled_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

/** 034: who a sent message reached, and whether they opened or closed it. */
export interface BroadcastRecipientsTable {
  broadcast_id: string;
  customer_id: string;
  notification_id: string | null;
  opened_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  dismissed_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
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

/** 030: a customer's alert on the published BUY price (PriceAlert.dc.html). */
export interface PriceAlertsTable {
  id: Generated<string>;
  customer_id: string;
  instrument_code: 'GOLD_750' | 'EMAMI_COIN';
  direction: 'ABOVE' | 'BELOW';
  target_toman: bigint;
  active: Generated<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  triggered_at: NullableTimestamp;
  triggered_price_toman: bigint | null;
}

// ---------------------------------------------------------------------------
// Phase 6 slice b — physical delivery (031_deliveries.sql)
// ---------------------------------------------------------------------------
export type DeliveryStatusDb = 'REQUESTED' | 'READY' | 'DELIVERED' | 'CANCELLED';

export interface DeliveriesTable {
  id: Generated<string>;
  number: GeneratedAlways<bigint>;
  customer_id: string;
  instrument_code: 'GOLD_750' | 'EMAMI_COIN';
  bar_size_mg: bigint | null;
  item_count: number;
  quantity: bigint;
  fee_irr: bigint;
  status: Generated<DeliveryStatusDb>;
  slot_start: Date;
  slot_end: Date;
  book_journal_id: string;
  cancel_journal_id: string | null;
  deliver_journal_id: string | null;
  code_hash: string | null;
  code_sent_at: NullableTimestamp;
  code_attempts: Generated<number>;
  prepared_by: string | null;
  prepared_at: NullableTimestamp;
  safe_session_id: string | null;
  receipt_object_key: string | null;
  delivered_by: string | null;
  delivered_at: NullableTimestamp;
  cancelled_by_type: 'customer' | 'staff' | null;
  cancelled_by: string | null;
  cancelled_at: NullableTimestamp;
  cancel_reason: string | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

// ---------------------------------------------------------------------------
// Phase 3 — trading (005_trading.sql)
// ---------------------------------------------------------------------------
export type InstrumentCode = InstrumentsTable['code'];
export type TradeSide = 'BUY' | 'SELL';

export interface MarketKillSwitchesTable {
  id: Generated<string>;
  scope: 'GLOBAL' | 'INSTRUMENT_SIDE';
  instrument_code: InstrumentCode | null;
  side: TradeSide | null;
  enabled: Generated<boolean>;
  reason: string | null;
  set_by: string;
  set_at: Generated<Date>;
}

export interface MarketSpecialDaysTable {
  id: Generated<string>;
  /** `date` column, read as `yyyy-mm-dd` text (see the queries' `::text` casts). */
  day: string;
  kind: 'HOLIDAY' | 'SPECIAL';
  open_time: string | null;
  close_time: string | null;
  extra_spread_ppm: bigint | null;
  order_cap_mg: bigint | null;
  message_fa: string | null;
  created_by: string;
  created_at: Generated<Date>;
}

export interface CapacityGuardsTable {
  instrument_code: InstrumentCode;
}

// 006_quotes.sql
export type QuoteInputMode = 'TOMAN' | 'QUANTITY';

export interface QuotesTable {
  id: Generated<string>;
  human_code: string;
  customer_id: string;
  instrument_code: InstrumentCode;
  side: TradeSide;
  locked_price_toman: bigint;
  reference_mid_toman: bigint;
  fee_ppm: bigint;
  calendar_extra_ppm: Generated<bigint>;
  quantity: bigint;
  notional_irr: bigint;
  fee_irr: bigint;
  total_irr: bigint;
  input_mode: QuoteInputMode;
  published_price_id: string | null;
  expires_at: Timestamp;
  consumed_order_id: string | null;
  created_at: Generated<Date>;
}

// 007_orders.sql
export type OrderState =
  | 'PENDING_REVIEW'
  | 'CLAIMED'
  | 'APPROVING'
  | 'COMPLETED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'FAILED'
  | 'MANUAL_REVIEW';
export type OrderRejectReason = 'PRICE_MOVE' | 'CAPACITY_OR_LIQUIDITY' | 'ACCOUNT_RESTRICTION' | 'SUSPECTED_FRAUD' | 'OTHER';

export interface OrdersTable {
  id: string;
  human_code: string;
  customer_id: string;
  quote_id: string;
  instrument_code: InstrumentCode;
  side: TradeSide;
  state: OrderState;
  quantity: bigint;
  locked_price_toman: bigint;
  reference_mid_toman: bigint;
  fee_ppm: bigint;
  notional_irr: bigint;
  fee_irr: bigint;
  total_irr: bigint;
  review_deadline: Timestamp;
  claimed_by: string | null;
  claimed_at: NullableTimestamp;
  decided_by: string | null;
  decided_at: NullableTimestamp;
  reject_reason_code: OrderRejectReason | null;
  reject_note: string | null;
  risk_flags: ColumnType<JsonValue, string | undefined, string>;
  auto_approved: Generated<boolean>;
  journal_id: string | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface OrderEventsTable {
  id: Generated<string>;
  order_id: string;
  kind: string;
  actor_type: 'customer' | 'staff' | 'system';
  actor_id: string | null;
  data_json: ColumnType<JsonValue, string | undefined, string>;
  created_at: Generated<Date>;
}

// 026_customer_notes.sql
export interface CustomerNotesTable {
  id: Generated<string>;
  customer_id: string;
  author_id: string;
  text: string;
  created_at: Generated<Date>;
}

// 008_trading_hardening.sql
export interface CustomerTradeWatchTable {
  customer_id: string;
  reason: string | null;
  set_by: string;
  set_at: Generated<Date>;
}

// ---------------------------------------------------------------------------
// Phase 4 — company side: inventory, safe, daily count (009_inventory.sql)
// ---------------------------------------------------------------------------
export type PieceKind = 'MELTED' | 'DELIVERY_BAR' | 'COIN_BATCH' | 'HEDGE_IN_TRANSIT';
export type PieceStatus = 'IN_TRANSIT' | 'FREE' | 'RESERVED_DELIVERY' | 'DELIVERED' | 'CONVERTED';
export type SafePurpose = 'COUNT' | 'INTAKE' | 'OUTBOUND' | 'INSPECT';
export type SafeState = 'AWAITING_CONFIRM' | 'OPEN' | 'CLOSED' | 'CANCELLED';
export type VaultCountState = 'OPEN' | 'AWAITING_CONFIRM' | 'COMPLETED' | 'CANCELLED';
export type ReconciliationKind = 'COUNT_DIFF' | 'ASSAY_DIFF';
export type ReconciliationState = 'OPEN' | 'WAIVED' | 'RESOLVED';

export interface SafeAccessLogTable {
  id: Generated<string>;
  purpose: SafePurpose;
  state: SafeState;
  opener_id: string;
  confirmer_id: string | null;
  requested_at: Generated<Date>;
  opened_at: NullableTimestamp;
  closed_at: NullableTimestamp;
  closed_by: string | null;
  note: string | null;
  version: Generated<number>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface InventoryCodeCountersTable {
  prefix: 'P' | 'B' | 'C' | 'H';
  last_value: bigint;
}

export interface InventoryPiecesTable {
  id: Generated<string>;
  code: string;
  kind: PieceKind;
  status: PieceStatus;
  scale_weight_mg: bigint | null;
  purity_ppt: bigint | null;
  eq750_mg: bigint | null;
  coin_count: bigint | null;
  assay_code: string | null;
  lab: string | null;
  seal_number: string | null;
  location: string;
  reserved_for_delivery_id: string | null;
  source_hedge_leg_id: string | null;
  intake_journal_id: string | null;
  created_by: string | null;
  /** 031: the coin batch this one was split from (P6-12). */
  split_from_id: Generated<string | null>;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface InventoryPieceEventsTable {
  id: Generated<string>;
  piece_id: string;
  kind: string;
  from_status: PieceStatus | null;
  to_status: PieceStatus | null;
  actor_type: 'staff' | 'system';
  actor_id: string | null;
  safe_session_id: string | null;
  journal_id: string | null;
  data_json: ColumnType<JsonValue, string | undefined, string>;
  created_at: Generated<Date>;
}

/** View `inventory_backing_totals` (one row). */
export interface InventoryBackingTotalsView {
  gold_mg: bigint;
  coins: bigint;
  gold_pieces: bigint;
  coin_batches: bigint;
  gold_stock_rows: bigint;
  coin_stock_rows: bigint;
}

export interface VaultCountsTable {
  id: Generated<string>;
  /** `date` column; read with a `::text` cast. */
  scheduled_for: ColumnType<string, string | undefined, string>;
  state: VaultCountState;
  safe_session_id: string | null;
  starter_id: string;
  confirmer_id: string | null;
  started_at: Generated<Date>;
  completed_at: NullableTimestamp;
  gold_mg_counted: bigint | null;
  coins_counted: bigint | null;
  gold_mg_system: bigint | null;
  coins_system: bigint | null;
  gold_mg_ledger: bigint | null;
  coins_ledger: bigint | null;
  gold_diff_mg: bigint | null;
  coin_diff: bigint | null;
  note: string | null;
  version: Generated<number>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface VaultCountLinesTable {
  id: Generated<string>;
  vault_count_id: string;
  piece_id: string;
  present: boolean;
  counted_eq750_mg: bigint | null;
  counted_coins: bigint | null;
  created_by: string;
  created_at: Generated<Date>;
}

export interface ReconciliationItemsTable {
  id: Generated<string>;
  kind: ReconciliationKind;
  state: ReconciliationState;
  ref_type: string;
  ref_id: string;
  unit: 'IRR' | 'XAU750_MG' | 'EMAMI_PC';
  amount: bigint;
  note: string | null;
  resolved_by: string | null;
  resolved_at: NullableTimestamp;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

// ---------------------------------------------------------------------------
// Step 2 — nightly ledger verification (014)
// ---------------------------------------------------------------------------
export type LedgerCheckTrigger = 'SCHEDULE' | 'MANUAL';
export type LedgerCheckOutcome = 'OK' | 'DIFFERENCES';
export type LedgerFindingKind = 'LEDGER_BALANCE_DIFF' | 'LEDGER_UNIT_IMBALANCE' | 'COVERAGE_SHORTFALL';

export interface LedgerCheckRunsTable {
  id: Generated<string>;
  trigger: LedgerCheckTrigger;
  requested_by: string | null;
  started_at: Generated<Date>;
  finished_at: NullableTimestamp;
  outcome: LedgerCheckOutcome | null;
  balance_diffs: number | null;
  unit_imbalances: number | null;
  coverage_shortfalls: number | null;
}

export interface LedgerCheckFindingsTable {
  id: Generated<string>;
  run_id: string;
  kind: LedgerFindingKind;
  account_id: string | null;
  unit: 'IRR' | 'XAU750_MG' | 'EMAMI_PC';
  amount: bigint;
  state: Generated<ReconciliationState>;
  note: string | null;
  resolved_by: string | null;
  resolved_at: NullableTimestamp;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

// ---------------------------------------------------------------------------
// Phase 4 — counterparties (010), hedging (011), allocations / proposals (012)
// ---------------------------------------------------------------------------
export type CounterpartyType = 'WHOLESALE' | 'MELT_ASSAY' | 'COIN';
export type CounterpartyStatus = 'ACTIVE' | 'LIMITED' | 'SUSPENDED';
export type MetalUnit = 'XAU750_MG' | 'EMAMI_PC';
export type HedgeTradeState = 'OPEN' | 'SETTLED' | 'CANCELLED' | 'DISCREPANCY';
export type HedgePurposeCode = 'BAND_REBALANCE' | 'B2B_FILL' | 'COIN_REBALANCE' | 'OTHER';
export type HedgeCashLegState = 'PENDING' | 'PAID' | 'RECEIVED' | 'CANCELLED';
export type HedgeGoldLegState = 'PENDING_DELIVERY' | 'DELIVERED' | 'DISCREPANCY' | 'DISCREPANCY_SETTLED' | 'CANCELLED';
export type HedgePolicy = 'BACK_TO_BACK' | 'NET';

export interface CounterpartiesTable {
  id: Generated<string>;
  name: string;
  type: CounterpartyType;
  unit: MetalUnit;
  settlement_terms_json: JsonColumn;
  min_lot: bigint;
  max_lot: bigint;
  credit_limit_irr: Generated<bigint>;
  credit_used_irr: Generated<bigint>;
  weight_tolerance_mg_per_100g: Generated<bigint>;
  status: Generated<CounterpartyStatus>;
  status_reason: string | null;
  status_approval_id: string | null;
  credit_approval_id: string | null;
  score: Generated<number>;
  metrics_json: ColumnType<JsonValue, string | undefined, string>;
  created_by: string | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface CounterpartyEventsTable {
  id: Generated<string>;
  counterparty_id: string;
  kind: string;
  actor_type: 'staff' | 'system';
  actor_id: string | null;
  approval_request_id: string | null;
  data_json: ColumnType<JsonValue, string | undefined, string>;
  created_at: Generated<Date>;
}

export interface HedgeTradesTable {
  id: Generated<string>;
  human_code: string;
  counterparty_id: string;
  side: TradeSide;
  instrument_code: InstrumentCode;
  unit: MetalUnit;
  quantity: bigint;
  price_toman: bigint;
  /** Slice 5a (migration 023): latest published mid when the trade opened; null for older trades. */
  reference_mid_toman: ColumnType<bigint | null, bigint | null | undefined, never>;
  fee_ppm: bigint;
  notional_irr: bigint;
  fee_irr: bigint;
  total_irr: bigint;
  purpose_code: HedgePurposeCode | null;
  state: Generated<HedgeTradeState>;
  settlement_due_at: Timestamp;
  note: string | null;
  open_journal_id: string;
  cancel_journal_id: string | null;
  created_by: string;
  cancelled_by: string | null;
  settled_at: NullableTimestamp;
  cancelled_at: NullableTimestamp;
  proposal_decision_id: string | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface HedgeCashLegsTable {
  id: Generated<string>;
  hedge_trade_id: string;
  direction: 'PAY' | 'RECEIVE';
  state: Generated<HedgeCashLegState>;
  amount_irr: bigint;
  bank_reference: string | null;
  journal_id: string | null;
  settled_by: string | null;
  settled_at: NullableTimestamp;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
  operating_account_id: string | null;
  bank_code: string | null;
  tracking_number: string | null;
}

export interface HedgeGoldLegsTable {
  id: Generated<string>;
  hedge_trade_id: string;
  direction: 'RECEIVE' | 'DELIVER';
  state: Generated<HedgeGoldLegState>;
  unit: MetalUnit;
  expected_qty: bigint;
  actual_qty: bigint | null;
  discrepancy_qty: bigint | null;
  tolerance_qty: bigint | null;
  piece_ids: NullableJsonColumn;
  safe_session_id: string | null;
  journal_id: string | null;
  delivered_by: string | null;
  delivered_at: NullableTimestamp;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface HedgeAllocationsTable {
  id: Generated<string>;
  hedge_trade_id: string;
  order_id: string;
  quantity: bigint;
  created_by: string;
  created_at: Generated<Date>;
  released_by: string | null;
  released_at: NullableTimestamp;
  release_reason: string | null;
}

export interface HedgeProposalDecisionsTable {
  id: Generated<string>;
  instrument_code: InstrumentCode;
  side: TradeSide;
  quantity: bigint;
  suggested_policy: HedgePolicy;
  chosen_policy: HedgePolicy;
  back_to_back_above: bigint;
  reason: string | null;
  quotes_json: JsonColumn;
  proposal_json: JsonColumn;
  accepted_json: JsonColumn;
  deviates_from_proposal: boolean;
  decided_by: string;
  created_at: Generated<Date>;
}

// Phase 5 slice 1 (migration 016): segregation of customer funds
export interface CompanyOperatingAccountsTable {
  id: Generated<string>;
  bank_code: string;
  bank_name_fa: string;
  iban: string;
  holder_name: string;
  active: Generated<boolean>;
  created_at: Generated<Date>;
}

export type TreasuryTransferDirection = 'SWEEP_TO_OPERATING' | 'TOP_UP_CUSTOMER_FUNDS';
export type TreasuryTransferState = 'APPROVED' | 'EXECUTED' | 'CANCELLED';

export interface TreasuryTransfersTable {
  id: Generated<string>;
  direction: TreasuryTransferDirection;
  amount_irr: bigint;
  customer_funds_account_id: string;
  operating_account_id: string;
  state: Generated<TreasuryTransferState>;
  approval_request_id: string;
  requested_by: string;
  approved_by: string;
  note: string | null;
  bank_code: string | null;
  tracking_number: string | null;
  executed_by: string | null;
  executed_at: Date | null;
  journal_id: string | null;
  cancelled_by: string | null;
  cancelled_at: Date | null;
  cancel_reason: string | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

// Phase 5 slice 2 (migration 017): expenses and capital movements
export type ExpenseCategory = 'SALARY' | 'RENT' | 'INSURANCE' | 'SMS' | 'OTHER';
export type CapitalDirection = 'INJECTION' | 'WITHDRAWAL';

export interface ExpensesTable {
  id: Generated<string>;
  category: ExpenseCategory;
  amount_irr: bigint;
  operating_account_id: string;
  bank_code: string;
  tracking_number: string;
  paid_at: Date;
  description: string;
  approval_request_id: string;
  requested_by: string;
  approved_by: string;
  journal_id: string;
  created_at: Generated<Date>;
}

export interface CapitalMovementsTable {
  id: Generated<string>;
  direction: CapitalDirection;
  amount_irr: bigint;
  operating_account_id: string;
  bank_code: string;
  tracking_number: string;
  note: string;
  approval_request_id: string;
  requested_by: string;
  approved_by: string;
  journal_id: string;
  created_at: Generated<Date>;
}

// Migration 018: one tracking number per company bank movement (P5-19)
export interface CompanyBankReferencesTable {
  bank_code: string;
  tracking_number: string;
  source_type: 'withdrawal' | 'treasury_transfer' | 'expense' | 'capital_movement' | 'hedge_cash_leg';
  source_id: string;
  created_at: Generated<Date>;
}

export type BusinessDayState = 'OPEN' | 'RECONCILED' | 'CLOSE_REQUESTED' | 'CLOSED';
export type ReconciliationCaseKind =
  | 'BANK_UNMATCHED_LINE'
  | 'BANK_UNMATCHED_JOURNAL'
  | 'BANK_BALANCE_DIFF'
  | 'BANK_STATEMENT_MISSING'
  | 'SEGREGATION_SHORTFALL'
  | 'SEGREGATION_EXCESS'
  | 'VAULT_COUNT_MISSING'
  | 'LEDGER_SNAPSHOT_DIFF'
  | 'COUNTERPARTY_DIFF'
  | 'COUNTERPARTY_STATEMENT_MISSING';
export type ReconciliationCaseState = 'OPEN' | 'CARRIED_FORWARD' | 'RESOLVED';

export interface BusinessDaysTable {
  business_date: string;
  cutoff_from: Timestamp;
  cutoff_to: Timestamp;
  state: Generated<BusinessDayState>;
  reconciled_at: NullableTimestamp;
  closed_by: string | null;
  closed_at: NullableTimestamp;
  close_approval_request_id: string | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface LedgerDailyBalancesTable {
  business_date: string;
  account_id: string;
  balance: bigint;
  created_at: Generated<Date>;
}

export interface ReconciliationRunsTable {
  id: Generated<string>;
  business_date: string;
  trigger: 'SCHEDULE' | 'MANUAL';
  requested_by: string | null;
  started_at: Generated<Date>;
  finished_at: NullableTimestamp;
  outcome: 'RECONCILED' | 'OPEN' | null;
  cases_opened: number | null;
  cases_resolved: number | null;
  blocking: number | null;
}

export interface ReconciliationCasesTable {
  id: Generated<string>;
  business_date: string;
  kind: ReconciliationCaseKind;
  ref_key: string;
  unit: LedgerUnit;
  amount: bigint;
  state: Generated<ReconciliationCaseState>;
  opened_run_id: string;
  resolved_run_id: string | null;
  resolved_by: string | null;
  resolution: 'NO_LONGER_FOUND' | 'MATCHED' | 'CORRECTED' | null;
  resolved_at: NullableTimestamp;
  carried_until: string | null;
  note: string | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
  resolved_ref_type: CaseResolvedRefType | null;
  resolved_ref_id: string | null;
  carry_approval_request_id: string | null;
}

// Phase 5 slice 4b (migration 021): resolutions and day close
export type CaseResolvedRefType = 'bank_statement_row' | 'correcting_journal' | 'treasury_transfer';
export type CorrectionTemplate = 'BANK_IN_TO_SUSPENSE' | 'BANK_OUT_TO_EXPENSES' | 'BANK_OUT_FROM_SUSPENSE';

// Phase 5 slice 4c (migration 022): counterparty statements
export interface CounterpartyStatementsTable {
  id: Generated<string>;
  counterparty_id: string;
  business_date: string;
  unit: LedgerUnit;
  revision: number;
  stated_net: bigint;
  note: string | null;
  entered_by: string;
  created_at: Generated<Date>;
}

export interface ReportRunsTable {
  id: string;
  kind: 'DAILY_TRADES' | 'FEES' | 'INVENTORY_COVERAGE' | 'DEPOSITS_WITHDRAWALS' | 'STAFF_ACTIVITY';
  period_from: string;
  period_to: string;
  trigger: 'SCHEDULE' | 'STAFF';
  requested_by: string | null;
  object_key: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  row_count: number;
  created_at: Generated<Date>;
}

/** 039: manual changes of a customer's balance; append-only. */
export interface WalletAdjustmentsTable {
  id: Generated<string>;
  customer_id: string;
  unit: LedgerUnit;
  direction: 'CREDIT' | 'DEBIT';
  amount: bigint;
  reason: string;
  journal_id: string;
  approval_request_id: string;
  requested_by: string;
  approved_by: string;
  created_at: Generated<Date>;
}

export interface CorrectingJournalsTable {
  id: Generated<string>;
  case_id: string;
  template: CorrectionTemplate;
  bank_kind: BankLedgerKind;
  bank_net_irr: bigint;
  note: string;
  journal_id: string;
  approval_request_id: string;
  requested_by: string;
  approved_by: string;
  created_at: Generated<Date>;
}

export interface Database {
  customers: CustomersTable;
  roles: RolesTable;
  permissions: PermissionsTable;
  role_permissions: RolePermissionsTable;
  staff_users: StaffUsersTable;
  staff_credential_handoffs: StaffCredentialHandoffsTable;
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
  company_operating_accounts: CompanyOperatingAccountsTable;
  treasury_transfers: TreasuryTransfersTable;
  expenses: ExpensesTable;
  capital_movements: CapitalMovementsTable;
  company_bank_references: CompanyBankReferencesTable;
  deposits: DepositsTable;
  bank_statement_rows: BankStatementRowsTable;
  bank_file_imports: BankFileImportsTable;
  bank_statements: BankStatementsTable;
  business_days: BusinessDaysTable;
  ledger_daily_balances: LedgerDailyBalancesTable;
  reconciliation_runs: ReconciliationRunsTable;
  reconciliation_cases: ReconciliationCasesTable;
  correcting_journals: CorrectingJournalsTable;
  wallet_adjustments: WalletAdjustmentsTable;
  counterparty_statements: CounterpartyStatementsTable;
  report_runs: ReportRunsTable;
  payout_batches: PayoutBatchesTable;
  withdrawals: WithdrawalsTable;
  customer_step_up_challenges: CustomerStepUpChallengesTable;
  customer_notifications: CustomerNotificationsTable;
  market_kill_switches: MarketKillSwitchesTable;
  market_special_days: MarketSpecialDaysTable;
  capacity_guards: CapacityGuardsTable;
  quotes: QuotesTable;
  orders: OrdersTable;
  order_events: OrderEventsTable;
  customer_trade_watch: CustomerTradeWatchTable;
  customer_notes: CustomerNotesTable;
  price_alerts: PriceAlertsTable;
  deliveries: DeliveriesTable;
  customer_passcodes: CustomerPasscodesTable;
  customer_preferences: CustomerPreferencesTable;
  support_tickets: SupportTicketsTable;
  support_messages: SupportMessagesTable;
  support_canned_replies: SupportCannedRepliesTable;
  broadcasts: BroadcastsTable;
  broadcast_recipients: BroadcastRecipientsTable;
  safe_access_log: SafeAccessLogTable;
  inventory_code_counters: InventoryCodeCountersTable;
  inventory_pieces: InventoryPiecesTable;
  inventory_piece_events: InventoryPieceEventsTable;
  inventory_backing_totals: InventoryBackingTotalsView;
  vault_counts: VaultCountsTable;
  vault_count_lines: VaultCountLinesTable;
  reconciliation_items: ReconciliationItemsTable;
  ledger_check_runs: LedgerCheckRunsTable;
  ledger_check_findings: LedgerCheckFindingsTable;
  counterparties: CounterpartiesTable;
  counterparty_events: CounterpartyEventsTable;
  hedge_trades: HedgeTradesTable;
  hedge_cash_legs: HedgeCashLegsTable;
  hedge_gold_legs: HedgeGoldLegsTable;
  hedge_allocations: HedgeAllocationsTable;
  hedge_proposal_decisions: HedgeProposalDecisionsTable;
}
