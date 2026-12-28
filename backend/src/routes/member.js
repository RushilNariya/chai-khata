const express = require('express');
const db = require('../db');
const { authenticateJWT } = require('../middleware/auth');
const { getTodayDate } = require('../utils/orders');
const { bumpFamilySyncVersion } = require('../utils/syncVersion');
const { dispatchNotificationEvent } = require('../services/pushNotifications');

const router = express.Router();

router.use(authenticateJWT);

function shiftDate(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

/**
 * GET /api/member/dashboard
 * Consolidated Member dashboard endpoint scoped by verified familyId.
 */
router.get('/dashboard', async (req, res, next) => {
  try {
    const todayDate = getTodayDate();
    const cutoffDate30 = shiftDate(todayDate, -29);
    const monthPrefix = todayDate.slice(0, 7);
    const familyId = req.user.familyId;

    const [
      memberRow,
      familyRow,
      adminRow,
      todayOrders,
      allOrders,
      expSumRow,
      monthRow,
      dayRow,
      pendingClaimRow,
      adjustmentProposals,
    ] = await Promise.all([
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
        `SELECT o.*,
                (SELECT ap.explanation FROM order_adjustment_proposals ap
                 WHERE ap.order_id = o.id AND ap.status = 'accepted'
                 ORDER BY ap.id DESC LIMIT 1) AS accepted_description
         FROM daily_orders o
         WHERE o.family_id = ? AND o.member_id = ? AND o.order_date = ?
         ORDER BY o.id DESC`,
        [familyId, req.user.id, todayDate]
      ),
      db.query(
        `SELECT o.id, o.order_date, o.tea_price, o.gathiya_qty, o.wafers_qty, o.total_amount, o.original_amount, o.status, o.reviewed_at, o.created_at, o.updated_at,
                (SELECT ap.explanation FROM order_adjustment_proposals ap
                 WHERE ap.order_id = o.id AND ap.status = 'accepted'
                 ORDER BY ap.id DESC LIMIT 1) AS accepted_description
           FROM daily_orders o
           WHERE o.family_id = ? AND o.member_id = ? AND o.order_date >= ?
           ORDER BY o.order_date DESC, o.id DESC`,
        [familyId, req.user.id, cutoffDate30]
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
      db.get(
        `SELECT id, amount, upi_ref, status, created_at
           FROM settlement_claims
           WHERE family_id = ? AND member_id = ? AND status = 'pending'
           ORDER BY id DESC
           LIMIT 1`,
        [familyId, req.user.id]
      ),
      db.query(
        `SELECT ap.*, o.order_date, o.status AS order_status, m.name AS proposed_by_name
           FROM order_adjustment_proposals ap
           JOIN daily_orders o ON o.id = ap.order_id
           JOIN members m ON m.id = ap.proposed_by
           WHERE ap.family_id = ? AND ap.member_id = ?
           ORDER BY ap.id DESC
           LIMIT 50`,
        [familyId, req.user.id]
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
      pendingSettlementClaim: pendingClaimRow || null,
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
      adjustmentProposals,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/member/payment-claim
 * Member submits "Yes, I Paid" after completing Google Pay / UPI transfer; awaits Admin verification.
 */
router.post('/payment-claim', async (req, res, next) => {
  try {
    const familyId = req.user.familyId;
    const upiRef =
      typeof req.body?.upi_ref === 'string' ? req.body.upi_ref.trim().slice(0, 80) : '';

    const result = await db.transaction(async (tx) => {
      const existing = await tx.get(
        `SELECT id, amount, upi_ref, status, created_at
         FROM settlement_claims
         WHERE family_id = ? AND member_id = ? AND status = 'pending'
         LIMIT 1`,
        [familyId, req.user.id]
      );
      if (existing) {
        return {
          status: 200,
          body: {
            message: 'Payment confirmation is already pending Admin verification.',
            claim: existing,
          },
        };
      }

      const [memberRow, expSumRow] = await Promise.all([
        tx.get('SELECT opening_balance FROM members WHERE id = ?', [req.user.id]),
        tx.get(
          'SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE family_id = ? AND member_id = ?',
          [familyId, req.user.id]
        ),
      ]);

      const currentOutstanding =
        Number(memberRow?.opening_balance || 0) + Number(expSumRow?.total || 0);
      if (currentOutstanding <= 0) {
        return {
          status: 400,
          body: { error: 'Your balance is already ₹0.' },
        };
      }

      const info = await tx.run(
        `INSERT INTO settlement_claims (family_id, member_id, amount, upi_ref, status)
         VALUES (?, ?, ?, ?, 'pending')`,
        [familyId, req.user.id, currentOutstanding, upiRef || null]
      );
      const claim = await tx.get('SELECT * FROM settlement_claims WHERE id = ?', [
        info.lastInsertRowid,
      ]);

      await bumpFamilySyncVersion(tx, familyId);

      return {
        status: 201,
        body: {
          message: `Payment of ₹${currentOutstanding} submitted for Admin verification.`,
          claim,
        },
      };
    });

    if (result.status === 201 && result.body?.claim) {
      void dispatchNotificationEvent({
        eventId: `pay-claim-${result.body.claim.id}`,
        familyId,
        actorId: req.user.id,
        recipientRole: 'admin',
        title: `Payment Claim from ${req.user.name}`,
        body: `${req.user.name} tapped "Yes, I Paid" for ₹${result.body.claim.amount}. Tap to verify.`,
        data: {
          type: 'PAYMENT_CLAIM_SUBMITTED',
          target: 'admin-finance',
          claimId: result.body.claim.id,
        },
      }).catch(() => {});
    }

    return res.status(result.status).json(result.body);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
