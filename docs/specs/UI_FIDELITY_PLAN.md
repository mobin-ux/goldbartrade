# UI fidelity plan — apps to match the Claude Design boards

**Goal.** Every screen of the customer PWA, then the admin panel, renders as its board in
`design/project/*.dc.html` does: layout, spacing, type, colour, radius, borders, shadows, icons and
states. `design/` stays read-only.

## How fidelity is checked

- `tools/design-preview/server.mjs` serves the boards with a small stand-in for the Claude Design
  runtime (`runtime.js`: `{{bindings}}`, `<sc-if>`, `<sc-for>`, component state), so each board renders
  locally at phone size, interactive states included.
- `tools/design-preview/fixture-api.mjs` answers the customer API's GETs with the figures drawn on the
  boards, so the PWA shows the same numbers without a database.
- A layout probe records every visible text, icon and box (position, size, font size, weight,
  line height, colour, background, radius, border) in both pages and diffs them. A screen is done
  when the diff is empty apart from measurement artefacts (mirrored glyphs, zero-width borders).
- Values are copied from the boards, including what the browser actually renders: some boards write
  `font-weight:700white-space:nowrap`, which browsers drop, so the rendered weight is the earlier one.
- Fonts: the boards reference Yekan Bakh as an internal blob that is not in the export; both sides use
  the same fallback stack until the licensed file is added (OPEN_QUESTIONS UI-2, P0-4).

## Shared decisions

- Tokens already match the boards exactly (all 108 CSS variables). Kit components are reshaped to the
  boards rather than wrapped. The icon set is replaced by the boards' paths (shared with admin).
- Each screen draws its own header, as each board does. There are three variants: brand (home and
  trade), large title (the other tab screens) and back + title (inner screens, no bottom nav).
- Main area: 16/16/24 px padding; the gap between blocks is 16, 20, 24 or 32 px per board.
- Health: only a problem is shown; the boards carry no "system is up" banner.
- Figures stay server-side. The only client computations are display estimates in `@sharghi/money`
  (bigint, floored), e.g. the home total (UI-1).

## Slices (customer PWA first)

| Slice | Boards | Route(s) | Notes |
|---|---|---|---|
| 1 ✅ | Main, (shell), Foundations icons | `/` + shell | Tooling, icons, AppBar, BottomNav, PortfolioCard, buttons. Probe diff empty. |
| 2 ✅ | Wallet, Transactions, TxDetail, TxCoin, TxSell, TxDeposit, TxFailed | `/assets`, `/transactions`, `/orders/$id`, approved `/deposit/$id`, returned `/withdrawals/$id` | Orders, deposits and withdrawals merged on the client. Probe diffs empty apart from UI-4…UI-7. |
| 3 ✅ | TradeSheet, TradeClosed, BuyGold, BuyCoin, BuyConfirm, BuyGoldError, BuyPriceChanged, BuyPending, BuyRejected, BuyReceipt, CoinReceipt, SellGold, SellCoin, SellConfirm, SellReceipt | `/trade`, `/buy/*`, `/sell/*` | One board family (same logic, different start state). Probe diffs empty apart from UI-8…UI-13. |
| 4 ✅ | Deposit, DepositResult, DepositRejected, Withdraw, WithdrawStatus, BankAccounts, BankAdd, BankRemove | `/deposit*`, `/withdraw*`, `/bank-accounts*` | Shared form, status and bank pieces in `@sharghi/ui`. Probe diffs empty apart from UI-4, UI-5, UI-7 and UI-14…UI-19. |
| 5 ✅ | Login, Otp, Kyc, Verification, Profile, PersonalInfo, Notifications, Logout, HomeNew, QuickActions | auth, profile, `/notifications`, first-run home | HomeNew is the home state with nothing held yet. |
| 6a ✅ | PriceDetail, PriceCoin, PriceAlert | `/prices/$instrument`, `/price-alerts` | Price history and alerts API (P6-5…P6-10). |
| 6b ✅ | Delivery, DeliveryDone | `/delivery`, `/delivery/$id` | Delivery booking and fee (P6-2, P6-11…P6-19). |
| 6c ✅ | Security, Passcode, Settings | `/security`, `/passcode`, `/settings` + lock screen | Optional passcode, devices, preferences (P6-4, P6-20…P6-31). |
| 6d | Support (+ ticket screens without boards) | `/support`, `/support/new`, `/support/tickets`, `/support/tickets/$id`, `/support/terms`, `/support/privacy` | Tickets, FAQ, company facts from settings (P6-32…P6-45). |
| 6d (Phase 6) | Support | new route | Support tickets; in-app only (P6-3). |
| A ✅ | (admin shell), AdminPricing, AdminApprovals | admin `/pricing`, `/approvals` + shell | Shell on every admin page. Manual price, per-instrument spreads, rules, history. Probe diffs empty apart from UI-20…UI-26. |
| B ✅ | AdminDashboard, AdminDesk, AdminDeskReject, AdminOrders, AdminOrderDetail, AdminMarket | admin `/`, `/desk`, `/orders`, `/orders/$id`, `/market` | Desk queue and detail, reject dialog, orders cards and filters, order detail with notes, market switches. Probe diffs empty apart from UI-27…UI-40. |
| C ✅ | AdminDeposits, AdminWithdrawals, AdminCustomers, AdminCustomer, AdminKyc | admin money and customer pages | Receipt review, payouts, customer file with notes, KYC queue. Probe diffs empty apart from UI-41…UI-53. |
| D ✅ | AdminTreasury, AdminHedge, AdminCounterparties, AdminReconcile, AdminFinance, AdminReports | admin back-office pages | Vault, hedging, partners, day close, finance and reports. Probe diffs empty apart from UI-54…UI-73. |
| E ✅ | AdminLogin, AdminSettings, AdminStaff, AdminAudit | sign-in and system pages | Settings, staff and audit need their own APIs. |
| F (Phase 6) | AdminDelivery ✅, AdminSupport ✅, AdminBroadcast ✅ | `/delivery` built in 6b, `/support` and `/broadcast` in 6d | Built with the Phase 6 backend. |

Each slice: typecheck, lint, tests, an empty probe diff per board, then a PR.

## Slice 1 built

- `@sharghi/ui`: icons from the boards (home, wallet, trade, receipt, user, bell, eye, gold, coin,
  buy/sell gold, deposit, withdraw, back, settings, triangle); `AppBar` variants and `Brand`;
  `BottomNav` with the pill indicator and frosted bar; `PortfolioCard` as the board's dark card with
  the hide toggle; `NoticeRow`, `CashStrip`, `SectionHeader`, `PriceTile`; button sizes 56/48/36 with
  14px radius.
- `@sharghi/money`: `holdingsEstimateToman`, `changeHundredthsOfPercent`. `@sharghi/i18n`:
  `formatSignedPercent` (`+۰٫۸۲٪`, `–۰٫۳۱٪`).
- PWA: `Screen`/`Page` with per-screen headers; the home screen wired to wallet, buy prices, deposits
  under review and unread notifications. Every other screen picks up the new header, icons and
  buttons now, and its body in its own slice.

## Slice 2 built

- `@sharghi/ui` (`components/Activity.tsx`): `ItemList` (divided / inset), `ItemRow`, `ItemGroup`,
  `StatusWord`, `Amount`, `FilterChips` (radio group), `DetailHero`, `DetailCard`, `DetailRow`,
  `DetailCodeRow` (copy), `InlineNotice`, `ScreenFooter`, `FlashToast`, `AssetTotal` (composition
  bar), `CashCard`; buy / sell arrow icons.
- `@sharghi/money`: `holdingsBreakdownToman`, `wholePercent`. `@sharghi/i18n`: bank names by code,
  card BIN → bank, `formatMaskedAccount`, `formatDayLabel` (امروز / دیروز / ۲۳ آبان),
  `formatDateTimeLine`.
- API: withdrawal views carry `ibanBankCode` (the bank's name on TxFailed). Contracts:
  `orderListResponseSchema`.
- PWA: assets screen; one transactions list (orders + deposits + withdrawals, grouped by Tehran day,
  filter chips); order detail at `/orders/$id`; an approved deposit and a returned withdrawal open
  their detail designs on the existing status routes (other states keep today's screens until
  slice 4). Pending and failed orders reuse the detail layout until slice 3's BuyPending /
  BuyRejected boards.
- Checking: the Transactions probe runs with the clock pinned to 24 Aban (the board's "today"). The
  board's own day headings are inconsistent (its "دیروز" is 23 Aban, and so is the next group), so
  the older headings and the dates on three detail boards differ by a day; layout is identical.

## Slice 3 built

- API: `GET /v1/quotes/terms?instrument&side` returns what the order form needs before a quote
  exists: the customer price (calendar extra included), fee, minimum quantity and notional, quote
  validity and desk review window, and whether the price is stale. Read-only; no quote row is made.
- `@sharghi/money`: `quantityValueTomanFloor`, `maxBuyQuantity`. `@sharghi/i18n`:
  `formatFeePercent`, `tomanInWords` (۱۰ میلیون تومان), `fillMessage`, and the trade copy.
- `@sharghi/ui` (`components/Trade.tsx`): side switch, flow hint, rate tile, quote timer ring,
  amount field (caret-safe digits, unit toggle, clear), coin stepper, preset chips, field error,
  shortfall notice, summary, fact list / total / code row, outcome hero, countdown card, reason
  card, `ActionSheet` (confirm and menu) and `NoticeDialog`.
- PWA: `/trade` opens the trade sheet over home; `/buy/gold|coin` and `/sell/gold|coin` share one
  flow. The form previews with `@sharghi/money` from the terms (`pages/trade-preview.ts`); the CTA
  asks for a quote and the confirm sheet shows the quote's own figures with its countdown. On
  expiry the terms are re-read and the "price changed" dialog compares the rates; continuing asks
  for a new quote. Submitting shows pending (desk countdown), failed (reason and refund) or the
  receipt. A closed market or a disabled side shows TradeClosed with the last published price.
- Checking: `tools/design-preview/fixture-api.mjs` serves the boards' prices and wallet and switches
  market / order / quote states (`POST /__mode/<name>`). TradeClosed's board says "شنبه ۲۹ آبان",
  but 29 Aban 1405 is a Friday; the app prints the weekday of the real date. The confirm sheet
  behind the "price changed" dialog keeps the expired quote's figures (dimmed, submit off) where the
  board already shows the new ones.

## Slice 4 built

- `@sharghi/ui` (`components/Money.tsx`): step heading, form card, payee card with copy buttons,
  field head / hint / success line, field box (default, invalid, success, read-only), amount box
  (shares the caret-safe digit typing with the trade form), text link, pill button, choice tiles
  (native radios), receipt picker, money hero (pending, failed, cancelled, done), progress steps,
  bank card and chip, and a confirm dialog. New icons: bank, card, copy, calendar, shield, trash,
  check circle.
- `@sharghi/i18n`: deposit, withdrawal and bank copy (some marked PROVISIONAL) and
  `parseTehranJalali` for the deposit time field.
- PWA: `/deposit` shows the shop's card and IBAN (copy with a toast), then amount, source card,
  tracking number, payment time (sheet with the last 7 days and a time field) and receipt. The body
  is checked with the contract schema before it is sent. `/deposit/$id` shows the timeline while
  pending, the reason and a retry when rejected, and the detail screen when approved. `/withdraw`
  fills "all" from the available balance, refuses more than that, lets the customer pick one of
  their IBANs and keeps the OTP sheet; `/withdrawals/$id` shows the timeline and a cancel dialog.
  `/bank-accounts` groups cards and IBANs by bank; remove deletes the whole group (one key per
  instrument). `/bank-accounts/new` takes a card and an IBAN by hand.
- Checking: the fixture API serves the deposit info, six instruments, the board deposits and
  withdrawal, and accepts the money POSTs (and DELETE for bank accounts). Masks are the server's
  (UI-5).

## Slice 5 built

- Login, Otp, Kyc, Profile, PersonalInfo, Verification and Notifications were rebuilt from their
  boards in PR #31 (MOB-1…MOB-7); Logout is Profile's sign-out confirmation from the same PR.
- HomeNew: the home before the first deposit. The hero shows the cash total without ≈ and the line
  under it; "شروع کنید" lists identity, a bank account and the first deposit, each ticked when done or
  opening its page, until all three are done (MOB-8).
- QuickActions is a choice between two button styles; option A is the home already (MOB-9).
- Checking: the fixture API serves a new customer after `POST /__fixture/new-customer`
  (`POST /__fixture/board` goes back). At 390×844 HomeNew and the Logout dialog match their boards
  box for box, and Main is unchanged.

## Slice 6a built

- PriceDetail and PriceCoin at `/prices/gold` and `/prices/coin`: the buy price with its 24-hour
  change, the converter (grams for 1, 5 or 10 million Toman; Toman for one coin), the chart with
  1 day / 1 week / 1 month / 1 year (`GET /v1/prices/:instrument/history?range=`), the FAQ, the three
  steps and the sell / buy bar. The header's alarm opens PriceAlert for that asset. The home price
  tiles open these pages.
- PriceAlert at `/price-alerts`: asset, above / below, target in Toman, and the customer's alerts
  with on / off switches (`GET /v1/price-alerts`, `POST /v1/price-alerts`,
  `POST /v1/price-alerts/:id/active`, all writes idempotent and audited). Each published price fires
  the crossed alerts once through the outbox and sends an in-app notification (P6-7). Profile links
  here.
- Checking: the fixture API serves price history and alerts. At 390×844 the three pages match their
  boards box for box, apart from the figures that come from the terms (P6-9) and the choices in
  P6-10.

## Slice 6b built

- Delivery at `/delivery` (from the assets page and the trade sheet): gold bar or coins, bar size
  (sizes over the balance struck out), a count when more than one fits (P6-15), what is taken and
  what is left, the fee, the gallery, and day and time chips (full slots struck out). The booking
  (`POST /v1/deliveries`) moves the metal to `reserved_delivery` and the fee to delivery fee revenue
  in one journal; it is refused while any fee is unset (P6-2), and the board then says delivery is
  coming. DeliveryDone at `/delivery/$id`: status, slot, place, fee, `SG-D-…` code, the reservation
  note, "افزودن به تقویم" (.ics) and cancel (P6-14). Delivery notifications open it. The price
  pages' FAQ asks about delivery again.
- AdminDelivery at `/delivery`: KPIs, status filters, table and a detail card. Staff set bars or
  coin batches aside (coins split and re-sealed in an OUTBOUND session, P6-12), which sends the
  six-digit code by SMS; resend the code; move the slot; cancel with a reason; and hand over with
  the ID check, the code, the receipt scan and an OUTBOUND session, which posts the vault journal
  and marks the pieces delivered. The menu badge and dashboard queue count new requests. Finance
  shows delivery fee income.
- AdminSettings gains the board's physical delivery section: sizes, a fee per size and per coin
  (second approval), the gallery and the lead time (P6-17).
- Checking: the fixture API serves deliveries for both apps. At 390×844 Delivery and DeliveryDone
  match their boards apart from P6-15 and P6-19; AdminDelivery matches apart from P6-18.

## Slice 6c built

- Settings at `/settings` (from the profile): the security row, three notification switches, hide
  balances, the default buy unit and the app version. Each change is saved on the server first
  (`POST /v1/preferences`); the home balances start hidden and purchases start in grams when asked
  (P6-27, P6-28). The transaction SMS and support rows are left out (P6-23, P6-30).
- Security at `/security`: the passcode row (last change or "خاموش"), the withdrawal SMS switch
  locked on (P6-23), the live devices with "این دستگاه" and a sign-out for each other one, and
  "خروج از دستگاه‌های دیگر" (P6-24).
- Passcode at `/passcode`: new, repeat (a mismatch starts over), then an SMS code, then the done
  screen; "خاموش کردن رمز ورود" while it is on (P6-21, P6-26). The passcode is checked only on the
  server (Argon2id); a locked session gets `PASSCODE_REQUIRED` on every call, and the shell then
  shows the lock screen (P6-20, P6-25). The live stream waits for the unlock.
- New device sign-ins notify the customer (P6-29). AdminCustomer's security card shows
  "رمز ورود اپ" (UI-49).
- Checking: the fixture API serves security and preferences and has a locked mode
  (`POST /__mode/locked`). At 390×844 Settings, Security and Passcode match their boards apart from
  the rows left out above.

## Slice 6d built (support tickets)

- Support at `/support` (Profile and Settings rows): FAQ search, the call card only once the phone is
  set, the ticket card, the board's eight questions (gold storage and trading hours only once set)
  and the terms and privacy links when they are filled in (P6-35, P6-44).
- Tickets (no boards, P6-32): "تیکت‌های من" with status words and the open limit (P6-38), the new
  ticket form (topic chips, optional linked item, subject, message with a counter, P6-43) and the
  conversation, with reply and close (P6-41). A staff reply notifies the customer and opens the
  ticket from Notifications.
- AdminSupport at `/support`: KPIs (P6-39), باز / من / بسته tabs with counts and search, the
  thread with the linked item under the first message, assignment (P6-40), ready-reply chips
  (P6-45), internal notes, close and send. "پاسخ‌های آماده" edits the ready replies. The customer
  file's message button opens the customer's tickets (`?customerId=`). The dashboard's support card
  and the menu badge count tickets waiting for staff.
- AdminSettings: "پشتیبانی و محتوا" for the phone, hours, trading hours, gold storage answer, terms
  and privacy (applied at once).
- Checking: the fixture API serves the tickets of both sides from one list. At 390×844 Support
  matches its board; the admin thread was checked at desktop width.

## Slice 6d, part 2 built (broadcasts)

- AdminBroadcast at `/broadcast`: the message form (channel, group, title, text with a counter, now or
  a Jalali date and time), the group's size before sending (P6-47), a confirmation naming it for "now",
  the list of sent, waiting and cancelled messages with the opened share (P6-51), the preview and the
  automatic messages for information (P6-48). SMS options are disabled (P6-34); no test send (P6-52).
- Customer app: the home banner, the message in Notifications and `/news/$id` (no boards, P6-46).
- The worker's `broadcast-schedule` loop sends waiting messages (`BROADCAST_SCHEDULE_MS`, 10 s).
- With this every entry of the admin menu is built, so the "coming later" page is gone.
- Checking: a message sent in the admin app on the fixture API reaches the fixture customer.

## Admin slice A built

- Shell (`apps/admin/src/Shell.tsx`): the boards' side menu (five titled groups, 20px icons, count
  badges, collapsed to icons at 1180px and to a top row at 760px), top bar with search (Ctrl K),
  published prices, market pill, approvals bell and the staff member's name and role. One request,
  `GET /v1/staff/dashboard/shell`, feeds the badges and the top bar (every 30 s).
- AdminPricing: a card per instrument with its own spreads and fee (percent in, ppm out, exact),
  customer prices previewed by `GET /v1/staff/pricing/preview`, and "ارسال برای تأیید دوم" as a
  scoped `UPDATE_SPREAD_FEE`. Manual price dialog (`SET_MANUAL_PRICE`), stop/resume (global kill),
  today's mid chart (`GET /v1/staff/pricing/intraday`), sources, change history
  (`GET /v1/staff/pricing/changes`) and pricing rules (`UPDATE_SETTING_MONEY`).
- AdminApprovals: pending requests with approve / reject (confirm, reason), own requests locked,
  recent decisions, and the board's list of what needs a second approval. Requests list maker and
  checker names.
- API: per-instrument spread and fee keys (migration 025, shared key as fallback), the pricing
  view's per-instrument settings and rules, the intraday and changes read models, the shell
  endpoint, and staff names on approvals.
- Checking: the fixture API serves the staff endpoints with the boards' figures; the admin app runs
  on 5174 (`.claude/launch.json` "admin"). Above the tables the probe diff is empty; the rest differs
  only where UI-20…UI-26 say so.

## Admin slice B built

- AdminDashboard: the boards' strip, queues, market, capacity and position cards, alerts and the
  14-day volume chart, from `GET /v1/staff/dashboard` and `GET /v1/staff/reports/volume`.
- AdminDesk / AdminDeskReject: the five-figure strip (gold mid and source, open position against
  its band, capacity, free liquidity, tolerance), the queue with countdowns and flags, the detail
  panel (customer, figures, price-move bar against the tolerance mark, capacity or liquidity,
  supervisory line), claim / approve / approve out of tolerance / release, recent decisions, and the
  reject dialog (short reasons, internal note). The desk view carries the customer's trades and
  account age, decisions and the strip figures.
- AdminOrders: four cards (count, completed value, net grams, not-done rate) from the list's KPIs,
  bucket chips with counts, search by order code, mobile digits (Persian too) or name, side /
  asset / date filters, the masked mobile under the name, CSV export and the pager.
- AdminOrderDetail: summary (fee rate, quote validity, the customer's Idempotency-Key), every
  journal of the order with its balance tag, the timeline in the board's wording, the customer card
  with available balances, checks at approval (a snapshot the approve event now keeps) and internal
  notes (`POST /v1/staff/orders/{id}/notes`, append-only `note` order events, never relayed to the
  customer).
- AdminMarket: status banner with the session and time left, stop / resume all (confirm), per-side
  switches, the weekly schedule grouped by day, special days (add dialog, remove), the official
  holidays flag and the closed message with a preview.
- Checking: the fixture API serves the boards' desk, orders, order 48217 and market figures. Above
  the shell the probe diffs are empty apart from UI-27…UI-40 and the boards' 0.8px borders.

## Admin slice C built

- AdminDeposits: four cards, the receipt queue with one chip per request, the review panel (the
  receipt drawn from its fields, the uploaded image in an audited viewer, card / statement /
  tracking / second-approver checks, recheck), approve with confirmation and reject with short
  reasons, from `GET /v1/staff/deposits` and `GET /v1/staff/deposits/{id}/receipt`.
- AdminWithdrawals: cards, the payable list with selection, pay with tracking codes, the receiving
  account and the rules, the table with pinned columns.
- AdminCustomers: cards, chips with counts, search, level and sort filters, status cells, the pager
  and CSV export, from `StaffCustomersView` (`GET /v1/staff/customers`, `…/export.csv`).
- AdminCustomer: head with status and level, block / unblock with a reason, five balance cards,
  tabs (orders, transactions, deposits and withdrawals, delivery placeholder, notes), activity,
  KYC, limits against today's use, sign-in and security with sign-out everywhere. New: append-only
  customer notes (migration 026) and `POST …/sessions/revoke`.
- AdminKyc: cards (waiting and oldest, approved today auto / manual, rejected today and the most
  common reason, average review time), the queue with chips, the levels table from
  `kyc.tier_limits`, and the review panel (masked identifiers, the birth date read on its own and
  audited, each inquiry with its time, level 3 documents in an audited viewer, reject / request
  correction with a reason, approve with confirmation), from `StaffKycView`. Level 1 inquiries are
  now kept one by one (migration 027).
- Checking: the fixture API serves the boards' deposits, withdrawals, customers, Sara's file and
  the KYC queue. Above the shell the probe diffs are empty apart from UI-41…UI-53, real dates in
  place of "امروز", and the panels being shorter where a check or document does not exist.

## Admin slice D built

- AdminTreasury: coverage, vault, liabilities and sell capacity cards, the count-difference alert,
  pieces with filters, today's count (two people), delivery bars by size and the safe log with
  two-person opening.
- AdminHedge: open position and limits with meters, open book, the proposal card (quotes entered by
  staff, ranked and split by the server, accepted with a reason) and recent hedge trades.
- AdminCounterparties: filters, the list with credit-use meters, the picked partner's file (fill
  rate, delay, assay difference, tolerance, receivables, credit, recent trades), edit terms, credit
  limit and suspend / reactivate, each through a second approval where the API requires it.
- AdminReconcile: head status and day picker, four source cards, open cases with their actions
  (correct, match, carry, transfer, counterparty statement), past days with per-source results
  (closed cases counted from the new `resolvedBySource`), statements with upload, and close day
  once every source is reconciled.
- AdminFinance: period picker and export, seven KPI cards, income sources with meters, the
  journal, WAC, profit-to-gold and treasury policies (edited by `settings_staff`), segregation.
- AdminReports: range picker, gold volume with day / week / month buckets, rejections by reason
  and side, top customers this month, customer growth, and the ready files (download the current
  one or make it now).
- Checking: the fixture API serves the boards' treasury, hedging, partners, reconciliation,
  finance and report figures. Above the shell the probe diffs are empty apart from UI-54…UI-73,
  real dates in place of the boards' days, and the 15 px page scrollbar.

## Admin slice E1 built

- AdminLogin: brand row, the card with username, password and authenticator code, the refusal
  message by error code, and the security note read from the lockout and IP allow-list settings
  (new public `GET /v1/staff/auth/policy`). A successful sign-in opens the dashboard.
- AdminAudit: search, staff, section and day filters on the server (`GET /v1/staff/audit` now
  pages and filters by Tehran day, actor, section and text), event labels and details, pager,
  and CSV export (`GET /v1/staff/audit/export.csv`, itself audited). Migration 028 indexes events
  by time.
- AdminSettings: sticky section menu; desk rules, limits by level, fee and rounding, payments,
  treasury policies and the supervisory switch. `GET /v1/staff/settings/admin` reads them;
  `POST /v1/staff/settings/admin` (idempotent, `settings_staff`) applies non-money settings and
  sends money settings to `UPDATE_SETTING_MONEY`; treasury policies use their existing endpoint.
- Checking: at 1440×900 the three screens match their boards box for box, apart from UI-74…UI-81.
  Slice E2 (Staff, and the first sign-in password change) follows.

## Admin slice E2 built

- AdminStaff: members with role, 2FA, last activity and status, the row menu (role change, disable /
  enable, 2FA reset), the read-only role matrix from the database, and sign-in security (IP
  allow-list, automatic sign-out, lockout). `GET /v1/staff/staff` reads it; adding
  (`POST /v1/staff/staff`), role changes and 2FA resets are second approvals (`CREATE_STAFF`,
  `CHANGE_STAFF_ROLE`, `RESET_STAFF_2FA`); disable / enable and security apply at once.
- Sign-in details made on approval are read once by the approver
  (`POST /v1/staff/staff/handoffs/:id/reveal`), on Staff or on Approvals.
- First sign-in with a temporary password opens `/password`; until it is changed every other staff
  endpoint answers `PASSWORD_CHANGE_REQUIRED` (`POST /v1/staff/auth/password`).
- Checking: at 1440×900 the screen matches AdminStaff box for box, apart from UI-85's save button.
