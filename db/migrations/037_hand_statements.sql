-- 037_hand_statements.sql — a day's bank statement recorded by hand (P6-63). Forward-only.
--
-- The company has no bank file or bank API. Staff read the closing balance in mobile banking and
-- confirm which recorded movements the bank shows; that is stored as an ordinary statement, so every
-- rule stays: its arithmetic must hold, periods never overlap, lines are matched to one journal, and
-- the day closes through second approval. `source` keeps the two kinds of evidence apart.
ALTER TABLE bank_statements
  ADD COLUMN source text NOT NULL DEFAULT 'FILE' CHECK (source IN ('FILE', 'MANUAL'));

-- a line recorded by hand may now be money out (a payout, a bank fee), always with its recorder
ALTER TABLE bank_statement_rows
  DROP CONSTRAINT bank_statement_rows_manual_shape,
  ADD CONSTRAINT bank_statement_rows_manual_shape CHECK (source = 'FILE' OR imported_by IS NOT NULL);
