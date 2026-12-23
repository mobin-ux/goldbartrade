/*
 * A read-only stand-in for the customer API, for visual checks of the PWA against the design boards
 * when no database is available. It answers GETs with contract-shaped data that reproduces the
 * figures drawn on the boards (cash 286,405,800 Toman, 6.200 g, one coin, the board prices).
 *   node tools/design-preview/fixture-api.mjs [port]   → http://localhost:3001
 * Trade boards: POST /__mode/<name> picks the market (open | closed), the order outcome
 * (pending | failed | completed) and the confirm-sheet quote (fresh | expired).
 * Money boards: /deposit/<id 4> (DepositResult), /deposit/<id 5> (DepositRejected) and
 * /withdrawals/<id 33> (WithdrawStatus); cancelling 33 sticks until the next /__mode call.
 * Security boards (slice 6c): POST /__mode/locked makes every call answer PASSCODE_REQUIRED until
 * /v1/security/unlock gets 1234 (0000 counts as the fifth wrong try and signs out); /__mode/unlocked
 * lifts it. Step-up codes: 000000 is refused, any other 6 digits passes.
 * Never used by tests, CI or any deployment.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asPpm, computeBuyByQuantity, computeBuyByToman, computeSell, publishCustomerPrices } from '../../packages/money/dist/index.js';

const port = Number(process.argv[2] ?? process.env.PORT ?? 3001);
const origins = new Set([
  process.env.APP_ORIGIN ?? 'http://localhost:5173',
  'http://localhost:5180',
  process.env.ADMIN_ORIGIN ?? 'http://localhost:5174',
  // the customer app on a spare port when 5173 is taken (launch config "customer-alt")
  'http://localhost:5175',
]);
// Layout probes posted from either page land here for diffing (POST /__probe/<name>).
const probeDir = process.env.PROBE_DIR ?? join(tmpdir(), 'sg-design-probe');

// 19:59 Tehran (UTC+03:30) on 24 Aban 1405 = 2026-11-15
const PUBLISHED = '2026-11-15T16:29:00.000Z';
const NOW = new Date().toISOString();
const id = (n) => `0190c1d2-e3f4-7a00-8000-${String(n).padStart(12, '0')}`;

// Transactions.dc.html: one row per board row, one day per board group (Tehran times on the boards).
const order = (n, o) => ({
  id: id(n),
  outcomeReason: null,
  feePpm: '5000',
  notionalIrr: o.totalIrr,
  feeIrr: String(BigInt(o.feeToman) * 10n),
  reviewDeadline: o.createdAt,
  decidedAt: o.createdAt,
  now: NOW,
  ...o,
});
const orders = [
  order(21, { humanCode: 'SG-58124903', instrument: 'GOLD_750', side: 'BUY', status: 'COMPLETED',
    priceToman: '24841000', quantity: '400', feeToman: '50000', totalIrr: '100000000',
    createdAt: '2026-11-15T16:29:00.000Z' }),
  order(22, { humanCode: 'SG-58124911', instrument: 'GOLD_750', side: 'SELL', status: 'COMPLETED',
    priceToman: '24593000', quantity: '1550', feeToman: '190596', totalIrr: '379285540',
    createdAt: '2026-11-14T08:12:00.000Z' }),
  order(23, { humanCode: 'SG-58124899', instrument: 'GOLD_750', side: 'BUY', status: 'FAILED',
    outcomeReason: 'PRICE_MOVE', priceToman: '24841000', quantity: '400', feeToman: '50000',
    totalIrr: '100000000', createdAt: '2026-11-14T05:44:00.000Z' }),
  order(24, { humanCode: 'SG-58124907', instrument: 'EMAMI_COIN', side: 'BUY', status: 'COMPLETED',
    priceToman: '254600000', quantity: '1', feeToman: '1279397', totalIrr: '2558793970',
    createdAt: '2026-11-11T06:45:00.000Z' }),
];
const deposit = (n, d) => ({
  id: id(n),
  bankCode: '012',
  cardCheck: 'PASS',
  statementCheck: 'PENDING',
  rejectReason: null,
  refundToMasked: null,
  decidedAt: null,
  paidAt: d.createdAt,
  amountToman: String(BigInt(d.amountIrr) / 10n),
  ...d,
});
const deposits = [
  deposit(1, { amountIrr: '100000000', state: 'UNDER_REVIEW', trackingNumber: '58124903',
    sourceCardMasked: '6037-99**-****-4521', createdAt: '2026-11-15T16:10:00.000Z' }),
  deposit(2, { amountIrr: '30000000', state: 'REJECTED', trackingNumber: '41820577',
    sourceCardMasked: '6219-86**-****-1180', rejectReason: 'CARD_OWNER_MISMATCH',
    cardCheck: 'FAIL', createdAt: '2026-11-13T06:42:00.000Z', decidedAt: '2026-11-13T07:30:00.000Z' }),
  deposit(3, { amountIrr: '200000000', state: 'APPROVED', trackingNumber: '6602917745',
    sourceCardMasked: '6104-33**-****-4218', statementCheck: 'MATCHED',
    createdAt: '2026-11-12T10:38:00.000Z', decidedAt: '2026-11-12T10:38:00.000Z' }),
];
const withdrawal = (n, w) => ({
  id: id(n),
  amountToman: String(BigInt(w.amountIrr) / 10n),
  ibanMasked: 'IR56-****-****-9031',
  ibanBankCode: '056',
  holdReason: null,
  paidTrackingNumber: null,
  payoutBatchId: null,
  decidedAt: null,
  ...w,
});
const withdrawals = [
  withdrawal(31, { amountIrr: '50000000', state: 'REQUESTED', createdAt: '2026-11-15T14:50:00.000Z' }),
  withdrawal(32, { amountIrr: '200000000', state: 'RETURNED', createdAt: '2026-11-11T06:00:00.000Z',
    decidedAt: '2026-11-11T12:00:00.000Z' }),
];

// Deposit / Withdraw / Bank*.dc.html (kept out of the lists above, which feed Transactions).
const boardDeposits = [
  deposit(4, { amountIrr: '100000000', state: 'UNDER_REVIEW', trackingNumber: '7394018266',
    sourceCardMasked: '6104-33**-****-4218', createdAt: '2026-11-15T16:10:00.000Z', paidAt: '2026-11-15T16:05:00.000Z' }),
  deposit(5, { amountIrr: '30000000', state: 'REJECTED', trackingNumber: '4120083591',
    sourceCardMasked: '5022-29**-****-7740', rejectReason: 'CARD_OWNER_MISMATCH', cardCheck: 'FAIL',
    createdAt: '2026-11-14T05:10:00.000Z', decidedAt: '2026-11-14T06:42:00.000Z' }),
];
const boardWithdrawal = withdrawal(33, { amountIrr: '50000000', state: 'REQUESTED', ibanMasked: 'IR06-****-****-4218',
  ibanBankCode: '012', createdAt: '2026-11-15T14:50:00.000Z' });
let withdrawalCancelled = false;
const instrument = (n, kind, masked, bankCode, status = 'VERIFIED') => ({
  id: id(n), kind, masked, bankCode, holderName: 'علی محمدی', status, createdAt: '2026-11-01T08:00:00.000Z',
});
const instruments = [
  instrument(51, 'CARD', '6104-33**-****-4218', '012'),
  instrument(52, 'IBAN', 'IR06-****-****-4218', '012'),
  instrument(53, 'CARD', '6219-86**-****-9031', '056'),
  instrument(54, 'IBAN', 'IR56-****-****-9031', '056'),
  instrument(55, 'CARD', '5022-29**-****-7740', '057', 'PENDING'),
  instrument(56, 'IBAN', 'IR68-****-****-7740', '057', 'PENDING'),
];

const fixtures = {
  '/v1/deposit/info': {
    minToman: '100000',
    accounts: [{ id: id(41), bankCode: '012', bankNameFa: 'بانک ملت', cardNumber: '6104337750218846',
      iban: 'IR060120000000001234567890', holderName: '[نام صاحب حساب شرکت]' }],
  },
  '/v1/bank-accounts': { instruments },
  // Profile.dc.html / PersonalInfo.dc.html / Verification.dc.html (level 2, the board's limits)
  '/v1/profile': {
    profile: { customerId: id(1), mobileMasked: '0912***6789', level: 'L2', firstName: 'علی', lastName: 'محمدی',
      nationalIdMasked: '001****678', status: 'ACTIVE' },
  },
  '/v1/kyc': {
    level: 'L2',
    tiers: {
      L1: { maxOrderMg: null, dailyBuyToman: null, dailyWithdrawalToman: null },
      L2: { maxOrderMg: null, dailyBuyToman: '500000000', dailyWithdrawalToman: '100000000' },
      L3: { maxOrderMg: null, dailyBuyToman: '5000000000', dailyWithdrawalToman: '1000000000' },
    },
    requests: [],
  },
  '/health':{ status: 'ok', service: 'api', version: 'fixture', time: NOW },
  '/v1/wallet': {
    wallet: {
      irr: {
        available: '2864058000',
        reservedWithdrawal: '50000000',
        reservedOrder: '0',
        pendingDeposits: '100000000',
      },
      goldMg: { available: '6200', reserved: '0' },
      coins: { available: '1', reserved: '0' },
    },
  },
  '/v1/prices': {
    prices: [
      {
        instrument: 'GOLD_750',
        side: 'BUY',
        priceToman: '24841000',
        change24hToman: '202000',
        publishedAt: PUBLISHED,
        stale: false,
      },
      {
        instrument: 'EMAMI_COIN',
        side: 'BUY',
        priceToman: '254600000',
        change24hToman: '-792000',
        publishedAt: PUBLISHED,
        stale: false,
      },
    ],
  },
  '/v1/deposits': { deposits },
  '/v1/withdrawals': { withdrawals },
  '/v1/orders': { orders },
  '/v1/notifications': {
    unread: 2,
    notifications: [
      { id: id(11), kind: 'DEPOSIT_SUBMITTED', data: {}, readAt: null, createdAt: PUBLISHED },
      { id: id(12), kind: 'ORDER_COMPLETED', data: {}, readAt: null, createdAt: PUBLISHED },
      { id: id(13), kind: 'NEW_DEVICE_LOGIN', data: { browser: 'SAFARI', system: 'IOS' }, readAt: PUBLISHED, createdAt: PUBLISHED },
    ],
  },
};

// BuyGold.dc.html family: the board's four prices and fee; settings as seeded.
const BOARD_PRICE = {
  GOLD_750: { BUY: '24841000', SELL: '24593000' },
  EMAMI_COIN: { BUY: '254600000', SELL: '252100000' },
};
const BOARD_CODE = {
  'BUY:GOLD_750': 'SG-58124903',
  'BUY:EMAMI_COIN': 'SG-58124907',
  'SELL:GOLD_750': 'SG-58124911',
  'SELL:EMAMI_COIN': 'SG-58124915',
};
const mode = { market: 'open', order: 'completed', quote: 'fresh' };

// Security.dc.html: a passcode set in Mehr, this phone and two others; Settings.dc.html: the board's switches.
const security = {
  passcode: { enabled: true, changedAt: '2026-10-07T08:30:00.000Z' },
  relockMinutes: 5,
  maxAttempts: 5,
  devices: [
    { id: id(81), browser: 'CHROME', system: 'ANDROID', signedInAt: PUBLISHED, lastSeenAt: NOW, current: true },
    { id: id(82), browser: 'SAFARI', system: 'IOS', signedInAt: '2026-11-10T06:00:00.000Z', lastSeenAt: '2026-11-14T15:40:00.000Z', current: false },
    { id: id(83), browser: 'CHROME', system: 'WINDOWS', signedInAt: '2026-11-01T06:00:00.000Z', lastSeenAt: '2026-11-12T09:12:00.000Z', current: false },
  ],
};
const preferences = { notifyTransactions: true, notifyPriceAlerts: true, notifyNews: false, hideBalances: false, buyUnit: 'TOMAN' };
let passcodeLocked = false;
let unlockLeft = 5;
let lastOrder = null;
// BuyPriceChanged: once an expired quote has been shown, the price moves up by the board's 18,000.
let repriced = false;

function priceOf(instrument, side) {
  const base = BigInt(BOARD_PRICE[instrument][side]);
  return repriced ? base + (instrument === 'GOLD_750' ? 18_000n : 200_000n) : base;
}

function terms(instrument, side) {
  return {
    terms: {
      instrument,
      side,
      priceToman: priceOf(instrument, side).toString(),
      feePpm: '5000',
      minQuantity: instrument === 'GOLD_750' ? '100' : '1',
      minNotionalToman: '100000',
      quoteValiditySeconds: 30,
      reviewWindowSeconds: 120,
      stale: false,
      now: new Date().toISOString(),
    },
  };
}

/** PriceAlert.dc.html: the two alerts already on the board. */
let priceAlerts = [
  { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0a01', instrument: 'GOLD_750', direction: 'ABOVE', targetToman: '25500000', active: true, createdAt: '2026-11-10T08:00:00.000Z', triggeredAt: null, triggeredPriceToman: null },
  { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0a02', instrument: 'EMAMI_COIN', direction: 'BELOW', targetToman: '250000000', active: true, createdAt: '2026-11-09T08:00:00.000Z', triggeredAt: null, triggeredPriceToman: null },
];
let alertSeq = 3;

/** Same sampling as the API (pricing-history.service.ts); a steady wave that ends at today's buy price. */
const HISTORY_STEPS = { day: [48, 30 * 60_000], week: [42, 4 * 3_600_000], month: [30, 86_400_000], year: [52, 7 * 86_400_000] };
function priceHistory(instrument, range) {
  const [steps, stepMs] = HISTORY_STEPS[range] ?? HISTORY_STEPS.day;
  const end = BigInt(BOARD_PRICE[instrument].BUY);
  const amp = end / (range === 'year' ? 6n : range === 'month' ? 25n : range === 'week' ? 60n : 120n);
  const now = Date.now();
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const left = steps - i;
    // integer wave: the drift falls to zero at the last point
    const wave = BigInt(Math.round(Math.sin(i / 3) * 1000)) * amp / 4000n;
    const drift = amp * BigInt(left) / BigInt(steps);
    const price = i === steps ? end : end - drift + wave;
    points.push({ at: new Date(now - left * stepMs).toISOString(), priceToman: price.toString() });
  }
  return { history: { instrument, range, points } };
}

function market() {
  const open = mode.market === 'open';
  return {
    market: {
      open,
      closedReason: open ? null : 'HOURS',
      closesAt: null,
      // 29 Aban 1405, 10:00 Tehran (a Friday; the board's weekday "شنبه" does not match its own date)
      nextOpenAt: open ? null : '2026-11-20T06:30:00.000Z',
      messageFa: null,
      extraSpreadPpm: null,
      orderCapMg: null,
      disabledSides: [],
      now: new Date().toISOString(),
    },
  };
}

/** Quote from the request with the real `@sharghi/money` rules; 24 s left as on BuyConfirm. */
function makeQuote(body) {
  const price = priceOf(body.instrument, body.side);
  if (mode.quote === 'expired') repriced = true;
  const unit = body.instrument === 'GOLD_750' ? 'GOLD' : 'COIN';
  const feePpm = asPpm(5000n);
  const a =
    body.inputMode === 'TOMAN'
      ? computeBuyByToman({ payToman: BigInt(body.amountToman), priceTomanPerUnit: price, feePpm, unit })
      : (body.side === 'BUY' ? computeBuyByQuantity : computeSell)({ quantity: BigInt(body.quantity), priceTomanPerUnit: price, feePpm, unit });
  const now = Date.now();
  const left = mode.quote === 'expired' ? 0 : 24_000;
  return {
    id: id(90),
    humanCode: 'Q-0000000000AA',
    instrument: body.instrument,
    side: body.side,
    inputMode: body.inputMode,
    status: 'ISSUED',
    priceToman: price.toString(),
    feePpm: '5000',
    quantity: a.quantity.toString(),
    notionalIrr: a.grossIrr.toString(),
    feeIrr: a.feeIrr.toString(),
    feeToman: a.feeTomanDisplay.toString(),
    totalIrr: a.totalIrr.toString(),
    expiresAt: new Date(now + left).toISOString(),
    createdAt: new Date(now + left - 30_000).toISOString(),
    now: new Date(now).toISOString(),
  };
}
let lastQuote = null;

function placeOrder() {
  const q = lastQuote;
  const pending = mode.order === 'pending';
  const now = new Date();
  lastOrder = {
    id: id(91),
    humanCode: BOARD_CODE[`${q.side}:${q.instrument}`],
    instrument: q.instrument,
    side: q.side,
    status: pending ? 'PENDING' : mode.order === 'failed' ? 'FAILED' : 'COMPLETED',
    outcomeReason: mode.order === 'failed' ? 'PRICE_MOVE' : null,
    priceToman: q.priceToman,
    feePpm: q.feePpm,
    quantity: q.quantity,
    notionalIrr: q.notionalIrr,
    feeIrr: q.feeIrr,
    feeToman: q.feeToman,
    totalIrr: q.totalIrr,
    reviewDeadline: pending ? new Date(now.getTime() + 120_000).toISOString() : PUBLISHED,
    createdAt: pending ? now.toISOString() : PUBLISHED,
    decidedAt: pending ? null : PUBLISHED,
    now: now.toISOString(),
  };
  return { order: lastOrder };
}

/**
 * HomeNew.dc.html: a verified customer with nothing yet (no bank account, no deposit, empty wallet).
 * `POST /__fixture/new-customer` turns it on, `POST /__fixture/board` back to the boards' customer.
 */
let newCustomer = false;
const NEW_CUSTOMER = {
  '/v1/bank-accounts': { instruments: [] },
  '/v1/deposits': { deposits: [] },
  '/v1/withdrawals': { withdrawals: [] },
  '/v1/orders': { orders: [] },
  '/v1/notifications': { unread: 0, notifications: [] },
  '/v1/profile': {
    profile: { customerId: id(1), mobileMasked: '0912***6789', level: 'L1', firstName: 'علی', lastName: 'محمدی',
      nationalIdMasked: '001****678', status: 'ACTIVE' },
  },
};
const EMPTY_WALLET = {
  wallet: {
    irr: { available: '0', reservedWithdrawal: '0', reservedOrder: '0', pendingDeposits: '0' },
    goldMg: { available: '0', reserved: '0' },
    coins: { available: '0', reserved: '0' },
  },
};

/** Holdings after a completed board trade (so the receipt's "new balance" matches the board). */
function wallet() {
  if (newCustomer) return structuredClone(EMPTY_WALLET);
  const w = structuredClone(fixtures['/v1/wallet']);
  const o = lastOrder;
  if (o && o.status === 'COMPLETED') {
    const sign = o.side === 'BUY' ? 1n : -1n;
    const key = o.instrument === 'GOLD_750' ? 'goldMg' : 'coins';
    w.wallet[key].available = (BigInt(w.wallet[key].available) + sign * BigInt(o.quantity)).toString();
    w.wallet.irr.available = (BigInt(w.wallet.irr.available) - sign * BigInt(o.totalIrr)).toString();
  }
  for (const d of customerDeliveries) {
    if (d.status !== 'REQUESTED' && d.status !== 'READY') continue;
    const key = d.instrument === 'GOLD_750' ? 'goldMg' : 'coins';
    w.wallet[key].available = (BigInt(w.wallet[key].available) - BigInt(d.quantity)).toString();
    w.wallet[key].reserved = (BigInt(w.wallet[key].reserved) + BigInt(d.quantity)).toString();
    w.wallet.irr.available = (BigInt(w.wallet.irr.available) - BigInt(d.feeToman) * 10n).toString();
  }
  return w;
}

/* ───────── Delivery.dc.html / DeliveryDone.dc.html (Phase 6b) ───────── */
const DELIVERY_FEES = { 1000: '450000', 2500: '650000', 5000: '900000', 10000: '1400000', 20000: '2200000' };
const DELIVERY_COIN_FEE = '300000';
const DELIVERY_GALLERY = { name: 'گالری شرقی گلد، اصفهان', address: 'اصفهان، خیابان چهارباغ عباسی، پاساژ شرقی، طبقه همکف', hours: 'شنبه تا پنجشنبه ۱۰ تا ۱۸' };
// The company's facts are placeholders, as on the board (P6-35).
const SUPPORT_CONTENT = {
  phone: '02100000000',
  hours: '[ساعت پاسخ‌گویی]',
  goldStorage: '[پاسخ رسمی شرکت درباره محل نگهداری و پشتوانه طلای مشتریان]',
  tradingHours: '[ساعات رسمی معامله]',
  terms: '[متن قوانین و مقررات شرکت]',
  privacy: '[متن حریم خصوصی شرکت]',
};
let deliveriesOpen = true;
let deliverySeq = 4471;
/** Booked fixture deliveries (newest first); the board's three slots, the middle one full. */
let customerDeliveries = [];
function tehranDay(offset) {
  const d = new Date(Date.now() + 3.5 * 3600_000 + offset * 86400_000);
  return d.toISOString().slice(0, 10);
}
function slotIso(date, hm) {
  const [h, m] = hm.split(':').map(Number);
  const [y, mo, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h, m) - 3.5 * 3600_000).toISOString();
}
function deliveryDays() {
  const days = [];
  for (let i = 1; days.length < 3 && i < 10; i++) {
    const date = tehranDay(i);
    if (new Date(`${date}T12:00:00Z`).getUTCDay() === 5) continue; // Friday: gallery closed
    days.push({
      date,
      slots: [['10:00', '12:00'], ['12:00', '14:00'], ['16:00', '18:00']].map(([a, b], k) => ({
        start: slotIso(date, a),
        end: slotIso(date, b),
        full: k === 1,
      })),
    });
  }
  return days;
}
function deliveryOptions() {
  const w = wallet().wallet;
  return {
    options: {
      open: deliveriesOpen,
      gold: {
        availableMg: w.goldMg.available,
        sizes: Object.keys(DELIVERY_FEES).map((s) => ({ sizeMg: s, feeToman: deliveriesOpen ? DELIVERY_FEES[s] : null })),
      },
      coin: { available: w.coins.available, feeToman: deliveriesOpen ? DELIVERY_COIN_FEE : null },
      cashAvailableToman: (BigInt(w.irr.available) / 10n).toString(),
      maxItems: 100,
      gallery: DELIVERY_GALLERY,
      days: deliveryDays(),
    },
  };
}
function bookDelivery(b) {
  if (!deliveriesOpen) return [409, { code: 'DELIVERY_UNAVAILABLE', message: 'fees unset' }];
  const opts = deliveryOptions().options;
  const slot = opts.days.flatMap((d) => d.slots).find((x) => x.start === b?.slotStart);
  if (!slot) return [422, { code: 'DELIVERY_SLOT_INVALID', message: 'slot not offered' }];
  if (slot.full) return [409, { code: 'DELIVERY_SLOT_FULL', message: 'slot full' }];
  const count = Number(b.count);
  const gold = b.instrument === 'GOLD_750';
  const quantity = gold ? BigInt(b.barSizeMg ?? '0') * BigInt(count) : BigInt(count);
  const fee = BigInt(gold ? (DELIVERY_FEES[b.barSizeMg] ?? '0') : DELIVERY_COIN_FEE) * BigInt(count);
  const have = BigInt(gold ? opts.gold.availableMg : opts.coin.available);
  if (quantity <= 0n || quantity > have || fee > BigInt(opts.cashAvailableToman)) {
    return [422, { code: 'INSUFFICIENT_FUNDS', message: 'not enough' }];
  }
  const n = deliverySeq++;
  const delivery = {
    id: `0190d1e2-f3a4-7b00-8000-${String(n).padStart(12, '0')}`,
    number: n,
    code: `SG-D-${n}`,
    instrument: b.instrument,
    barSizeMg: gold ? b.barSizeMg : null,
    count,
    quantity: quantity.toString(),
    feeToman: fee.toString(),
    status: 'REQUESTED',
    slotStart: slot.start,
    slotEnd: slot.end,
    createdAt: new Date().toISOString(),
    readyAt: null,
    deliveredAt: null,
    cancelledAt: null,
    cancelledBy: null,
  };
  customerDeliveries = [delivery, ...customerDeliveries];
  return [201, { delivery, gallery: DELIVERY_GALLERY }];
}

function readJson(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(data ? JSON.parse(data) : {}));
  });
}

// ---------------------------------------------------------------------------
// Admin (staff) fixtures: the figures of AdminPricing / AdminApprovals, same instant as PUBLISHED.
// ---------------------------------------------------------------------------
const staffNow = '2026-11-15T16:29:03.000Z';
const spreads = { buySpreadPpm: '5000', sellSpreadPpm: '5000', feePpm: '5000' };
const capacity = (instrument, unit, n) => ({ instrument, unit, vault: n, customerLiabilities: '0', openBuyOrders: '0', capacity: n });
const published = (instrument, mid, buy, sell, n) => ({
  id: id(n),
  instrument,
  midToman: mid,
  ...spreads,
  customerBuyToman: buy,
  customerSellToman: sell,
  source: 'PRIMARY',
  publishedAt: PUBLISHED,
  expiresAt: null,
  stale: false,
});
const staffPricing = {
  pricing: {
    instruments: [
      {
        instrument: 'GOLD_750',
        priceStepToman: '1000',
        settings: spreads,
        latest: published('GOLD_750', '24717000', '24841000', '24593000', 81),
        latestTick: { midToman: '24717000', source: 'PRIMARY', observedAt: '2026-11-15T16:29:00.000Z' },
        manual: null,
        capacity: capacity('GOLD_750', 'XAU750_MG', '12000000'),
      },
      {
        instrument: 'EMAMI_COIN',
        priceStepToman: '100000',
        settings: spreads,
        latest: published('EMAMI_COIN', '253350000', '254600000', '252100000', 82),
        latestTick: { midToman: '253350000', source: 'PRIMARY', observedAt: '2026-11-15T16:29:00.000Z' },
        manual: null,
        capacity: capacity('EMAMI_COIN', 'EMAMI_PC', '400'),
      },
    ],
    settings: { ...spreads, stalenessSeconds: 60, spikePpmPerMinute: 20000, quoteValiditySeconds: 30, manualMaxMovePpm: 50000, maxSpreadFeePpm: 50000 },
    now: staffNow,
  },
};
// 9:00 … 19:00 Tehran, then the latest tick at 19:59 (board chart)
const intradayMids = ['24652000', '24668000', '24661000', '24684000', '24701000', '24695000', '24688000', '24706000', '24722000', '24714000', '24709000'];
const staffIntraday = {
  intraday: {
    instrument: 'GOLD_750',
    points: [
      ...intradayMids.map((midToman, h) => ({ at: new Date(Date.parse('2026-11-15T05:30:00.000Z') + h * 3_600_000).toISOString(), midToman })),
      { at: '2026-11-15T16:29:00.000Z', midToman: '24717000' },
    ],
  },
};
const staffNames = { nima: 'نیما احمدی', elham: 'الهام رستمی', kaveh: 'کاوه مرادی' };
const staffChanges = {
  changes: [
    { id: id(91), at: '2026-11-15T15:40:00.000Z', kind: 'SPREAD_FEE', instrument: 'GOLD_750', fields: [{ field: 'buySpreadPpm', from: '4500', to: '5000' }], manual: null, makerName: staffNames.nima, checkerName: staffNames.elham, state: 'PUBLISHED' },
    { id: id(92), at: '2026-11-15T05:25:00.000Z', kind: 'SPREAD_FEE', instrument: 'EMAMI_COIN', fields: [{ field: 'feePpm', from: '6000', to: '5000' }], manual: null, makerName: staffNames.kaveh, checkerName: null, state: 'PENDING' },
    { id: id(93), at: '2026-11-14T18:10:00.000Z', kind: 'MANUAL_PRICE', instrument: 'EMAMI_COIN', fields: [], manual: { midToman: '253000000', effectiveUntil: '2026-11-14T18:25:00.000Z', minutes: 15 }, makerName: staffNames.elham, checkerName: staffNames.kaveh, state: 'EXPIRED' },
  ],
};
const staffMe = id(99);

/** Today in Tehran at hh:mm:ss, as an ISO instant (Tehran is UTC+03:30). */
const tehranToday = (hms) => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date());
  return new Date(Date.parse(`${day}T${hms}+03:30`)).toISOString();
};
const auditStaff = [
  { id: staffMe, name: staffNames.elham },
  { id: id(97), name: staffNames.nima },
  { id: id(98), name: staffNames.kaveh },
  { id: id(96), name: 'شیما زارعی' },
  { id: id(95), name: 'بهرام نیک‌نام' },
];
const auditEvent = (seq, hms, who, action, section, extra = {}) => ({
  seq: String(seq),
  createdAt: tehranToday(hms),
  actorType: who ? 'staff' : 'system',
  actorId: who ? who.id : null,
  actorName: who ? who.name : null,
  action,
  section,
  entityType: null,
  entityId: null,
  before: null,
  after: null,
  ip: null,
  ...extra,
});
// AdminAudit.dc.html: the nine rows of today
const staffAudit = {
  total: 1248,
  staff: auditStaff.slice(0, 4),
  events: [
    auditEvent(9, '19:59:40', auditStaff[0], 'setting.changed', 'settings', { entityType: 'setting', entityId: 'trading.auto_approval_cap_mg', before: 0, after: 5000, ip: '10.20.4.11' }),
    auditEvent(8, '19:54:52', auditStaff[1], 'order.approve', 'desk', { entityType: 'order', entityId: id(48217), ip: '10.20.4.18' }),
    auditEvent(7, '19:48:10', auditStaff[0], 'order.reject', 'desk', { entityType: 'order', entityId: id(48215), after: { reason: 'جابه‌جایی قیمت بیش از حد مجاز' }, ip: '10.20.4.11' }),
    auditEvent(6, '19:42:03', auditStaff[2], 'deposit.approve', 'deposit', { entityType: 'deposit', entityId: id(77208), ip: '10.20.4.22' }),
    auditEvent(5, '19:20:15', auditStaff[3], 'safe.opened', 'vault', { entityType: 'safe_access', entityId: id(30), ip: '10.20.4.30' }),
    auditEvent(4, '19:10:22', auditStaff[0], 'approval.approved', 'approvals', { entityType: 'approval_request', entityId: id(91), ip: '10.20.4.11' }),
    auditEvent(3, '18:12:44', auditStaff[1], 'hedge.proposal_accepted', 'hedging', { entityType: 'hedge_trade', entityId: id(1030), ip: '10.20.4.18' }),
    auditEvent(2, '14:20:01', null, 'pricing.published', 'pricing', { entityType: 'published_price', entityId: id(14) }),
    auditEvent(1, '09:02:37', auditStaff[4], 'staff.login.failed', 'login', { entityType: 'staff_user', entityId: id(95), after: { reason: 'bad_totp', username: 'b.niknam' }, ip: '85.15.0.0' }),
  ],
};
const approval = (n, over) => ({ id: id(n), type: 'UPDATE_SPREAD_FEE', state: 'PENDING', payload: {}, makerId: id(98), makerName: staffNames.kaveh, checkerId: null, checkerName: null, outcome: null, createdAt: '2026-11-15T05:25:00.000Z', decidedAt: null, ...over });
const staffApprovals = [
  approval(92, { payload: { scope: 'EMAMI_COIN', instrumentCode: 'EMAMI_COIN', feePpm: '5000' } }),
  approval(91, { state: 'APPROVED', makerName: staffNames.nima, checkerId: staffMe, checkerName: staffNames.elham, createdAt: '2026-11-15T15:35:00.000Z', decidedAt: '2026-11-15T15:40:00.000Z', payload: { scope: 'GOLD_750', buySpreadPpm: '5000' } }),
  approval(93, { type: 'SET_MANUAL_PRICE', state: 'APPROVED', makerId: staffMe, makerName: staffNames.elham, checkerId: id(98), checkerName: staffNames.kaveh, createdAt: '2026-11-14T18:05:00.000Z', decidedAt: '2026-11-14T18:10:00.000Z', payload: { instrumentCode: 'EMAMI_COIN', midToman: '253000000', effectiveUntil: '2026-11-14T18:25:00.000Z' } }),
];
const staffShell = {
  shell: {
    staff: { id: staffMe, displayName: staffNames.elham, roleNameFa: 'مدیر کل' },
    counts: { desk: 3, deposits: 7, withdrawals: 4, kyc: 5, approvals: 3, delivery: 2, support: 4 },
    market: { open: true, closesAt: '2026-11-15T18:30:00.000Z', nextOpenAt: null },
    prices: [
      { instrument: 'GOLD_750', customerBuyToman: '24841000', customerSellToman: '24593000', stale: false },
      { instrument: 'EMAMI_COIN', customerBuyToman: '254600000', customerSellToman: '252100000', stale: false },
    ],
  },
};
const staffMarket = {
  market: {
    status: { open: true, closedReason: null, closesAt: '2026-11-15T18:30:00.000Z', nextOpenAt: null, messageFa: null, extraSpreadPpm: null, orderCapMg: null, disabledSides: [], now: staffNow },
    kills: [],
    closedMessageFa: 'بازار بسته است. بازگشایی فردا ساعت ۹:۰۰.',
    tradingHours: {
      timezone: 'Asia/Tehran',
      weekly: [
        ...['sat', 'sun', 'mon', 'tue', 'wed'].map((day) => ({ day, sessions: [{ open: '09:00', close: '22:00', extraSpreadPpm: null, orderCapMg: null }] })),
        { day: 'thu', sessions: [{ open: '09:00', close: '18:00', extraSpreadPpm: null, orderCapMg: null }] },
        { day: 'fri', sessions: [{ open: '10:00', close: '14:00', extraSpreadPpm: '2000', orderCapMg: '50000' }] },
      ],
      closedOnOfficialHolidays: true,
    },
    specialDays: [
      { id: id(81), day: '2026-11-21', kind: 'HOLIDAY', openTime: null, closeTime: null, extraSpreadPpm: null, orderCapMg: null, messageFa: 'به‌روزرسانی سامانه' },
      { id: id(82), day: '2026-11-26', kind: 'SPECIAL', openTime: '09:00', closeTime: '14:00', extraSpreadPpm: null, orderCapMg: '100000', messageFa: 'ساعت کوتاه' },
    ],
  },
};

// AdminDashboard board figures (24 Aban 1405, 19:59 Tehran)
const staffAt = (tehranHm) => {
  const [h, m] = tehranHm.split(':').map(Number);
  return new Date(Date.UTC(2026, 10, 15, h - 3, m - 30)).toISOString();
};
const BOARD_MIDS = ['24652000', '24668000', '24661000', '24684000', '24701000', '24695000', '24688000', '24706000', '24722000', '24714000', '24709000'];
const staffDashboard = {
  dashboard: {
    queues: {
      deskOpen: 4, manualReview: 0, nearestDeadline: staffAt('20:00'),
      depositsPending: 7, depositsPendingIrr: '12840000000', withdrawalsPending: 4, withdrawalsPendingIrr: '3150000000',
      kycPending: 5, kycOldestAt: staffAt('16:59'), approvalsPending: 3, approvalsOldestAt: staffAt('19:14'),
      deliveriesNew: 2,
      ticketsOpen: 4,
      ticketsOverdue: 2,
    },
    market: staffMarket.market.status,
    kills: [],
    capacity: [
      { instrument: 'GOLD_750', unit: 'XAU750_MG', vault: '1250000', customerLiabilities: '1087795', openBuyOrders: '27500', capacity: '134705', coveragePpm: '1149050' },
      { instrument: 'EMAMI_COIN', unit: 'EMAMI_PC', vault: '65', customerLiabilities: '52', openBuyOrders: '0', capacity: '13', coveragePpm: '1250000' },
    ],
    positions: {
      gold: { companyOwned: '162205', open: '37205', target: '0', band: '20000', inBand: false },
      coins: { companyOwned: '13', open: '3', target: '10', band: '5', inBand: true },
    },
    freeLiquidityIrr: '21400000000',
    today: {
      date: '2026-11-15', orders: 186, buys: 121, sells: 65, autoApproved: 142, rejected: 3, expired: 1, completed: 182,
      completedValueIrr: '161240000000', customerBuyMg: '412350', customerSellMg: '238900', coinBuys: '9', coinSells: '4',
      spreadIrr: '1200000000', commissionIrr: '400000000', avgDeskDecisionSeconds: 38,
    },
    goldPrice: {
      hourly: [...BOARD_MIDS.map((mid, k) => ({ at: staffAt(`${9 + k}:00`), midToman: mid })), { at: staffAt('19:59'), midToman: '24717000' }],
      latest: { midToman: '24717000', customerBuyToman: '24841000', customerSellToman: '24593000', source: 'PRIMARY', publishedAt: '2026-11-15T16:29:00.000Z' },
    },
    alerts: [
      { code: 'EXPOSURE_BREACHED', reasons: ['GOLD_BAND'], goldOpenMg: '37205', goldBandMg: '20000' },
      { code: 'DEPOSIT_CARD_UNVERIFIED', depositId: id(77), trackingNumber: '77209', customerName: 'زهرا موسوی', amountIrr: '450000000' },
      { code: 'PRICE_SOURCE_FALLBACK', source: 'BACKUP', from: staffAt('14:20'), to: staffAt('14:21'), count: 2 },
      { code: 'VAULT_COUNT_PENDING' },
    ],
    exposureBreached: true,
    exposureBreachReasons: ['GOLD_BAND'],
    now: staffNow,
  },
};
const BOARD_VOLUME = [[286, 190], [310, 204], [254, 171], [233, 158], [168, 96], [335, 226], [362, 248], [301, 214], [344, 260], [289, 195], [260, 170], [152, 88], [377, 231], [412, 239]];
function staffVolume(from, to) {
  const days = [];
  for (let d = Date.parse(`${from}T00:00:00Z`); d <= Date.parse(`${to}T00:00:00Z`); d += 86_400_000) {
    const back = Math.round((Date.parse(`${to}T00:00:00Z`) - d) / 86_400_000);
    const [b, s] = BOARD_VOLUME[13 - (back % 14)];
    days.push({ date: new Date(d).toISOString().slice(0, 10), buyMg: String(b * 1000), sellMg: String(s * 1000) });
  }
  return { volume: { period: { from, to }, days } };
}
const BOARD_GROWTH = [
  4200, 4235, 4268, 4290, 4304, 4352, 4395, 4432, 4470, 4508, 4540, 4552, 4615, 4712,
];
function staffGrowth(from, to) {
  const days = [];
  for (
    let d = Date.parse(`${from}T00:00:00Z`);
    d <= Date.parse(`${to}T00:00:00Z`);
    d += 86_400_000
  ) {
    const back = Math.round((Date.parse(`${to}T00:00:00Z`) - d) / 86_400_000);
    days.push({
      date: new Date(d).toISOString().slice(0, 10),
      total: BOARD_GROWTH[13 - (back % 14)],
    });
  }
  return { customerGrowth: { period: { from, to }, days } };
}
const staffRejections = (from, to) => ({
  rejections: {
    period: { from, to },
    rows: [
      { reason: 'PRICE_MOVE', buy: 9, sell: 4 },
      { reason: 'CAPACITY_OR_LIQUIDITY', buy: 2, sell: 3 },
      { reason: 'ACCOUNT_RESTRICTION', buy: 2, sell: 1 },
      { reason: 'SUSPECTED_FRAUD', buy: 1, sell: 0 },
      { reason: 'OTHER', buy: 0, sell: 0 },
      { reason: 'EXPIRED', buy: 1, sell: 1 },
    ],
    ordersPlaced: 1150,
  },
});
const staffTop = (from, to) => ({
  topCustomers: {
    period: { from, to },
    customers: [
      { customerId: id(501), name: 'رضا حسینی', level: 'L3', volumeIrr: '98400000000', trades: 27 },
      { customerId: id(502), name: 'علی رضایی', level: 'L3', volumeIrr: '71200000000', trades: 62 },
      {
        customerId: id(503),
        name: 'امیر صادقی',
        level: 'L3',
        volumeIrr: '39800000000',
        trades: 41,
      },
      {
        customerId: id(504),
        name: 'مریم کریمی',
        level: 'L2',
        volumeIrr: '22100000000',
        trades: 14,
      },
    ],
  },
});
const reportRun = (n, kind, from, to, at) => ({
  id: id(900 + n),
  kind,
  period: { from, to },
  trigger: 'SCHEDULE',
  requestedByName: null,
  rowCount: 120,
  sizeBytes: 18000,
  sha256: 'a'.repeat(64),
  createdAt: at,
});
const staffReady = {
  ready: [
    {
      kind: 'DAILY_TRADES',
      latest: reportRun(1, 'DAILY_TRADES', '2026-11-14', '2026-11-14', '2026-11-14T20:00:00.000Z'),
    },
    { kind: 'FEES', latest: null },
    { kind: 'INVENTORY_COVERAGE', latest: null },
    { kind: 'DEPOSITS_WITHDRAWALS', latest: null },
    { kind: 'STAFF_ACTIVITY', latest: null },
  ],
};
// AdminOrders board rows (19:22–19:57, 24 Aban 1405)
const boardOrder = (n, name, mobile, side, instrument, quantity, priceToman, totalToman, decider, hm, state, autoApproved) => ({
  id: id(480 + n), humanCode: String(48200 + n), customerId: id(500 + n), customerName: name, kycLevel: 'L2', instrument, side, state,
  quantity, priceToman, referenceMidToman: '24717000', feePpm: '5000', notionalIrr: '0', feeIrr: '0', totalIrr: `${totalToman}0`,
  reviewDeadline: staffAt(hm), claimedBy: null, claimedByName: null, claimedAt: null, decidedBy: decider ? id(98) : null,
  rejectReasonCode: state === 'REJECTED' ? 'PRICE_MOVE' : null, riskFlags: {}, autoApproved, adverseMovePpm: null, withinTolerance: null,
  version: 1, createdAt: staffAt(hm), decidedByName: decider, decidedAt: decider || autoApproved ? staffAt(hm) : null, journalId: null,
  customerTrades: 12, customerSince: '2026-03-01T08:00:00.000Z', customerMobileMasked: `+98${mobile.slice(1, 4)}***${mobile.slice(-4)}`,
});
const staffOrders = [
  boardOrder(18, 'نرگس جعفری', '09124510', 'BUY', 'GOLD_750', '2100', '24841000', '52426930', null, '19:57', 'COMPLETED', true),
  boardOrder(17, 'امیر صادقی', '09132287', 'SELL', 'GOLD_750', '8000', '24593000', '195760280', staffNames.nima, '19:55', 'COMPLETED', false),
  boardOrder(16, 'فاطمه نوری', '09359041', 'BUY', 'EMAMI_COIN', '1', '254600000', '255873000', null, '19:51', 'COMPLETED', true),
  boardOrder(15, 'محمد کاظمی', '09126632', 'BUY', 'GOLD_750', '22000', '24841000', '549234510', staffNames.elham, '19:48', 'REJECTED', false),
  boardOrder(14, 'حسین احمدی', '09191875', 'SELL', 'GOLD_750', '3000', '24593000', '73410105', null, '19:44', 'COMPLETED', true),
  boardOrder(13, 'زهرا موسوی', '09137709', 'BUY', 'GOLD_750', '18000', '24841000', '449373690', null, '19:40', 'EXPIRED', false),
  boardOrder(12, 'سارا محمدی', '09126789', 'BUY', 'GOLD_750', '5000', '24841000', '124826025', null, '19:36', 'COMPLETED', true),
  boardOrder(11, 'علی رضایی', '09385512', 'SELL', 'EMAMI_COIN', '2', '252100000', '501679000', staffNames.nima, '19:31', 'COMPLETED', false),
  boardOrder(10, 'مریم کریمی', '09103096', 'BUY', 'GOLD_750', '1250', '24841000', '31206506', null, '19:28', 'COMPLETED', true),
  boardOrder(9, 'رضا حسینی', '09134421', 'SELL', 'GOLD_750', '12000', '24593000', '293640420', null, '19:22', 'MANUAL_REVIEW', false),
];
// AdminOrderDetail board: order 48217, a desk-approved 8.000 g sell (journal 204418)
const atSec = (hm, sec) => new Date(Date.parse(staffAt(hm)) + sec * 1000).toISOString();
const ev = (kind, at, data = {}, actorName = null) => ({ kind, actorType: actorName ? 'staff' : 'system', actorName, data, createdAt: at });
const staffOrderDetail = {
  order: {
    ...staffOrders[1], notionalIrr: '1967440000', feeIrr: '9837200', totalIrr: '1957602800', kycLevel: 'L3', customerSince: '2026-03-25T08:00:00.000Z',
    createdAt: atSec('19:54', 11), reviewDeadline: atSec('19:56', 11), decidedAt: atSec('19:54', 52), journalId: id(418),
  },
  rejectNote: null,
  quote: { id: id(419), humanCode: 'Q-88213', inputMode: 'QUANTITY', createdAt: atSec('19:54', 2), expiresAt: atSec('19:54', 32) },
  timeline: [
    ev('quote_locked', atSec('19:54', 2), { quoteCode: 'Q-88213' }),
    ev('reserved', atSec('19:54', 11), { unit: 'XAU750_MG', amount: '8000' }),
    ev('queued', atSec('19:54', 11), { riskFlags: { OVER_AUTO_CAP: true } }),
    ev('claim', atSec('19:54', 26), {}, staffNames.nima),
    ev('approve', atSec('19:54', 52), { adverseMovePpm: '800', tolerancePpm: '5500', outOfTolerance: false }, staffNames.nima),
    ev('complete', atSec('19:54', 52), { journalId: id(418) }, staffNames.nima),
  ],
  journals: [
    { id: id(418), humanNumber: '204418', type: 'ORDER_SELL_COMPLETED', createdAt: atSec('19:54', 52), lines: [
      { ownerType: 'customer', accountKind: 'reserved_order', unit: 'XAU750_MG', side: 'debit', amount: '8000' },
      { ownerType: 'company', accountKind: 'trading_position_xau', unit: 'XAU750_MG', side: 'credit', amount: '8000' },
      { ownerType: 'company', accountKind: 'trading_position_irr', unit: 'IRR', side: 'debit', amount: '1967440000' },
      { ownerType: 'customer', accountKind: 'available', unit: 'IRR', side: 'credit', amount: '1957602800' },
      { ownerType: 'company', accountKind: 'fee_revenue', unit: 'IRR', side: 'credit', amount: '9837200' },
    ] },
  ],
  supervisoryEnabled: false,
  idempotencyKey: '7f3a91c2-5b0e-7d41-9a3c-2e8f10b45c21',
  wallet: { irr: '4125502800', goldMg: '14250', coins: '2' },
  approvalChecks: { adverseMovePpm: '800', tolerancePpm: '5500', outOfTolerance: false, capacity: null, freeLiquidityIrr: '21400000000' },
  notes: [{ authorName: staffNames.nima, text: 'مشتری قدیمی؛ فروش در محدوده عادی رفتارش است.', createdAt: atSec('19:55', 0) }],
};
const staffOrderKpis = {
  completedValueIrr: '161240000000', completedBuys: 112, completedSells: 63, buys: 121, sells: 65,
  completedBuyMg: '412350', completedSellMg: '238900', rejected: 3, expired: 1, failed: 0, supervisoryEscalations: 0,
};

// AdminDesk board figures: four orders in review, five recent decisions (deadlines from staffNow)
const inSecs = (s) => new Date(Date.parse(staffNow) + s * 1000).toISOString();
const monthsBack = (m) => new Date(Date.parse(staffNow) - Math.round(m * 30.4375 + 3) * 86_400_000).toISOString();
const deskOrder = (o) => ({
  customerId: id(600 + o.n), kycLevel: 'L2', referenceMidToman: '24717000', feePpm: '5000', claimedBy: null, claimedByName: null, claimedAt: null,
  decidedBy: null, decidedByName: null, decidedAt: null, rejectReasonCode: null, autoApproved: false, version: 1, state: 'PENDING_REVIEW',
  riskFlags: {}, adverseMovePpm: '0', withinTolerance: true, customerTrades: 0, customerSince: monthsBack(1),
  ...o, id: id(600 + o.n), humanCode: String(48200 + o.n),
});
const staffDesk = {
  desk: {
    orders: [
      deskOrder({ n: 19, customerName: 'مریم کریمی', instrument: 'EMAMI_COIN', side: 'BUY', quantity: '2', priceToman: '254600000', notionalIrr: '5092000000', feeIrr: '25460000', totalIrr: '5117460000',
        reviewDeadline: inSecs(21), createdAt: inSecs(-99), state: 'CLAIMED', claimedBy: id(98), claimedByName: staffNames.nima, claimedAt: inSecs(-60), adverseMovePpm: '500', customerTrades: 14, customerSince: monthsBack(6) }),
      deskOrder({ n: 20, customerName: 'علی رضایی', kycLevel: 'L3', instrument: 'GOLD_750', side: 'SELL', quantity: '40000', priceToman: '24593000', notionalIrr: '9837200000', feeIrr: '49186000', totalIrr: '9788014000',
        reviewDeadline: inSecs(58), createdAt: inSecs(-62), riskFlags: { OVER_AUTO_CAP: true }, adverseMovePpm: '3100', customerTrades: 62, customerSince: monthsBack(14) }),
      deskOrder({ n: 21, customerName: 'سارا محمدی', instrument: 'GOLD_750', side: 'BUY', quantity: '12500', priceToman: '24841000', notionalIrr: '3105125000', feeIrr: '15525620', totalIrr: '3120650620',
        reviewDeadline: inSecs(102), createdAt: inSecs(-18), riskFlags: { OVER_AUTO_CAP: true }, adverseMovePpm: '1200', customerTrades: 23, customerSince: monthsBack(8) }),
      deskOrder({ n: 22, customerName: 'رضا حسینی', kycLevel: 'L3', instrument: 'GOLD_750', side: 'BUY', quantity: '65000', priceToman: '24841000', notionalIrr: '16146650000', feeIrr: '80733250', totalIrr: '16227383250',
        reviewDeadline: inSecs(115), createdAt: inSecs(-5), riskFlags: { OVER_AUTO_CAP: true }, adverseMovePpm: '6200', withinTolerance: false, customerTrades: 9, customerSince: monthsBack(3) }),
    ],
    recent: [
      deskOrder({ n: 18, customerName: 'نرگس جعفری', instrument: 'GOLD_750', side: 'BUY', quantity: '2100', priceToman: '24841000', notionalIrr: '0', feeIrr: '0', totalIrr: '0', state: 'COMPLETED', autoApproved: true,
        reviewDeadline: staffAt('19:59'), createdAt: staffAt('19:57'), decidedAt: staffAt('19:57') }),
      deskOrder({ n: 17, customerName: 'امیر صادقی', instrument: 'GOLD_750', side: 'SELL', quantity: '8000', priceToman: '24593000', notionalIrr: '0', feeIrr: '0', totalIrr: '0', state: 'COMPLETED',
        reviewDeadline: staffAt('19:57'), createdAt: new Date(Date.parse(staffAt('19:55')) - 41_000).toISOString(), decidedAt: staffAt('19:55'), decidedBy: id(98), decidedByName: staffNames.nima }),
      deskOrder({ n: 16, customerName: 'فاطمه نوری', instrument: 'EMAMI_COIN', side: 'BUY', quantity: '1', priceToman: '254600000', notionalIrr: '0', feeIrr: '0', totalIrr: '0', state: 'COMPLETED', autoApproved: true,
        reviewDeadline: staffAt('19:53'), createdAt: staffAt('19:51'), decidedAt: staffAt('19:51') }),
      deskOrder({ n: 15, customerName: 'محمد کاظمی', instrument: 'GOLD_750', side: 'BUY', quantity: '22000', priceToman: '24841000', notionalIrr: '0', feeIrr: '0', totalIrr: '0', state: 'REJECTED', rejectReasonCode: 'PRICE_MOVE',
        reviewDeadline: staffAt('19:50'), createdAt: new Date(Date.parse(staffAt('19:48')) - 64_000).toISOString(), decidedAt: staffAt('19:48'), decidedBy: staffMe, decidedByName: staffNames.elham }),
      deskOrder({ n: 13, customerName: 'زهرا موسوی', instrument: 'GOLD_750', side: 'BUY', quantity: '18000', priceToman: '24841000', notionalIrr: '0', feeIrr: '0', totalIrr: '0', state: 'EXPIRED',
        reviewDeadline: staffAt('19:40'), createdAt: staffAt('19:38'), decidedAt: staffAt('19:40') }),
    ],
    strip: {
      capacity: [
        { instrument: 'GOLD_750', unit: 'XAU750_MG', vault: '200000', customerLiabilities: '65295', openBuyOrders: '0', capacity: '134705' },
        { instrument: 'EMAMI_COIN', unit: 'EMAMI_PC', vault: '20', customerLiabilities: '7', openBuyOrders: '0', capacity: '13' },
      ],
      freeLiquidityIrr: '21400000000',
      customerFundsExcessIrr: '0',
      liquidityFloorIrr: '10000000000',
      priceTolerancePpm: '5500',
      autoApprovalCapMg: '5000',
      autoApprovalCapCoins: '1',
      reviewWindowSeconds: 120,
      exposureBreached: false,
      goldMid: { midToman: '24717000', source: 'PRIMARY', publishedAt: inSecs(-3) },
      goldOpen: { open: '37205', band: '20000', inBand: false },
      supervisoryEnabled: false,
    },
    now: staffNow,
  },
};

// AdminDeposits board: seven receipts waiting, 1,284 million Toman
const boardDeposit = (n, name, card, toman, hm, state, cardCheck, statementCheck, level = 'L2') => ({
  id: id(700 + n), amountIrr: `${toman}0`, amountToman: toman, state, trackingNumber: `${11465585 - n * 37}`, bankCode: '012',
  paidAt: staffAt(hm), sourceCardMasked: `6104-33**-****-${card}`, cardCheck, statementCheck, rejectReason: null, refundToMasked: null,
  createdAt: staffAt(hm), decidedAt: null, ref: `D-77${String(215 - n).padStart(3, '0')}`, customerId: id(800 + n), customerName: name,
  customerLevel: level, customerMobileMasked: '+98912***4510', firstApprovedBy: state === 'FIRST_APPROVED' ? staffMe : null,
  firstApprovedByName: state === 'FIRST_APPROVED' ? staffNames.nima : null, approvedBy: null, approvedByName: null, rejectNote: null,
  receivingAccount: { bankNameFa: 'بانک ملت', ibanMasked: 'IR06-****-****-7720' }, hasReceipt: true,
  statementRow: statementCheck === 'MATCHED'
    ? { occurredAt: staffAt(hm), amountIrr: `${toman}0`, trackingNumber: `${11465585 - n * 37}`, payerMasked: `6104-33**-****-${card}`, source: 'FILE', confirmedByFile: false }
    : null,
  bankLineBy: null, bankLineByName: null, possibleDuplicate: false,
});
/** The same receipt after someone confirmed it by hand in the bank's website. */
const handChecked = (d, by, byName, possibleDuplicate = false) => ({
  ...d, bankLineBy: by, bankLineByName: byName, possibleDuplicate, statementRow: { ...d.statementRow, source: 'MANUAL', payerMasked: null },
});
const staffDeposits = {
  deposits: [
    boardDeposit(0, 'سارا محمدی', '4218', '150000000', '19:41', 'AWAITING_STATEMENT', 'PASS', 'MATCHED'),
    boardDeposit(1, 'رضا حسینی', '9003', '80000000', '19:32', 'AWAITING_STATEMENT', 'PASS', 'PENDING'),
    boardDeposit(2, 'امیر صادقی', '2287', '20000000', '19:10', 'AWAITING_STATEMENT', 'PASS', 'AMOUNT_MISMATCH'),
    boardDeposit(3, 'علی رضایی', '6140', '500000000', '18:55', 'FIRST_APPROVED', 'PASS', 'MATCHED', 'L3'),
    handChecked(boardDeposit(4, 'مریم کریمی', '7502', '250000000', '18:20', 'AWAITING_STATEMENT', 'PASS', 'MATCHED'), staffMe, 'الهام رستمی'),
    handChecked(boardDeposit(5, 'نرگس جعفری', '3319', '239000000', '17:48', 'AWAITING_STATEMENT', 'PASS', 'MATCHED'), id(690), staffNames.nima, true),
    boardDeposit(6, 'زهرا موسوی', '8861', '45000000', '17:02', 'UNDER_REVIEW', 'UNKNOWN', 'PENDING'),
  ],
  counts: { pending: 7, approved: 412, rejected: 18 },
  kpis: {
    pendingCount: 7, pendingIrr: '12840000000', approvedTodayCount: 34, approvedTodayIrr: '49100000000',
    rejectedTodayCount: 2, topRejectReasonToday: 'CARD_OWNER_MISMATCH', avgReviewSeconds: 360,
  },
  singleApproverCapToman: '300000000',
  receivingAccounts: [{ id: id(680), bankNameFa: 'بانک ملت', ibanMasked: 'IR06-****-****-7720' }],
};
// Bank file and hand check (P6-53, P6-54): any file answers with this table
const bankFileRows = [
  ['گزارش گردش حساب', '', '', '', '', '', ''],
  ['ردیف', 'تاریخ', 'ساعت', 'شماره پیگیری', 'بدهکار', 'بستانکار', 'کارت مبدا'],
  ['1', '1405/09/01', '19:32:10', '11465548', '0', '800,000,000', '6104337788999003'],
  ['2', '1405/09/01', '19:40:02', '88120011', '0', '45,000,000', ''],
  ['3', '1405/09/01', '19:55:41', '88120012', '12,000,000', '0', ''],
];
const bankFilePreview = (given) => {
  const mapping = given ?? { firstRow: 2, dateColumn: 1, timeColumn: 2, trackingColumn: 3, amountColumn: 5, directionColumn: null, payerColumn: 6, currency: 'IRR' };
  const times = mapping.currency === 'TOMAN' ? '0' : '';
  return {
    format: 'XLSX', rowCount: 5, columnCount: 7, rows: bankFileRows, mapping, mappingSource: given ? 'GIVEN' : 'SUGGESTED',
    result: mapping.amountColumn !== 5
      ? { ok: false, row: 3, problem: 'AMOUNT', text: bankFileRows[2][mapping.amountColumn] }
      : {
          ok: true, credits: 2, totalIrr: `845000000${times}`, skipped: { debits: 1, noTracking: 0, other: 0 },
          sample: [
            { row: 3, occurredAt: staffAt('19:32'), trackingNumber: '11465548', amountIrr: `800000000${times}`, payerMasked: '6104-33**-****-9003' },
            { row: 4, occurredAt: staffAt('19:40'), trackingNumber: '88120011', amountIrr: `45000000${times}`, payerMasked: null },
          ],
        },
  };
};
const bankFileResult = {
  importId: id(681), credits: 2, inserted: 1, alreadyKnown: 0, confirmedManual: 0, skipped: { debits: 1, noTracking: 0, other: 0 }, receiptsFound: 1,
  conflicts: [{ trackingNumber: '88120011', fileIrr: '45000000', recordedIrr: '450000000', manual: true }],
};
const bankLines = {
  lines: [
    { id: id(682), occurredAt: staffAt('19:33'), trackingNumber: '11465549', amountIrr: '800000000', payerMasked: '6104-33**-****-9003', source: 'FILE', sameAmount: true },
  ],
};

// AdminWithdrawals board: four requests waiting, 682 million Toman
const staffBoardWithdrawal = (n, name, iban, toman, hm, state, needsSecondApproval = false, holdReason = null) => ({
  id: id(900 + n), amountIrr: `${toman}0`, amountToman: toman, state, ibanMasked: `IR06-****-****-${iban}`, ibanBankCode: '012',
  holdReason, paidTrackingNumber: null, payoutBatchId: null, createdAt: staffAt(hm), decidedAt: null,
  ref: `W-55${String(21 - n).padStart(2, '0')}`, customerId: id(950 + n), customerName: name, customerMobileMasked: '+98912***4510',
  holderName: name, holdUntil: null, firstApprovedBy: null, firstApprovedByName: null, paidByName: null, returnReason: null, needsSecondApproval,
});
const staffWithdrawals = {
  withdrawals: [
    staffBoardWithdrawal(0, 'حسین احمدی', '4521', '120000000', '18:02', 'READY'),
    staffBoardWithdrawal(1, 'فاطمه نوری', '0917', '42000000', '16:40', 'READY'),
    staffBoardWithdrawal(2, 'علی رضایی', '6140', '480000000', '12:15', 'READY', true),
    staffBoardWithdrawal(3, 'امیر صادقی', '2287', '40000000', '10:30', 'ON_HOLD', false, 'NO_TRADE_MANUAL_REVIEW'),
  ],
  counts: { pending: 4, paid: 1240, returned: 12 },
  kpis: { pendingCount: 4, pendingIrr: '6820000000', onHoldCount: 1, reservedIrr: '6820000000', paidTodayCount: 18, paidTodayIrr: '29400000000' },
  payoutAccount: { bankNameFa: 'بانک ملت', ibanMasked: 'IR06-****-****-7720', balanceIrr: '31000000000' },
  rules: { singleApproverCapToman: '300000000', noTradeRule: 'manual_review', noTradeHoldHours: 24 },
};

// AdminCustomers board rows
const staffCustomerRow = (n, name, mobile, level, walletToman, goldMg, coins, last, extra = {}) => ({
  id: id(1000 + n), name, mobileMasked: `+989${mobile.slice(0, 2)}***${mobile.slice(2)}`, level, status: 'ACTIVE', watched: false,
  walletIrr: walletToman === '0' ? '0' : `${walletToman}0`, goldMg, coins, lastActivityAt: last, createdAt: '2025-06-01T08:00:00.000Z', ...extra,
});
const staffCustomers = {
  customers: [
    staffCustomerRow(1, 'سارا محمدی', '124510', 'L2', '286405800', '6200', '1', staffAt('19:38')),
    staffCustomerRow(2, 'علی رضایی', '132287', 'L3', '1204300000', '52410', '4', staffAt('19:54')),
    staffCustomerRow(3, 'مریم کریمی', '359041', 'L2', '88120000', '11875', '2', staffAt('19:59')),
    staffCustomerRow(4, 'رضا حسینی', '126632', 'L3', '2410000000', '8000', '0', staffAt('19:58'), { watched: true }),
    staffCustomerRow(5, 'زهرا موسوی', '191875', 'L2', '12400000', '3250', '0', staffAt('17:02')),
    staffCustomerRow(6, 'امیر صادقی', '137709', 'L3', '412550280', '14250', '2', staffAt('19:55')),
    staffCustomerRow(7, 'نرگس جعفری', '385512', 'L1', '0', '0', '0', staffAt('17:48')),
    staffCustomerRow(8, 'حسین احمدی', '103096', 'L2', '64000000', '21020', '0', '2026-11-14T18:40:00.000Z'),
    staffCustomerRow(9, 'فاطمه نوری', '134421', 'L2', '5200000', '850', '3', '2026-11-11T09:00:00.000Z'),
    staffCustomerRow(10, 'محمد کاظمی', '129803', 'L2', '0', '0', '0', '2026-11-09T09:00:00.000Z', { status: 'BLOCKED' }),
  ],
  total: 4812, offset: 0, limit: 10,
  counts: { all: 4812, verified: 3960, pending: 846, blocked: 6 },
  kpis: { total: 4812, verified: 3960, activeThisMonth: 1204, signupsToday: 37, signupsTodayL1: 29, blocked: 6, watched: 11 },
};

// AdminKyc board: five requests a person has to look at
const kycTier = (buy, withdraw, maxMg) => ({ maxOrderMg: maxMg, dailyBuyToman: buy, dailyWithdrawalToman: withdraw });
const kycRow = ({ n, name, from, level, at, bank = 'match', bankName = name, docs = [], mobile = '+98912***4510', nid = '127*****49', iban = '4521' }) => ({
  id: id(1400 + n), customerId: id(1500 + n), level, customerLevel: from, state: 'UNDER_REVIEW', checkResult: level === 'L1' ? 'unknown' : 'match', reason: null,
  name, mobileMasked: mobile, nationalIdMasked: nid, createdAt: staffAt(at),
  checks: { mobile: 'match', registry: 'match', bank, inquiredAt: staffAt(at), bankCheckedAt: staffAt(at) },
  bank: { kind: 'IBAN', masked: `IR12-****-****-${iban}`, holderName: bank === 'mismatch' ? null : bankName },
  documents: docs.map((kind) => ({ kind, contentType: kind === 'SELFIE_VIDEO' ? 'video/mp4' : 'image/jpeg', sizeBytes: 412000 })),
});
const staffKyc = {
  requests: [
    { ...kycRow({ n: 1, name: 'نرگس جعفری', from: 'L1', level: 'L2', at: '17:48', mobile: '+98938***5512', nid: '002*****18', iban: '3319' }), checks: { mobile: 'match', registry: 'match', bank: 'match', inquiredAt: staffAt('17:48'), bankCheckedAt: staffAt('17:49') } },
    kycRow({ n: 2, name: 'بهاره سلیمانی', from: 'L2', level: 'L3', at: '16:10', docs: ['NATIONAL_ID_CARD', 'SELFIE_VIDEO'] }),
    kycRow({ n: 3, name: 'کامران یوسفی', from: 'L1', level: 'L2', at: '14:55', bank: 'mismatch' }),
    kycRow({ n: 4, name: 'لیلا فرهادی', from: 'L1', level: 'L2', at: '13:20' }),
    kycRow({ n: 5, name: 'پویا نادری', from: 'L2', level: 'L3', at: '11:42', docs: ['NATIONAL_ID_CARD'] }),
  ],
  kpis: { pending: 5, oldestPendingAt: staffAt('11:42'), approvedTodayAuto: 19, approvedTodayManual: 3, rejectedToday: 3, topRejectReasonToday: 'نام حساب مغایر', avgReviewSeconds: 1080 },
  tiers: { L1: kycTier('200000000', null, '10000'), L2: kycTier('2000000000', '500000000', '50000'), L3: kycTier('10000000000', '2000000000', '200000') },
};

// AdminCustomer board (سارا محمدی)
const staffCustomerDetail = {
  profile: { customerId: id(1001), mobileMasked: '+98912***4510', level: 'L2', firstName: 'سارا', lastName: 'محمدی', nationalIdMasked: '127*****49', status: 'ACTIVE' },
  wallet: {
    irr: { available: '2864058000', reservedWithdrawal: '0', reservedOrder: '0', pendingDeposits: '1500000000' },
    goldMg: { available: '1200', reserved: '5000' },
    coins: { available: '1', reserved: '0' },
  },
  deposits: [],
  withdrawals: [],
  instruments: [
    { id: id(1101), kind: 'IBAN', masked: 'IR06-****-****-4521', bankCode: '012', holderName: 'سارا محمدی', status: 'VERIFIED' },
    { id: id(1102), kind: 'CARD', masked: '6104-33**-****-4218', bankCode: '012', holderName: 'سارا محمدی', status: 'VERIFIED' },
  ],
  kyc: {
    level: 'L2',
    tiers: {
      L1: { maxOrderMg: '10000', dailyBuyToman: '200000000', dailyWithdrawalToman: null },
      L2: { maxOrderMg: '50000', dailyBuyToman: '2000000000', dailyWithdrawalToman: '500000000' },
      L3: { maxOrderMg: '200000', dailyBuyToman: '10000000000', dailyWithdrawalToman: '2000000000' },
    },
    requests: [],
  },
  memberSince: '2025-10-05T08:00:00.000Z',
  watched: false,
  transactions: [],
  limitsUsedToday: { buyIrr: '3120650630', sellIrr: '0', withdrawalIrr: '0' },
  security: { lastLoginAt: staffAt('19:38'), lastLoginDevice: 'android', activeSessions: 2, passcodeEnabled: true },
  activity: [
    { kind: 'order', at: staffAt('19:59'), id: id(1201), humanCode: '۴۸۲۲۱', side: 'BUY', instrument: 'GOLD_750', quantity: '12500', state: 'AWAITING_DESK', autoApproved: false },
    { kind: 'deposit', at: staffAt('19:41'), id: id(1202), amountIrr: '1500000000', state: 'AWAITING_STATEMENT' },
    { kind: 'login', at: staffAt('19:38'), id: id(1203), device: 'android' },
    { kind: 'order', at: staffAt('19:36'), id: id(1204), humanCode: '۴۸۲۱۲', side: 'BUY', instrument: 'GOLD_750', quantity: '5000', state: 'COMPLETED', autoApproved: true },
  ],
  notes: [
    { id: id(1301), text: 'تماس گرفت؛ رسید را دوباره می‌فرستد', authorName: staffNames.elham, createdAt: staffAt('19:45') },
    { id: id(1302), text: 'مشتری قدیمی؛ خرید ماهانه', authorName: staffNames.elham, createdAt: '2026-11-10T09:00:00.000Z' },
  ],
  orderCount: 23,
};

// AdminTreasury board figures
const shima = 'شیما زارعی';
const yesterdayAt = (hm) => new Date(Date.parse(staffAt(hm)) - 86_400_000).toISOString();
const piece = (n, code, kind, status, w, purity, eq, extra = {}) => ({
  id: id(1400 + n),
  code,
  kind,
  status,
  scaleWeightMg: w,
  purityPpt: purity,
  eq750Mg: eq,
  coinCount: null,
  assayCode: null,
  lab: null,
  sealNumber: null,
  location: '—',
  reservedForDeliveryId: null,
  sourceName: null,
  backing: status === 'FREE' || status === 'RESERVED_DELIVERY',
  version: 1,
  createdAt: staffAt('11:05'),
  ...extra,
});
const staffPieces = [
  piece(1, 'P-0412', 'MELTED', 'FREE', '112340', '740', '110842', {
    assayCode: '88120',
    lab: 'آزمایشگاه الف',
    location: 'قفسه ۲',
  }),
  piece(2, 'P-0411', 'MELTED', 'FREE', '98115', '745', '97461', {
    assayCode: '88097',
    lab: 'آزمایشگاه الف',
    location: 'قفسه ۲',
  }),
  piece(3, 'P-0410', 'MELTED', 'FREE', '150002', '750', '150002', {
    assayCode: '87955',
    lab: 'آزمایشگاه ب',
    location: 'قفسه ۱',
  }),
  piece(4, 'B-0031', 'DELIVERY_BAR', 'RESERVED_DELIVERY', '2500', '750', '2500', {
    assayCode: '31044',
    location: 'کشوی تحویل',
    reservedForDeliveryId: id(1490),
  }),
  piece(5, 'B-0030', 'DELIVERY_BAR', 'RESERVED_DELIVERY', '2500', '750', '2500', {
    assayCode: '31043',
    location: 'کشوی تحویل',
    reservedForDeliveryId: id(1490),
  }),
  piece(6, 'B-0027', 'DELIVERY_BAR', 'FREE', '5000', '750', '5000', {
    assayCode: '29880',
    location: 'کشوی تحویل',
  }),
  piece(7, 'P-0409', 'MELTED', 'FREE', '61480', '738', '60496', {
    assayCode: '87901',
    lab: 'آزمایشگاه الف',
    location: 'قفسه ۱',
  }),
  piece(8, 'H-1031', 'HEDGE_IN_TRANSIT', 'IN_TRANSIT', '25000', '750', '25000', {
    sourceName: 'کارگاه آبشده نیکان',
  }),
  piece(9, 'C-0001', 'COIN_BATCH', 'FREE', null, null, null, {
    coinCount: '64',
    sealNumber: '5510',
    location: 'صندوق سکه',
  }),
];
const pieceCounts = { ALL: 33, MELTED: 26, DELIVERY_BAR: 5, COIN_BATCH: 1, IN_TRANSIT: 1 };
function staffPieceList(q) {
  const filter = q.get('filter') ?? 'ALL';
  const search = (q.get('q') ?? '').toUpperCase();
  const limit = Number(q.get('limit') ?? '50');
  let pieces = staffPieces;
  if (filter === 'IN_TRANSIT') pieces = pieces.filter((p) => p.status === 'IN_TRANSIT');
  else if (filter !== 'ALL')
    pieces = pieces.filter((p) => p.kind === filter && p.status !== 'IN_TRANSIT');
  if (search)
    pieces = pieces.filter(
      (p) =>
        p.code.includes(search) ||
        (p.assayCode ?? '').includes(search) ||
        (p.sealNumber ?? '').includes(search),
    );
  const total = search ? pieces.length : (pieceCounts[filter] ?? pieces.length);
  return {
    pieces: pieces.slice(0, limit),
    total,
    offset: Number(q.get('offset') ?? '0'),
    limit,
    counts: pieceCounts,
  };
}
const safeSession = (n, purpose, at, confirmer, note) => ({
  id: id(1450 + n),
  purpose,
  state: 'CLOSED',
  openerId: id(1460),
  openerName: shima,
  confirmerId: id(1461),
  confirmerName: confirmer,
  requestedAt: at,
  openedAt: at,
  closedAt: at,
  note,
  version: 3,
});
const treasuryUnit = (vault, backingPieces, liabilities, capacity, coveragePpm) => ({
  vault,
  pieceBacked: vault,
  backingPieces,
  ledgerVault: vault,
  source: 'PIECES',
  customerLiabilities: liabilities,
  openBuyOrders: '0',
  capacity,
  coveragePpm,
});
const staffTreasury = {
  treasury: {
    gold: treasuryUnit('1248420', 32, '1086215', '134705', '1149330'),
    coins: treasuryUnit('64', 1, '51', '13', '1254901'),
    goldHolders: 412,
    countDiffOpen: false,
    openItems: [],
    activeCount: null,
    lastCount: {
      id: id(1470),
      scheduledFor: yesterdayAt('21:00'),
      state: 'COMPLETED',
      starterId: id(1460),
      starterName: shima,
      confirmerId: id(1462),
      confirmerName: staffNames.kaveh,
      startedAt: yesterdayAt('20:41'),
      completedAt: yesterdayAt('21:04'),
      goldMgCounted: '1248420',
      coinsCounted: '64',
      goldMgSystem: '1248420',
      coinsSystem: '64',
      goldMgLedger: '1248420',
      coinsLedger: '64',
      goldDiffMg: '0',
      coinDiff: '0',
      note: null,
      version: 2,
    },
    safe: {
      active: [],
      recent: [
        safeSession(
          1,
          'OUTBOUND',
          staffAt('19:20'),
          staffNames.nima,
          'برداشت ۲ شمش ۲٫۵ گرم برای تحویل ۷۷۱۲',
        ),
        safeSession(
          2,
          'INTAKE',
          staffAt('11:05'),
          staffNames.kaveh,
          'ورود قطعه P-۰۴۱۲ (۱۱۲٫۳۴۰ گرم)',
        ),
        safeSession(3, 'COUNT', yesterdayAt('21:04'), staffNames.kaveh, null),
      ],
    },
    deliveryBars: [
      { sizeMg: '1000', free: 3, reserved: 0 },
      { sizeMg: '2500', free: 0, reserved: 2 },
      { sizeMg: '5000', free: 1, reserved: 0 },
      { sizeMg: '10000', free: 0, reserved: 0 },
    ],
    now: staffAt('19:59'),
  },
};

// AdminHedge / AdminCounterparties board figures
const cpId = {
  nikan: id(1501),
  amin: id(1502),
  central: id(1503),
  parse: id(1504),
  arya: id(1505),
};
const counterparty = (
  key,
  name,
  type,
  unit,
  mode,
  days,
  minLot,
  maxLot,
  limitIrr,
  usedPpm,
  score,
  extra = {},
) => {
  const used = (BigInt(limitIrr) * BigInt(usedPpm)) / 1_000_000n;
  return {
    id: cpId[key],
    name,
    type,
    unit,
    settlementTerms: { mode, settlementDays: days, feePpm: 0 },
    minLot,
    maxLot,
    creditLimitIrr: limitIrr,
    creditUsedIrr: used.toString(),
    creditHeadroomIrr: (BigInt(limitIrr) - used).toString(),
    creditUsedPpm: String(usedPpm),
    weightToleranceMgPer100g: '50',
    status: 'ACTIVE',
    statusReason: null,
    score,
    metrics: { fillRatePpm: 980000, avgDelayHours: 10, assayDiffRatePpm: 12000, trades: 41 },
    pendingApprovals: [],
    version: 3,
    createdAt: '2025-09-28T08:00:00.000Z',
    ...extra,
  };
};
const staffCounterparties = [
  counterparty(
    'nikan',
    'کارگاه آبشده نیکان',
    'MELT_ASSAY',
    'XAU750_MG',
    'PREPAY',
    1,
    '5000',
    '200000',
    '15000000000',
    410000,
    84,
  ),
  counterparty(
    'amin',
    'زرگری امین',
    'WHOLESALE',
    'XAU750_MG',
    'DVP',
    0,
    '1000',
    '50000',
    '10000000000',
    160000,
    96,
  ),
  counterparty(
    'central',
    'طلای بازار مرکزی',
    'WHOLESALE',
    'XAU750_MG',
    'PAY_AFTER_DELIVERY',
    1,
    '5000',
    '100000',
    '20000000000',
    400000,
    91,
  ),
  counterparty(
    'parse',
    'صرافی طلای پارسه',
    'COIN',
    'EMAMI_PC',
    'DVP',
    0,
    '1',
    '20',
    '8000000000',
    0,
    88,
  ),
  counterparty(
    'arya',
    'ریخته‌گری آریا',
    'MELT_ASSAY',
    'XAU750_MG',
    'PREPAY',
    3,
    '20000',
    '500000',
    '10000000000',
    920000,
    62,
    { status: 'LIMITED', statusReason: 'تأخیر تحویل' },
  ),
];
const exposureUnit = (vault, receivable, payable, liabilities, target, band, inBand) => {
  const hardNet = BigInt(vault) - BigInt(payable) - BigInt(liabilities);
  const economicNet = hardNet + BigInt(receivable);
  return {
    vault,
    receivable,
    payable,
    customerLiabilities: liabilities,
    hardNet: hardNet.toString(),
    economicNet: economicNet.toString(),
    target,
    band,
    open: (economicNet - BigInt(target)).toString(),
    inBand,
  };
};
const staffHedging = {
  hedging: {
    gold: exposureUnit('1248420', '25000', '0', '1086215', '150000', '20000', false),
    coins: exposureUnit('64', '0', '0', '51', '10', '5', true),
    policy: {
      backToBackAboveMg: '50000',
      targetMg: '150000',
      bandMg: '20000',
      maxLongMg: '60000',
      maxShortMg: '60000',
      maxExposureToman: '1500000000',
      maxOpenHours: 4,
    },
    openTrades: 2,
    book: {
      openLongMg: '37200',
      openShortMg: '0',
      openExposureToman: '920000000',
      oldestOpenAt: staffAt('18:47'),
    },
    breached: false,
    breachReasons: [],
    now: staffAt('19:59'),
  },
};
const proposalLine = (
  rank,
  key,
  name,
  type,
  score,
  price,
  avail,
  days,
  headroomIrr,
  share,
  shareTotalIrr,
) => ({
  rank,
  counterpartyId: cpId[key],
  name,
  type,
  score,
  priceToman: price,
  feePpm: '0',
  effectivePriceToman: price,
  availableQty: avail,
  settlementDays: days,
  creditHeadroomIrr: headroomIrr,
  eligible: true,
  ineligibleReason: null,
  suggestedQty: share,
  suggestedTotalIrr: shareTotalIrr,
});
const staffProposal = {
  proposal: {
    instrument: 'GOLD_750',
    side: 'SELL',
    quantity: '20000',
    policy: 'NET',
    backToBackAboveMg: '50000',
    lines: [
      proposalLine(
        1,
        'amin',
        'زرگری امین',
        'WHOLESALE',
        96,
        '24668000',
        '12000',
        0,
        '8400000000',
        '12000',
        '2960160000',
      ),
      proposalLine(
        2,
        'central',
        'طلای بازار مرکزی',
        'WHOLESALE',
        91,
        '24655000',
        '30000',
        1,
        '12000000000',
        '8000',
        '1972400000',
      ),
      proposalLine(
        3,
        'nikan',
        'کارگاه آبشده نیکان',
        'MELT_ASSAY',
        84,
        '24630000',
        '50000',
        1,
        '6000000000',
        '0',
        '0',
      ),
    ],
    suggestedQty: '20000',
    unfilledQty: '0',
    suggestedTotalIrr: '4932560000',
    averageEffectivePriceToman: '24662800',
  },
};
const hedgeTrade = (n, code, key, name, side, unit, qty, price, cash, gold, state, extra = {}) => ({
  id: id(1520 + n),
  humanCode: code,
  counterpartyId: cpId[key],
  counterpartyName: name,
  side,
  instrument: unit === 'EMAMI_PC' ? 'EMAMI_COIN' : 'GOLD_750',
  unit,
  quantity: qty,
  priceToman: price,
  feePpm: '0',
  notionalIrr: '0',
  feeIrr: '0',
  totalIrr: '0',
  purposeCode: 'BAND_REBALANCE',
  state,
  settlementDueAt: staffAt('23:59'),
  note: null,
  createdBy: staffMe,
  createdAt: staffAt('18:47'),
  version: 2,
  cashLeg: {
    id: id(1540 + n),
    direction: side === 'BUY' ? 'PAY' : 'RECEIVE',
    state: cash,
    amountIrr: '0',
    settledAt: null,
    journalId: null,
    trackingNumber: null,
  },
  goldLeg: {
    id: id(1560 + n),
    direction: side === 'BUY' ? 'RECEIVE' : 'DELIVER',
    state: gold,
    expectedQty: qty,
    actualQty: null,
    discrepancyQty: null,
    toleranceQty: null,
    pieceIds: [],
    deliveredAt: null,
    ...extra,
  },
  allocations: [],
  allocatedQty: '0',
});
const staffHedgeTrades = {
  trades: [
    hedgeTrade(
      1,
      'H-1031',
      'nikan',
      'کارگاه آبشده نیکان',
      'BUY',
      'XAU750_MG',
      '25000',
      '24640000',
      'PAID',
      'PENDING_DELIVERY',
      'OPEN',
    ),
    hedgeTrade(
      2,
      'H-1030',
      'amin',
      'زرگری امین',
      'SELL',
      'XAU750_MG',
      '15000',
      '24671000',
      'RECEIVED',
      'DELIVERED',
      'SETTLED',
    ),
    hedgeTrade(
      3,
      'H-1029',
      'central',
      'طلای بازار مرکزی',
      'BUY',
      'XAU750_MG',
      '40000',
      '24602000',
      'PAID',
      'DISCREPANCY',
      'DISCREPANCY',
      { discrepancyQty: '-120' },
    ),
    hedgeTrade(
      4,
      'H-1028',
      'amin',
      'زرگری امین',
      'BUY',
      'EMAMI_PC',
      '3',
      '251900000',
      'PAID',
      'DELIVERED',
      'SETTLED',
    ),
  ],
  total: 4,
};

// AdminReconcile board figures (business day 23 Aban = 2026-11-14)
const recDay = (date, state, open, resolved, closedBy) => ({
  businessDate: date,
  cutoffFrom: `${date}T00:00:00.000Z`,
  cutoffTo: `${date}T20:30:00.000Z`,
  state,
  reconciledAt: null,
  openCases: Object.values(open).reduce((a, b) => a + b, 0),
  closeApprovalRequestId: null,
  closedBy: closedBy ? staffMe : null,
  closedByName: closedBy ?? null,
  closedAt: null,
  openBySource: { bank: 0, vault: 0, counterparties: 0, ledger: 0, ...open },
  resolvedBySource: { bank: 0, vault: 0, counterparties: 0, ledger: 0, ...resolved },
});
const recDays = {
  days: [
    recDay('2026-11-14', 'OPEN', { bank: 1, counterparties: 1 }, {}, null),
    recDay('2026-11-13', 'CLOSED', {}, {}, staffNames.kaveh),
    recDay('2026-11-12', 'CLOSED', {}, { counterparties: 1 }, staffNames.kaveh),
    recDay('2026-11-11', 'CLOSED', {}, {}, staffNames.elham),
  ],
};
const recCase = (n, kind, unit, amount, subject, note) => ({
  id: id(1600 + n),
  businessDate: '2026-11-14',
  kind,
  refKey: id(1620 + n),
  unit,
  amount,
  state: 'OPEN',
  resolution: null,
  openedRunId: id(1640),
  resolvedRunId: null,
  resolvedAt: null,
  createdAt: '2026-11-14T21:00:00.000Z',
  resolvedBy: null,
  resolvedRef: null,
  carriedUntil: null,
  note,
  overdue: false,
  subject: {
    trackingNumber: null,
    iban: null,
    journalType: null,
    counterpartyName: null,
    ...subject,
  },
});
const recDetail = {
  day: recDays.days[0],
  snapshot: {
    customerFundsBankIrr: '184206500000',
    operatingBankIrr: '52000000000',
    customerLiabilitiesIrr: '184206500000',
    segregationGapIrr: '0',
  },
  cases: [
    recCase(
      1,
      'COUNTERPARTY_DIFF',
      'XAU750_MG',
      '-120',
      { counterpartyName: 'طلای بازار مرکزی' },
      'عیار ۷۴۸ به‌جای ۷۵۰ پس از عیارسنجی دوباره',
    ),
    recCase(
      2,
      'BANK_UNMATCHED_JOURNAL',
      'IRR',
      '800000000',
      { journalType: 'DEPOSIT' },
      'واریز پایا؛ سیکل بعدی ۱۰:۴۵ فردا',
    ),
    recCase(3, 'BANK_STATEMENT_MISSING', 'IRR', '0', { iban: 'IR760120000000000000000001' }, null),
  ],
  runs: [],
  openLedgerFindings: 0,
  openInventoryItems: 0,
  blocking: { openCases: 3, overdueCarried: 0, ledgerFindings: 0, inventoryItems: 0, total: 3 },
  vault: {
    goldLedgerMg: '1248420',
    coinsLedger: '64',
    count: {
      completedAt: '2026-11-14T17:34:00.000Z',
      goldMgCounted: '1248420',
      goldMgLedger: '1248420',
      coinsCounted: '64',
      coinsLedger: '64',
    },
  },
};
const recPositions = {
  counterparties: [
    {
      counterpartyId: cpId.central,
      counterpartyName: 'طلای بازار مرکزی',
      unit: 'XAU750_MG',
      derivedNet: '65000',
      statedNet: '64880',
      revision: 1,
      differenceNet: '-120',
    },
  ],
};
const recSegregation = {
  segregation: {
    customerFundsBankIrr: '184206500000',
    customerLiabilitiesIrr: '184206500000',
    operatingBankIrr: '21400000000',
    accounts: {
      customerFunds: [{ id: id(1650), bankNameFa: 'بانک ملت', iban: 'IR760120000000000000000001' }],
      operating: [],
    },
    transfers: [],
  },
};
// a day without a bank file (P6-63): 1,250,000,000 + 480,000,000 − 95,000,000 Rial is expected
const recBalanceLine = (n, kind, direction, amountIrr, trackingNumber, time, later = false) => ({
  ref: `${kind}:${id(1660 + n)}`,
  kind,
  direction,
  amountIrr,
  trackingNumber,
  at: `2026-11-14T${time}:00.000Z`,
  later,
});
const recBalanceDraft = {
  companyIban: 'IR760120000000000000000001',
  periodFrom: '2026-11-13T20:30:00.000Z',
  periodTo: '2026-11-14T20:30:00.000Z',
  openingBalanceIrr: '1250000000',
  lines: [
    recBalanceLine(1, 'deposit', 'CREDIT', '300000000', '140508231022', '06:52'),
    recBalanceLine(2, 'deposit', 'CREDIT', '180000000', '772140091', '09:15'),
    recBalanceLine(3, 'withdrawal', 'DEBIT', '95000000', 'PAYA-20418', '12:40'),
    recBalanceLine(4, 'withdrawal', 'DEBIT', '40000000', 'PAYA-20431', '21:05', true),
  ],
};
const recStatements = {
  statements: [
    {
      id: id(1651),
      companyIban: 'IR760120000000000000000001',
      lineCount: 312,
      matchedCount: 311,
      createdAt: '2026-11-14T19:40:00.000Z',
    },
  ],
};

// AdminFinance board figures (Aban to date)
const finWac = { realisedToDateIrr: '0', midToman: '24717000', events: 4 };
const staffFinance = {
  finance: {
    period: {
      from: '2026-10-23',
      to: '2026-11-15',
      startsAt: '2026-10-22T20:30:00.000Z',
      endsAt: '2026-11-15T20:30:00.000Z',
    },
    income: {
      spreadIrr: '19200000000',
      commissionIrr: '17040000000',
      counterpartyImprovementIrr: '520000000',
      deliveryFeesIrr: '162000000',
      ordersCounted: 412,
      hedgesCounted: 31,
      hedgesWithoutMid: 0,
    },
    counterpartyFeesIrr: '0',
    expenses: { totalIrr: '14500000000', byGroup: [] },
    netBeforeTaxIrr: '22080000000',
    goldEquivalent: { mg: '89400', midToman: '24717000', publishedAt: staffAt('19:30') },
    goldAcquiredMg: '45200',
    companyGoldMg: { start: '117005', end: '162205' },
    wac: {
      units: [
        {
          ...finWac,
          unit: 'XAU750_MG',
          quantity: '162205',
          basisIrr: '39000000000',
          averageCostToman: '24043623',
          realisedIrr: '150000000',
          markIrr: '40092209850',
          unrealisedIrr: '1092209850',
          capitalWithoutMid: 0,
        },
        {
          ...finWac,
          unit: 'EMAMI_PC',
          quantity: '64',
          basisIrr: '16121600000',
          averageCostToman: '251900000',
          realisedIrr: '0',
          markIrr: null,
          unrealisedIrr: null,
          capitalWithoutMid: 0,
        },
      ],
      unattributedJournals: 0,
    },
  },
};
const journal = (n, number, type, hm, actorType, actorName, debits) => ({
  id: id(1700 + n),
  number,
  type,
  createdAt: staffAt(hm),
  actorType,
  actorName,
  causationType: null,
  causationId: null,
  debits,
});
const staffJournals = {
  journals: [
    journal(1, '204418', 'ORDER_SELL_COMPLETED', '19:54', 'system', null, [
      { unit: 'IRR', amount: '1967440000' },
      { unit: 'XAU750_MG', amount: '8000' },
    ]),
    journal(2, '204417', 'DEPOSIT', '19:42', 'staff', staffNames.kaveh, [
      { unit: 'IRR', amount: '900000000' },
    ]),
    journal(3, '204412', 'EXPENSE', '18:30', 'staff', staffNames.kaveh, [
      { unit: 'IRR', amount: '182000000' },
    ]),
    journal(4, '204409', 'HEDGE_TRADE_OPEN', '18:12', 'staff', staffNames.nima, [
      { unit: 'IRR', amount: '3700650000' },
      { unit: 'XAU750_MG', amount: '15000' },
    ]),
  ],
};
const staffPolicies = {
  policies: {
    minCompanyGoldMg: '100000',
    freeLiquidityToman: '1000000000',
    profitToGoldPpm: '500000',
    targetMg: '150000',
    bandMg: '20000',
    taxRatePpm: null,
    pending: [],
  },
};

// AdminSettings.dc.html: the seeded settings, kyc.tier_limits and the company account
// AdminStaff: the board's six members, the seeded role matrix and sign-in security.
const minutesAgoIso = (m) => new Date(Date.now() - m * 60_000).toISOString();
const staffMember = (id, username, displayName, roleCode, roleName, over = {}) => ({
  id: `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f1${id}`,
  username,
  displayName,
  roleCode,
  roleName,
  status: 'ACTIVE',
  totpEnabled: true,
  mustChangePassword: false,
  lockedUntil: null,
  lastSeenAt: minutesAgoIso(0),
  pending: [],
  ...over,
});
const ALL_PERMS = [
  'view_dashboard_reports', 'decide_orders', 'approve_out_of_tolerance', 'approve_below_cash_floor', 'submit_price_fee_changes', 'second_approval_money_price',
  'approve_deposits', 'pay_withdrawals', 'trade_counterparties', 'open_safe', 'manage_block_customers', 'kyc_review', 'answer_tickets',
  'send_broadcasts', 'settings_staff',
];
const staffManagement = {
  staff: {
    viewerId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f1001',
    members: [
      staffMember('001', 'elham', 'الهام رستمی', 'GENERAL_MANAGER', 'مدیر کل'),
      staffMember('002', 'nima', 'نیما احمدی', 'DESK', 'میز معاملات', { lastSeenAt: minutesAgoIso(2) }),
      staffMember('003', 'kaveh', 'کاوه مرادی', 'FINANCE', 'مالی', { lastSeenAt: minutesAgoIso(15) }),
      staffMember('004', 'shima', 'شیما زارعی', 'TREASURY', 'خزانه‌داری', { lastSeenAt: minutesAgoIso(40) }),
      staffMember('005', 'parisa', 'پریسا حیدری', 'SUPPORT', 'پشتیبانی', { lastSeenAt: minutesAgoIso(5) }),
      staffMember('006', 'bahram', 'بهرام نیک‌نام', 'COMPLIANCE', 'انطباق', { totpEnabled: false, lastSeenAt: minutesAgoIso(26 * 60) }),
    ],
    pendingNew: [],
    roles: [
      { code: 'GENERAL_MANAGER', name: 'مدیر کل', permissions: ALL_PERMS },
      { code: 'DESK', name: 'میز معاملات', permissions: ['view_dashboard_reports', 'decide_orders', 'submit_price_fee_changes', 'trade_counterparties'] },
      { code: 'FINANCE', name: 'مالی', permissions: ['view_dashboard_reports', 'second_approval_money_price', 'approve_deposits', 'pay_withdrawals'] },
      { code: 'TREASURY', name: 'خزانه‌داری', permissions: ['view_dashboard_reports', 'trade_counterparties', 'open_safe'] },
      { code: 'SUPPORT', name: 'پشتیبانی', permissions: ['view_dashboard_reports', 'kyc_review', 'answer_tickets', 'send_broadcasts'] },
      { code: 'COMPLIANCE', name: 'انطباق', permissions: ['view_dashboard_reports', 'manage_block_customers', 'kyc_review'] },
    ],
    permissions: ALL_PERMS,
    security: { totpRequired: true, ipAllowlistEnforced: true, idleLogoutMinutes: 30, lockoutAttempts: 5 },
    handoffs: [],
  },
};

const staffSettings = {
  settings: {
    values: {
      reviewWindowSeconds: 120,
      autoApprovalCapMg: '5000',
      autoApprovalCapCoins: '1',
      priceTolerancePpm: '5500',
      expiryAction: 'auto_reject',
      singleApproverCapToman: '300000000',
      noTradeRule: 'manual_review',
      supervisoryEnabled: false,
      deliveryFees: { bars: { '1000': null, '2500': null, '5000': null, '10000': null, '20000': null }, coin: null },
      deliveryGallery: { name: 'گالری شرقی گلد، اصفهان', address: null, hours: null },
      deliveryLeadHours: 24,
      supportContent: SUPPORT_CONTENT,
    },
    noTradeHoldHours: 24,
    feePpm: { GOLD_750: '5000', EMAMI_COIN: '5000' },
    minOrder: { GOLD_750: '100', EMAMI_COIN: '1' },
    tiers: {
      L1: { maxOrderMg: '10000', dailyBuyToman: '200000000', dailyWithdrawalToman: null },
      L2: { maxOrderMg: '50000', dailyBuyToman: '2000000000', dailyWithdrawalToman: '500000000' },
      L3: { maxOrderMg: '200000', dailyBuyToman: '10000000000', dailyWithdrawalToman: '2000000000' },
    },
    receivingAccount: { ibanLast4: '7720', holderName: '[نام صاحب حساب شرکت]' },
    deliverySizesMg: ['1000', '2500', '5000', '10000', '20000'],
    pending: [],
  },
};

const staffCounterpartyDetail = (cpKey) => {
  const c = staffCounterparties.find((x) => x.id === cpKey) ?? staffCounterparties[0];
  const trades =
    c.id === cpId.nikan
      ? [
          hedgeTrade(
            1,
            'H-1031',
            'nikan',
            c.name,
            'BUY',
            'XAU750_MG',
            '25000',
            '24640000',
            'PAID',
            'PENDING_DELIVERY',
            'OPEN',
          ),
          hedgeTrade(
            5,
            'H-1022',
            'nikan',
            c.name,
            'BUY',
            'XAU750_MG',
            '60000',
            '24580000',
            'PAID',
            'DELIVERED',
            'SETTLED',
          ),
          hedgeTrade(
            6,
            'H-1014',
            'nikan',
            c.name,
            'BUY',
            'XAU750_MG',
            '30000',
            '24510000',
            'PAID',
            'DISCREPANCY_SETTLED',
            'SETTLED',
            { discrepancyQty: '-40' },
          ),
        ]
      : staffHedgeTrades.trades.filter((tr) => tr.counterpartyId === c.id);
  return {
    counterparty: {
      ...c,
      recentTrades: trades,
      openReceivableQty: c.id === cpId.nikan ? '25000' : '0',
      openPayableQty: '0',
      openCashPayableIrr: '0',
      openCashReceivableIrr: '0',
    },
  };
};

/* AdminDelivery.dc.html: the board's five requests (7712 ready, 7714 and 7715 new, two delivered). */
const STAFF_DELIVERY_SESSION = id(88);
const dlvCustomer = (n, name, mobile) => ({ id: id(700 + n), name, mobileMasked: mobile });
function staffDeliveryRow(n, cust, instrument, barSizeMg, count, status, slot, extra = {}) {
  const quantity = instrument === 'GOLD_750' ? String(Number(barSizeMg) * count) : String(count);
  return {
    id: `0190d1e2-f3a4-7b00-8000-${String(n).padStart(12, '0')}`,
    number: n,
    code: `SG-D-${n}`,
    instrument,
    barSizeMg,
    count,
    quantity,
    feeToman: instrument === 'GOLD_750' ? String(Number(DELIVERY_FEES[barSizeMg]) * count) : String(Number(DELIVERY_COIN_FEE) * count),
    status,
    slotStart: slot,
    slotEnd: new Date(Date.parse(slot) + 2 * 3600_000).toISOString(),
    createdAt: staffAt('09:10'),
    readyAt: status === 'READY' || status === 'DELIVERED' ? staffAt('12:40') : null,
    deliveredAt: status === 'DELIVERED' ? slot : null,
    cancelledAt: null,
    cancelledBy: null,
    customer: cust,
    stockShort: false,
    ...extra,
  };
}
const staffDeliveries = [
  staffDeliveryRow(7712, dlvCustomer(1, 'سارا محمدی', '+98912***4510'), 'GOLD_750', '2500', 2, 'READY', '2026-11-17T07:30:00.000Z'),
  staffDeliveryRow(7714, dlvCustomer(2, 'محمد کاظمی', '+98912***6632'), 'GOLD_750', '5000', 1, 'REQUESTED', '2026-11-18T06:30:00.000Z'),
  staffDeliveryRow(7715, dlvCustomer(3, 'نرگس جعفری', '+98910***3096'), 'GOLD_750', '10000', 1, 'REQUESTED', '2026-11-18T12:30:00.000Z', { stockShort: true }),
  staffDeliveryRow(7716, dlvCustomer(4, 'رضا صالحی', '+98913***2207'), 'EMAMI_COIN', null, 3, 'REQUESTED', '2026-11-19T06:30:00.000Z'),
  staffDeliveryRow(7708, dlvCustomer(5, 'حسین احمدی', '+98919***1875'), 'GOLD_750', '1000', 3, 'DELIVERED', '2026-11-14T13:00:00.000Z'),
  staffDeliveryRow(7701, dlvCustomer(6, 'فاطمه نوری', '+98935***9041'), 'EMAMI_COIN', null, 2, 'DELIVERED', '2026-11-10T08:30:00.000Z'),
];
const dlvPiece = (n, kind, extra) => ({ id: id(800 + n), status: 'FREE', eq750Mg: null, coinCount: null, sealNumber: null, location: 'گاوصندوق ۱، قفسه ۲', kind, ...extra });
function staffDeliveryList(q) {
  const status = q.get('status') ?? 'ALL';
  const rows = status === 'ALL' ? staffDeliveries : staffDeliveries.filter((r) => r.status === status);
  const count = (s) => staffDeliveries.filter((r) => r.status === s).length;
  return {
    deliveries: rows,
    total: rows.length,
    offset: 0,
    limit: 100,
    counts: { ALL: staffDeliveries.length, REQUESTED: count('REQUESTED'), READY: count('READY'), DELIVERED: count('DELIVERED'), CANCELLED: count('CANCELLED') },
    kpis: { requested: count('REQUESTED'), requestedShort: 1, ready: count('READY'), nextReadySlot: '2026-11-17T07:30:00.000Z', monthCount: 18, monthGoldMg: '61500', monthCoins: '7' },
  };
}
function staffDeliveryDetail(rowId) {
  const r = staffDeliveries.find((x) => x.id === rowId);
  if (!r) return undefined;
  const pieces =
    r.status === 'READY'
      ? [dlvPiece(30, 'DELIVERY_BAR', { code: 'B-0030', status: 'RESERVED_DELIVERY', eq750Mg: '2500' }), dlvPiece(31, 'DELIVERY_BAR', { code: 'B-0031', status: 'RESERVED_DELIVERY', eq750Mg: '2500' })]
      : [];
  const candidates =
    r.status !== 'REQUESTED'
      ? []
      : r.instrument === 'EMAMI_COIN'
        ? [dlvPiece(41, 'COIN_BATCH', { code: 'C-0041', coinCount: '2', sealNumber: 'S-5120' }), dlvPiece(42, 'COIN_BATCH', { code: 'C-0042', coinCount: '10', sealNumber: 'S-5121' })]
        : r.stockShort
          ? []
          : [dlvPiece(33, 'DELIVERY_BAR', { code: 'B-0033', eq750Mg: r.barSizeMg }), dlvPiece(34, 'DELIVERY_BAR', { code: 'B-0034', eq750Mg: r.barSizeMg })];
  const open = r.status === 'REQUESTED' || r.status === 'READY';
  return {
    delivery: {
      ...r,
      customerAvailable: r.instrument === 'GOLD_750' ? '1200' : '1',
      pieces,
      codeSentAt: r.status === 'READY' ? staffAt('12:40') : null,
      codeAttempts: 0,
      codeMaxAttempts: 5,
      preparedByName: r.status === 'READY' || r.status === 'DELIVERED' ? staffNames.elham : null,
      deliveredByName: r.status === 'DELIVERED' ? staffNames.elham : null,
      cancelReason: null,
      hasReceipt: r.status === 'DELIVERED',
    },
    candidates,
    gallery: DELIVERY_GALLERY,
    days: open ? deliveryDays() : [],
    safeSessions: open ? [{ id: STAFF_DELIVERY_SESSION, note: 'خروج تحویل‌های امروز', openerName: staffNames.elham, confirmerName: staffNames.nima, openedAt: staffAt('10:02') }] : [],
  };
}

/* ───────── Support.dc.html / AdminSupport.dc.html (slice 6d) ───────── */
const minutesAgo = (m) => new Date(Date.now() - m * 60_000).toISOString();
const SUPPORT_AGENTS = [
  { id: staffMe, name: staffNames.elham },
  { id: id(98), name: 'پریسا حیدری' },
  { id: id(97), name: staffNames.nima },
];
const supportTickets = [
  { n: 1, name: 'رضا حسینی', subject: 'سفارش ۶۵ گرمی هنوز در انتظار است', topic: 'TRADE', state: 'OPEN', ago: 3, body: 'سلام، سفارش خرید ۶۵ گرم ثبت کردم ولی هنوز «در انتظار تأیید» است. پولم کجا رفته؟', link: { type: 'order', id: id(1), code: 'SG-48222', state: 'PENDING_REVIEW', amountIrr: null } },
  { n: 2, name: 'زهرا موسوی', subject: 'رسید واریز من رد شد', topic: 'DEPOSIT', state: 'OPEN', ago: 120, body: 'رسید واریز ۵۰ میلیون را فرستادم ولی رد شد.', link: null },
  { n: 3, name: 'کامران یوسفی', subject: 'حساب بانکی تأیید نمی‌شود', topic: 'KYC', state: 'OVERDUE', ago: 250, body: 'شماره شبای من تأیید نمی‌شود.', link: null },
  { n: 4, name: 'حسین احمدی', subject: 'زمان واریز برداشت', topic: 'WITHDRAWAL', state: 'OVERDUE', ago: 300, body: 'برداشت دیروز من کی واریز می‌شود؟', link: null },
  { n: 5, name: 'فاطمه نوری', subject: 'نوبت تحویل سکه', topic: 'DELIVERY', state: 'WAITING_CUSTOMER', ago: 26 * 60, body: 'می‌خواهم نوبت تحویل را عوض کنم.', link: null },
  { n: 6, name: 'مریم کریمی', subject: 'تغییر شماره موبایل', topic: 'ACCOUNT', state: 'WAITING_CUSTOMER', ago: 27 * 60, body: 'شماره موبایلم عوض شده است.', link: null },
].map((x) => ({
  ...x,
  id: id(4000 + x.n),
  number: String(1000 + x.n),
  customer: { id: id(4100 + x.n), name: x.name, level: 'L3' },
  assignee: x.n === 1 ? { id: id(98), name: 'پریسا حیدری' } : null,
  lastMessageAt: minutesAgo(x.ago),
  createdAt: minutesAgo(x.ago),
  messages: [{ id: id(4200 + x.n), author: 'customer', staffName: null, internal: false, body: x.body, createdAt: minutesAgo(x.ago) }],
}));
const supportReplies = [
  { id: id(4301), title: 'سفارش در حال بررسی است', body: 'سفارش شما در میز در حال بررسی است. تا تصمیم، مبلغ فقط رزرو شده و از حساب کسر نشده است.', active: true },
  { id: id(4302), title: 'وجه رزرو شده و برمی‌گردد', body: 'اگر سفارش انجام نشود، مبلغ رزرو شده کامل به کیف پول شما برمی‌گردد.', active: true },
  { id: id(4303), title: 'رسید را دوباره بفرستید', body: 'لطفاً تصویر واضح رسید واریز را دوباره از بخش واریز بفرستید.', active: true },
  { id: id(4304), title: 'زمان واریز برداشت', body: 'برداشت‌ها با پایا در چرخه بعدی به حساب شما واریز می‌شوند.', active: true },
];
const customerStatus = (state) => (state === 'WAITING_CUSTOMER' ? 'WAITING_CUSTOMER' : state === 'CLOSED' ? 'CLOSED' : 'OPEN');
const supportRow = (x) => ({ id: x.id, number: x.number, topic: x.topic, subject: x.subject, state: x.state, customer: { id: x.customer.id, name: x.customer.name }, assignee: x.assignee, lastMessageAt: x.lastMessageAt });
const customerTicket = (x) => ({ id: x.id, number: x.number, topic: x.topic, subject: x.subject, status: customerStatus(x.state), lastMessageAt: x.lastMessageAt, createdAt: x.createdAt });
// The signed-in customer owns tickets 1 and 5.
const mySupport = () => supportTickets.filter((x) => x.n === 1 || x.n === 5 || x.n > 6);
function staffSupportList(q) {
  const tab = q.get('tab') ?? 'open';
  const needle = (q.get('q') ?? '').trim();
  const customer = q.get('customerId');
  const inTab = (x, t) => (t === 'closed' ? x.state === 'CLOSED' : x.state !== 'CLOSED' && (t === 'open' || x.assignee?.id === staffMe));
  const rows = supportTickets
    .filter((x) => inTab(x, tab))
    .filter((x) => !customer || x.customer.id === customer)
    .filter((x) => !needle || x.subject.includes(needle) || x.customer.name.includes(needle) || x.number === needle);
  return {
    kpis: { open: supportTickets.filter((x) => x.state !== 'CLOSED').length, overdue: supportTickets.filter((x) => x.state === 'OVERDUE').length, avgFirstResponseMinutes: 22, targetMinutes: 30, closedToday: 19 },
    counts: { open: supportTickets.filter((x) => inTab(x, 'open')).length, mine: supportTickets.filter((x) => inTab(x, 'mine')).length, closed: supportTickets.filter((x) => inTab(x, 'closed')).length },
    tickets: rows.map(supportRow),
  };
}
function staffSupportDetail(ticketId) {
  const x = supportTickets.find((t) => t.id === ticketId);
  if (!x) return null;
  return {
    ticket: { ...supportRow(x), customer: x.customer, replyDueAt: x.state === 'OPEN' || x.state === 'OVERDUE' ? minutesAgo(x.ago - 120) : null, replyHours: 2, link: x.link, createdAt: x.createdAt },
    messages: x.messages,
    agents: SUPPORT_AGENTS,
  };
}

/*
 * AdminBroadcast.dc.html (slice 6d, part 2). What staff send here reaches the fixture customer, so a
 * message can be followed from the admin app to the customer app; the seeded rows do not.
 */
const BROADCAST_AUDIENCES = { ALL: 4812, GOLD_HOLDERS: 3140, LEVEL_3: 860, NO_RECENT_TRADE: 1204 };
const broadcastRow = (n, title, body, channel, audience, recipients, percent, minutes, over = {}) => ({
  id: id(4600 + n), title, body, channel, audience, status: 'SENT', scheduledAt: minutesAgo(minutes), sentAt: minutesAgo(minutes),
  recipients, opened: Math.round((recipients * percent) / 100), createdBy: staffNames.elham, ...over,
});
const broadcasts = [
  broadcastRow(1, 'ساعت معامله جمعه', 'بازار جمعه از ساعت ۱۰ تا ۱۴ باز است.', 'IN_APP', 'ALL', 4790, 0, -20 * 60, { status: 'SCHEDULED', sentAt: null, recipients: null, opened: 0 }),
  broadcastRow(2, 'تحویل شمش در گالری', 'از این هفته شمش‌های ۵ گرمی هم در گالری تحویل می‌شوند.', 'HOME_BANNER', 'GOLD_HOLDERS', 3122, 41, 26 * 60),
  broadcastRow(3, 'به‌روزرسانی سامانه', 'سامانه شنبه از ساعت ۲ تا ۴ بامداد در دسترس نیست.', 'IN_APP', 'ALL', 4760, 62, 4 * 24 * 60),
  broadcastRow(4, 'یادآوری تکمیل احراز هویت', 'با سطح ۳، سقف برداشت روزانه شما بیشتر می‌شود.', 'IN_APP', 'NO_RECENT_TRADE', 1188, 27, 9 * 24 * 60),
];
const myBroadcasts = []; // { ...row, readAt, dismissed }
const customerBroadcast = (b) => ({ id: b.id, title: b.title, body: b.body, sentAt: b.sentAt });
const broadcastNotices = () =>
  myBroadcasts
    .filter((b) => b.channel === 'IN_APP')
    .map((b) => ({ id: `${b.id.slice(0, 24)}ff${b.id.slice(26)}`, kind: 'BROADCAST', data: { broadcastId: b.id, title: b.title, body: b.body }, readAt: b.readAt, createdAt: b.sentAt }));
function staffGet(path, q) {
  if (path === '/v1/staff/broadcasts') return { audiences: BROADCAST_AUDIENCES, noTradeDays: 30, bannerDays: 7, broadcasts };
  if (path === '/v1/staff/support/tickets') return staffSupportList(q);
  const staffTicket = /^\/v1\/staff\/support\/tickets\/([^/]+)$/.exec(path);
  if (staffTicket) return staffSupportDetail(staffTicket[1]);
  if (path === '/v1/staff/support/replies') return { replies: supportReplies };
  if (path === '/v1/staff/dashboard/shell') return staffShell;
  if (path === '/v1/staff/deliveries') return staffDeliveryList(q);
  const staffDelivery = /^\/v1\/staff\/deliveries\/([^/]+)$/.exec(path);
  if (staffDelivery) return staffDeliveryDetail(staffDelivery[1]);
  if (path === '/v1/staff/dashboard') return staffDashboard;
  if (path === '/v1/staff/desk') return staffDesk;
  if (path === '/v1/staff/audit') return staffAudit;
  if (path === '/v1/staff/audit/export.csv') return 'seq,created_at\n';
  if (path === '/v1/staff/auth/policy') return { lockoutAttempts: 5, ipAllowlistEnforced: true };
  if (path === '/v1/staff/auth/me')
    return {
      staff: {
        id: staffMe,
        username: 'elham',
        displayName: staffNames.elham,
        role: 'GENERAL_MANAGER',
        permissions: ['decide_orders', 'approve_below_cash_floor', 'settings_staff', 'answer_tickets', 'send_broadcasts'],
      },
    };
  if (path === '/v1/staff/reports/customer-growth')
    return staffGrowth(q.get('from') ?? '2026-11-02', q.get('to') ?? '2026-11-15');
  if (path === '/v1/staff/reports/rejections')
    return staffRejections(q.get('from') ?? '2026-11-02', q.get('to') ?? '2026-11-15');
  if (path === '/v1/staff/reports/top-customers')
    return staffTop(q.get('from') ?? '2026-10-23', q.get('to') ?? '2026-11-15');
  if (path === '/v1/staff/reports/ready') return staffReady;
  if (path === '/v1/staff/reports/volume')
    return staffVolume(q.get('from') ?? '2026-11-02', q.get('to') ?? '2026-11-15');
  if (path === '/v1/staff/orders') {
    const limit = Number(q.get('limit') ?? '50');
    if (q.get('q')) return { orders: staffOrders.slice(0, limit), total: 23, offset: 0, limit, counts: { all: 23, DESK: 1, COMPLETED: 21, NOT_DONE: 1, MANUAL_REVIEW: 0 }, kpis: staffOrderKpis };
    return { orders: staffOrders.slice(0, limit), total: 186, offset: 0, limit, counts: { all: 186, DESK: 4, COMPLETED: 175, NOT_DONE: 6, MANUAL_REVIEW: 1 }, kpis: staffOrderKpis };
  }
  if (path.startsWith('/v1/staff/orders/')) return staffOrderDetail;
  if (path === '/v1/staff/pricing') return staffPricing;
  if (path === '/v1/staff/pricing/intraday') return staffIntraday;
  if (path === '/v1/staff/pricing/changes') return staffChanges;
  if (path === '/v1/staff/market') return staffMarket;
  if (path === '/v1/staff/treasury') return staffTreasury;
  if (path === '/v1/staff/hedging') return staffHedging;
  if (path === '/v1/staff/hedging/trades') return staffHedgeTrades;
  if (path === '/v1/staff/counterparties')
    return {
      counterparties: q.get('type')
        ? staffCounterparties.filter((c) => c.type === q.get('type'))
        : staffCounterparties,
    };
  if (path.startsWith('/v1/staff/counterparties/'))
    return staffCounterpartyDetail(path.split('/')[4]);
  if (path === '/v1/staff/reconciliation/days') return recDays;
  if (/^\/v1\/staff\/reconciliation\/days\/[0-9-]+\/counterparties$/.test(path))
    return recPositions;
  if (/^\/v1\/staff\/reconciliation\/days\/[0-9-]+$/.test(path))
    return {
      ...recDetail,
      day: recDays.days.find((d) => d.businessDate === path.split('/')[5]) ?? recDetail.day,
    };
  if (path === '/v1/staff/treasury/segregation') return recSegregation;
  if (path === '/v1/staff/bank-statements/by-hand') return { draft: recBalanceDraft };
  if (path === '/v1/staff/bank-statements') return recStatements;
  if (path === '/v1/staff/finance') return staffFinance;
  if (path === '/v1/staff/ledger/journals') return staffJournals;
  if (path === '/v1/staff/treasury/policies') return staffPolicies;
  if (path === '/v1/staff/settings/admin') return staffSettings;
  if (path === '/v1/staff/staff') return staffManagement;
  if (path === '/v1/staff/staff/handoffs') return { handoffs: [] };
  if (path === '/v1/staff/inventory/pieces') return staffPieceList(q);
  if (path === '/v1/staff/kyc') return staffKyc;
  if (path.startsWith('/v1/staff/kyc/')) return { id: path.split('/')[4], birthDate: '1374/04/12' };
  if (path === '/v1/staff/customers') return staffCustomers;
  if (path.startsWith('/v1/staff/customers/')) return staffCustomerDetail;
  if (path === '/v1/staff/withdrawals') return q.get('group') && q.get('group') !== 'pending' ? { ...staffWithdrawals, withdrawals: [] } : staffWithdrawals;
  if (path === '/v1/staff/deposits') return q.get('group') && q.get('group') !== 'pending' ? { ...staffDeposits, deposits: [] } : staffDeposits;
  if (path === '/v1/staff/approvals') {
    const state = q.get('state');
    return { approvals: state ? staffApprovals.filter((a) => a.state === state) : staffApprovals };
  }
  if (path === '/v1/staff/pricing/preview') {
    const step = q.get('instrument') === 'EMAMI_COIN' ? 100000n : 1000n;
    try {
      const p = publishCustomerPrices(BigInt(q.get('midToman') ?? '1'), asPpm(BigInt(q.get('buySpreadPpm') ?? '0')), asPpm(BigInt(q.get('sellSpreadPpm') ?? '0')), step);
      return { preview: { customerBuyToman: p.customerBuyToman.toString(), customerSellToman: p.customerSellToman.toString() } };
    } catch {
      // the real API answers 400 for a price that cannot be published; the fixture must not crash
      return { preview: null };
    }
  }
  return undefined;
}

function cors(req, res) {
  const from = req.headers.origin;
  if (from && origins.has(from)) res.setHeader('Access-Control-Allow-Origin', from);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, X-Requested-With, X-Device-Id, Idempotency-Key',
  );
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
}

createServer((req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  const path = new URL(req.url ?? '/', 'http://localhost').pathname;
  if (req.method === 'POST' && (path === '/__fixture/new-customer' || path === '/__fixture/board')) {
    newCustomer = path === '/__fixture/new-customer';
    res.writeHead(204);
    return res.end();
  }
  if (req.method === 'POST' && /^\/__probe\/[a-z0-9-]+$/.test(path)) {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      mkdirSync(probeDir, { recursive: true });
      writeFileSync(join(probeDir, `${path.slice(9)}.txt`), data);
      res.writeHead(204);
      res.end();
    });
    return;
  }
  const send = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'POST' && /^\/__mode\/[a-z]+$/.test(path)) {
    const m = path.slice(8);
    if (m === 'open' || m === 'closed') mode.market = m;
    else if (m === 'pending' || m === 'failed' || m === 'completed') mode.order = m;
    else if (m === 'fresh' || m === 'expired') mode.quote = m;
    else if (m === 'reset') lastOrder = null;
    else if (m === 'nodelivery' || m === 'delivery') deliveriesOpen = m === 'delivery';
    else if (m === 'locked' || m === 'unlocked') {
      passcodeLocked = m === 'locked';
      unlockLeft = security.maxAttempts;
    }
    repriced = false;
    withdrawalCancelled = false;
    return send(200, { mode });
  }
  // Passcode lock: only sign-in, sign-out and the unlock itself stay open.
  const openWhileLocked = ['/v1/security/unlock', '/v1/auth/logout', '/v1/auth/otp/request', '/v1/auth/otp/verify'];
  if (passcodeLocked && path.startsWith('/v1/') && !path.startsWith('/v1/staff/') && !openWhileLocked.includes(path)) {
    return void send(403, { code: 'PASSCODE_REQUIRED', message: 'passcode required' });
  }
  if (req.method === 'POST' && path === '/v1/security/unlock') {
    return void readJson(req).then((b) => {
      if (b && b.passcode === '1234') {
        passcodeLocked = false;
        unlockLeft = security.maxAttempts;
        return send(200, { unlocked: true });
      }
      unlockLeft = b && b.passcode === '0000' ? 0 : unlockLeft - 1;
      if (unlockLeft <= 0) {
        passcodeLocked = false;
        unlockLeft = security.maxAttempts;
        return send(401, { code: 'UNAUTHORIZED', message: 'signed out' });
      }
      send(422, { code: 'PASSCODE_WRONG', message: 'wrong passcode', details: { attemptsLeft: unlockLeft } });
    });
  }
  if (req.method === 'GET' && path === '/v1/security') return void send(200, security);
  if (req.method === 'POST' && path === '/v1/security/passcode/otp') {
    return void readJson(req).then(() => send(200, { challengeId: id(84), expiresInSeconds: 120, resendAfterSeconds: 60 }));
  }
  if (req.method === 'POST' && (path === '/v1/security/passcode' || path === '/v1/security/passcode/off')) {
    return void readJson(req).then((b) => {
      if (!b || b.code === '000000') return send(401, { code: 'OTP_INVALID', message: 'wrong code' });
      security.passcode = path.endsWith('/off') ? { enabled: false, changedAt: null } : { enabled: true, changedAt: new Date().toISOString() };
      send(200, { passcode: security.passcode });
    });
  }
  if (req.method === 'POST' && path === '/v1/security/devices/sign-out-others') {
    return void readJson(req).then(() => {
      const revoked = security.devices.filter((d) => !d.current).length;
      security.devices = security.devices.filter((d) => d.current);
      send(200, { revoked });
    });
  }
  const deviceOut = /^\/v1\/security\/devices\/([^/]+)\/sign-out$/.exec(path);
  if (req.method === 'POST' && deviceOut) {
    return void readJson(req).then(() => {
      security.devices = security.devices.filter((d) => d.id !== deviceOut[1] || d.current);
      send(200, { ok: true });
    });
  }
  if (path === '/v1/preferences') {
    if (req.method === 'GET') return void send(200, { preferences });
    return void readJson(req).then((b) => {
      Object.assign(preferences, b ?? {});
      send(200, { preferences });
    });
  }
  if (req.method === 'POST' && path === '/v1/quotes') {
    return void readJson(req).then((body) => {
      lastQuote = makeQuote(body);
      send(201, { quote: lastQuote });
    });
  }
  // AdminLogin.dc.html: code 000000 is refused, any other 6 digits signs in
  if (req.method === 'POST' && path === '/v1/staff/settings/admin') {
    return void readJson(req).then((b) => {
      const now = ['reviewWindowSeconds', 'supportContent'];
      const money = Object.keys(b ?? {}).filter((k) => !now.includes(k));
      if (b && b.supportContent) Object.assign(SUPPORT_CONTENT, b.supportContent);
      send(money.length > 0 ? 202 : 200, {
        approvals: money.map((field) => ({ id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0f01', type: 'UPDATE_SETTING_MONEY', field, state: 'PENDING' })),
        applied: now.filter((k) => k in (b ?? {})),
      });
    });
  }
  if (req.method === 'POST' && path === '/v1/staff/staff') {
    return void send(202, { approval: { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0f02', type: 'CREATE_STAFF', state: 'PENDING' } });
  }
  if (req.method === 'POST' && path === '/v1/staff/staff/security') {
    return void readJson(req).then((b) => send(200, { security: { ...staffManagement.staff.security, ...(b ?? {}) } }));
  }
  if (req.method === 'POST' && /^\/v1\/staff\/staff\/[^/]+\/(role|reset-2fa)$/.test(path)) {
    return void send(202, { approval: { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0f03', state: 'PENDING' } });
  }
  if (req.method === 'POST' && /^\/v1\/staff\/staff\/[^/]+\/(disable|enable)$/.test(path)) {
    return void send(200, { status: path.endsWith('disable') ? 'DISABLED' : 'ACTIVE' });
  }
  if (req.method === 'POST' && path === '/v1/staff/auth/login') {
    return void readJson(req).then((b) =>
      b && b.totp === '000000'
        ? send(401, { code: 'INVALID_CREDENTIALS', message: 'invalid credentials' })
        : send(200, { ok: true }),
    );
  }
  // Login.dc.html → Otp.dc.html → Kyc.dc.html: any number, any 6-digit code
  if (req.method === 'POST' && path === '/v1/auth/otp/request') {
    return void readJson(req).then(() => send(200, { ok: true, expiresInSeconds: 120, resendAfterSeconds: 105 }));
  }
  if (req.method === 'POST' && path === '/v1/auth/otp/verify') {
    return void readJson(req).then(() => send(200, { ok: true }));
  }
  if (req.method === 'POST' && path === '/v1/auth/logout') {
    return void readJson(req).then(() => send(200, { ok: true }));
  }
  if (req.method === 'POST' && path === '/v1/kyc/l1') {
    return void readJson(req).then(() => send(200, { level: 'L2' }));
  }
  if (req.method === 'POST' && path === '/v1/deposits') {
    return void readJson(req).then(() => send(201, { deposit: boardDeposits[0] }));
  }
  if (req.method === 'POST' && path === '/v1/withdrawals/otp') {
    return void readJson(req).then(() => send(201, { challengeId: id(61), expiresInSeconds: 120, resendAfterSeconds: 60 }));
  }
  if (req.method === 'POST' && path === '/v1/withdrawals') {
    return void readJson(req).then(() => send(201, { withdrawal: boardWithdrawal }));
  }
  if (req.method === 'POST' && path === `/v1/withdrawals/${boardWithdrawal.id}/cancel`) {
    withdrawalCancelled = true;
    return void readJson(req).then(() =>
      send(200, { withdrawal: { ...boardWithdrawal, state: 'CANCELLED', decidedAt: new Date().toISOString() } }),
    );
  }
  if (req.method === 'POST' && path === '/v1/bank-accounts') {
    return void readJson(req).then((body) =>
      send(201, { instrument: { ...instrument(57, body?.kind === 'IBAN' ? 'IBAN' : 'CARD', '6104-33**-****-4218', '012'), createdAt: NOW } }),
    );
  }
  if (req.method === 'DELETE' && path.startsWith('/v1/bank-accounts/')) {
    return send(200, {});
  }
  if (req.method === 'POST' && path === '/v1/price-alerts') {
    return void readJson(req).then((b) => {
      const buy = BigInt(BOARD_PRICE[b?.instrument]?.BUY ?? '0');
      const target = BigInt(/^[1-9][0-9]{0,14}$/.test(b?.targetToman ?? '') ? b.targetToman : '0');
      if (!buy || !target || (b.direction !== 'ABOVE' && b.direction !== 'BELOW')) return send(400, { code: 'VALIDATION_FAILED', message: 'bad alert' });
      if (b.direction === 'ABOVE' ? buy >= target : buy <= target) {
        return send(422, { code: 'ALERT_TARGET_REACHED', message: 'target already reached' });
      }
      if (priceAlerts.filter((a) => a.active).length >= 10) return send(409, { code: 'LIMIT_EXCEEDED', message: 'too many alerts' });
      const alert = {
        id: `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0a${String(alertSeq++).padStart(2, '0')}`,
        instrument: b.instrument, direction: b.direction, targetToman: b.targetToman, active: true,
        createdAt: new Date().toISOString(), triggeredAt: null, triggeredPriceToman: null,
      };
      priceAlerts = [alert, ...priceAlerts];
      send(201, { alert });
    });
  }
  const alertToggle = /^\/v1\/price-alerts\/([^/]+)\/active$/.exec(path);
  if (req.method === 'POST' && alertToggle) {
    return void readJson(req).then((b) => {
      const found = priceAlerts.find((a) => a.id === alertToggle[1]);
      if (!found) return send(404, { code: 'NOT_FOUND', message: 'no alert' });
      found.active = b?.active === true;
      send(200, { alert: found });
    });
  }
  if (req.method === 'POST' && path === '/v1/deliveries') {
    return void readJson(req).then((b) => send(...bookDelivery(b)));
  }
  const deliveryCancel = /^\/v1\/deliveries\/([^/]+)\/cancel$/.exec(path);
  if (req.method === 'POST' && deliveryCancel) {
    return void readJson(req).then(() => {
      const found = customerDeliveries.find((d) => d.id === deliveryCancel[1]);
      if (!found) return send(404, { code: 'NOT_FOUND', message: 'no delivery' });
      if (found.status !== 'REQUESTED' && found.status !== 'READY') return send(409, { code: 'ILLEGAL_STATE', message: found.status });
      Object.assign(found, { status: 'CANCELLED', cancelledAt: new Date().toISOString(), cancelledBy: 'customer' });
      send(200, { delivery: found });
    });
  }
  if (req.method === 'POST' && path === '/v1/orders') {
    return void readJson(req).then(() => send(201, placeOrder()));
  }
  // Support (slice 6d): the customer's tickets and the staff queue share one in-memory list.
  if (req.method === 'GET' && path === '/v1/support/info') return void send(200, { content: SUPPORT_CONTENT });
  if (req.method === 'GET' && path === '/v1/support/tickets') return void send(200, { tickets: mySupport().map(customerTicket), maxOpen: 5 });
  const myTicket = /^\/v1\/support\/tickets\/([^/]+)(\/messages|\/close)?$/.exec(path);
  if (myTicket) {
    const x = mySupport().find((t) => t.id === myTicket[1]);
    if (!x) return void send(404, { code: 'NOT_FOUND', message: 'no ticket' });
    if (req.method === 'GET' && !myTicket[2]) {
      return void send(200, {
        ticket: { ...customerTicket(x), link: x.link },
        messages: x.messages.filter((m) => !m.internal).map((m) => ({ id: m.id, author: m.author, body: m.body, createdAt: m.createdAt })),
      });
    }
    if (req.method === 'POST') {
      return void readJson(req).then((b) => {
        if (x.state === 'CLOSED') return send(422, { code: 'TICKET_CLOSED', message: 'closed' });
        if (myTicket[2] === '/close') x.state = 'CLOSED';
        else {
          x.messages.push({ id: id(4400 + x.messages.length + x.n * 50), author: 'customer', staffName: null, internal: false, body: b?.body ?? '', createdAt: new Date().toISOString() });
          x.state = 'OPEN';
          x.ago = 0;
        }
        x.lastMessageAt = new Date().toISOString();
        send(200, { ticket: customerTicket(x) });
      });
    }
  }
  if (req.method === 'POST' && path === '/v1/support/tickets') {
    return void readJson(req).then((b) => {
      const n = supportTickets.length + 1;
      const now = new Date().toISOString();
      const x = {
        n: n + 6,
        id: id(4000 + n + 6),
        number: String(1000 + n + 6),
        name: 'علی محمدی',
        subject: b?.subject ?? '',
        topic: b?.topic ?? 'OTHER',
        state: 'OPEN',
        ago: 0,
        link: b?.link ? { type: b.link.type, id: b.link.id, code: b.link.type === 'order' ? 'SG-48222' : null, state: 'PENDING_REVIEW', amountIrr: null } : null,
        customer: { id: id(4199), name: 'علی محمدی', level: 'L2' },
        assignee: null,
        lastMessageAt: now,
        createdAt: now,
        messages: [{ id: id(4290 + n), author: 'customer', staffName: null, internal: false, body: b?.body ?? '', createdAt: now }],
      };
      supportTickets.unshift(x);
      send(201, { ticket: customerTicket(x) });
    });
  }
  const staffTicketAction = /^\/v1\/staff\/support\/tickets\/([^/]+)\/(reply|note|assign|close)$/.exec(path);
  if (req.method === 'POST' && staffTicketAction) {
    return void readJson(req).then((b) => {
      const x = supportTickets.find((t) => t.id === staffTicketAction[1]);
      if (!x) return send(404, { code: 'NOT_FOUND', message: 'no ticket' });
      if (x.state === 'CLOSED') return send(422, { code: 'TICKET_CLOSED', message: 'closed' });
      const act = staffTicketAction[2];
      const now = new Date().toISOString();
      if (act === 'reply' || act === 'note') {
        x.messages.push({ id: id(4500 + x.messages.length + x.n * 50), author: 'staff', staffName: staffNames.elham, internal: act === 'note', body: b?.body ?? '', createdAt: now });
        if (act === 'reply') {
          x.state = 'WAITING_CUSTOMER';
          x.assignee = x.assignee ?? { id: staffMe, name: staffNames.elham };
          x.lastMessageAt = now;
        }
      } else if (act === 'assign') {
        x.assignee = SUPPORT_AGENTS.find((a) => a.id === b?.staffId) ?? null;
      } else x.state = 'CLOSED';
      send(200, { ok: true });
    });
  }
  if (req.method === 'POST' && path === '/v1/staff/support/replies') {
    return void readJson(req).then((b) => {
      const reply = { id: id(4310 + supportReplies.length), title: b?.title ?? '', body: b?.body ?? '', active: true };
      supportReplies.push(reply);
      send(201, { reply });
    });
  }
  const cannedEdit = /^\/v1\/staff\/support\/replies\/([^/]+)$/.exec(path);
  if (req.method === 'POST' && cannedEdit) {
    return void readJson(req).then((b) => {
      const found = supportReplies.find((r) => r.id === cannedEdit[1]);
      if (!found) return send(404, { code: 'NOT_FOUND', message: 'no reply' });
      Object.assign(found, b ?? {});
      send(200, { reply: found });
    });
  }
  // Receipts without a bank API (P6-53, P6-54)
  if (req.method === 'POST' && path === '/v1/staff/deposits/bank-file/read') {
    return void readJson(req).then((b) => send(200, { preview: bankFilePreview(b?.mapping) }));
  }
  if (req.method === 'POST' && path === '/v1/staff/deposits/bank-file/import') return void readJson(req).then(() => send(201, bankFileResult));
  const bankLine = /^\/v1\/staff\/deposits\/([^/]+)\/bank-line(s?)$/.exec(path);
  if (req.method === 'GET' && bankLine?.[2]) return void send(200, bankLines);
  if (req.method === 'POST' && bankLine) {
    return void readJson(req).then((b) => {
      const i = staffDeposits.deposits.findIndex((d) => d.id === bankLine[1]);
      const d = staffDeposits.deposits[i];
      if (b?.kind === 'TYPED' && b.amountIrr !== d.amountIrr) return send(422, { code: 'BANK_LINE_MISMATCH', message: 'The amount in the bank differs from the receipt' });
      const line = { occurredAt: d.paidAt, amountIrr: d.amountIrr, trackingNumber: b?.trackingNumber ?? bankLines.lines[0].trackingNumber };
      staffDeposits.deposits[i] = handChecked({ ...d, statementCheck: 'MATCHED', statementRow: line }, staffMe, staffNames.elham);
      send(200, { deposit: staffDeposits.deposits[i] });
    });
  }
  // Broadcasts (slice 6d, part 2)
  if (req.method === 'POST' && path === '/v1/staff/broadcasts') {
    return void readJson(req).then((b) => {
      const later = b?.scheduledAt ?? null;
      const row = broadcastRow(broadcasts.length + 1, b?.title ?? '', b?.body ?? '', b?.channel ?? 'IN_APP', b?.audience ?? 'ALL', BROADCAST_AUDIENCES[b?.audience] ?? 0, 0, 0,
        later ? { status: 'SCHEDULED', scheduledAt: later, sentAt: null, recipients: null, opened: 0 } : {});
      broadcasts.unshift(row);
      if (!later) myBroadcasts.unshift({ ...row, readAt: null, dismissed: false });
      send(201, { broadcast: row });
    });
  }
  const broadcastCancel = /^\/v1\/staff\/broadcasts\/([^/]+)\/cancel$/.exec(path);
  if (req.method === 'POST' && broadcastCancel) {
    return void readJson(req).then(() => {
      const found = broadcasts.find((b) => b.id === broadcastCancel[1]);
      if (!found) return send(404, { code: 'NOT_FOUND', message: 'no broadcast' });
      if (found.status !== 'SCHEDULED') return send(409, { code: 'ILLEGAL_STATE', message: found.status });
      found.status = 'CANCELLED';
      send(200, { broadcast: found });
    });
  }
  if (req.method === 'GET' && path === '/v1/broadcasts/banner') {
    const up = myBroadcasts.find((b) => b.channel === 'HOME_BANNER' && !b.dismissed);
    return void send(200, { banner: up ? customerBroadcast(up) : null });
  }
  const myBroadcast = /^\/v1\/broadcasts\/([^/]+)(\/open|\/dismiss)?$/.exec(path);
  if (myBroadcast) {
    const found = myBroadcasts.find((b) => b.id === myBroadcast[1]);
    if (!found) return void send(404, { code: 'NOT_FOUND', message: 'no message' });
    if (req.method === 'GET' && !myBroadcast[2]) return void send(200, { broadcast: customerBroadcast(found) });
    if (req.method === 'POST' && myBroadcast[2]) {
      return void readJson(req).then(() => {
        if (myBroadcast[2] === '/dismiss') found.dismissed = true;
        else {
          const row = broadcasts.find((b) => b.id === found.id);
          if (row && !found.readAt) row.opened += 1;
          found.readAt = found.readAt ?? new Date().toISOString();
        }
        send(200, { ok: true });
      });
    }
  }
  if (req.method === 'GET' && path === '/v1/notifications' && myBroadcasts.length > 0) {
    const base = (newCustomer ? NEW_CUSTOMER : fixtures)[path];
    const notes = broadcastNotices();
    return void send(200, { unread: base.unread + notes.filter((n) => !n.readAt).length, notifications: [...notes, ...base.notifications] });
  }
  if (req.method === 'POST' && path === '/v1/staff/hedging/proposal') {
    return void readJson(req).then(() => send(200, staffProposal));
  }
  if (req.method === 'GET') {
    const q = new URL(req.url ?? '/', 'http://localhost').searchParams;
    if (path === '/v1/quotes/terms') return send(200, terms(q.get('instrument'), q.get('side')));
    if (path === '/v1/market/status') return send(200, market());
    if (path === '/v1/price-alerts') return send(200, { alerts: priceAlerts, maxActive: 10 });
    if (path === '/v1/deliveries/options') return send(200, deliveryOptions());
    if (path === '/v1/deliveries') return send(200, { deliveries: customerDeliveries });
    const oneDelivery = /^\/v1\/deliveries\/([^/]+)$/.exec(path);
    if (oneDelivery) {
      const found = customerDeliveries.find((d) => d.id === oneDelivery[1]);
      return found ? send(200, { delivery: found, gallery: DELIVERY_GALLERY }) : send(404, { code: 'NOT_FOUND', message: 'no delivery' });
    }
    const hist = /^\/v1\/prices\/(GOLD_750|EMAMI_COIN)\/history$/.exec(path);
    if (hist) return send(200, priceHistory(hist[1], q.get('range') ?? 'day'));
    if (path === '/v1/wallet') return send(200, wallet());
    if (path === `/v1/withdrawals/${boardWithdrawal.id}`) {
      return send(200, { withdrawal: withdrawalCancelled ? { ...boardWithdrawal, state: 'CANCELLED' } : boardWithdrawal });
    }
    const boardDeposit = boardDeposits.find((d) => path === `/v1/deposits/${d.id}`);
    if (boardDeposit) return send(200, { deposit: boardDeposit });
    if (lastOrder && path === `/v1/orders/${lastOrder.id}`) return send(200, { order: lastOrder });
    const one = /^\/v1\/prices\/(GOLD_750|EMAMI_COIN)$/.exec(path);
    if (one) {
      const side = q.get('side') ?? 'BUY';
      return send(200, {
        price: {
          instrument: one[1],
          side,
          priceToman: BOARD_PRICE[one[1]][side],
          change24hToman: side === 'BUY' ? (fixtures['/v1/prices'].prices.find((p) => p.instrument === one[1])?.change24hToman ?? null) : null,
          publishedAt: PUBLISHED,
          stale: false,
        },
      });
    }
  }
  if (path.startsWith('/v1/staff/') && req.method !== 'GET' && path !== '/v1/staff/stream') {
    return void readJson(req).then(() => send(201, { approval: { id: id(97), state: 'PENDING' } }));
  }
  if (req.method === 'GET' && path.startsWith('/v1/staff/') && path !== '/v1/staff/stream') {
    const found = staffGet(path, new URL(req.url ?? '/', 'http://localhost').searchParams);
    if (found) return send(200, found);
  }
  if (path === '/v1/stream' || path === '/v1/staff/stream') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    return; // held open, silent
  }
  const byId = (list, key) => {
    const found = list.find((x) => path.endsWith(`/${x.id}`));
    return found ? { [key]: found } : undefined;
  };
  const body =
    req.method !== 'GET'
      ? undefined
      : path.startsWith('/v1/orders/')
        ? byId(orders, 'order')
        : path.startsWith('/v1/deposits/')
          ? byId(deposits, 'deposit')
          : path.startsWith('/v1/withdrawals/')
            ? byId(withdrawals, 'withdrawal')
            : (newCustomer && NEW_CUSTOMER[path]) || fixtures[path];
  if (!body) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ code: 'NOT_FOUND', message: 'no fixture' }));
  }
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}).listen(port, '127.0.0.1', () => {
  console.log(`fixture API on http://localhost:${port}`);
});
