const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const TEST_DB_PATH = path.resolve(__dirname, '../data/test_epic9_adjustments.db');
process.env.DB_TYPE = 'sqlite';
process.env.SQLITE_PATH = TEST_DB_PATH;
process.env.JWT_SECRET = 'epic9_adjustments_test_secret_12345';

const db = require('../src/db');
const { initSchema } = require('../src/db/schema');
const { seedMembers } = require('../src/db/seed');
const { createApp } = require('../src/app');

let server;
let baseUrl;
let adminToken;
let rushilToken;
let jainikToken;

function request(method, urlPath, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, baseUrl);
    const payload = body !== null ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (payload) headers['Content-Length'] = Buffer.byteLength(payload);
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
    if (payload) req.write(payload);
    req.end();
  });
}

test.before(async () => {
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
  await db.init();
  await initSchema();
  await seedMembers();

  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });

  adminToken = (
    await request('POST', '/api/auth/login', { username: 'prince', pin: '1234' })
  ).data.token;
  rushilToken = (
    await request('POST', '/api/auth/login', { username: 'rushil', pin: '1234' })
  ).data.token;
  jainikToken = (
    await request('POST', '/api/auth/login', { username: 'jainik', pin: '1234' })
  ).data.token;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await db.close();
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
});

test('EPIC 9: Complete Admin Order Adjustment & Member Approval lifecycle', async () => {
  // 1. Rushil submits an order: ₹10 Tea + 3 Wafers = ₹25, Admin accepts it
  const createOrder = await request(
    'POST',
    '/api/orders',
    { tea_price: 10, gathiya_qty: 0, wafers_qty: 3 },
    rushilToken
  );
  assert.equal(createOrder.status, 201);
  const orderId = createOrder.data.order.id;

  const acceptOrder = await request(
    'POST',
    `/api/admin/orders/${orderId}/accept`,
    {},
    adminToken
  );
  assert.equal(acceptOrder.status, 200);

  // Verify initial balance = ₹25
  let rushilDash = await request('GET', '/api/member/dashboard', null, rushilToken);
  assert.equal(rushilDash.data.summary.currentOutstanding, 25);

  // 2. Admin must provide explanation when proposing an adjustment
  const missingExpl = await request(
    'POST',
    `/api/admin/orders/${orderId}/adjustments`,
    { tea_price: 10, gathiya_qty: 0, wafers_qty: 2, explanation: '' },
    adminToken
  );
  assert.equal(missingExpl.status, 400);

  // 3. Admin proposes v1: 3 wafers -> 2 wafers (₹25 -> ₹20)
  const prop1Res = await request(
    'POST',
    `/api/admin/orders/${orderId}/adjustments`,
    {
      tea_price: 10,
      gathiya_qty: 0,
      wafers_qty: 2,
      explanation: 'Shopkeeper had only 2 wafer packets',
    },
    adminToken
  );
  assert.equal(prop1Res.status, 201);
  const prop1 = prop1Res.data.proposal;
  assert.equal(prop1.version, 1);
  assert.equal(prop1.status, 'pending');
  assert.equal(prop1.orig_total_amount, 25);
  assert.equal(prop1.prop_total_amount, 20);

  // Balance MUST remain ₹25 while pending
  rushilDash = await request('GET', '/api/member/dashboard', null, rushilToken);
  assert.equal(rushilDash.data.summary.currentOutstanding, 25);
  assert.equal(rushilDash.data.adjustmentProposals.length, 1);

  // 4. Conflicting proposal without replaceExisting is blocked (409)
  const conflictRes = await request(
    'POST',
    `/api/admin/orders/${orderId}/adjustments`,
    {
      tea_price: 10,
      gathiya_qty: 0,
      wafers_qty: 1,
      explanation: 'Another change',
    },
    adminToken
  );
  assert.equal(conflictRes.status, 409);

  // 5. Unauthorized member (Jainik) cannot accept or reject Rushil's proposal
  const unauthAccept = await request(
    'POST',
    `/api/orders/adjustments/${prop1.id}/accept`,
    { version: 1 },
    jainikToken
  );
  assert.equal(unauthAccept.status, 403);

  // 6. Rushil rejects v1 -> balance remains ₹25, v1 preserved as 'rejected'
  const reject1 = await request(
    'POST',
    `/api/orders/adjustments/${prop1.id}/reject`,
    { version: 1 },
    rushilToken
  );
  assert.equal(reject1.status, 200);
  assert.equal(reject1.data.proposal.status, 'rejected');

  rushilDash = await request('GET', '/api/member/dashboard', null, rushilToken);
  assert.equal(rushilDash.data.summary.currentOutstanding, 25);

  // 7. Admin submits v2: 3 wafers -> 1 wafer (₹25 -> ₹15), then cancels it
  const prop2Res = await request(
    'POST',
    `/api/admin/orders/${orderId}/adjustments`,
    {
      tea_price: 10,
      gathiya_qty: 0,
      wafers_qty: 1,
      explanation: 'Only 1 wafer packet left',
    },
    adminToken
  );
  assert.equal(prop2Res.status, 201);
  const prop2 = prop2Res.data.proposal;
  assert.equal(prop2.version, 2);

  const cancel2 = await request(
    'POST',
    `/api/admin/adjustments/${prop2.id}/cancel`,
    {},
    adminToken
  );
  assert.equal(cancel2.status, 200);
  assert.equal(cancel2.data.proposal.status, 'cancelled');

  // 8. Admin submits v3 and replaces it with v4 (replaceExisting: true)
  const prop3Res = await request(
    'POST',
    `/api/admin/orders/${orderId}/adjustments`,
    {
      tea_price: 15,
      gathiya_qty: 0,
      wafers_qty: 1,
      explanation: 'Upgraded tea to ₹15 and 1 wafer',
    },
    adminToken
  );
  assert.equal(prop3Res.status, 201);
  const prop3 = prop3Res.data.proposal;
  assert.equal(prop3.version, 3);

  const prop4Res = await request(
    'POST',
    `/api/admin/orders/${orderId}/adjustments`,
    {
      tea_price: 10,
      gathiya_qty: 1,
      wafers_qty: 1,
      explanation: 'Swapped 2 wafers for 1 gathiya + 1 wafer',
      replaceExisting: true,
    },
    adminToken
  );
  assert.equal(prop4Res.status, 201);
  const prop4 = prop4Res.data.proposal;
  assert.equal(prop4.version, 4);
  assert.equal(prop4.prop_total_amount, 20);

  // Attempting to accept outdated/replaced v3 fails with 409
  const staleAccept = await request(
    'POST',
    `/api/orders/adjustments/${prop3.id}/accept`,
    { version: 3 },
    rushilToken
  );
  assert.equal(staleAccept.status, 409);

  // 9. Rushil accepts v4 -> order & existing expense updated to ₹20, NO duplicate expense!
  const accept4 = await request(
    'POST',
    `/api/orders/adjustments/${prop4.id}/accept`,
    { version: 4 },
    rushilToken
  );
  assert.equal(accept4.status, 200);
  assert.equal(accept4.data.proposal.status, 'accepted');
  assert.equal(accept4.data.order.total_amount, 20);

  // Duplicate acceptance attempt fails with 409
  const dupAccept = await request(
    'POST',
    `/api/orders/adjustments/${prop4.id}/accept`,
    { version: 4 },
    rushilToken
  );
  assert.equal(dupAccept.status, 409);

  // Verify member balance is ₹20, shopkeeper bill is ₹20, and only 1 expense row exists
  rushilDash = await request('GET', '/api/member/dashboard', null, rushilToken);
  assert.equal(rushilDash.data.summary.currentOutstanding, 20);
  assert.equal(rushilDash.data.adjustmentProposals.length, 4);

  const expenseRows = await db.query('SELECT * FROM expenses WHERE order_id = ?', [orderId]);
  assert.equal(expenseRows.length, 1);
  assert.equal(expenseRows[0].amount, 20);

  const khataRes = await request('GET', '/api/khata/admin/overview', null, adminToken);
  assert.equal(khataRes.status, 200);
  assert.equal(khataRes.data.shopkeeper.totalBill, 20);
});
