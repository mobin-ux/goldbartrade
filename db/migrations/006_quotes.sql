-- 006_quotes.sql
-- Phase 3 slice 2: customer quotes. A quote locks a price and every amount for
-- `trading.quote_validity_seconds`; order submit (next slice) consumes it once.
-- Lifecycle: ISSUED -> CONSUMED (consumed_order_id set) | EXPIRED (now() >= expires_at).

CREATE TABLE quotes (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  human_code           text NOT NULL UNIQUE CHECK (human_code ~ '^Q-[0-9A-F]{12}$'),
  customer_id          uuid NOT NULL REFERENCES customers (id),
  instrument_code      text NOT NULL REFERENCES instruments (code),
  side                 text NOT NULL CHECK (side IN ('BUY', 'SELL')),
  -- Toman per gram (GOLD_750) or per coin (EMAMI_COIN), calendar extra included.
  locked_price_toman   bigint NOT NULL CHECK (locked_price_toman > 0),
  reference_mid_toman  bigint NOT NULL CHECK (reference_mid_toman > 0),
  fee_ppm              bigint NOT NULL CHECK (fee_ppm >= 0 AND fee_ppm < 1000000),
  calendar_extra_ppm   bigint NOT NULL DEFAULT 0 CHECK (calendar_extra_ppm >= 0),
  -- mg of 750-equivalent gold or whole coins.
  quantity             bigint NOT NULL CHECK (quantity > 0),
  -- Rial. BUY: total = notional + fee (what the customer pays).
  --       SELL: total = notional − fee (what the customer receives).
  notional_irr         bigint NOT NULL CHECK (notional_irr > 0),
  fee_irr              bigint NOT NULL CHECK (fee_irr >= 0),
  total_irr            bigint NOT NULL CHECK (total_irr > 0),
  input_mode           text NOT NULL CHECK (input_mode IN ('TOMAN', 'QUANTITY')),
  published_price_id   uuid REFERENCES published_prices (id),
  expires_at           timestamptz NOT NULL,
  -- FK to orders is added with the OMS migration.
  consumed_order_id    uuid,
  created_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT quotes_total_shape CHECK (
    (side = 'BUY' AND total_irr = notional_irr + fee_irr)
    OR (side = 'SELL' AND total_irr = notional_irr - fee_irr)
  ),
  CONSTRAINT quotes_expiry_after_creation CHECK (expires_at > created_at)
);

CREATE INDEX quotes_customer_idx ON quotes (customer_id, created_at DESC);
CREATE INDEX quotes_expires_at_idx ON quotes (expires_at);
CREATE UNIQUE INDEX quotes_consumed_order_uq ON quotes (consumed_order_id) WHERE consumed_order_id IS NOT NULL;

-- Quote figures are authoritative for the order: no DELETE, and the only permitted UPDATE
-- is setting consumed_order_id once.
CREATE OR REPLACE FUNCTION quotes_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'quotes cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.consumed_order_id IS NOT NULL OR NEW.consumed_order_id IS NULL
     OR (to_jsonb(NEW) - 'consumed_order_id') <> (to_jsonb(OLD) - 'consumed_order_id') THEN
    RAISE EXCEPTION 'quote % is immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER quotes_guard_bud BEFORE UPDATE OR DELETE ON quotes
  FOR EACH ROW EXECUTE FUNCTION quotes_guard();
CREATE TRIGGER quotes_no_truncate BEFORE TRUNCATE ON quotes
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

SELECT app_grant('quotes', 'SELECT, INSERT, UPDATE');
