-- 023_finance.sql — Phase 5 slice 5a: finance read model (P5-11, P5-28). Forward-only.
--
-- A hedge trade records the market mid it was opened against, so the counterparty price
-- improvement can be measured like the customer spread. Trades opened before this migration
-- keep NULL and add no improvement (P5-28 e).

ALTER TABLE hedge_trades
  ADD COLUMN reference_mid_toman bigint CHECK (reference_mid_toman IS NULL OR reference_mid_toman > 0);
-- The 011 guard keeps every column but its mutable list fixed, so the mid can never change once set.

-- Period reads: orders by their completing journal, hedge trades by time.
CREATE INDEX IF NOT EXISTS orders_journal_idx ON orders (journal_id) WHERE journal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS hedge_trades_created_idx ON hedge_trades (created_at);
