# Changelog

## [2.0.0] - 2026-12-27 — Production Architecture Optimization & Cloud Migration
### Added
- Production configuration validator (`validateProductionConfig`) failing fast when `DATABASE_URL` or strong `JWT_SECRET` is missing in production/serverless.
- Versioned `schema_migrations` runner (`backend/src/db/migrations.js`).
- Family-level isolation (`families`, `family_members`, and `family_id` scoping across orders, expenses, payments, settings, and daily accounts).
- Non-destructive `SQLite -> PostgreSQL` migration utility (`backend/src/db/migrateSqliteToPostgres.js`) with count & total verification.
- In-memory login rate limiting (`POST /api/auth/login`) and idempotency key deduplication (`idempotency_keys` on order & payment creation).
- Lightweight incremental sync endpoint (`GET /api/sync/version`) using `families.sync_version` & `updated_at`.
- AES-256-GCM encrypted JSON backup export & restore (`GET /api/backup/export-encrypted`, `POST /api/backup/restore-encrypted`).
- Frontend `React.lazy` + `Suspense` route code-splitting and `useMemo` optimizations.
- `MIGRATION.md` and `CHANGELOG.md`.

### Notes
- Evaluated Express 4 (`4.21.2`) vs Express 5: retained Express 4.21.2 because `serverless-http@4.0.0` officially targets Express 4 and all middleware (`helmet@8`, `multer@2.5`, `cors`) pass 100% of tests without breaking changes.
