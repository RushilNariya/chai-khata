const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { authenticateJWT, requireRole } = require('../middleware/auth');
const { buildShopkeeperSummary, getTodayDate, validateOrderInput, formatOrderDiff } = require('../utils/orders');
const { bumpFamilySyncVersion } = require('../utils/syncVersion');
const { getSyncStatus, syncToGoogleSheets, triggerBackgroundSync } = require('../services/googleSheets');
const { dispatchNotificationEvent } = require('../services/pushNotifications');

const router = express.Router();

router.use(authenticateJWT, requireRole('admin'));

/**
 * GET /api/admin/overview
 * Admin-only overview of members within the Admin's family.
 */
router.get('/overview', async (req, res, next) => {
  try {
    const familyId = req.user.familyId;
    const members = await db.query(
      `SELECT m.id, m.username, m.name, m.role, m.is_active, m.created_at, m.updated_at
       FROM members m
       JOIN family_members fm ON fm.member_id = m.id
       WHERE fm.family_id = ?
       ORDER BY m.id ASC`,
      [familyId]
    );
    const dbHealthy = await db.healthCheck();

    res.json({
      system: {
        dbType: db.type,
        dbConnected: dbHealthy,
        totalMembers: members.length,
        activeMembers: members.filter((m) => Boolean(m.is_active)).length,
      },
      members,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * PUT /api/admin/members/:id/reset-pin
 * Admin-only operation to reset a family member's PIN.
 */
router.put('/members/:id/reset-pin', async (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    const { newPin } = req.body || {};

    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: 'Invalid member ID' });
    }
    if (!newPin || typeof newPin !== 'string' || !/^\d{4,6}$/.test(newPin)) {
      return res.status(400).json({ error: 'New PIN must be 4 to 6 digits' });
    }

    const target = await db.get(
      `SELECT m.id, m.username, m.name
       FROM members m
       JOIN family_members fm ON fm.member_id = m.id
       WHERE m.id = ? AND fm.family_id = ?`,
      [targetId, req.user.familyId]
    );
    if (!target) {
      return res.status(404).json({ error: 'Member not found in your family' });
    }

    const newPinHash = await bcrypt.hash(newPin, 10);
    const nowExpr = db.type === 'postgres' ? 'NOW()' : "datetime('now')";
    await db.run(
      `UPDATE members SET pin_hash = ?, updated_at = ${nowExpr} WHERE id = ?`,
      [newPinHash, targetId]
    );

    return res.json({
      message: `PIN reset successfully for ${target.name}`,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/admin/pin-resets
 * List pending Forgot PIN requests for the Admin's family.
 */
router.get('/pin-resets', async (req, res, next) => {
  try {
    const requests = await db.query(
      `SELECT pr.id, pr.member_id, pr.status, pr.created_at,
              m.name AS member_name, m.username AS member_username
       FROM pin_reset_requests pr
       JOIN members m ON m.id = pr.member_id
       WHERE pr.family_id = ? AND pr.status = 'pending'
       ORDER BY pr.id DESC`,
      [req.user.familyId]
    );
    return res.json({ requests });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/pin-resets/:id/approve
 */
router.post('/pin-resets/:id/approve', async (req, res, next) => {
  try {
    const requestId = Number(req.params.id);
    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ error: 'Invalid request ID' });
    }

    const result = await db.transaction(async (tx) => {
      const row = await tx.get(
        `SELECT pr.*, m.name AS member_name
         FROM pin_reset_requests pr
         JOIN members m ON m.id = pr.member_id
         WHERE pr.id = ? AND pr.family_id = ?`,
        [requestId, req.user.familyId]
      );
      if (!row) {
        return { status: 404, body: { error: 'Forgot PIN request not found' } };
      }
      if (row.status !== 'pending') {
        return { status: 400, body: { error: `Request is already ${row.status}` } };
      }

      const nowExpr = tx.type === 'postgres' ? 'NOW()' : "datetime('now')";
      await tx.run(
        `UPDATE pin_reset_requests
         SET status = 'approved', reviewed_by = ?, reviewed_at = ${nowExpr}
         WHERE id = ?`,
        [req.user.id, requestId]
      );
      await bumpFamilySyncVersion(tx, req.user.familyId);

      return {
        status: 200,
        memberId: row.member_id,
        body: {
          message: `Approved Forgot PIN for ${row.member_name}. They can now set a new PIN.`,
        },
      };
    });

    if (result.status === 200 && result.memberId) {
      void dispatchNotificationEvent({
        eventId: `pin-approve-${requestId}`,
        familyId: req.user.familyId,
        actorId: req.user.id,
        recipientId: result.memberId,
        recipientRole: 'member',
        title: 'Forgot PIN Approved',
        body: `${req.user.name} approved your PIN reset request. Open Chai Khata to set a new PIN.`,
        data: {
          type: 'PIN_RESET_APPROVED',
          target: 'login',
          requestId,
        },
      }).catch(() => {});
    }

    return res.status(result.status).json(result.body);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/pin-resets/:id/reject
 */
router.post('/pin-resets/:id/reject', async (req, res, next) => {
  try {
    const requestId = Number(req.params.id);
    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ error: 'Invalid request ID' });
    }

    const result = await db.transaction(async (tx) => {
      const row = await tx.get(
        `SELECT pr.*, m.name AS member_name
         FROM pin_reset_requests pr
         JOIN members m ON m.id = pr.member_id
         WHERE pr.id = ? AND pr.family_id = ?`,
        [requestId, req.user.familyId]
      );
      if (!row) {
        return { status: 404, body: { error: 'Forgot PIN request not found' } };
      }
      if (row.status !== 'pending') {
        return { status: 400, body: { error: `Request is already ${row.status}` } };
      }

      const nowExpr = tx.type === 'postgres' ? 'NOW()' : "datetime('now')";
      await tx.run(
        `UPDATE pin_reset_requests
         SET status = 'rejected', reviewed_by = ?, reviewed_at = ${nowExpr}
         WHERE id = ?`,
        [req.user.id, requestId]
      );
      await bumpFamilySyncVersion(tx, req.user.familyId);

      return {
        status: 200,
        memberId: row.member_id,
        body: {
          message: `Rejected Forgot PIN request for ${row.member_name}.`,
        },
      };
    });

    if (result.status === 200 && result.memberId) {
      void dispatchNotificationEvent({
        eventId: `pin-reject-${requestId}`,
        familyId: req.user.familyId,
        actorId: req.user.id,
        recipientId: result.memberId,
        recipientRole: 'member',
        title: 'Forgot PIN Rejected',
        body: `${req.user.name} rejected your Forgot PIN request.`,
        data: {
          type: 'PIN_RESET_REJECTED',
          target: 'login',
          requestId,
        },
      }).catch(() => {});
    }

    return res.status(result.status).json(result.body);
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/admin/orders?date=YYYY-MM-DD
 * List all family member requests for a date + cumulative summary + syncVersion.
 */
router.get('/orders', async (req, res, next) => {
  try {
    const familyId = req.user.familyId;
    const orderDate =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : getTodayDate();

    const [orders, dayRow, familyRow, adjustments] = await Promise.all([
      db.query(
        `SELECT o.*, m.name AS member_name, m.username AS member_username, m.role AS member_role
         FROM daily_orders o
         JOIN members m ON m.id = o.member_id
         WHERE o.family_id = ? AND o.order_date = ?
         ORDER BY o.id ASC`,
        [familyId, orderDate]
      ),
      db.get(
        'SELECT status, closed_at FROM daily_accounts WHERE family_id = ? AND account_date = ?',
        [familyId, orderDate]
      ),
      db.get('SELECT sync_version FROM families WHERE id = ?', [familyId]),
      db.query(
        `SELECT ap.*, m.name AS member_name, o.order_date
         FROM order_adjustment_proposals ap
         JOIN daily_orders o ON o.id = ap.order_id
         JOIN members m ON m.id = ap.member_id
         WHERE ap.family_id = ? AND (o.order_date = ? OR ap.status = 'pending')
         ORDER BY ap.id DESC`,
        [familyId, orderDate]
      ),
    ]);

    const summary = buildShopkeeperSummary(orders);
    res.json({
      orderDate,
      syncVersion: Number(familyRow?.sync_version || 1),
      dayStatus: dayRow?.status || 'open',
      closedAt: dayRow?.closed_at || null,
      orders,
      summary,
      adjustments,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/admin/day/close
 */
router.post('/day/close', async (req, res, next) => {
  try {
    const familyId = req.user.familyId;
    const rawDate = req.body?.date;
    const accountDate =
      typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : getTodayDate();

    const existing = await db.get(
      'SELECT status FROM daily_accounts WHERE family_id = ? AND account_date = ?',
      [familyId, accountDate]
    );
    if (existing?.status === 'closed') {
      return res.status(409).json({ error: `Account for ${accountDate} is already closed.` });
    }

    const nowExpr = db.type === 'postgres' ? 'NOW()' : "datetime('now')";
    await db.transaction(async (tx) => {
      if (existing) {
        await tx.run(
          `UPDATE daily_accounts SET status = 'closed', closed_by = ?, closed_at = ${nowExpr} WHERE family_id = ? AND account_date = ?`,
          [req.user.id, familyId, accountDate]
        );
      } else {
        await tx.run(
          `INSERT INTO daily_accounts (account_date, family_id, status, closed_by, closed_at) VALUES (?, ?, 'closed', ?, ${nowExpr})`,
          [accountDate, familyId, req.user.id]
        );
      }
      await bumpFamilySyncVersion(tx, familyId);
    });

    return res.json({
      message: `Closed account for ${accountDate}. All orders and balances are preserved.`,
      accountDate,
      dayStatus: 'closed',
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/day/reopen
 */
router.post('/day/reopen', async (req, res, next) => {
  try {
    const familyId = req.user.familyId;
    const rawDate = req.body?.date;
    const accountDate =
      typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : getTodayDate();

    await db.transaction(async (tx) => {
      await tx.run(
        "UPDATE daily_accounts SET status = 'open', closed_by = NULL, closed_at = NULL WHERE family_id = ? AND account_date = ?",
        [familyId, accountDate]
      );
      await bumpFamilySyncVersion(tx, familyId);
    });

    return res.json({
      message: `Reopened account for ${accountDate}.`,
      accountDate,
      dayStatus: 'open',
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/admin/day/history
 */
router.get('/day/history', async (req, res, next) => {
  try {
    const familyId = req.user.familyId;
    const rows = await db.query(
      `SELECT
         o.order_date,
         COUNT(*) AS accepted_count,
         SUM(CASE WHEN o.tea_price = 10 THEN 1 ELSE 0 END) AS tea10_count,
         SUM(CASE WHEN o.tea_price = 15 THEN 1 ELSE 0 END) AS tea15_count,
         SUM(CASE WHEN o.tea_price = 20 THEN 1 ELSE 0 END) AS tea20_count,
         COALESCE(SUM(o.gathiya_qty), 0) AS gathiya_packets,
         COALESCE(SUM(o.wafers_qty), 0) AS wafers_packets,
         COALESCE(SUM(o.total_amount), 0) AS total_amount,
         COALESCE(d.status, 'open') AS day_status
       FROM daily_orders o
       LEFT JOIN daily_accounts d ON d.account_date = o.order_date AND d.family_id = o.family_id
       WHERE o.family_id = ? AND o.status = 'accepted'
       GROUP BY o.order_date, d.status
       ORDER BY o.order_date DESC
       LIMIT 30`,
      [familyId]
    );

    res.json({
      days: rows.map((r) => ({
        orderDate: r.order_date,
        dayStatus: r.day_status,
        acceptedCount: Number(r.accepted_count),
        tea10Count: Number(r.tea10_count),
        tea15Count: Number(r.tea15_count),
        tea20Count: Number(r.tea20_count),
        gathiyaPackets: Number(r.gathiya_packets),
        wafersPackets: Number(r.wafers_packets),
        totalAmount: Number(r.total_amount),
      })),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/admin/orders/:id/accept
 */
router.post('/orders/:id/accept', async (req, res, next) => {
  try {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'Invalid order ID' });
    }

    const familyId = req.user.familyId;
    const result = await db.transaction(async (tx) => {
      const existing = await tx.get(
        'SELECT * FROM daily_orders WHERE id = ? AND family_id = ?',
        [orderId, familyId]
      );
      if (!existing) {
        return { status: 404, error: 'Order not found' };
      }
      if (existing.status !== 'pending') {
        return {
          status: 409,
          error: `Order has already been ${existing.status}. Duplicate acceptance is not allowed.`,
        };
      }

      const dayRow = await tx.get(
        'SELECT status FROM daily_accounts WHERE family_id = ? AND account_date = ?',
        [familyId, existing.order_date]
      );
      if (dayRow?.status === 'closed') {
        return {
          status: 409,
          error: `Account for ${existing.order_date} is closed. Reopen it before accepting orders.`,
        };
      }

      const nowExpr = tx.type === 'postgres' ? 'NOW()' : "datetime('now')";
      const updateInfo = await tx.run(
        `UPDATE daily_orders
         SET status = 'accepted', reviewed_by = ?, reviewed_at = ${nowExpr}, updated_at = ${nowExpr}
         WHERE id = ? AND family_id = ? AND status = 'pending'`,
        [req.user.id, orderId, familyId]
      );

      if (updateInfo.changes !== 1) {
        return {
          status: 409,
          error: 'Order could not be accepted because it is no longer pending.',
        };
      }

      await tx.run(
        `INSERT INTO expenses (family_id, order_id, member_id, expense_date, tea_price, gathiya_qty, wafers_qty, amount)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          familyId,
          existing.id,
          existing.member_id,
          existing.order_date,
          existing.tea_price,
          existing.gathiya_qty,
          existing.wafers_qty,
          existing.total_amount,
        ]
      );

      await bumpFamilySyncVersion(tx, familyId);
      const updated = await tx.get('SELECT * FROM daily_orders WHERE id = ?', [
        orderId,
      ]);
      return { status: 200, order: updated };
    });

    if (result.error) {
      return res.status(result.status).json({ error: result.error });
    }
    triggerBackgroundSync();
    if (result.order) {
      void dispatchNotificationEvent({
        eventId: `order-accept-${result.order.id}`,
        familyId,
        actorId: req.user.id,
        recipientId: result.order.member_id,
        recipientRole: 'member',
        title: 'Order Accepted ✓',
        body: `${req.user.name} accepted your Order #${String(result.order.id).padStart(3, '0')} (₹${result.order.total_amount}).`,
        data: {
          type: 'ORDER_ACCEPTED',
          target: 'member-orders',
          orderId: result.order.id,
          orderDate: result.order.order_date,
        },
      }).catch(() => {});
    }
    return res.json({
      message: 'Order accepted and recorded in expenses',
      order: result.order,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/orders/:id/reject
 */
router.post('/orders/:id/reject', async (req, res, next) => {
  try {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'Invalid order ID' });
    }

    const familyId = req.user.familyId;
    const result = await db.transaction(async (tx) => {
      const existing = await tx.get(
        'SELECT * FROM daily_orders WHERE id = ? AND family_id = ?',
        [orderId, familyId]
      );
      if (!existing) {
        return { status: 404, error: 'Order not found' };
      }
      if (existing.status !== 'pending') {
        return {
          status: 409,
          error: `Order has already been ${existing.status}.`,
        };
      }

      const dayRow = await tx.get(
        'SELECT status FROM daily_accounts WHERE family_id = ? AND account_date = ?',
        [familyId, existing.order_date]
      );
      if (dayRow?.status === 'closed') {
        return {
          status: 409,
          error: `Account for ${existing.order_date} is closed. Reopen it before rejecting orders.`,
        };
      }

      const nowExpr = tx.type === 'postgres' ? 'NOW()' : "datetime('now')";
      const updateInfo = await tx.run(
        `UPDATE daily_orders
         SET status = 'rejected', reviewed_by = ?, reviewed_at = ${nowExpr}, updated_at = ${nowExpr}
         WHERE id = ? AND family_id = ? AND status = 'pending'`,
        [req.user.id, orderId, familyId]
      );

      if (updateInfo.changes !== 1) {
        return {
          status: 409,
          error: 'Order could not be rejected because it is no longer pending.',
        };
      }

      await bumpFamilySyncVersion(tx, familyId);
      const updated = await tx.get('SELECT * FROM daily_orders WHERE id = ?', [
        orderId,
      ]);
      return { status: 200, order: updated };
    });

    if (result.error) {
      return res.status(result.status).json({ error: result.error });
    }
    if (result.order) {
      void dispatchNotificationEvent({
        eventId: `order-reject-${result.order.id}`,
        familyId,
        actorId: req.user.id,
        recipientId: result.order.member_id,
        recipientRole: 'member',
        title: 'Order Rejected',
        body: `${req.user.name} rejected your Order #${String(result.order.id).padStart(3, '0')} (₹${result.order.total_amount}).`,
        data: {
          type: 'ORDER_REJECTED',
          target: 'member-orders',
          orderId: result.order.id,
          orderDate: result.order.order_date,
        },
      }).catch(() => {});
    }
    return res.json({
      message: 'Order rejected',
      order: result.order,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/orders/accept-all
 */
router.post('/orders/accept-all', async (req, res, next) => {
  try {
    const familyId = req.user.familyId;
    const rawDate = req.body?.date;
    const orderDate =
      typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : getTodayDate();

    const result = await db.transaction(async (tx) => {
      const dayRow = await tx.get(
        'SELECT status FROM daily_accounts WHERE family_id = ? AND account_date = ?',
        [familyId, orderDate]
      );
      if (dayRow?.status === 'closed') {
        return {
          error: `Account for ${orderDate} is closed. Reopen it before accepting orders.`,
        };
      }

      const pendingOrders = await tx.query(
        "SELECT * FROM daily_orders WHERE family_id = ? AND order_date = ? AND status = 'pending' ORDER BY id ASC",
        [familyId, orderDate]
      );

      let acceptedCount = 0;
      let totalAcceptedAmount = 0;
      const acceptedByMember = new Map();
      const nowExpr = tx.type === 'postgres' ? 'NOW()' : "datetime('now')";

      for (const order of pendingOrders) {
        const updateInfo = await tx.run(
          `UPDATE daily_orders
           SET status = 'accepted', reviewed_by = ?, reviewed_at = ${nowExpr}, updated_at = ${nowExpr}
           WHERE id = ? AND family_id = ? AND status = 'pending'`,
          [req.user.id, order.id, familyId]
        );

        if (updateInfo.changes === 1) {
          await tx.run(
            `INSERT INTO expenses (family_id, order_id, member_id, expense_date, tea_price, gathiya_qty, wafers_qty, amount)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              familyId,
              order.id,
              order.member_id,
              order.order_date,
              order.tea_price,
              order.gathiya_qty,
              order.wafers_qty,
              order.total_amount,
            ]
          );
          acceptedCount += 1;
          totalAcceptedAmount += Number(order.total_amount);
          const prev = acceptedByMember.get(order.member_id) || { count: 0, amount: 0 };
          acceptedByMember.set(order.member_id, {
            count: prev.count + 1,
            amount: prev.amount + Number(order.total_amount),
          });
        }
      }

      if (acceptedCount > 0) {
        await bumpFamilySyncVersion(tx, familyId);
      }

      return {
        acceptedCount,
        totalAcceptedAmount,
        memberNotifs: Array.from(acceptedByMember.entries()),
      };
    });

    if (result.error) {
      return res.status(409).json({ error: result.error });
    }
    if (result.acceptedCount > 0) {
      triggerBackgroundSync();
      for (const [memberId, info] of result.memberNotifs || []) {
        void dispatchNotificationEvent({
          eventId: `orders-accept-all-${orderDate}-${memberId}-${Date.now()}`,
          familyId,
          actorId: req.user.id,
          recipientId: memberId,
          recipientRole: 'member',
          title: 'Order Accepted ✓',
          body: `${req.user.name} accepted ${info.count} order(s) totalling ₹${info.amount}.`,
          data: {
            type: 'ORDERS_ACCEPTED_ALL',
            target: 'member-orders',
            orderDate,
            count: info.count,
          },
        }).catch(() => {});
      }
    }
    return res.json({
      message:
        result.acceptedCount > 0
          ? `Accepted ${result.acceptedCount} pending order(s)`
          : 'No pending orders to accept',
      orderDate,
      acceptedCount: result.acceptedCount,
      totalAcceptedAmount: result.totalAcceptedAmount,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/sheets/status', (_req, res) => {
  res.json(getSyncStatus());
});

router.post('/sheets/sync', async (_req, res, next) => {
  try {
    const result = await syncToGoogleSheets();
    if (!result.synced) {
      return res.status(400).json({ error: result.reason, ...getSyncStatus() });
    }
    return res.json({ message: 'Google Sheets synchronized', ...result });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/orders/:id/adjustments
 * Admin proposes an order adjustment requiring Member approval.
 */
router.post('/orders/:id/adjustments', async (req, res, next) => {
  try {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'Invalid order ID' });
    }

    const validated = validateOrderInput(req.body);
    if (validated.error) {
      return res.status(400).json({ error: validated.error });
    }

    const explanation =
      typeof req.body?.explanation === 'string' ? req.body.explanation.trim() : '';
    if (explanation.length < 3) {
      return res.status(400).json({
        error: 'A clear explanation (at least 3 characters) is required for order adjustments.',
      });
    }

    const replaceExisting = Boolean(req.body?.replaceExisting);
    const familyId = req.user.familyId;

    const result = await db.transaction(async (tx) => {
      const order = await tx.get(
        `SELECT o.*, m.name AS member_name
         FROM daily_orders o
         JOIN members m ON m.id = o.member_id
         WHERE o.id = ? AND o.family_id = ?`,
        [orderId, familyId]
      );
      if (!order) {
        return { status: 404, error: 'Order not found' };
      }
      if (order.status === 'rejected') {
        return { status: 409, error: 'Cannot propose adjustments for a rejected order.' };
      }

      const dayRow = await tx.get(
        'SELECT status FROM daily_accounts WHERE family_id = ? AND account_date = ?',
        [familyId, order.order_date]
      );
      if (dayRow?.status === 'closed') {
        return {
          status: 409,
          error: `Account for ${order.order_date} is closed. Reopen it before proposing adjustments.`,
        };
      }

      if (
        Number(order.tea_price) === validated.teaPrice &&
        Number(order.gathiya_qty) === validated.gathiyaQty &&
        Number(order.wafers_qty) === validated.wafersQty
      ) {
        return {
          status: 400,
          error: 'Proposed order must differ from the current order.',
        };
      }

      const existingPending = await tx.get(
        `SELECT * FROM order_adjustment_proposals
         WHERE order_id = ? AND family_id = ? AND status = 'pending'
         ORDER BY id DESC LIMIT 1`,
        [orderId, familyId]
      );

      let wasReplaced = false;
      if (existingPending) {
        if (!replaceExisting) {
          return {
            status: 409,
            error:
              'An adjustment proposal is already awaiting Member approval for this order. Cancel or replace it instead.',
          };
        }
        const nowExpr = tx.type === 'postgres' ? 'NOW()' : "datetime('now')";
        await tx.run(
          `UPDATE order_adjustment_proposals
           SET status = 'replaced', updated_at = ${nowExpr}
           WHERE id = ? AND status = 'pending'`,
          [existingPending.id]
        );
        wasReplaced = true;
      }

      const maxRow = await tx.get(
        'SELECT COALESCE(MAX(version), 0) AS max_ver FROM order_adjustment_proposals WHERE order_id = ?',
        [orderId]
      );
      const nextVersion = Number(maxRow?.max_ver || 0) + 1;

      const info = await tx.run(
        `INSERT INTO order_adjustment_proposals (
          family_id, order_id, member_id, proposed_by, version,
          orig_tea_price, orig_gathiya_qty, orig_wafers_qty, orig_total_amount,
          prop_tea_price, prop_gathiya_qty, prop_wafers_qty, prop_total_amount,
          explanation, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
        [
          familyId,
          orderId,
          order.member_id,
          req.user.id,
          nextVersion,
          order.tea_price,
          order.gathiya_qty,
          order.wafers_qty,
          order.total_amount,
          validated.teaPrice,
          validated.gathiyaQty,
          validated.wafersQty,
          validated.totalAmount,
          explanation,
        ]
      );

      const proposal = await tx.get('SELECT * FROM order_adjustment_proposals WHERE id = ?', [
        info.lastInsertRowid,
      ]);
      await bumpFamilySyncVersion(tx, familyId);

      return { status: 201, proposal, order, wasReplaced };
    });

    if (result.error) {
      return res.status(result.status).json({ error: result.error });
    }

    const notifType = result.wasReplaced
      ? 'ORDER_ADJUSTMENT_REPLACED'
      : 'ORDER_ADJUSTMENT_PROPOSED';
    const diff = formatOrderDiff(result.order, {
      tea_price: result.proposal.prop_tea_price,
      gathiya_qty: result.proposal.prop_gathiya_qty,
      wafers_qty: result.proposal.prop_wafers_qty,
      total_amount: result.proposal.prop_total_amount,
    });
    void dispatchNotificationEvent({
      eventId: `adj-prop-${result.proposal.id}-v${result.proposal.version}`,
      familyId,
      actorId: req.user.id,
      recipientId: result.order.member_id,
      recipientRole: 'member',
      title: result.wasReplaced ? 'Order Adjustment Updated' : 'Order Updated',
      body: `${req.user.name} ${result.wasReplaced ? `updated adjustment proposal (v${result.proposal.version}) for` : 'changed'} Order #${String(result.order.id).padStart(3, '0')}: ${diff.summary}. Tap to review and approve.`,
      data: {
        type: notifType,
        target: 'member-approvals',
        orderId: result.order.id,
        proposalId: result.proposal.id,
        version: result.proposal.version,
      },
    }).catch(() => {});

    return res.status(201).json({
      message: result.wasReplaced
        ? `Previous proposal replaced. Sent v${result.proposal.version} for ${result.order.member_name}'s approval.`
        : `Adjustment proposal sent for ${result.order.member_name}'s approval.`,
      proposal: result.proposal,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/adjustments/:proposalId/cancel
 * Admin cancels a pending adjustment proposal.
 */
router.post('/adjustments/:proposalId/cancel', async (req, res, next) => {
  try {
    const proposalId = Number(req.params.proposalId);
    if (!Number.isInteger(proposalId) || proposalId <= 0) {
      return res.status(400).json({ error: 'Invalid proposal ID' });
    }

    const familyId = req.user.familyId;
    const result = await db.transaction(async (tx) => {
      const proposal = await tx.get(
        `SELECT ap.*, m.name AS member_name
         FROM order_adjustment_proposals ap
         JOIN members m ON m.id = ap.member_id
         WHERE ap.id = ? AND ap.family_id = ?`,
        [proposalId, familyId]
      );
      if (!proposal) {
        return { status: 404, error: 'Adjustment proposal not found' };
      }
      if (proposal.status !== 'pending') {
        return { status: 409, error: `Proposal is already ${proposal.status}.` };
      }

      const nowExpr = tx.type === 'postgres' ? 'NOW()' : "datetime('now')";
      const upd = await tx.run(
        `UPDATE order_adjustment_proposals
         SET status = 'cancelled', updated_at = ${nowExpr}
         WHERE id = ? AND family_id = ? AND status = 'pending'`,
        [proposalId, familyId]
      );
      if (upd.changes !== 1) {
        return { status: 409, error: 'Proposal is no longer pending.' };
      }

      await bumpFamilySyncVersion(tx, familyId);
      const updated = await tx.get('SELECT * FROM order_adjustment_proposals WHERE id = ?', [
        proposalId,
      ]);
      return { status: 200, proposal: updated, memberName: proposal.member_name };
    });

    if (result.error) {
      return res.status(result.status).json({ error: result.error });
    }

    void dispatchNotificationEvent({
      eventId: `adj-cancel-${result.proposal.id}-v${result.proposal.version}`,
      familyId,
      actorId: req.user.id,
      recipientId: result.proposal.member_id,
      recipientRole: 'member',
      title: 'Adjustment Proposal Cancelled',
      body: `${req.user.name} cancelled the pending adjustment proposal (v${result.proposal.version}) for Order #${String(result.proposal.order_id).padStart(3, '0')}.`,
      data: {
        type: 'ORDER_ADJUSTMENT_CANCELLED',
        target: 'member-approvals',
        orderId: result.proposal.order_id,
        proposalId: result.proposal.id,
      },
    }).catch(() => {});

    return res.json({
      message: `Cancelled adjustment proposal for ${result.memberName}.`,
      proposal: result.proposal,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/database/clear-all
 * Clear all orders, expenses, shopkeeper payments/balances, member opening balances,
 * settlement claims, and PIN reset requests while keeping the 6 login accounts & UPI ID intact.
 */
router.post('/database/clear-all', async (req, res, next) => {
  try {
    if (req.body?.confirm !== 'CLEAR_ALL') {
      return res.status(400).json({ error: 'Confirmation required (confirm: "CLEAR_ALL")' });
    }
    const familyId = req.user.familyId;

    await db.transaction(async (tx) => {
      await tx.run('DELETE FROM expenses WHERE family_id = ?', [familyId]);
      await tx.run('DELETE FROM daily_orders WHERE family_id = ?', [familyId]);
      await tx.run('DELETE FROM shopkeeper_payments WHERE family_id = ?', [familyId]);
      await tx.run('DELETE FROM settlement_claims WHERE family_id = ?', [familyId]);
      await tx.run('DELETE FROM pin_reset_requests WHERE family_id = ?', [familyId]);
      await tx.run('DELETE FROM daily_accounts WHERE family_id = ?', [familyId]);
      await tx.run('DELETE FROM idempotency_keys WHERE family_id = ?', [familyId]);
      await tx.run('UPDATE shopkeeper_settings SET opening_balance = 0 WHERE family_id = ?', [
        familyId,
      ]);
      await tx.run(
        `UPDATE members SET opening_balance = 0
         WHERE id IN (SELECT member_id FROM family_members WHERE family_id = ?)`,
        [familyId]
      );
      await bumpFamilySyncVersion(tx, familyId);
    });

    return res.json({
      message: 'All orders, expenses, shopkeeper data, and member balances cleared to ₹0.',
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
