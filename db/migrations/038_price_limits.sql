-- 038_price_limits.sql — how far a price or a fee may be set by hand (P3-52, P3-53). Forward-only.
--
-- A second approver can miss a wrong digit: a manual price 100 times too high was approved and paid
-- a customer from it. Both figures are PROVISIONAL (5 %) until the owner confirms them, and both
-- change only through a second approval, like every pricing rule.
--   - pricing.manual_max_move_ppm: a manual price, or a feed price staff bring in by hand, may differ
--     at most this much from the price in force.
--   - pricing.max_spread_fee_ppm: the largest spread or fee.
INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  ('pricing.manual_max_move_ppm', '50000', 'integer', true),
  ('pricing.max_spread_fee_ppm',  '50000', 'integer', true);
