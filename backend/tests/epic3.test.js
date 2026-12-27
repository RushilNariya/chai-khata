const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const ExcelJS = require('exceljs');

const TEST_DB_PATH = path.resolve(__dirname, '../data/test_epic3.db');
process.env.DB_TYPE = 'sqlite';
process.env.SQLITE_PATH = TEST_DB_PATH;
process.env.JWT_SECRET = 'epic3_test_secret';

const db = require('../src/db');
const { initSchema } = require('../src/db/schema');
const { seedMembers } = require('../src/db/seed');
const { createApp } = require('../src/app');

let server;
let baseUrl;
let tokens = {};

function request(method, urlPath, body = null, token = null, binary = false) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, baseUrl);
    const headers = {};
    if (body && !Buffer.isBuffer(body)) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) headers.Authorization = `Bearer ${token}`;

    const req = http.request(url, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        if (binary) {
          return resolve({ status: res.statusCode, buffer: buf, headers: res.headers });
        }
        let data = {};
        try {
          data = buf.length ? JSON.parse(buf.toString('utf8')) : {};
        } catch {
          data = { raw: buf.toString('utf8') };
        }
        return resolve({ status: res.statusCode, data });
      });
    });
    req.on('error', reject);
    if (body) {
      req.write(Buffer.isBuffer(body) ? body : JSON.stringify(body));
    }
    req.end();
  });
}

function uploadMultipart(urlPath, fieldName, filename, fileBuffer, token) {
  return new Promise((resolve, reject) => {
    const boundary = '----ChaiKhataTestBoundary7d9';
    const header = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`
    );
    const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
    const payload = Buffer.concat([header, fileBuffer, footer]);

    const url = new URL(urlPath, baseUrl);
    const req = http.request(
      url,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': payload.length,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode, data: JSON.parse(raw) });
        });
      }
    );
    req.on('error', reject);
    req.write(payload);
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

  for (const uname of ['prince', 'aryan', 'darshil']) {
    const res = await request('POST', '/api/auth/login', {
      username: uname,
      pin: '1234',
    });
    tokens[uname] = res.data.token;
  }

  // Create and accept 2 orders: aryan = ₹25 (10 + 2*5 + 1*5), darshil = ₹20 (15 + 1*5 + 0)
  await request('POST', '/api/orders', { tea_price: 10, gathiya_qty: 2, wafers_qty: 1 }, tokens.aryan);
  await request('POST', '/api/orders', { tea_price: 15, gathiya_qty: 1, wafers_qty: 0 }, tokens.darshil);
  await request('POST', '/api/admin/orders/accept-all', {}, tokens.prince);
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

test('Member Khata and Admin Khata reflect exact accepted expenses', async () => {
  const m2Khata = await request('GET', '/api/khata/my', null, tokens.aryan);
  assert.equal(m2Khata.status, 200);
  assert.equal(m2Khata.data.totals.dailyExpense, 25);
  assert.equal(m2Khata.data.totals.monthlyExpense, 25);
  assert.equal(m2Khata.data.totals.allTimeExpense, 25);
  assert.equal(m2Khata.data.history.length, 1);

  // Member blocked from Admin Khata
  const m2Admin = await request('GET', '/api/khata/admin/overview', null, tokens.aryan);
  assert.equal(m2Admin.status, 403);

  const adminKhata = await request('GET', '/api/khata/admin/overview', null, tokens.prince);
  assert.equal(adminKhata.status, 200);
  assert.equal(adminKhata.data.groupTotals.allTimeTotal, 45);
  assert.equal(adminKhata.data.shopkeeper.totalBill, 45);
  assert.equal(adminKhata.data.shopkeeper.totalPaid, 0);
  assert.equal(adminKhata.data.shopkeeper.pendingAmount, 45);
  assert.equal(adminKhata.data.monthlyReport.length, 1);
  assert.equal(adminKhata.data.monthlyReport[0].totalAmount, 45);
});

test('Shopkeeper payment validation and balance calculation work accurately', async () => {
  // Invalid zero/negative payment
  const badZero = await request(
    'POST',
    '/api/khata/admin/payments',
    { amount: 0, payment_mode: 'cash' },
    tokens.prince
  );
  assert.equal(badZero.status, 400);

  // Overpayment rejected
  const overpay = await request(
    'POST',
    '/api/khata/admin/payments',
    { amount: 100, payment_mode: 'upi' },
    tokens.prince
  );
  assert.equal(overpay.status, 400);

  // Valid partial payment of ₹30
  const pay = await request(
    'POST',
    '/api/khata/admin/payments',
    { amount: 30, payment_mode: 'upi', note: 'Partial settlement' },
    tokens.prince
  );
  assert.equal(pay.status, 201);
  assert.equal(pay.data.shopkeeper.totalBill, 45);
  assert.equal(pay.data.shopkeeper.totalPaid, 30);
  assert.equal(pay.data.shopkeeper.pendingAmount, 15);
});

test('Excel export and backup restoration preserve all financial records', async () => {
  const exportRes = await request('GET', '/api/backup/export', null, tokens.prince, true);
  assert.equal(exportRes.status, 200);
  assert.ok(exportRes.buffer.length > 1000);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(exportRes.buffer);
  assert.ok(wb.getWorksheet('Members'));
  assert.ok(wb.getWorksheet('DailyOrders'));
  assert.ok(wb.getWorksheet('Expenses'));
  assert.ok(wb.getWorksheet('ShopkeeperPayments'));

  // Wipe tables to simulate fresh restore
  await db.run('DELETE FROM shopkeeper_payments');
  await db.run('DELETE FROM expenses');
  await db.run('DELETE FROM daily_orders');

  const restoreRes = await uploadMultipart(
    '/api/backup/restore',
    'file',
    'backup.xlsx',
    exportRes.buffer,
    tokens.prince
  );
  assert.equal(restoreRes.status, 200);
  assert.equal(restoreRes.data.restoredOrders, 2);
  assert.equal(restoreRes.data.restoredExpenses, 2);
  assert.equal(restoreRes.data.restoredPayments, 1);

  const adminKhata = await request('GET', '/api/khata/admin/overview', null, tokens.prince);
  assert.equal(adminKhata.status, 200);
  assert.equal(adminKhata.data.shopkeeper.totalBill, 45);
  assert.equal(adminKhata.data.shopkeeper.totalPaid, 30);
  assert.equal(adminKhata.data.shopkeeper.pendingAmount, 15);
});

test('Admin UPI ID and member Settle -> Paid reset member history while preserving shopkeeper totals', async () => {
  const missingPin = await request(
    'PUT',
    '/api/khata/admin/upi',
    { upi_id: 'prince@okicici' },
    tokens.prince
  );
  assert.equal(missingPin.status, 400);

  const wrongPin = await request(
    'PUT',
    '/api/khata/admin/upi',
    { upi_id: 'prince@okicici', currentPin: '9999' },
    tokens.prince
  );
  assert.equal(wrongPin.status, 401);

  const upiRes = await request(
    'PUT',
    '/api/khata/admin/upi',
    { upi_id: 'prince@okicici', currentPin: '1234' },
    tokens.prince
  );
  assert.equal(upiRes.status, 200);
  assert.equal(upiRes.data.adminUpiId, 'prince@okicici');

  const dashBefore = await request('GET', '/api/member/dashboard', null, tokens.aryan);
  assert.equal(dashBefore.status, 200);
  assert.equal(dashBefore.data.adminUpiId, 'prince@okicici');
  assert.equal(dashBefore.data.summary.currentOutstanding, 25);
  assert.equal(dashBefore.data.orderHistory.length, 1);

  const overviewBefore = await request('GET', '/api/khata/admin/overview', null, tokens.prince);
  const aryan = overviewBefore.data.memberSummaries.find((m) => m.username === 'aryan');
  assert.ok(aryan);

  const settleRes = await request(
    'POST',
    `/api/khata/admin/members/${aryan.id}/settle`,
    {},
    tokens.prince
  );
  assert.equal(settleRes.status, 200);
  assert.equal(settleRes.data.settledAmount, 25);

  const dashAfter = await request('GET', '/api/member/dashboard', null, tokens.aryan);
  assert.equal(dashAfter.status, 200);
  assert.equal(dashAfter.data.summary.currentOutstanding, 0);
  assert.equal(dashAfter.data.orderHistory.length, 0);

  // Shopkeeper bill & pending must remain unchanged (45 total, 30 paid, 15 pending)
  const overviewAfter = await request('GET', '/api/khata/admin/overview', null, tokens.prince);
  assert.equal(overviewAfter.data.shopkeeper.totalBill, 45);
  assert.equal(overviewAfter.data.shopkeeper.totalPaid, 30);
  assert.equal(overviewAfter.data.shopkeeper.pendingAmount, 15);
});

test('Hybrid Yes I Paid -> Admin Verify Paid resets member balance to 0 and preserves shopkeeper totals', async () => {
  const dashBefore = await request('GET', '/api/member/dashboard', null, tokens.darshil);
  assert.equal(dashBefore.status, 200);
  assert.equal(dashBefore.data.summary.currentOutstanding, 20);

  const claimRes = await request(
    'POST',
    '/api/member/payment-claim',
    { upi_ref: 'UTR123456789' },
    tokens.darshil
  );
  assert.equal(claimRes.status, 201);
  assert.equal(claimRes.data.claim.amount, 20);
  assert.equal(claimRes.data.claim.status, 'pending');

  const adminOv = await request('GET', '/api/khata/admin/overview', null, tokens.prince);
  assert.equal(adminOv.status, 200);
  assert.equal(adminOv.data.pendingSettlementClaims.length, 1);
  assert.equal(adminOv.data.pendingSettlementClaims[0].upi_ref, 'UTR123456789');

  const confirmRes = await request(
    'POST',
    `/api/khata/admin/settlement-claims/${claimRes.data.claim.id}/confirm`,
    {},
    tokens.prince
  );
  assert.equal(confirmRes.status, 200);
  assert.equal(confirmRes.data.settledAmount, 20);

  const dashAfter = await request('GET', '/api/member/dashboard', null, tokens.darshil);
  assert.equal(dashAfter.status, 200);
  assert.equal(dashAfter.data.summary.currentOutstanding, 0);
  assert.equal(dashAfter.data.pendingSettlementClaim, null);

  const adminOvAfter = await request('GET', '/api/khata/admin/overview', null, tokens.prince);
  assert.equal(adminOvAfter.data.pendingSettlementClaims.length, 0);
  assert.equal(adminOvAfter.data.shopkeeper.totalBill, 45);
  assert.equal(adminOvAfter.data.shopkeeper.pendingAmount, 15);

  // Edit existing shopkeeper payment (₹30 -> ₹25) and verify updated_at + remaining balance
  const paymentId = adminOvAfter.data.payments[0].id;
  const overEdit = await request(
    'PUT',
    `/api/khata/admin/payments/${paymentId}`,
    { amount: 999 },
    tokens.prince
  );
  assert.equal(overEdit.status, 400);

  const editPay = await request(
    'PUT',
    `/api/khata/admin/payments/${paymentId}`,
    { amount: 25 },
    tokens.prince
  );
  assert.equal(editPay.status, 200);
  assert.equal(editPay.data.payment.amount, 25);
  assert.ok(editPay.data.payment.updated_at);
  assert.equal(editPay.data.shopkeeper.pendingAmount, 20);

  const delPay = await request(
    'DELETE',
    `/api/khata/admin/payments/${paymentId}`,
    null,
    tokens.prince
  );
  assert.equal(delPay.status, 200);
  assert.equal(delPay.data.shopkeeper.pendingAmount, 45);
});
