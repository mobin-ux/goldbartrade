-- 025_instrument_pricing.sql — admin slice A: spreads and fee per instrument (P3-15, UI-21).
-- Forward-only.
--
-- AdminPricing sets the buy spread, sell spread and fee for each instrument on its own. Each
-- instrument gets its own setting keys, started from the current value of the shared key so no
-- published price changes. The shared keys stay: an UPDATE_SPREAD_FEE without a scope still
-- writes them and every instrument's keys.

INSERT INTO settings (key, value_json, value_type, affects_money)
SELECT s.key || '.' || i.code, s.value_json, s.value_type, true
  FROM (
    SELECT DISTINCT ON (key) key, value_json, value_type
      FROM settings
     WHERE key IN ('pricing.buy_spread_ppm', 'pricing.sell_spread_ppm', 'fees.commission_ppm')
       AND effective_from <= now()
     ORDER BY key, effective_from DESC
  ) s
 CROSS JOIN instruments i
 WHERE i.code IN ('GOLD_750', 'EMAMI_COIN')
   AND NOT EXISTS (SELECT 1 FROM settings x WHERE x.key = s.key || '.' || i.code);
