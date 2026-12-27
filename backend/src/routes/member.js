const express = require('express');
const db = require('../db');
const { authenticateJWT } = require('../middleware/auth');
const { getTodayDate } = require('../utils/orders');

const router = express.Router();

router.use(authenticateJWT);

/**
 * GET /api/member/dashboard
 * Consolidated Member dashboard endpoint scoped by verified familyId.
 */
router.get('/dashboard', async (req, res, next) => {
  try {
    const todayDate = getTodayDate();
    const monthPrefix = todayDate.slice(0, 7);
    const familyId = req.user.familyId;

    const [memberRow, familyRow, adminRow, todayOrders, allOrders, expSumRow, monthRow, dayRow] =
      await Promise.all([
        db.get('SELECT opening_balance FROM members WHERE id = ?', [req.user.id]),
        db.get('SELECT sync_version, admin_upi_id, updated_at FROM families WHERE id = ?', [
          familyId,
        ]),
        db.get(
          `SELECT m.name
           FROM members m
           JOIN family_members fm ON fm.member_id = m.id
           WHERE fm.family_id = ? AND m.role = 'admin'
           ORDER BY m.id ASC
           LIMIT 1`,
          [familyId]
        ),
        db.query(
          'SELECT * FROM daily_orders WHERE family_id = ? AND member_id = ? AND order_date = ? ORDER BY id DESC',
          [familyId, req.user.id, todayDate]
        ),
        db.query(
          `SELECT id, order_date, tea_price, gathiya_qty, wafers_qty, total_amount, status, reviewed_at, created_at, updated_at
           FROM daily_orders
           WHERE family_id = ? AND member_id = ?
           ORDER BY order_date DESC, id DESC
           LIMIT 30`,
          [familyId, req.user.id]
        ),
        db.get(
          'SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE family_id = ? AND member_id = ?',
          [familyId, req.user.id]
        ),
        db.get(
          'SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE family_id = ? AND member_id = ? AND expense_date LIKE ?',
          [familyId, req.user.id, `${monthPrefix}%`]
        ),
        db.get(
          'SELECT status FROM daily_accounts WHERE family_id = ? AND account_date = ?',
          [familyId, todayDate]
        ),
      ]);

    const openingBalance = Number(memberRow?.opening_balance || 0);
    const newAcceptedExpenses = Number(expSumRow?.total || 0);
    const currentOutstanding = openingBalance + newAcceptedExpenses;
    const todayAcceptedTotal = todayOrders
      .filter((o) => o.status === 'accepted')
      .reduce((s, o) => s + Number(o.total_amount), 0);

    res.json({
      member: req.user,
      syncVersion: Number(familyRow?.sync_version || 1),
      adminUpiId: familyRow?.admin_upi_id || '',
      adminName: adminRow?.name || 'Admin',
      system: {
        dbConnected: true,
      },
      summary: {
        todayOrderDate: todayDate,
        dayStatus: dayRow?.status || 'open',
        todayOrderStatus: todayOrders[0]?.status || null,
        todayOrder: todayOrders[0] || null,
        todayOrders,
        todayAcceptedTotal,
        openingBalance,
        newAcceptedExpenses,
        currentOutstanding,
        monthlyExpense: Number(monthRow?.total || 0),
        allTimeExpense: currentOutstanding,
      },
      orderHistory: allOrders,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
