-- 019_bank_statements_v2.sql — Phase 5 slice 3: bank statements for both company accounts, with
-- debits, and matching of statement lines to company money movements (P5-1, P5-2, P5-19, P5-20).
-- Forward-only.
--
-- Phase 2 imported credit lines of the customer-funds account only, to confirm deposits. A v2
-- statement covers one real account (customer-funds or operating) for a period, carries its
-- opening and closing balance, and holds credits and debits. Each line is later matched to the one
-- ledger journal that recorded the same real movement (same bank tracking number, account kind,
-- direction and amount). Lines stay immutable apart from link columns, each set once.

-- ---------------------------------------------------------------------------
-- Statement header: one per imported file and real account.
-- ---------------------------------------------------------------------------
CREATE TABLE bank_statements (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  company_iban         text NOT NULL CHECK (company_iban ~ '^IR[0-9]{24}$'),
  bank_code            text NOT NULL CHECK (bank_code ~ '^[0-9]{3}$'),
  ledger_kind          text NOT NULL CHECK (ledger_kind IN ('customer_funds_bank', 'operating_bank')),
  period_from          timestamptz NOT NULL,
  period_to            timestamptz NOT NULL,
  opening_balance_irr  bigint NOT NULL,
  closing_balance_irr  bigint NOT NULL,
  credit_total_irr     bigint NOT NULL CHECK (credit_total_irr >= 0),
  debit_total_irr      bigint NOT NULL CHECK (debit_total_irr >= 0),
  line_count           integer NOT NULL CHECK (line_count >= 0),
  file_sha256          text NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  imported_by          uuid NOT NULL REFERENCES staff_users (id),
  created_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bank_statements_period_ck CHECK (period_from < period_to),
  CONSTRAINT bank_statements_bank_ck CHECK (substr(company_iban, 5, 3) = bank_code),
  -- the bank's own arithmetic: a statement whose lines do not explain its balances is refused
  CONSTRAINT bank_statements_balance_ck CHECK (opening_balance_irr + credit_total_irr - debit_total_irr = closing_balance_irr),
  CONSTRAINT bank_statements_file_uq UNIQUE (company_iban, file_sha256)
);
CREATE INDEX bank_statements_account_idx ON bank_statements (company_iban, period_to DESC);

-- Periods of one account never overlap, so every line belongs to exactly one statement. The
-- per-account advisory lock serialises concurrent imports of the same account.
CREATE OR REPLACE FUNCTION bank_statements_no_overlap() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('bank_statements:' || NEW.company_iban));
  IF EXISTS (
    SELECT 1 FROM bank_statements s
     WHERE s.company_iban = NEW.company_iban
       AND tstzrange(s.period_from, s.period_to) && tstzrange(NEW.period_from, NEW.period_to)
  ) THEN
    RAISE EXCEPTION 'bank_statements_overlap: account % already has a statement in this period', NEW.company_iban
      USING ERRCODE = 'exclusion_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bank_statements_no_overlap_bi BEFORE INSERT ON bank_statements
  FOR EACH ROW EXECUTE FUNCTION bank_statements_no_overlap();
CREATE TRIGGER bank_statements_no_mutation BEFORE UPDATE OR DELETE ON bank_statements
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER bank_statements_no_truncate BEFORE TRUNCATE ON bank_statements
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------------
-- Statement lines: direction, owning statement, and the matched movement.
-- ---------------------------------------------------------------------------
ALTER TABLE bank_statement_rows
  ADD COLUMN direction text NOT NULL DEFAULT 'CREDIT' CHECK (direction IN ('CREDIT', 'DEBIT')),
  ADD COLUMN statement_id uuid REFERENCES bank_statements (id),
  ADD COLUMN matched_kind text CHECK (matched_kind IN ('deposit', 'withdrawal', 'treasury_transfer', 'expense',
                                                      'capital_movement', 'hedge_cash_leg')),
  ADD COLUMN matched_id uuid,
  ADD COLUMN matched_journal_id uuid REFERENCES ledger_journals (id),
  ADD COLUMN matched_at timestamptz,
  ADD CONSTRAINT bank_statement_rows_match_shape CHECK (
    (matched_kind IS NULL) = (matched_id IS NULL)
    AND (matched_kind IS NULL) = (matched_journal_id IS NULL)
    AND (matched_kind IS NULL) = (matched_at IS NULL)),
  ADD CONSTRAINT bank_statement_rows_deposit_match CHECK (
    matched_kind IS DISTINCT FROM 'deposit' OR (direction = 'CREDIT' AND matched_id = matched_deposit_id));

-- A tracking number is unique per real account, not per bank: a transfer between two company
-- accounts at the same bank shows the same number on both statements (debit on one, credit on the
-- other). Phase 2 rows keep their key under the new rule.
ALTER TABLE bank_statement_rows DROP CONSTRAINT bank_statement_rows_tracking_uq;
ALTER TABLE bank_statement_rows
  ADD CONSTRAINT bank_statement_rows_account_tracking_uq UNIQUE (company_iban, tracking_number);
CREATE INDEX bank_statement_rows_tracking_idx ON bank_statement_rows (bank_code, tracking_number);
CREATE INDEX bank_statement_rows_statement_idx ON bank_statement_rows (statement_id);
-- One line per side of a journal: a transfer journal matches one debit and one credit line,
-- every other bank journal exactly one line.
CREATE UNIQUE INDEX bank_statement_rows_journal_side_uq ON bank_statement_rows (matched_journal_id, direction)
  WHERE matched_journal_id IS NOT NULL;

-- Rows are evidence: no DELETE; the figures never change; each link column is set at most once
-- (the Phase 2 deposit link, the owning statement, and the matched movement).
CREATE OR REPLACE FUNCTION bank_statement_rows_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  links constant text[] := ARRAY['matched_deposit_id', 'statement_id', 'matched_kind', 'matched_id',
                                 'matched_journal_id', 'matched_at'];
  col text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'bank statement rows cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF (to_jsonb(NEW) - links) <> (to_jsonb(OLD) - links) THEN
    RAISE EXCEPTION 'bank statement row % is immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  FOREACH col IN ARRAY links LOOP
    IF to_jsonb(OLD) -> col <> 'null'::jsonb AND to_jsonb(OLD) -> col IS DISTINCT FROM to_jsonb(NEW) -> col THEN
      RAISE EXCEPTION 'bank statement row %: % is already set', OLD.id, col USING ERRCODE = 'restrict_violation';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- Hedge cash legs carry the bank tracking number of the real payment (P5-20), registered like
-- every other company movement (P5-19) so the statement line can be matched.
-- ---------------------------------------------------------------------------
ALTER TABLE hedge_cash_legs
  ADD COLUMN operating_account_id uuid REFERENCES company_operating_accounts (id),
  ADD COLUMN bank_code text CHECK (bank_code ~ '^[0-9]{3}$'),
  ADD COLUMN tracking_number text CHECK (tracking_number ~ '^[A-Za-z0-9-]{4,64}$'),
  ADD CONSTRAINT hedge_cash_legs_tracking_shape CHECK (
    (tracking_number IS NULL) = (bank_code IS NULL) AND (tracking_number IS NULL) = (operating_account_id IS NULL)),
  ADD CONSTRAINT hedge_cash_legs_tracking_when_settled CHECK (
    tracking_number IS NULL OR state IN ('PAID', 'RECEIVED'));

CREATE OR REPLACE FUNCTION hedge_cash_legs_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY['state', 'bank_reference', 'journal_id', 'settled_by', 'settled_at', 'version', 'updated_at',
                                   'operating_account_id', 'bank_code', 'tracking_number'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'hedge cash legs cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.state <> 'PENDING' THEN
    RAISE EXCEPTION 'hedge cash leg % is final (%)', OLD.id, OLD.state USING ERRCODE = 'restrict_violation';
  END IF;
  IF (to_jsonb(NEW) - mutable) <> (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'hedge cash leg % amount is immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'hedge cash leg % version must increase by one', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;

ALTER TABLE company_bank_references DROP CONSTRAINT company_bank_references_source_type_check;
ALTER TABLE company_bank_references ADD CONSTRAINT company_bank_references_source_type_check
  CHECK (source_type IN ('withdrawal', 'treasury_transfer', 'expense', 'capital_movement', 'hedge_cash_leg'));

CREATE OR REPLACE FUNCTION register_bank_reference() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  ref_bank  text;
  ref_track text;
  old_track text;
  ref_type  text;
BEGIN
  IF TG_TABLE_NAME = 'withdrawals' THEN
    ref_bank := NEW.paid_bank_code;
    ref_track := NEW.paid_tracking_number;
    ref_type := 'withdrawal';
    IF TG_OP = 'UPDATE' THEN old_track := OLD.paid_tracking_number; END IF;
  ELSE
    ref_bank := NEW.bank_code;
    ref_track := NEW.tracking_number;
    ref_type := CASE TG_TABLE_NAME
                  WHEN 'treasury_transfers' THEN 'treasury_transfer'
                  WHEN 'expenses' THEN 'expense'
                  WHEN 'capital_movements' THEN 'capital_movement'
                  WHEN 'hedge_cash_legs' THEN 'hedge_cash_leg'
                END;
    IF TG_OP = 'UPDATE' THEN old_track := OLD.tracking_number; END IF;
  END IF;
  IF ref_track IS NOT NULL AND old_track IS NULL THEN
    INSERT INTO company_bank_references (bank_code, tracking_number, source_type, source_id)
    VALUES (ref_bank, ref_track, ref_type, NEW.id);
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER hedge_cash_legs_bank_reference AFTER UPDATE OF tracking_number ON hedge_cash_legs
  FOR EACH ROW EXECUTE FUNCTION register_bank_reference();

SELECT app_grant('bank_statements', 'SELECT, INSERT');
