const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const TEST_DB_PATH = path.resolve(__dirname, '../data/test_epic4.db');
process.env.DB_TYPE = 'sqlite';
process.env.SQLITE_PATH = TEST_DB_PATH;
process.env.JWT_SECRET = 'epic4_test_secret';

const db = require('../src/db');
const { initSchema } = require('../src/db/schema');
const { seedMembers } = require('../src/db/seed');
const { createApp } = require('../src/app');

let server;
let baseUrl;
let adminToken;
let memberToken;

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
        resolve({ status: res.statusCode, headers: res.headers, data });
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

  const aRes = await request('POST', '/api/auth/login', {
    username: 'prince',
    pin: '1234',
  });
  adminToken = aRes.data.token;

  const mRes = await request('POST', '/api/auth/login', {
    username: 'aryan',
    pin: '1234',
  });
  memberToken = mRes.data.token;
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

test('Security headers and unknown route 404 handling work', async () => {
  const res = await request('GET', '/api/does-not-exist');
  assert.equal(res.status, 404);
  assert.ok(res.headers['x-content-type-options']);
});

test('All admin-only endpoints reject member tokens with 403', async () => {
  const adminEndpoints = [
    ['GET', '/api/admin/overview'],
    ['GET', '/api/admin/orders'],
    ['POST', '/api/admin/orders/accept-all'],
    ['GET', '/api/admin/sheets/status'],
    ['POST', '/api/admin/sheets/sync'],
    ['GET', '/api/khata/admin/overview'],
    ['GET', '/api/khata/admin/payments'],
    ['POST', '/api/khata/admin/payments'],
    ['GET', '/api/backup/export'],
    ['POST', '/api/backup/restore'],
  ];

  for (const [method, endpoint] of adminEndpoints) {
    const res = await request(method, endpoint, null, memberToken);
    assert.equal(res.status, 403, `${method} ${endpoint} should return 403 for member`);
  }
});

test('SQL injection attempt in login username is safely rejected', async () => {
  const res = await request('POST', '/api/auth/login', {
    username: "prince' OR '1'='1",
    pin: '1234',
  });
  assert.equal(res.status, 401);
});

test('Google Sheets sync status reports unconfigured cleanly without crashing', async () => {
  const statusRes = await request('GET', '/api/admin/sheets/status', null, adminToken);
  assert.equal(statusRes.status, 200);
  assert.equal(statusRes.data.configured, false);

  const syncRes = await request('POST', '/api/admin/sheets/sync', {}, adminToken);
  assert.equal(syncRes.status, 400);
  assert.ok(syncRes.data.error.includes('not configured'));
});
