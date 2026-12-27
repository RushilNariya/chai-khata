const db = require('../db');

/**
 * Atomically increment a family's sync_version and updated_at timestamp
 * so connected web and Android clients detect changes via /api/sync/version.
 */
async function bumpFamilySyncVersion(executor, familyId) {
  const runner = executor || db;
  const nowExpr = runner.type === 'postgres' ? 'NOW()' : "datetime('now')";
  await runner.run(
    `UPDATE families SET sync_version = sync_version + 1, updated_at = ${nowExpr} WHERE id = ?`,
    [familyId]
  );
}

module.exports = { bumpFamilySyncVersion };
