-- Step 2 slice 2: outbox dispatcher (worker). Forward-only.
-- W-5: an event is retried with backoff (2^n s, capped at 5 min) and parked after this many
-- failed attempts. Operational, not money: no second approval needed to change it.
INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  ('outbox.max_attempts', '10', 'integer', false)
ON CONFLICT DO NOTHING;

-- Parked events (attempts exhausted) are what staff need to look at.
CREATE INDEX IF NOT EXISTS outbox_events_parked_idx ON outbox_events (created_at)
  WHERE published_at IS NULL AND attempts > 0;
