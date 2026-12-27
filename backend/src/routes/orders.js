const express = require('express');
const db = require('../db');
const { authenticateJWT } = require('../middleware/auth');
const { getTodayDate, validateOrderInput } = require('../utils/orders');
const { bumpFamilySyncVersion } = require('../utils/syncVersion');
const { sendPushToAdmins } = require('../services/pushNotifications');
const {
  extractIdempotencyKey,
  getIdempotentResponse,
  saveIdempotentResponse,
} = require('../utils/idempotency');

const router = express.Router();

router.use(authenticateJWT);

/**
 * GET /api/orders/today
 * Get all orders submitted today by the authenticated member + day open/closed status.
 */
router.get('/today', async (req, res, next) => {
  try {
    const orderDate = getTodayDate();
    const familyId = req.user.familyId;
    const [orders, dayRow] = await Promise.all([
      db.query(
        'SELECT * FROM daily_orders WHERE family_id = ? AND member_id = ? AND order_date = ? ORDER BY id DESC',
        [familyId, req.user.id, orderDate]
      ),
      db.get(
        'SELECT status, closed_at FROM daily_accounts WHERE family_id = ? AND account_date = ?',
        [familyId, orderDate]
      ),
    ]);
    res.json({
      orderDate,
      dayStatus: dayRow?.status || 'open',
      orders,
      order: orders[0] || null,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/orders/history
 * Get the authenticated member's recent orders list (paginated).
 */
router.get('/history', async (req, res, next) => {
  try {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const orders = await db.query(
      `SELECT id, order_date, tea_price, gathiya_qty, wafers_qty, total_amount, status, reviewed_at, created_at, updated_at
       FROM daily_orders
       WHERE family_id = ? AND member_id = ?
       ORDER BY order_date DESC, id DESC
       LIMIT ? OFFSET ?`,
      [req.user.familyId, req.user.id, limit, offset]
    );
    res.json({ orders, limit, offset });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/orders
 * Submit a new order for today (supports idempotency key to prevent duplicate submissions).
 */
router.post('/', async (req, res, next) => {
  try {
    const validated = validateOrderInput(req.body);
    if (validated.error) {
      return res.status(400).json({ error: validated.error });
    }

    const familyId = req.user.familyId;
    const orderDate = getTodayDate();
    const idempotencyKey = extractIdempotencyKey(req);

    const result = await db.transaction(async (tx) => {
      if (idempotencyKey) {
        const cached = await getIdempotentResponse(tx, {
          familyId,
          memberId: req.user.id,
          endpoint: 'POST /api/orders',
          key: idempotencyKey,
        });
        if (cached) return cached;
      }

      const dayRow = await tx.get(
        'SELECT status FROM daily_accounts WHERE family_id = ? AND account_date = ?',
        [familyId, orderDate]
      );
      if (dayRow?.status === 'closed') {
        return {
          status: 409,
          body: {
            error:
              "Today's account is already closed. Ask Admin to reopen it before placing new orders.",
          },
        };
      }

      const info = await tx.run(
        `INSERT INTO daily_orders (family_id, member_id, order_date, tea_price, gathiya_qty, wafers_qty, total_amount, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
        [
          familyId,
          req.user.id,
          orderDate,
          validated.teaPrice,
          validated.gathiyaQty,
          validated.wafersQty,
          validated.totalAmount,
        ]
      );

      const created = await tx.get('SELECT * FROM daily_orders WHERE id = ?', [
        info.lastInsertRowid,
      ]);

      await bumpFamilySyncVersion(tx, familyId);

      const responseBody = {
        message: 'Order submitted',
        order: created,
      };

      if (idempotencyKey) {
        await saveIdempotentResponse(tx, {
          familyId,
          memberId: req.user.id,
          endpoint: 'POST /api/orders',
          key: idempotencyKey,
          status: 201,
          body: responseBody,
        });
      }

      return { status: 201, body: responseBody };
    });

    if (result.status === 201 && result.body?.order) {
      const o = result.body.order;
      void sendPushToAdmins(familyId, {
        title: `New Order from ${req.user.name}`,
        body: `₹${o.total_amount} • Tea ₹${o.tea_price}, Gathiya ${o.gathiya_qty}, Wafers ${o.wafers_qty}`,
        data: {
          type: 'ORDER_SUBMITTED',
          target: 'admin-orders',
          orderId: o.id,
          orderDate: o.order_date,
        },
      }).catch(() => {});
    }

    return res.status(result.status).json(result.body);
  } catch (err) {
    return next(err);
  }
});

/**
 * PUT /api/orders/:id
 * Edit a Pending order owned by the authenticated member within their family.
 */
router.put('/:id', async (req, res, next) => {
  try {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'Invalid order ID' });
    }

    const familyId = req.user.familyId;
    const existing = await db.get(
      'SELECT * FROM daily_orders WHERE id = ? AND family_id = ?',
      [orderId, familyId]
    );
    if (!existing) {
      // Distinguish cross-family / other-member access vs missing
      const anyOrder = await db.get('SELECT id, member_id, family_id FROM daily_orders WHERE id = ?', [orderId]);
      if (anyOrder) {
        return res.status(403).json({ error: 'You can only edit your own orders' });
      }
      return res.status(404).json({ error: 'Order not found' });
    }
    if (existing.member_id !== req.user.id) {
      return res.status(403).json({ error: 'You can only edit your own orders' });
    }
    if (existing.status !== 'pending') {
      return res.status(409).json({
        error: `Order is ${existing.status} and locked. Only pending orders can be edited.`,
      });
    }

    const dayRow = await db.get(
      'SELECT status FROM daily_accounts WHERE family_id = ? AND account_date = ?',
      [familyId, existing.order_date]
    );
    if (dayRow?.status === 'closed') {
      return res.status(409).json({
        error: `Account for ${existing.order_date} is closed. Pending orders cannot be edited.`,
      });
    }

    const validated = validateOrderInput(req.body);
    if (validated.error) {
      return res.status(400).json({ error: validated.error });
    }

    const nowExpr = db.type === 'postgres' ? 'NOW()' : "datetime('now')";
    const updated = await db.transaction(async (tx) => {
      const result = await tx.run(
        `UPDATE daily_orders
         SET tea_price = ?, gathiya_qty = ?, wafers_qty = ?, total_amount = ?, updated_at = ${nowExpr}
         WHERE id = ? AND family_id = ? AND member_id = ? AND status = 'pending'`,
        [
          validated.teaPrice,
          validated.gathiyaQty,
          validated.wafersQty,
          validated.totalAmount,
          orderId,
          familyId,
          req.user.id,
        ]
      );
      if (result.changes === 0) return null;
      await bumpFamilySyncVersion(tx, familyId);
      return tx.get('SELECT * FROM daily_orders WHERE id = ?', [orderId]);
    });

    if (!updated) {
      return res.status(409).json({
        error: 'Order could not be updated because it is no longer pending.',
      });
    }

    return res.json({
      message: 'Pending order updated',
      order: updated,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/orders/:id
 * Cancel (delete) a Pending order owned by the authenticated member within their family.
 */
router.delete('/:id', async (req, res, next) => {
  try {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'Invalid order ID' });
    }

    const familyId = req.user.familyId;
    const existing = await db.get(
      'SELECT * FROM daily_orders WHERE id = ? AND family_id = ?',
      [orderId, familyId]
    );
    if (!existing) {
      const anyOrder = await db.get('SELECT id FROM daily_orders WHERE id = ?', [orderId]);
      if (anyOrder) {
        return res.status(403).json({ error: 'You can only cancel your own orders' });
      }
      return res.status(404).json({ error: 'Order not found' });
    }
    if (existing.member_id !== req.user.id) {
      return res.status(403).json({ error: 'You can only cancel your own orders' });
    }
    if (existing.status !== 'pending') {
      return res.status(409).json({
        error: `Order is ${existing.status} and locked. Only pending orders can be cancelled.`,
      });
    }

    const dayRow = await db.get(
      'SELECT status FROM daily_accounts WHERE family_id = ? AND account_date = ?',
      [familyId, existing.order_date]
    );
    if (dayRow?.status === 'closed') {
      return res.status(409).json({
        error: `Account for ${existing.order_date} is closed. Pending orders cannot be cancelled.`,
      });
    }

    const deleted = await db.transaction(async (tx) => {
      const result = await tx.run(
        "DELETE FROM daily_orders WHERE id = ? AND family_id = ? AND member_id = ? AND status = 'pending'",
        [orderId, familyId, req.user.id]
      );
      if (result.changes === 0) return false;
      await bumpFamilySyncVersion(tx, familyId);
      return true;
    });

    if (!deleted) {
      return res.status(409).json({
        error: 'Order could not be cancelled because it is no longer pending.',
      });
    }

    return res.json({ message: 'Pending order cancelled' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
