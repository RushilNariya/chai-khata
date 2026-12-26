const db = require('./index');

/**
 * Initialize and migrate database schema for both SQLite and PostgreSQL.
 * Epic 6:
 * - Multiple orders per member per day (removes UNIQUE(member_id, order_date))
 * - Explicit opening_balance on members & shopkeeper_settings
 * - daily_accounts table for "CLOSE TODAY'S ACCOUNT"
 * - Performance indexes for order_date, member_id, status, expense_date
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
        opening_balance INTEGER NOT NULL DEFAULT 0,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE members ADD COLUMN IF NOT EXISTS opening_balance INTEGER NOT NULL DEFAULT 0;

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
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE daily_orders DROP CONSTRAINT IF EXISTS daily_orders_member_id_order_date_key;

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

      CREATE TABLE IF NOT EXISTS shopkeeper_settings (
        id INTEGER PRIMARY KEY,
        opening_balance INTEGER NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      INSERT INTO shopkeeper_settings (id, opening_balance) VALUES (1, 0) ON CONFLICT (id) DO NOTHING;

      CREATE TABLE IF NOT EXISTS daily_accounts (
        account_date TEXT PRIMARY KEY,
        status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
        closed_by INTEGER REFERENCES members(id),
        closed_at TIMESTAMPTZ
      );

      CREATE INDEX IF NOT EXISTS idx_daily_orders_date_status ON daily_orders (order_date, status);
      CREATE INDEX IF NOT EXISTS idx_daily_orders_member_date ON daily_orders (member_id, order_date);
      CREATE INDEX IF NOT EXISTS idx_expenses_member_date ON expenses (member_id, expense_date);
      CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses (expense_date);
      CREATE INDEX IF NOT EXISTS idx_payments_date ON shopkeeper_payments (payment_date);
    `);
  } else {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS members (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
        pin_hash TEXT NOT NULL,
        opening_balance INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    const memberCols = await db.query('PRAGMA table_info(members)');
    if (!memberCols.some((c) => c.name === 'opening_balance')) {
      await db.exec('ALTER TABLE members ADD COLUMN opening_balance INTEGER NOT NULL DEFAULT 0;');
    }

    await db.exec(`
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
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    // Migrate existing SQLite daily_orders table if it still has UNIQUE(member_id, order_date)
    const tableRow = await db.get(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'daily_orders'"
    );
    if (tableRow && /UNIQUE\s*\(\s*member_id\s*,\s*order_date\s*\)/i.test(tableRow.sql)) {
      await db.exec(`
        PRAGMA foreign_keys = OFF;
        BEGIN TRANSACTION;
        CREATE TABLE daily_orders_new (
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
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO daily_orders_new (id, member_id, order_date, tea_price, gathiya_qty, wafers_qty, total_amount, status, reviewed_by, reviewed_at, created_at, updated_at)
        SELECT id, member_id, order_date, tea_price, gathiya_qty, wafers_qty, total_amount, status, reviewed_by, reviewed_at, created_at, updated_at FROM daily_orders;
        DROP TABLE daily_orders;
        ALTER TABLE daily_orders_new RENAME TO daily_orders;
        COMMIT;
        PRAGMA foreign_keys = ON;
      `);
    }

    await db.exec(`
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

      CREATE TABLE IF NOT EXISTS shopkeeper_settings (
        id INTEGER PRIMARY KEY,
        opening_balance INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      INSERT OR IGNORE INTO shopkeeper_settings (id, opening_balance) VALUES (1, 0);

      CREATE TABLE IF NOT EXISTS daily_accounts (
        account_date TEXT PRIMARY KEY,
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
        closed_by INTEGER REFERENCES members(id),
        closed_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_daily_orders_date_status ON daily_orders (order_date, status);
      CREATE INDEX IF NOT EXISTS idx_daily_orders_member_date ON daily_orders (member_id, order_date);
      CREATE INDEX IF NOT EXISTS idx_expenses_member_date ON expenses (member_id, expense_date);
      CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses (expense_date);
      CREATE INDEX IF NOT EXISTS idx_payments_date ON shopkeeper_payments (payment_date);
    `);
  }
}

module.exports = { initSchema };
