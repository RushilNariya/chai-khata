const db = require('./index');
const { runMigrations } = require('./migrations');

/**
 * Initialize base schema and run idempotent versioned migrations
 * for both SQLite (local dev/tests) and PostgreSQL (production Neon).
 */
async function initSchema() {
  // Fast path on warm/existing production DBs: if latest migration is already applied, skip full DDL
  try {
    const latest = await db.get(
      "SELECT id FROM schema_migrations WHERE id = '010_order_amount_edit_allow_zero'"
    );
    if (latest) return;
  } catch {
    // schema_migrations does not exist yet — proceed with full initialization
  }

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

      CREATE TABLE IF NOT EXISTS families (
        id SERIAL PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        sync_version INTEGER NOT NULL DEFAULT 1,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS family_members (
        id SERIAL PRIMARY KEY,
        family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE,
        member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
        role VARCHAR(20) NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (family_id, member_id)
      );

      CREATE TABLE IF NOT EXISTS daily_orders (
        id SERIAL PRIMARY KEY,
        family_id INTEGER NOT NULL DEFAULT 1,
        member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
        order_date TEXT NOT NULL,
        tea_price INTEGER NOT NULL CHECK (tea_price IN (0, 10, 15, 20)),
        gathiya_qty INTEGER NOT NULL DEFAULT 0 CHECK (gathiya_qty BETWEEN 0 AND 3),
        wafers_qty INTEGER NOT NULL DEFAULT 0 CHECK (wafers_qty BETWEEN 0 AND 3),
        total_amount INTEGER NOT NULL CHECK (total_amount >= 0),
        original_amount INTEGER,
        status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
        reviewed_by INTEGER REFERENCES members(id),
        reviewed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS expenses (
        id SERIAL PRIMARY KEY,
        family_id INTEGER NOT NULL DEFAULT 1,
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
        family_id INTEGER NOT NULL DEFAULT 1,
        payment_date TEXT NOT NULL,
        amount INTEGER NOT NULL CHECK (amount > 0),
        payment_mode VARCHAR(50) NOT NULL DEFAULT 'cash',
        note TEXT,
        recorded_by INTEGER NOT NULL REFERENCES members(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS shopkeeper_settings (
        id INTEGER PRIMARY KEY,
        family_id INTEGER NOT NULL DEFAULT 1,
        opening_balance INTEGER NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS daily_accounts (
        account_date TEXT PRIMARY KEY,
        family_id INTEGER NOT NULL DEFAULT 1,
        status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
        closed_by INTEGER REFERENCES members(id),
        closed_at TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS idempotency_keys (
        id SERIAL PRIMARY KEY,
        family_id INTEGER NOT NULL,
        member_id INTEGER NOT NULL,
        idempotency_key VARCHAR(128) NOT NULL,
        endpoint VARCHAR(100) NOT NULL,
        response_status INTEGER NOT NULL,
        response_body TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (family_id, member_id, endpoint, idempotency_key)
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
        opening_balance INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS families (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        sync_version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS family_members (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE,
        member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
        role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (family_id, member_id)
      );

      CREATE TABLE IF NOT EXISTS daily_orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        family_id INTEGER NOT NULL DEFAULT 1,
        member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
        order_date TEXT NOT NULL,
        tea_price INTEGER NOT NULL CHECK (tea_price IN (0, 10, 15, 20)),
        gathiya_qty INTEGER NOT NULL DEFAULT 0 CHECK (gathiya_qty BETWEEN 0 AND 3),
        wafers_qty INTEGER NOT NULL DEFAULT 0 CHECK (wafers_qty BETWEEN 0 AND 3),
        total_amount INTEGER NOT NULL CHECK (total_amount >= 0),
        original_amount INTEGER,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
        reviewed_by INTEGER REFERENCES members(id),
        reviewed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        family_id INTEGER NOT NULL DEFAULT 1,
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
        family_id INTEGER NOT NULL DEFAULT 1,
        payment_date TEXT NOT NULL,
        amount INTEGER NOT NULL CHECK (amount > 0),
        payment_mode TEXT NOT NULL DEFAULT 'cash',
        note TEXT,
        recorded_by INTEGER NOT NULL REFERENCES members(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS shopkeeper_settings (
        id INTEGER PRIMARY KEY,
        family_id INTEGER NOT NULL DEFAULT 1,
        opening_balance INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS daily_accounts (
        account_date TEXT PRIMARY KEY,
        family_id INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
        closed_by INTEGER REFERENCES members(id),
        closed_at TEXT
      );

      CREATE TABLE IF NOT EXISTS idempotency_keys (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        family_id INTEGER NOT NULL,
        member_id INTEGER NOT NULL,
        idempotency_key TEXT NOT NULL,
        endpoint TEXT NOT NULL,
        response_status INTEGER NOT NULL,
        response_body TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (family_id, member_id, endpoint, idempotency_key)
      );
    `);
  }

  await runMigrations();
}

module.exports = { initSchema };
