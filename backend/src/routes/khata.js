const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { authenticateJWT, requireRole } = require('../middleware/auth');
const { getTodayDate } = require('../utils/orders');
const { bumpFamilySyncVersion } = require('../utils/syncVersion');
const {
  extractIdempotencyKey,
  getIdempotentResponse,
  saveIdempotentResponse,
} = require('../utils/idempotency');
const { triggerBackgroundSync } = require('../services/googleSheets');
const { dispatchNotificationEvent } = require('../services/pushNotifications');

const router = express.Router();

router.use(authenticateJWT);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;

/**
 * GET /api/khata/my
 */
router.get('/my', async (req, res, next) => {
  try {
    const familyId = req.user.familyId;
    const today = getTodayDate();
    const month =
      typeof req.query.month === 'string' && MONTH_RE.test(req.query.month)
        ? req.query.month
        : today.slice(0, 7);
    const startDate =
      typeof req.query.startDate === 'string' && DATE_RE.test(req.query.startDate)
        ? req.query.startDate
        : null;
    const endDate =
      typeof req.query.endDate === 'string' && DATE_RE.test(req.query.endDate)
        ? req.query.endDate
        : null;

    const [memberRow, todayRow, monthRow, allTimeRow] = await Promise.all([
      db.get('SELECT opening_balance FROM members WHERE id = ?', [req.user.id]),
      db.get(
        'SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE family_id = ? AND member_id = ? AND expense_date = ?',
        [familyId, req.user.id, today]
      ),
      db.get(
        'SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE family_id = ? AND member_id = ? AND expense_date LIKE ?',
        [familyId, req.user.id, `${month}%`]
      ),
      db.get(
        'SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE family_id = ? AND member_id = ?',
        [familyId, req.user.id]
      ),
    ]);

    const openingBalance = Number(memberRow?.opening_balance || 0);
    const newAcceptedExpenses = Number(allTimeRow?.total || 0);
    const currentOutstanding = openingBalance + newAcceptedExpenses;

    const conditions = ['family_id = ?', 'member_id = ?'];
    const params = [familyId, req.user.id];

    if (startDate && endDate) {
      conditions.push('expense_date >= ? AND expense_date <= ?');
      params.push(startDate, endDate);
    } else if (req.query.month && MONTH_RE.test(req.query.month)) {
      conditions.push('expense_date LIKE ?');
      params.push(`${month}%`);
    }

    const history = await db.query(
      `SELECT id, order_id, expense_date, tea_price, gathiya_qty, wafers_qty, amount, created_at
       FROM expenses
       WHERE ${conditions.join(' AND ')}
       ORDER BY expense_date DESC, id DESC
       LIMIT 100`,
      params
    );

    res.json({
      member: req.user,
      month,
      totals: {
        dailyExpense: Number(todayRow?.total || 0),
        monthlyExpense: Number(monthRow?.total || 0),
        openingBalance,
        newAcceptedExpenses,
        currentOutstanding,
        allTimeExpense: currentOutstanding,
      },
      history,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/khata/admin/overview
 */
router.get('/admin/overview', requireRole('admin'), async (req, res, next) => {
  try {
    const familyId = req.user.familyId;
    const today = getTodayDate();
    const month =
      typeof req.query.month === 'string' && MONTH_RE.test(req.query.month)
        ? req.query.month
        : today.slice(0, 7);
    const memberId =
      req.query.memberId && Number.isInteger(Number(req.query.memberId))
        ? Number(req.query.memberId)
        : null;
    const startDate =
      typeof req.query.startDate === 'string' && DATE_RE.test(req.query.startDate)
        ? req.query.startDate
        : null;
    const endDate =
      typeof req.query.endDate === 'string' && DATE_RE.test(req.query.endDate)
        ? req.query.endDate
        : null;

    const [
      expTotalsRow,
      paidRow,
      skRow,
      familyRow,
      members,
      memberAggRows,
      recentPayments,
      pendingSettlementClaims,
    ] = await Promise.all([
        db.get(
          `SELECT
             COALESCE(SUM(CASE WHEN expense_date = ? THEN amount ELSE 0 END), 0) AS today_total,
             COALESCE(SUM(CASE WHEN expense_date LIKE ? THEN amount ELSE 0 END), 0) AS month_total,
             COALESCE(SUM(amount), 0) AS all_total
           FROM expenses
           WHERE family_id = ?`,
          [today, `${month}%`, familyId]
        ),
        db.get(
          'SELECT COALESCE(SUM(amount), 0) AS total FROM shopkeeper_payments WHERE family_id = ?',
          [familyId]
        ),
        db.get('SELECT opening_balance FROM shopkeeper_settings WHERE family_id = ? LIMIT 1', [
          familyId,
        ]),
        db.get('SELECT sync_version, admin_upi_id FROM families WHERE id = ?', [familyId]),
        db.query(
          `SELECT m.id, m.username, m.name, m.role, m.opening_balance
           FROM members m
           JOIN family_members fm ON fm.member_id = m.id
           WHERE fm.family_id = ?
           ORDER BY m.id ASC`,
          [familyId]
        ),
        db.query(
          `SELECT
             member_id,
             COUNT(*) AS order_count,
             COALESCE(SUM(CASE WHEN expense_date = ? THEN amount ELSE 0 END), 0) AS today_total,
             COALESCE(SUM(CASE WHEN expense_date LIKE ? THEN amount ELSE 0 END), 0) AS month_total,
             COALESCE(SUM(amount), 0) AS all_total
           FROM expenses
           WHERE family_id = ?
           GROUP BY member_id`,
          [today, `${month}%`, familyId]
        ),
        db.query(
          `SELECT p.*, m.name AS recorded_by_name
           FROM shopkeeper_payments p
           JOIN members m ON m.id = p.recorded_by
           WHERE p.family_id = ?
           ORDER BY p.payment_date DESC, p.id DESC
           LIMIT 100`,
          [familyId]
        ),
        db.query(
          `SELECT sc.id, sc.member_id, sc.amount, sc.upi_ref, sc.status, sc.created_at,
                  m.name AS member_name, m.username AS member_username
           FROM settlement_claims sc
           JOIN members m ON m.id = sc.member_id
           WHERE sc.family_id = ? AND sc.status = 'pending'
           ORDER BY sc.id DESC`,
          [familyId]
        ),
      ]);

    const shopkeeperOpening = Number(skRow?.opening_balance || 0);
    const totalBill = shopkeeperOpening + Number(expTotalsRow?.all_total || 0);
    const totalPaid = Number(paidRow?.total || 0);
    const pendingAmount = totalBill - totalPaid;

    const aggMap = new Map(memberAggRows.map((r) => [r.member_id, r]));
    const memberSummaries = members.map((m) => {
      const agg = aggMap.get(m.id);
      const openingBalance = Number(m.opening_balance || 0);
      const newAcceptedExpenses = Number(agg?.all_total || 0);
      const currentOutstanding = openingBalance + newAcceptedExpenses;
      return {
        id: m.id,
        username: m.username,
        name: m.name,
        role: m.role,
        openingBalance,
        newAcceptedExpenses,
        currentOutstanding,
        todayExpense: Number(agg?.today_total || 0),
        monthlyExpense: Number(agg?.month_total || 0),
        allTimeExpense: currentOutstanding,
        orderCount: Number(agg?.order_count || 0),
      };
    });

    const conditions = ['e.family_id = ?'];
    const params = [familyId];
    if (memberId) {
      conditions.push('e.member_id = ?');
      params.push(memberId);
    }
    if (startDate && endDate) {
      conditions.push('e.expense_date >= ? AND e.expense_date <= ?');
      params.push(startDate, endDate);
    } else if (req.query.month && MONTH_RE.test(req.query.month)) {
      conditions.push('e.expense_date LIKE ?');
      params.push(`${month}%`);
    }

    const [expenses, allExpenses] = await Promise.all([
      db.query(
        `SELECT e.*, m.name AS member_name, m.username AS member_username
         FROM expenses e
         JOIN members m ON m.id = e.member_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY e.expense_date DESC, e.id DESC
         LIMIT 100`,
        params
      ),
      db.query(
        'SELECT expense_date, tea_price, gathiya_qty, wafers_qty, amount FROM expenses WHERE family_id = ?',
        [familyId]
      ),
    ]);

    const monthlyMap = new Map();
    for (const e of allExpenses) {
      const ym = String(e.expense_date).slice(0, 7);
      if (!monthlyMap.has(ym)) {
        monthlyMap.set(ym, {
          month: ym,
          orderCount: 0,
          teaTotal: 0,
          gathiyaPackets: 0,
          wafersPackets: 0,
          totalAmount: 0,
        });
      }
      const bucket = monthlyMap.get(ym);
      bucket.orderCount += 1;
      bucket.teaTotal += Number(e.tea_price);
      bucket.gathiyaPackets += Number(e.gathiya_qty);
      bucket.wafersPackets += Number(e.wafers_qty);
      bucket.totalAmount += Number(e.amount);
    }
    const monthlyReport = Array.from(monthlyMap.values()).sort((a, b) =>
      b.month.localeCompare(a.month)
    );

    res.json({
      month,
      syncVersion: Number(familyRow?.sync_version || 1),
      adminUpiId: familyRow?.admin_upi_id || '',
      groupTotals: {
        todayTotal: Number(expTotalsRow?.today_total || 0),
        monthlyTotal: Number(expTotalsRow?.month_total || 0),
        allTimeTotal: totalBill,
      },
      shopkeeper: {
        totalBill,
        totalPaid,
        pendingAmount,
      },
      payments: recentPayments,
      pendingSettlementClaims,
      memberSummaries,
      expenses,
      monthlyReport,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/khata/admin/payments
 */
router.get('/admin/payments', requireRole('admin'), async (req, res, next) => {
  try {
    const familyId = req.user.familyId;
    const [skRow, billRow, paidRow, payments] = await Promise.all([
      db.get('SELECT opening_balance FROM shopkeeper_settings WHERE family_id = ? LIMIT 1', [
        familyId,
      ]),
      db.get('SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE family_id = ?', [
        familyId,
      ]),
      db.get(
        'SELECT COALESCE(SUM(amount), 0) AS total FROM shopkeeper_payments WHERE family_id = ?',
        [familyId]
      ),
      db.query(
        `SELECT p.*, m.name AS recorded_by_name
         FROM shopkeeper_payments p
         JOIN members m ON m.id = p.recorded_by
         WHERE p.family_id = ?
         ORDER BY p.payment_date DESC, p.id DESC
         LIMIT 100`,
        [familyId]
      ),
    ]);

    const totalBill = Number(skRow?.opening_balance || 0) + Number(billRow?.total || 0);
    const totalPaid = Number(paidRow?.total || 0);

    res.json({
      shopkeeper: {
        totalBill,
        totalPaid,
        pendingAmount: totalBill - totalPaid,
      },
      payments,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/khata/admin/payments
 * Record a shopkeeper payment inside a transaction with balance validation & idempotency.
 */
router.post('/admin/payments', requireRole('admin'), async (req, res, next) => {
  try {
    const familyId = req.user.familyId;
    const amount = Number(req.body?.amount);
    const paymentDate =
      typeof req.body?.payment_date === 'string' && DATE_RE.test(req.body.payment_date)
        ? req.body.payment_date
        : getTodayDate();
    const paymentMode =
      typeof req.body?.payment_mode === 'string' && req.body.payment_mode.trim()
        ? req.body.payment_mode.trim().toLowerCase()
        : 'cash';
    const note =
      typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 250) : '';

    if (!Number.isInteger(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Payment amount must be a positive whole rupee amount' });
    }
    if (!['cash', 'upi', 'bank', 'other'].includes(paymentMode)) {
      return res.status(400).json({ error: 'Payment mode must be cash, upi, bank, or other' });
    }

    const idempotencyKey = extractIdempotencyKey(req);

    const result = await db.transaction(async (tx) => {
      if (idempotencyKey) {
        const cached = await getIdempotentResponse(tx, {
          familyId,
          memberId: req.user.id,
          endpoint: 'POST /api/khata/admin/payments',
          key: idempotencyKey,
        });
        if (cached) return cached;
      }

      const [skRow, billRow, paidRow] = await Promise.all([
        tx.get('SELECT opening_balance FROM shopkeeper_settings WHERE family_id = ? LIMIT 1', [
          familyId,
        ]),
        tx.get('SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE family_id = ?', [
          familyId,
        ]),
        tx.get(
          'SELECT COALESCE(SUM(amount), 0) AS total FROM shopkeeper_payments WHERE family_id = ?',
          [familyId]
        ),
      ]);
      const totalBill = Number(skRow?.opening_balance || 0) + Number(billRow?.total || 0);
      const totalPaid = Number(paidRow?.total || 0);
      const pendingAmount = totalBill - totalPaid;

      if (pendingAmount <= 0) {
        return {
          status: 400,
          body: { error: 'No pending shopkeeper balance to pay' },
        };
      }
      if (amount > pendingAmount) {
        return {
          status: 400,
          body: {
            error: `Payment amount (₹${amount}) exceeds remaining pending balance (₹${pendingAmount})`,
          },
        };
      }

      const info = await tx.run(
        `INSERT INTO shopkeeper_payments (family_id, payment_date, amount, payment_mode, note, recorded_by)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [familyId, paymentDate, amount, paymentMode, note || null, req.user.id]
      );

      const created = await tx.get(
        'SELECT * FROM shopkeeper_payments WHERE id = ?',
        [info.lastInsertRowid]
      );

      await bumpFamilySyncVersion(tx, familyId);

      const responseBody = {
        message: `Recorded payment of ₹${amount}`,
        payment: created,
        shopkeeper: {
          totalBill,
          totalPaid: totalPaid + amount,
          pendingAmount: pendingAmount - amount,
        },
      };

      if (idempotencyKey) {
        await saveIdempotentResponse(tx, {
          familyId,
          memberId: req.user.id,
          endpoint: 'POST /api/khata/admin/payments',
          key: idempotencyKey,
          status: 201,
          body: responseBody,
        });
      }

      return { status: 201, body: responseBody };
    });

    if (result.status === 201) {
      triggerBackgroundSync();
    }
    return res.status(result.status).json(result.body);
  } catch (err) {
    return next(err);
  }
});

/**
 * PUT /api/khata/admin/payments/:id
 * Edit an existing shopkeeper payment amount and stamp updated_at.
 */
router.put('/admin/payments/:id', requireRole('admin'), async (req, res, next) => {
  try {
    const familyId = req.user.familyId;
    const paymentId = Number(req.params.id);
    const amount = Number(req.body?.amount);

    if (!Number.isInteger(paymentId) || paymentId <= 0) {
      return res.status(400).json({ error: 'Invalid payment ID' });
    }
    if (!Number.isInteger(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Payment amount must be a positive whole rupee amount' });
    }

    const result = await db.transaction(async (tx) => {
      const existing = await tx.get(
        'SELECT * FROM shopkeeper_payments WHERE id = ? AND family_id = ?',
        [paymentId, familyId]
      );
      if (!existing) {
        return { status: 404, body: { error: 'Payment record not found' } };
      }

      const [skRow, billRow, otherPaidRow] = await Promise.all([
        tx.get('SELECT opening_balance FROM shopkeeper_settings WHERE family_id = ? LIMIT 1', [
          familyId,
        ]),
        tx.get('SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE family_id = ?', [
          familyId,
        ]),
        tx.get(
          'SELECT COALESCE(SUM(amount), 0) AS total FROM shopkeeper_payments WHERE family_id = ? AND id != ?',
          [familyId, paymentId]
        ),
      ]);

      const totalBill = Number(skRow?.opening_balance || 0) + Number(billRow?.total || 0);
      const otherPaid = Number(otherPaidRow?.total || 0);
      const maxAllowed = totalBill - otherPaid;

      if (amount > maxAllowed) {
        return {
          status: 400,
          body: {
            error: `Updated amount (₹${amount}) exceeds total remaining allowance (₹${Math.max(0, maxAllowed)})`,
          },
        };
      }

      const nowExpr = tx.type === 'postgres' ? 'NOW()' : "datetime('now')";
      await tx.run(
        `UPDATE shopkeeper_payments SET amount = ?, updated_at = ${nowExpr} WHERE id = ?`,
        [amount, paymentId]
      );

      const updated = await tx.get(
        `SELECT p.*, m.name AS recorded_by_name
         FROM shopkeeper_payments p
         JOIN members m ON m.id = p.recorded_by
         WHERE p.id = ?`,
        [paymentId]
      );

      await bumpFamilySyncVersion(tx, familyId);

      const totalPaid = otherPaid + amount;
      return {
        status: 200,
        body: {
          message: `Updated payment to ₹${amount}`,
          payment: updated,
          shopkeeper: {
            totalBill,
            totalPaid,
            pendingAmount: totalBill - totalPaid,
          },
        },
      };
    });

    if (result.status === 200) {
      triggerBackgroundSync();
    }
    return res.status(result.status).json(result.body);
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/khata/admin/payments/:id
 * Delete a shopkeeper payment record and recalculate remaining balance.
 */
router.delete('/admin/payments/:id', requireRole('admin'), async (req, res, next) => {
  try {
    const familyId = req.user.familyId;
    const paymentId = Number(req.params.id);
    if (!Number.isInteger(paymentId) || paymentId <= 0) {
      return res.status(400).json({ error: 'Invalid payment ID' });
    }

    const result = await db.transaction(async (tx) => {
      const existing = await tx.get(
        'SELECT * FROM shopkeeper_payments WHERE id = ? AND family_id = ?',
        [paymentId, familyId]
      );
      if (!existing) {
        return { status: 404, body: { error: 'Payment record not found' } };
      }

      await tx.run('DELETE FROM shopkeeper_payments WHERE id = ? AND family_id = ?', [
        paymentId,
        familyId,
      ]);

      const [skRow, billRow, paidRow] = await Promise.all([
        tx.get('SELECT opening_balance FROM shopkeeper_settings WHERE family_id = ? LIMIT 1', [
          familyId,
        ]),
        tx.get('SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE family_id = ?', [
          familyId,
        ]),
        tx.get(
          'SELECT COALESCE(SUM(amount), 0) AS total FROM shopkeeper_payments WHERE family_id = ?',
          [familyId]
        ),
      ]);

      await bumpFamilySyncVersion(tx, familyId);

      const totalBill = Number(skRow?.opening_balance || 0) + Number(billRow?.total || 0);
      const totalPaid = Number(paidRow?.total || 0);
      return {
        status: 200,
        body: {
          message: `Deleted ₹${existing.amount} payment record`,
          shopkeeper: {
            totalBill,
            totalPaid,
            pendingAmount: totalBill - totalPaid,
          },
        },
      };
    });

    if (result.status === 200) {
      triggerBackgroundSync();
    }
    return res.status(result.status).json(result.body);
  } catch (err) {
    return next(err);
  }
});

/**
 * PUT /api/khata/admin/upi
 * Save Admin UPI ID for member Google Pay / UPI settlements (requires Admin PIN)
 */
router.put('/admin/upi', requireRole('admin'), async (req, res, next) => {
  try {
    const familyId = req.user.familyId;
    const rawUpi = typeof req.body?.upi_id === 'string' ? req.body.upi_id.trim() : '';
    const currentPin = typeof req.body?.currentPin === 'string' ? req.body.currentPin.trim() : '';

    if (!/^\d{4,6}$/.test(currentPin)) {
      return res.status(400).json({
        error: 'Enter your 4 to 6 digit security PIN to update UPI ID',
      });
    }

    const adminRow = await db.get('SELECT pin_hash FROM members WHERE id = ?', [req.user.id]);
    if (!adminRow || !(await bcrypt.compare(currentPin, adminRow.pin_hash))) {
      return res.status(401).json({
        error: 'Incorrect security PIN',
      });
    }

    if (rawUpi && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9.-]{2,}$/.test(rawUpi)) {
      return res.status(400).json({
        error: 'Enter a valid UPI ID (e.g. prince@okicici)',
      });
    }

    await db.transaction(async (tx) => {
      await tx.run('UPDATE families SET admin_upi_id = ? WHERE id = ?', [
        rawUpi || null,
        familyId,
      ]);
      await bumpFamilySyncVersion(tx, familyId);
    });

    return res.json({
      message: rawUpi ? `Saved Admin UPI ID: ${rawUpi}` : 'Cleared Admin UPI ID',
      adminUpiId: rawUpi,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/khata/admin/members/:id/settle
 * Settle a member's account: clear their order/expense history, reset balance to 0,
 * and preserve the settled expense total inside shopkeeper_settings.opening_balance.
 */
router.post('/admin/members/:id/settle', requireRole('admin'), async (req, res, next) => {
  try {
    const familyId = req.user.familyId;
    const targetMemberId = Number(req.params.id);
    if (!Number.isInteger(targetMemberId) || targetMemberId <= 0) {
      return res.status(400).json({ error: 'Invalid member ID' });
    }

    const idempotencyKey = extractIdempotencyKey(req);

    const result = await db.transaction(async (tx) => {
      if (idempotencyKey) {
        const cached = await getIdempotentResponse(tx, {
          familyId,
          memberId: req.user.id,
          endpoint: `POST /api/khata/admin/members/${targetMemberId}/settle`,
          key: idempotencyKey,
        });
        if (cached) return cached;
      }

      const member = await tx.get(
        `SELECT m.id, m.name, m.opening_balance
         FROM members m
         JOIN family_members fm ON fm.member_id = m.id
         WHERE fm.family_id = ? AND m.id = ?`,
        [familyId, targetMemberId]
      );
      if (!member) {
        return { status: 404, body: { error: 'Member not found in your family' } };
      }

      const expRow = await tx.get(
        'SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE family_id = ? AND member_id = ?',
        [familyId, targetMemberId]
      );
      const memberExpensesTotal = Number(expRow?.total || 0);
      const settledAmount = Number(member.opening_balance || 0) + memberExpensesTotal;

      // Preserve the member's accepted expenses inside shopkeeper opening_balance so shopkeeper totals stay intact
      if (memberExpensesTotal > 0) {
        await tx.run(
          'UPDATE shopkeeper_settings SET opening_balance = opening_balance + ? WHERE family_id = ?',
          [memberExpensesTotal, familyId]
        );
      }

      await tx.run('DELETE FROM expenses WHERE family_id = ? AND member_id = ?', [
        familyId,
        targetMemberId,
      ]);
      await tx.run('DELETE FROM daily_orders WHERE family_id = ? AND member_id = ?', [
        familyId,
        targetMemberId,
      ]);
      await tx.run('UPDATE members SET opening_balance = 0 WHERE id = ?', [targetMemberId]);

      const nowExpr = tx.type === 'postgres' ? 'NOW()' : "datetime('now')";
      await tx.run(
        `UPDATE settlement_claims
         SET status = 'confirmed', reviewed_by = ?, reviewed_at = ${nowExpr}
         WHERE family_id = ? AND member_id = ? AND status = 'pending'`,
        [req.user.id, familyId, targetMemberId]
      );

      await bumpFamilySyncVersion(tx, familyId);

      const responseBody = {
        message: `Settled ${member.name}'s account (₹${settledAmount} cleared). History reset to ₹0.`,
        memberId: targetMemberId,
        settledAmount,
      };

      if (idempotencyKey) {
        await saveIdempotentResponse(tx, {
          familyId,
          memberId: req.user.id,
          endpoint: `POST /api/khata/admin/members/${targetMemberId}/settle`,
          key: idempotencyKey,
          status: 200,
          body: responseBody,
        });
      }

      return { status: 200, body: responseBody };
    });

    if (result.status === 200) {
      triggerBackgroundSync();
      void dispatchNotificationEvent({
        eventId: `balance-settle-${targetMemberId}-${Date.now()}`,
        familyId,
        actorId: req.user.id,
        recipientId: targetMemberId,
        recipientRole: 'member',
        title: 'Balance Settled ✓',
        body: `${req.user.name} settled your account (₹${result.body.settledAmount} → ₹0).`,
        data: {
          type: 'BALANCE_SETTLED',
          target: 'member-khata',
        },
      }).catch(() => {});
    }
    return res.status(result.status).json(result.body);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/khata/admin/settlement-claims/:claimId/confirm
 * Admin verifies a member's "Yes, I Paid" claim -> clears member history & resets balance to ₹0.
 */
router.post(
  '/admin/settlement-claims/:claimId/confirm',
  requireRole('admin'),
  async (req, res, next) => {
    try {
      const familyId = req.user.familyId;
      const claimId = Number(req.params.claimId);
      if (!Number.isInteger(claimId) || claimId <= 0) {
        return res.status(400).json({ error: 'Invalid claim ID' });
      }

      const result = await db.transaction(async (tx) => {
        const claim = await tx.get(
          `SELECT sc.*, m.name AS member_name, m.opening_balance
           FROM settlement_claims sc
           JOIN members m ON m.id = sc.member_id
           WHERE sc.id = ? AND sc.family_id = ?`,
          [claimId, familyId]
        );
        if (!claim) {
          return { status: 404, body: { error: 'Payment claim not found' } };
        }
        if (claim.status !== 'pending') {
          return { status: 400, body: { error: `Claim already ${claim.status}` } };
        }

        const expRow = await tx.get(
          'SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE family_id = ? AND member_id = ?',
          [familyId, claim.member_id]
        );
        const memberExpensesTotal = Number(expRow?.total || 0);
        const settledAmount = Number(claim.opening_balance || 0) + memberExpensesTotal;

        if (memberExpensesTotal > 0) {
          await tx.run(
            'UPDATE shopkeeper_settings SET opening_balance = opening_balance + ? WHERE family_id = ?',
            [memberExpensesTotal, familyId]
          );
        }

        await tx.run('DELETE FROM expenses WHERE family_id = ? AND member_id = ?', [
          familyId,
          claim.member_id,
        ]);
        await tx.run('DELETE FROM daily_orders WHERE family_id = ? AND member_id = ?', [
          familyId,
          claim.member_id,
        ]);
        await tx.run('UPDATE members SET opening_balance = 0 WHERE id = ?', [claim.member_id]);

        const nowExpr = tx.type === 'postgres' ? 'NOW()' : "datetime('now')";
        await tx.run(
          `UPDATE settlement_claims
           SET status = 'confirmed', reviewed_by = ?, reviewed_at = ${nowExpr}
           WHERE family_id = ? AND member_id = ? AND status = 'pending'`,
          [req.user.id, familyId, claim.member_id]
        );

        await bumpFamilySyncVersion(tx, familyId);

        return {
          status: 200,
          body: {
            message: `Verified ${claim.member_name}'s payment (₹${settledAmount}). Balance reset to ₹0.`,
            memberId: claim.member_id,
            settledAmount,
          },
        };
      });

      if (result.status === 200) {
        triggerBackgroundSync();
        if (result.body?.memberId) {
          void dispatchNotificationEvent({
            eventId: `claim-confirm-${claimId}`,
            familyId,
            actorId: req.user.id,
            recipientId: result.body.memberId,
            recipientRole: 'member',
            title: 'Payment Verified ✓',
            body: `${req.user.name} confirmed your payment of ₹${result.body.settledAmount}. Your balance is now ₹0.`,
            data: {
              type: 'PAYMENT_VERIFIED',
              target: 'member-khata',
              claimId,
            },
          }).catch(() => {});
        }
      }
      return res.status(result.status).json(result.body);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * POST /api/khata/admin/settlement-claims/:claimId/reject
 * Admin rejects a member's payment claim without resetting their balance.
 */
router.post(
  '/admin/settlement-claims/:claimId/reject',
  requireRole('admin'),
  async (req, res, next) => {
    try {
      const familyId = req.user.familyId;
      const claimId = Number(req.params.claimId);
      if (!Number.isInteger(claimId) || claimId <= 0) {
        return res.status(400).json({ error: 'Invalid claim ID' });
      }

      const result = await db.transaction(async (tx) => {
        const claim = await tx.get(
          `SELECT sc.*, m.name AS member_name
           FROM settlement_claims sc
           JOIN members m ON m.id = sc.member_id
           WHERE sc.id = ? AND sc.family_id = ?`,
          [claimId, familyId]
        );
        if (!claim) {
          return { status: 404, body: { error: 'Payment claim not found' } };
        }
        if (claim.status !== 'pending') {
          return { status: 400, body: { error: `Claim already ${claim.status}` } };
        }

        const nowExpr = tx.type === 'postgres' ? 'NOW()' : "datetime('now')";
        await tx.run(
          `UPDATE settlement_claims
           SET status = 'rejected', reviewed_by = ?, reviewed_at = ${nowExpr}
           WHERE id = ?`,
          [req.user.id, claimId]
        );
        await bumpFamilySyncVersion(tx, familyId);

        return {
          status: 200,
          memberId: claim.member_id,
          amount: claim.amount,
          body: {
            message: `Rejected ${claim.member_name}'s payment claim. Balance unchanged.`,
          },
        };
      });

      if (result.status === 200 && result.memberId) {
        void dispatchNotificationEvent({
          eventId: `claim-reject-${claimId}`,
          familyId,
          actorId: req.user.id,
          recipientId: result.memberId,
          recipientRole: 'member',
          title: 'Payment Claim Rejected',
          body: `${req.user.name} rejected your ₹${result.amount} payment claim. Balance remains unchanged.`,
          data: {
            type: 'PAYMENT_REJECTED',
            target: 'member-khata',
            claimId,
          },
        }).catch(() => {});
      }

      return res.status(result.status).json(result.body);
    } catch (err) {
      return next(err);
    }
  }
);

module.exports = router;
