const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const TEST_DB_PATH = path.resolve(__dirname, '../data/test_epic1.db');
process.env.DB_TYPE = 'sqlite';
process.env.SQLITE_PATH = TEST_DB_PATH;
process.env.JWT_SECRET = 'epic1_test_secret';

const db = require('../src/db');
const { initSchema } = require('../src/db/schema');
const { seedMembers, DEFAULT_MEMBERS } = require('../src/db/seed');
const { createApp } = require('../src/app');

let server;
let baseUrl;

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

test('GET /api/health reports database connected', async () => {
  const res = await request('GET', '/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.data.status, 'ok');
  assert.equal(res.data.dbConnected, true);
  assert.equal(res.data.dbType, 'sqlite');
});

test('GET /api/auth/members returns all 6 seeded members without pin_hash', async () => {
  const res = await request('GET', '/api/auth/members');
  assert.equal(res.status, 200);
  assert.equal(res.data.members.length, 6);
  for (const m of res.data.members) {
    assert.equal(m.pin_hash, undefined);
    assert.ok(m.username);
    assert.ok(m.role);
  }
});

test('All 6 members can log in with PIN and receive valid JWT', async () => {
  for (const m of DEFAULT_MEMBERS) {
    const loginRes = await request('POST', '/api/auth/login', {
      username: m.username,
      pin: m.pin,
    });
    assert.equal(loginRes.status, 200, `Login failed for ${m.username}`);
    assert.ok(loginRes.data.token);
    assert.equal(loginRes.data.member.username, m.username);
    assert.equal(loginRes.data.member.role, m.role);

    const meRes = await request('GET', '/api/auth/me', null, loginRes.data.token);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.data.member.username, m.username);
  }
});

test('Invalid PIN is rejected with 401', async () => {
  const res = await request('POST', '/api/auth/login', {
    username: 'aryan',
    pin: '9999',
  });
  assert.equal(res.status, 401);
});

test('Admin and Member RBAC enforcement works correctly', async () => {
  const adminLogin = await request('POST', '/api/auth/login', {
    username: 'prince',
    pin: '1234',
  });
  const memberLogin = await request('POST', '/api/auth/login', {
    username: 'aryan',
    pin: '1234',
  });

  // Unauthenticated blocked
  const unauthAdmin = await request('GET', '/api/admin/overview');
  assert.equal(unauthAdmin.status, 401);

  // Member blocked from Admin endpoints
  const memberAdminOverview = await request(
    'GET',
    '/api/admin/overview',
    null,
    memberLogin.data.token
  );
  assert.equal(memberAdminOverview.status, 403);

  const memberResetPin = await request(
    'PUT',
    '/api/admin/members/3/reset-pin',
    { newPin: '5678' },
    memberLogin.data.token
  );
  assert.equal(memberResetPin.status, 403);

  // Admin allowed
  const adminOverview = await request(
    'GET',
    '/api/admin/overview',
    null,
    adminLogin.data.token
  );
  assert.equal(adminOverview.status, 200);
  assert.equal(adminOverview.data.members.length, 6);

  // Member dashboard allowed for both
  const memberDash = await request(
    'GET',
    '/api/member/dashboard',
    null,
    memberLogin.data.token
  );
  assert.equal(memberDash.status, 200);
  assert.equal(memberDash.data.member.username, 'aryan');
});

test('Profile update and PIN change work and persist', async () => {
  const login = await request('POST', '/api/auth/login', {
    username: 'darshil',
    pin: '1234',
  });
  const token = login.data.token;

  const profileRes = await request(
    'PUT',
    '/api/auth/profile',
    { name: 'Darshil Updated' },
    token
  );
  assert.equal(profileRes.status, 200);
  assert.equal(profileRes.data.member.name, 'Darshil Updated');

  const pinRes = await request(
    'PUT',
    '/api/auth/change-pin',
    { currentPin: '1234', newPin: '4321' },
    token
  );
  assert.equal(pinRes.status, 200);

  // Old PIN fails
  const oldPinLogin = await request('POST', '/api/auth/login', {
    username: 'darshil',
    pin: '1234',
  });
  assert.equal(oldPinLogin.status, 401);

  // New PIN succeeds
  const newPinLogin = await request('POST', '/api/auth/login', {
    username: 'darshil',
    pin: '4321',
  });
  assert.equal(newPinLogin.status, 200);
});

test('JWT persists across server restart against the same database', async () => {
  const login = await request('POST', '/api/auth/login', {
    username: 'jainik',
    pin: '1234',
  });
  const token = login.data.token;

  // Simulate server restart
  await new Promise((resolve) => server.close(resolve));
  await db.close();

  await db.init();
  await initSchema();
  await seedMembers();
  const app = createApp();
  server = app.listen(0);
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;

  const meRes = await request('GET', '/api/auth/me', null, token);
  assert.equal(meRes.status, 200);
  assert.equal(meRes.data.member.username, 'jainik');
});
