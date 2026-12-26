const jwt = require('jsonwebtoken');
const env = require('../config/env');
const db = require('../db');

/**
 * Verify JWT Bearer token and attach the active member record to req.user.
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
      'SELECT id, username, name, role, is_active, created_at, updated_at FROM members WHERE id = ?',
      [decoded.id]
    );

    if (!member || !member.is_active) {
      return res.status(401).json({ error: 'Account not found or inactive' });
    }

    req.user = {
      id: member.id,
      username: member.username,
      name: member.name,
      role: member.role,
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
