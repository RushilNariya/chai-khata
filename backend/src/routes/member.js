const express = require('express');
const db = require('../db');
const { authenticateJWT } = require('../middleware/auth');
const { getTodayDate } = require('../utils/orders');

const router = express.Router();

router.use(authenticateJWT);

/**
 * GET /api/member/dashboard
 * Member dashboard summary (integrates today's order status from Epic 2).
 */
router.get('/dashboard', async (req, res, next) => {
  try {
    const dbHealthy = await db.healthCheck();
    const todayDate = getTodayDate();
    const todayOrder = await db.get(
      'SELECT * FROM daily_orders WHERE member_id = ? AND order_date = ?',
      [req.user.id, todayDate]
    );

    const allTimeRow = await db.get(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE member_id = ?',
      [req.user.id]
    );
    const monthPrefix = todayDate.slice(0, 7);
    const monthRow = await db.get(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE member_id = ? AND expense_date LIKE ?',
      [req.user.id, `${monthPrefix}%`]
    );

    res.json({
      member: req.user,
      system: {
        dbConnected: dbHealthy,
      },
      summary: {
        todayOrderDate: todayDate,
        todayOrderStatus: todayOrder ? todayOrder.status : null,
        todayOrder,
        monthlyExpense: Number(monthRow?.total || 0),
        allTimeExpense: Number(allTimeRow?.total || 0),
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
