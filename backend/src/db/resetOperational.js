const db = require('./index');

/**
 * Reset operational tables (daily_orders, expenses, shopkeeper_payments, daily_accounts)
 * while preserving all 6 member accounts, PIN hashes, roles, and explicit opening balances
 * for both members and the shopkeeper.
 */
async function resetOperationalDatabase() {
  return db.transaction(async (tx) => {
    const members = await tx.query('SELECT id, opening_balance FROM members');
    const memberBalances = await tx.query(
      'SELECT member_id, COALESCE(SUM(amount), 0) AS total FROM expenses GROUP BY member_id'
    );
    const expMap = new Map(memberBalances.map((r) => [r.member_id, Number(r.total)]));

    for (const m of members) {
      const newOpening = Number(m.opening_balance || 0) + (expMap.get(m.id) || 0);
      await tx.run('UPDATE members SET opening_balance = ? WHERE id = ?', [
        newOpening,
        m.id,
      ]);
    }

    const skRow = await tx.get('SELECT opening_balance FROM shopkeeper_settings WHERE id = 1');
    const expRow = await tx.get('SELECT COALESCE(SUM(amount), 0) AS total FROM expenses');
    const payRow = await tx.get('SELECT COALESCE(SUM(amount), 0) AS total FROM shopkeeper_payments');

    const newShopkeeperOpening =
      Number(skRow?.opening_balance || 0) +
      Number(expRow?.total || 0) -
      Number(payRow?.total || 0);

    await tx.run('UPDATE shopkeeper_settings SET opening_balance = ? WHERE id = 1', [
      Math.max(0, newShopkeeperOpening),
    ]);

    await tx.run('DELETE FROM shopkeeper_payments');
    await tx.run('DELETE FROM expenses');
    await tx.run('DELETE FROM daily_orders');
    await tx.run('DELETE FROM daily_accounts');

    return {
      preservedMembers: members.length,
      shopkeeperOpeningBalance: Math.max(0, newShopkeeperOpening),
    };
  });
}

module.exports = { resetOperationalDatabase };
