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

const fixtures = {
  '/health': { status: 'ok', service: 'api', version: 'fixture', time: NOW },
  '/v1/wallet': {
    wallet: {
      irr: {
        available: '2864058000',
        reservedWithdrawal: '0',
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
  '/v1/deposits': {
    deposits: [
      {
        id: id(1),
        amountIrr: '100000000',
        amountToman: '10000000',
        state: 'UNDER_REVIEW',
        trackingNumber: '58124903',
        bankCode: '012',
        paidAt: PUBLISHED,
        sourceCardMasked: '6037-99**-****-4521',
        cardCheck: 'PASS',
        statementCheck: 'PENDING',
        rejectReason: null,
        refundToMasked: null,
        createdAt: PUBLISHED,
        decidedAt: null,
      },
    ],
  },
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
  const body = req.method === 'GET' ? fixtures[path] : undefined;
  if (!body) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ code: 'NOT_FOUND', message: 'no fixture' }));
  }
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}).listen(port, '127.0.0.1', () => {
  console.log(`fixture API on http://localhost:${port}`);
});
