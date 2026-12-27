const db = require('../db');

let firebaseAdmin = null;
let initAttempted = false;

function getMessaging() {
  if (!initAttempted) {
    initAttempted = true;
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (raw && raw.trim()) {
      try {
        const admin = require('firebase-admin');
        let serviceAccount;
        try {
          serviceAccount = JSON.parse(raw);
        } catch {
          serviceAccount = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
        }
        if (!admin.apps.length) {
          admin.initializeApp({
            credential: admin.credential.cert(serviceAccount),
          });
        }
        firebaseAdmin = admin;
      } catch (err) {
        console.error('[FCM] Failed to initialize firebase-admin:', err.message);
        firebaseAdmin = null;
      }
    }
  }
  return firebaseAdmin ? firebaseAdmin.messaging() : null;
}

async function registerDeviceToken({ memberId, familyId = 1, token, platform = 'android' }) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) return { ok: false, reason: 'empty_token' };
  const cleanPlatform = String(platform || 'android').slice(0, 20);

  if (db.type === 'postgres') {
    await db.run(
      `INSERT INTO fcm_device_tokens (member_id, family_id, token, platform, updated_at)
       VALUES (?, ?, ?, ?, NOW())
       ON CONFLICT (token) DO UPDATE SET
         member_id = EXCLUDED.member_id,
         family_id = EXCLUDED.family_id,
         platform = EXCLUDED.platform,
         updated_at = NOW()`,
      [memberId, familyId, cleanToken, cleanPlatform]
    );
  } else {
    await db.run(
      `INSERT INTO fcm_device_tokens (member_id, family_id, token, platform, updated_at)
       VALUES (?, ?, ?, ?, datetime('now'))
       ON CONFLICT (token) DO UPDATE SET
         member_id = excluded.member_id,
         family_id = excluded.family_id,
         platform = excluded.platform,
         updated_at = datetime('now')`,
      [memberId, familyId, cleanToken, cleanPlatform]
    );
  }
  return { ok: true };
}

async function unregisterDeviceToken({ memberId, token }) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) return { ok: false };
  await db.run(
    'DELETE FROM fcm_device_tokens WHERE token = ? AND member_id = ?',
    [cleanToken, memberId]
  );
  return { ok: true };
}

async function sendToTokens(tokens, { title, body, data = {} }) {
  if (!tokens || !tokens.length) return { sent: 0, skipped: true };
  const messaging = getMessaging();
  if (!messaging) return { sent: 0, skipped: true, reason: 'fcm_not_configured' };

  const stringData = {};
  for (const [k, v] of Object.entries(data || {})) {
    if (v !== undefined && v !== null) {
      stringData[String(k)] = String(v);
    }
  }

  try {
    const response = await messaging.sendEachForMulticast({
      tokens,
      notification: {
        title: String(title || 'Chai Khata'),
        body: String(body || ''),
      },
      data: stringData,
      android: {
        priority: 'high',
        notification: {
          channelId: 'chai_khata_alerts',
          sound: 'default',
          defaultVibrateTimings: true,
          visibility: 'public',
        },
      },
    });

    // Prune invalid/unregistered tokens
    const invalidTokens = [];
    response.responses.forEach((r, idx) => {
      if (!r.success && r.error) {
        const code = r.error.code || '';
        if (
          code === 'messaging/registration-token-not-registered' ||
          code === 'messaging/invalid-registration-token'
        ) {
          invalidTokens.push(tokens[idx]);
        }
      }
    });

    if (invalidTokens.length) {
      const placeholders = invalidTokens.map(() => '?').join(',');
      await db.run(`DELETE FROM fcm_device_tokens WHERE token IN (${placeholders})`, invalidTokens);
    }

    return { sent: response.successCount, failed: response.failureCount };
  } catch (err) {
    console.error('[FCM] Push send error:', err.message);
    return { sent: 0, error: err.message };
  }
}

async function sendPushToAdmins(familyId, payload) {
  try {
    const rows = await db.query(
      `SELECT DISTINCT dt.token
       FROM fcm_device_tokens dt
       JOIN members m ON m.id = dt.member_id
       WHERE m.role = 'admin' AND m.is_active = ? AND dt.family_id = ?`,
      [db.type === 'postgres' ? true : 1, familyId]
    );
    const tokens = rows.map((r) => r.token);
    return await sendToTokens(tokens, payload);
  } catch (err) {
    console.error('[FCM] sendPushToAdmins error:', err.message);
    return { sent: 0 };
  }
}

async function sendPushToMember(memberId, payload) {
  try {
    const rows = await db.query(
      `SELECT DISTINCT token FROM fcm_device_tokens WHERE member_id = ?`,
      [memberId]
    );
    const tokens = rows.map((r) => r.token);
    return await sendToTokens(tokens, payload);
  } catch (err) {
    console.error('[FCM] sendPushToMember error:', err.message);
    return { sent: 0 };
  }
}

module.exports = {
  registerDeviceToken,
  unregisterDeviceToken,
  sendPushToAdmins,
  sendPushToMember,
};
