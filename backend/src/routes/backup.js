const crypto = require('crypto');
const express = require('express');
const ExcelJS = require('exceljs');
const multer = require('multer');
const db = require('../db');
const env = require('../config/env');
const { authenticateJWT, requireRole } = require('../middleware/auth');
const { getTodayDate } = require('../utils/orders');
const { bumpFamilySyncVersion } = require('../utils/syncVersion');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

router.use(authenticateJWT, requireRole('admin'));

function deriveAesKey(passphrase) {
  return crypto.createHash('sha256').update(String(passphrase)).digest();
}

function encryptPayload(plainObj, passphrase) {
  const iv = crypto.randomBytes(12);
  const key = deriveAesKey(passphrase);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(plainObj), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    format: 'chai-khata-encrypted-v1',
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

function decryptPayload(envelope, passphrase) {
  if (!envelope || envelope.format !== 'chai-khata-encrypted-v1') {
    throw new Error('Invalid encrypted backup format');
  }
  const key = deriveAesKey(passphrase);
  const iv = Buffer.from(envelope.iv, 'base64');
  const tag = Buffer.from(envelope.tag, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8'));
}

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
 * Export complete family financial & order data as an Excel (.xlsx) workbook.
 */
router.get('/export', async (req, res, next) => {
  try {
    const familyId = req.user.familyId;
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Chai Khata';
    workbook.created = new Date();

    const [members, orders, expenses, payments] = await Promise.all([
      db.query(
        `SELECT m.id, m.username, m.name, m.role, m.is_active
         FROM members m
         JOIN family_members fm ON fm.member_id = m.id
         WHERE fm.family_id = ?
         ORDER BY m.id ASC`,
        [familyId]
      ),
      db.query(
        `SELECT o.*, m.username AS member_username
         FROM daily_orders o
         JOIN members m ON m.id = o.member_id
         WHERE o.family_id = ?
         ORDER BY o.order_date ASC, o.id ASC`,
        [familyId]
      ),
      db.query(
        `SELECT e.*, m.username AS member_username
         FROM expenses e
         JOIN members m ON m.id = e.member_id
         WHERE e.family_id = ?
         ORDER BY e.expense_date ASC, e.id ASC`,
        [familyId]
      ),
      db.query(
        `SELECT p.*, m.username AS recorded_by_username
         FROM shopkeeper_payments p
         JOIN members m ON m.id = p.recorded_by
         WHERE p.family_id = ?
         ORDER BY p.payment_date ASC, p.id ASC`,
        [familyId]
      ),
    ]);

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
 */
router.post('/restore', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'Excel (.xlsx) backup file is required' });
    }

    const familyId = req.user.familyId;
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
      const members = await tx.query(
        `SELECT m.id, m.username
         FROM members m
         JOIN family_members fm ON fm.member_id = m.id
         WHERE fm.family_id = ?`,
        [familyId]
      );
      const usernameToId = new Map(members.map((m) => [m.username, m.id]));

      await tx.run('DELETE FROM shopkeeper_payments WHERE family_id = ?', [familyId]);
      await tx.run('DELETE FROM expenses WHERE family_id = ?', [familyId]);
      await tx.run('DELETE FROM daily_orders WHERE family_id = ?', [familyId]);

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
          `INSERT INTO daily_orders (family_id, member_id, order_date, tea_price, gathiya_qty, wafers_qty, total_amount, status, reviewed_by, reviewed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            familyId,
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
          `INSERT INTO expenses (family_id, order_id, member_id, expense_date, tea_price, gathiya_qty, wafers_qty, amount)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            familyId,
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
          `INSERT INTO shopkeeper_payments (family_id, payment_date, amount, payment_mode, note, recorded_by)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            familyId,
            String(p.payment_date),
            amount,
            String(p.payment_mode || 'cash'),
            p.note ? String(p.note) : null,
            recordedBy,
          ]
        );
        restoredPayments += 1;
      }

      await bumpFamilySyncVersion(tx, familyId);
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

/**
 * GET /api/backup/export-encrypted
 * Export AES-256-GCM encrypted JSON snapshot of the family's Khata data.
 */
router.get('/export-encrypted', async (req, res, next) => {
  try {
    const passphrase =
      (typeof req.query.passphrase === 'string' && req.query.passphrase) ||
      env.backupEncryptionKey ||
      env.jwtSecret;
    const familyId = req.user.familyId;

    const [orders, expenses, payments] = await Promise.all([
      db.query(
        `SELECT o.*, m.username AS member_username
         FROM daily_orders o
         JOIN members m ON m.id = o.member_id
         WHERE o.family_id = ?
         ORDER BY o.id ASC`,
        [familyId]
      ),
      db.query(
        `SELECT e.*, m.username AS member_username
         FROM expenses e
         JOIN members m ON m.id = e.member_id
         WHERE e.family_id = ?
         ORDER BY e.id ASC`,
        [familyId]
      ),
      db.query(
        `SELECT p.*, m.username AS recorded_by_username
         FROM shopkeeper_payments p
         JOIN members m ON m.id = p.recorded_by
         WHERE p.family_id = ?
         ORDER BY p.id ASC`,
        [familyId]
      ),
    ]);

    const snapshot = {
      exportedAt: new Date().toISOString(),
      familyId,
      totals: {
        expenseTotal: expenses.reduce((s, r) => s + Number(r.amount), 0),
        paymentTotal: payments.reduce((s, r) => s + Number(r.amount), 0),
      },
      orders,
      expenses,
      payments,
    };

    const encrypted = encryptPayload(snapshot, passphrase);
    return res.json(encrypted);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/backup/restore-encrypted
 * Decrypt and restore an AES-256-GCM encrypted JSON backup, verifying financial totals.
 */
router.post('/restore-encrypted', async (req, res, next) => {
  try {
    const { backup, passphrase: reqPassphrase } = req.body || {};
    const passphrase = reqPassphrase || env.backupEncryptionKey || env.jwtSecret;
    const familyId = req.user.familyId;

    let snapshot;
    try {
      snapshot = decryptPayload(backup, passphrase);
    } catch {
      return res.status(400).json({ error: 'Invalid encrypted backup or wrong passphrase' });
    }

    const summary = await db.transaction(async (tx) => {
      const members = await tx.query(
        `SELECT m.id, m.username
         FROM members m
         JOIN family_members fm ON fm.member_id = m.id
         WHERE fm.family_id = ?`,
        [familyId]
      );
      const usernameToId = new Map(members.map((m) => [m.username, m.id]));

      await tx.run('DELETE FROM shopkeeper_payments WHERE family_id = ?', [familyId]);
      await tx.run('DELETE FROM expenses WHERE family_id = ?', [familyId]);
      await tx.run('DELETE FROM daily_orders WHERE family_id = ?', [familyId]);

      const orderIdMap = new Map();
      for (const o of snapshot.orders || []) {
        const memberId = usernameToId.get(o.member_username) || Number(o.member_id);
        if (!memberId) throw new Error(`Unknown member ${o.member_username}`);
        const info = await tx.run(
          `INSERT INTO daily_orders (family_id, member_id, order_date, tea_price, gathiya_qty, wafers_qty, total_amount, status, reviewed_by, reviewed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            familyId,
            memberId,
            String(o.order_date),
            Number(o.tea_price),
            Number(o.gathiya_qty || 0),
            Number(o.wafers_qty || 0),
            Number(o.total_amount),
            String(o.status),
            o.reviewed_by ? Number(o.reviewed_by) : null,
            o.reviewed_at || null,
          ]
        );
        orderIdMap.set(Number(o.id), info.lastInsertRowid);
      }

      let expenseSum = 0;
      for (const e of snapshot.expenses || []) {
        const memberId = usernameToId.get(e.member_username) || Number(e.member_id);
        const mappedOrderId = orderIdMap.get(Number(e.order_id));
        if (!memberId || !mappedOrderId) {
          throw new Error(`Invalid expense order_id ${e.order_id}`);
        }
        await tx.run(
          `INSERT INTO expenses (family_id, order_id, member_id, expense_date, tea_price, gathiya_qty, wafers_qty, amount)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            familyId,
            mappedOrderId,
            memberId,
            String(e.expense_date),
            Number(e.tea_price),
            Number(e.gathiya_qty || 0),
            Number(e.wafers_qty || 0),
            Number(e.amount),
          ]
        );
        expenseSum += Number(e.amount);
      }

      let paymentSum = 0;
      for (const p of snapshot.payments || []) {
        const recordedBy =
          usernameToId.get(p.recorded_by_username) || Number(p.recorded_by) || req.user.id;
        await tx.run(
          `INSERT INTO shopkeeper_payments (family_id, payment_date, amount, payment_mode, note, recorded_by)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            familyId,
            String(p.payment_date),
            Number(p.amount),
            String(p.payment_mode || 'cash'),
            p.note || null,
            recordedBy,
          ]
        );
        paymentSum += Number(p.amount);
      }

      if (snapshot.totals) {
        if (expenseSum !== Number(snapshot.totals.expenseTotal)) {
          throw new Error('Restored expense total verification failed');
        }
        if (paymentSum !== Number(snapshot.totals.paymentTotal)) {
          throw new Error('Restored payment total verification failed');
        }
      }

      await bumpFamilySyncVersion(tx, familyId);
      return {
        restoredOrders: (snapshot.orders || []).length,
        restoredExpenses: (snapshot.expenses || []).length,
        restoredPayments: (snapshot.payments || []).length,
        expenseTotal: expenseSum,
        paymentTotal: paymentSum,
      };
    });

    return res.json({
      message: 'Encrypted backup restored and verified',
      ...summary,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
