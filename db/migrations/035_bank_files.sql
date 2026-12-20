-- 035_bank_files.sql — confirming receipts without a bank API (P6-53 to P6-61). Forward-only.
--
-- 1. The bank's own export (Excel / CSV) is read with a column mapping that staff choose once per
--    receiving account. Each import keeps the file's hash and the mapping it was read with.
-- 2. A person may also record one bank line by hand from the bank's website or app, or point at an
--    imported line the customer mistyped. A different person must then approve the credit, at any
--    amount: enforced here as well as in the service.
-- 3. A rejected deposit the customer can correct (brief §10) frees its tracking number and bank line.

-- ---------------------------------------------------------------------------
-- 1. Bank files
-- ---------------------------------------------------------------------------
CREATE TABLE bank_file_imports (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  receiving_account_id  uuid NOT NULL REFERENCES company_receiving_accounts (id),
  file_sha256           text NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  file_format           text NOT NULL CHECK (file_format IN ('XLSX', 'CSV', 'HTML')),
  mapping_json          jsonb NOT NULL,
  credit_lines          integer NOT NULL CHECK (credit_lines >= 0),
  inserted              integer NOT NULL CHECK (inserted >= 0),
  already_known         integer NOT NULL CHECK (already_known >= 0),
  conflicts             integer NOT NULL CHECK (conflicts >= 0),
  skipped               integer NOT NULL CHECK (skipped >= 0),
  imported_by           uuid NOT NULL REFERENCES staff_users (id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bank_file_imports_sum_ck CHECK (inserted + already_known + conflicts = credit_lines)
);
CREATE INDEX bank_file_imports_account_idx ON bank_file_imports (receiving_account_id, created_at DESC);
CREATE TRIGGER bank_file_imports_no_mutation BEFORE UPDATE OR DELETE ON bank_file_imports
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER bank_file_imports_no_truncate BEFORE TRUNCATE ON bank_file_imports
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();
SELECT app_grant('bank_file_imports', 'SELECT, INSERT');

-- ---------------------------------------------------------------------------
-- 2. Statement lines: no payer in many bank files; lines recorded by hand
-- ---------------------------------------------------------------------------
ALTER TABLE bank_statement_rows
  ALTER COLUMN counterparty_enc DROP NOT NULL,
  ALTER COLUMN counterparty_index DROP NOT NULL,
  ALTER COLUMN counterparty_masked DROP NOT NULL,
  ADD CONSTRAINT bank_statement_rows_counterparty_shape CHECK (
    (counterparty_enc IS NULL) = (counterparty_index IS NULL)
    AND (counterparty_enc IS NULL) = (counterparty_masked IS NULL)),
  ADD COLUMN source text NOT NULL DEFAULT 'FILE' CHECK (source IN ('FILE', 'MANUAL')),
  -- set when a bank file later shows the same line; until then a hand-recorded line is one
  -- person's word (plus the approver's)
  ADD COLUMN confirmed_import_id uuid,
  ADD COLUMN confirmed_at timestamptz,
  ADD CONSTRAINT bank_statement_rows_manual_shape CHECK (
    source = 'FILE' OR (direction = 'CREDIT' AND imported_by IS NOT NULL)),
  ADD CONSTRAINT bank_statement_rows_confirmed_shape CHECK (
    (confirmed_import_id IS NULL) = (confirmed_at IS NULL) AND (confirmed_at IS NULL OR source = 'MANUAL'));
CREATE INDEX bank_statement_rows_unconfirmed_idx ON bank_statement_rows (company_iban, amount_irr)
  WHERE source = 'MANUAL' AND confirmed_at IS NULL;
-- unmatched credits of one account and amount: what staff pick from for a mistyped receipt
CREATE INDEX bank_statement_rows_open_credit_idx ON bank_statement_rows (company_iban, amount_irr)
  WHERE matched_deposit_id IS NULL AND matched_kind IS NULL AND direction = 'CREDIT';

-- As in 021, plus: the confirmation columns are set once, and the link to a deposit may be taken
-- back only when that deposit was rejected (the line is then free for the corrected one).
CREATE OR REPLACE FUNCTION bank_statement_rows_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  links constant text[] := ARRAY['matched_deposit_id', 'statement_id', 'matched_kind', 'matched_id',
                                 'matched_journal_id', 'matched_at', 'matched_by',
                                 'confirmed_import_id', 'confirmed_at'];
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
      IF col = 'matched_deposit_id' AND NEW.matched_deposit_id IS NULL AND OLD.matched_kind IS NULL
         AND EXISTS (SELECT 1 FROM deposits d WHERE d.id = OLD.matched_deposit_id AND d.state = 'REJECTED' AND d.statement_row_id IS NULL) THEN
        CONTINUE;
      END IF;
      RAISE EXCEPTION 'bank statement row %: % is already set', OLD.id, col USING ERRCODE = 'restrict_violation';
    END IF;
  END LOOP;
  -- matched_by is written together with the match, never added to an automatic match later
  IF OLD.matched_kind IS NOT NULL AND OLD.matched_by IS NULL AND NEW.matched_by IS NOT NULL THEN
    RAISE EXCEPTION 'bank statement row %: matched_by is already decided', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Deposits: who confirmed the bank line by hand, and the two-person rule
-- ---------------------------------------------------------------------------
ALTER TABLE deposits
  ADD COLUMN bank_line_by uuid REFERENCES staff_users (id),
  ADD CONSTRAINT deposits_bank_line_shape CHECK (bank_line_by IS NULL OR statement_row_id IS NOT NULL OR state = 'REJECTED'),
  ADD CONSTRAINT deposits_bank_line_two_person CHECK (
    bank_line_by IS NULL
    OR (approved_by IS DISTINCT FROM bank_line_by AND first_approved_by IS DISTINCT FROM bank_line_by));

-- The last check before money is credited: the linked line is this deposit's, for exactly this
-- amount, and whoever typed a line by hand is not among the approvers, however it was linked.
CREATE OR REPLACE FUNCTION deposits_bank_line_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  line record;
BEGIN
  IF OLD.bank_line_by IS NOT NULL AND NEW.bank_line_by IS DISTINCT FROM OLD.bank_line_by THEN
    RAISE EXCEPTION 'deposit %: bank_line_by is already set', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.state IN ('FIRST_APPROVED', 'APPROVED') AND NEW.state <> OLD.state THEN
    SELECT r.source, r.imported_by, r.confirmed_at, r.amount_irr, r.direction, r.matched_deposit_id
      INTO line FROM bank_statement_rows r WHERE r.id = NEW.statement_row_id;
    IF NOT FOUND OR line.matched_deposit_id IS DISTINCT FROM NEW.id OR line.amount_irr <> NEW.amount_irr OR line.direction <> 'CREDIT' THEN
      RAISE EXCEPTION 'deposit %: no bank line of this amount is linked', NEW.id USING ERRCODE = 'check_violation';
    END IF;
    IF line.source = 'MANUAL' AND line.confirmed_at IS NULL
       AND (line.imported_by IS NOT DISTINCT FROM NEW.approved_by OR line.imported_by IS NOT DISTINCT FROM NEW.first_approved_by) THEN
      RAISE EXCEPTION 'deposit %: the person who recorded the bank line cannot approve it', NEW.id USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER deposits_bank_line_guard_bu BEFORE UPDATE ON deposits
  FOR EACH ROW EXECUTE FUNCTION deposits_bank_line_guard();

-- A tracking number stays unique per bank among deposits that count. A rejection the customer can
-- correct (not in the statement, wrong amount, unreadable image) lets them register it again; a
-- third-party payment (to be refunded) or a duplicate never can.
ALTER TABLE deposits DROP CONSTRAINT deposits_tracking_uq;
CREATE UNIQUE INDEX deposits_tracking_uq ON deposits (bank_code, tracking_number)
  WHERE state <> 'REJECTED' OR reject_reason IN ('CARD_OWNER_MISMATCH', 'DUPLICATE_TRACKING');
