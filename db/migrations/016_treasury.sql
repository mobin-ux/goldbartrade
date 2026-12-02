-- 016_treasury.sql — Phase 5 slice 1: segregation of customer funds (P5-1, P5-2). Forward-only.
--
-- Customer trades move Rial between customers and the company inside the ledger, but the money
-- itself sits in two real bank accounts: the customer-funds account (deposits in, withdrawals out)
-- and the operating account (counterparties, expenses). A treasury transfer records a REAL bank
-- transfer between them, so the ledger keeps matching both bank statements.

-- ---------------------------------------------------------------------------
-- Real operating bank accounts (P5-2). Every company_receiving_accounts row is a customer-funds
-- account; operating accounts are kept apart so they are never shown to customers.
-- ---------------------------------------------------------------------------
CREATE TABLE company_operating_accounts (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  bank_code     text NOT NULL CHECK (bank_code ~ '^[0-9]{3}$'),
  bank_name_fa  text NOT NULL,
  iban          text NOT NULL UNIQUE CHECK (iban ~ '^IR[0-9]{24}$'),
  holder_name   text NOT NULL,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT company_operating_accounts_bank_ck CHECK (substr(iban, 5, 3) = bank_code)
);

-- Placeholder (fictitious numbers), like the receiving account in 004. Operations replaces it
-- with the real operating account before launch.
INSERT INTO company_operating_accounts (bank_code, bank_name_fa, iban, holder_name)
SELECT '017', 'بانک ملی', 'IR760170000000000000000002', s.value_json #>> '{}'
  FROM settings s
 WHERE s.key = 'payments.company_account_holder_name';

-- ---------------------------------------------------------------------------
-- Treasury transfers. REQUESTED lives in approval_requests (PENDING TREASURY_TRANSFER); the row is
-- created when a second person approves:  APPROVED -> EXECUTED | CANCELLED.
-- ---------------------------------------------------------------------------
CREATE TABLE treasury_transfers (
  id                          uuid PRIMARY KEY DEFAULT uuidv7(),
  direction                   text NOT NULL CHECK (direction IN ('SWEEP_TO_OPERATING', 'TOP_UP_CUSTOMER_FUNDS')),
  amount_irr                  bigint NOT NULL CHECK (amount_irr > 0),
  customer_funds_account_id   uuid NOT NULL REFERENCES company_receiving_accounts (id),
  operating_account_id        uuid NOT NULL REFERENCES company_operating_accounts (id),
  state                       text NOT NULL DEFAULT 'APPROVED' CHECK (state IN ('APPROVED', 'EXECUTED', 'CANCELLED')),
  approval_request_id         uuid NOT NULL UNIQUE REFERENCES approval_requests (id),
  requested_by                uuid NOT NULL REFERENCES staff_users (id),
  approved_by                 uuid NOT NULL REFERENCES staff_users (id),
  note                        text CHECK (note IS NULL OR length(note) <= 1000),
  bank_code                   text CHECK (bank_code ~ '^[0-9]{3}$'),
  tracking_number             text CHECK (tracking_number ~ '^[A-Za-z0-9-]{4,64}$'),
  executed_by                 uuid REFERENCES staff_users (id),
  executed_at                 timestamptz,
  journal_id                  uuid UNIQUE REFERENCES ledger_journals (id),
  cancelled_by                uuid REFERENCES staff_users (id),
  cancelled_at                timestamptz,
  cancel_reason               text CHECK (cancel_reason IS NULL OR length(cancel_reason) <= 500),
  version                     integer NOT NULL DEFAULT 1,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT treasury_transfers_maker_checker CHECK (requested_by <> approved_by),
  CONSTRAINT treasury_transfers_executed_shape CHECK (
    state <> 'EXECUTED' OR (journal_id IS NOT NULL AND tracking_number IS NOT NULL AND bank_code IS NOT NULL
                            AND executed_by IS NOT NULL AND executed_at IS NOT NULL)
  ),
  CONSTRAINT treasury_transfers_cancelled_shape CHECK (
    state <> 'CANCELLED' OR (cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL
                             AND journal_id IS NULL)
  )
);
CREATE UNIQUE INDEX treasury_transfers_tracking_uq ON treasury_transfers (bank_code, tracking_number)
  WHERE tracking_number IS NOT NULL;
CREATE INDEX treasury_transfers_state_idx ON treasury_transfers (state, created_at DESC);

-- The approved figures never change; only APPROVED rows move, and terminal rows are frozen.
CREATE OR REPLACE FUNCTION treasury_transfers_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'treasury transfers cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.state <> 'APPROVED' THEN
    RAISE EXCEPTION 'treasury transfer % is % and final', OLD.id, OLD.state USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.direction <> OLD.direction OR NEW.amount_irr <> OLD.amount_irr
     OR NEW.customer_funds_account_id <> OLD.customer_funds_account_id
     OR NEW.operating_account_id <> OLD.operating_account_id
     OR NEW.approval_request_id <> OLD.approval_request_id
     OR NEW.requested_by <> OLD.requested_by OR NEW.approved_by <> OLD.approved_by
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'treasury transfer % figures are immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER treasury_transfers_guard_bud BEFORE UPDATE OR DELETE ON treasury_transfers
  FOR EACH ROW EXECUTE FUNCTION treasury_transfers_guard();
CREATE TRIGGER treasury_transfers_no_truncate BEFORE TRUNCATE ON treasury_transfers
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------------
-- Customer-funds guard (brief §10, P5-1): company purchases and expenses can never be paid from
-- the customer-funds account. Only these journal types may touch it; enforced for every role.
-- Later Phase 5 slices extend the list with CREATE OR REPLACE (e.g. approved correcting journals).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ledger_customer_funds_journal_types() RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY[
    'DEPOSIT', 'WITHDRAWAL_PAID', 'TREASURY_TRANSFER',
    'REVERSAL:DEPOSIT', 'REVERSAL:WITHDRAWAL_PAID', 'REVERSAL:TREASURY_TRANSFER'
  ]::text[]
$$;

CREATE OR REPLACE FUNCTION ledger_customer_funds_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  journal_type text;
BEGIN
  IF EXISTS (SELECT 1 FROM ledger_accounts
              WHERE id = NEW.account_id AND owner_type = 'company' AND kind = 'customer_funds_bank') THEN
    SELECT type INTO STRICT journal_type FROM ledger_journals WHERE id = NEW.journal_id;
    IF NOT (journal_type = ANY (ledger_customer_funds_journal_types())) THEN
      RAISE EXCEPTION 'customer_funds_guard: journal type % may not touch the customer-funds account', journal_type
        USING ERRCODE = 'restrict_violation';  -- not 23514: the ledger maps that to insufficient funds
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ledger_entries_customer_funds_guard BEFORE INSERT ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION ledger_customer_funds_guard();

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
SELECT app_grant('company_operating_accounts', 'SELECT');
SELECT app_grant('treasury_transfers', 'SELECT, INSERT, UPDATE');
