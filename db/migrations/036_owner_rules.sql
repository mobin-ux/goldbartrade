-- 036_owner_rules.sql — the company cash floor, and who approves a hand check (P6-55, P6-60). Forward-only.
--
-- 1. `approve_below_cash_floor`: a customer's sale that leaves less free company cash than the
--    liquidity floor needs the general manager. Cash the company does not have, nobody may spend.
-- 2. The owner's choice (2026-12-23): receipts are checked by hand in mobile banking, often by one
--    person, so whoever records the bank line may also approve it. The single-approver cap and the two
--    different approvers above it still apply (service and the `deposits_two_person` check).

INSERT INTO permissions (code, description) VALUES
  ('approve_below_cash_floor', 'Approve below the company cash floor');

INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, 'approve_below_cash_floor' FROM roles r WHERE r.code = 'GENERAL_MANAGER';

ALTER TABLE deposits DROP CONSTRAINT deposits_bank_line_two_person;

-- As in 035, without the rule that the recorder never approves.
CREATE OR REPLACE FUNCTION deposits_bank_line_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  line record;
BEGIN
  IF OLD.bank_line_by IS NOT NULL AND NEW.bank_line_by IS DISTINCT FROM OLD.bank_line_by THEN
    RAISE EXCEPTION 'deposit %: bank_line_by is already set', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.state IN ('FIRST_APPROVED', 'APPROVED') AND NEW.state <> OLD.state THEN
    SELECT r.amount_irr, r.direction, r.matched_deposit_id
      INTO line FROM bank_statement_rows r WHERE r.id = NEW.statement_row_id;
    IF NOT FOUND OR line.matched_deposit_id IS DISTINCT FROM NEW.id OR line.amount_irr <> NEW.amount_irr OR line.direction <> 'CREDIT' THEN
      RAISE EXCEPTION 'deposit %: no bank line of this amount is linked', NEW.id USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
