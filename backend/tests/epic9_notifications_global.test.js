const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const TEST_DB_PATH = path.resolve(__dirname, '../data/test_epic9_global_notifs.db');
process.env.DB_TYPE = 'sqlite';
process.env.SQLITE_PATH = TEST_DB_PATH;
process.env.JWT_SECRET = 'epic9_global_notifs_secret_12345';

const db = require('../src/db');
const { initSchema } = require('../src/db/schema');
const { seedMembers } = require('../src/db/seed');
const { createApp } = require('../src/app');
const { formatOrderDiff } = require('../src/utils/orders');
const { dispatchNotificationEvent } = require('../src/services/pushNotifications');

let server;
let baseUrl;
let adminToken;
let rushilToken;
let rushilId;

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
  const rushilLogin = await request('POST', '/api/auth/login', {
    username: 'rushil',
    pin: '1234',
  });
  rushilToken = rushilLogin.data.token;
  rushilId = rushilLogin.data.member.id;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await db.close();
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
});

test('formatOrderDiff detects exact changes and suppresses no-op edits', () => {
  const noChange = formatOrderDiff(
    { tea_price: 10, gathiya_qty: 1, wafers_qty: 2, total_amount: 25 },
    { teaPrice: 10, gathiyaQty: 1, wafersQty: 2, totalAmount: 25 }
  );
  assert.equal(noChange.changed, false);
  assert.equal(noChange.summary, '');

  const diff = formatOrderDiff(
    { tea_price: 10, gathiya_qty: 1, wafers_qty: 3, total_amount: 30 },
    { teaPrice: 10, gathiyaQty: 1, wafersQty: 2, totalAmount: 25 }
  );
  assert.equal(diff.changed, true);
  assert.match(diff.summary, /wafers 3 → 2 pkt/);
  assert.match(diff.summary, /total ₹30 → ₹25/);
});

test('dispatchNotificationEvent deduplicates identical eventId and records audit history', async () => {
  const first = await dispatchNotificationEvent({
    eventId: 'unique-evt-001',
    familyId: 1,
    actorId: 1,
    recipientId: rushilId,
    recipientRole: 'member',
    title: 'Test Event',
    body: 'First delivery',
    data: { type: 'ORDER_ACCEPTED' },
  });
  assert.equal(first.deduplicated, undefined);

  const dup = await dispatchNotificationEvent({
    eventId: 'unique-evt-001',
    familyId: 1,
    actorId: 1,
    recipientId: rushilId,
    recipientRole: 'member',
    title: 'Test Event',
    body: 'Duplicate delivery',
    data: { type: 'ORDER_ACCEPTED' },
  });
  assert.equal(dup.deduplicated, true);
});

test('Global notification rule: edits, cancellations, adjustments, and settlements record events while no-ops do not', async () => {
  // 1. Create order -> ORDER_SUBMITTED
  const ordRes = await request(
    'POST',
    '/api/orders',
    { tea_price: 10, gathiya_qty: 1, wafers_qty: 3 },
    rushilToken
  );
  assert.equal(ordRes.status, 201);
  const orderId = ordRes.data.order.id;
  await new Promise((r) => setTimeout(r, 30));

  // 2. Unchanged edit -> no ORDER_EDITED event
  const noopEdit = await request(
    'PUT',
    `/api/orders/${orderId}`,
    { tea_price: 10, gathiya_qty: 1, wafers_qty: 3 },
    rushilToken
  );
  assert.equal(noopEdit.status, 200);
  await new Promise((r) => setTimeout(r, 30));
  const noopEvents = await db.query(
    "SELECT * FROM notification_events WHERE event_type = 'ORDER_EDITED'"
  );
  assert.equal(noopEvents.length, 0);

  // 3. Real edit -> ORDER_EDITED with diff
  const realEdit = await request(
    'PUT',
    `/api/orders/${orderId}`,
    { tea_price: 15, gathiya_qty: 1, wafers_qty: 2 },
    rushilToken
  );
  assert.equal(realEdit.status, 200);
  await new Promise((r) => setTimeout(r, 50));
  const editEvents = await db.query(
    "SELECT * FROM notification_events WHERE event_type = 'ORDER_EDITED'"
  );
  assert.equal(editEvents.length, 1);
  assert.match(editEvents[0].body, /Rushil edited Order/);
  assert.match(editEvents[0].body, /wafers 3 → 2 pkt/);

  // 4. Admin proposes adjustment, then replaces it -> both events recorded
  const prop1 = await request(
    'POST',
    `/api/admin/orders/${orderId}/adjustments`,
    {
      tea_price: 15,
      gathiya_qty: 1,
      wafers_qty: 1,
      explanation: 'Only 1 wafer left',
    },
    adminToken
  );
  assert.equal(prop1.status, 201);

  const prop2 = await request(
    'POST',
    `/api/admin/orders/${orderId}/adjustments`,
    {
      tea_price: 10,
      gathiya_qty: 1,
      wafers_qty: 1,
      explanation: 'Updated tea to ₹10 as well',
      replaceExisting: true,
    },
    adminToken
  );
  assert.equal(prop2.status, 201);
  await new Promise((r) => setTimeout(r, 50));

  const propEvents = await db.query(
    "SELECT * FROM notification_events WHERE event_type IN ('ORDER_ADJUSTMENT_PROPOSED', 'ORDER_ADJUSTMENT_REPLACED') ORDER BY id ASC"
  );
  assert.equal(propEvents.length, 2);
  assert.match(propEvents[0].body, /Prince/);
  assert.match(propEvents[1].body, /updated adjustment proposal \(v2\)/);

  // 5. Cancel pending order -> ORDER_CANCELLED
  const cancelRes = await request('DELETE', `/api/orders/${orderId}`, null, rushilToken);
  assert.equal(cancelRes.status, 200);
  await new Promise((r) => setTimeout(r, 50));
  const cancelEvents = await db.query(
    "SELECT * FROM notification_events WHERE event_type = 'ORDER_CANCELLED'"
  );
  assert.equal(cancelEvents.length, 1);

  // 6. Settle member balance -> BALANCE_SETTLED
  const settleRes = await request(
    'POST',
    `/api/khata/admin/members/${rushilId}/settle`,
    {},
    adminToken
  );
  assert.equal(settleRes.status, 200);
  await new Promise((r) => setTimeout(r, 50));
  const settleEvents = await db.query(
    "SELECT * FROM notification_events WHERE event_type = 'BALANCE_SETTLED' AND recipient_id = ?",
    [rushilId]
  );
  assert.equal(settleEvents.length, 1);
  assert.match(settleEvents[0].body, /Prince settled your account/);
});
