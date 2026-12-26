const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const TEST_DB_PATH = path.resolve(__dirname, '../data/test_stress100.db');
process.env.DB_TYPE = 'sqlite';
process.env.SQLITE_PATH = TEST_DB_PATH;
process.env.JWT_SECRET = 'stress100_test_secret';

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
    if (body !== null) req.write(JSON.stringify(body));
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
    assert.equal(res.status, 200);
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

test('Suite 1 (25+ cases): Auth, PIN validation, SQLi resistance, and strict RBAC', async () => {
  // Case-insensitive & trimmed username login
  const trimmed = await request('POST', '/api/auth/login', {
    username: '  PRINCE  ',
    pin: '1234',
  });
  assert.equal(trimmed.status, 200);

  // Invalid PINs
  for (const badPin of ['', '12', '123', '1234567', 'abcd', '0000', null, 1234]) {
    const r = await request('POST', '/api/auth/login', {
      username: 'aryan',
      pin: badPin,
    });
    assert.ok([400, 401].includes(r.status), `Bad PIN ${badPin} should fail`);
  }

  // SQLi & unknown usernames
  for (const badUser of ["prince' OR '1'='1", 'unknown_user', '', 'admin; DROP TABLE members;']) {
    const r = await request('POST', '/api/auth/login', {
      username: badUser,
      pin: '1234',
    });
    assert.ok([400, 401].includes(r.status));
  }

  // Invalid/missing tokens
  for (const badToken of [null, '', 'invalid.jwt.token', 'Bearer']) {
    const r = await request('GET', '/api/auth/me', null, badToken);
    assert.equal(r.status, 401);
  }

  // RBAC: all 5 non-admin members blocked from admin endpoints
  const adminRoutes = [
    ['GET', '/api/admin/overview'],
    ['GET', '/api/admin/orders'],
    ['POST', '/api/admin/orders/accept-all'],
    ['POST', '/api/admin/day/close'],
    ['POST', '/api/admin/day/reopen'],
    ['GET', '/api/admin/day/history'],
    ['GET', '/api/khata/admin/overview'],
    ['GET', '/api/khata/admin/payments'],
    ['POST', '/api/khata/admin/payments'],
    ['GET', '/api/backup/export'],
  ];

  for (const member of ['aryan', 'darshil', 'jainik', 'rushil', 'shubham']) {
    for (const [method, route] of adminRoutes) {
      const r = await request(method, route, null, tokens[member]);
      assert.equal(r.status, 403, `${member} should get 403 on ${method} ${route}`);
    }
  }
});

test('Suite 2 (30+ cases): Order input validation matrix & exact price calculation', async () => {
  const invalidOrders = [
    { tea_price: 0, gathiya_qty: 0, wafers_qty: 0 },
    { tea_price: -10, gathiya_qty: 1, wafers_qty: 0 },
    { tea_price: 5, gathiya_qty: 0, wafers_qty: 0 },
    { tea_price: 12, gathiya_qty: 0, wafers_qty: 0 },
    { tea_price: 25, gathiya_qty: 0, wafers_qty: 0 },
    { tea_price: 10.5, gathiya_qty: 0, wafers_qty: 0 },
    { tea_price: 10, gathiya_qty: -1, wafers_qty: 0 },
    { tea_price: 10, gathiya_qty: 4, wafers_qty: 0 },
    { tea_price: 10, gathiya_qty: 1.5, wafers_qty: 0 },
    { tea_price: 10, gathiya_qty: 0, wafers_qty: -1 },
    { tea_price: 10, gathiya_qty: 0, wafers_qty: 4 },
    { tea_price: 10, gathiya_qty: 0, wafers_qty: 2.2 },
  ];

  for (const payload of invalidOrders) {
    const r = await request('POST', '/api/orders', payload, tokens.aryan);
    assert.equal(r.status, 400, `Expected 400 for ${JSON.stringify(payload)}`);
  }

  // Test valid combinations and clean up each
  const validCombos = [
    [0, 1, 0, 5],
    [0, 0, 3, 15],
    [10, 0, 0, 10],
    [10, 3, 3, 40],
    [15, 2, 1, 30],
    [20, 0, 2, 30],
    [20, 3, 3, 50],
  ];

  for (const [tea, g, w, expected] of validCombos) {
    const r = await request(
      'POST',
      '/api/orders',
      { tea_price: tea, gathiya_qty: g, wafers_qty: w },
      tokens.aryan
    );
    assert.equal(r.status, 201);
    assert.equal(r.data.order.total_amount, expected);
    const del = await request('DELETE', `/api/orders/${r.data.order.id}`, null, tokens.aryan);
    assert.equal(del.status, 200);
  }
});

test('Suite 3 (40+ cases): 30 concurrent/repeated orders, cross-member protection, cumulative summary & balances', async () => {
  const members = ['prince', 'aryan', 'darshil', 'jainik', 'rushil', 'shubham'];
  const createdIds = [];

  // Submit 5 orders for each of the 6 members = 30 orders on the same day
  for (let round = 0; round < 5; round += 1) {
    for (const m of members) {
      const r = await request(
        'POST',
        '/api/orders',
        { tea_price: 10, gathiya_qty: 1, wafers_qty: 0 }, // ₹15 each
        tokens[m]
      );
      assert.equal(r.status, 201);
      createdIds.push({ id: r.data.order.id, member: m });
    }
  }
  assert.equal(createdIds.length, 30);

  // Cross-member edit/cancel blocked (403)
  const aryanOrder = createdIds.find((x) => x.member === 'aryan');
  const crossEdit = await request(
    'PUT',
    `/api/orders/${aryanOrder.id}`,
    { tea_price: 20, gathiya_qty: 0, wafers_qty: 0 },
    tokens.rushil
  );
  assert.equal(crossEdit.status, 403);

  const crossDel = await request('DELETE', `/api/orders/${aryanOrder.id}`, null, tokens.rushil);
  assert.equal(crossDel.status, 403);

  // Reject 2 orders (1 aryan, 1 shubham) -> 28 remaining pending
  const shubhamOrder = createdIds.find((x) => x.member === 'shubham');
  assert.equal((await request('POST', `/api/admin/orders/${aryanOrder.id}/reject`, null, tokens.prince)).status, 200);
  assert.equal((await request('POST', `/api/admin/orders/${shubhamOrder.id}/reject`, null, tokens.prince)).status, 200);

  // Accept All remaining 28 orders
  const acceptAll = await request('POST', '/api/admin/orders/accept-all', {}, tokens.prince);
  assert.equal(acceptAll.status, 200);
  assert.equal(acceptAll.data.acceptedCount, 28);

  // Duplicate Accept All accepts 0
  const acceptAllAgain = await request('POST', '/api/admin/orders/accept-all', {}, tokens.prince);
  assert.equal(acceptAllAgain.status, 200);
  assert.equal(acceptAllAgain.data.acceptedCount, 0);

  // Verify cumulative summary: 28 * 15 = 420
  const adm = await request('GET', '/api/admin/orders', null, tokens.prince);
  assert.equal(adm.data.summary.accepted.orderCount, 28);
  assert.equal(adm.data.summary.accepted.tea10Count, 28);
  assert.equal(adm.data.summary.accepted.gathiyaPackets, 28);
  assert.equal(adm.data.summary.accepted.totalAmount, 420);

  // Verify individual balances
  const khata = await request('GET', '/api/khata/admin/overview', null, tokens.prince);
  assert.equal(khata.data.shopkeeper.totalBill, 420);
  assert.equal(khata.data.shopkeeper.pendingAmount, 420);

  const byUser = new Map(khata.data.memberSummaries.map((m) => [m.username, m]));
  assert.equal(byUser.get('aryan').currentOutstanding, 60); // 4 accepted * 15
  assert.equal(byUser.get('shubham').currentOutstanding, 60); // 4 accepted * 15
  assert.equal(byUser.get('rushil').currentOutstanding, 75); // 5 accepted * 15
});

test('Suite 4 (20+ cases): Shopkeeper payment edge cases & closed-day protection', async () => {
  // Invalid payments
  for (const badPay of [
    { amount: 0 },
    { amount: -50 },
    { amount: 10.5 },
    { amount: 'abc' },
    { amount: 421 }, // exceeds 420
    { amount: 10, payment_mode: 'crypto' },
  ]) {
    const r = await request('POST', '/api/khata/admin/payments', badPay, tokens.prince);
    assert.equal(r.status, 400);
  }

  // Partial payment 200 -> remaining 220
  const p1 = await request('POST', '/api/khata/admin/payments', { amount: 200 }, tokens.prince);
  assert.equal(p1.status, 201);
  assert.equal(p1.data.shopkeeper.pendingAmount, 220);

  // Exact remaining payment 220 -> remaining 0
  const p2 = await request('POST', '/api/khata/admin/payments', { amount: 220 }, tokens.prince);
  assert.equal(p2.status, 201);
  assert.equal(p2.data.shopkeeper.pendingAmount, 0);

  // Further payment rejected when 0 pending
  const p3 = await request('POST', '/api/khata/admin/payments', { amount: 1 }, tokens.prince);
  assert.equal(p3.status, 400);

  // Submit 1 pending order before closing day
  const pendingOrd = await request(
    'POST',
    '/api/orders',
    { tea_price: 20, gathiya_qty: 0, wafers_qty: 0 },
    tokens.rushil
  );
  assert.equal(pendingOrd.status, 201);

  // Close today's account
  const today = getTodayDate();
  const closeRes = await request('POST', '/api/admin/day/close', { date: today }, tokens.prince);
  assert.equal(closeRes.status, 200);

  // Duplicate close rejected
  const dupClose = await request('POST', '/api/admin/day/close', { date: today }, tokens.prince);
  assert.equal(dupClose.status, 409);

  // New order, edit, cancel, accept, reject, accept-all all blocked on closed day
  assert.equal(
    (await request('POST', '/api/orders', { tea_price: 10, gathiya_qty: 0, wafers_qty: 0 }, tokens.aryan)).status,
    409
  );
  assert.equal(
    (await request('PUT', `/api/orders/${pendingOrd.data.order.id}`, { tea_price: 15, gathiya_qty: 0, wafers_qty: 0 }, tokens.rushil)).status,
    409
  );
  assert.equal(
    (await request('DELETE', `/api/orders/${pendingOrd.data.order.id}`, null, tokens.rushil)).status,
    409
  );
  assert.equal(
    (await request('POST', `/api/admin/orders/${pendingOrd.data.order.id}/accept`, null, tokens.prince)).status,
    409
  );
  assert.equal(
    (await request('POST', `/api/admin/orders/${pendingOrd.data.order.id}/reject`, null, tokens.prince)).status,
    409
  );
  assert.equal(
    (await request('POST', '/api/admin/orders/accept-all', { date: today }, tokens.prince)).status,
    409
  );

  // Reopen day works
  const reopen = await request('POST', '/api/admin/day/reopen', { date: today }, tokens.prince);
  assert.equal(reopen.status, 200);

  // Now pending order can be cancelled cleanly
  assert.equal(
    (await request('DELETE', `/api/orders/${pendingOrd.data.order.id}`, null, tokens.rushil)).status,
    200
  );

  // Reset operational DB preserves 6 accounts
  const resetInfo = await resetOperationalDatabase();
  assert.equal(resetInfo.preservedMembers, 6);
  assert.equal(resetInfo.shopkeeperOpeningBalance, 0);
});
