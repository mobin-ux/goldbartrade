/**
 * Large-scale buy / sell simulation against the real stack: two API processes, the worker and a
 * fresh PostgreSQL database, over HTTP. Customers sign in, pass KYC, deposit, trade and withdraw at
 * the same time; finance imports a statement and approves; the desk claims and decides; database
 * connections are cut and processes killed in the middle. Then every balance is recomputed from
 * the orders, deposits and withdrawals and compared with the ledger.
 *
 *   node tools/scale-test/run.mjs            (build @sharghi/api and @sharghi/worker first)
 *
 * Env: SCALE_PG_URL   superuser URL of a THROW-AWAY PostgreSQL on this machine
 *      SCALE_CUSTOMERS (80), SCALE_SECONDS (40), SCALE_FAULTS (1), SCALE_KEEP_DB (0)
 *      SCALE_SCARCE (0): little free metal, company cash just above its floor, and customers who already hold
 *                        metal and mostly sell, so that both limits are reached
 *
 * Refuses any database that is not on this machine. It never talks to a deployed environment.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, createWriteStream } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const api = path.join(root, 'apps', 'api');
const require = createRequire(path.join(api, 'package.json'));
const pg = require('pg');
const { TOTP, Secret } = require('otpauth');
const { uuidv7 } = require('uuidv7');
const fromApi = (p) => import(pathToFileURL(path.join(api, 'dist', p)).href);

const PG_URL = process.env.SCALE_PG_URL ?? 'postgres://sharghi:sharghi@127.0.0.1:5432/postgres';
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(PG_URL).hostname)) throw new Error('scale test: the database must be on this machine');
const CUSTOMERS = Number(process.env.SCALE_CUSTOMERS ?? 80);
const SECONDS = Number(process.env.SCALE_SECONDS ?? 40);
const FAULTS = process.env.SCALE_FAULTS !== '0';
const SCARCE = process.env.SCALE_SCARCE === '1';
const PORTS = [3411, 3412];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (n) => Math.floor(Math.random() * n);
const pick = (a) => a[rnd(a.length)];
const chance = (p) => Math.random() < p;
const log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(1)}s]`, ...a);
const T0 = Date.now();

// ---------------------------------------------------------------------------
// Database and processes
// ---------------------------------------------------------------------------
const dbName = `sharghi_scale_${Date.now().toString(36)}`;
const withDb = (url, name, user, pass) => {
  const u = new URL(url);
  u.pathname = `/${name}`;
  if (user) {
    u.username = user;
    u.password = pass;
  }
  return u.toString();
};
const admin = new pg.Client({ connectionString: PG_URL });
await admin.connect();
await admin.query(`CREATE DATABASE "${dbName}"`);
const ownerUrl = withDb(PG_URL, dbName);
const testing = await import(pathToFileURL(path.join(root, 'packages', 'testing', 'dist', 'index.js')).href);
await testing.applyMigrations(ownerUrl, path.join(root, 'db', 'migrations'));
// the application runs as the least-privilege role, as on the server
await admin.query(`ALTER ROLE sharghi_app LOGIN PASSWORD 'scale-test-only'`);
await admin.query(`GRANT CREATE ON DATABASE "${dbName}" TO sharghi_app`);
const appUrl = withDb(PG_URL, dbName, 'sharghi_app', 'scale-test-only');
const { createPool } = await fromApi('db/pool.js');
const { createKysely } = await fromApi('db/kysely.js');
const { freeLiquidity } = await fromApi('modules/money-core/ledger/domain/cash-position.js');
const { LedgerService } = await fromApi('modules/money-core/ledger/application/ledger.service.js');
const pool = createPool({ connectionString: ownerUrl, max: 8 });
const db = createKysely(pool);
const ledger = new LedgerService(db);
const q = async (text, params = []) => (await pool.query(text, params)).rows;

const tmp = mkdtempSync(path.join(tmpdir(), 'sharghi-scale-'));
const objects = path.join(tmp, 'objects');
mkdirSync(objects);
const baseEnv = {
  ...process.env,
  DATABASE_URL: appUrl,
  DEPLOY_ENV: 'staging',
  SMS_ADAPTER: 'staging-inbox',
  TRUST_PROXY: '127.0.0.1',
  HOST: '127.0.0.1',
  OBJECT_STORAGE_DIR: objects,
  ORDER_EXPIRY_SWEEP_MS: '500',
  FIELD_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
  OTP_HMAC_KEY: randomBytes(32).toString('hex'),
};
const children = new Map();
function start(name, script, env = {}) {
  const out = createWriteStream(path.join(tmp, `${name}.log`), { flags: 'a' });
  const child = spawn(process.execPath, [script], { cwd: api, env: { ...baseEnv, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.pipe(out);
  child.stderr.pipe(out);
  child.on('exit', (code, signal) => {
    if (children.get(name) === child) {
      children.delete(name);
      crashes.push(`${name} exited by itself (code ${code}, signal ${signal})`);
    }
  });
  children.set(name, child);
}
const crashes = [];
function kill(name) {
  const child = children.get(name);
  children.delete(name);
  child?.kill('SIGKILL');
}
const startApi = (i) => start(`api${i}`, path.join(api, 'dist', 'main.js'), { PORT: String(PORTS[i]) });
const startWorker = () => start('worker', path.join(root, 'apps', 'worker', 'dist', 'main.js'));
async function healthy(i) {
  for (let n = 0; n < 60; n += 1) {
    try {
      if ((await fetch(`http://127.0.0.1:${PORTS[i]}/health`)).ok) return;
    } catch {
      /* not up yet */
    }
    await sleep(500);
  }
  throw new Error(`api${i} did not start; see ${tmp}`);
}

// ---------------------------------------------------------------------------
// HTTP client with the app's retry rule: same Idempotency-Key after a network failure
// ---------------------------------------------------------------------------
const stats = new Map();
const unexpected = [];
const ms = [];
async function call(actor, method, url, body, { key, label, instance } = {}) {
  const idem = method === 'GET' ? undefined : (key ?? uuidv7());
  const name = label ?? `${method} ${url.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id').split('?')[0]}`;
  let last;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const port = PORTS[instance ?? (actor.home + attempt) % PORTS.length];
    const began = performance.now();
    try {
      const res = await fetch(`http://127.0.0.1:${port}${url}`, {
        method,
        headers: {
          'x-requested-with': 'sharghi',
          'user-agent': actor.ua,
          ...(actor.ip ? { 'x-forwarded-for': actor.ip } : {}),
          ...(actor.cookie ? { cookie: actor.cookie } : {}),
          ...(idem ? { 'idempotency-key': idem } : {}),
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(30_000),
      });
      const text = await res.text();
      let json = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        json = { raw: text.slice(0, 200) };
      }
      const took = performance.now() - began;
      ms.push({ name, took });
      const code = res.status >= 400 ? `${res.status} ${json.code ?? json.message ?? ''}` : String(res.status);
      const s = stats.get(name) ?? {};
      s[code] = (s[code] ?? 0) + 1;
      stats.set(name, s);
      if (res.status >= 500) {
        unexpected.push({ at: Date.now() - T0, name, status: res.status, json, attempt, fault: Date.now() < faultUntil });
        last = { status: res.status, json, cookie: undefined };
        await sleep(150 * (attempt + 1));
        continue;
      }
      const set = res.headers.getSetCookie?.()[0];
      return { status: res.status, json, cookie: set?.split(';')[0], replayed: res.headers.get('idempotency-replayed') === 'true', attempts: attempt + 1 };
    } catch (err) {
      last = { status: 0, json: { code: 'NETWORK', message: String(err?.cause?.code ?? err?.name ?? err) } };
      if (Date.now() > faultUntil) unexpected.push({ at: Date.now() - T0, name, status: 0, json: last.json, attempt, fault: false });
      await sleep(250 * (attempt + 1));
    }
  }
  return { ...last, gaveUp: true };
}
let faultUntil = 0;

const problems = [];
const check = (ok, text, detail) => {
  if (ok) return;
  problems.push(detail === undefined ? text : `${text}: ${JSON.stringify(detail, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 900)}`);
};

// ---------------------------------------------------------------------------
// Identifiers (same algorithms as apps/api/src/test-support/test-identifiers.ts)
// ---------------------------------------------------------------------------
function nationalId(seed) {
  for (let n = seed; ; n += 1) {
    const b = String(100_000_000 + ((n * 7_919) % 899_999_999)).padStart(9, '0').slice(-9);
    let sum = 0;
    for (let i = 0; i < 9; i += 1) sum += Number(b[i]) * (10 - i);
    const r = sum % 11;
    const c = r < 2 ? r : 11 - r;
    if (c !== 0 && c !== 9) return `${b}${c}`;
  }
}
function card(seed) {
  const b = `603799${String(seed).padStart(9, '0')}`;
  let sum = 0;
  `${b}0`.split('').reverse().map(Number).forEach((d, i) => {
    let x = d;
    if (i % 2 === 1) {
      x *= 2;
      if (x > 9) x -= 9;
    }
    sum += x;
  });
  return `${b}${(10 - (sum % 10)) % 10}`;
}
function iban(seed) {
  const bban = `012${String(seed).padStart(19, '0')}`;
  return `IR${String(98n - (BigInt(`${bban}182700`) % 97n)).padStart(2, '0')}${bban}`;
}

// ---------------------------------------------------------------------------
// Seed: staff, settings, company stock, prices
// ---------------------------------------------------------------------------
const setting = (key, value, type) => q(`INSERT INTO settings (key, value_json, value_type, affects_money) VALUES ($1, $2::jsonb, $3, true)`, [key, JSON.stringify(value), type]);
async function provision(username, role) {
  const file = path.join(tmp, `${username}.cred`);
  await new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [path.join(api, 'dist', 'scripts', 'provision-staff.js')], {
      cwd: api,
      env: { ...baseEnv, DATABASE_URL: ownerUrl, STAFF_USERNAME: username, STAFF_DISPLAY_NAME: username, STAFF_ROLE: role, STAFF_ALLOW_CIDR: '127.0.0.1/32', CREDENTIALS_FILE: file },
      stdio: 'inherit',
    });
    p.on('exit', (c) => (c === 0 ? resolve() : reject(new Error(`provisioning ${username} failed`))));
  });
  const text = readFileSync(file, 'utf8');
  const password = /^password: (.*)$/m.exec(text)[1];
  const secret = new URL(/(otpauth:\S+)/.exec(text)[1]).searchParams.get('secret');
  return { username, password, secret, role, home: 0, ua: `scale-staff/${username}`, name: username };
}
async function staffLogin(s) {
  const totp = new TOTP({ secret: Secret.fromBase32(s.secret) }).generate();
  const res = await call(s, 'POST', '/v1/staff/auth/login', { username: s.username, password: s.password, totp });
  if (res.status !== 200) throw new Error(`staff login ${s.username}: ${res.status} ${JSON.stringify(res.json)}`);
  s.cookie = res.cookie;
  return s;
}
async function fundCompany(kind, unit, amount) {
  const [t, c] = await Promise.all([ledger.getCompanyAccountId(kind, unit), ledger.getCompanyAccountId('capital', unit)]);
  await ledger.postJournal({ idempotencyKey: uuidv7(), type: 'SCALE_FUND_COMPANY', actor: { type: 'system' }, lines: [
    { accountId: t, unit, side: 'debit', amount },
    { accountId: c, unit, side: 'credit', amount },
  ] });
}
const mids = { GOLD_750: 24_700_000n, EMAMI_COIN: 85_000_000n };
async function tick(instrument, mid) {
  mids[instrument] = mid;
  await q(`INSERT INTO price_ticks (instrument_code, source_code, mid_toman, observed_at) VALUES ($1, 'PRIMARY', $2, clock_timestamp())`, [instrument, mid.toString()]);
}

const report = { customers: CUSTOMERS, seconds: SECONDS, faults: FAULTS, scarce: SCARCE };
try {
  log(`database ${dbName}; logs in ${tmp}`);
  const session = [{ open: '00:00', close: '24:00' }];
  await setting('market.trading_hours', { timezone: 'Asia/Tehran', weekly: Object.fromEntries(['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'].map((d) => [d, session])), closedOnOfficialHolidays: false }, 'json');
  await setting('trading.desk_review_window_seconds', 10, 'integer');
  await setting('security.otp_resend_cooldown_seconds', 1, 'integer');
  await setting('hedging.policy', { backToBackAboveMg: 50000, targetMg: 10000000, bandMg: 10000000, maxLongMg: 60000000, maxShortMg: 60000000, maxExposureToman: 50000000000, maxOpenHours: 720 }, 'json');
  await setting('treasury.coin_target', { targetCoins: 1000, bandCoins: 1000 }, 'json');
  await setting('pricing.staleness_seconds', 30, 'integer');
  await fundCompany('vault_gold', 'XAU750_MG', SCARCE ? 120_000n : 4_000_000n);
  await fundCompany('vault_coin', 'EMAMI_PC', SCARCE ? 12n : 400n);
  await fundCompany('operating_bank', 'IRR', SCARCE ? 11_000_000_000n : 600_000_000_000n);

  const staffDefs = [['gm', 'GENERAL_MANAGER'], ['fin1', 'FINANCE'], ['fin2', 'FINANCE'], ['desk1', 'DESK'], ['desk2', 'DESK'], ['desk3', 'DESK']];
  const staff = {};
  await Promise.all(staffDefs.map(async ([u, r]) => (staff[u] = await provision(`scale.${u}`, r))));
  startApi(0);
  startApi(1);
  startWorker();
  await Promise.all([healthy(0), healthy(1)]);
  for (const s of Object.values(staff)) await staffLogin(s);
  await tick('GOLD_750', mids.GOLD_750);
  await tick('EMAMI_COIN', mids.EMAMI_COIN);
  const pub = await call(staff.gm, 'POST', '/v1/staff/pricing/publish', {});
  check(pub.status === 201, 'first publish failed', pub);
  log('stack is up');

  // -------------------------------------------------------------------------
  // Onboarding: SMS code, national ID, card, IBAN, all over HTTP
  // -------------------------------------------------------------------------
  const inbox = { ...staff.gm };
  async function onboard(n) {
    const c = { n, home: n % 2, ua: `scale-customer/${n}`, ip: `10.${1 + (n >> 8)}.${n & 255}.7`, name: `c${n}`, mobile: `+9891${String(10_000_000 + n).slice(-8)}`, orders: [], taps: [] };
    const otp = await call(c, 'POST', '/v1/auth/otp/request', { mobile: c.mobile }, { instance: c.home });
    if (otp.status !== 200) return check(false, 'otp request refused', otp);
    const seen = await call(inbox, 'GET', `/v1/staff/staging/sms-inbox?mobile=${encodeURIComponent(c.mobile)}`, undefined, { instance: c.home });
    const code = seen.json.messages?.[0]?.code;
    const v = await call(c, 'POST', '/v1/auth/otp/verify', { mobile: c.mobile, code });
    if (v.status !== 200) return check(false, 'otp verify refused', { v, seen: seen.status });
    c.cookie = v.cookie;
    c.id = v.json.customer.id;
    const l1 = await call(c, 'POST', '/v1/kyc/l1', { nationalId: nationalId(n * 31 + 1), birthDate: '1370/01/15' });
    check(l1.status === 201, 'kyc L1 failed', l1);
    c.card = card(n + 1);
    const cardRes = await call(c, 'POST', '/v1/bank-accounts', { kind: 'CARD', number: c.card });
    check(cardRes.status === 201, 'card refused', cardRes);
    const ibanRes = await call(c, 'POST', '/v1/bank-accounts', { kind: 'IBAN', number: iban(n + 1) });
    check(ibanRes.status === 201, 'iban refused', ibanRes);
    c.cardId = cardRes.json.instrument?.id;
    c.ibanId = ibanRes.json.instrument?.id;
    return c;
  }
  const customers = [];
  for (let i = 0; i < CUSTOMERS; i += 20) customers.push(...(await Promise.all(Array.from({ length: Math.min(20, CUSTOMERS - i) }, (_, k) => onboard(i + k + 1)))));
  const live = customers.filter(Boolean);
  // a third of them verified to level 3 (documents are reviewed by a person; not what is tested here)
  await q(`UPDATE customer_profiles SET kyc_level = 'L3' WHERE customer_id = ANY($1::uuid[])`, [live.filter((c) => c.n % 3 === 0).map((c) => c.id)]);
  const seed = SCARCE ? { mg: 20_000n, pc: 3n } : { mg: 0n, pc: 0n };
  if (SCARCE) {
    for (const c of live) {
      for (const [kind, unit, amount] of [['vault_gold', 'XAU750_MG', seed.mg], ['vault_coin', 'EMAMI_PC', seed.pc]]) {
        const [vault, wallet] = await Promise.all([ledger.getCompanyAccountId(kind, unit), ledger.getCustomerAccountId(c.id, 'available', unit)]);
        await ledger.postJournal({ idempotencyKey: uuidv7(), type: 'SCALE_FUND_CUSTOMER', actor: { type: 'system' }, lines: [
          { accountId: vault, unit, side: 'debit', amount },
          { accountId: wallet, unit, side: 'credit', amount },
        ] });
      }
    }
  }
  log(`${live.length} customers onboarded`);

  // -------------------------------------------------------------------------
  // Deposits: claims, then the statement, then two finance people approving at once
  // -------------------------------------------------------------------------
  const info = (await call(live[0], 'GET', '/v1/deposit/info')).json;
  const account = info.accounts[0];
  const deposits = [];
  await Promise.all(live.flatMap((c) => Array.from({ length: 2 }, async (_, k) => {
    const toman = BigInt(pick([60, 150, 299, 300, 301, 480, 900])) * 1_000_000n + BigInt(rnd(999_999));
    const d = { c, toman, trk: `DEP${String(c.n).padStart(4, '0')}${k}${rnd(900) + 100}`, kind: chance(0.08) ? 'missing' : chance(0.08) ? 'amount' : chance(0.12) ? 'hand' : 'good', at: new Date(Math.floor(Date.now() / 1000) * 1000) };
    const res = await call(c, 'POST', '/v1/deposits', { amountToman: toman.toString(), sourceCardId: c.cardId, receivingAccountId: account.id, trackingNumber: d.trk, paidAt: new Date().toISOString() });
    check(res.status === 201, 'deposit refused', res);
    d.id = res.json.deposit?.id;
    deposits.push(d);
  })));
  // someone else claims the same tracking number
  const thief = await call(live[1], 'POST', '/v1/deposits', { amountToman: '5000000', sourceCardId: live[1].cardId, receivingAccountId: account.id, trackingNumber: deposits[0].trk, paidAt: new Date().toISOString() });
  check(thief.status === 409, 'a tracking number was claimed twice', thief);
  const early = await call(staff.fin1, 'POST', `/v1/staff/deposits/${deposits[0].id}/approve`, {});
  check(early.status === 422, 'a deposit was approved before the statement', early);
  const csv = (rows) => ['tracking_number,amount_irr,occurred_at,counterparty_ref,company_iban', ...rows.map((d) => `${d.trk},${d.toman * 10n + (d.kind === 'amount' ? 10_000n : 0n)},${d.at.toISOString()},${d.c.card},${account.iban}`)].join('\n');
  // the same lines as a bank writes them: its own columns, Tehran time, grouped digits (P6-53)
  const tehran = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tehran', dateStyle: 'short', timeStyle: 'medium' });
  const mapping = { firstRow: 2, dateColumn: 0, timeColumn: null, trackingColumn: 2, amountColumn: 4, directionColumn: null, payerColumn: 5, currency: 'IRR' };
  const bankFile = (rows) => Buffer.from(['گردش حساب;;;;;', 'تاریخ;شرح;شماره پیگیری;بدهکار;بستانکار;کارت',
    ...rows.map((d) => `${tehran.format(d.at)};واریز;${d.trk};0;${(d.toman * 10n + (d.kind === 'amount' ? 10_000n : 0n)).toLocaleString('en-US')};${d.c.card}`)].join('\n'), 'utf8').toString('base64');
  const importBank = (s, rows) => call(s, 'POST', '/v1/staff/deposits/bank-file/import', { receivingAccountId: account.id, dataBase64: bankFile(rows), mapping });
  const lines = deposits.filter((d) => d.kind !== 'missing' && d.kind !== 'hand');
  const half = Math.ceil(lines.length / 2);
  const imports = await Promise.all([
    call(staff.fin1, 'POST', '/v1/staff/deposits/statements', { csv: csv(lines.slice(0, half + 10)) }),
    importBank(staff.fin2, lines.slice(half - 10)),
  ]);
  for (const r of imports) check(r.status === 201, 'statement import failed', r);
  check((imports[1].json.conflicts ?? []).length === 0, 'two imports of the same lines disagree', imports[1].json.conflicts);
  // not in any file yet: fin1 sees them in the bank's app and types them; fin1 may then never approve (P6-54, P6-55)
  const byHand = deposits.filter((d) => d.kind === 'hand');
  await Promise.all(byHand.map(async (d) => {
    const typed = { kind: 'TYPED', trackingNumber: d.trk, amountIrr: (d.toman * 10n).toString(), occurredAt: d.at.toISOString(), payerRef: d.c.card };
    const wrong = await call(staff.fin1, 'POST', `/v1/staff/deposits/${d.id}/bank-line`, { ...typed, amountIrr: (d.toman * 10n + 1n).toString() });
    check(wrong.status === 422, 'a hand-typed line with another amount was taken', wrong);
    const twice = await Promise.all([1, 2].map(() => call(staff.fin1, 'POST', `/v1/staff/deposits/${d.id}/bank-line`, typed)));
    check(twice.filter((r) => r.status === 200).length === 1, 'a hand-typed line was not recorded exactly once', twice);
  }));
  await Promise.all(deposits.map(async (d) => {
    // both press approve at the same moment; above the cap the two presses are the two signatures
    for (let round = 0; round < 3; round += 1) {
      await Promise.all([staff.fin1, staff.fin2, staff.gm].map((s) => call(s, 'POST', `/v1/staff/deposits/${d.id}/approve`, {})));
      const row = (await q(`SELECT state FROM deposits WHERE id = $1`, [d.id]))[0];
      if (row.state === 'APPROVED' || (d.kind !== 'good' && d.kind !== 'hand')) break;
    }
  }));
  for (const d of deposits) {
    const row = (await q(`SELECT state, statement_check, amount_irr, first_approved_by, approved_by, bank_line_by FROM deposits WHERE id = $1`, [d.id]))[0];
    check(d.kind === 'good' || d.kind === 'hand' ? row.state === 'APPROVED' : row.state !== 'APPROVED', `deposit of kind ${d.kind} ended ${row.state}`, row);
    if (row.state === 'APPROVED' && BigInt(row.amount_irr) > 3_000_000_000n) check(row.first_approved_by && row.first_approved_by !== row.approved_by, 'a large deposit had one approver', row);
    if (d.kind === 'hand') check(row.bank_line_by, 'a hand check left no name', row);
  }
  // the bank's file arrives later and confirms what was typed
  if (byHand.length > 0) {
    const late = await importBank(staff.fin2, byHand);
    check(late.json.confirmedManual === byHand.length && late.json.inserted === 0, 'the bank file did not confirm the hand-typed lines', late);
  }
  report.deposits = Object.fromEntries(['good', 'hand', 'amount', 'missing'].map((k) => [k, deposits.filter((d) => d.kind === k).length]));
  log(`${deposits.length} deposits handled`);

  // -------------------------------------------------------------------------
  // The storm
  // -------------------------------------------------------------------------
  const stopAt = Date.now() + SECONDS * 1000;
  const running = () => Date.now() < stopAt;
  const submitted = new Map();
  let usedQuote = null;
  async function trader(c) {
    while (running()) {
      await sleep(rnd(220));
      const roll = Math.random();
      if (roll < 0.06) {
        await withdraw(c);
        continue;
      }
      if (roll < 0.16) {
        await Promise.all([call(c, 'GET', '/v1/wallet'), call(c, 'GET', '/v1/orders'), call(c, 'GET', '/v1/transactions')]);
        continue;
      }
      const instrument = chance(0.75) ? 'GOLD_750' : 'EMAMI_COIN';
      const side = chance(SCARCE ? 0.3 : 0.6) ? 'BUY' : 'SELL';
      const body = side === 'BUY' && chance(0.5) && instrument === 'GOLD_750'
        ? { instrument, side, inputMode: 'TOMAN', amountToman: String(1_000_000 + rnd(140_000_000)) }
        : { instrument, side, inputMode: 'QUANTITY', quantity: instrument === 'GOLD_750' ? String(chance(0.85) ? 100 + rnd(4_900) : 5_001 + rnd(9_000)) : String(1 + rnd(2)) };
      const quote = await call(c, 'POST', '/v1/quotes', body);
      if (quote.status !== 201) continue;
      const id = quote.json.quote.id;
      if (chance(0.05)) await sleep(400); // a person hesitates
      const key = uuidv7();
      const tries = [call(c, 'POST', '/v1/orders', { quoteId: id }, { key })];
      if (chance(0.2)) tries.push(call(c, 'POST', '/v1/orders', { quoteId: id }, { key })); // double tap
      if (chance(0.1)) tries.push(call(c, 'POST', '/v1/orders', { quoteId: id })); // second tab, own key
      if (usedQuote && chance(0.05)) {
        const theft = await call(c, 'POST', '/v1/orders', { quoteId: usedQuote.id });
        check(theft.gaveUp || theft.status === 404 || theft.status === 409, 'someone used a quote that was not live for them', theft);
      }
      const done = await Promise.all(tries);
      if (done.some((r) => r.json?.code === 'INSUFFICIENT_CAPACITY')) refusals.atOnce += 1;
      const ids = new Set(done.filter((r) => r.status === 201).map((r) => r.json.order.id));
      check(ids.size <= 1, 'one quote made two orders', [...ids]);
      for (const r of done) if (r.status === 201) submitted.set(r.json.order.id, { c, total: r.json.order.totalIrr, quote: quote.json.quote });
      usedQuote = { id, c };
    }
  }
  async function withdraw(c) {
    const amountToman = String(1_000_000 + rnd(40_000_000));
    const otp = await call(c, 'POST', '/v1/withdrawals/otp', { amountToman, ibanId: c.ibanId }, { instance: c.home });
    if (otp.status !== 200) return;
    const code = (await call(inbox, 'GET', `/v1/staff/staging/sms-inbox?mobile=${encodeURIComponent(c.mobile)}`, undefined, { instance: c.home })).json.messages?.[0]?.code;
    if (!code) return;
    const body = { amountToman, ibanId: c.ibanId, challengeId: otp.json.challengeId, code };
    const key = uuidv7();
    const [a, b] = await Promise.all([call(c, 'POST', '/v1/withdrawals', body, { key }), chance(0.3) ? call(c, 'POST', '/v1/withdrawals', body) : null]);
    const ok = [a, b].filter((r) => r?.status === 201);
    check(ok.length <= 1, 'one code made two withdrawals');
    if (ok[0] && chance(0.3)) await call(c, 'POST', `/v1/withdrawals/${ok[0].json.withdrawal.id}/cancel`, {});
  }
  const refusals = (report.refusals = { atOnce: 0, floor: 0 });
  async function desk(s) {
    while (running()) {
      const queue = await call(s, 'GET', '/v1/staff/desk');
      const open = (queue.json.desk?.orders ?? []).filter((o) => o.state === 'PENDING_REVIEW' || o.state === 'MANUAL_REVIEW');
      if (open.length === 0) {
        await sleep(150);
        continue;
      }
      const o = pick(open.slice(0, 6)); // several people reach for the same orders
      const claimed = o.state === 'MANUAL_REVIEW' || (await call(s, 'POST', `/v1/staff/desk/${o.id}/claim`, {})).status === 200;
      if (!claimed) continue;
      if (chance(0.1)) continue; // walks away: the deadline must expire it
      await sleep(rnd(250));
      // at the cash floor they press approve as well; the server must refuse them (P6-60)
      const act = chance(0.75) ? ['approve', {}] : ['reject', { reason: 'PRICE_MOVE' }];
      const r = await call(s, 'POST', `/v1/staff/desk/${o.id}/${act[0]}`, act[1]);
      if (act[0] === 'approve' && chance(0.15)) await call(s, 'POST', `/v1/staff/desk/${o.id}/approve`, {}); // pressed again
      if (r.status === 400) check(false, 'the desk request was malformed', r);
      if (r.json?.code === 'BELOW_CASH_FLOOR' || r.json?.code === 'FREE_LIQUIDITY_INSUFFICIENT') refusals.floor += 1;
    }
  }
  async function market() {
    while (running()) {
      const instrument = chance(0.7) ? 'GOLD_750' : 'EMAMI_COIN';
      const move = BigInt(rnd(13) - 6) * (mids[instrument] / 1000n); // up to 0.6% a step
      const base = instrument === 'GOLD_750' ? 24_700_000n : 85_000_000n;
      let next = mids[instrument] + move;
      if (next > (base * 103n) / 100n || next < (base * 97n) / 100n) next = base;
      await tick(instrument, next);
      if (chance(0.6)) await call(staff.gm, 'POST', '/v1/staff/pricing/publish', { instrument });
      await sleep(700);
    }
  }
  async function payouts(s) {
    while (running()) {
      const rows = (await call(s, 'GET', '/v1/staff/withdrawals?group=pending')).json.withdrawals ?? [];
      for (const w of rows.slice(0, 8)) {
        if (!running()) break;
        if (w.state === 'ON_HOLD') await call(s, 'POST', `/v1/staff/withdrawals/${w.id}/release`, {});
        else if (chance(0.15)) await call(s, 'POST', `/v1/staff/withdrawals/${w.id}/return`, { reason: 'شبا نامعتبر' });
        else await call(s, 'POST', `/v1/staff/withdrawals/${w.id}/pay`, { trackingNumber: `PAY${w.id.slice(-12)}` });
      }
      await sleep(400);
    }
  }
  async function faults() {
    if (!FAULTS) return;
    await sleep(SECONDS * 300);
    log('FAULT: every application database connection is cut');
    faultUntil = Date.now() + 4_000;
    await q(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = 'sharghi_app' AND datname = $1`, [dbName]);
    await sleep(SECONDS * 250);
    log('FAULT: one API process and the worker are killed');
    faultUntil = Date.now() + 15_000;
    kill('api1');
    kill('worker');
    await sleep(3_000);
    startApi(1);
    startWorker();
    await healthy(1);
    faultUntil = Date.now() + 1_000;
    log('restarted');
  }
  /** Company limits hold at every moment, not only at the end. */
  const floor = 10_000_000_000n; // treasury.floors.freeLiquidityToman (default) in Rial
  let lowest = null;
  let broken = false;
  async function watch() {
    while (running()) {
      const free = freeLiquidity(await ledger.cashPosition(db));
      if (lowest === null || free < lowest) lowest = free;
      if (free < floor && !broken) check(false, 'sales took company cash below its floor', free);
      broken ||= free < floor;
      for (const r of await q(`SELECT a.unit, sum(b.balance) FILTER (WHERE a.owner_type='company' AND a.kind IN ('vault_gold','vault_coin')) AS vault, sum(b.balance) FILTER (WHERE a.owner_type='customer') AS owed
        FROM ledger_accounts a JOIN ledger_account_balances b ON b.account_id=a.id WHERE a.unit <> 'IRR' GROUP BY 1`)) check(BigInt(r.vault) >= BigInt(r.owed ?? 0), 'the vault was oversold during the storm', r);
      await sleep(120);
    }
    report.lowestFreeCashIrr = lowest;
  }
  log('the storm starts');
  await Promise.all([watch(), ...live.map(trader), desk(staff.desk1), desk(staff.desk2), desk(staff.desk3), payouts(staff.fin1), payouts(staff.fin2), market(), faults()]);
  log(`the storm ends; ${submitted.size} orders accepted`);

  // everything still open runs into its deadline; events drain
  for (let i = 0; i < 40; i += 1) {
    const [o] = await q(`SELECT count(*)::int AS n FROM orders WHERE state IN ('PENDING_REVIEW', 'CLAIMED')`);
    const [e] = await q(`SELECT count(*)::int AS n FROM outbox_events WHERE published_at IS NULL`);
    if (o.n === 0 && e.n === 0) break;
    if (i === 39) check(false, 'work left over after 20 s', { orders: o.n, events: e.n });
    await sleep(500);
  }

  // -------------------------------------------------------------------------
  // Proof: recompute everything
  // -------------------------------------------------------------------------
  check((await ledger.verifyBalances()).length === 0, 'cached balances differ from their entries');
  for (const r of await q('SELECT * FROM ledger_unit_sums()')) check(BigInt(r.net) === 0n, 'a unit does not net to zero', r);
  const wrongWallets = await q(`
    WITH o AS (
      SELECT customer_id,
        sum(CASE WHEN side='BUY' AND state='COMPLETED' THEN -total_irr WHEN side='SELL' AND state='COMPLETED' THEN total_irr
                 WHEN side='BUY' AND state IN ('PENDING_REVIEW','CLAIMED','APPROVING','MANUAL_REVIEW') THEN -total_irr ELSE 0 END) AS irr,
        sum(CASE WHEN instrument_code<>'GOLD_750' THEN 0 WHEN side='BUY' AND state='COMPLETED' THEN quantity
                 WHEN side='SELL' AND state IN ('COMPLETED','PENDING_REVIEW','CLAIMED','APPROVING','MANUAL_REVIEW') THEN -quantity ELSE 0 END) AS mg,
        sum(CASE WHEN instrument_code='GOLD_750' THEN 0 WHEN side='BUY' AND state='COMPLETED' THEN quantity
                 WHEN side='SELL' AND state IN ('COMPLETED','PENDING_REVIEW','CLAIMED','APPROVING','MANUAL_REVIEW') THEN -quantity ELSE 0 END) AS pc,
        sum(CASE WHEN side='BUY' AND state IN ('PENDING_REVIEW','CLAIMED','APPROVING','MANUAL_REVIEW') THEN total_irr ELSE 0 END) AS held
      FROM orders GROUP BY 1),
    d AS (SELECT customer_id, sum(amount_irr) AS irr FROM deposits WHERE state='APPROVED' GROUP BY 1),
    w AS (SELECT customer_id, sum(CASE WHEN state IN ('RETURNED','CANCELLED') THEN 0 ELSE amount_irr END) AS irr,
                 sum(CASE WHEN state IN ('REQUESTED','ON_HOLD','READY','SECOND_APPROVAL') THEN amount_irr ELSE 0 END) AS held FROM withdrawals GROUP BY 1),
    b AS (SELECT a.owner_id AS customer_id,
        sum(bal.balance) FILTER (WHERE a.kind='available' AND a.unit='IRR') AS irr,
        sum(bal.balance) FILTER (WHERE a.kind='reserved_order' AND a.unit='IRR') AS held,
        sum(bal.balance) FILTER (WHERE a.kind='reserved_withdrawal') AS wheld,
        sum(bal.balance) FILTER (WHERE a.kind='available' AND a.unit='XAU750_MG') AS mg,
        sum(bal.balance) FILTER (WHERE a.kind='available' AND a.unit='EMAMI_PC') AS pc
      FROM ledger_accounts a JOIN ledger_account_balances bal ON bal.account_id=a.id WHERE a.owner_type='customer' GROUP BY 1)
    SELECT b.*, d.irr AS dep, o.irr AS ord, w.irr AS wd FROM b LEFT JOIN o USING (customer_id) LEFT JOIN d USING (customer_id) LEFT JOIN w USING (customer_id)
     WHERE b.irr <> coalesce(d.irr,0)+coalesce(o.irr,0)-coalesce(w.irr,0) OR b.held <> coalesce(o.held,0) OR b.wheld <> coalesce(w.held,0)
        OR b.mg <> coalesce(o.mg,0) + $1 OR b.pc <> coalesce(o.pc,0) + $2 OR b.irr < 0 OR b.mg < 0 OR b.pc < 0`, [seed.mg.toString(), seed.pc.toString()]);
  check(wrongWallets.length === 0, 'customer wallets differ from their orders, deposits and withdrawals', wrongWallets);
  const badJournals = await q(`
    SELECT o.id, o.state, count(*) FILTER (WHERE j.type='HOLD_ORDER') AS holds, count(*) FILTER (WHERE j.type LIKE 'ORDER_%') AS settled, count(*) FILTER (WHERE j.type='RELEASE_ORDER') AS released
      FROM orders o LEFT JOIN ledger_journals j ON j.causation_type='order' AND j.causation_id=o.id::text GROUP BY 1,2
    HAVING count(*) FILTER (WHERE j.type='HOLD_ORDER') <> 1
        OR count(*) FILTER (WHERE j.type LIKE 'ORDER_%') <> (o.state='COMPLETED')::int
        OR count(*) FILTER (WHERE j.type='RELEASE_ORDER') <> (o.state IN ('REJECTED','EXPIRED','FAILED'))::int`);
  check(badJournals.length === 0, 'orders without exactly one hold and one outcome', badJournals.slice(0, 3));
  const cover = await q(`SELECT a.unit, sum(b.balance) FILTER (WHERE a.owner_type='company' AND a.kind IN ('vault_gold','vault_coin')) AS vault, sum(b.balance) FILTER (WHERE a.owner_type='customer') AS owed
    FROM ledger_accounts a JOIN ledger_account_balances b ON b.account_id=a.id WHERE a.unit <> 'IRR' GROUP BY 1`);
  report.metal = cover;
  report.whyReviewed = Object.fromEntries((await q(`SELECT o.side||' '||f AS k, count(*)::int AS n FROM orders o, jsonb_object_keys(o.risk_flags) f WHERE f <> 'adverseMovePpm' GROUP BY 1 ORDER BY 2 DESC`)).map((r) => [r.k, r.n]));
  for (const r of cover) check(BigInt(r.vault) >= BigInt(r.owed), 'the vault is oversold', r);
  const [fee] = await q(`SELECT (SELECT coalesce(sum(fee_irr),0) FROM orders WHERE state='COMPLETED') AS orders, (SELECT b.balance FROM ledger_accounts a JOIN ledger_account_balances b ON b.account_id=a.id WHERE a.kind='fee_revenue' AND a.unit='IRR') AS ledger`);
  check(BigInt(fee.orders) === BigInt(fee.ledger), 'commission income differs from the orders', fee);
  const overLimit = await q(`SELECT o.customer_id, p.kyc_level, sum(o.total_irr) AS total FROM orders o JOIN customer_profiles p USING (customer_id)
     WHERE o.side='BUY' AND o.state NOT IN ('REJECTED','EXPIRED','FAILED') GROUP BY 1,2 HAVING sum(o.total_irr) > CASE p.kyc_level WHEN 'L3' THEN 100000000000 ELSE 20000000000 END`);
  check(overLimit.length === 0, 'a daily buy limit was exceeded', overLimit);
  const wrongPrice = await q(`SELECT o.id FROM orders o JOIN quotes x ON x.id=o.quote_id JOIN published_prices pp ON pp.id=x.published_price_id
     WHERE o.locked_price_toman <> x.locked_price_toman OR o.total_irr <> x.total_irr OR x.locked_price_toman <> CASE o.side WHEN 'BUY' THEN pp.customer_buy_toman ELSE pp.customer_sell_toman END
        OR o.created_at > x.expires_at OR x.created_at - pp.published_at > interval '31 seconds'`);
  check(wrongPrice.length === 0, 'orders at a price that was not the live one', wrongPrice.length);
  const known = new Set((await q('SELECT id FROM orders')).map((r) => r.id));
  for (const [id] of submitted) check(known.has(id), 'the customer was told an order exists but it does not', id);
  const [orphan] = await q(`SELECT count(*)::int AS n FROM orders`);
  report.ordersUnknownToCustomer = orphan.n - submitted.size;
  const stuck = await q(`SELECT state, count(*)::int AS n FROM orders WHERE state IN ('APPROVING','CLAIMED','PENDING_REVIEW') GROUP BY 1`);
  check(stuck.length === 0, 'orders are stuck', stuck);
  const parked = await q(`SELECT type, last_error, count(*)::int AS n FROM outbox_events WHERE published_at IS NULL GROUP BY 1,2 LIMIT 5`);
  check(parked.length === 0, 'events were never delivered', parked);
  const [chain] = await q('SELECT audit_verify_chain() AS broken');
  check(chain.broken === null, 'the audit chain is broken', chain);
  for (const c of crashes) check(false, c);
  const real = unexpected.filter((u) => !u.fault);
  const groups = {};
  for (const u of real) groups[`${u.name} -> ${u.status} ${u.json.code ?? u.json.message ?? ''}`] = (groups[`${u.name} -> ${u.status} ${u.json.code ?? u.json.message ?? ''}`] ?? 0) + 1;
  check(real.length === 0, 'server errors outside the injected faults', groups);

  report.states = Object.fromEntries((await q(`SELECT side||' '||instrument_code||' '||state AS k, count(*)::int AS n FROM orders GROUP BY 1 ORDER BY 1`)).map((r) => [r.k, r.n]));
  report.auto = (await q(`SELECT auto_approved, count(*)::int AS n FROM orders GROUP BY 1`)).map((r) => `${r.auto_approved}: ${r.n}`);
  report.withdrawals = Object.fromEntries((await q(`SELECT state, count(*)::int AS n FROM withdrawals GROUP BY 1`)).map((r) => [r.state, r.n]));
  report.journals = (await q('SELECT count(*)::int AS n FROM ledger_journals'))[0].n;
  report.deadlocks = (await q('SELECT deadlocks FROM pg_stat_database WHERE datname = $1', [dbName]))[0].deadlocks;
  report.duringFaults = unexpected.length - real.length;
  report.ordersPerSecond = +(orphan.n / SECONDS).toFixed(1);
} catch (err) {
  problems.push(`the run stopped: ${err?.stack ?? err}`);
} finally {
  for (const name of [...children.keys()]) kill(name);
  await sleep(500);
}

const byName = new Map();
for (const m of ms) byName.set(m.name, [...(byName.get(m.name) ?? []), m.took]);
report.latencyMs = Object.fromEntries([...byName].filter(([, v]) => v.length >= 20).map(([k, v]) => {
  v.sort((a, b) => a - b);
  const p = (x) => Math.round(v[Math.min(v.length - 1, Math.floor(v.length * x))]);
  return [k, `n=${v.length} p50=${p(0.5)} p95=${p(0.95)} max=${p(1)}`];
}));
report.answers = Object.fromEntries(stats);
report.problems = problems;
const out = process.env.SCALE_REPORT ?? path.join(tmp, 'report.json');
writeFileSync(out, JSON.stringify(report, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2));
console.log(JSON.stringify(report, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2));
console.log(problems.length === 0 ? '\nPASS: every balance is explained' : `\nFAIL: ${problems.length} problem(s)`);
await db.destroy();
if (process.env.SCALE_KEEP_DB !== '1') await admin.query(`DROP DATABASE "${dbName}" WITH (FORCE)`);
await admin.end();
if (problems.length === 0) rmSync(tmp, { recursive: true, force: true });
process.exit(problems.length === 0 ? 0 : 1);
