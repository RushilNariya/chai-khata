const express = require('express');
const db = require('../db');
const { authenticateJWT } = require('../middleware/auth');
const { getTodayDate, validateOrderInput } = require('../utils/orders');

const router = express.Router();

router.use(authenticateJWT);

/**
 * GET /api/orders/today
 * Get the authenticated member's order for today.
 */
router.get('/today', async (req, res, next) => {
  try {
    const orderDate = getTodayDate();
    const order = await db.get(
      'SELECT * FROM daily_orders WHERE member_id = ? AND order_date = ?',
      [req.user.id, orderDate]
    );
    res.json({ orderDate, order });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/orders/history
 * Get the authenticated member's recent orders list (pending, accepted, rejected).
 */
router.get('/history', async (req, res, next) => {
  try {
    const orders = await db.query(
      `SELECT id, order_date, tea_price, gathiya_qty, wafers_qty, total_amount, status, reviewed_at, created_at
       FROM daily_orders
       WHERE member_id = ?
       ORDER BY order_date DESC, id DESC
       LIMIT 30`,
      [req.user.id]
    );
    res.json({ orders });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/orders
 * Submit today's order (one request per member per day).
 */
router.post('/', async (req, res, next) => {
  try {
    const validated = validateOrderInput(req.body);
    if (validated.error) {
      return res.status(400).json({ error: validated.error });
    }

    const orderDate = getTodayDate();
    const existing = await db.get(
      'SELECT id, status FROM daily_orders WHERE member_id = ? AND order_date = ?',
      [req.user.id, orderDate]
    );

    if (existing) {
      return res.status(409).json({
        error: 'You have already submitted an order for today.',
      });
    }

    const info = await db.run(
      `INSERT INTO daily_orders (member_id, order_date, tea_price, gathiya_qty, wafers_qty, total_amount, status)
       VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
      [
        req.user.id,
        orderDate,
        validated.teaPrice,
        validated.gathiyaQty,
        validated.wafersQty,
        validated.totalAmount,
      ]
    );

    const created = await db.get('SELECT * FROM daily_orders WHERE id = ?', [
      info.lastInsertRowid,
    ]);

    return res.status(201).json({
      message: 'Daily order submitted successfully',
      order: created,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * PUT /api/orders/:id
 * Edit a Pending order owned by the authenticated member.
 */
router.put('/:id', async (req, res, next) => {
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
    if (existing.member_id !== req.user.id) {
      return res.status(403).json({ error: 'You can only edit your own orders' });
    }
    if (existing.status !== 'pending') {
      return res.status(409).json({
        error: `Order is ${existing.status} and locked. Only pending orders can be edited.`,
      });
    }

    const validated = validateOrderInput(req.body);
    if (validated.error) {
      return res.status(400).json({ error: validated.error });
    }

    const nowExpr = db.type === 'postgres' ? 'NOW()' : "datetime('now')";
    const result = await db.run(
      `UPDATE daily_orders
       SET tea_price = ?, gathiya_qty = ?, wafers_qty = ?, total_amount = ?, updated_at = ${nowExpr}
       WHERE id = ? AND member_id = ? AND status = 'pending'`,
      [
        validated.teaPrice,
        validated.gathiyaQty,
        validated.wafersQty,
        validated.totalAmount,
        orderId,
        req.user.id,
      ]
    );

    if (result.changes === 0) {
      return res.status(409).json({
        error: 'Order could not be updated because it is no longer pending.',
      });
    }

    const updated = await db.get('SELECT * FROM daily_orders WHERE id = ?', [
      orderId,
    ]);
    return res.json({
      message: 'Pending order updated successfully',
      order: updated,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/orders/:id
 * Cancel (delete) a Pending order owned by the authenticated member.
 */
router.delete('/:id', async (req, res, next) => {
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
    if (existing.member_id !== req.user.id) {
      return res.status(403).json({ error: 'You can only cancel your own orders' });
    }
    if (existing.status !== 'pending') {
      return res.status(409).json({
        error: `Order is ${existing.status} and locked. Only pending orders can be cancelled.`,
      });
    }

    const result = await db.run(
      "DELETE FROM daily_orders WHERE id = ? AND member_id = ? AND status = 'pending'",
      [orderId, req.user.id]
    );

    if (result.changes === 0) {
      return res.status(409).json({
        error: 'Order could not be cancelled because it is no longer pending.',
      });
    }

    return res.json({ message: 'Pending order cancelled successfully' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
