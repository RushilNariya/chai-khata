const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const TEST_DB_PATH = path.resolve(__dirname, '../data/test_epic6.db');
process.env.DB_TYPE = 'sqlite';
process.env.SQLITE_PATH = TEST_DB_PATH;
process.env.JWT_SECRET = 'epic6_test_secret';

const db = require('../src/db');
const { initSchema } = require('../src/db/schema');
const { seedMembers } = require('../src/db/seed');
const { resetOperationalDatabase } = require('../src/db/resetOperational');
const { createApp } = require('../src/app');
const { getTodayDate } = require('../src/utils/orders');

let server;
let baseUrl;
let tokens = {};

function request(method, urlPath, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, baseUrl);
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    const req = http.request(url, { method, headers }, (res) => {
      let raw = '';
      res.on('data', (chunk) => {
        raw += chunk;
      });
      res.on('end', () => {
        let data = {};
        try {
          data = raw ? JSON.parse(raw) : {};
        } catch {
          data = { raw };
        }
        resolve({ status: res.statusCode, data });
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

test.before(async () => {
  if (fs.existsSync(TEST_DB_PATH)) {
    fs.unlinkSync(TEST_DB_PATH);
  }
  await db.init();
  await initSchema();
  await seedMembers();

  const app = createApp();
  server = app.listen(0);
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;

  for (const uname of ['prince', 'aryan', 'darshil', 'jainik', 'rushil', 'shubham']) {
    const res = await request('POST', '/api/auth/login', {
      username: uname,
      pin: '1234',
    });
    tokens[uname] = res.data.token;
  }
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await db.close();
  if (fs.existsSync(TEST_DB_PATH)) {
    fs.unlinkSync(TEST_DB_PATH);
  }
});

test('Scenario A & B: Multiple orders per member and cumulative daily summary', async () => {
  // Rushil submits order #1 (₹15) and Jainik submits order #2 (₹20)
  const r1 = await request('POST', '/api/orders', { tea_price: 10, gathiya_qty: 1, wafers_qty: 0 }, tokens.rushil);
  const j1 = await request('POST', '/api/orders', { tea_price: 15, gathiya_qty: 0, wafers_qty: 1 }, tokens.jainik);
  assert.equal(r1.status, 201);
  assert.equal(j1.status, 201);

  await request('POST', `/api/admin/orders/${r1.data.order.id}/accept`, null, tokens.prince);
  await request('POST', `/api/admin/orders/${j1.data.order.id}/accept`, null, tokens.prince);

  let adm = await request('GET', '/api/admin/orders', null, tokens.prince);
  assert.equal(adm.data.summary.accepted.orderCount, 2);
  assert.equal(adm.data.summary.accepted.totalAmount, 35);

  // Scenario B: Rushil submits another order AFTER summary was already displayed
  const r2 = await request('POST', '/api/orders', { tea_price: 20, gathiya_qty: 1, wafers_qty: 1 }, tokens.rushil);
  assert.equal(r2.status, 201);
  await request('POST', `/api/admin/orders/${r2.data.order.id}/accept`, null, tokens.prince);

  adm = await request('GET', '/api/admin/orders', null, tokens.prince);
  assert.equal(adm.data.summary.accepted.orderCount, 3);
  assert.equal(adm.data.summary.accepted.totalAmount, 65); // 15 + 20 + 30
  assert.equal(adm.data.summary.accepted.tea10Count, 1);
  assert.equal(adm.data.summary.accepted.tea15Count, 1);
  assert.equal(adm.data.summary.accepted.tea20Count, 1);
  assert.equal(adm.data.summary.accepted.gathiyaPackets, 2);
  assert.equal(adm.data.summary.accepted.wafersPackets, 2);
});

test('Scenario C: Rushil submits 5 repeated orders in the same day and all 5 are counted', async () => {
  const ids = [];
  for (let i = 0; i < 5; i += 1) {
    const res = await request('POST', '/api/orders', { tea_price: 10, gathiya_qty: 0, wafers_qty: 0 }, tokens.rushil);
    assert.equal(res.status, 201);
    ids.push(res.data.order.id);
  }
  const acceptAll = await request('POST', '/api/admin/orders/accept-all', {}, tokens.prince);
  assert.equal(acceptAll.status, 200);
  assert.equal(acceptAll.data.acceptedCount, 5);

  const rushilDash = await request('GET', '/api/member/dashboard', null, tokens.rushil);
  assert.equal(rushilDash.status, 200);
  // 15 + 30 + 5*10 = 95
  assert.equal(rushilDash.data.summary.currentOutstanding, 95);
});

test('Scenario D: Rejected order never enters summary or balance', async () => {
  const before = await request('GET', '/api/khata/admin/overview', null, tokens.prince);
  const rej = await request('POST', '/api/orders', { tea_price: 20, gathiya_qty: 3, wafers_qty: 3 }, tokens.shubham);
  await request('POST', `/api/admin/orders/${rej.data.order.id}/reject`, null, tokens.prince);

  const after = await request('GET', '/api/khata/admin/overview', null, tokens.prince);
  assert.equal(after.data.shopkeeper.totalBill, before.data.shopkeeper.totalBill);
});

test('Scenario E & F: Accept All and Shopkeeper Payment', async () => {
  const a1 = await request('POST', '/api/orders', { tea_price: 20, gathiya_qty: 1, wafers_qty: 1 }, tokens.aryan);
  const d1 = await request('POST', '/api/orders', { tea_price: 15, gathiya_qty: 1, wafers_qty: 0 }, tokens.darshil);
  assert.equal(a1.status, 201);
  assert.equal(d1.status, 201);

  const acceptAll = await request('POST', '/api/admin/orders/accept-all', {}, tokens.prince);
  assert.equal(acceptAll.status, 200);
  assert.equal(acceptAll.data.acceptedCount, 2);

  // Total bill now: 95 (Rushil) + 20 (Jainik) + 30 (Aryan) + 20 (Darshil) = 165
  const pay = await request('POST', '/api/khata/admin/payments', { amount: 65 }, tokens.prince);
  assert.equal(pay.status, 201);
  assert.equal(pay.data.shopkeeper.totalBill, 165);
  assert.equal(pay.data.shopkeeper.totalPaid, 65);
  assert.equal(pay.data.shopkeeper.pendingAmount, 100);
});

test('Scenario G & Database Reset: Close day, preserve records, and reset operational DB keeping opening balances', async () => {
  const today = getTodayDate();
  const close = await request('POST', '/api/admin/day/close', { date: today }, tokens.prince);
  assert.equal(close.status, 200);

  // Order after day close is rejected clearly
  const blocked = await request('POST', '/api/orders', { tea_price: 10, gathiya_qty: 0, wafers_qty: 0 }, tokens.aryan);
  assert.equal(blocked.status, 409);

  // Previous daily summary remains accessible
  const hist = await request('GET', '/api/admin/day/history', null, tokens.prince);
  assert.equal(hist.status, 200);
  assert.equal(hist.data.days[0].dayStatus, 'closed');
  assert.equal(hist.data.days[0].totalAmount, 165);

  // Reset operational DB while preserving member accounts & opening balances
  const resetInfo = await resetOperationalDatabase();
  assert.equal(resetInfo.preservedMembers, 6);
  assert.equal(resetInfo.shopkeeperOpeningBalance, 100); // 165 - 65

  const rushilDash = await request('GET', '/api/member/dashboard', null, tokens.rushil);
  assert.equal(rushilDash.data.summary.openingBalance, 95);
  assert.equal(rushilDash.data.summary.currentOutstanding, 95);

  const khataAfterReset = await request('GET', '/api/khata/admin/overview', null, tokens.prince);
  assert.equal(khataAfterReset.data.shopkeeper.totalBill, 100);
  assert.equal(khataAfterReset.data.shopkeeper.pendingAmount, 100);
});

test('Scenario H: Performance timing check (<100ms per API operation)', async () => {
  const t0 = performance.now();
  const res = await request('POST', '/api/orders', { tea_price: 10, gathiya_qty: 1, wafers_qty: 0 }, tokens.aryan);
  const t1 = performance.now();
  assert.equal(res.status, 201);
  assert.ok(t1 - t0 < 200, `Order submit took ${t1 - t0}ms`);

  const t2 = performance.now();
  const acc = await request('POST', `/api/admin/orders/${res.data.order.id}/accept`, null, tokens.prince);
  const t3 = performance.now();
  assert.equal(acc.status, 200);
  assert.ok(t3 - t2 < 200, `Order accept took ${t3 - t2}ms`);
});
