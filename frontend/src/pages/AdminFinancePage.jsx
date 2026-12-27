import { useCallback, useEffect, useRef, useState } from 'react';
import { IndianRupee, RefreshCw, Users, Wallet } from 'lucide-react';
import { apiRequest } from '../api/client';
import { getCurrentMonthIST, getTodayIST } from '../utils/date';
import { Alert, Badge, Button, Card, Spinner } from '../components/ui/CommonUI';

export function AdminFinancePage() {
  const [overview, setOverview] = useState(null);
  const [paymentsData, setPaymentsData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [payAmount, setPayAmount] = useState('');
  const [paying, setPaying] = useState(false);
  const syncVersionRef = useRef(null);

  const loadFinance = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    if (!silent) setError('');
    try {
      const month = getCurrentMonthIST();
      const ov = await apiRequest(
        `/khata/admin/overview?month=${encodeURIComponent(month)}`
      );
      setOverview(ov);
      setPaymentsData({
        shopkeeper: ov.shopkeeper,
        payments: ov.payments || [],
      });
      if (ov.syncVersion !== undefined) {
        syncVersionRef.current = ov.syncVersion;
      }
    } catch (err) {
      if (!silent) setError(err.message || 'Failed to load balances');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const checkSyncAndRefresh = useCallback(async () => {
    try {
      const sync = await apiRequest('/sync/version');
      if (sync.syncVersion !== syncVersionRef.current) {
        await loadFinance(true);
      }
    } catch {
      // Ignore transient network errors
    }
  }, [loadFinance]);

  useEffect(() => {
    loadFinance(false);
    const onVisible = () => {
      if (!document.hidden) checkSyncAndRefresh();
    };
    const interval = setInterval(() => {
      if (!document.hidden) checkSyncAndRefresh();
    }, 5000);
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadFinance, checkSyncAndRefresh]);

  const shopkeeper = paymentsData?.shopkeeper || overview?.shopkeeper || {
    totalBill: 0,
    totalPaid: 0,
    pendingAmount: 0,
  };

  const parsedPay = Number(payAmount);
  const previewRemaining =
    Number.isInteger(parsedPay) && parsedPay > 0
      ? Math.max(0, shopkeeper.pendingAmount - parsedPay)
      : null;

  const handlePayShopkeeper = async (e) => {
    e.preventDefault();
    setError('');
    setFeedback('');

    if (!Number.isInteger(parsedPay) || parsedPay <= 0) {
      setError('Enter a valid positive whole rupee amount.');
      return;
    }
    if (parsedPay > shopkeeper.pendingAmount) {
      setError(
        `Amount (₹${parsedPay}) exceeds remaining balance (₹${shopkeeper.pendingAmount}).`
      );
      return;
    }

    setPaying(true);
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()}`;
      const res = await apiRequest('/khata/admin/payments', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({
          amount: parsedPay,
          payment_date: getTodayIST(),
          payment_mode: 'cash',
        }),
      });
      setFeedback(res.message);
      setPayAmount('');
      await loadFinance(true);
    } catch (err) {
      setError(err.message || 'Failed to record payment');
    } finally {
      setPaying(false);
    }
  };

  if (loading && !overview) {
    return <Spinner label="Loading Balances..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8FAFD4]">
            Accounts &amp; Settlements
          </p>
          <h2 className="text-2xl font-bold tracking-tight text-[#F4F6FA] mt-0.5">
            Member &amp; Shopkeeper Balances
          </h2>
        </div>
        <Button variant="secondary" size="sm" onClick={() => loadFinance(false)}>
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </Button>
      </div>

      {error && <Alert type="error">{error}</Alert>}
      {feedback && <Alert type="success">{feedback}</Alert>}

      {/* 1. Simple Shopkeeper Balance & Payment */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card title="Shopkeeper Account" subtitle="Live total bill, paid amount, and remaining">
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#101C30]/80 border border-[#FFFFFF18] flex items-center justify-between">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[#A8B3C4]">
                  Remaining Amount
                </p>
                <p className="text-4xl font-bold tracking-tight text-[#E8B45B] mt-1">
                  ₹{shopkeeper.pendingAmount}
                </p>
              </div>
              <div className="w-12 h-12 rounded-xl bg-[#E8B45B]/10 border border-[#E8B45B]/25 flex items-center justify-center text-[#E8B45B]">
                <Wallet className="w-6 h-6" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="p-3 rounded-xl bg-[#FFFFFF05] border border-[#FFFFFF12]">
                <span className="text-xs text-[#A8B3C4] block">Total Bill</span>
                <span className="text-lg font-bold text-[#F4F6FA]">
                  ₹{shopkeeper.totalBill}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#FFFFFF05] border border-[#FFFFFF12]">
                <span className="text-xs text-[#A8B3C4] block">Already Paid</span>
                <span className="text-lg font-bold text-[#55C99A]">
                  ₹{shopkeeper.totalPaid}
                </span>
              </div>
            </div>

            <form onSubmit={handlePayShopkeeper} className="space-y-3 pt-2 border-t border-[#FFFFFF14]">
              <label className="block text-xs font-medium uppercase tracking-wider text-[#AAB7C8]">
                Record a Payment (₹)
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, shopkeeper.pendingAmount)}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder={`Max ₹${shopkeeper.pendingAmount}`}
                  required
                  className="mp-input flex-1 px-3.5 py-2.5 rounded-xl text-sm"
                />
                <Button
                  type="submit"
                  loading={paying}
                  disabled={shopkeeper.pendingAmount <= 0}
                >
                  <IndianRupee className="w-4 h-4" />
                  I Paid This Amount
                </Button>
              </div>
              {previewRemaining !== null && (
                <Badge tone="success">
                  Pay ₹{parsedPay} → Remaining ₹{previewRemaining}
                </Badge>
              )}
            </form>
          </div>
        </Card>

        {/* Payment History */}
        <Card title="Shopkeeper Payment History" subtitle="Preserved settlement records">
          {(paymentsData?.payments || []).length === 0 ? (
            <p className="text-sm text-[#A8B3C4] py-6">No payments recorded yet.</p>
          ) : (
            <div className="overflow-x-auto max-h-72">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#FFFFFF14] text-[11px] text-[#AAB7C8] uppercase tracking-wider">
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Recorded By</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#FFFFFF10]">
                  {paymentsData.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-3 font-mono text-xs text-[#F4F6FA]">
                        {p.payment_date}
                      </td>
                      <td className="py-2.5 pr-3 text-[#A8B3C4]">{p.recorded_by_name}</td>
                      <td className="py-2.5 text-right font-bold text-[#55C99A]">
                        ₹{p.amount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {/* 2. Individual Member Balances */}
      <Card
        title="Individual Member Balances"
        subtitle="Previous opening balance + newly accepted orders = current outstanding"
        action={<Users className="w-4 h-4 text-[#8FAFD4]" />}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#FFFFFF14] text-[11px] font-semibold text-[#AAB7C8] uppercase tracking-wider">
                <th className="py-3 pr-4">Member</th>
                <th className="py-3 pr-4">Previous Balance</th>
                <th className="py-3 pr-4">New Accepted Orders</th>
                <th className="py-3 pr-4">Orders</th>
                <th className="py-3 text-right">Current Outstanding</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#FFFFFF10]">
              {(overview?.memberSummaries || []).map((m) => (
                <tr key={m.id} className="hover:bg-[#FFFFFF05]">
                  <td className="py-3 pr-4 font-semibold text-[#F4F6FA]">{m.name}</td>
                  <td className="py-3 pr-4 text-[#A8B3C4]">₹{m.openingBalance ?? 0}</td>
                  <td className="py-3 pr-4 text-[#8FAFD4]">₹{m.newAcceptedExpenses ?? 0}</td>
                  <td className="py-3 pr-4 font-mono text-xs text-[#A8B3C4]">
                    {m.orderCount}
                  </td>
                  <td className="py-3 text-right font-bold text-[#DCE3EC]">
                    ₹{m.currentOutstanding ?? m.allTimeExpense}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
