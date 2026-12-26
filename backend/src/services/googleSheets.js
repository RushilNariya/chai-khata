const { GoogleAuth } = require('google-auth-library');
const db = require('../db');

let lastSyncAt = null;
let lastSyncError = null;

function getSheetsConfig() {
  const sheetId = process.env.GOOGLE_SHEET_ID || '';
  const clientEmail = process.env.GOOGLE_CLIENT_EMAIL || '';
  const privateKey = (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n');

  return {
    sheetId,
    clientEmail,
    privateKey,
    configured: Boolean(sheetId && clientEmail && privateKey),
  };
}

function getSyncStatus() {
  const cfg = getSheetsConfig();
  return {
    configured: cfg.configured,
    sheetId: cfg.sheetId ? `${cfg.sheetId.slice(0, 6)}...` : null,
    lastSyncAt,
    lastSyncError,
  };
}

async function getAccessToken(cfg) {
  const auth = new GoogleAuth({
    credentials: {
      client_email: cfg.clientEmail,
      private_key: cfg.privateKey,
    },
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  const client = await auth.getClient();
  const tokenResponse = await client.getAccessToken();
  return tokenResponse.token;
}

async function writeSheetValues(sheetId, accessToken, range, values) {
  const clearUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    sheetId
  )}/values/${encodeURIComponent(range)}:clear`;
  await fetch(clearUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  const updateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    sheetId
  )}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`;
  const res = await fetch(updateUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ range, majorDimension: 'ROWS', values }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Google Sheets API error (${res.status}): ${text}`);
  }
}

/**
 * Synchronize Expenses, DailyOrders, and ShopkeeperPayments to Google Sheets.
 * Returns { synced: false, reason } when credentials are not configured.
 */
async function syncToGoogleSheets() {
  const cfg = getSheetsConfig();
  if (!cfg.configured) {
    return {
      synced: false,
      reason: 'Google Sheets credentials not configured (set GOOGLE_SHEET_ID, GOOGLE_CLIENT_EMAIL, GOOGLE_PRIVATE_KEY)',
    };
  }

  try {
    const accessToken = await getAccessToken(cfg);

    const expenses = await db.query(
      `SELECT e.id, e.expense_date, m.name AS member_name, e.tea_price, e.gathiya_qty, e.wafers_qty, e.amount
       FROM expenses e
       JOIN members m ON m.id = e.member_id
       ORDER BY e.expense_date DESC, e.id DESC`
    );

    const payments = await db.query(
      `SELECT p.id, p.payment_date, p.amount, p.payment_mode, p.note, m.name AS recorded_by
       FROM shopkeeper_payments p
       JOIN members m ON m.id = p.recorded_by
       ORDER BY p.payment_date DESC, p.id DESC`
    );

    const expenseRows = [
      ['ID', 'Date', 'Member', 'Tea (₹)', 'Gathiya (pkts)', 'Wafers (pkts)', 'Total (₹)'],
      ...expenses.map((e) => [
        e.id,
        e.expense_date,
        e.member_name,
        e.tea_price,
        e.gathiya_qty,
        e.wafers_qty,
        e.amount,
      ]),
    ];

    const paymentRows = [
      ['ID', 'Date', 'Amount (₹)', 'Mode', 'Note', 'Recorded By'],
      ...payments.map((p) => [
        p.id,
        p.payment_date,
        p.amount,
        p.payment_mode,
        p.note || '',
        p.recorded_by,
      ]),
    ];

    await writeSheetValues(cfg.sheetId, accessToken, 'Expenses!A1:G', expenseRows);
    await writeSheetValues(cfg.sheetId, accessToken, 'ShopkeeperPayments!A1:F', paymentRows);

    lastSyncAt = new Date().toISOString();
    lastSyncError = null;
    return {
      synced: true,
      lastSyncAt,
      expenseCount: expenses.length,
      paymentCount: payments.length,
    };
  } catch (err) {
    lastSyncError = err.message;
    return {
      synced: false,
      reason: err.message,
    };
  }
}

function triggerBackgroundSync() {
  const cfg = getSheetsConfig();
  if (!cfg.configured) return;
  syncToGoogleSheets().catch((err) => {
    lastSyncError = err.message;
  });
}

module.exports = {
  getSyncStatus,
  syncToGoogleSheets,
  triggerBackgroundSync,
};
