const express = require('express');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const db = require('../db');
const { authenticateJWT } = require('../middleware/auth');
const {
  resolveDateRange,
  getMemberAnalytics,
  getGroupAnalytics,
} = require('../services/analytics');
const {
  buildMemberExcelBuffer,
  buildGroupExcelBuffer,
  buildMemberPdfBuffer,
  buildGroupPdfBuffer,
} = require('../services/reportExport');

const router = express.Router();

async function authenticateExportDownload(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authenticateJWT(req, res, next);
  }
  const dlToken = typeof req.query.dl_token === 'string' ? req.query.dl_token.trim() : '';
  if (!dlToken) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  try {
    const decoded = jwt.verify(dlToken, env.jwtSecret);
    if (decoded.purpose !== 'analytics_export') {
      return res.status(401).json({ error: 'Invalid export token' });
    }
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
    if (!member || !member.is_active || !member.family_id) {
      return res.status(401).json({ error: 'Account not found or inactive' });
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
  } catch {
    return res.status(401).json({ error: 'Export link expired. Please try again.' });
  }
}

router.post('/export-token', authenticateJWT, (req, res) => {
  const downloadToken = jwt.sign(
    { id: req.user.id, purpose: 'analytics_export' },
    env.jwtSecret,
    { expiresIn: '60s' }
  );
  return res.json({ downloadToken });
});

function safeNamePart(value) {
  return String(value || 'Member')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'Member';
}

/**
 * GET /api/analytics/dashboard
 * Returns individual member analytics + shared group analytics for the selected date range.
 */
router.get('/dashboard', authenticateJWT, async (req, res, next) => {
  try {
    const range = resolveDateRange(req.query);
    const familyId = req.user.familyId;
    const [familyRow, member, group] = await Promise.all([
      db.get('SELECT sync_version FROM families WHERE id = ?', [familyId]),
      getMemberAnalytics({ familyId, memberId: req.user.id, range }),
      getGroupAnalytics({ familyId, range }),
    ]);

    return res.json({
      syncVersion: Number(familyRow?.sync_version || 1),
      range,
      member,
      group,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/analytics/export/my.pdf
 */
router.get('/export/my.pdf', authenticateExportDownload, async (req, res, next) => {
  try {
    const range = resolveDateRange(req.query);
    const member = await getMemberAnalytics({
      familyId: req.user.familyId,
      memberId: req.user.id,
      range,
    });
    const buffer = await buildMemberPdfBuffer(member);
    const filename = `Chai-Khata-${safeNamePart(member.member.name)}-${range.fileTag}-Report.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(buffer);
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/analytics/export/my.xlsx
 */
router.get('/export/my.xlsx', authenticateExportDownload, async (req, res, next) => {
  try {
    const range = resolveDateRange(req.query);
    const member = await getMemberAnalytics({
      familyId: req.user.familyId,
      memberId: req.user.id,
      range,
    });
    const buffer = await buildMemberExcelBuffer(member);
    const filename = `Chai-Khata-${safeNamePart(member.member.name)}-${range.fileTag}-Report.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(Buffer.from(buffer));
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/analytics/export/group.pdf
 */
router.get('/export/group.pdf', authenticateExportDownload, async (req, res, next) => {
  try {
    const range = resolveDateRange(req.query);
    const group = await getGroupAnalytics({
      familyId: req.user.familyId,
      range,
    });
    const buffer = await buildGroupPdfBuffer(group);
    const filename = `Chai-Khata-Group-${range.fileTag}-Report.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(buffer);
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/analytics/export/group.xlsx
 */
router.get('/export/group.xlsx', authenticateExportDownload, async (req, res, next) => {
  try {
    const range = resolveDateRange(req.query);
    const group = await getGroupAnalytics({
      familyId: req.user.familyId,
      range,
    });
    const buffer = await buildGroupExcelBuffer(group);
    const filename = `Chai-Khata-Group-${range.fileTag}-Report.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(Buffer.from(buffer));
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
