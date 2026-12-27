const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const TEST_DB_PATH = path.resolve(__dirname, '../data/test_push_notifications.db');
process.env.DB_TYPE = 'sqlite';
process.env.SQLITE_PATH = TEST_DB_PATH;
process.env.JWT_SECRET = 'push_notif_test_secret_12345';
delete process.env.FIREBASE_SERVICE_ACCOUNT;

const db = require('../src/db');
const { initSchema } = require('../src/db/schema');
const { seedMembers } = require('../src/db/seed');
const { createApp } = require('../src/app');
const {
  sendPushToAdmins,
  sendPushToMember,
} = require('../src/services/pushNotifications');

let server;
let baseUrl;
let adminToken;
let memberToken;
let memberId;

function request(method, urlPath, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, baseUrl);
    const payload = body ? JSON.stringify(body) : null;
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
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  const adminLogin = await request('POST', '/api/auth/login', {
    username: 'prince',
    pin: '1234',
  });
  adminToken = adminLogin.data.token;

  const memberLogin = await request('POST', '/api/auth/login', {
    username: 'rushil',
    pin: '1234',
  });
  memberToken = memberLogin.data.token;
  memberId = memberLogin.data.member.id;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await db.close();
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
});

test('POST /api/sync/push-token rejects invalid token', async () => {
  const res = await request('POST', '/api/sync/push-token', { token: 'short' }, memberToken);
  assert.equal(res.status, 400);
});

test('POST and DELETE /api/sync/push-token register and unregister FCM device token', async () => {
  const sampleToken = 'fcm_test_device_token_1234567890_abcdef';
  const reg = await request(
    'POST',
    '/api/sync/push-token',
    { token: sampleToken, platform: 'android' },
    memberToken
  );
  assert.equal(reg.status, 200);
  assert.equal(reg.data.ok, true);

  const row = await db.get('SELECT * FROM fcm_device_tokens WHERE token = ?', [sampleToken]);
  assert.ok(row);
  assert.equal(row.member_id, memberId);
  assert.equal(row.platform, 'android');

  // Re-registering with admin reassigns ownership cleanly
  const adminReg = await request(
    'POST',
    '/api/sync/push-token',
    { token: sampleToken, platform: 'android' },
    adminToken
  );
  assert.equal(adminReg.status, 200);

  // Multiple devices per account: register a second device token for admin
  const secondToken = 'fcm_test_device_token_2_9876543210_xyz';
  const adminReg2 = await request(
    'POST',
    '/api/sync/push-token',
    { token: secondToken, platform: 'android' },
    adminToken
  );
  assert.equal(adminReg2.status, 200);

  const statusRes = await request('GET', '/api/sync/push-status', null, adminToken);
  assert.equal(statusRes.status, 200);
  assert.equal(statusRes.data.myRegisteredDevices, 2);

  // Gracefully no-ops when FIREBASE_SERVICE_ACCOUNT is unset
  const adminPush = await sendPushToAdmins(1, { title: 'Test', body: 'Hello Admin' });
  assert.equal(adminPush.skipped, true);

  const memberPush = await sendPushToMember(memberId, { title: 'Test', body: 'Hello Member' });
  assert.equal(memberPush.skipped, true);

  const del = await request(
    'DELETE',
    '/api/sync/push-token',
    { token: sampleToken },
    adminToken
  );
  assert.equal(del.status, 200, JSON.stringify(del.data));

  const deletedRow = await db.get('SELECT * FROM fcm_device_tokens WHERE token = ?', [sampleToken]);
  assert.equal(deletedRow, null);

  // Second device remains registered
  const statusAfter = await request('GET', '/api/sync/push-token', null, adminToken);
  const statusAfter2 = await request('GET', '/api/sync/push-status', null, adminToken);
  assert.equal(statusAfter2.data.myRegisteredDevices, 1);

  await request('DELETE', '/api/sync/push-token', { token: secondToken }, adminToken);
});
