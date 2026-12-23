# Large-scale buy / sell test, December 2026

What was run, what broke, what was changed. Rerun it with `tools/scale-test/run.mjs` (its header lists the
settings). It refuses any database that is not on the same machine, and must never be pointed at the server.

## Setup

The real stack over HTTP, on one Windows PC with 8 cores: two API processes, the worker and PostgreSQL 18.7 with every
migration, the application connected as the least-privilege `sharghi_app` role. SMS, card and identity
inquiry, and the price feed are the project's fakes. The live server was not touched.

Customers sign in, pass KYC, deposit, trade and withdraw at the same time. They double-tap, open a second tab,
retry after a lost connection and try other people's quotes and tracking numbers. Finance imports statements (both
formats), types lines by hand and presses approve together; three desk staff reach for the same orders; the price
keeps moving. Mid-run every database connection is cut, then one API process and the worker are killed.

Afterwards every wallet, hold, commission and metal balance is recomputed from the orders, deposits and
withdrawals and compared with the ledger, and the audit chain is verified. During the scarcity run, company cash
and vault cover are also checked about eight times a second.

## Runs

| Run | Orders | Result |
|---|---|---|
| 80 customers, 40 s, faults, before any fix | 387 | Both API processes crashed (problem 1). Money stayed correct. |
| 80 customers, 40 s, faults, after fix 1 | 634 (15.8 a second) | Every balance explained, 1,518 journals, 0 deadlocks |
| Scarcity: 50 customers who hold metal and mostly sell, 120 g and 12 coins free, cash 1 bn Rial above its floor, 30 s, faults | 764 (25.5 a second) | Every balance explained, 1,815 journals, 0 deadlocks. Automatic sales brought free cash down to 10,004,799,755 Rial, never below the 10 bn floor; the vault always covered what customers own |
| Scarcity again, after the rules of 2026-12-21 (P6-57, P6-59, P6-60); desk staff also press approve at the floor | 826 (27.5 a second) | Every balance explained, 1,951 journals, 0 deadlocks. 4 desk approvals were refused at the floor; free cash never fell below 10,014,033,402 Rial. Most orders still expired: they touched a limit, so they waited for a person |
| Final: 80 customers, 40 s, faults, all fixes, bank-format files and hand-typed lines | 814 (20.4 a second) | Every balance explained, 1,903 journals, 0 deadlocks |

## Problems found

| # | Problem | Effect | Fix | Proof |
|---|---|---|---|---|
| 1 | A database connection lost while in use raised an `error` event nobody listened to. | The whole API process exited, for every customer, on a database restart or network cut. | `db/pool.ts`: every client has a permanent listener; a connect timeout of 15 s. The request in progress fails and is retried with its key. | `pool.test.ts`, the fault runs |
| 2 | A gold sale and a coin sale at the same moment locked different guards although both are paid from the same cash. | Company free cash fell below its floor (9.23 bn Rial against 10 bn). | `lockTradeGuard`: every SELL takes all guards, always in the same order. The vault count took them in the opposite order (a possible deadlock) and now uses the same one. | `trading.scale.test.ts` |
| 3 | A rejected deposit kept its tracking number locked, although the app offers "ثبت دوباره". | A customer with a correctable mistake could never be credited for that transfer. | The number is unique among deposits that count; it stays locked after `CARD_OWNER_MISMATCH` and `DUPLICATE_TRACKING` (P6-56). | `bank-files.http.test.ts` |
| 4 | Only our own strict CSV could be imported; no bank produces it. | Receipts could not be matched to a real statement. | The bank's own Excel, CSV or HTML table, with chosen columns (P6-53), and a hand check (P6-54, P6-55). | `table.test.ts`, `bank-file-mapping.test.ts`, `bank-files.http.test.ts` |
| 5 | Request bodies over 1 MiB were refused although the schemas allow more. | Large statements failed with 413. | Larger limits for the three statement routes only (`server-config.ts`). | `bank-files.http.test.ts` (12,000 lines) |
| 6 | After an import, one receipt that failed its re-check stopped the rest; a big file built one very long query. | Some receipts stayed "waiting" although their line was there. | Each receipt is re-checked on its own; the query takes arrays. | `bank-files.http.test.ts` |

## Seen, not changed

- **At the company's limits, orders are accepted and then mostly expire.** Under the 100 g gold reserve or at the cash
  floor every order waits for a person. In the scarcity run 730 of 764 orders expired: three desk staff cannot
  keep up with 25 orders a second. Money and metal always came back, but the customer waited for nothing: P6-59
  (since changed only in part: an order nobody could settle is refused at once; one that touches a limit still waits).
- **A person at the desk could approve a sale that takes company cash below its floor.** (Since changed: only the
  general manager can, and never more than the company has.) The desk shows the free cash but does not
  stop them (P3-31). In a run where they did, free cash fell to 5.6 bn Rial against a floor of 10 bn: P6-60.
- Under this extreme load an order took 1.2 s in the middle and 2.5 s at the 95th percentile. The audit chain is
  written one row at a time by design, and the pool has 10 connections. Far above the expected traffic; nothing to do now.
- `auto_approve_in_tolerance` (not the default) did not check the cash floor either when it settled a sale: P6-60 (since changed).
- Card ownership, identity inquiry and the price feed are still fakes. Until real providers are connected, a green
  "صاحب کارت" check proves nothing.
