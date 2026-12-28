const crypto = require('node:crypto');
const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getMessaging: getFirebaseMessaging } = require('firebase-admin/messaging');
const db = require('../db');

let messagingInstance = null;
let initAttempted = false;
let initError = null;

function getMessaging() {
  if (!initAttempted) {
    initAttempted = true;
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (raw && raw.trim()) {
      try {
        let serviceAccount;
        try {
          serviceAccount = JSON.parse(raw);
        } catch {
          serviceAccount = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
        }
        const app =
          getApps().length > 0
            ? getApps()[0]
            : initializeApp({
                credential: cert(serviceAccount),
              });
        messagingInstance = getFirebaseMessaging(app);
        initError = null;
        console.log(
          `[FCM] Initialized firebase-admin successfully (project: ${serviceAccount.project_id || 'unknown'})`
        );
      } catch (err) {
        initError = err.message;
        console.error('[FCM] Failed to initialize firebase-admin:', err.message);
        messagingInstance = null;
      }
    } else {
      initError = 'FIREBASE_SERVICE_ACCOUNT not set';
    }
  }
  return messagingInstance;
}

function getFcmStatus() {
  const messaging = getMessaging();
  return {
    fcmConfigured: Boolean(messaging),
    initError,
  };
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
  console.log(
    `[FCM] Registered device token for member=${memberId} family=${familyId} platform=${cleanPlatform} tokenPrefix=${cleanToken.slice(0, 12)}...`
  );
  return { ok: true };
}

async function unregisterDeviceToken({ memberId, token }) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) return { ok: false };
  await db.run(
    'DELETE FROM fcm_device_tokens WHERE token = ? AND member_id = ?',
    [cleanToken, memberId]
  );
  console.log(
    `[FCM] Unregistered device token for member=${memberId} tokenPrefix=${cleanToken.slice(0, 12)}...`
  );
  return { ok: true };
}

async function sendToTokens(tokens, { title, body, data = {} }) {
  if (!tokens || !tokens.length) {
    console.log(`[FCM] No device tokens found for "${title}" — skipped`);
    return { sent: 0, skipped: true, reason: 'no_tokens' };
  }
  const messaging = getMessaging();
  if (!messaging) {
    console.log(`[FCM] Messaging not configured (${initError}) for "${title}" — skipped`);
    return { sent: 0, skipped: true, reason: 'fcm_not_configured' };
  }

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
        ttl: 86400 * 1000,
        notification: {
          channelId: 'chai_khata_alerts',
          sound: 'default',
          defaultVibrateTimings: true,
          visibility: 'public',
        },
      },
    });

    const invalidTokens = [];
    const messageIds = [];
    response.responses.forEach((r, idx) => {
      if (r.success) {
        messageIds.push(r.messageId);
      } else if (r.error) {
        const code = r.error.code || '';
        console.error(`[FCM] Delivery error for token[${idx}] code=${code}: ${r.error.message}`);
        if (
          code === 'messaging/registration-token-not-registered' ||
          code === 'messaging/invalid-registration-token'
        ) {
          invalidTokens.push(tokens[idx]);
        }
      }
    });

    console.log(
      `[FCM] Sent "${title}" -> success=${response.successCount}/${tokens.length} failure=${response.failureCount} messageIds=${JSON.stringify(messageIds)}`
    );

    if (invalidTokens.length) {
      const placeholders = invalidTokens.map(() => '?').join(',');
      await db.run(`DELETE FROM fcm_device_tokens WHERE token IN (${placeholders})`, invalidTokens);
      console.log(`[FCM] Pruned ${invalidTokens.length} invalid/expired token(s)`);
    }

    return { sent: response.successCount, failed: response.failureCount, messageIds };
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

async function dispatchNotificationEvent({
  eventId = null,
  familyId = 1,
  actorId = null,
  recipientId = null,
  recipientRole = 'member',
  title,
  body,
  data = {},
}) {
  const finalEventId = eventId || crypto.randomUUID();
  const eventType = String(data?.type || 'GENERAL');
  const fullData = { ...data, eventId: finalEventId };

  try {
    let inserted = false;
    if (db.type === 'postgres') {
      const res = await db.run(
        `INSERT INTO notification_events
         (event_id, family_id, actor_id, recipient_id, recipient_role, event_type, title, body, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (event_id) DO NOTHING`,
        [
          finalEventId,
          familyId,
          actorId,
          recipientId,
          recipientRole,
          eventType,
          String(title || 'Chai Khata'),
          String(body || ''),
          JSON.stringify(fullData),
        ]
      );
      inserted = res.changes === 1;
    } else {
      const res = await db.run(
        `INSERT OR IGNORE INTO notification_events
         (event_id, family_id, actor_id, recipient_id, recipient_role, event_type, title, body, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          finalEventId,
          familyId,
          actorId,
          recipientId,
          recipientRole,
          eventType,
          String(title || 'Chai Khata'),
          String(body || ''),
          JSON.stringify(fullData),
        ]
      );
      inserted = res.changes === 1;
    }

    if (!inserted) {
      console.log(`[FCM] Duplicate event ${finalEventId} (${eventType}) suppressed`);
      return { deduplicated: true, eventId: finalEventId, sent: 0 };
    }

    const delivery =
      recipientRole === 'admin'
        ? await sendPushToAdmins(familyId, { title, body, data: fullData })
        : await sendPushToMember(recipientId, { title, body, data: fullData });

    if (delivery?.sent > 0) {
      await db
        .run('UPDATE notification_events SET sent_count = ? WHERE event_id = ?', [
          delivery.sent,
          finalEventId,
        ])
        .catch(() => {});
    }

    return { ...delivery, eventId: finalEventId };
  } catch (err) {
    console.error('[FCM] dispatchNotificationEvent error:', err.message);
    return { sent: 0, eventId: finalEventId, error: err.message };
  }
}

module.exports = {
  registerDeviceToken,
  unregisterDeviceToken,
  sendPushToAdmins,
  sendPushToMember,
  dispatchNotificationEvent,
  getFcmStatus,
};
