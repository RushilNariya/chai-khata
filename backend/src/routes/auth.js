const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const env = require('../config/env');
const { authenticateJWT } = require('../middleware/auth');

const router = express.Router();

const PIN_REGEX = /^\d{4,6}$/;

function sanitizeMember(member) {
  return {
    id: member.id,
    username: member.username,
    name: member.name,
    role: member.role,
    created_at: member.created_at,
    updated_at: member.updated_at,
  };
}

/**
 * GET /api/auth/members
 * Public list of active member identities for the login selector (no secrets).
 */
router.get('/members', async (_req, res, next) => {
  try {
    const activeVal = db.type === 'postgres' ? true : 1;
    const members = await db.query(
      'SELECT id, username, name, role FROM members WHERE is_active = ? ORDER BY id ASC',
      [activeVal]
    );
    res.json({ members });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/auth/login
 * Authenticate a member with username (or memberId) and 4-6 digit PIN.
 */
router.post('/login', async (req, res, next) => {
  try {
    const { username, memberId, pin } = req.body || {};

    if (!pin || typeof pin !== 'string' || !PIN_REGEX.test(pin)) {
      return res.status(400).json({ error: 'PIN must be 4 to 6 digits' });
    }

    let member = null;
    if (memberId !== undefined && memberId !== null && memberId !== '') {
      member = await db.get('SELECT * FROM members WHERE id = ?', [Number(memberId)]);
    } else if (username && typeof username === 'string') {
      member = await db.get('SELECT * FROM members WHERE username = ?', [
        username.trim().toLowerCase(),
      ]);
    } else {
      return res.status(400).json({ error: 'Username or memberId is required' });
    }

    if (!member || !member.is_active) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const pinMatch = await bcrypt.compare(pin, member.pin_hash);
    if (!pinMatch) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = jwt.sign(
      { id: member.id, username: member.username, role: member.role },
      env.jwtSecret,
      { expiresIn: env.jwtExpiresIn }
    );

    return res.json({
      token,
      member: sanitizeMember(member),
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/auth/me
 * Return the currently authenticated member's profile.
 */
router.get('/me', authenticateJWT, (req, res) => {
  res.json({ member: req.user });
});

/**
 * PUT /api/auth/profile
 * Update the currently authenticated member's display name.
 */
router.put('/profile', authenticateJWT, async (req, res, next) => {
  try {
    const { name } = req.body || {};
    if (!name || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ error: 'Display name is required' });
    }
    const cleanName = name.trim();
    if (cleanName.length > 100) {
      return res.status(400).json({ error: 'Display name must be 100 characters or fewer' });
    }

    const nowExpr = db.type === 'postgres' ? 'NOW()' : "datetime('now')";
    await db.run(
      `UPDATE members SET name = ?, updated_at = ${nowExpr} WHERE id = ?`,
      [cleanName, req.user.id]
    );

    const updated = await db.get(
      'SELECT id, username, name, role, created_at, updated_at FROM members WHERE id = ?',
      [req.user.id]
    );

    return res.json({
      message: 'Profile updated successfully',
      member: updated,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * PUT /api/auth/change-pin
 * Change the currently authenticated member's PIN.
 */
router.put('/change-pin', authenticateJWT, async (req, res, next) => {
  try {
    const { currentPin, newPin } = req.body || {};

    if (!currentPin || typeof currentPin !== 'string' || !PIN_REGEX.test(currentPin)) {
      return res.status(400).json({ error: 'Current PIN must be 4 to 6 digits' });
    }
    if (!newPin || typeof newPin !== 'string' || !PIN_REGEX.test(newPin)) {
      return res.status(400).json({ error: 'New PIN must be 4 to 6 digits' });
    }
    if (currentPin === newPin) {
      return res.status(400).json({ error: 'New PIN must be different from current PIN' });
    }

    const member = await db.get('SELECT id, pin_hash FROM members WHERE id = ?', [
      req.user.id,
    ]);
    if (!member) {
      return res.status(404).json({ error: 'Member not found' });
    }

    const validCurrent = await bcrypt.compare(currentPin, member.pin_hash);
    if (!validCurrent) {
      return res.status(401).json({ error: 'Current PIN is incorrect' });
    }

    const newPinHash = await bcrypt.hash(newPin, 10);
    const nowExpr = db.type === 'postgres' ? 'NOW()' : "datetime('now')";
    await db.run(
      `UPDATE members SET pin_hash = ?, updated_at = ${nowExpr} WHERE id = ?`,
      [newPinHash, req.user.id]
    );

    return res.json({ message: 'PIN changed successfully' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
