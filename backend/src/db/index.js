const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const env = require('../config/env');

/**
 * Convert `?` placeholders to PostgreSQL `$1, $2, ...` placeholders.
 * Ignores `?` inside single-quoted string literals.
 */
function toPostgresPlaceholders(sql) {
  let index = 0;
  let inString = false;
  let result = '';

  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'" && sql[i - 1] !== '\\') {
      inString = !inString;
      result += ch;
    } else if (ch === '?' && !inString) {
      index += 1;
      result += `$${index}`;
    } else {
      result += ch;
    }
  }
  return result;
}

class DatabaseAdapter {
  constructor() {
    this.type = env.dbType;
    this.sqlite = null;
    this.pgPool = null;
    this.initPromise = null;
  }

  async init() {
    if (this.pgPool || this.sqlite) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      env.validateProductionConfig();
      this.type = env.dbType;

      if (this.type === 'postgres') {
        if (!env.databaseUrl) {
          throw new Error('DATABASE_URL is required when DB_TYPE=postgres');
        }
        const useSsl =
          env.nodeEnv === 'production' ||
          /sslmode=require|neon\.tech|supabase\.co|render\.com/i.test(env.databaseUrl);
        this.pgPool = new Pool({
          connectionString: env.databaseUrl,
          max: env.isServerless ? 3 : 10,
          idleTimeoutMillis: 15000,
          connectionTimeoutMillis: 10000,
          ssl: useSsl ? { rejectUnauthorized: false } : false,
        });
        this.pgPool.on('error', (err) => {
          console.error('[PostgreSQL Pool Error]', err.message);
        });
        await this.pgPool.query('SELECT 1');
      } else {
        const sqliteMod =
          typeof process.getBuiltinModule === 'function'
            ? process.getBuiltinModule('node:sqlite')
            : null;
        const { DatabaseSync } = sqliteMod || eval("require('node:sqlite')");
        if (env.sqlitePath !== ':memory:') {
          const dir = path.dirname(path.resolve(env.sqlitePath));
          fs.mkdirSync(dir, { recursive: true });
        }
        this.sqlite = new DatabaseSync(env.sqlitePath);
        this.sqlite.exec('PRAGMA foreign_keys = ON;');
        if (env.sqlitePath !== ':memory:') {
          this.sqlite.exec('PRAGMA journal_mode = WAL;');
        }
      }
    })();

    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  async exec(sql) {
    if (this.type === 'postgres') {
      await this.pgPool.query(sql);
    } else {
      this.sqlite.exec(sql);
    }
  }

  async query(sql, params = []) {
    if (this.type === 'postgres') {
      const res = await this.pgPool.query(toPostgresPlaceholders(sql), params);
      return res.rows;
    }
    const rows = this.sqlite.prepare(sql).all(...params);
    return rows.map((r) => ({ ...r }));
  }

  async get(sql, params = []) {
    if (this.type === 'postgres') {
      const res = await this.pgPool.query(toPostgresPlaceholders(sql), params);
      return res.rows[0] || null;
    }
    const row = this.sqlite.prepare(sql).get(...params);
    return row ? { ...row } : null;
  }

  async run(sql, params = []) {
    if (this.type === 'postgres') {
      let pgSql = toPostgresPlaceholders(sql);
      const isInsert = /^\s*insert\s+/i.test(pgSql);
      if (isInsert && !/\breturning\b/i.test(pgSql)) {
        pgSql = `${pgSql.replace(/;\s*$/, '')} RETURNING id`;
      }
      const res = await this.pgPool.query(pgSql, params);
      return {
        changes: res.rowCount || 0,
        lastInsertRowid: res.rows?.[0]?.id ?? null,
      };
    }
    const info = this.sqlite.prepare(sql).run(...params);
    return {
      changes: Number(info.changes),
      lastInsertRowid: info.lastInsertRowid !== undefined ? Number(info.lastInsertRowid) : null,
    };
  }

  async transaction(fn) {
    if (this.type === 'postgres') {
      const client = await this.pgPool.connect();
      const txAdapter = {
        type: 'postgres',
        query: async (sql, params = []) => {
          const res = await client.query(toPostgresPlaceholders(sql), params);
          return res.rows;
        },
        get: async (sql, params = []) => {
          const res = await client.query(toPostgresPlaceholders(sql), params);
          return res.rows[0] || null;
        },
        run: async (sql, params = []) => {
          let pgSql = toPostgresPlaceholders(sql);
          const isInsert = /^\s*insert\s+/i.test(pgSql);
          if (isInsert && !/\breturning\b/i.test(pgSql)) {
            pgSql = `${pgSql.replace(/;\s*$/, '')} RETURNING id`;
          }
          const res = await client.query(pgSql, params);
          return {
            changes: res.rowCount || 0,
            lastInsertRowid: res.rows?.[0]?.id ?? null,
          };
        },
      };

      try {
        await client.query('BEGIN');
        const result = await fn(txAdapter);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }

    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const result = await fn(this);
      this.sqlite.exec('COMMIT');
      return result;
    } catch (err) {
      this.sqlite.exec('ROLLBACK');
      throw err;
    }
  }

  async healthCheck() {
    const row = await this.get('SELECT 1 AS ok');
    return Boolean(row && row.ok === 1);
  }

  async close() {
    if (this.pgPool) {
      await this.pgPool.end();
      this.pgPool = null;
    }
    if (this.sqlite) {
      this.sqlite.close();
      this.sqlite = null;
    }
  }
}

const db = new DatabaseAdapter();

module.exports = db;
