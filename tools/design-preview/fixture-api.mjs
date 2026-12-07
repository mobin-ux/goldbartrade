/*
 * A read-only stand-in for the customer API, for visual checks of the PWA against the design boards
 * when no database is available. It answers GETs with contract-shaped data that reproduces the
 * figures drawn on the boards (cash 286,405,800 Toman, 6.200 g, one coin, the board prices).
 *   node tools/design-preview/fixture-api.mjs [port]   → http://localhost:3001
 * Trade boards: POST /__mode/<name> picks the market (open | closed), the order outcome
 * (pending | failed | completed) and the confirm-sheet quote (fresh | expired).
 * Money boards: /deposit/<id 4> (DepositResult), /deposit/<id 5> (DepositRejected) and
 * /withdrawals/<id 33> (WithdrawStatus); cancelling 33 sticks until the next /__mode call.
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
  '/health': { status: 'ok', service: 'api', version: 'fixture', time: NOW },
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

/** Holdings after a completed board trade (so the receipt's "new balance" matches the board). */
function wallet() {
  const w = structuredClone(fixtures['/v1/wallet']);
  const o = lastOrder;
  if (o && o.status === 'COMPLETED') {
    const sign = o.side === 'BUY' ? 1n : -1n;
    const key = o.instrument === 'GOLD_750' ? 'goldMg' : 'coins';
    w.wallet[key].available = (BigInt(w.wallet[key].available) + sign * BigInt(o.quantity)).toString();
    w.wallet.irr.available = (BigInt(w.wallet.irr.available) - sign * BigInt(o.totalIrr)).toString();
  }
  return w;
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
    settings: { ...spreads, stalenessSeconds: 60, spikePpmPerMinute: 20000, quoteValiditySeconds: 30 },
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
const approval = (n, over) => ({ id: id(n), type: 'UPDATE_SPREAD_FEE', state: 'PENDING', payload: {}, makerId: id(98), makerName: staffNames.kaveh, checkerId: null, checkerName: null, outcome: null, createdAt: '2026-11-15T05:25:00.000Z', decidedAt: null, ...over });
const staffApprovals = [
  approval(92, { payload: { scope: 'EMAMI_COIN', instrumentCode: 'EMAMI_COIN', feePpm: '5000' } }),
  approval(91, { state: 'APPROVED', makerName: staffNames.nima, checkerId: staffMe, checkerName: staffNames.elham, createdAt: '2026-11-15T15:35:00.000Z', decidedAt: '2026-11-15T15:40:00.000Z', payload: { scope: 'GOLD_750', buySpreadPpm: '5000' } }),
  approval(93, { type: 'SET_MANUAL_PRICE', state: 'APPROVED', makerId: staffMe, makerName: staffNames.elham, checkerId: id(98), checkerName: staffNames.kaveh, createdAt: '2026-11-14T18:05:00.000Z', decidedAt: '2026-11-14T18:10:00.000Z', payload: { instrumentCode: 'EMAMI_COIN', midToman: '253000000', effectiveUntil: '2026-11-14T18:25:00.000Z' } }),
];
const staffShell = {
  shell: {
    staff: { id: staffMe, displayName: staffNames.elham, roleNameFa: 'مدیر کل' },
    counts: { desk: 3, deposits: 7, withdrawals: 4, kyc: 5, approvals: 3 },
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
  statementRow: statementCheck === 'MATCHED' ? { occurredAt: staffAt(hm), amountIrr: `${toman}0` } : null,
});
const staffDeposits = {
  deposits: [
    boardDeposit(0, 'سارا محمدی', '4218', '150000000', '19:41', 'AWAITING_STATEMENT', 'PASS', 'MATCHED'),
    boardDeposit(1, 'رضا حسینی', '9003', '80000000', '19:32', 'AWAITING_STATEMENT', 'PASS', 'PENDING'),
    boardDeposit(2, 'امیر صادقی', '2287', '20000000', '19:10', 'AWAITING_STATEMENT', 'PASS', 'AMOUNT_MISMATCH'),
    boardDeposit(3, 'علی رضایی', '6140', '500000000', '18:55', 'FIRST_APPROVED', 'PASS', 'MATCHED', 'L3'),
    boardDeposit(4, 'مریم کریمی', '7502', '250000000', '18:20', 'AWAITING_STATEMENT', 'PASS', 'MATCHED'),
    boardDeposit(5, 'نرگس جعفری', '3319', '239000000', '17:48', 'AWAITING_STATEMENT', 'PASS', 'MATCHED'),
    boardDeposit(6, 'زهرا موسوی', '8861', '45000000', '17:02', 'UNDER_REVIEW', 'UNKNOWN', 'PENDING'),
  ],
  counts: { pending: 7, approved: 412, rejected: 18 },
  kpis: {
    pendingCount: 7, pendingIrr: '12840000000', approvedTodayCount: 34, approvedTodayIrr: '49100000000',
    rejectedTodayCount: 2, topRejectReasonToday: 'CARD_OWNER_MISMATCH', avgReviewSeconds: 360,
  },
  singleApproverCapToman: '300000000',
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
  security: { lastLoginAt: staffAt('19:38'), lastLoginDevice: 'android', activeSessions: 2 },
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

function staffGet(path, q) {
  if (path === '/v1/staff/dashboard/shell') return staffShell;
  if (path === '/v1/staff/dashboard') return staffDashboard;
  if (path === '/v1/staff/desk') return staffDesk;
  if (path === '/v1/staff/auth/me') return { staff: { id: staffMe, username: 'elham', displayName: staffNames.elham, role: 'GENERAL_MANAGER', permissions: ['decide_orders'] } };
  if (path === '/v1/staff/reports/volume') return staffVolume(q.get('from') ?? '2026-11-02', q.get('to') ?? '2026-11-15');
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
    repriced = false;
    withdrawalCancelled = false;
    return send(200, { mode });
  }
  if (req.method === 'POST' && path === '/v1/quotes') {
    return void readJson(req).then((body) => {
      lastQuote = makeQuote(body);
      send(201, { quote: lastQuote });
    });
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
  if (req.method === 'POST' && path === '/v1/orders') {
    return void readJson(req).then(() => send(201, placeOrder()));
  }
  if (req.method === 'GET') {
    const q = new URL(req.url ?? '/', 'http://localhost').searchParams;
    if (path === '/v1/quotes/terms') return send(200, terms(q.get('instrument'), q.get('side')));
    if (path === '/v1/market/status') return send(200, market());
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
        price: { instrument: one[1], side, priceToman: BOARD_PRICE[one[1]][side], change24hToman: null, publishedAt: PUBLISHED, stale: false },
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
            : fixtures[path];
  if (!body) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ code: 'NOT_FOUND', message: 'no fixture' }));
  }
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}).listen(port, '127.0.0.1', () => {
  console.log(`fixture API on http://localhost:${port}`);
});
