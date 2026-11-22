# Sharghi Gold — Cursor Master Build Brief

Version 1 · 22 Nov 2026 · Save this file in the repo as `docs/MASTER_BRIEF.md`.

---

## How to use this file (for the product owner, not the agent)

1. Create an empty Git repo. Put this file at `docs/MASTER_BRIEF.md`.
2. Unzip the design bundle into `design/` so that `design/project/Main.dc.html`, `design/project/canvas.json` and `design/project/ds/sharghi-gold/tokens.json` exist. Add the licensed font file to `design/fonts/`. If you can, export PNG screenshots of the artboards into `design/screenshots/` using the same file names (`Main.png`, `AdminDesk.png`, …).
3. Open the repo in Cursor, choose the strongest available model, switch to Plan mode, and send the kickoff prompt below. Approve the plan before it writes code. Run one phase per chat.

**Kickoff prompt (Phase 0):**

```text
Read docs/MASTER_BRIEF.md completely, then list design/project and read
design/project/canvas.json, design/project/ds/sharghi-gold/tokens.json and
design/project/Foundations.dc.html.

You are the lead engineer for this platform. Do Phase 0 from section 19 only.
Start in Plan mode: give me the plan, the files you will create, the versions you
will pin (verified against the registry today), and every open question. Do not
write code until I approve the plan.
```

**Prompt for every later phase:**

```text
Read AGENTS.md and docs/MASTER_BRIEF.md sections 1-9 and 18-19, plus the sections
that Phase <N> touches, plus the design files for the screens in this phase.
Plan Phase <N> first: data model and migrations, state machines, API contract,
screens and their states, the test list (including the exit tests in section 19),
and open questions. Wait for my approval. Then build in small vertical slices,
running the full check suite after each slice.
```

Everything below is written for the Cursor agent.

---

## 1. Your role and what success means

You are the lead engineer building **Sharghi Gold (شرقی گلد)**: a platform where customers in Iran buy and sell melted 18-karat gold (طلای آبشده, 750 purity) and full Emami coins against the company, plus the admin panel the company runs the business from.

This is a system that holds other people's money and gold. Success has a strict order of priority:

1. **Correctness of money and gold.** No Rial, milligram or coin is ever created, lost or counted twice, under retries, concurrency, crashes or malicious input.
2. **Security.** Customer and staff accounts, personal data and money-moving actions resist a motivated attacker and a dishonest insider.
3. **Fidelity to the designs.** Every screen and state in `design/` exists and matches.
4. **Operability.** The business can run, reconcile and recover without a developer present.

When these conflict, the higher one wins. When a business rule is missing, do not invent it: record it in `docs/OPEN_QUESTIONS.md`, ask, and until answered build it as a configurable setting whose default is the safest behaviour (deny, hold, or manual review).

## 2. Business context you must hold in mind

- The company is a **principal dealer and custodian**. Customers buy only from the company and sell only to it. There is no customer-to-customer trading, transfer or gifting.
- Two instruments at launch: **GOLD_750** (quantity in milligrams of 750-equivalent gold) and **EMAMI_COIN** (whole pieces only; a coin balance is always an integer). No half or quarter coins.
- Revenue is earned in Rial (spread + a separately shown commission). Capital is measured in grams. The company stays gold-neutral by hedging its *net* exposure with wholesale counterparties.
- Backing gold sits in the **company's own safe** as assayed melted-gold pieces and delivery bars. Customer gold balances are claims on that gold.
- Rial wallet funding is **manual**: the customer transfers to the company's bank card/IBAN and submits a receipt, which staff approve.
- Customers see **one price at a time**: the buy price on buy screens, the sell price on sell screens, never both together.
- Customers see **Toman and grams**. The ledger stores **integer Rial and integer milligrams** (1 Toman = 10 Rial).
- A customer cannot cancel an order while it is under desk review.
- Customer app: Persian, RTL, **mobile-only PWA** that feels native. Admin panel: Persian, RTL, desktop web, responsive for laptops.

**Compliance switches.** Supervisory-system trade registration (سامانه ناظر), an external treasury custodian, a card payment gateway and e-invoicing are designed as adapters that exist, are tested with fakes, and are **switched off** in configuration. Order and payment flows must run correctly with them off and must not need redesign to turn them on. Keep the "unknown outcome" state for these calls even while they are off.

## 3. Sources of truth and precedence

| Topic | Source |
|---|---|
| Money rules, architecture, security, process | This brief |
| Look, layout, copy, screen states | `design/project/*.dc.html` |
| Colours, type, spacing, radii, shadows, sizes | `design/project/ds/sharghi-gold/tokens.json` |
| Screen list, titles, grouping | `design/project/canvas.json` |
| Numeric business parameters | Database settings (section 17 lists seed values) |

If the brief and a design disagree on behaviour, stop and ask. Numbers, names and dates inside the designs are **sample data**, not rules. Text in square brackets in the designs (`[نام صاحب حساب شرکت]`, `[تعرفه تحویل]`, `[نرخ مالیات]`, `[طبق تعرفه]`) marks a business value that is not decided yet: model it as configuration and never ship the bracket text.

`design/` is read-only. Never edit it.

### 3.1 How to read a `.dc.html` design file

Each file is one self-contained artboard. It does not run on its own (its runtime `support.js` is not in the repo), so treat it as a precise specification:

- `<helmet><style>` holds `:root{…}` CSS custom properties (the resolved design tokens) and the `@font-face`.
- The markup inside `<x-dc>` uses inline `style="…"` with `var(--token)` values. Those inline styles are the exact layout: sizes, gaps, paddings, radii, font sizes and weights.
- `{{name}}` is a data binding. `<sc-if>` blocks are conditional states. `<sc-for>` blocks are lists.
- The trailing `<script type="text/x-dc">` class holds the prototype's state and `renderVals()`. Read it to learn the states, transitions, validation messages and sample data. Do not port it; reimplement the behaviour properly.
- Several files are the **same component in a different initial state**: `BuyGold`, `BuyGoldError`, `BuyConfirm`, `BuyPriceChanged`, `BuyPending`, `BuyRejected`, `BuyReceipt`, `BuyCoin`, `CoinReceipt`, `SellGold`, `SellCoin`, `SellConfirm`, `SellReceipt` are one trade flow. `AdminDesk` and `AdminDeskReject` are one desk screen. Build each family once, as one state machine.
- `QuickActions` is an options board for the home buttons, not a route. `Main` shows the chosen home.
- `Foundations` is the component and token reference. Build the UI kit from it before any screen.

## 4. Technology stack

Versions below were checked on 22 Nov 2026. At scaffold time, confirm each against the registry, pin exact versions in the lockfile, and write one ADR per choice in `docs/adr/`. Use stable releases only: no alpha, beta, RC or canary in anything that ships.

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript, `strict`, everywhere | One language and shared types across API, workers and both apps |
| TS compiler | The newest version the NestJS 12 CLI and the lint stack officially support (6.x today). TypeScript 7's native compiler is stable but its programmatic API arrives in 7.1; adopt it when every tool in the chain supports it | Avoid a toolchain split in a money system |
| Runtime | Node.js 26 LTS | Current LTS, supported to April 2029; `Temporal` built in |
| API framework | NestJS 12 (ESM) on the Fastify adapter | Module boundaries, DI, guards; Standard Schema validation; official `@nestjs/observe` |
| Validation and contract | Zod 4 schemas in `packages/contracts`, used by NestJS route validation; OpenAPI 3.1 and a typed client generated from them | One definition of every request and response for server and both apps |
| Database | PostgreSQL 18 (latest minor) | Single source of truth. PostgreSQL 19 went GA on 19 Nov 2026; move to it only after its first minor releases and a restore drill |
| Data access | Kysely (current stable line) with hand-written SQL migrations in `db/migrations` | Explicit SQL, explicit locks and transactions; no ORM behaviour hidden from review. Do not use an ORM release candidate |
| Background jobs | pg-boss 12 for scheduled and retried jobs; a dedicated one-second sweeper loop for order expiry using `FOR UPDATE SKIP LOCKED` | Timers survive restarts and live in the same database as the money |
| Cache / fan-out | Valkey (or Redis) for the live price cache, rate-limit counters and SSE fan-out between instances | Never holds a balance, an order state or anything that cannot be rebuilt from PostgreSQL |
| Realtime | Server-Sent Events for server-to-client (prices, order status, desk queue, badge counts) with `Last-Event-ID` resume and a polling fallback; all commands are plain HTTPS requests | One simple mechanism that survives mobile networks and proxies |
| Web apps | React 19.3 with the React Compiler, Vite 8, TanStack Router, TanStack Query | Both apps are authenticated SPAs with no SEO need; static hosting is simple and robust |
| Styling | Tailwind CSS 4, theme generated from `tokens.json` | Tokens stay the single source of visual truth |
| Accessible primitives | React Aria Components (dialogs, sheets, selects, date pickers with the Persian calendar) | First-class RTL, locale and keyboard support |
| Forms | React Hook Form with the shared Zod schemas | Same validation client and server |
| PWA | Workbox-based service worker via the maintained Vite PWA plugin; Web Push (VAPID) | Installable, fast app shell |
| Tests | Vitest; fast-check property tests; Testcontainers with real PostgreSQL; Playwright for end-to-end and visual regression | Money logic is proven against a real database, never a mock |
| Observability | OpenTelemetry traces and metrics, Pino JSON logs with redaction, Prometheus, Grafana, Loki, Tempo, self-hosted error tracking | Everything self-hosted |
| Packaging | pnpm workspaces + Turborepo; Docker images pinned by digest; Docker Compose for local development | Reproducible builds |

**Hosting constraint that shapes everything:** production runs in Iran and must keep working when international connectivity is cut. No runtime dependency on any service outside the deployment: no CDN fonts or scripts, no hosted analytics, captcha, maps, error tracking or auth. Bundle and self-host everything. Builds must be reproducible from a domestic registry mirror. Web Push depends on browser vendors' push servers, so treat push as best-effort: SMS and in-app notifications are the reliable channels.

## 5. Repository layout

```text
apps/
  api/            NestJS HTTP API (customer and staff namespaces)
  worker/         Same codebase, worker entry point: jobs, outbox dispatcher, expiry sweeper
  customer-pwa/   Customer app
  admin/          Admin panel
packages/
  contracts/      Zod schemas, error codes, generated OpenAPI + typed client
  money/          Integer money, quantity and rate types; the only rounding code in the system
  ui/             Component library built from Foundations
  design-tokens/  Script that turns tokens.json into CSS variables and the Tailwind theme
  i18n/           Persian strings, number/date/calendar formatting, digit normalisation
  testing/        Fixtures, factories, Testcontainers helpers, fake adapters
db/migrations/    Plain SQL, forward-only, reviewed
infra/            Dockerfiles, compose, reverse proxy, backup and restore scripts
docs/             MASTER_BRIEF.md, adr/, specs/, threat-model/, runbooks/, OPEN_QUESTIONS.md
design/           Read-only design source
```

In Phase 0, create a short root `AGENTS.md` (under 150 lines: the invariants of sections 6–8, the commands to build/test/lint, and pointers into this brief) and scoped rules in `.cursor/rules/*.mdc` with `description`, `globs` and `alwaysApply` frontmatter: one each for ledger and money code, database migrations, the customer app, the admin app, and security-sensitive modules.

## 6. Architecture

A **modular monolith**: one API deployable and one worker deployable from the same codebase, on **one PostgreSQL database**. Wallet, ledger, orders and inventory must commit in a single transaction; do not split them into services, add a message broker, or use event sourcing.

### 6.1 Modules and layers

A module may depend only on modules in lower layers. Enforce this with a boundary lint rule that fails CI.

| Layer | Modules |
|---|---|
| 1 Platform | identity-access, audit, config-instruments, approvals (maker-checker), outbox, jobs |
| 2 Money core | ledger, pricing |
| 3 Customer access | kyc-aml, payments (deposits, payouts, bank-statement import), wallet |
| 4 Trading | oms, desk, market-calendar, compliance-gateway |
| 5 Company side | inventory-custody, counterparties-hedging, settlement, delivery |
| 6 Control | treasury, accounting-reporting, reconciliation, notifications, support, broadcast |

Inside each module: `domain/` (pure types, state machines, calculations; no I/O), `application/` (use cases; own the transaction), `infra/` (repositories, adapters), `http/` (controllers, guards). A module exposes a small public API; no module reads another module's tables. A use case that moves money passes its transaction handle to the ledger so everything commits or rolls back together.

### 6.2 Patterns that are mandatory

- **Double-entry ledger** in three units; balances are derived from entries (section 7).
- **Holds are ledger transfers** between a customer's `available` and `reserved` accounts. One mechanism for orders, withdrawals and deliveries.
- **Guarded state machines** for orders, deposits, withdrawals, hedge trades, settlement legs, inventory pieces, deliveries, KYC requests and approval requests. Transitions are a table in code; an illegal transition throws and is tested. Every transition writes an audit event.
- **Concurrency control:** every state change is `UPDATE … WHERE id = $1 AND state = ANY($2) AND version = $3` inside a transaction that holds a row lock. Lock ledger account rows `FOR UPDATE` in ascending account-id order. Retry on serialization failure and deadlock (SQLSTATE `40001`, `40P01`) with a small bounded backoff. Use the database clock (`now()`) for every deadline comparison.
- **Idempotency:** every state-changing endpoint requires an `Idempotency-Key` header (UUIDv7). Store key, actor, request hash and response in the same transaction as the effect. Same key and same body returns the stored response; same key with a different body returns `422`. Adapter callbacks are idempotent on the provider's reference.
- **Transactional outbox:** events are inserted in the same transaction as the state change and dispatched by the worker at-least-once. Consumers are idempotent. Nothing external (SMS, push, SSE, adapters) is called inside a money transaction.
- **Sagas with an UNKNOWN outcome** for every external call that affects money or registration: `REQUESTED → CONFIRMED | REFUSED | UNKNOWN`. UNKNOWN keeps the hold, moves the item to manual review, and is resolved by querying the provider, never by assuming.
- **Ports and adapters** for every outside system: SMS, price feeds (primary, backup, manual), identity inquiry (mobile ↔ national-ID match, civil-registry name and birth date, card/IBAN ownership), sanctions/AML list check, bank-statement import, payout file export, object storage, push, payment gateway (off), supervisory system (off), treasury custodian (off), tax/e-invoice (off). Each has an interface, a deterministic fake used in development and tests, and a real implementation behind configuration.
- **Maker-checker** through one generic approvals module (section 13).
- **Configuration in the database**, versioned, with `effective_from`, audited, and changed through the approvals module when it affects money or price.

## 7. The ledger (build and prove this first)

**Units:** `IRR` (integer Rial), `XAU750_MG` (integer milligrams of 750-equivalent gold), `EMAMI_PC` (integer coins). Use `BIGINT` in PostgreSQL and `bigint` in TypeScript wrapped in branded types (`Rial`, `Milligram`, `CoinCount`). Rates, spreads and fees are integers in parts-per-million. Floating point and JavaScript `number` never touch money, quantity or price; a lint rule forbids it in `packages/money`, the ledger, pricing and OMS.

**Structure:**

- `accounts`: id, owner (customer id or company), kind, unit, `can_go_negative`. Customer accounts per unit: `available`, `reserved_order`, `reserved_withdrawal` (IRR), `reserved_delivery` (gold, coin). Company accounts include: customer-funds bank, operating bank, vault gold, vault coin, trading position per unit, fee revenue, trading result, delivery fee revenue, counterparty cash and gold receivable and payable, expenses, capital, suspense (unidentified deposits), rounding.
- `journals`: id (UUIDv7), human number, type, idempotency key (unique), causation (order, deposit, …), actor, reverses-journal id, created_at.
- `entries`: journal id, account id, unit, debit or credit, positive amount.
- `account_balances`: one row per account, updated in the same transaction as the entries, with `CHECK (balance >= 0)` where the account cannot go negative.

**Rules enforced in the database, not only in code:**

- Journals and entries are append-only. The application role has `INSERT` and `SELECT` only on them; a trigger rejects `UPDATE` and `DELETE` for every role. Migrations run under a separate role.
- A deferred constraint trigger checks at commit that each journal balances **per unit**.
- A correction is a new reversing journal linked to the original, created through second approval. The original is never edited.

**Rounding lives only in `packages/money`:** a Toman amount converts to grams rounded **down** to 1 mg; fees round **up** to 1 Rial; published gold prices round to the configured step. The server computes every amount. The client may preview but never supplies an amount the server trusts; the quote carries every computed figure.

**Invariants to prove with property tests against real PostgreSQL under concurrent random operations:**

1. For every unit, the sum of all entries is zero.
2. No customer account is ever negative.
3. Every cached balance equals the sum of its entries (also verified nightly by a job that alerts on any difference).
4. Replaying any request with the same idempotency key creates no new journal.
5. After any interleaving of submit, approve, reject, expire and crash-restart, each order has exactly one terminal outcome and either a completed trade or a fully released hold.
6. Customer gold and coin liabilities never exceed verified vault holdings (coverage ≥ 100%).

**Golden test taken from the designs (order 48217, customer sells 8.000 g):** locked price 24,593,000 Toman per gram; value 1,967,440,000 IRR; commission 0.5% = 9,837,200 IRR; net 1,957,602,800 IRR. Journal: debit customer reserved gold 8,000 mg; credit gold trading position 8,000 mg; debit Rial trading position 1,967,440,000; credit customer wallet 1,957,602,800; credit fee revenue 9,837,200. Each unit balances.

## 8. Pricing, quotes and the market

- **Naming:** in the UI «قیمت خرید» is the price the customer pays. In code use `customerBuyPrice` and `customerSellPrice` only; never `bid`/`ask` or bare `buy`/`sell` for a price.
- `customerBuyPrice = round(mid × (1 + buySpread + calendarExtra))`, `customerSellPrice = round(mid × (1 − sellSpread − calendarExtra))`, rounded to the instrument's price step. Commission is separate and always shown to the customer as its own line.
- **Feed handling:** primary source, automatic failover to backup, and a manual emergency price that needs second approval and expires. A staleness cut-off stops quoting and disables the buy and sell buttons in the app. A spike filter ignores and alerts on a move larger than the configured percentage within a minute. Every published price is stored with its source for charts and audit.
- **Quote:** server-issued, stored, with id, instrument, side, price, the reference mid at issue, fee rate, all computed amounts, and a validity window (30 s in the designs). An order must reference a live quote. If the quote expired or the price changed, the app shows the «قیمت تغییر کرد» dialog with old and new price and requires a fresh confirmation.
- **Market calendar:** weekly schedule, special days, official holidays, extra spread and lower caps for specific windows, off-hours auto-approval cap, the on-duty manager. When closed, the app shows the market-closed screen and offers a reopening alert.
- **Kill switches:** per instrument and per side, plus a global emergency stop. Stopping a side disables only that button for customers; orders already at the desk continue.

## 9. Orders and the trading desk

**States:** `PENDING_REVIEW → CLAIMED → APPROVING → COMPLETED`, with exits `REJECTED`, `EXPIRED`, `FAILED`, `MANUAL_REVIEW`. Auto-approved orders go straight from submission to `COMPLETED` in one request.

**Submission (one transaction):** validate the quote, KYC tier and daily limits (business day in `Asia/Tehran`), market open and side enabled, sufficient available balance; create the order with the locked price and the reference mid; place the hold (BUY: Rial for the total; SELL: grams or coins); set `review_deadline = now() + reviewWindow`.

**Auto-approval** happens only when all are true: quantity at or under the auto-approval cap for the current window; adverse price move within tolerance; sell capacity (BUY) or free company cash (customer SELL) is sufficient; no risk flag on customer or order; no exposure limit breached; the relevant treasury floors hold. Otherwise the order goes to the desk queue, sorted by nearest deadline.

**Desk:** a manager claims an order; others see who holds it and cannot decide it; a claim never extends the deadline; an order can be released or handed over. The desk shows the countdown (from the server deadline, corrected for clock offset), the price move since lock, sell capacity or free liquidity, the customer's tier and history, and risk flags.

**Approve (one transaction):** re-check deadline, tolerance, capacity and limits. A move beyond tolerance against the company needs the `approve_out_of_tolerance` permission. If the supervisory adapter is on, register first and handle UNKNOWN as manual review. Then set `COMPLETED`, post the journal, and write the outbox events. The customer's trade is complete here; hedging comes later and never changes what the customer sees.

**Reject:** a reason code from a fixed list (price move beyond tolerance; capacity or liquidity; account restriction or data mismatch; suspected fraud; other) plus an internal note. The hold is released in the same transaction. Rejection rates are reported by reason and by direction.

**Expiry:** the sweeper expires overdue orders; the configured action is auto-reject and release (default), auto-approve within tolerance, or manual review. Approval and expiry race on the same row and exactly one wins.

**Capacity can never be oversold:** approval locks a per-instrument capacity guard row, so concurrent approvals serialise per instrument.

**Customer-facing status:** `PENDING_REVIEW`, `CLAIMED`, `APPROVING` → «در انتظار تأیید» with countdown; `COMPLETED` → completed with receipt; `REJECTED`, `EXPIRED`, `FAILED` → «سفارش انجام نشد» and the money or gold is back; `MANUAL_REVIEW` → under review.

## 10. Wallet, deposits and withdrawals

**Deposit by receipt:** the customer sees the company card and IBAN, then submits amount, source card (one of their verified cards), bank tracking number, date and time, and a receipt image. States: `SUBMITTED → UNDER_REVIEW → AWAITING_STATEMENT → FIRST_APPROVED → APPROVED | REJECTED`.

- The tracking number is unique per bank (database unique constraint).
- The paying card must belong to the customer (ownership inquiry). A third-party deposit is rejected and marked for refund to the same card.
- Approval is impossible until every check is green, including a matched row in the imported bank statement.
- Above the single-approver cap, a second approver is required.
- A pending deposit is shown separately and is never part of the available balance.
- Rejection uses fixed reasons (card owner mismatch; not found in the statement; duplicate tracking number; amount mismatch; unreadable image) that the customer sees and can correct.

**Withdrawal:** only to a verified IBAN in the customer's own name; an SMS one-time code confirms each request. Submission moves the amount to `reserved_withdrawal`. States: `REQUESTED → ON_HOLD → READY → SECOND_APPROVAL → PAID | RETURNED`. Payment is closed with the bank tracking code; staff can generate a batch payout file. `RETURNED` releases the money. Funds deposited and withdrawn without trading follow the configured rule (manual review, 24-hour hold, or none).

**Segregation:** customer funds sit in a dedicated bank account with its own ledger account. The system blocks company purchases and expenses from it, and reconciliation proves daily that the account balance equals total customer Rial liabilities.

**Sale proceeds** go to the wallet by default; automatic payout to the customer's IBAN after each sale is a setting.

## 11. KYC, AML and personal data

- Three tiers, defined in settings with their limits: L1 mobile + national ID matched automatically; L2 adds a bank account in the customer's own name; L3 adds national ID card image and a selfie video. The app reads tier definitions and limits from the API; it never hardcodes them.
- Automatic checks run through adapters; only mismatches and manual documents reach the review queue, with approve, request-correction and reject actions.
- Configurable monitoring rules raise alerts: structuring, deposit-then-withdraw without trading, velocity spikes, third-party funding attempts, many accounts on one device. Staff can restrict or block a customer; blocking needs the matching permission and is audited.
- National ID, birth date, card and IBAN numbers are encrypted at field level with envelope keys and masked by default in every UI and log (as the designs show). Unmasking needs a permission and writes an audit event.
- KYC media and receipt images live in encrypted object storage, served only through short-lived signed URLs to authorised staff. Uploads are size-limited, type-sniffed, re-encoded to strip metadata and embedded content, and virus-scanned.

## 12. Company side

**Inventory and custody (own safe):** piece-level records: code (`P-` melted piece, `B-` delivery bar, `C-` coin batch), type, scale weight in mg, purity in parts per thousand, 750-equivalent mg = `floor(weight × purity ÷ 750)`, assay (انگ) code and lab, location, status (`IN_TRANSIT`, `FREE`, `RESERVED_DELIVERY`, `DELIVERED`, `CONVERTED`). Only assayed pieces count as backing. Coins are counted batches with a seal number. Every safe opening needs two named staff and is audited. A daily count by two counters is compared with the ledger; any difference becomes an open reconciliation item.

**Positions shown on dashboard, desk and treasury:** vault gold T; customer liabilities L; company-owned gold T − L; sell capacity = T − L − reserved for open orders and deliveries; coverage ratio T ÷ L (hard floor 100%); hard net position = T − gold payables − L; economic net position = T + pending + gold receivables − gold payables − L; open exposure = economic net position − target. The same set exists for coins in pieces.

**Counterparties and hedging:** hedge trades are their own records with a cash leg and a gold leg, each a state machine, linked to customer orders many-to-many through allocations; trades without customer orders carry a purpose code. Counterparty profile: type, settlement terms, minimum and maximum lot, credit limit and usage, weight tolerance, and a score from fill rate, delivery delay and assay-discrepancy rate. The system ranks counterparties by effective price after fees, then volume, settlement time, credit headroom and reliability, and proposes a split; the manager decides. Policy is hybrid: back-to-back above a size threshold, net band otherwise, within limits on long grams, short grams, Rial value and time open. Breaching a limit turns the desk header red and stops auto-approval. An assay or weight discrepancy is settled in Rial by a correcting journal with second approval.

**Physical delivery:** whole bars and whole coins only, collected in person at the gallery. The request reserves the quantity (`available → reserved_delivery`), specific bars are allocated, and a time slot is booked. At hand-over staff confirm the original national ID against KYC, a six-digit code sent by SMS, and a signed receipt scan; then the journal posts and the pieces leave inventory. Quantities smaller than the smallest bar stay in the account. Cancelling releases the reservation.

**Treasury, finance and reconciliation:** configurable floors and targets (minimum company gold, target and band, free-liquidity floor, profit-to-gold conversion). Finance shows spread income, commission income, counterparty price improvement, expenses and net result, with "gold-equivalent result" and "gold actually acquired" as separate figures. Company gold uses weighted average cost. Nightly reconciliation compares the ledger with the bank statement, the vault count, coin count and counterparty statements; a day closes only when every difference is resolved by a correcting journal with second approval. Reports export to Excel/CSV.

## 13. Staff access, maker-checker and audit

**Roles (one per staff member) and permissions, from the design:**

| Permission | General manager | Desk | Finance | Treasury | Support | Compliance |
|---|---|---|---|---|---|---|
| View dashboard and reports | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Decide on orders | ✓ | ✓ | | | | |
| Approve outside price tolerance | ✓ | | | | | |
| Submit price and fee changes | ✓ | ✓ | | | | |
| Second approval of money and price | ✓ | | ✓ | | | |
| Approve deposits | ✓ | | ✓ | | | |
| Pay withdrawals | | | ✓ | | | |
| Trade with counterparties | ✓ | ✓ | | ✓ | | |
| Open the safe | | | | ✓ | | |
| Manage and block customers | ✓ | | | | | ✓ |
| KYC review | ✓ | | | | ✓ | ✓ |
| Answer tickets | ✓ | | | | ✓ | |
| Settings and staff | ✓ | | | | | |

Permissions are data, checked on the server for every endpoint with deny-by-default; hiding a button is never the control. Confirm this matrix with the owner before Phase 1 ends.

**Second approval is required for:** spread, fee and manual price changes; deposits and withdrawals above the threshold; correcting and reversing journals; changes to a customer's balance or limits; a full trading halt; suspending a counterparty or changing its credit limit; adding staff or changing a role; any setting that affects money or price. The approvals module stores the exact command, the maker, the checker and the outcome; approval executes that stored command in one transaction. The maker can never approve their own request; enforce this in the service and with a database constraint.

**Staff sign-in:** username, password (Argon2id) and a mandatory second factor (TOTP as designed; also support FIDO2 security keys or passkeys). IP allow-list enforced at the reverse proxy and again in the application. Idle auto-logout, lockout after repeated failures, and an audit event for every success and failure. The admin app is served from its own origin with its own session cookie and its own API namespace.

**Audit log:** append-only and hash-chained (each row stores the hash of the previous row) so tampering is detectable. It records actor, time, IP, user agent, action, entity, and before/after values. It is filterable and exportable.

## 14. Security baseline

Target **OWASP ASVS 5.0 Level 2** for the whole system and **Level 3** for authentication, sessions, the ledger and every money-moving admin action. Check the design against OWASP Top 10:2025 and the OWASP API Security Top 10. Keep a STRIDE threat model per module in `docs/threat-model/` and update it in the same change that alters a trust boundary.

- **Customer sign-in:** mobile number and a six-digit SMS code: short expiry, hashed at rest, attempt and resend limits per phone, device and IP, and defence against SMS-pumping. The four-digit app passcode in the designs is a re-entry lock: verify it on the server (Argon2id, attempt lockout), never only on the device. "Fingerprint or face" is implemented with WebAuthn platform authenticators.
- **Sessions:** opaque server-side sessions in `HttpOnly`, `Secure`, `SameSite=Strict` cookies with rotation and device binding. No tokens in `localStorage`. Device list and remote sign-out as designed. Step-up verification for withdrawals, adding a bank account and changing the passcode.
- **Request hygiene:** CSRF defence (SameSite, origin check and a required custom header), strict Content-Security-Policy with nonces and no inline script, HSTS, `frame-ancestors 'none'`, tight CORS, rate limits on every endpoint class, a self-hosted challenge for abusive traffic.
- **Authorisation:** every query for customer data is scoped by the session's customer id in the repository layer; write tests that try to read and act on another customer's ids for every endpoint.
- **Data:** TLS 1.3 everywhere including to the database; field-level encryption for identifiers; secrets from a secret store, never in the repo or images; logs redact personal data, tokens and codes by allow-list.
- **Database:** least-privilege roles; one synchronous standby so a committed transaction survives the loss of the primary; continuous WAL archiving for point-in-time recovery; encrypted backups in a second location; a restore drill with a written runbook before launch.
- **Supply chain:** committed lockfile, a release-age cooldown for new package versions, dependency audit and licence check in CI, SBOM per build, images pinned by digest, no post-install scripts unless allow-listed. Every new dependency needs a one-line justification in the pull request.
- **Before launch:** an independent penetration test and a review of every ASVS item, with results in `docs/security/`.

## 15. Front-end rules

### 15.1 Design system

- `packages/design-tokens` generates CSS variables and the Tailwind theme from `tokens.json`. Components use **semantic tokens only** (`bg-surface`, `text-secondary`, `action-buy`, …). A lint rule forbids raw hex colours and primitive ramp tokens in app and component code.
- **Font:** the artboards render in the variable font **Yekan Bakh**, while `tokens.json` names Vazirmatn. Use Yekan Bakh from `design/fonts/` if the licensed file is present, with Vazirmatn as the bundled fallback. Self-host; never load a font from a CDN.
- `packages/ui` implements every component on `Foundations`: buttons (primary dark, buy gold, secondary, tonal, danger, danger-soft, ghost; three sizes), text field, `AmountInput`, `OtpInput`, segmented control, chips, checkbox, switch, choice card, status badge, price change, alert, price row, transaction row, list row, the dark portfolio card, home action buttons, summary rows, icon circles, skeletons, app bar, bottom navigation, bottom sheet, dialog, toast, and the icon set (24 grid, 1.75 stroke, `currentColor`). Each has stories in RTL and a visual regression snapshot.
- Follow the usage rules written on `Foundations`: one primary action per screen, at most one alert per screen, the dark card only for the portfolio summary, status shown as a coloured dot plus a word.

### 15.2 Building a screen

For each screen: read its `.dc.html`; list every state from the `<sc-if>` branches and the prototype script; build it from `packages/ui`; then compare a Playwright screenshot with the reference at the same viewport. Every screen also needs loading (skeleton), empty, error and offline states even where the design shows only the happy path; derive them from the Foundations patterns.

### 15.3 Persian, RTL and numbers

- `dir="rtl"` and `lang="fa"` at the root. Use logical properties only (`ps`, `pe`, `ms`, `me`, `start`, `end`); never `left`/`right`.
- Display numbers with Persian digits, «٬» as thousands separator and «٫» as decimal mark, grams with three decimals. Inputs accept Persian, Arabic and Latin digits and normalise before validation. Phone, card, IBAN and one-time-code fields are left-to-right.
- Dates are stored in UTC, shown in `Asia/Tehran` with the Persian (Jalali) calendar.
- All strings live in `packages/i18n`, copied verbatim from the designs. Do not write new customer-facing copy without asking, and keep the designs' vocabulary: they deliberately say «نتیجه» and «درآمد» and never use «سود» or «بهره».

### 15.4 Customer PWA

- Mobile only. Designed at 390 px; test at 360 and 430. The app column is at most 480 px and centred on wider screens.
- Touch targets at least 44 px; input text at least 16 px; respect safe-area insets; honour reduced motion; WCAG 2.2 AA.
- Five-tab bottom navigation: خانه، دارایی‌ها، معامله، تراکنش‌ها، حساب.
- **Money interactions:** no optimistic updates. The confirm sheet generates the idempotency key when it opens and reuses it for every retry. The confirm button is disabled while a request is in flight. Countdowns come from server deadlines. After any network error on a money request, the app asks the server for the outcome with the same key before letting the user try again.
- The service worker caches the app shell and static assets only. API responses, balances and prices are never cached. Show a clear offline state and disable trading while offline.
- Routes: `/login`, `/otp`, `/kyc`, `/` (home, with the first-run variant), `/trade` (sheet), `/prices/gold`, `/prices/coin`, `/price-alerts`, `/notifications`, `/buy/:instrument`, `/sell/:instrument`, `/delivery`, `/wallet`, `/deposit`, `/withdraw`, `/withdrawals/:id`, `/transactions`, `/transactions/:id`, `/profile`, `/profile/personal`, `/bank-accounts`, `/verification`, `/settings`, `/security`, `/passcode`, `/support`.

### 15.5 Admin panel

- Fluid layout designed at 1440 px, fully usable at 1280 and workable at 1024: wide tables scroll inside their container, the sidebar collapses.
- Sidebar groups, live badge counts, the header price strip, market status and the Ctrl+K command palette as designed.
- Tables paginate, filter and sort on the server and export. The desk queue and all badge counts update live over SSE.
- Destructive and money actions always use a confirmation step that restates the amount and the target. Actions that need second approval say so on the button, as the designs do («ذخیره برای تأیید دوم»).
- Routes: `/login`, `/dashboard`, `/desk`, `/orders`, `/orders/:id`, `/pricing`, `/market`, `/hedging`, `/counterparties`, `/treasury`, `/delivery`, `/reconciliation`, `/deposits`, `/withdrawals`, `/customers`, `/customers/:id`, `/kyc`, `/support`, `/finance`, `/reports`, `/approvals`, `/settings`, `/staff`, `/audit`, `/broadcast`.

## 16. Testing and quality gates

CI fails unless all of these pass: type-check, lint (including module boundaries, the no-float rule and the no-raw-colour rule), unit tests, integration tests on real PostgreSQL, property tests for the ledger, state-machine tests covering every legal and illegal transition, contract tests that the generated OpenAPI matches the implementation, end-to-end tests of the main journeys in both apps, visual regression, accessibility checks, dependency audit and migration checks (forward-only, no destructive change without an approved plan).

Write the failing test first for any money, pricing, limit or permission rule. Never weaken, skip or delete a failing test to make a change pass; fix the code or ask. Inject failures (timeout, duplicate callback, crash between steps) for every adapter and every saga step.

## 17. Seed settings seen in the designs

These are starting values for the seed data. Every one is an editable setting, most behind second approval.

| Setting | Seed value |
|---|---|
| Desk review window | 120 s |
| Auto-approval cap | 5 g, 1 coin |
| Price tolerance (adverse move) | 0.55% |
| Quote validity | 30 s |
| Commission per trade | 0.5% |
| Price step | 1,000 Toman per gram; 100,000 Toman per coin |
| Minimum order | 0.1 g, 1 coin |
| Tier limits (per order / daily buy / daily withdrawal) | L1: 10 g / 200 M / none; L2: 50 g / 2,000 M / 500 M; L3: 200 g / 10,000 M / 2,000 M Toman |
| Single-approver cap for deposits and withdrawals | 300 M Toman |
| Trading hours | Sat–Wed 9:00–22:00; Thu 9:00–18:00; Fri 10:00–14:00 with +0.20% spread and a 50 g order cap; closed at night and on official holidays |
| Hedging | Back-to-back above 50 g; net band otherwise; target 150 g ± 20 g; limits 60 g long, 60 g short, 1,500 M Toman, 4 hours open |
| Treasury floors | Minimum company gold 100 g; free liquidity 1,000 M Toman; profit-to-gold 50% monthly |
| Delivery bar sizes | 1, 2.5, 5, 10, 20 g |
| Staff lockout | After 5 failed sign-ins |

## 18. How you work

- Plan before code in every phase, and wait for approval of the plan.
- Work in small vertical slices: migration, domain, use case, endpoint, contract, UI, tests, docs. Keep each slice reviewable.
- A slice is done when: tests in section 16 pass; the screen matches its design in every state; errors use codes from `packages/contracts` with Persian messages from `packages/i18n`; audit events and metrics exist; the threat model and runbook are updated if needed; no `TODO` remains in a money path.
- Record every technical decision as an ADR and every unanswered business question in `docs/OPEN_QUESTIONS.md`.
- Things you must never do: use floating point for money, quantity or price; update or delete ledger rows; skip an idempotency key; trust an amount, price or limit sent by a client; hardcode a business parameter; call an external service inside a money transaction or outside an adapter; log personal data, codes or secrets; add `any`, `@ts-ignore` or a disabled lint rule in money code; add a pre-release dependency; add a runtime dependency on a service outside the deployment.

**Known open questions to carry into `docs/OPEN_QUESTIONS.md` on day one:**

1. The customer `Verification` screen and the admin `AdminKyc`/`AdminSettings` screens show different tier definitions and limits. Which is correct? Until answered, the admin settings drive the API.
2. Commission is 0.5% in the designs and 0.25% in the business-discovery samples. Seed 0.5%; confirm.
3. Rial amounts that are not a multiple of 10 (for example a 0.5% fee) produce half-Toman figures. Confirm the display rule; proposed: round the fee up to a whole Toman so every customer-facing amount is a whole Toman.
4. Font licence for Yekan Bakh.
5. Delivery fee, tax reserve rate, VAT on commission and e-invoicing.
6. Rule for deposited funds withdrawn without trading; whether sale proceeds may stay in the wallet.
7. Price sources, update frequency and the staleness and spike thresholds.
8. Identity, card/IBAN inquiry and SMS providers; hosting provider; bank-statement file format.
9. Individuals only, or businesses too.
10. 750-equivalent weight of a piece: this brief rounds down to 1 mg (conservative for backing); one sample row in `AdminTreasury` is rounded to nearest. Confirm.

## 19. Phases and exit criteria

Do one phase at a time. Do not start a phase until the previous exit criteria are met and demonstrated.

**Phase 0 — Foundations of the repo.** Monorepo, tooling, CI, `AGENTS.md`, Cursor rules, ADRs for the stack, Docker Compose, design tokens pipeline, `packages/ui` from Foundations with stories and snapshots, `packages/money`, `packages/i18n`, both app shells (PWA installable, admin layout with sidebar and header), fake adapters. *Exit:* CI green; the UI kit matches Foundations; both shells run against a health endpoint.

**Phase 1 — Platform and money core.** Identity and sessions for customers and staff, roles and permissions, audit log, settings with effective dates, approvals module, outbox, jobs, the ledger, instruments, pricing with fake, manual and one real-shaped feed. Admin: sign-in, staff and roles, audit, approvals, pricing. *Exit:* all ledger invariants in section 7 hold under concurrent randomised load; the golden test passes; maker cannot approve their own request.

**Phase 2 — Onboarding and wallet.** Customer sign-in, KYC tiers, bank accounts, deposits by receipt with review and statement matching, withdrawals and payouts, wallet, transactions, notifications. Admin: deposits, withdrawals, KYC, customers. *Exit:* a deposit and withdrawal round trip reconciles to a bank-statement fixture; a duplicate tracking number, a third-party card and a replayed request are all refused correctly.

**Phase 3 — Trading core.** Quotes, order management, auto-approval, the desk with claims and timers, reject reasons, market calendar and kill switches, a minimal inventory balance that provides sell capacity, the full buy and sell flows for gold and coin. Admin: desk, orders, order detail, market, trading settings, dashboard basics. *Exit:* double taps, two managers on one order, a restart mid-countdown, the approve-versus-expire race, a stale quote and an adapter timeout all leave every balance correct, shown by automated tests.

**Phase 4 — Company side.** Piece-level inventory, dual-control safe access, daily count, counterparties, hedge trades, allocations, settlement legs, exposure and limits. Admin: treasury, hedging, counterparties. *Exit:* inventory reconciles to a count fixture; a breached limit stops auto-approval.

**Phase 5 — Treasury, finance and control.** Positions and policies, finance, reports, nightly reconciliation and day close, the complete dashboard. *Exit:* a simulated month runs with zero unexplained differences.

**Phase 6 — Delivery and service.** Physical delivery end to end, support tickets, broadcast, price alerts, remaining profile, settings and security screens. *Exit:* every artboard in `canvas.json` has a matching, tested route or state.

**Phase 7 — Hardening and pilot.** ASVS review, threat-model review, load test of the desk and price stream, failure-injection run, backup and restore drill, runbooks, penetration-test fixes, then a pilot with invited customers, low limits and every order through the desk.
