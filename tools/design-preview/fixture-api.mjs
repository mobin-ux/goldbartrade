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
    schedule: [],
    holidays: [],
  },
};

function staffGet(path, q) {
  if (path === '/v1/staff/dashboard/shell') return staffShell;
  if (path === '/v1/staff/pricing') return staffPricing;
  if (path === '/v1/staff/pricing/intraday') return staffIntraday;
  if (path === '/v1/staff/pricing/changes') return staffChanges;
  if (path === '/v1/staff/market') return staffMarket;
  if (path === '/v1/staff/approvals') {
    const state = q.get('state');
    return { approvals: state ? staffApprovals.filter((a) => a.state === state) : staffApprovals };
  }
  if (path === '/v1/staff/pricing/preview') {
    const step = q.get('instrument') === 'EMAMI_COIN' ? 100000n : 1000n;
    const p = publishCustomerPrices(BigInt(q.get('midToman') ?? '1'), asPpm(BigInt(q.get('buySpreadPpm') ?? '0')), asPpm(BigInt(q.get('sellSpreadPpm') ?? '0')), step);
    return { preview: { customerBuyToman: p.customerBuyToman.toString(), customerSellToman: p.customerSellToman.toString() } };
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
