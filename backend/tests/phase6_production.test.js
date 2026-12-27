const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const bcrypt = require('bcryptjs');

const TEST_DB_PATH = path.resolve(__dirname, '../data/test_phase6.db');
process.env.DB_TYPE = 'sqlite';
process.env.SQLITE_PATH = TEST_DB_PATH;
process.env.JWT_SECRET = 'phase6_production_test_secret_12345';

const env = require('../src/config/env');
const db = require('../src/db');
const { initSchema } = require('../src/db/schema');
const { seedMembers } = require('../src/db/seed');
const { createApp } = require('../src/app');

let server;
let baseUrl;
let tokens = {};

function request(method, urlPath, body = null, token = null, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, baseUrl);
    const headers = { 'Content-Type': 'application/json', ...extraHeaders };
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

  for (const uname of ['prince', 'rushil']) {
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

test('Production config validation rejects missing DATABASE_URL or weak JWT_SECRET', () => {
  assert.throws(() => {
    env.validateProductionConfig({
      isProduction: true,
      dbType: 'sqlite',
      databaseUrl: '',
      jwtSecret: 'strong_secret_value_12345',
    });
  }, /PostgreSQL DATABASE_URL/);

  assert.throws(() => {
    env.validateProductionConfig({
      isProduction: true,
      dbType: 'postgres',
      databaseUrl: 'postgresql://user:pass@ep-test-pooler.neon.tech/neondb?sslmode=require',
      jwtSecret: 'short',
    });
  }, /JWT_SECRET/);

  assert.doesNotThrow(() => {
    env.validateProductionConfig({
      isProduction: true,
      dbType: 'postgres',
      databaseUrl: 'postgresql://user:pass@ep-test-pooler.neon.tech/neondb?sslmode=require',
      jwtSecret: 'super_strong_production_secret_2026',
    });
  });
});

test('Schema migrations are tracked and idempotent', async () => {
  const before = await db.query('SELECT id FROM schema_migrations ORDER BY id ASC');
  assert.ok(before.length >= 2);
  await initSchema(); // re-run idempotently
  const after = await db.query('SELECT id FROM schema_migrations ORDER BY id ASC');
  assert.equal(after.length, before.length);
});

test('Idempotency-Key prevents duplicate orders and duplicate payments', async () => {
  const key = 'order-retry-key-001';
  const o1 = await request(
    'POST',
    '/api/orders',
    { tea_price: 15, gathiya_qty: 1, wafers_qty: 0 },
    tokens.rushil,
    { 'Idempotency-Key': key }
  );
  const o2 = await request(
    'POST',
    '/api/orders',
    { tea_price: 15, gathiya_qty: 1, wafers_qty: 0 },
    tokens.rushil,
    { 'Idempotency-Key': key }
  );
  assert.equal(o1.status, 201);
  assert.equal(o2.status, 201);
  assert.equal(o1.data.order.id, o2.data.order.id);

  await request('POST', `/api/admin/orders/${o1.data.order.id}/accept`, null, tokens.prince);

  const payKey = 'pay-retry-key-001';
  const p1 = await request(
    'POST',
    '/api/khata/admin/payments',
    { amount: 10 },
    tokens.prince,
    { 'Idempotency-Key': payKey }
  );
  const p2 = await request(
    'POST',
    '/api/khata/admin/payments',
    { amount: 10 },
    tokens.prince,
    { 'Idempotency-Key': payKey }
  );
  assert.equal(p1.status, 201);
  assert.equal(p2.status, 201);
  assert.equal(p1.data.payment.id, p2.data.payment.id);
  assert.equal(p2.data.shopkeeper.totalPaid, 10);
});

test('Incremental /api/sync/version increments on every write', async () => {
  const s1 = await request('GET', '/api/sync/version', null, tokens.rushil);
  assert.equal(s1.status, 200);

  const ord = await request(
    'POST',
    '/api/orders',
    { tea_price: 10, gathiya_qty: 0, wafers_qty: 0 },
    tokens.rushil
  );
  const s2 = await request('GET', '/api/sync/version', null, tokens.prince);
  assert.ok(s2.data.syncVersion > s1.data.syncVersion);

  await request('POST', `/api/admin/orders/${ord.data.order.id}/accept`, null, tokens.prince);
  const s3 = await request('GET', '/api/sync/version', null, tokens.rushil);
  assert.ok(s3.data.syncVersion > s2.data.syncVersion);
});

test('Family-level isolation prevents cross-family data access', async () => {
  // Create a second family + admin user
  const famInfo = await db.run('INSERT INTO families (name) VALUES (?)', ['Family B']);
  const famBId = famInfo.lastInsertRowid;
  const pinHash = await bcrypt.hash('1234', 10);
  const userInfo = await db.run(
    'INSERT INTO members (username, name, role, pin_hash) VALUES (?, ?, ?, ?)',
    ['familyb_admin', 'Family B Admin', 'admin', pinHash]
  );
  await db.run(
    'INSERT INTO family_members (family_id, member_id, role) VALUES (?, ?, ?)',
    [famBId, userInfo.lastInsertRowid, 'owner']
  );

  const loginB = await request('POST', '/api/auth/login', {
    username: 'familyb_admin',
    pin: '1234',
  });
  const tokenB = loginB.data.token;

  // Family B sees 0 orders and 0 bill (cannot see Family A's records)
  const ordB = await request('GET', '/api/admin/orders', null, tokenB);
  assert.equal(ordB.status, 200);
  assert.equal(ordB.data.orders.length, 0);

  const khataB = await request('GET', '/api/khata/admin/overview', null, tokenB);
  assert.equal(khataB.status, 200);
  assert.equal(khataB.data.shopkeeper.totalBill, 0);

  // Family B cannot accept Family A's order
  const famAOrders = await request('GET', '/api/admin/orders', null, tokens.prince);
  const famAOrderId = famAOrders.data.orders[0].id;
  const crossAccept = await request(
    'POST',
    `/api/admin/orders/${famAOrderId}/accept`,
    null,
    tokenB
  );
  assert.equal(crossAccept.status, 404);
});

test('Encrypted JSON backup export & restore preserves exact totals', async () => {
  const pass = 'my_family_backup_secret_2026';
  const exp = await request(
    'GET',
    `/api/backup/export-encrypted?passphrase=${encodeURIComponent(pass)}`,
    null,
    tokens.prince
  );
  assert.equal(exp.status, 200);
  assert.equal(exp.data.format, 'chai-khata-encrypted-v1');

  // Wrong passphrase fails
  const badRestore = await request(
    'POST',
    '/api/backup/restore-encrypted',
    { backup: exp.data, passphrase: 'wrong_password' },
    tokens.prince
  );
  assert.equal(badRestore.status, 400);

  // Valid passphrase restores and verifies totals
  const goodRestore = await request(
    'POST',
    '/api/backup/restore-encrypted',
    { backup: exp.data, passphrase: pass },
    tokens.prince
  );
  assert.equal(goodRestore.status, 200);
  assert.equal(goodRestore.data.expenseTotal, 30); // 20 + 10
  assert.equal(goodRestore.data.paymentTotal, 10);
});
