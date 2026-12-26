const db = require('./index');

/**
 * Initialize database schema for both SQLite and PostgreSQL.
 * Designed so Epic 2 (daily_orders) and Epic 3 (expenses, shopkeeper_payments)
 * integrate cleanly via foreign keys to members(id).
 */
async function initSchema() {
  if (db.type === 'postgres') {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS members (
        id SERIAL PRIMARY KEY,
        username VARCHAR(50) NOT NULL UNIQUE,
        name VARCHAR(100) NOT NULL,
        role VARCHAR(20) NOT NULL CHECK (role IN ('admin', 'member')),
        pin_hash TEXT NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS daily_orders (
        id SERIAL PRIMARY KEY,
        member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
        order_date TEXT NOT NULL,
        tea_price INTEGER NOT NULL CHECK (tea_price IN (0, 10, 15, 20)),
        gathiya_qty INTEGER NOT NULL DEFAULT 0 CHECK (gathiya_qty BETWEEN 0 AND 3),
        wafers_qty INTEGER NOT NULL DEFAULT 0 CHECK (wafers_qty BETWEEN 0 AND 3),
        total_amount INTEGER NOT NULL CHECK (total_amount > 0),
        status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
        reviewed_by INTEGER REFERENCES members(id),
        reviewed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (member_id, order_date)
      );

      CREATE TABLE IF NOT EXISTS expenses (
        id SERIAL PRIMARY KEY,
        order_id INTEGER NOT NULL UNIQUE REFERENCES daily_orders(id) ON DELETE CASCADE,
        member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
        expense_date TEXT NOT NULL,
        tea_price INTEGER NOT NULL,
        gathiya_qty INTEGER NOT NULL DEFAULT 0,
        wafers_qty INTEGER NOT NULL DEFAULT 0,
        amount INTEGER NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS shopkeeper_payments (
        id SERIAL PRIMARY KEY,
        payment_date TEXT NOT NULL,
        amount INTEGER NOT NULL CHECK (amount > 0),
        payment_mode VARCHAR(50) NOT NULL DEFAULT 'cash',
        note TEXT,
        recorded_by INTEGER NOT NULL REFERENCES members(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  } else {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS members (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
        pin_hash TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS daily_orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
        order_date TEXT NOT NULL,
        tea_price INTEGER NOT NULL CHECK (tea_price IN (0, 10, 15, 20)),
        gathiya_qty INTEGER NOT NULL DEFAULT 0 CHECK (gathiya_qty BETWEEN 0 AND 3),
        wafers_qty INTEGER NOT NULL DEFAULT 0 CHECK (wafers_qty BETWEEN 0 AND 3),
        total_amount INTEGER NOT NULL CHECK (total_amount > 0),
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
        reviewed_by INTEGER REFERENCES members(id),
        reviewed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (member_id, order_date)
      );

      CREATE TABLE IF NOT EXISTS expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL UNIQUE REFERENCES daily_orders(id) ON DELETE CASCADE,
        member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
        expense_date TEXT NOT NULL,
        tea_price INTEGER NOT NULL,
        gathiya_qty INTEGER NOT NULL DEFAULT 0,
        wafers_qty INTEGER NOT NULL DEFAULT 0,
        amount INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS shopkeeper_payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        payment_date TEXT NOT NULL,
        amount INTEGER NOT NULL CHECK (amount > 0),
        payment_mode TEXT NOT NULL DEFAULT 'cash',
        note TEXT,
        recorded_by INTEGER NOT NULL REFERENCES members(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
  }
}

module.exports = { initSchema };
