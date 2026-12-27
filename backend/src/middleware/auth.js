const jwt = require('jsonwebtoken');
const env = require('../config/env');
const db = require('../db');

/**
 * Verify JWT Bearer token and attach the active member + verified family membership to req.user.
 * Never trusts a client-supplied family_id.
 */
async function authenticateJWT(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({ error: 'Authentication token missing' });
    }

    const decoded = jwt.verify(token, env.jwtSecret);
    const member = await db.get(
      `SELECT m.id, m.username, m.name, m.role, m.is_active, m.created_at, m.updated_at,
              fm.family_id, fm.role AS family_role
       FROM members m
       LEFT JOIN family_members fm ON fm.member_id = m.id
       WHERE m.id = ?
       ORDER BY fm.id ASC
       LIMIT 1`,
      [decoded.id]
    );

    if (!member || !member.is_active) {
      return res.status(401).json({ error: 'Account not found or inactive' });
    }

    if (!member.family_id) {
      return res.status(403).json({ error: 'Member is not assigned to any family' });
    }

    req.user = {
      id: member.id,
      username: member.username,
      name: member.name,
      role: member.role,
      familyId: Number(member.family_id),
      familyRole: member.family_role || member.role,
      created_at: member.created_at,
      updated_at: member.updated_at,
    };

    return next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Session expired. Please log in again.' });
    }
    return res.status(401).json({ error: 'Invalid authentication token' });
  }
}

/**
 * Restrict route access to specific roles (e.g. 'admin').
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'Forbidden: insufficient permissions for this operation',
      });
    }
    return next();
  };
}

module.exports = { authenticateJWT, requireRole };
