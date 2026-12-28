const express = require('express');
const db = require('../db');
const { authenticateJWT } = require('../middleware/auth');
const { getTodayDate, validateOrderInput, formatOrderDiff } = require('../utils/orders');
const { bumpFamilySyncVersion } = require('../utils/syncVersion');
const { dispatchNotificationEvent } = require('../services/pushNotifications');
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
      void dispatchNotificationEvent({
        eventId: `order-submit-${o.id}`,
        familyId,
        actorId: req.user.id,
        recipientRole: 'admin',
        title: `New Order from ${req.user.name}`,
        body: `Order #${String(o.id).padStart(3, '0')} · ₹${o.total_amount} (Tea ₹${o.tea_price}, Gathiya ${o.gathiya_qty}, Wafers ${o.wafers_qty})`,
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

    const diff = formatOrderDiff(existing, validated);
    if (!diff.changed) {
      return res.json({
        message: 'No changes detected on pending order',
        order: existing,
      });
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

    void dispatchNotificationEvent({
      eventId: `order-edit-${updated.id}-${updated.updated_at || Date.now()}`,
      familyId,
      actorId: req.user.id,
      recipientRole: 'admin',
      title: 'Order Edited',
      body: `${req.user.name} edited Order #${String(updated.id).padStart(3, '0')}: ${diff.summary}.`,
      data: {
        type: 'ORDER_EDITED',
        target: 'admin-orders',
        orderId: updated.id,
        orderDate: updated.order_date,
      },
    }).catch(() => {});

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

    void dispatchNotificationEvent({
      eventId: `order-cancel-${orderId}`,
      familyId,
      actorId: req.user.id,
      recipientRole: 'admin',
      title: 'Order Cancelled',
      body: `${req.user.name} cancelled Pending Order #${String(orderId).padStart(3, '0')} (₹${existing.total_amount}).`,
      data: {
        type: 'ORDER_CANCELLED',
        target: 'admin-orders',
        orderId,
        orderDate: existing.order_date,
      },
    }).catch(() => {});

    return res.json({ message: 'Pending order cancelled' });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/orders/adjustments/:proposalId/accept
 * Member accepts an Admin-proposed order adjustment.
 */
router.post('/adjustments/:proposalId/accept', async (req, res, next) => {
  try {
    const proposalId = Number(req.params.proposalId);
    if (!Number.isInteger(proposalId) || proposalId <= 0) {
      return res.status(400).json({ error: 'Invalid proposal ID' });
    }

    const expectedVersion =
      req.body?.version !== undefined ? Number(req.body.version) : null;
    const familyId = req.user.familyId;

    const result = await db.transaction(async (tx) => {
      const proposal = await tx.get(
        `SELECT ap.*, o.status AS order_status, o.order_date
         FROM order_adjustment_proposals ap
         JOIN daily_orders o ON o.id = ap.order_id
         WHERE ap.id = ? AND ap.family_id = ?`,
        [proposalId, familyId]
      );
      if (!proposal) {
        const anyProp = await tx.get(
          'SELECT id FROM order_adjustment_proposals WHERE id = ?',
          [proposalId]
        );
        if (anyProp) {
          return { status: 403, error: 'You are not authorized to respond to this proposal.' };
        }
        return { status: 404, error: 'Adjustment proposal not found' };
      }
      if (proposal.member_id !== req.user.id) {
        return { status: 403, error: 'You can only approve adjustments for your own orders.' };
      }
      if (
        proposal.status !== 'pending' ||
        (expectedVersion !== null && expectedVersion !== Number(proposal.version))
      ) {
        return {
          status: 409,
          error: 'This proposal is outdated or already resolved. Please refresh the order.',
        };
      }

      const latestPending = await tx.get(
        `SELECT id, version FROM order_adjustment_proposals
         WHERE order_id = ? AND status = 'pending'
         ORDER BY version DESC LIMIT 1`,
        [proposal.order_id]
      );
      if (!latestPending || latestPending.id !== proposal.id) {
        return {
          status: 409,
          error: 'This proposal is outdated. Please refresh the order.',
        };
      }

      const nowExpr = tx.type === 'postgres' ? 'NOW()' : "datetime('now')";
      const updProp = await tx.run(
        `UPDATE order_adjustment_proposals
         SET status = 'accepted', responded_by = ?, responded_at = ${nowExpr}, updated_at = ${nowExpr}
         WHERE id = ? AND member_id = ? AND status = 'pending'`,
        [req.user.id, proposalId, req.user.id]
      );
      if (updProp.changes !== 1) {
        return {
          status: 409,
          error: 'This proposal is outdated or already resolved. Please refresh the order.',
        };
      }

      await tx.run(
        `UPDATE daily_orders
         SET tea_price = ?, gathiya_qty = ?, wafers_qty = ?, total_amount = ?, updated_at = ${nowExpr}
         WHERE id = ? AND family_id = ?`,
        [
          proposal.prop_tea_price,
          proposal.prop_gathiya_qty,
          proposal.prop_wafers_qty,
          proposal.prop_total_amount,
          proposal.order_id,
          familyId,
        ]
      );

      if (proposal.order_status === 'accepted') {
        await tx.run(
          `UPDATE expenses
           SET tea_price = ?, gathiya_qty = ?, wafers_qty = ?, amount = ?
           WHERE order_id = ? AND family_id = ?`,
          [
            proposal.prop_tea_price,
            proposal.prop_gathiya_qty,
            proposal.prop_wafers_qty,
            proposal.prop_total_amount,
            proposal.order_id,
            familyId,
          ]
        );
      }

      await bumpFamilySyncVersion(tx, familyId);
      const updatedProposal = await tx.get(
        'SELECT * FROM order_adjustment_proposals WHERE id = ?',
        [proposalId]
      );
      const updatedOrder = await tx.get('SELECT * FROM daily_orders WHERE id = ?', [
        proposal.order_id,
      ]);

      return { status: 200, proposal: updatedProposal, order: updatedOrder };
    });

    if (result.error) {
      return res.status(result.status).json({ error: result.error });
    }

    if (result.order?.status === 'accepted') {
      const { triggerBackgroundSync } = require('../services/googleSheets');
      triggerBackgroundSync();
    }

    void dispatchNotificationEvent({
      eventId: `adj-accept-${result.proposal.id}-v${result.proposal.version}`,
      familyId,
      actorId: req.user.id,
      recipientRole: 'admin',
      title: 'Order Adjustment Accepted ✓',
      body: `${req.user.name} accepted your adjustment for Order #${String(result.proposal.order_id).padStart(3, '0')} (₹${result.proposal.orig_total_amount} → ₹${result.proposal.prop_total_amount}).`,
      data: {
        type: 'ADJUSTMENT_ACCEPTED',
        target: 'admin-orders',
        orderId: result.proposal.order_id,
        proposalId: result.proposal.id,
      },
    }).catch(() => {});

    return res.json({
      message: 'Order adjustment accepted and applied.',
      proposal: result.proposal,
      order: result.order,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/orders/adjustments/:proposalId/reject
 * Member rejects an Admin-proposed order adjustment; original order & accounting stay unchanged.
 */
router.post('/adjustments/:proposalId/reject', async (req, res, next) => {
  try {
    const proposalId = Number(req.params.proposalId);
    if (!Number.isInteger(proposalId) || proposalId <= 0) {
      return res.status(400).json({ error: 'Invalid proposal ID' });
    }

    const expectedVersion =
      req.body?.version !== undefined ? Number(req.body.version) : null;
    const familyId = req.user.familyId;

    const result = await db.transaction(async (tx) => {
      const proposal = await tx.get(
        'SELECT * FROM order_adjustment_proposals WHERE id = ? AND family_id = ?',
        [proposalId, familyId]
      );
      if (!proposal) {
        const anyProp = await tx.get(
          'SELECT id FROM order_adjustment_proposals WHERE id = ?',
          [proposalId]
        );
        if (anyProp) {
          return { status: 403, error: 'You are not authorized to respond to this proposal.' };
        }
        return { status: 404, error: 'Adjustment proposal not found' };
      }
      if (proposal.member_id !== req.user.id) {
        return { status: 403, error: 'You can only reject adjustments for your own orders.' };
      }
      if (
        proposal.status !== 'pending' ||
        (expectedVersion !== null && expectedVersion !== Number(proposal.version))
      ) {
        return {
          status: 409,
          error: 'This proposal is outdated or already resolved. Please refresh the order.',
        };
      }

      const nowExpr = tx.type === 'postgres' ? 'NOW()' : "datetime('now')";
      const updProp = await tx.run(
        `UPDATE order_adjustment_proposals
         SET status = 'rejected', responded_by = ?, responded_at = ${nowExpr}, updated_at = ${nowExpr}
         WHERE id = ? AND member_id = ? AND status = 'pending'`,
        [req.user.id, proposalId, req.user.id]
      );
      if (updProp.changes !== 1) {
        return {
          status: 409,
          error: 'This proposal is outdated or already resolved. Please refresh the order.',
        };
      }

      await bumpFamilySyncVersion(tx, familyId);
      const updatedProposal = await tx.get(
        'SELECT * FROM order_adjustment_proposals WHERE id = ?',
        [proposalId]
      );
      return { status: 200, proposal: updatedProposal };
    });

    if (result.error) {
      return res.status(result.status).json({ error: result.error });
    }

    void dispatchNotificationEvent({
      eventId: `adj-reject-${result.proposal.id}-v${result.proposal.version}`,
      familyId,
      actorId: req.user.id,
      recipientRole: 'admin',
      title: 'Order Adjustment Rejected',
      body: `${req.user.name} rejected your adjustment proposal (v${result.proposal.version}) for Order #${String(result.proposal.order_id).padStart(3, '0')}. Original order unchanged.`,
      data: {
        type: 'ADJUSTMENT_REJECTED',
        target: 'admin-orders',
        orderId: result.proposal.order_id,
        proposalId: result.proposal.id,
      },
    }).catch(() => {});

    return res.json({
      message: 'Adjustment rejected. Your original order remains unchanged.',
      proposal: result.proposal,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
