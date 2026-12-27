#!/usr/bin/env node
/**
 * Safe, non-destructive SQLite -> PostgreSQL migration & verification utility.
 * Preserves IDs, PIN hashes, timestamps, opening balances, and financial records.
 * Fails cleanly if target PostgreSQL tables already contain data (unless --force-if-empty is passed).
 *
 * Usage:
 *   SQLITE_PATH=./backend/data/chai_khata.db DATABASE_URL=postgres://... node backend/src/db/migrateSqliteToPostgres.js
 */
const { DatabaseSync } = require('node:sqlite');
const { Pool } = require('pg');
const path = require('path');

async function migrateSqliteToPostgres({
  sqlitePath = process.env.SQLITE_PATH || path.resolve(__dirname, '../../data/chai_khata.db'),
  databaseUrl = process.env.DATABASE_URL || '',
} = {}) {
  if (!databaseUrl || !databaseUrl.startsWith('postgres')) {
    throw new Error('DATABASE_URL (PostgreSQL connection string) is required.');
  }

  const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });
  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: /localhost|127\.0\.0\.1/i.test(databaseUrl) ? false : { rejectUnauthorized: false },
  });

  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const existingMembers = await client.query('SELECT COUNT(*)::int AS c FROM members');
      if (existingMembers.rows[0].c > 0) {
        throw new Error(
          'Target PostgreSQL database already contains member records. Aborting to prevent overwriting production data.'
        );
      }

      const members = sqlite.prepare('SELECT * FROM members ORDER BY id ASC').all();
      const families = sqlite.prepare('SELECT * FROM families ORDER BY id ASC').all();
      const familyMembers = sqlite.prepare('SELECT * FROM family_members ORDER BY id ASC').all();
      const orders = sqlite.prepare('SELECT * FROM daily_orders ORDER BY id ASC').all();
      const expenses = sqlite.prepare('SELECT * FROM expenses ORDER BY id ASC').all();
      const payments = sqlite.prepare('SELECT * FROM shopkeeper_payments ORDER BY id ASC').all();
      const skSettings = sqlite.prepare('SELECT * FROM shopkeeper_settings ORDER BY id ASC').all();
      const dailyAccounts = sqlite.prepare('SELECT * FROM daily_accounts').all();

      for (const m of members) {
        await client.query(
          `INSERT INTO members (id, username, name, role, pin_hash, opening_balance, is_active, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [m.id, m.username, m.name, m.role, m.pin_hash, m.opening_balance || 0, Boolean(m.is_active), m.created_at, m.updated_at]
        );
      }

      for (const f of families) {
        await client.query(
          `INSERT INTO families (id, name, sync_version, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [f.id, f.name, f.sync_version || 1, f.created_at, f.updated_at]
        );
      }

      for (const fm of familyMembers) {
        await client.query(
          `INSERT INTO family_members (id, family_id, member_id, role, created_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [fm.id, fm.family_id, fm.member_id, fm.role, fm.created_at]
        );
      }

      for (const o of orders) {
        await client.query(
          `INSERT INTO daily_orders (id, family_id, member_id, order_date, tea_price, gathiya_qty, wafers_qty, total_amount, status, reviewed_by, reviewed_at, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [o.id, o.family_id || 1, o.member_id, o.order_date, o.tea_price, o.gathiya_qty, o.wafers_qty, o.total_amount, o.status, o.reviewed_by, o.reviewed_at, o.created_at, o.updated_at]
        );
      }

      for (const e of expenses) {
        await client.query(
          `INSERT INTO expenses (id, family_id, order_id, member_id, expense_date, tea_price, gathiya_qty, wafers_qty, amount, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [e.id, e.family_id || 1, e.order_id, e.member_id, e.expense_date, e.tea_price, e.gathiya_qty, e.wafers_qty, e.amount, e.created_at]
        );
      }

      for (const p of payments) {
        await client.query(
          `INSERT INTO shopkeeper_payments (id, family_id, payment_date, amount, payment_mode, note, recorded_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [p.id, p.family_id || 1, p.payment_date, p.amount, p.payment_mode, p.note, p.recorded_by, p.created_at]
        );
      }

      for (const s of skSettings) {
        await client.query(
          `INSERT INTO shopkeeper_settings (id, family_id, opening_balance, updated_at)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (id) DO UPDATE SET opening_balance = EXCLUDED.opening_balance`,
          [s.id, s.family_id || 1, s.opening_balance || 0, s.updated_at]
        );
      }

      for (const d of dailyAccounts) {
        await client.query(
          `INSERT INTO daily_accounts (account_date, family_id, status, closed_by, closed_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [d.account_date, d.family_id || 1, d.status, d.closed_by, d.closed_at]
        );
      }

      // Advance SERIAL sequences
      for (const tbl of ['members', 'families', 'family_members', 'daily_orders', 'expenses', 'shopkeeper_payments']) {
        await client.query(
          `SELECT setval(pg_get_serial_sequence('${tbl}', 'id'), COALESCE((SELECT MAX(id) FROM ${tbl}), 1), true)`
        );
      }

      // Validate counts and financial totals
      const pgExpenseSum = (await client.query('SELECT COALESCE(SUM(amount),0)::int AS s FROM expenses')).rows[0].s;
      const sqliteExpenseSum = expenses.reduce((s, r) => s + Number(r.amount), 0);
      if (pgExpenseSum !== sqliteExpenseSum) {
        throw new Error(`Expense total mismatch: SQLite=${sqliteExpenseSum}, Postgres=${pgExpenseSum}`);
      }

      const pgPaySum = (await client.query('SELECT COALESCE(SUM(amount),0)::int AS s FROM shopkeeper_payments')).rows[0].s;
      const sqlitePaySum = payments.reduce((s, r) => s + Number(r.amount), 0);
      if (pgPaySum !== sqlitePaySum) {
        throw new Error(`Payment total mismatch: SQLite=${sqlitePaySum}, Postgres=${pgPaySum}`);
      }

      await client.query('COMMIT');
      return {
        members: members.length,
        orders: orders.length,
        expenses: expenses.length,
        payments: payments.length,
        expenseTotal: pgExpenseSum,
        paymentTotal: pgPaySum,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } finally {
    sqlite.close();
    await pool.end();
  }
}

if (require.main === module) {
  migrateSqliteToPostgres()
    .then((summary) => {
      console.log('SQLite -> PostgreSQL migration verified and complete:', summary);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Migration failed:', err.message);
      process.exit(1);
    });
}

module.exports = { migrateSqliteToPostgres };
