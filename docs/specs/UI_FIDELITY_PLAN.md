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
| 3 | TradeSheet, TradeClosed, BuyGold, BuyCoin, BuyConfirm, BuyGoldError, BuyPriceChanged, BuyPending, BuyRejected, BuyReceipt, CoinReceipt, SellGold, SellCoin, SellConfirm, SellReceipt | `/trade`, `/buy/*`, `/sell/*` | One board family (same logic, different start state). |
| 4 | Deposit, DepositResult, DepositRejected, Withdraw, WithdrawStatus, BankAccounts, BankAdd, BankRemove | `/deposit*`, `/withdraw*`, `/bank-accounts*` | |
| 5 | Login, Otp, Kyc, Verification, Profile, PersonalInfo, Notifications, Logout, HomeNew, QuickActions | auth, profile, `/notifications`, first-run home | HomeNew is the home state with nothing held yet. |
| 6 (Phase 6) | Delivery, DeliveryDone, PriceDetail, PriceCoin, PriceAlert, Security, Passcode, Settings, Support | new routes | Need Phase 6 backend (delivery, alerts, passcode, support); built with that phase. |
| 7+ | 26 `Admin*` boards | admin app | Same method; the admin shell first, then screen by screen. |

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
