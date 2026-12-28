const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const env = require('../config/env');
const { authenticateJWT } = require('../middleware/auth');
const { bumpFamilySyncVersion } = require('../utils/syncVersion');
const { dispatchNotificationEvent } = require('../services/pushNotifications');

const router = express.Router();

const PIN_REGEX = /^\d{4,6}$/;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 15;
const failedLoginTracker = new Map();

function getRateLimitKey(req, identifier) {
  const ip = req.ip || req.headers['x-forwarded-for'] || 'local';
  return `${ip}:${String(identifier || '').toLowerCase()}`;
}

function isRateLimited(key) {
  const entry = failedLoginTracker.get(key);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    failedLoginTracker.delete(key);
    return false;
  }
  return entry.count >= MAX_FAILED_ATTEMPTS;
}

function recordFailedAttempt(key) {
  const now = Date.now();
  const entry = failedLoginTracker.get(key);
  if (!entry || now > entry.resetAt) {
    failedLoginTracker.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearFailedAttempts(key) {
  failedLoginTracker.delete(key);
}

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

    const rateKey = getRateLimitKey(req, memberId || username);
    if (isRateLimited(rateKey)) {
      return res.status(429).json({
        error: 'Too many failed login attempts. Please try again in 15 minutes.',
      });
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
      recordFailedAttempt(rateKey);
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const pinMatch = await bcrypt.compare(pin, member.pin_hash);
    if (!pinMatch) {
      recordFailedAttempt(rateKey);
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    clearFailedAttempts(rateKey);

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

/**
 * POST /api/auth/forgot-pin
 * Member submits a Forgot PIN request for Admin approval.
 */
router.post('/forgot-pin', async (req, res, next) => {
  try {
    const cleanUsername =
      typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    if (!cleanUsername) {
      return res.status(400).json({ error: 'Account Name is required' });
    }

    const member = await db.get(
      `SELECT m.id, m.name, m.is_active, fm.family_id
       FROM members m
       JOIN family_members fm ON fm.member_id = m.id
       WHERE LOWER(m.username) = ?
       LIMIT 1`,
      [cleanUsername]
    );
    if (!member || !member.is_active) {
      return res.status(404).json({ error: 'Account not found' });
    }

    const existing = await db.get(
      `SELECT id, status
       FROM pin_reset_requests
       WHERE family_id = ? AND member_id = ? AND status IN ('pending', 'approved')
       ORDER BY id DESC
       LIMIT 1`,
      [member.family_id, member.id]
    );

    if (existing) {
      return res.json({
        status: existing.status,
        message:
          existing.status === 'approved'
            ? 'Your Forgot PIN request is approved! Set your new PIN below.'
            : 'Forgot PIN request is already awaiting Admin approval.',
      });
    }

    let createdRequestId = null;
    await db.transaction(async (tx) => {
      const info = await tx.run(
        `INSERT INTO pin_reset_requests (family_id, member_id, status)
         VALUES (?, ?, 'pending')`,
        [member.family_id, member.id]
      );
      createdRequestId = info.lastInsertRowid;
      await bumpFamilySyncVersion(tx, member.family_id);
    });

    void dispatchNotificationEvent({
      eventId: `forgot-pin-${createdRequestId}`,
      familyId: member.family_id,
      actorId: member.id,
      recipientRole: 'admin',
      title: `Forgot PIN Request`,
      body: `${member.name} requested a PIN reset. Tap to approve or reject.`,
      data: {
        type: 'FORGOT_PIN_REQUEST',
        target: 'admin-pin-requests',
        requestId: createdRequestId,
      },
    }).catch(() => {});

    return res.status(201).json({
      status: 'pending',
      message: `Forgot PIN request sent to Admin for ${member.name}.`,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/auth/forgot-pin-status?username=...
 * Check whether a member has a pending or admin-approved Forgot PIN request.
 */
router.get('/forgot-pin-status', async (req, res, next) => {
  try {
    const cleanUsername =
      typeof req.query.username === 'string' ? req.query.username.trim().toLowerCase() : '';
    if (!cleanUsername) {
      return res.json({ status: 'none' });
    }

    const row = await db.get(
      `SELECT pr.status
       FROM pin_reset_requests pr
       JOIN members m ON m.id = pr.member_id
       WHERE LOWER(m.username) = ? AND pr.status IN ('pending', 'approved')
       ORDER BY pr.id DESC
       LIMIT 1`,
      [cleanUsername]
    );

    return res.json({ status: row?.status || 'none' });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/auth/forgot-pin/reset
 * Complete a PIN reset once Admin has approved the member's Forgot PIN request.
 */
router.post('/forgot-pin/reset', async (req, res, next) => {
  try {
    const cleanUsername =
      typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    const newPin = typeof req.body?.newPin === 'string' ? req.body.newPin.trim() : '';

    if (!cleanUsername) {
      return res.status(400).json({ error: 'Account Name is required' });
    }
    if (!PIN_REGEX.test(newPin)) {
      return res.status(400).json({ error: 'New PIN must be 4 to 6 digits' });
    }

    const member = await db.get(
      `SELECT m.id, m.name, m.is_active, fm.family_id
       FROM members m
       JOIN family_members fm ON fm.member_id = m.id
       WHERE LOWER(m.username) = ?
       LIMIT 1`,
      [cleanUsername]
    );
    if (!member || !member.is_active) {
      return res.status(404).json({ error: 'Account not found' });
    }

    const approved = await db.get(
      `SELECT id
       FROM pin_reset_requests
       WHERE family_id = ? AND member_id = ? AND status = 'approved'
       ORDER BY id DESC
       LIMIT 1`,
      [member.family_id, member.id]
    );
    if (!approved) {
      return res.status(403).json({
        error: 'Forgot PIN request has not been approved by Admin yet.',
      });
    }

    const newPinHash = await bcrypt.hash(newPin, 10);
    const nowExpr = db.type === 'postgres' ? 'NOW()' : "datetime('now')";

    await db.transaction(async (tx) => {
      await tx.run(
        `UPDATE members SET pin_hash = ?, updated_at = ${nowExpr} WHERE id = ?`,
        [newPinHash, member.id]
      );
      await tx.run(
        `UPDATE pin_reset_requests
         SET status = 'completed', reviewed_at = ${nowExpr}
         WHERE family_id = ? AND member_id = ? AND status IN ('pending', 'approved')`,
        [member.family_id, member.id]
      );
      await bumpFamilySyncVersion(tx, member.family_id);
    });

    return res.json({
      message: `New PIN set for ${member.name}. Please login with your new PIN.`,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
