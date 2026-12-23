# Threat model — pricing and quotes (STRIDE)

Status: **implemented (Phase 3)**. Feed ticks (`PriceFeedPort`, fake adapter), publishing
(`POST /v1/staff/pricing/publish`), manual prices (`SET_MANUAL_PRICE` approval), spread / fee changes
(`UPDATE_SPREAD_FEE` approval), customer price reads (`GET /v1/prices*`), quotes (`POST /v1/quotes`) and
the `price.published` SSE event. Order-side threats live in [`oms.md`](oms.md).

| STRIDE | Threat | Mitigation (current) | Residual / open |
|---|---|---|---|
| **S**poofing | Fake feed pushes a bad mid price | Feeds only through the `PriceFeedPort` adapter; every tick and published row records its source; staff ingest / publish need `submit_price_fee_changes`, the staff IP allow-list and an Idempotency-Key | Real providers and BACKUP failover are Q7 / P3-20 |
| S | One staff member publishes a broken feed value by hand (ingest / publish) | Refused beyond `pricing.manual_max_move_ppm` from the price in force (`PRICE_MOVE_TOO_LARGE`, P3-55); the worker's own polling keeps the tighter spike filter | A wrong value inside the limit is still published |
| S | Customer forges a quote or a price | `POST /v1/quotes` takes preview inputs only (instrument, side, amount or quantity); price, fee and totals come from the latest published row; `POST /v1/orders` takes `{ quoteId }` only | — |
| **T**ampering | Price changed without oversight | Spread / fee / manual price only via approvals (maker ≠ checker); `published_prices` and `quotes` are append-only / immutable figures; publishing never edits a row | Kill switches and special days change directly (P3-13 / P3-14) |
| T | A mistyped spread or fee (90 %) | Spreads and fees stay within `pricing.max_spread_fee_ppm` for every request type (`SPREAD_FEE_TOO_LARGE`, P3-56) | Calendar extra spread is not capped |
| T | Rounding drift or float error | Integer-only `@sharghi/money` (`publishCustomerPrices`, `lockedPriceToman`, `computeQuoteAmounts`), one rounding step, property-tested; ESLint forbids float literals in money / trading code | — |
| T | Calendar extra (Friday) bypassed | `extraSpreadPpm` is read from `market.trading_hours` / special days at quote time and stored on the quote (`calendar_extra_ppm`); covered by `trading.hardening.test.ts` | Extra also widens SELL (P3-24) |
| **R**epudiation | "Who set that price?" | Published row stores source and ppm inputs; approvals + hash-chained audit record maker / checker; publish audited as `pricing.published` | — |
| **I**nformation disclosure | Customer sees both buy and sell prices / internal mid | Customer views carry one side price; quotes hide the reference mid and calendar extra (P3-27); SSE price events carry only published customer prices | — |
| **D**enial of service | Feed hangs during publish | Feed call happens before the transaction with a timeout (`PRICE_FEED_TIMEOUT_MS`, default 5 s) → 503, nothing written (exit test 6) | Spike guard not enforced (P3-16) |
| D | Stale price traded | Quotes refuse a published row older than `pricing.staleness_seconds` (`PRICE_STALE`, exit test 5); quotes expire by the DB clock (`QUOTE_EXPIRED`) | — |
| **E**levation of privilege | Manual emergency price abused | Second approval and `effective_until`; a newer manual price expires the previous one; at most `pricing.manual_max_move_ppm` from the price in force, checked at submit and again at approval, and the approver sees the distance (P3-55) | The limit itself changes with a second approval; two people together can still move the price in steps. Expiry is evaluated at read time (no job) |
