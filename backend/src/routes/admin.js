const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { authenticateJWT, requireRole } = require('../middleware/auth');
const { buildShopkeeperSummary, getTodayDate } = require('../utils/orders');
const { getSyncStatus, syncToGoogleSheets, triggerBackgroundSync } = require('../services/googleSheets');

const router = express.Router();

router.use(authenticateJWT, requireRole('admin'));

/**
 * GET /api/admin/overview
 * Admin-only overview of all members and system foundation status.
 */
router.get('/overview', async (_req, res, next) => {
  try {
    const members = await db.query(
      'SELECT id, username, name, role, is_active, created_at, updated_at FROM members ORDER BY id ASC'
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
 * Admin-only operation to reset a member's PIN.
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

    const target = await db.get('SELECT id, username, name FROM members WHERE id = ?', [
      targetId,
    ]);
    if (!target) {
      return res.status(404).json({ error: 'Member not found' });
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
 * GET /api/admin/orders?date=YYYY-MM-DD
 * List all member requests for a date (defaults to today) + consolidated shopkeeper summary.
 */
router.get('/orders', async (req, res, next) => {
  try {
    const orderDate =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : getTodayDate();

    const [orders, dayRow] = await Promise.all([
      db.query(
        `SELECT o.*, m.name AS member_name, m.username AS member_username, m.role AS member_role
         FROM daily_orders o
         JOIN members m ON m.id = o.member_id
         WHERE o.order_date = ?
         ORDER BY o.id ASC`,
        [orderDate]
      ),
      db.get('SELECT status, closed_at FROM daily_accounts WHERE account_date = ?', [
        orderDate,
      ]),
    ]);

    const summary = buildShopkeeperSummary(orders);
    res.json({
      orderDate,
      dayStatus: dayRow?.status || 'open',
      closedAt: dayRow?.closed_at || null,
      orders,
      summary,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/admin/day/close
 * Close today's (or specified date's) account while preserving all orders and balances.
 */
router.post('/day/close', async (req, res, next) => {
  try {
    const rawDate = req.body?.date;
    const accountDate =
      typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : getTodayDate();

    const existing = await db.get(
      'SELECT status FROM daily_accounts WHERE account_date = ?',
      [accountDate]
    );
    if (existing?.status === 'closed') {
      return res.status(409).json({ error: `Account for ${accountDate} is already closed.` });
    }

    const nowExpr = db.type === 'postgres' ? 'NOW()' : "datetime('now')";
    if (existing) {
      await db.run(
        `UPDATE daily_accounts SET status = 'closed', closed_by = ?, closed_at = ${nowExpr} WHERE account_date = ?`,
        [req.user.id, accountDate]
      );
    } else {
      await db.run(
        `INSERT INTO daily_accounts (account_date, status, closed_by, closed_at) VALUES (?, 'closed', ?, ${nowExpr})`,
        [accountDate, req.user.id]
      );
    }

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
 * Authorized Admin reopening of a closed date.
 */
router.post('/day/reopen', async (req, res, next) => {
  try {
    const rawDate = req.body?.date;
    const accountDate =
      typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : getTodayDate();

    await db.run(
      "UPDATE daily_accounts SET status = 'open', closed_by = NULL, closed_at = NULL WHERE account_date = ?",
      [accountDate]
    );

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
 * Efficient aggregated previous daily summaries from accepted orders.
 */
router.get('/day/history', async (_req, res, next) => {
  try {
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
       LEFT JOIN daily_accounts d ON d.account_date = o.order_date
       WHERE o.status = 'accepted'
       GROUP BY o.order_date, d.status
       ORDER BY o.order_date DESC
       LIMIT 30`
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
 * Accept a single pending order and atomically record its expense without duplicates.
 */
router.post('/orders/:id/accept', async (req, res, next) => {
  try {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'Invalid order ID' });
    }

    const result = await db.transaction(async (tx) => {
      const existing = await tx.get('SELECT * FROM daily_orders WHERE id = ?', [
        orderId,
      ]);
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
        'SELECT status FROM daily_accounts WHERE account_date = ?',
        [existing.order_date]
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
         WHERE id = ? AND status = 'pending'`,
        [req.user.id, orderId]
      );

      if (updateInfo.changes !== 1) {
        return {
          status: 409,
          error: 'Order could not be accepted because it is no longer pending.',
        };
      }

      await tx.run(
        `INSERT INTO expenses (order_id, member_id, expense_date, tea_price, gathiya_qty, wafers_qty, amount)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          existing.id,
          existing.member_id,
          existing.order_date,
          existing.tea_price,
          existing.gathiya_qty,
          existing.wafers_qty,
          existing.total_amount,
        ]
      );

      const updated = await tx.get('SELECT * FROM daily_orders WHERE id = ?', [
        orderId,
      ]);
      return { status: 200, order: updated };
    });

    if (result.error) {
      return res.status(result.status).json({ error: result.error });
    }
    triggerBackgroundSync();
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
 * Reject a single pending order and record rejection timestamp.
 */
router.post('/orders/:id/reject', async (req, res, next) => {
  try {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'Invalid order ID' });
    }

    const existing = await db.get('SELECT * FROM daily_orders WHERE id = ?', [
      orderId,
    ]);
    if (!existing) {
      return res.status(404).json({ error: 'Order not found' });
    }
    if (existing.status !== 'pending') {
      return res.status(409).json({
        error: `Order has already been ${existing.status}.`,
      });
    }

    const dayRow = await db.get(
      'SELECT status FROM daily_accounts WHERE account_date = ?',
      [existing.order_date]
    );
    if (dayRow?.status === 'closed') {
      return res.status(409).json({
        error: `Account for ${existing.order_date} is closed. Reopen it before rejecting orders.`,
      });
    }

    const nowExpr = db.type === 'postgres' ? 'NOW()' : "datetime('now')";
    const updateInfo = await db.run(
      `UPDATE daily_orders
       SET status = 'rejected', reviewed_by = ?, reviewed_at = ${nowExpr}, updated_at = ${nowExpr}
       WHERE id = ? AND status = 'pending'`,
      [req.user.id, orderId]
    );

    if (updateInfo.changes !== 1) {
      return res.status(409).json({
        error: 'Order could not be rejected because it is no longer pending.',
      });
    }

    const updated = await db.get('SELECT * FROM daily_orders WHERE id = ?', [
      orderId,
    ]);
    return res.json({
      message: 'Order rejected',
      order: updated,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/orders/accept-all
 * Accept all pending orders for a date (default today) inside a single transaction.
 */
router.post('/orders/accept-all', async (req, res, next) => {
  try {
    const rawDate = req.body?.date;
    const orderDate =
      typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : getTodayDate();

    const result = await db.transaction(async (tx) => {
      const dayRow = await tx.get(
        'SELECT status FROM daily_accounts WHERE account_date = ?',
        [orderDate]
      );
      if (dayRow?.status === 'closed') {
        return {
          error: `Account for ${orderDate} is closed. Reopen it before accepting orders.`,
        };
      }

      const pendingOrders = await tx.query(
        "SELECT * FROM daily_orders WHERE order_date = ? AND status = 'pending' ORDER BY id ASC",
        [orderDate]
      );

      let acceptedCount = 0;
      let totalAcceptedAmount = 0;
      const nowExpr = tx.type === 'postgres' ? 'NOW()' : "datetime('now')";

      for (const order of pendingOrders) {
        const updateInfo = await tx.run(
          `UPDATE daily_orders
           SET status = 'accepted', reviewed_by = ?, reviewed_at = ${nowExpr}, updated_at = ${nowExpr}
           WHERE id = ? AND status = 'pending'`,
          [req.user.id, order.id]
        );

        if (updateInfo.changes === 1) {
          await tx.run(
            `INSERT INTO expenses (order_id, member_id, expense_date, tea_price, gathiya_qty, wafers_qty, amount)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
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
        }
      }

      return { acceptedCount, totalAcceptedAmount };
    });

    if (result.error) {
      return res.status(409).json({ error: result.error });
    }
    if (result.acceptedCount > 0) {
      triggerBackgroundSync();
    }
    return res.json({
      message:
        result.acceptedCount > 0
          ? `Accepted ${result.acceptedCount} pending order(s)`
          : 'No pending orders to accept',
      orderDate,
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/admin/sheets/status
 * Check Google Sheets live synchronization configuration & last sync status.
 */
router.get('/sheets/status', (_req, res) => {
  res.json(getSyncStatus());
});

/**
 * POST /api/admin/sheets/sync
 * Trigger manual synchronization to Google Sheets.
 */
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

module.exports = router;
