const VALID_TEA_PRICES = [0, 10, 15, 20];
const SNACK_UNIT_PRICE = 5;
const MAX_SNACK_QTY = 3;

function getTodayDate() {
  return new Date().toLocaleDateString('en-CA', {
    timeZone: process.env.APP_TIMEZONE || 'Asia/Kolkata',
  });
}

function calculateOrderTotal(teaPrice, gathiyaQty, wafersQty) {
  return teaPrice + gathiyaQty * SNACK_UNIT_PRICE + wafersQty * SNACK_UNIT_PRICE;
}

function validateOrderInput(body = {}) {
  const teaPrice = Number(body.tea_price ?? 0);
  const gathiyaQty = Number(body.gathiya_qty ?? 0);
  const wafersQty = Number(body.wafers_qty ?? 0);

  if (!Number.isInteger(teaPrice) || !VALID_TEA_PRICES.includes(teaPrice)) {
    return { error: 'Tea price must be 0 (None), 10, 15, or 20' };
  }
  if (!Number.isInteger(gathiyaQty) || gathiyaQty < 0 || gathiyaQty > MAX_SNACK_QTY) {
    return { error: 'Gathiya quantity must be an integer between 0 and 3' };
  }
  if (!Number.isInteger(wafersQty) || wafersQty < 0 || wafersQty > MAX_SNACK_QTY) {
    return { error: 'Wafers quantity must be an integer between 0 and 3' };
  }

  const totalAmount = calculateOrderTotal(teaPrice, gathiyaQty, wafersQty);
  if (totalAmount <= 0) {
    return { error: 'Please select at least one item (Tea, Gathiya, or Wafers)' };
  }

  return {
    teaPrice,
    gathiyaQty,
    wafersQty,
    totalAmount,
  };
}

/**
 * Build consolidated shopkeeper summary for a list of orders.
 * Excludes rejected orders so the shopkeeper summary reflects active (pending + accepted) demand.
 */
function buildShopkeeperSummary(orders) {
  const activeOrders = orders.filter((o) => o.status !== 'rejected');
  const acceptedOrders = orders.filter((o) => o.status === 'accepted');
  const pendingOrders = orders.filter((o) => o.status === 'pending');

  const summarize = (list) => ({
    orderCount: list.length,
    tea10Count: list.filter((o) => o.tea_price === 10).length,
    tea15Count: list.filter((o) => o.tea_price === 15).length,
    tea20Count: list.filter((o) => o.tea_price === 20).length,
    gathiyaPackets: list.reduce((sum, o) => sum + Number(o.gathiya_qty), 0),
    wafersPackets: list.reduce((sum, o) => sum + Number(o.wafers_qty), 0),
    totalAmount: list.reduce((sum, o) => sum + Number(o.total_amount), 0),
  });

  return {
    active: summarize(activeOrders),
    accepted: summarize(acceptedOrders),
    pendingCount: pendingOrders.length,
    rejectedCount: orders.filter((o) => o.status === 'rejected').length,
  };
}

module.exports = {
  VALID_TEA_PRICES,
  SNACK_UNIT_PRICE,
  MAX_SNACK_QTY,
  getTodayDate,
  calculateOrderTotal,
  validateOrderInput,
  buildShopkeeperSummary,
};
