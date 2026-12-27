const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

const TEST_DB_PATH = path.join(__dirname, 'epic7_analytics_test.db');
if (fs.existsSync(TEST_DB_PATH)) {
  fs.unlinkSync(TEST_DB_PATH);
}

process.env.DB_TYPE = 'sqlite';
process.env.SQLITE_PATH = TEST_DB_PATH;
process.env.JWT_SECRET = 'epic7_test_secret_key_for_analytics_123456';
process.env.CORS_ORIGIN = '*';

const db = require('../src/db');
const { initSchema } = require('../src/db/schema');
const { seedMembers } = require('../src/db/seed');
const { createApp } = require('../src/app');
const { getTodayDate } = require('../src/utils/orders');

let server;
let baseUrl;
const tokens = {};

async function request(method, endpoint, body, token, raw = false) {
  const headers = {};
  if (body !== undefined && body !== null) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers,
    body: body !== undefined && body !== null ? JSON.stringify(body) : undefined,
  });
  if (raw) {
    const ab = await res.arrayBuffer();
    return { status: res.status, buffer: Buffer.from(ab), headers: res.headers };
  }
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

test.before(async () => {
  await db.init();
  await initSchema();
  await seedMembers();

  const app = createApp();
  server = app.listen(0);
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;

  for (const uname of ['prince', 'rushil', 'aryan']) {
    const res = await request('POST', '/api/auth/login', {
      username: uname,
      pin: '1234',
    });
    tokens[uname] = res.data.token;
  }

  // Accepted orders: rushil ₹35 (10 chai + 2 gathiya + 3 wafers? no: 20 + 2*5 + 1*5 = 35), aryan ₹15
  await request('POST', '/api/orders', { tea_price: 20, gathiya_qty: 2, wafers_qty: 1 }, tokens.rushil);
  await request('POST', '/api/orders', { tea_price: 15, gathiya_qty: 0, wafers_qty: 0 }, tokens.aryan);
  await request('POST', '/api/admin/orders/accept-all', {}, tokens.prince);

  // Pending and rejected orders that MUST NOT enter financial totals
  const pOrder = await request(
    'POST',
    '/api/orders',
    { tea_price: 10, gathiya_qty: 1, wafers_qty: 0 },
    tokens.rushil
  );
  const rOrder = await request(
    'POST',
    '/api/orders',
    { tea_price: 20, gathiya_qty: 1, wafers_qty: 1 },
    tokens.aryan
  );
  await request('POST', `/api/admin/orders/${rOrder.data.order.id}/reject`, {}, tokens.prince);
  assert.equal(pOrder.status, 201);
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

test('Analytics dashboard computes individual & group stats accurately across date filters', async () => {
  const unauth = await request('GET', '/api/analytics/dashboard?range=last7');
  assert.equal(unauth.status, 401);

  const badCustom = await request(
    'GET',
    '/api/analytics/dashboard?range=custom&startDate=2026-12-30&endDate=2026-12-01',
    null,
    tokens.rushil
  );
  assert.equal(badCustom.status, 400);

  for (const preset of ['today', 'last7', 'last30', 'this_month']) {
    const res = await request(
      'GET',
      `/api/analytics/dashboard?range=${preset}`,
      null,
      tokens.rushil
    );
    assert.equal(res.status, 200);
    // Rushil accepted = ₹35 (pending ₹15 excluded)
    assert.equal(res.data.member.summary.grandTotal, 35);
    assert.equal(res.data.member.summary.acceptedOrderCount, 1);
    assert.equal(res.data.member.summary.totalChaiCups, 1);
    assert.equal(res.data.member.summary.gathiyaPackets, 2);
    assert.equal(res.data.member.summary.wafersPackets, 1);
    assert.equal(res.data.member.summary.pendingCount, 1);

    // Group accepted = ₹35 + ₹15 = ₹50 (rejected & pending excluded)
    assert.equal(res.data.group.summary.grandTotal, 50);
    assert.equal(res.data.group.summary.acceptedOrderCount, 2);
    assert.equal(res.data.group.summary.totalChaiCups, 2);
    assert.equal(res.data.group.memberBreakdown.length, 6);
    assert.equal(JSON.stringify(res.data.group).includes('pin_hash'), false);
  }

  const today = getTodayDate();
  const customRes = await request(
    'GET',
    `/api/analytics/dashboard?range=custom&startDate=${today}&endDate=${today}`,
    null,
    tokens.rushil
  );
  assert.equal(customRes.status, 200);
  assert.equal(customRes.data.group.summary.grandTotal, 50);
});

test('Member and Group PDF and Excel exports return valid files matching dashboard totals', async () => {
  const myPdf = await request('GET', '/api/analytics/export/my.pdf?range=last7', null, tokens.rushil, true);
  assert.equal(myPdf.status, 200);
  assert.equal(myPdf.buffer.subarray(0, 4).toString('utf8'), '%PDF');

  const groupPdf = await request('GET', '/api/analytics/export/group.pdf?range=last7', null, tokens.rushil, true);
  assert.equal(groupPdf.status, 200);
  assert.equal(groupPdf.buffer.subarray(0, 4).toString('utf8'), '%PDF');

  const myXlsx = await request('GET', '/api/analytics/export/my.xlsx?range=last7', null, tokens.rushil, true);
  assert.equal(myXlsx.status, 200);
  const myWb = new ExcelJS.Workbook();
  await myWb.xlsx.load(myXlsx.buffer);
  assert.ok(myWb.getWorksheet('Item-wise Summary'));
  assert.ok(myWb.getWorksheet('Daily Expense Summary'));
  assert.ok(myWb.getWorksheet('Order Details'));

  const groupXlsx = await request('GET', '/api/analytics/export/group.xlsx?range=last7', null, tokens.rushil, true);
  assert.equal(groupXlsx.status, 200);
  const groupWb = new ExcelJS.Workbook();
  await groupWb.xlsx.load(groupXlsx.buffer);
  assert.ok(groupWb.getWorksheet('Overall Summary'));
  assert.ok(groupWb.getWorksheet('Item-wise Analysis'));
  assert.ok(groupWb.getWorksheet('Member-wise Summary'));
  assert.ok(groupWb.getWorksheet('Daily Summary'));
  assert.ok(groupWb.getWorksheet('Complete Order History'));
  assert.equal(groupWb.getWorksheet('Complete Order History').rowCount, 3); // 1 header + 2 accepted orders

  // Short-lived download token flow (used by Android APK native Download Manager)
  const badDl = await request('GET', '/api/analytics/export/group.pdf?range=last7&dl_token=invalid', null, null, true);
  assert.equal(badDl.status, 401);

  const tokRes = await request('POST', '/api/analytics/export-token', {}, tokens.rushil);
  assert.equal(tokRes.status, 200);
  assert.ok(tokRes.data.downloadToken);

  const dlPdf = await request(
    'GET',
    `/api/analytics/export/group.pdf?range=last7&dl_token=${encodeURIComponent(tokRes.data.downloadToken)}`,
    null,
    null,
    true
  );
  assert.equal(dlPdf.status, 200);
  assert.equal(dlPdf.buffer.subarray(0, 4).toString('utf8'), '%PDF');
});
