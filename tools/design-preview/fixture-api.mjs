/*
 * A read-only stand-in for the customer API, for visual checks of the PWA against the design boards
 * when no database is available. It answers GETs with contract-shaped data that reproduces the
 * figures drawn on the boards (cash 286,405,800 Toman, 6.200 g, one coin, the board prices).
 *   node tools/design-preview/fixture-api.mjs [port]   → http://localhost:3001
 * Never used by tests, CI or any deployment.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const port = Number(process.argv[2] ?? process.env.PORT ?? 3001);
const origins = new Set([
  process.env.APP_ORIGIN ?? 'http://localhost:5173',
  'http://localhost:5180',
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

const fixtures = {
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

function cors(req, res) {
  const from = req.headers.origin;
  if (from && origins.has(from)) res.setHeader('Access-Control-Allow-Origin', from);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, X-Requested-With, X-Device-Id, Idempotency-Key',
  );
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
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
  if (path === '/v1/stream') {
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
