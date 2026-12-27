const express = require('express');
const db = require('../db');
const { authenticateJWT } = require('../middleware/auth');

const router = express.Router();

router.use(authenticateJWT);

/**
 * GET /api/sync/version
 * Lightweight incremental sync check for web & Android clients.
 * Returns only the family's current sync_version and updated_at timestamp.
 */
router.get('/version', async (req, res, next) => {
  try {
    const family = await db.get(
      'SELECT id, name, sync_version, updated_at FROM families WHERE id = ?',
      [req.user.familyId]
    );
    res.json({
      familyId: req.user.familyId,
      syncVersion: Number(family?.sync_version || 1),
      updatedAt: family?.updated_at || null,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
