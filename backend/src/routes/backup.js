const express = require('express');
const ExcelJS = require('exceljs');
const multer = require('multer');
const db = require('../db');
const { authenticateJWT, requireRole } = require('../middleware/auth');
const { getTodayDate } = require('../utils/orders');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

router.use(authenticateJWT, requireRole('admin'));

function sheetRowsToObjects(worksheet) {
  if (!worksheet || worksheet.rowCount < 2) return [];
  const headerRow = worksheet.getRow(1);
  const headers = [];
  headerRow.eachCell((cell, colNumber) => {
    headers[colNumber] = String(cell.value || '').trim();
  });

  const rows = [];
  for (let r = 2; r <= worksheet.rowCount; r += 1) {
    const row = worksheet.getRow(r);
    const obj = {};
    let hasValue = false;
    headers.forEach((key, colNumber) => {
      if (!key) return;
      let val = row.getCell(colNumber).value;
      if (val && typeof val === 'object' && val.text !== undefined) {
        val = val.text;
      }
      if (val !== null && val !== undefined && val !== '') {
        hasValue = true;
      }
      obj[key] = val;
    });
    if (hasValue) rows.push(obj);
  }
  return rows;
}

/**
 * GET /api/backup/export
 * Export complete Chai Khata financial & order data as an Excel (.xlsx) workbook.
 */
router.get('/export', async (_req, res, next) => {
  try {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Chai Khata';
    workbook.created = new Date();

    const members = await db.query(
      'SELECT id, username, name, role, is_active FROM members ORDER BY id ASC'
    );
    const orders = await db.query(
      `SELECT o.*, m.username AS member_username
       FROM daily_orders o
       JOIN members m ON m.id = o.member_id
       ORDER BY o.order_date ASC, o.id ASC`
    );
    const expenses = await db.query(
      `SELECT e.*, m.username AS member_username
       FROM expenses e
       JOIN members m ON m.id = e.member_id
       ORDER BY e.expense_date ASC, e.id ASC`
    );
    const payments = await db.query(
      `SELECT p.*, m.username AS recorded_by_username
       FROM shopkeeper_payments p
       JOIN members m ON m.id = p.recorded_by
       ORDER BY p.payment_date ASC, p.id ASC`
    );

    const addSheet = (name, columns, data) => {
      const sheet = workbook.addWorksheet(name);
      sheet.columns = columns;
      data.forEach((row) => sheet.addRow(row));
      sheet.getRow(1).font = { bold: true };
    };

    addSheet(
      'Members',
      [
        { header: 'id', key: 'id', width: 8 },
        { header: 'username', key: 'username', width: 16 },
        { header: 'name', key: 'name', width: 24 },
        { header: 'role', key: 'role', width: 12 },
        { header: 'is_active', key: 'is_active', width: 12 },
      ],
      members
    );

    addSheet(
      'DailyOrders',
      [
        { header: 'id', key: 'id', width: 8 },
        { header: 'member_id', key: 'member_id', width: 12 },
        { header: 'member_username', key: 'member_username', width: 18 },
        { header: 'order_date', key: 'order_date', width: 14 },
        { header: 'tea_price', key: 'tea_price', width: 12 },
        { header: 'gathiya_qty', key: 'gathiya_qty', width: 12 },
        { header: 'wafers_qty', key: 'wafers_qty', width: 12 },
        { header: 'total_amount', key: 'total_amount', width: 14 },
        { header: 'status', key: 'status', width: 12 },
        { header: 'reviewed_by', key: 'reviewed_by', width: 12 },
        { header: 'reviewed_at', key: 'reviewed_at', width: 22 },
      ],
      orders
    );

    addSheet(
      'Expenses',
      [
        { header: 'id', key: 'id', width: 8 },
        { header: 'order_id', key: 'order_id', width: 10 },
        { header: 'member_id', key: 'member_id', width: 12 },
        { header: 'member_username', key: 'member_username', width: 18 },
        { header: 'expense_date', key: 'expense_date', width: 14 },
        { header: 'tea_price', key: 'tea_price', width: 12 },
        { header: 'gathiya_qty', key: 'gathiya_qty', width: 12 },
        { header: 'wafers_qty', key: 'wafers_qty', width: 12 },
        { header: 'amount', key: 'amount', width: 12 },
      ],
      expenses
    );

    addSheet(
      'ShopkeeperPayments',
      [
        { header: 'id', key: 'id', width: 8 },
        { header: 'payment_date', key: 'payment_date', width: 14 },
        { header: 'amount', key: 'amount', width: 12 },
        { header: 'payment_mode', key: 'payment_mode', width: 14 },
        { header: 'note', key: 'note', width: 28 },
        { header: 'recorded_by', key: 'recorded_by', width: 12 },
        { header: 'recorded_by_username', key: 'recorded_by_username', width: 20 },
      ],
      payments
    );

    const buffer = await workbook.xlsx.writeBuffer();
    const filename = `chai_khata_backup_${getTodayDate()}.xlsx`;

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(Buffer.from(buffer));
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/backup/restore
 * Restore DailyOrders, Expenses, and ShopkeeperPayments from an exported Excel (.xlsx) backup.
 */
router.post('/restore', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'Excel (.xlsx) backup file is required' });
    }

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(req.file.buffer);

    const ordersSheet = workbook.getWorksheet('DailyOrders');
    const expensesSheet = workbook.getWorksheet('Expenses');
    const paymentsSheet = workbook.getWorksheet('ShopkeeperPayments');

    if (!ordersSheet || !expensesSheet || !paymentsSheet) {
      return res.status(400).json({
        error:
          'Invalid backup workbook: missing DailyOrders, Expenses, or ShopkeeperPayments sheet',
      });
    }

    const orderRows = sheetRowsToObjects(ordersSheet);
    const expenseRows = sheetRowsToObjects(expensesSheet);
    const paymentRows = sheetRowsToObjects(paymentsSheet);

    const summary = await db.transaction(async (tx) => {
      const members = await tx.query('SELECT id, username FROM members');
      const usernameToId = new Map(members.map((m) => [m.username, m.id]));

      await tx.run('DELETE FROM shopkeeper_payments');
      await tx.run('DELETE FROM expenses');
      await tx.run('DELETE FROM daily_orders');

      const oldOrderIdToNewId = new Map();
      let restoredOrders = 0;

      for (const o of orderRows) {
        const memberId =
          usernameToId.get(String(o.member_username || '')) || Number(o.member_id);
        if (!memberId) {
          throw new Error(`Unknown member in DailyOrders: ${o.member_username || o.member_id}`);
        }
        const status = ['pending', 'accepted', 'rejected'].includes(String(o.status))
          ? String(o.status)
          : 'pending';
        const info = await tx.run(
          `INSERT INTO daily_orders (member_id, order_date, tea_price, gathiya_qty, wafers_qty, total_amount, status, reviewed_by, reviewed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            memberId,
            String(o.order_date),
            Number(o.tea_price),
            Number(o.gathiya_qty || 0),
            Number(o.wafers_qty || 0),
            Number(o.total_amount),
            status,
            o.reviewed_by ? Number(o.reviewed_by) : null,
            o.reviewed_at ? String(o.reviewed_at) : null,
          ]
        );
        if (o.id !== undefined && o.id !== null) {
          oldOrderIdToNewId.set(Number(o.id), info.lastInsertRowid);
        }
        restoredOrders += 1;
      }

      let restoredExpenses = 0;
      for (const e of expenseRows) {
        const memberId =
          usernameToId.get(String(e.member_username || '')) || Number(e.member_id);
        const mappedOrderId = oldOrderIdToNewId.get(Number(e.order_id));
        if (!memberId || !mappedOrderId) {
          throw new Error(`Invalid expense row referencing order_id=${e.order_id}`);
        }
        await tx.run(
          `INSERT INTO expenses (order_id, member_id, expense_date, tea_price, gathiya_qty, wafers_qty, amount)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            mappedOrderId,
            memberId,
            String(e.expense_date),
            Number(e.tea_price),
            Number(e.gathiya_qty || 0),
            Number(e.wafers_qty || 0),
            Number(e.amount),
          ]
        );
        restoredExpenses += 1;
      }

      let restoredPayments = 0;
      for (const p of paymentRows) {
        const recordedBy =
          usernameToId.get(String(p.recorded_by_username || '')) ||
          Number(p.recorded_by) ||
          req.user.id;
        const amount = Number(p.amount);
        if (!Number.isInteger(amount) || amount <= 0) {
          throw new Error(`Invalid payment amount in backup: ${p.amount}`);
        }
        await tx.run(
          `INSERT INTO shopkeeper_payments (payment_date, amount, payment_mode, note, recorded_by)
           VALUES (?, ?, ?, ?, ?)`,
          [
            String(p.payment_date),
            amount,
            String(p.payment_mode || 'cash'),
            p.note ? String(p.note) : null,
            recordedBy,
          ]
        );
        restoredPayments += 1;
      }

      return { restoredOrders, restoredExpenses, restoredPayments };
    });

    return res.json({
      message: 'Excel backup restored successfully',
      ...summary,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
