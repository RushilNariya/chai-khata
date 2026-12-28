const express = require('express');
const db = require('../db');
const { authenticateJWT } = require('../middleware/auth');
const {
  registerDeviceToken,
  unregisterDeviceToken,
  getFcmStatus,
} = require('../services/pushNotifications');

const router = express.Router();

router.use(authenticateJWT);

/**
 * GET /api/sync/version
 * Lightweight incremental sync check for web & Android clients.
 * Returns only the family's current sync_version and updated_at timestamp.
 */
router.get('/version', async (req, res, next) => {
  try {
    const family = await db.get(
      'SELECT id, name, sync_version, updated_at FROM families WHERE id = ?',
      [req.user.familyId]
    );
    res.json({
      familyId: req.user.familyId,
      syncVersion: Number(family?.sync_version || 1),
      updatedAt: family?.updated_at || null,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/sync/notifications
 * Returns recent request/response notification events relevant to the signed-in user.
 */
router.get('/notifications', async (req, res, next) => {
  try {
    const familyId = req.user.familyId;
    const isAdmin = req.user.role === 'admin';
    const events = [];

    if (isAdmin) {
      const [pendingOrders, pendingClaims, pendingResets] = await Promise.all([
        db.query(
          `SELECT o.id, o.total_amount, o.created_at, m.name AS member_name
           FROM daily_orders o
           JOIN members m ON m.id = o.member_id
           WHERE o.family_id = ? AND o.status = 'pending'
           ORDER BY o.id DESC
           LIMIT 10`,
          [familyId]
        ),
        db.query(
          `SELECT sc.id, sc.amount, sc.created_at, m.name AS member_name
           FROM settlement_claims sc
           JOIN members m ON m.id = sc.member_id
           WHERE sc.family_id = ? AND sc.status = 'pending'
           ORDER BY sc.id DESC
           LIMIT 10`,
          [familyId]
        ),
        db.query(
          `SELECT pr.id, pr.created_at, m.name AS member_name
           FROM pin_reset_requests pr
           JOIN members m ON m.id = pr.member_id
           WHERE pr.family_id = ? AND pr.status = 'pending'
           ORDER BY pr.id DESC
           LIMIT 10`,
          [familyId]
        ),
      ]);

      for (const o of pendingOrders) {
        events.push({
          id: `order-pending-${o.id}`,
          type: 'order_request',
          title: 'New Order Request',
          body: `${o.member_name} ordered ₹${o.total_amount} (#${String(o.id).padStart(3, '0')})`,
          tab: 'admin',
          timestamp: o.created_at,
        });
      }
      for (const c of pendingClaims) {
        events.push({
          id: `claim-pending-${c.id}`,
          type: 'payment_claim',
          title: 'Payment Verification Needed',
          body: `${c.member_name} tapped "Yes, I Paid" (₹${c.amount})`,
          tab: 'finance',
          timestamp: c.created_at,
        });
      }
      for (const p of pendingResets) {
        events.push({
          id: `pinreset-pending-${p.id}`,
          type: 'pin_reset_request',
          title: 'Forgot PIN Request',
          body: `${p.member_name} requested a PIN reset`,
          tab: 'admin',
          timestamp: p.created_at,
        });
      }
    }

    const [myOrders, myClaims] = await Promise.all([
      db.query(
        `SELECT id, total_amount, status, reviewed_at, updated_at
         FROM daily_orders
         WHERE family_id = ? AND member_id = ? AND status IN ('accepted', 'rejected')
         ORDER BY id DESC
         LIMIT 10`,
        [familyId, req.user.id]
      ),
      db.query(
        `SELECT id, amount, status, reviewed_at, created_at
         FROM settlement_claims
         WHERE family_id = ? AND member_id = ? AND status IN ('confirmed', 'rejected')
         ORDER BY id DESC
         LIMIT 5`,
        [familyId, req.user.id]
      ),
    ]);

    for (const o of myOrders) {
      events.push({
        id: `order-${o.status}-${o.id}`,
        type: o.status === 'accepted' ? 'order_accepted' : 'order_rejected',
        title: o.status === 'accepted' ? 'Order Accepted' : 'Order Rejected',
        body: `Order #${String(o.id).padStart(3, '0')} (₹${o.total_amount}) was ${o.status}`,
        tab: 'member',
        timestamp: o.reviewed_at || o.updated_at,
      });
    }
    for (const c of myClaims) {
      events.push({
        id: `claim-${c.status}-${c.id}`,
        type: c.status === 'confirmed' ? 'payment_confirmed' : 'payment_rejected',
        title: c.status === 'confirmed' ? 'Payment Verified (₹0)' : 'Payment Claim Rejected',
        body:
          c.status === 'confirmed'
            ? `Admin verified your ₹${c.amount} payment. Balance reset to ₹0.`
            : `Admin rejected your ₹${c.amount} payment claim.`,
        tab: 'member',
        timestamp: c.reviewed_at || c.created_at,
      });
    }

    if (req.user.role === 'admin') {
      const adjResponses = await db.query(
        `SELECT ap.id, ap.order_id, ap.status, ap.orig_total_amount, ap.prop_total_amount, ap.responded_at, m.name AS member_name
         FROM order_adjustment_proposals ap
         JOIN members m ON m.id = ap.member_id
         WHERE ap.family_id = ? AND ap.status IN ('accepted', 'rejected')
         ORDER BY ap.id DESC
         LIMIT 10`,
        [familyId]
      );
      for (const a of adjResponses) {
        events.push({
          id: `adj-resp-${a.status}-${a.id}`,
          type: a.status === 'accepted' ? 'adjustment_accepted' : 'adjustment_rejected',
          title: a.status === 'accepted' ? 'Adjustment Accepted' : 'Adjustment Rejected',
          body:
            a.status === 'accepted'
              ? `${a.member_name} accepted order adjustment (₹${a.orig_total_amount} → ₹${a.prop_total_amount})`
              : `${a.member_name} rejected order adjustment for #${String(a.order_id).padStart(3, '0')}`,
          tab: 'admin',
          timestamp: a.responded_at,
        });
      }
    } else {
      const myAdjustments = await db.query(
        `SELECT id, order_id, status, prop_total_amount, explanation, created_at, updated_at
         FROM order_adjustment_proposals
         WHERE family_id = ? AND member_id = ? AND status IN ('pending', 'cancelled', 'replaced')
         ORDER BY id DESC
         LIMIT 10`,
        [familyId, req.user.id]
      );
      for (const a of myAdjustments) {
        events.push({
          id: `adj-mem-${a.status}-${a.id}`,
          type: `adjustment_${a.status}`,
          title:
            a.status === 'pending'
              ? 'Order Adjustment Request'
              : a.status === 'cancelled'
                ? 'Adjustment Cancelled'
                : 'Adjustment Replaced',
          body:
            a.status === 'pending'
              ? `Admin requested a change to Order #${String(a.order_id).padStart(3, '0')}: ${a.explanation}`
              : `Order #${String(a.order_id).padStart(3, '0')} adjustment was ${a.status}`,
          tab: 'member',
          timestamp: a.updated_at || a.created_at,
        });
      }
    }

    const family = await db.get('SELECT sync_version FROM families WHERE id = ?', [familyId]);
    return res.json({
      syncVersion: Number(family?.sync_version || 1),
      events,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/sync/push-token
 * Register or refresh an FCM device token for the authenticated user.
 */
router.post('/push-token', async (req, res, next) => {
  try {
    const { token, platform } = req.body || {};
    if (!token || typeof token !== 'string' || token.trim().length < 10) {
      return res.status(400).json({ error: 'Valid FCM token is required' });
    }
    await registerDeviceToken({
      memberId: req.user.id,
      familyId: req.user.familyId || 1,
      token: token.trim(),
      platform: platform || 'android',
    });
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/sync/push-token
 * Remove an FCM device token on logout so the logged-out user stops receiving pushes on this device.
 */
router.delete('/push-token', async (req, res, next) => {
  try {
    const { token } = req.body || {};
    if (token && typeof token === 'string') {
      await unregisterDeviceToken({ memberId: req.user.id, token: token.trim() });
    }
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/sync/push-status
 * Diagnostic endpoint to verify FCM initialization and registered device count for the user.
 */
router.get('/push-status', async (req, res, next) => {
  try {
    const status = getFcmStatus();
    const myTokens = await db.get(
      'SELECT COUNT(*) AS count FROM fcm_device_tokens WHERE member_id = ?',
      [req.user.id]
    );
    return res.json({
      fcmConfigured: status.fcmConfigured,
      initError: status.fcmConfigured ? null : status.initError,
      myRegisteredDevices: Number(myTokens?.count || 0),
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
