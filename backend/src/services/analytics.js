const db = require('../db');
const { getTodayDate } = require('../utils/orders');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function shiftDate(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function countDaysInclusive(startDate, endDate) {
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const startMs = Date.UTC(sy, sm - 1, sd);
  const endMs = Date.UTC(ey, em - 1, ed);
  return Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);
}

/**
 * Resolve date filter preset or custom range in Asia/Kolkata timezone.
 */
function resolveDateRange(query = {}) {
  const today = getTodayDate();
  const rangeKey = typeof query.range === 'string' ? query.range.trim() : 'last7';

  let startDate = today;
  let endDate = today;
  let label = 'Today';
  let fileTag = 'Today';

  if (rangeKey === 'today') {
    startDate = today;
    endDate = today;
    label = 'Today';
    fileTag = 'Today';
  } else if (rangeKey === 'yesterday') {
    const yest = shiftDate(today, -1);
    startDate = yest;
    endDate = yest;
    label = 'Yesterday';
    fileTag = 'Yesterday';
  } else if (rangeKey === 'last30') {
    startDate = shiftDate(today, -29);
    endDate = today;
    label = 'Last 30 Days';
    fileTag = 'Last-30-Days';
  } else if (rangeKey === 'this_month') {
    startDate = `${today.slice(0, 7)}-01`;
    endDate = today;
    label = 'This Month';
    fileTag = 'This-Month';
  } else if (rangeKey === 'prev_month') {
    const [y, m] = today.slice(0, 7).split('-').map(Number);
    const prevEnd = new Date(Date.UTC(y, m - 1, 0));
    const py = prevEnd.getUTCFullYear();
    const pm = String(prevEnd.getUTCMonth() + 1).padStart(2, '0');
    const pd = String(prevEnd.getUTCDate()).padStart(2, '0');
    startDate = `${py}-${pm}-01`;
    endDate = `${py}-${pm}-${pd}`;
    label = 'Previous Month';
    fileTag = 'Previous-Month';
  } else if (rangeKey === 'custom') {
    const rawStart = typeof query.startDate === 'string' ? query.startDate.trim() : '';
    const rawEnd = typeof query.endDate === 'string' ? query.endDate.trim() : '';
    if (!DATE_RE.test(rawStart) || !DATE_RE.test(rawEnd) || rawStart > rawEnd) {
      const err = new Error('Custom range requires valid startDate <= endDate (YYYY-MM-DD)');
      err.status = 400;
      throw err;
    }
    startDate = rawStart;
    endDate = rawEnd;
    label = `${startDate} to ${endDate}`;
    fileTag = `${startDate}-to-${endDate}`;
  } else {
    // Default: last7
    startDate = shiftDate(today, -6);
    endDate = today;
    label = 'Last 7 Days';
    fileTag = 'Weekly';
  }

  return {
    rangeKey: [
      'today',
      'yesterday',
      'last7',
      'last30',
      'this_month',
      'prev_month',
      'custom',
    ].includes(rangeKey)
      ? rangeKey
      : 'last7',
    label,
    fileTag,
    startDate,
    endDate,
    dayCount: countDaysInclusive(startDate, endDate),
  };
}

function summarizeAcceptedOrders(acceptedOrders) {
  const tea10Count = acceptedOrders.filter((o) => Number(o.tea_price) === 10).length;
  const tea15Count = acceptedOrders.filter((o) => Number(o.tea_price) === 15).length;
  const tea20Count = acceptedOrders.filter((o) => Number(o.tea_price) === 20).length;
  const totalChaiCups = tea10Count + tea15Count + tea20Count;
  const totalChaiAmount = tea10Count * 10 + tea15Count * 15 + tea20Count * 20;

  const gathiyaPackets = acceptedOrders.reduce((s, o) => s + Number(o.gathiya_qty || 0), 0);
  const gathiyaAmount = gathiyaPackets * 5;
  const wafersPackets = acceptedOrders.reduce((s, o) => s + Number(o.wafers_qty || 0), 0);
  const wafersAmount = wafersPackets * 5;
  const grandTotal = acceptedOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);

  return {
    acceptedOrderCount: acceptedOrders.length,
    tea10Count,
    tea10Amount: tea10Count * 10,
    tea15Count,
    tea15Amount: tea15Count * 15,
    tea20Count,
    tea20Amount: tea20Count * 20,
    totalChaiCups,
    totalChaiAmount,
    gathiyaPackets,
    gathiyaAmount,
    wafersPackets,
    wafersAmount,
    grandTotal,
  };
}

function buildDailyBreakdown(acceptedOrders) {
  const map = new Map();
  for (const o of acceptedOrders) {
    const d = o.order_date;
    if (!map.has(d)) {
      map.set(d, {
        date: d,
        orderCount: 0,
        teaCups: 0,
        gathiyaPackets: 0,
        wafersPackets: 0,
        totalAmount: 0,
      });
    }
    const row = map.get(d);
    row.orderCount += 1;
    if (Number(o.tea_price) > 0) row.teaCups += 1;
    row.gathiyaPackets += Number(o.gathiya_qty || 0);
    row.wafersPackets += Number(o.wafers_qty || 0);
    row.totalAmount += Number(o.total_amount || 0);
  }
  return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
}

async function getMemberAnalytics({ familyId, memberId, range }) {
  const [memberRow, allExpRow, rangeOrders] = await Promise.all([
    db.get('SELECT id, name, username, role, opening_balance FROM members WHERE id = ?', [
      memberId,
    ]),
    db.get(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE family_id = ? AND member_id = ?',
      [familyId, memberId]
    ),
    db.query(
      `SELECT id, order_date, tea_price, gathiya_qty, wafers_qty, total_amount, status, created_at
       FROM daily_orders
       WHERE family_id = ? AND member_id = ? AND order_date >= ? AND order_date <= ?
       ORDER BY order_date DESC, id DESC`,
      [familyId, memberId, range.startDate, range.endDate]
    ),
  ]);

  const accepted = rangeOrders.filter((o) => o.status === 'accepted');
  const pendingCount = rangeOrders.filter((o) => o.status === 'pending').length;
  const rejectedCount = rangeOrders.filter((o) => o.status === 'rejected').length;

  const summary = summarizeAcceptedOrders(accepted);
  const dailyBreakdown = buildDailyBreakdown(accepted);
  const openingBalance = Number(memberRow?.opening_balance || 0);
  const currentOutstanding = openingBalance + Number(allExpRow?.total || 0);
  const averagePerDay = Number((summary.grandTotal / range.dayCount).toFixed(2));

  const itemBreakdown = [
    { key: 'tea10', label: '₹10 Chai', quantity: summary.tea10Count, unit: 'cups', amount: summary.tea10Amount },
    { key: 'tea15', label: '₹15 Chai', quantity: summary.tea15Count, unit: 'cups', amount: summary.tea15Amount },
    { key: 'tea20', label: '₹20 Chai', quantity: summary.tea20Count, unit: 'cups', amount: summary.tea20Amount },
    { key: 'gathiya', label: 'Gathiya', quantity: summary.gathiyaPackets, unit: 'pkts', amount: summary.gathiyaAmount },
    { key: 'wafers', label: 'Wafers', quantity: summary.wafersPackets, unit: 'pkts', amount: summary.wafersAmount },
  ];

  return {
    member: {
      id: memberRow?.id || memberId,
      name: memberRow?.name || 'Member',
      username: memberRow?.username || '',
      role: memberRow?.role || 'member',
    },
    range,
    summary: {
      ...summary,
      totalOrdersSubmitted: rangeOrders.length,
      pendingCount,
      rejectedCount,
      averagePerDay,
      openingBalance,
      currentOutstanding,
    },
    itemBreakdown,
    dailyBreakdown,
    orders: rangeOrders,
  };
}

async function getGroupAnalytics({ familyId, range }) {
  const [members, rangeOrders] = await Promise.all([
    db.query(
      `SELECT m.id, m.name
       FROM members m
       JOIN family_members fm ON fm.member_id = m.id
       WHERE fm.family_id = ?
       ORDER BY m.id ASC`,
      [familyId]
    ),
    db.query(
      `SELECT o.id, o.member_id, m.name AS member_name, o.order_date,
              o.tea_price, o.gathiya_qty, o.wafers_qty, o.total_amount, o.status, o.created_at
       FROM daily_orders o
       JOIN members m ON m.id = o.member_id
       WHERE o.family_id = ? AND o.order_date >= ? AND o.order_date <= ?
       ORDER BY o.order_date DESC, o.id DESC`,
      [familyId, range.startDate, range.endDate]
    ),
  ]);

  const accepted = rangeOrders.filter((o) => o.status === 'accepted');
  const summary = summarizeAcceptedOrders(accepted);
  const dailyBreakdown = buildDailyBreakdown(accepted);

  const memberMap = new Map(
    members.map((m) => [
      m.id,
      {
        id: m.id,
        name: m.name,
        orderCount: 0,
        teaCups: 0,
        gathiyaPackets: 0,
        wafersPackets: 0,
        totalAmount: 0,
        sharePercent: 0,
      },
    ])
  );

  for (const o of accepted) {
    const bucket = memberMap.get(o.member_id);
    if (!bucket) continue;
    bucket.orderCount += 1;
    if (Number(o.tea_price) > 0) bucket.teaCups += 1;
    bucket.gathiyaPackets += Number(o.gathiya_qty || 0);
    bucket.wafersPackets += Number(o.wafers_qty || 0);
    bucket.totalAmount += Number(o.total_amount || 0);
  }

  const memberBreakdown = Array.from(memberMap.values())
    .map((m) => ({
      ...m,
      sharePercent:
        summary.grandTotal > 0
          ? Number(((m.totalAmount / summary.grandTotal) * 100).toFixed(1))
          : 0,
    }))
    .sort((a, b) => b.totalAmount - a.totalAmount || a.name.localeCompare(b.name));

  const itemBreakdown = [
    { key: 'tea10', label: '₹10 Chai', quantity: summary.tea10Count, unit: 'cups', amount: summary.tea10Amount },
    { key: 'tea15', label: '₹15 Chai', quantity: summary.tea15Count, unit: 'cups', amount: summary.tea15Amount },
    { key: 'tea20', label: '₹20 Chai', quantity: summary.tea20Count, unit: 'cups', amount: summary.tea20Amount },
    { key: 'gathiya', label: 'Gathiya', quantity: summary.gathiyaPackets, unit: 'pkts', amount: summary.gathiyaAmount },
    { key: 'wafers', label: 'Wafers', quantity: summary.wafersPackets, unit: 'pkts', amount: summary.wafersAmount },
  ];

  return {
    range,
    summary: {
      ...summary,
      pendingCount: rangeOrders.filter((o) => o.status === 'pending').length,
      rejectedCount: rangeOrders.filter((o) => o.status === 'rejected').length,
      averagePerDay: Number((summary.grandTotal / range.dayCount).toFixed(2)),
    },
    itemBreakdown,
    memberBreakdown,
    dailyBreakdown,
    acceptedOrders: accepted,
  };
}

module.exports = {
  resolveDateRange,
  getMemberAnalytics,
  getGroupAnalytics,
};
