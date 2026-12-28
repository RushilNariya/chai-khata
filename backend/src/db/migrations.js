const db = require('./index');

const MIGRATIONS = [
  {
    id: '001_epic6_multi_orders_and_opening_balance',
    up: async () => {
      if (db.type === 'postgres') {
        await db.exec(`
          ALTER TABLE members ADD COLUMN IF NOT EXISTS opening_balance INTEGER NOT NULL DEFAULT 0;
          ALTER TABLE daily_orders DROP CONSTRAINT IF EXISTS daily_orders_member_id_order_date_key;
          INSERT INTO shopkeeper_settings (id, opening_balance) VALUES (1, 0) ON CONFLICT (id) DO NOTHING;
        `);
      } else {
        const memberCols = await db.query('PRAGMA table_info(members)');
        if (!memberCols.some((c) => c.name === 'opening_balance')) {
          await db.exec('ALTER TABLE members ADD COLUMN opening_balance INTEGER NOT NULL DEFAULT 0;');
        }
        const tableRow = await db.get(
          "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'daily_orders'"
        );
        if (tableRow && /UNIQUE\s*\(\s*member_id\s*,\s*order_date\s*\)/i.test(tableRow.sql)) {
          await db.exec(`
            PRAGMA foreign_keys = OFF;
            BEGIN TRANSACTION;
            CREATE TABLE daily_orders_new (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              family_id INTEGER NOT NULL DEFAULT 1,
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
        await db.exec('INSERT OR IGNORE INTO shopkeeper_settings (id, opening_balance) VALUES (1, 0);');
      }
    },
  },
  {
    id: '002_family_scoping_and_sync_indexes',
    up: async () => {
      if (db.type === 'postgres') {
        await db.exec(`
          ALTER TABLE daily_orders ADD COLUMN IF NOT EXISTS family_id INTEGER NOT NULL DEFAULT 1;
          ALTER TABLE expenses ADD COLUMN IF NOT EXISTS family_id INTEGER NOT NULL DEFAULT 1;
          ALTER TABLE shopkeeper_payments ADD COLUMN IF NOT EXISTS family_id INTEGER NOT NULL DEFAULT 1;
          ALTER TABLE shopkeeper_settings ADD COLUMN IF NOT EXISTS family_id INTEGER NOT NULL DEFAULT 1;
          ALTER TABLE daily_accounts ADD COLUMN IF NOT EXISTS family_id INTEGER NOT NULL DEFAULT 1;
        `);
      } else {
        const ensureFamilyCol = async (table) => {
          const cols = await db.query(`PRAGMA table_info(${table})`);
          if (!cols.some((c) => c.name === 'family_id')) {
            await db.exec(`ALTER TABLE ${table} ADD COLUMN family_id INTEGER NOT NULL DEFAULT 1;`);
          }
        };
        await ensureFamilyCol('daily_orders');
        await ensureFamilyCol('expenses');
        await ensureFamilyCol('shopkeeper_payments');
        await ensureFamilyCol('shopkeeper_settings');
        await ensureFamilyCol('daily_accounts');
      }

      await db.exec(`
        CREATE INDEX IF NOT EXISTS idx_daily_orders_date_status ON daily_orders (family_id, order_date, status);
        CREATE INDEX IF NOT EXISTS idx_daily_orders_member_date ON daily_orders (family_id, member_id, order_date);
        CREATE INDEX IF NOT EXISTS idx_expenses_member_date ON expenses (family_id, member_id, expense_date);
        CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses (family_id, expense_date);
        CREATE INDEX IF NOT EXISTS idx_payments_date ON shopkeeper_payments (family_id, payment_date);
        CREATE INDEX IF NOT EXISTS idx_family_members_member ON family_members (member_id);
      `);
    },
  },
  {
    id: '003_member_settle_and_upi_id',
    up: async () => {
      if (db.type === 'postgres') {
        await db.exec(`
          ALTER TABLE families ADD COLUMN IF NOT EXISTS admin_upi_id TEXT;
        `);
      } else {
        const cols = await db.query('PRAGMA table_info(families)');
        if (!cols.some((c) => c.name === 'admin_upi_id')) {
          await db.exec('ALTER TABLE families ADD COLUMN admin_upi_id TEXT;');
        }
      }
    },
  },
  {
    id: '004_member_settlement_claims',
    up: async () => {
      if (db.type === 'postgres') {
        await db.exec(`
          CREATE TABLE IF NOT EXISTS settlement_claims (
            id SERIAL PRIMARY KEY,
            family_id INTEGER NOT NULL DEFAULT 1,
            member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
            amount INTEGER NOT NULL CHECK (amount > 0),
            upi_ref TEXT,
            status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
            reviewed_by INTEGER REFERENCES members(id),
            reviewed_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_settlement_claims_family_status ON settlement_claims (family_id, status);
        `);
      } else {
        await db.exec(`
          CREATE TABLE IF NOT EXISTS settlement_claims (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            family_id INTEGER NOT NULL DEFAULT 1,
            member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
            amount INTEGER NOT NULL CHECK (amount > 0),
            upi_ref TEXT,
            status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
            reviewed_by INTEGER REFERENCES members(id),
            reviewed_at TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
          CREATE INDEX IF NOT EXISTS idx_settlement_claims_family_status ON settlement_claims (family_id, status);
        `);
      }
    },
  },
  {
    id: '005_pin_reset_requests',
    up: async () => {
      if (db.type === 'postgres') {
        await db.exec(`
          CREATE TABLE IF NOT EXISTS pin_reset_requests (
            id SERIAL PRIMARY KEY,
            family_id INTEGER NOT NULL DEFAULT 1,
            member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
            status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'completed')),
            reviewed_by INTEGER REFERENCES members(id),
            reviewed_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_pin_reset_family_status ON pin_reset_requests (family_id, status);
        `);
      } else {
        await db.exec(`
          CREATE TABLE IF NOT EXISTS pin_reset_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            family_id INTEGER NOT NULL DEFAULT 1,
            member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
            status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'completed')),
            reviewed_by INTEGER REFERENCES members(id),
            reviewed_at TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
          CREATE INDEX IF NOT EXISTS idx_pin_reset_family_status ON pin_reset_requests (family_id, status);
        `);
      }
    },
  },
  {
    id: '006_shopkeeper_payment_edited_at',
    up: async () => {
      if (db.type === 'postgres') {
        await db.exec(`
          ALTER TABLE shopkeeper_payments ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
        `);
      } else {
        const cols = await db.query('PRAGMA table_info(shopkeeper_payments)');
        if (!cols.some((c) => c.name === 'updated_at')) {
          await db.exec('ALTER TABLE shopkeeper_payments ADD COLUMN updated_at TEXT;');
        }
      }
    },
  },
  {
    id: '007_fcm_device_tokens',
    async up() {
      if (db.type === 'postgres') {
        await db.exec(`
          CREATE TABLE IF NOT EXISTS fcm_device_tokens (
            id SERIAL PRIMARY KEY,
            member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
            family_id INTEGER NOT NULL DEFAULT 1,
            token TEXT NOT NULL UNIQUE,
            platform VARCHAR(20) NOT NULL DEFAULT 'android',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_fcm_tokens_member ON fcm_device_tokens(member_id);
          CREATE INDEX IF NOT EXISTS idx_fcm_tokens_family ON fcm_device_tokens(family_id);
        `);
      } else {
        await db.exec(`
          CREATE TABLE IF NOT EXISTS fcm_device_tokens (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
            family_id INTEGER NOT NULL DEFAULT 1,
            token TEXT NOT NULL UNIQUE,
            platform TEXT NOT NULL DEFAULT 'android',
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
          CREATE INDEX IF NOT EXISTS idx_fcm_tokens_member ON fcm_device_tokens(member_id);
          CREATE INDEX IF NOT EXISTS idx_fcm_tokens_family ON fcm_device_tokens(family_id);
        `);
      }
    },
  },
  {
    id: '008_order_adjustment_proposals',
    async up() {
      if (db.type === 'postgres') {
        await db.exec(`
          CREATE TABLE IF NOT EXISTS order_adjustment_proposals (
            id SERIAL PRIMARY KEY,
            family_id INTEGER NOT NULL DEFAULT 1,
            order_id INTEGER NOT NULL REFERENCES daily_orders(id) ON DELETE CASCADE,
            member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
            proposed_by INTEGER NOT NULL REFERENCES members(id),
            version INTEGER NOT NULL DEFAULT 1,
            orig_tea_price INTEGER NOT NULL,
            orig_gathiya_qty INTEGER NOT NULL,
            orig_wafers_qty INTEGER NOT NULL,
            orig_total_amount INTEGER NOT NULL,
            prop_tea_price INTEGER NOT NULL CHECK (prop_tea_price IN (0, 10, 15, 20)),
            prop_gathiya_qty INTEGER NOT NULL CHECK (prop_gathiya_qty BETWEEN 0 AND 3),
            prop_wafers_qty INTEGER NOT NULL CHECK (prop_wafers_qty BETWEEN 0 AND 3),
            prop_total_amount INTEGER NOT NULL CHECK (prop_total_amount > 0),
            explanation TEXT NOT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled', 'replaced')),
            responded_by INTEGER REFERENCES members(id),
            responded_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_adj_order_status ON order_adjustment_proposals(order_id, status);
          CREATE INDEX IF NOT EXISTS idx_adj_member_status ON order_adjustment_proposals(member_id, status);
          CREATE INDEX IF NOT EXISTS idx_adj_family_status ON order_adjustment_proposals(family_id, status);
        `);
      } else {
        await db.exec(`
          CREATE TABLE IF NOT EXISTS order_adjustment_proposals (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            family_id INTEGER NOT NULL DEFAULT 1,
            order_id INTEGER NOT NULL REFERENCES daily_orders(id) ON DELETE CASCADE,
            member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
            proposed_by INTEGER NOT NULL REFERENCES members(id),
            version INTEGER NOT NULL DEFAULT 1,
            orig_tea_price INTEGER NOT NULL,
            orig_gathiya_qty INTEGER NOT NULL,
            orig_wafers_qty INTEGER NOT NULL,
            orig_total_amount INTEGER NOT NULL,
            prop_tea_price INTEGER NOT NULL CHECK (prop_tea_price IN (0, 10, 15, 20)),
            prop_gathiya_qty INTEGER NOT NULL CHECK (prop_gathiya_qty BETWEEN 0 AND 3),
            prop_wafers_qty INTEGER NOT NULL CHECK (prop_wafers_qty BETWEEN 0 AND 3),
            prop_total_amount INTEGER NOT NULL CHECK (prop_total_amount > 0),
            explanation TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled', 'replaced')),
            responded_by INTEGER REFERENCES members(id),
            responded_at TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
          CREATE INDEX IF NOT EXISTS idx_adj_order_status ON order_adjustment_proposals(order_id, status);
          CREATE INDEX IF NOT EXISTS idx_adj_member_status ON order_adjustment_proposals(member_id, status);
          CREATE INDEX IF NOT EXISTS idx_adj_family_status ON order_adjustment_proposals(family_id, status);
        `);
      }
    },
  },
  {
    id: '009_notification_events',
    async up() {
      if (db.type === 'postgres') {
        await db.exec(`
          CREATE TABLE IF NOT EXISTS notification_events (
            id SERIAL PRIMARY KEY,
            event_id VARCHAR(120) NOT NULL UNIQUE,
            family_id INTEGER NOT NULL DEFAULT 1,
            actor_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
            recipient_id INTEGER REFERENCES members(id) ON DELETE CASCADE,
            recipient_role VARCHAR(20) NOT NULL DEFAULT 'member',
            event_type VARCHAR(60) NOT NULL,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            sent_count INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_notif_events_recipient ON notification_events(recipient_id, id DESC);
          CREATE INDEX IF NOT EXISTS idx_notif_events_family ON notification_events(family_id, id DESC);
        `);
      } else {
        await db.exec(`
          CREATE TABLE IF NOT EXISTS notification_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_id TEXT NOT NULL UNIQUE,
            family_id INTEGER NOT NULL DEFAULT 1,
            actor_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
            recipient_id INTEGER REFERENCES members(id) ON DELETE CASCADE,
            recipient_role TEXT NOT NULL DEFAULT 'member',
            event_type TEXT NOT NULL,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            sent_count INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
          CREATE INDEX IF NOT EXISTS idx_notif_events_recipient ON notification_events(recipient_id, id DESC);
          CREATE INDEX IF NOT EXISTS idx_notif_events_family ON notification_events(family_id, id DESC);
        `);
      }
    },
  },
  {
    id: '010_order_amount_edit_allow_zero',
    async up() {
      if (db.type === 'postgres') {
        await db.exec(`
          ALTER TABLE daily_orders ADD COLUMN IF NOT EXISTS original_amount INTEGER;
          ALTER TABLE daily_orders DROP CONSTRAINT IF EXISTS daily_orders_total_amount_check;
          ALTER TABLE daily_orders ADD CONSTRAINT daily_orders_total_amount_check CHECK (total_amount >= 0);
          ALTER TABLE order_adjustment_proposals DROP CONSTRAINT IF EXISTS order_adjustment_proposals_prop_total_amount_check;
          ALTER TABLE order_adjustment_proposals ADD CONSTRAINT order_adjustment_proposals_prop_total_amount_check CHECK (prop_total_amount >= 0);
        `);
      } else {
        const ordCols = await db.query('PRAGMA table_info(daily_orders)');
        if (!ordCols.some((c) => c.name === 'original_amount')) {
          await db.exec('ALTER TABLE daily_orders ADD COLUMN original_amount INTEGER;');
        }
        // Recreate order_adjustment_proposals in SQLite to allow prop_total_amount >= 0
        await db.exec(`
          PRAGMA foreign_keys = OFF;
          CREATE TABLE IF NOT EXISTS order_adjustment_proposals_v2 (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            family_id INTEGER NOT NULL DEFAULT 1,
            order_id INTEGER NOT NULL REFERENCES daily_orders(id) ON DELETE CASCADE,
            member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
            proposed_by INTEGER NOT NULL REFERENCES members(id),
            version INTEGER NOT NULL DEFAULT 1,
            orig_tea_price INTEGER NOT NULL,
            orig_gathiya_qty INTEGER NOT NULL,
            orig_wafers_qty INTEGER NOT NULL,
            orig_total_amount INTEGER NOT NULL,
            prop_tea_price INTEGER NOT NULL CHECK (prop_tea_price IN (0, 10, 15, 20)),
            prop_gathiya_qty INTEGER NOT NULL CHECK (prop_gathiya_qty BETWEEN 0 AND 3),
            prop_wafers_qty INTEGER NOT NULL CHECK (prop_wafers_qty BETWEEN 0 AND 3),
            prop_total_amount INTEGER NOT NULL CHECK (prop_total_amount >= 0),
            explanation TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled', 'replaced')),
            responded_by INTEGER REFERENCES members(id),
            responded_at TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
          INSERT INTO order_adjustment_proposals_v2
            (id, family_id, order_id, member_id, proposed_by, version, orig_tea_price, orig_gathiya_qty, orig_wafers_qty, orig_total_amount, prop_tea_price, prop_gathiya_qty, prop_wafers_qty, prop_total_amount, explanation, status, responded_by, responded_at, created_at, updated_at)
            SELECT id, family_id, order_id, member_id, proposed_by, version, orig_tea_price, orig_gathiya_qty, orig_wafers_qty, orig_total_amount, prop_tea_price, prop_gathiya_qty, prop_wafers_qty, prop_total_amount, explanation, status, responded_by, responded_at, created_at, updated_at
            FROM order_adjustment_proposals;
          DROP TABLE order_adjustment_proposals;
          ALTER TABLE order_adjustment_proposals_v2 RENAME TO order_adjustment_proposals;
          CREATE INDEX IF NOT EXISTS idx_adj_order_status ON order_adjustment_proposals(order_id, status);
          CREATE INDEX IF NOT EXISTS idx_adj_member_status ON order_adjustment_proposals(member_id, status);
          CREATE INDEX IF NOT EXISTS idx_adj_family_status ON order_adjustment_proposals(family_id, status);
          PRAGMA foreign_keys = ON;
        `);
      }
    },
  },
];

async function runMigrations() {
  if (db.type === 'postgres') {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id VARCHAR(120) PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  } else {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
  }

  const appliedRows = await db.query('SELECT id FROM schema_migrations');
  const applied = new Set(appliedRows.map((r) => r.id));

  for (const m of MIGRATIONS) {
    if (applied.has(m.id)) continue;
    await m.up();
    if (db.type === 'postgres') {
      await db.run(
        'INSERT INTO schema_migrations (id) VALUES (?) ON CONFLICT (id) DO NOTHING',
        [m.id]
      );
    } else {
      await db.run('INSERT OR IGNORE INTO schema_migrations (id) VALUES (?)', [m.id]);
    }
  }
}

module.exports = { runMigrations, MIGRATIONS };
