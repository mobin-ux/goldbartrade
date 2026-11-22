# Threat model — pricing (STRIDE) — stub

Status: tables (`price_sources`, `price_ticks`, `published_prices`, `manual_prices`), instruments seed and
the integer pricing math in `@sharghi/money` exist. Feed adapters, publishing use cases and the worker
poller are **not built yet**; update this file in the same change that adds them.

| STRIDE | Threat | Planned / current mitigation |
|---|---|---|
| **S**poofing | Fake feed pushes a bad mid price | Feeds only through the `PriceFeedPort` adapter; source recorded on every tick and published price |
| **T**ampering | Price changed without oversight | Spread/fee/manual price changes only via `UPDATE_SPREAD_FEE` / `SET_MANUAL_PRICE` approvals; `published_prices` is append-only (trigger); `manual_prices` has a CHECK that creator ≠ approver and an ACTIVE row needs an approver |
| T | Rounding drift or float error | Integer-only `roundHalfAwayToStepToman` / `publishCustomerPrices`, single rounding step, property-tested |
| **R**epudiation | "Who set that price?" | Published row stores source and ppm inputs; approvals + audit record maker/checker |
| **I**nformation disclosure | Customer sees both buy and sell prices | Naming rule (`customerBuyToman` / `customerSellToman`); UI shows one price per screen |
| **D**enial of service | Stale or spiking feed | `pricing.staleness_seconds` and `pricing.spike_ppm_per_minute` settings (enforcement lands with the feed poller) |
| **E**levation of privilege | Manual emergency price abused | Needs second approval and `effective_until` (expiry job pending) |

Open: spreads have no seed value (P1-10); feed JSON shape is a fixture until a provider is chosen (P1-4).
