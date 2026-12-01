-- Step 2 slice 4: price feed poller with the brief §8 spike filter. Forward-only.

-- A tick the spike filter refused is still stored (audit, charts) but marked: it never becomes
-- the baseline, a published price or the OMS "current mid".
ALTER TABLE price_ticks
  ADD COLUMN rejected_reason text CHECK (rejected_reason IN ('SPIKE'));

-- "When was this instrument last polled" (DB clock), for the poll interval across worker instances.
CREATE INDEX price_ticks_ingested_idx ON price_ticks (instrument_code, ingested_at DESC);

-- W-4: off until the owner sets a frequency (brief Q7). Affects published prices, so a change
-- goes through UPDATE_SETTING_MONEY (second approval).
INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  ('pricing.feed_poll_seconds', '0', 'integer', true)
ON CONFLICT DO NOTHING;
