# Threat model — order management, desk and realtime (STRIDE)

Status: **implemented (Phase 3)**. Scope: `POST /v1/orders`, `GET /v1/orders*`, the desk
(`/v1/staff/desk/:id/{claim,release,handover,approve,reject}`), the review-deadline sweeper,
`GET /v1/staff/orders*`, `GET /v1/staff/dashboard`, the supervisory gateway (P3-8), the customer trade
watch list and the SSE streams (`GET /v1/stream`, `GET /v1/staff/stream`). Pricing / quotes:
[`pricing.md`](pricing.md). Ledger invariants: [`ledger.md`](ledger.md).

Exit evidence: `apps/api/src/modules/trading/trading.exit.test.ts` (brief §19) plus
`trading.hardening.test.ts`, `desk/desk.http.test.ts`, `oms/oms.http.test.ts`.

| STRIDE | Threat | Mitigation (current) | Residual / open |
|---|---|---|---|
| **S**poofing | Customer submits another customer's quote / reads another's order | Quote lookup and every customer order query are scoped by the session customer id (404 otherwise); IDOR covered in `oms.http.test.ts` | — |
| S | Staff session replayed from another browser | Staff sessions are bound to the user agent, IP allow-listed, MFA at login; SSE uses the same guards | — |
| **T**ampering | Client inflates a figure (price, fee, quantity) | Order body is `{ quoteId }`; every figure is copied from the stored quote; an `orders_guard` trigger makes the copied figures, quote link and deadline immutable | — |
| T | Double tap / retry places two orders | `Idempotency-Key` (UUIDv7) with stored response; the quote can be consumed once (`quotes.consumed_order_id`, unique `orders.quote_id`); per-customer advisory lock around submit (exit test 1) | — |
| T | Two managers decide one order | Row lock + optimistic `version` on every transition; claim is exclusive; only the claimant (or a GM with `decide_orders`) approves / rejects; concurrent approvals settle once (exit test 2) | GM override policy P3-36 |
| T | Approve races the deadline sweeper | Sweeper re-locks each row `FOR UPDATE SKIP LOCKED`; the transaction holding the row decides; approvals refuse after `review_deadline` by the DB clock (exit tests 3–4) | — |
| T | Oversell of the vault by concurrent BUY approvals | `capacity_guards` row lock per instrument around every settlement; settle check `vault − customer liabilities − quantity ≥ 0`; ledger `enforceCoverage` as the last line (hardening test) | First-approved wins over other open BUYs (P3-47) |
| T | Gold and coin sales at the same moment break the shared cash floor | Every SELL settlement locks all `capacity_guards` in code order (`lockTradeGuard`), so free cash is read one sale at a time (`trading.scale.test.ts`) | — |
| T | A desk member drains company cash by approving customers' sales | Under the cash guard an approval re-reads free cash: below the floor it needs `approve_below_cash_floor` (general manager only) and is recorded as such; more than there is, is refused for everyone, also at the deadline and in `completeTrade` | The gold reserve does not need the general manager (P6-62) |
| I | A customer probes the company's stock or cash with refused orders | One code and one message for both sides; the amount missing is never told | Someone who tries many sizes can still estimate the limit |
| T | Partial settlement on failure | Hold, state transition, settlement / release journal, timeline, audit and outbox commit in one transaction; any throw rolls all back | — |
| **R**epudiation | "Who approved this?" | `decided_by`, append-only `order_events` timeline (trigger), hash-chained audit per transition, journals carry the actor; AdminOrderDetail shows all of it | Order request idempotency key not linked to the order row |
| **I**nformation disclosure | Customer learns a fraud review happened | Customer status / outcome collapse `SUSPECTED_FRAUD` / `ACCOUNT_RESTRICTION` into `OTHER`; outbox and SSE payloads carry only the customer-safe reason | — |
| I | SSE leaks other customers' orders | Customer stream filters to `audience.customerId === session customer`; staff stream carries order ids and transition names only; events are derived from committed rows | — |
| I | Staff lists expose PII | Staff order views carry customer id and name only (no mobile / national ID); CSV export has the same columns | — |
| **D**enial of service | Supervisory system hangs | Supervisory call runs **before** the money transaction with a timeout (`SUPERVISORY_TIMEOUT_MS`, default 3 s); UNKNOWN / timeout → `MANUAL_REVIEW`, hold kept, no journal (exit test 6) | No retry job; desk re-approves |
| D | A database restart or cut connection takes the API down | Every pooled client has an error listener; the request fails and is retried with its key (`pool.test.ts`, [`../ops/TRADE_SCALE_TEST.md`](../ops/TRADE_SCALE_TEST.md)) | — |
| D | Restart mid-countdown loses orders | Deadline is `orders.review_deadline` against `now()`; nothing in memory; any instance's sweeper expires it once (exit test 3) | Sweeper runs in the API process (P3-39) |
| D | Many SSE clients / slow readers | Streams close after 15 min (reconnect re-runs the guard); 15 s heartbeat; ring buffer bounded at 256 events; polling fallback in the UI | Single-instance bus (ADR 0008) |
| **E**levation of privilege | Desk approves beyond price tolerance | `approve_out_of_tolerance` permission required when the adverse move exceeds `trading.price_tolerance_ppm` | — |
| E | Watched / restricted / blocked customer trades unattended | Watched customers never auto-approve (`CUSTOMER_WATCH` flag; setting needs `manage_block_customers`, audited); RESTRICTED refused at submit; BLOCKED refused by the session loader | Watch list has no UI yet |
| E | Killed side still trades | Quote and submit re-check market hours and kill switches; orders already at the desk continue by design (brief §2, P3-42) | — |
