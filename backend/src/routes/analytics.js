const express = require('express');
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

router.use(authenticateJWT);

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
router.get('/dashboard', async (req, res, next) => {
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
router.get('/export/my.pdf', async (req, res, next) => {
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
router.get('/export/my.xlsx', async (req, res, next) => {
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
router.get('/export/group.pdf', async (req, res, next) => {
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
router.get('/export/group.xlsx', async (req, res, next) => {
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
