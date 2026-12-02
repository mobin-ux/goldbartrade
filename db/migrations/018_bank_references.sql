-- 018_bank_references.sql — one bank tracking number per company bank movement (P5-19). Forward-only.
--
-- A tracking number identifies one movement at one bank. Withdrawal payouts, treasury transfers,
-- expenses and capital movements live in four tables, so per-table unique keys cannot stop the
-- same number being recorded twice across them (by a concurrent request, or by a payout that only
-- checked other payouts). Every recorded reference is registered here by trigger; the primary key
-- makes the database the final word. Statement matching (slice 3) relies on it.

CREATE TABLE company_bank_references (
  bank_code        text NOT NULL CHECK (bank_code ~ '^[0-9]{3}$'),
  tracking_number  text NOT NULL CHECK (tracking_number ~ '^[A-Za-z0-9-]{4,64}$'),
  source_type      text NOT NULL CHECK (source_type IN ('withdrawal', 'treasury_transfer', 'expense', 'capital_movement')),
  source_id        uuid NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bank_code, tracking_number),
  UNIQUE (source_type, source_id)
);
CREATE TRIGGER company_bank_references_no_mutation BEFORE UPDATE OR DELETE ON company_bank_references
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER company_bank_references_no_truncate BEFORE TRUNCATE ON company_bank_references
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- Existing rows first (a pre-existing cross-table duplicate keeps its first registration).
INSERT INTO company_bank_references (bank_code, tracking_number, source_type, source_id, created_at)
SELECT paid_bank_code, paid_tracking_number, 'withdrawal', id, updated_at
  FROM withdrawals WHERE paid_tracking_number IS NOT NULL
ON CONFLICT DO NOTHING;
INSERT INTO company_bank_references (bank_code, tracking_number, source_type, source_id, created_at)
SELECT bank_code, tracking_number, 'treasury_transfer', id, updated_at
  FROM treasury_transfers WHERE tracking_number IS NOT NULL
ON CONFLICT DO NOTHING;
INSERT INTO company_bank_references (bank_code, tracking_number, source_type, source_id, created_at)
SELECT bank_code, tracking_number, 'expense', id, created_at FROM expenses
ON CONFLICT DO NOTHING;
INSERT INTO company_bank_references (bank_code, tracking_number, source_type, source_id, created_at)
SELECT bank_code, tracking_number, 'capital_movement', id, created_at FROM capital_movements
ON CONFLICT DO NOTHING;

-- Registration runs as the definer: the application role can read the register but never write it.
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
                END;
    IF TG_OP = 'UPDATE' THEN old_track := OLD.tracking_number; END IF;
  END IF;
  IF ref_track IS NOT NULL AND old_track IS NULL THEN
    INSERT INTO company_bank_references (bank_code, tracking_number, source_type, source_id)
    VALUES (ref_bank, ref_track, ref_type, NEW.id);
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER withdrawals_bank_reference AFTER INSERT OR UPDATE OF paid_tracking_number ON withdrawals
  FOR EACH ROW EXECUTE FUNCTION register_bank_reference();
CREATE TRIGGER treasury_transfers_bank_reference AFTER INSERT OR UPDATE OF tracking_number ON treasury_transfers
  FOR EACH ROW EXECUTE FUNCTION register_bank_reference();
CREATE TRIGGER expenses_bank_reference AFTER INSERT ON expenses
  FOR EACH ROW EXECUTE FUNCTION register_bank_reference();
CREATE TRIGGER capital_movements_bank_reference AFTER INSERT ON capital_movements
  FOR EACH ROW EXECUTE FUNCTION register_bank_reference();

SELECT app_grant('company_bank_references', 'SELECT');
