# Chai Khata — Database Migration & Rollback Guide

## 1. Architecture
- **Production (Netlify):** Neon PostgreSQL (`DATABASE_URL` required; temporary `/tmp` SQLite fallback is disabled in production).
- **Local Development & Testing:** SQLite (`node:sqlite` at `backend/data/chai_khata.db`) or local PostgreSQL.
- **Migration Tracking:** `schema_migrations` table records applied migrations (`001_epic6_multi_orders_and_opening_balance`, `002_family_scoping_and_sync_indexes`).

## 2. Migrating Local SQLite Data to Neon PostgreSQL
1. Provision a free Neon database at https://console.neon.tech and copy its **pooled** `DATABASE_URL` (`-pooler`).
2. Initialize the schema on Neon by starting the backend once against `DATABASE_URL`, or deploying to Netlify with `DATABASE_URL` set.
3. Run the non-destructive migration & verification script:
   ```powershell
   $env:SQLITE_PATH="./backend/data/chai_khata.db"
   $env:DATABASE_URL="postgresql://user:pass@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require"
   node backend/src/db/migrateSqliteToPostgres.js
   ```
   The script aborts safely if the target PostgreSQL database already contains member rows, preserves all IDs, PIN hashes, timestamps, and opening balances, advances `SERIAL` sequences, and verifies expense & payment totals inside a single transaction.

## 3. Backup & Rollback Procedure
- **SQLite Backup:** `backend/data/backups/chai_khata_pre_epic6.db`
- **Excel Backup:** `GET /api/backup/export` (Admin-only) downloads a multi-sheet `.xlsx` archive; `POST /api/backup/restore` restores orders, expenses, and payments transactionally.
- **Encrypted JSON Backup:** `GET /api/backup/export-encrypted` (when `BACKUP_ENCRYPTION_KEY` is set) exports an AES-256-GCM encrypted snapshot; `POST /api/backup/restore-encrypted` restores and verifies totals.
- **Rollback:** If a migration issue occurs on Neon, use Neon's free point-in-time branch/restore or restore from the latest `.xlsx` / encrypted JSON backup.
