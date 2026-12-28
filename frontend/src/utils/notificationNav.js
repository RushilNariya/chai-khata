const PENDING_NAV_STORAGE_KEY = 'ck_pending_notif_nav';
const PENDING_NAV_TTL_MS = 5 * 60 * 1000;

export const ALLOWED_TABS = new Set(['admin', 'finance', 'member', 'analytics', 'profile']);

/**
 * Explicit allowlist mapping notification types/targets to real App.jsx tabs.
 * Never navigates to arbitrary URLs from notification payloads.
 */
export function resolveNotificationDestination(rawData, isAdmin = false) {
  const data = rawData && typeof rawData === 'object' ? rawData : {};
  const type = String(data.type || '').toUpperCase();
  const target = String(data.target || '').toLowerCase();

  const orderId = data.orderId ? Number(data.orderId) : null;
  const proposalId = data.proposalId ? Number(data.proposalId) : null;
  const claimId = data.claimId ? Number(data.claimId) : null;
  const requestId = data.requestId ? Number(data.requestId) : null;
  const orderDate = typeof data.orderDate === 'string' ? data.orderDate : null;

  let resolved = null;

  switch (type) {
    case 'ORDER_SUBMITTED':
    case 'ORDER_EDITED':
    case 'ORDER_CANCELLED':
      resolved = { tab: 'admin', roleRequired: 'admin', section: 'pending-orders' };
      break;
    case 'ADJUSTMENT_ACCEPTED':
    case 'ADJUSTMENT_REJECTED':
      resolved = { tab: 'admin', roleRequired: 'admin', section: 'adjustments' };
      break;
    case 'FORGOT_PIN_REQUEST':
      resolved = { tab: 'admin', roleRequired: 'admin', section: 'pin-requests' };
      break;
    case 'PAYMENT_CLAIM_SUBMITTED':
      resolved = { tab: 'finance', roleRequired: 'admin', section: 'payment-claims' };
      break;
    case 'ORDER_ADJUSTMENT_PROPOSED':
    case 'ORDER_ADJUSTMENT_CANCELLED':
    case 'ORDER_ADJUSTMENT_REPLACED':
      resolved = { tab: 'member', roleRequired: 'any', section: 'approvals' };
      break;
    case 'ORDER_ACCEPTED':
    case 'ORDER_REJECTED':
    case 'ORDERS_ACCEPTED_ALL':
      resolved = { tab: 'member', roleRequired: 'any', section: 'orders' };
      break;
    case 'PAYMENT_VERIFIED':
    case 'PAYMENT_REJECTED':
    case 'BALANCE_SETTLED':
      resolved = { tab: 'member', roleRequired: 'any', section: 'balance' };
      break;
    case 'PIN_RESET_APPROVED':
    case 'PIN_RESET_REJECTED':
      resolved = { tab: 'member', roleRequired: 'any', section: 'pin-reset', isLoginNotice: true };
      break;
    default:
      break;
  }

  if (!resolved) {
    if (target === 'admin-orders') {
      resolved = { tab: 'admin', roleRequired: 'admin', section: 'pending-orders' };
    } else if (target === 'admin-pin-requests') {
      resolved = { tab: 'admin', roleRequired: 'admin', section: 'pin-requests' };
    } else if (target === 'admin-finance') {
      resolved = { tab: 'finance', roleRequired: 'admin', section: 'payment-claims' };
    } else if (target === 'member-orders') {
      resolved = { tab: 'member', roleRequired: 'any', section: 'orders' };
    } else if (target === 'member-approvals') {
      resolved = { tab: 'member', roleRequired: 'any', section: 'approvals' };
    } else if (target === 'member-khata') {
      resolved = { tab: 'member', roleRequired: 'any', section: 'balance' };
    } else if (target === 'login') {
      resolved = { tab: 'member', roleRequired: 'any', section: 'pin-reset', isLoginNotice: true };
    }
  }

  const defaultTab = isAdmin ? 'admin' : 'member';
  if (!resolved || !ALLOWED_TABS.has(resolved.tab)) {
    return {
      type: type || 'UNKNOWN',
      tab: defaultTab,
      roleRequired: 'any',
      section: null,
      orderId,
      proposalId,
      claimId,
      requestId,
      orderDate,
      isLoginNotice: false,
    };
  }

  const safeTab =
    resolved.roleRequired === 'admin' && !isAdmin ? 'member' : resolved.tab;

  return {
    type: type || 'UNKNOWN',
    tab: ALLOWED_TABS.has(safeTab) ? safeTab : defaultTab,
    roleRequired: resolved.roleRequired,
    section: resolved.section,
    orderId,
    proposalId,
    claimId,
    requestId,
    orderDate,
    isLoginNotice: Boolean(resolved.isLoginNotice),
  };
}

export function persistPendingNotification(rawData) {
  try {
    const payload = {
      rawData: rawData || {},
      savedAt: Date.now(),
    };
    sessionStorage.setItem(PENDING_NAV_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors
  }
}

export function readPendingNotification() {
  try {
    const raw = sessionStorage.getItem(PENDING_NAV_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || Date.now() - Number(parsed.savedAt || 0) > PENDING_NAV_TTL_MS) {
      sessionStorage.removeItem(PENDING_NAV_STORAGE_KEY);
      return null;
    }
    return parsed.rawData || {};
  } catch {
    return null;
  }
}

export function clearPendingNotification() {
  try {
    sessionStorage.removeItem(PENDING_NAV_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
