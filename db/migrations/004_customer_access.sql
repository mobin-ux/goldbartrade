-- 004_customer_access.sql
-- Phase 2 (onboarding and wallet): KYC profiles and requests, bank instruments, deposits by
-- receipt, imported bank-statement rows, withdrawals and payout batches, step-up challenges,
-- customer notifications and the company receiving accounts (brief §§10–11).
--
-- Money never lives in these tables: balances are ledger accounts (002). A deposit or
-- withdrawal row only records the request and its state machine; every movement of money
-- is a journal referenced from the row.
--
-- PII (national ID, birth date, card and IBAN numbers) is stored encrypted (`enc:` prefix,
-- AES-256-GCM via the identity field key) with a keyed blind index for equality lookups and a
-- masked copy for display. Plain values never reach these tables.

-- ---------------------------------------------------------------------------
-- KYC
-- ---------------------------------------------------------------------------
CREATE TABLE customer_profiles (
  customer_id         uuid PRIMARY KEY REFERENCES customers (id),
  kyc_level           text NOT NULL DEFAULT 'L0' CHECK (kyc_level IN ('L0', 'L1', 'L2', 'L3')),
  national_id_enc     text CHECK (national_id_enc LIKE 'enc:%'),
  national_id_index   text UNIQUE,
  national_id_masked  text,
  birth_date_enc      text CHECK (birth_date_enc LIKE 'enc:%'),
  first_name          text,
  last_name           text,
  version             integer NOT NULL DEFAULT 1,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_profiles_national_id_ck CHECK ((national_id_enc IS NULL) = (national_id_index IS NULL)),
  CONSTRAINT customer_profiles_level_needs_id CHECK (kyc_level = 'L0' OR national_id_enc IS NOT NULL)
);

CREATE TABLE kyc_requests (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  customer_id   uuid NOT NULL REFERENCES customers (id),
  level         text NOT NULL CHECK (level IN ('L1', 'L2', 'L3')),
  state         text NOT NULL DEFAULT 'SUBMITTED'
                  CHECK (state IN ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'CORRECTION_REQUESTED')),
  check_result  text CHECK (check_result IN ('match', 'mismatch', 'unknown')),
  reason        text,
  reviewed_by   uuid REFERENCES staff_users (id),
  version       integer NOT NULL DEFAULT 1,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  decided_at    timestamptz
);
CREATE UNIQUE INDEX kyc_requests_open_uq ON kyc_requests (customer_id, level)
  WHERE state IN ('SUBMITTED', 'UNDER_REVIEW');
CREATE INDEX kyc_requests_state_idx ON kyc_requests (state, created_at);

CREATE TABLE kyc_documents (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  kyc_request_id  uuid NOT NULL REFERENCES kyc_requests (id),
  customer_id     uuid NOT NULL REFERENCES customers (id),
  kind            text NOT NULL CHECK (kind IN ('NATIONAL_ID_CARD', 'SELFIE_VIDEO')),
  object_key      text NOT NULL,
  content_type    text NOT NULL,
  size_bytes      integer NOT NULL CHECK (size_bytes > 0),
  sha256          text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kyc_request_id, kind)
);

-- ---------------------------------------------------------------------------
-- Bank instruments (customer cards and IBANs)
-- ---------------------------------------------------------------------------
CREATE TABLE bank_instruments (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  customer_id     uuid NOT NULL REFERENCES customers (id),
  kind            text NOT NULL CHECK (kind IN ('CARD', 'IBAN')),
  number_enc      text NOT NULL CHECK (number_enc LIKE 'enc:%'),
  number_index    text NOT NULL,
  masked          text NOT NULL,
  bank_code       text,
  holder_name     text,
  status          text NOT NULL DEFAULT 'PENDING'
                    CHECK (status IN ('PENDING', 'VERIFIED', 'REJECTED', 'UNKNOWN', 'DELETED')),
  inquiry_result  text CHECK (inquiry_result IN ('match', 'mismatch', 'unknown')),
  verified_at     timestamptz,
  deleted_at      timestamptz,
  version         integer NOT NULL DEFAULT 1,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bank_instruments_verified_ck CHECK (status <> 'VERIFIED' OR verified_at IS NOT NULL)
);
CREATE UNIQUE INDEX bank_instruments_active_uq ON bank_instruments (customer_id, kind, number_index)
  WHERE status <> 'DELETED';
CREATE INDEX bank_instruments_customer_idx ON bank_instruments (customer_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Company receiving accounts (shown to customers on the deposit screen)
-- Company account numbers are not customer PII and are stored in clear.
-- ---------------------------------------------------------------------------
CREATE TABLE company_receiving_accounts (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  bank_code     text NOT NULL CHECK (bank_code ~ '^[0-9]{3}$'),
  bank_name_fa  text NOT NULL,
  card_number   text NOT NULL CHECK (card_number ~ '^[0-9]{16}$'),
  iban          text NOT NULL UNIQUE CHECK (iban ~ '^IR[0-9]{24}$'),
  holder_name   text NOT NULL,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT company_receiving_accounts_bank_ck CHECK (substr(iban, 5, 3) = bank_code)
);

-- ---------------------------------------------------------------------------
-- Deposits by receipt: SUBMITTED -> UNDER_REVIEW -> AWAITING_STATEMENT -> FIRST_APPROVED
--                      -> APPROVED | REJECTED
-- ---------------------------------------------------------------------------
CREATE TABLE deposits (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  customer_id           uuid NOT NULL REFERENCES customers (id),
  amount_irr            bigint NOT NULL CHECK (amount_irr > 0),
  source_instrument_id  uuid NOT NULL REFERENCES bank_instruments (id),
  receiving_account_id  uuid NOT NULL REFERENCES company_receiving_accounts (id),
  bank_code             text NOT NULL CHECK (bank_code ~ '^[0-9]{3}$'),
  tracking_number       text NOT NULL CHECK (tracking_number ~ '^[A-Za-z0-9-]{4,64}$'),
  paid_at               timestamptz NOT NULL,
  receipt_object_key    text,
  state                 text NOT NULL DEFAULT 'SUBMITTED'
                          CHECK (state IN ('SUBMITTED', 'UNDER_REVIEW', 'AWAITING_STATEMENT',
                                           'FIRST_APPROVED', 'APPROVED', 'REJECTED')),
  card_check            text NOT NULL DEFAULT 'PENDING' CHECK (card_check IN ('PENDING', 'PASS', 'FAIL', 'UNKNOWN')),
  statement_check       text NOT NULL DEFAULT 'PENDING'
                          CHECK (statement_check IN ('PENDING', 'MATCHED', 'AMOUNT_MISMATCH')),
  statement_row_id      uuid UNIQUE,
  reject_reason         text CHECK (reject_reason IN ('CARD_OWNER_MISMATCH', 'NOT_IN_STATEMENT',
                                                      'DUPLICATE_TRACKING', 'AMOUNT_MISMATCH', 'UNREADABLE_IMAGE')),
  reject_note           text,
  refund_to_masked      text,
  first_approved_by     uuid REFERENCES staff_users (id),
  approved_by           uuid REFERENCES staff_users (id),
  journal_id            uuid REFERENCES ledger_journals (id),
  version               integer NOT NULL DEFAULT 1,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  decided_at            timestamptz,
  -- the tracking number is unique per bank (brief §10)
  CONSTRAINT deposits_tracking_uq UNIQUE (bank_code, tracking_number),
  CONSTRAINT deposits_two_person CHECK (
    approved_by IS NULL OR first_approved_by IS NULL OR approved_by <> first_approved_by
  ),
  CONSTRAINT deposits_approved_ck CHECK (
    state <> 'APPROVED' OR (journal_id IS NOT NULL AND statement_row_id IS NOT NULL
                             AND card_check = 'PASS' AND statement_check = 'MATCHED' AND approved_by IS NOT NULL)
  ),
  CONSTRAINT deposits_rejected_ck CHECK (state <> 'REJECTED' OR reject_reason IS NOT NULL),
  CONSTRAINT deposits_journal_only_when_approved CHECK (journal_id IS NULL OR state = 'APPROVED')
);
CREATE INDEX deposits_customer_idx ON deposits (customer_id, created_at DESC);
CREATE INDEX deposits_state_idx ON deposits (state, created_at);

CREATE TABLE bank_statement_rows (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  import_id            uuid NOT NULL,
  bank_code            text NOT NULL CHECK (bank_code ~ '^[0-9]{3}$'),
  tracking_number      text NOT NULL CHECK (tracking_number ~ '^[A-Za-z0-9-]{4,64}$'),
  amount_irr           bigint NOT NULL CHECK (amount_irr > 0),
  occurred_at          timestamptz NOT NULL,
  counterparty_enc     text NOT NULL CHECK (counterparty_enc LIKE 'enc:%'),
  counterparty_index   text NOT NULL,
  counterparty_masked  text NOT NULL,
  company_iban         text NOT NULL CHECK (company_iban ~ '^IR[0-9]{24}$'),
  matched_deposit_id   uuid UNIQUE REFERENCES deposits (id),
  imported_by          uuid REFERENCES staff_users (id),
  created_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bank_statement_rows_tracking_uq UNIQUE (bank_code, tracking_number)
);
CREATE INDEX bank_statement_rows_import_idx ON bank_statement_rows (import_id);

ALTER TABLE deposits
  ADD CONSTRAINT deposits_statement_row_fk FOREIGN KEY (statement_row_id) REFERENCES bank_statement_rows (id);

-- Statement rows are evidence: no DELETE, and the only permitted UPDATE is linking an
-- unmatched row to a deposit once.
CREATE OR REPLACE FUNCTION bank_statement_rows_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'bank statement rows cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.matched_deposit_id IS NOT NULL
     OR NEW.id <> OLD.id OR NEW.import_id <> OLD.import_id OR NEW.bank_code <> OLD.bank_code
     OR NEW.tracking_number <> OLD.tracking_number OR NEW.amount_irr <> OLD.amount_irr
     OR NEW.occurred_at <> OLD.occurred_at OR NEW.counterparty_enc <> OLD.counterparty_enc
     OR NEW.counterparty_index <> OLD.counterparty_index OR NEW.company_iban <> OLD.company_iban THEN
    RAISE EXCEPTION 'bank statement row % is immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bank_statement_rows_guard_bud BEFORE UPDATE OR DELETE ON bank_statement_rows
  FOR EACH ROW EXECUTE FUNCTION bank_statement_rows_guard();
CREATE TRIGGER bank_statement_rows_no_truncate BEFORE TRUNCATE ON bank_statement_rows
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------------
-- Withdrawals: REQUESTED -> ON_HOLD -> READY -> SECOND_APPROVAL -> PAID | RETURNED
--              (+ CANCELLED by the customer before a payout batch)
-- ---------------------------------------------------------------------------
CREATE TABLE payout_batches (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  created_by   uuid NOT NULL REFERENCES staff_users (id),
  item_count   integer NOT NULL CHECK (item_count > 0),
  total_irr    bigint NOT NULL CHECK (total_irr > 0),
  file_sha256  text NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER payout_batches_no_mutation BEFORE UPDATE OR DELETE ON payout_batches
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE TABLE withdrawals (
  id                    uuid PRIMARY KEY,
  customer_id           uuid NOT NULL REFERENCES customers (id),
  amount_irr            bigint NOT NULL CHECK (amount_irr > 0),
  bank_instrument_id    uuid NOT NULL REFERENCES bank_instruments (id),
  state                 text NOT NULL
                          CHECK (state IN ('REQUESTED', 'ON_HOLD', 'READY', 'SECOND_APPROVAL',
                                           'PAID', 'RETURNED', 'CANCELLED')),
  hold_reason           text,
  hold_until            timestamptz,
  payout_batch_id       uuid REFERENCES payout_batches (id),
  paid_bank_code        text CHECK (paid_bank_code ~ '^[0-9]{3}$'),
  paid_tracking_number  text CHECK (paid_tracking_number ~ '^[A-Za-z0-9-]{4,64}$'),
  first_approved_by     uuid REFERENCES staff_users (id),
  paid_by               uuid REFERENCES staff_users (id),
  return_reason         text,
  hold_journal_id       uuid NOT NULL REFERENCES ledger_journals (id),
  settle_journal_id     uuid REFERENCES ledger_journals (id),
  version               integer NOT NULL DEFAULT 1,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  decided_at            timestamptz,
  CONSTRAINT withdrawals_paid_ck CHECK (
    state <> 'PAID' OR (paid_tracking_number IS NOT NULL AND paid_bank_code IS NOT NULL
                        AND settle_journal_id IS NOT NULL AND paid_by IS NOT NULL)
  ),
  CONSTRAINT withdrawals_released_ck CHECK (
    state NOT IN ('RETURNED', 'CANCELLED') OR settle_journal_id IS NOT NULL
  ),
  CONSTRAINT withdrawals_two_person CHECK (
    paid_by IS NULL OR first_approved_by IS NULL OR paid_by <> first_approved_by
  )
);
CREATE UNIQUE INDEX withdrawals_paid_tracking_uq ON withdrawals (paid_bank_code, paid_tracking_number)
  WHERE paid_tracking_number IS NOT NULL;
CREATE INDEX withdrawals_customer_idx ON withdrawals (customer_id, created_at DESC);
CREATE INDEX withdrawals_state_idx ON withdrawals (state, created_at);

-- ---------------------------------------------------------------------------
-- Step-up SMS challenges (withdrawal confirmation). Bound to the exact operation through
-- context_hash so a code for one withdrawal cannot confirm another.
-- ---------------------------------------------------------------------------
CREATE TABLE customer_step_up_challenges (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  customer_id   uuid NOT NULL REFERENCES customers (id),
  purpose       text NOT NULL CHECK (purpose IN ('WITHDRAWAL')),
  context_hash  text NOT NULL,
  code_hash     text NOT NULL,
  expires_at    timestamptz NOT NULL,
  attempts      integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  consumed_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customer_step_up_customer_idx ON customer_step_up_challenges (customer_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Customer notifications (written by the outbox consumer; idempotent on the source event)
-- ---------------------------------------------------------------------------
CREATE TABLE customer_notifications (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  customer_id      uuid NOT NULL REFERENCES customers (id),
  kind             text NOT NULL,
  data_json        jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_event_id  uuid UNIQUE,
  read_at          timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customer_notifications_customer_idx ON customer_notifications (customer_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Seed: settings (Phase 2 locked defaults, see docs/OPEN_QUESTIONS.md P2-*)
-- ---------------------------------------------------------------------------
INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  ('payments.deposit_min_toman',               '100000',            'integer', true),
  ('payments.withdraw_min_toman',              '100000',            'integer', true),
  ('payments.deposit_withdraw_no_trade_rule',  '"manual_review"',   'string',  true),
  ('payments.no_trade_hold_hours',             '24',                'integer', true),
  ('payments.company_account_holder_name',     '"شرکت نمونه شرقی گلد"', 'string', false);

-- Placeholder receiving account (checksum-valid but fictitious numbers). Operations replaces
-- it with the real customer-funds account before launch.
INSERT INTO company_receiving_accounts (bank_code, bank_name_fa, card_number, iban, holder_name)
SELECT '017', 'بانک ملی', '6037990000000006', 'IR760170000000000000000001', s.value_json #>> '{}'
  FROM settings s
 WHERE s.key = 'payments.company_account_holder_name';

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
SELECT app_grant('customer_profiles', 'SELECT, INSERT, UPDATE');
SELECT app_grant('kyc_requests', 'SELECT, INSERT, UPDATE');
SELECT app_grant('kyc_documents', 'SELECT, INSERT');
SELECT app_grant('bank_instruments', 'SELECT, INSERT, UPDATE');
SELECT app_grant('company_receiving_accounts', 'SELECT');
SELECT app_grant('deposits', 'SELECT, INSERT, UPDATE');
SELECT app_grant('bank_statement_rows', 'SELECT, INSERT, UPDATE');
SELECT app_grant('payout_batches', 'SELECT, INSERT');
SELECT app_grant('withdrawals', 'SELECT, INSERT, UPDATE');
SELECT app_grant('customer_step_up_challenges', 'SELECT, INSERT, UPDATE');
SELECT app_grant('customer_notifications', 'SELECT, INSERT, UPDATE');
