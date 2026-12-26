const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const TEST_DB_PATH = path.resolve(__dirname, '../data/test_epic2.db');
process.env.DB_TYPE = 'sqlite';
process.env.SQLITE_PATH = TEST_DB_PATH;
process.env.JWT_SECRET = 'epic2_test_secret';

const db = require('../src/db');
const { initSchema } = require('../src/db/schema');
const { seedMembers } = require('../src/db/seed');
const { createApp } = require('../src/app');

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

test('Order validation rejects invalid tea price or snack quantities', async () => {
  const badTea = await request(
    'POST',
    '/api/orders',
    { tea_price: 25, gathiya_qty: 1, wafers_qty: 0 },
    tokens.aryan
  );
  assert.equal(badTea.status, 400);

  const badSnack = await request(
    'POST',
    '/api/orders',
    { tea_price: 10, gathiya_qty: 4, wafers_qty: 0 },
    tokens.aryan
  );
  assert.equal(badSnack.status, 400);

  const emptyOrder = await request(
    'POST',
    '/api/orders',
    { tea_price: 0, gathiya_qty: 0, wafers_qty: 0 },
    tokens.aryan
  );
  assert.equal(emptyOrder.status, 400);
});

test('Member can submit, edit, cancel, and re-submit a Pending order (1 per day)', async () => {
  const submit = await request(
    'POST',
    '/api/orders',
    { tea_price: 10, gathiya_qty: 2, wafers_qty: 1 },
    tokens.aryan
  );
  assert.equal(submit.status, 201);
  assert.equal(submit.data.order.total_amount, 25); // 10 + 2*5 + 1*5
  assert.equal(submit.data.order.status, 'pending');

  // Second order same day is now allowed (Epic 6: multiple orders per member per day)
  const secondOrder = await request(
    'POST',
    '/api/orders',
    { tea_price: 15, gathiya_qty: 0, wafers_qty: 0 },
    tokens.aryan
  );
  assert.equal(secondOrder.status, 201);
  await request('DELETE', `/api/orders/${secondOrder.data.order.id}`, null, tokens.aryan);

  // Edit pending order
  const orderId = submit.data.order.id;
  const edit = await request(
    'PUT',
    `/api/orders/${orderId}`,
    { tea_price: 20, gathiya_qty: 1, wafers_qty: 1 },
    tokens.aryan
  );
  assert.equal(edit.status, 200);
  assert.equal(edit.data.order.total_amount, 30);

  // Cancel pending order
  const cancel = await request('DELETE', `/api/orders/${orderId}`, null, tokens.aryan);
  assert.equal(cancel.status, 200);

  // Verify today's order is now null
  const today = await request('GET', '/api/orders/today', null, tokens.aryan);
  assert.equal(today.status, 200);
  assert.equal(today.data.order, null);
});

test('Consolidated shopkeeper summary matches ₹125 example and Admin approvals lock orders without duplicate expenses', async () => {
  // 5 members submit orders matching the prompt's ₹125 example:
  // 2x ₹10 Tea, 1x ₹15 Tea, 2x ₹20 Tea, 6 Gathiya, 4 Wafers = 20+15+40+30+20 = 125
  const o2 = await request('POST', '/api/orders', { tea_price: 10, gathiya_qty: 2, wafers_qty: 1 }, tokens.aryan);
  const o3 = await request('POST', '/api/orders', { tea_price: 10, gathiya_qty: 1, wafers_qty: 1 }, tokens.darshil);
  const o4 = await request('POST', '/api/orders', { tea_price: 15, gathiya_qty: 1, wafers_qty: 0 }, tokens.jainik);
  const o5 = await request('POST', '/api/orders', { tea_price: 20, gathiya_qty: 1, wafers_qty: 1 }, tokens.rushil);
  const o6 = await request('POST', '/api/orders', { tea_price: 20, gathiya_qty: 1, wafers_qty: 1 }, tokens.shubham);

  assert.equal(o2.status, 201);
  assert.equal(o6.status, 201);

  // Member blocked from Admin orders
  const memberForbidden = await request('GET', '/api/admin/orders', null, tokens.aryan);
  assert.equal(memberForbidden.status, 403);

  // Admin checks consolidated summary
  const adminList = await request('GET', '/api/admin/orders', null, tokens.prince);
  assert.equal(adminList.status, 200);
  assert.equal(adminList.data.summary.active.tea10Count, 2);
  assert.equal(adminList.data.summary.active.tea15Count, 1);
  assert.equal(adminList.data.summary.active.tea20Count, 2);
  assert.equal(adminList.data.summary.active.gathiyaPackets, 6);
  assert.equal(adminList.data.summary.active.wafersPackets, 4);
  assert.equal(adminList.data.summary.active.totalAmount, 125);

  // Admin accepts aryan's order individually
  const accept2 = await request('POST', `/api/admin/orders/${o2.data.order.id}/accept`, null, tokens.prince);
  assert.equal(accept2.status, 200);
  assert.equal(accept2.data.order.status, 'accepted');
  assert.ok(accept2.data.order.reviewed_at);

  // Duplicate acceptance blocked
  const dupAccept2 = await request('POST', `/api/admin/orders/${o2.data.order.id}/accept`, null, tokens.prince);
  assert.equal(dupAccept2.status, 409);

  // Aryan cannot edit or cancel accepted order
  const editLocked = await request(
    'PUT',
    `/api/orders/${o2.data.order.id}`,
    { tea_price: 10, gathiya_qty: 0, wafers_qty: 0 },
    tokens.aryan
  );
  assert.equal(editLocked.status, 409);

  const cancelLocked = await request('DELETE', `/api/orders/${o2.data.order.id}`, null, tokens.aryan);
  assert.equal(cancelLocked.status, 409);

  // Admin rejects darshil's order
  const reject3 = await request('POST', `/api/admin/orders/${o3.data.order.id}/reject`, null, tokens.prince);
  assert.equal(reject3.status, 200);
  assert.equal(reject3.data.order.status, 'rejected');
  assert.ok(reject3.data.order.reviewed_at);

  // Darshil cannot edit rejected order
  const editRejected = await request(
    'PUT',
    `/api/orders/${o3.data.order.id}`,
    { tea_price: 10, gathiya_qty: 0, wafers_qty: 0 },
    tokens.darshil
  );
  assert.equal(editRejected.status, 409);

  // Admin runs Accept All for remaining 3 pending orders (o4, o5, o6)
  const acceptAll = await request('POST', '/api/admin/orders/accept-all', {}, tokens.prince);
  assert.equal(acceptAll.status, 200);
  assert.equal(acceptAll.data.acceptedCount, 3);

  // Verify expenses table has exactly 4 rows (o2, o4, o5, o6) and no duplicates
  const expenseRows = await db.query('SELECT * FROM expenses ORDER BY order_id ASC');
  assert.equal(expenseRows.length, 4);
  const totalExpenses = expenseRows.reduce((s, r) => s + Number(r.amount), 0);
  // 125 - member3's rejected order (10 + 5 + 5 = 20) = 105
  assert.equal(totalExpenses, 105);
});
