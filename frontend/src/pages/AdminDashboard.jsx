import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCheck, Coffee, RefreshCw, X } from 'lucide-react';
import { apiRequest } from '../api/client';
import { getTodayIST } from '../utils/date';
import { Alert, Button, Card, Spinner } from '../components/ui/CommonUI';

function computeAcceptedSummary(orders) {
  const accepted = orders.filter((o) => o.status === 'accepted');
  return {
    orderCount: accepted.length,
    tea10Count: accepted.filter((o) => o.tea_price === 10).length,
    tea15Count: accepted.filter((o) => o.tea_price === 15).length,
    tea20Count: accepted.filter((o) => o.tea_price === 20).length,
    gathiyaPackets: accepted.reduce((s, o) => s + Number(o.gathiya_qty), 0),
    wafersPackets: accepted.reduce((s, o) => s + Number(o.wafers_qty), 0),
    totalAmount: accepted.reduce((s, o) => s + Number(o.total_amount), 0),
  };
}

export function AdminDashboard() {
  const [ordersData, setOrdersData] = useState(null);
  const [selectedDate, setSelectedDate] = useState(() => getTodayIST());
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const syncVersionRef = useRef(null);

  const loadAll = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const ord = await apiRequest(
          `/admin/orders?date=${encodeURIComponent(selectedDate)}`
        );
        setOrdersData(ord);
        if (ord.syncVersion !== undefined) {
          syncVersionRef.current = ord.syncVersion;
        }
        setError('');
      } catch (err) {
        if (!silent) setError(err.message || 'Failed to load admin dashboard');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [selectedDate]
  );

  const checkSyncAndRefresh = useCallback(async () => {
    try {
      const sync = await apiRequest('/sync/version');
      if (sync.syncVersion !== syncVersionRef.current) {
        await loadAll(true);
      }
    } catch {
      // Ignore transient network errors during background sync check
    }
  }, [loadAll]);

  useEffect(() => {
    loadAll(false);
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
  }, [loadAll, checkSyncAndRefresh]);

  const handleOrderAction = async (orderId, action) => {
    setError('');
    setFeedback('');
    const nextStatus = action === 'accept' ? 'accepted' : 'rejected';
    const snapshot = ordersData;

    setOrdersData((prev) => {
      if (!prev) return prev;
      const nextOrders = prev.orders.map((o) =>
        o.id === orderId ? { ...o, status: nextStatus } : o
      );
      return {
        ...prev,
        orders: nextOrders,
        summary: {
          ...prev.summary,
          accepted: computeAcceptedSummary(nextOrders),
          pendingCount: nextOrders.filter((o) => o.status === 'pending').length,
        },
      };
    });

    try {
      const res = await apiRequest(`/admin/orders/${orderId}/${action}`, {
        method: 'POST',
      });
      setFeedback(res.message);
      await loadAll(true);
    } catch (err) {
      setOrdersData(snapshot);
      setError(err.message || `Failed to ${action} order`);
    }
  };

  const handleAcceptAll = async () => {
    setError('');
    setFeedback('');
    const snapshot = ordersData;
    setActionLoading(true);

    setOrdersData((prev) => {
      if (!prev) return prev;
      const nextOrders = prev.orders.map((o) =>
        o.status === 'pending' ? { ...o, status: 'accepted' } : o
      );
      return {
        ...prev,
        orders: nextOrders,
        summary: {
          ...prev.summary,
          accepted: computeAcceptedSummary(nextOrders),
          pendingCount: 0,
        },
      };
    });

    try {
      const res = await apiRequest('/admin/orders/accept-all', {
        method: 'POST',
        body: JSON.stringify({ date: selectedDate }),
      });
      setFeedback(res.message);
      await loadAll(true);
    } catch (err) {
      setOrdersData(snapshot);
      setError(err.message || 'Failed to accept all pending orders');
    } finally {
      setActionLoading(false);
    }
  };

  const orders = ordersData?.orders || [];
  const pendingOrders = useMemo(
    () => orders.filter((o) => o.status === 'pending'),
    [orders]
  );
  const acceptedOrders = useMemo(
    () => orders.filter((o) => o.status === 'accepted'),
    [orders]
  );
  const gt = useMemo(
    () => ordersData?.summary?.accepted || computeAcceptedSummary(orders),
    [ordersData?.summary?.accepted, orders]
  );

  if (loading) {
    return <Spinner label="Loading Admin Orders..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8FAFD4]">
            Daily Operations
          </p>
          <h2 className="text-2xl font-bold tracking-tight text-[#F4F6FA] mt-0.5">
            Admin Orders &amp; Summary
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="mp-input px-3 py-1.5 rounded-xl text-sm"
          />
          <Button variant="secondary" size="sm" onClick={() => loadAll(true)}>
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </Button>
        </div>
      </div>

      {error && <Alert type="error">{error}</Alert>}
      {feedback && <Alert type="success">{feedback}</Alert>}

      {/* 1. Pending Requests */}
      <Card
        title={`Pending Requests (${pendingOrders.length})`}
        subtitle="Accept or reject incoming member orders"
        action={
          <Button
            size="sm"
            disabled={pendingOrders.length === 0 || actionLoading}
            loading={actionLoading}
            onClick={handleAcceptAll}
          >
            <CheckCheck className="w-4 h-4" />
            Accept All ({pendingOrders.length})
          </Button>
        }
      >
        {pendingOrders.length === 0 ? (
          <div className="py-6 text-center text-sm text-[#A8B3C4]">
            <Coffee className="w-7 h-7 mx-auto mb-1.5 text-[#8FAFD4]/50" />
            No pending requests for {selectedDate}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#FFFFFF14] text-[11px] font-semibold text-[#AAB7C8] uppercase tracking-wider">
                  <th className="py-2.5 pr-3">Order</th>
                  <th className="py-2.5 pr-3">Member</th>
                  <th className="py-2.5 pr-3">Tea</th>
                  <th className="py-2.5 pr-3">Gathiya</th>
                  <th className="py-2.5 pr-3">Wafers</th>
                  <th className="py-2.5 pr-3">Total</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#FFFFFF10]">
                {pendingOrders.map((o) => (
                  <tr key={o.id} className="hover:bg-[#FFFFFF05]">
                    <td className="py-3 pr-3 font-mono text-xs text-[#8FAFD4]">
                      #{String(o.id).padStart(3, '0')}
                    </td>
                    <td className="py-3 pr-3 font-semibold text-[#F4F6FA]">
                      {o.member_name}
                    </td>
                    <td className="py-3 pr-3 text-[#DCE3EC]">
                      {o.tea_price > 0 ? `₹${o.tea_price}` : 'None'}
                    </td>
                    <td className="py-3 pr-3 text-[#A8B3C4]">{o.gathiya_qty}</td>
                    <td className="py-3 pr-3 text-[#A8B3C4]">{o.wafers_qty}</td>
                    <td className="py-3 pr-3 font-bold text-[#DCE3EC]">
                      ₹{o.total_amount}
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex gap-1.5">
                        <Button
                          size="sm"
                          onClick={() => handleOrderAction(o.id, 'accept')}
                        >
                          <Check className="w-3.5 h-3.5" />
                          Accept
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => handleOrderAction(o.id, 'reject')}
                        >
                          <X className="w-3.5 h-3.5" />
                          Reject
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* 2. Single Accepted Orders & GT (Grand Total) Table */}
      <Card
        title="Accepted Orders"
        subtitle={`Date: ${selectedDate} · All accepted orders with Grand Total (GT)`}
        action={
          <div className="text-right">
            <span className="text-[11px] uppercase tracking-wider text-[#A8B3C4] block">
              GT
            </span>
            <span className="text-2xl font-bold tracking-tight text-[#55C99A]">
              ₹{gt.totalAmount}
            </span>
          </div>
        }
      >
        {acceptedOrders.length === 0 ? (
          <p className="text-sm text-[#A8B3C4] py-4">
            No accepted orders for {selectedDate} yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#FFFFFF14] text-[11px] font-semibold text-[#AAB7C8] uppercase tracking-wider">
                  <th className="py-2.5 pr-3">Order</th>
                  <th className="py-2.5 pr-3">Member</th>
                  <th className="py-2.5 pr-3">Tea</th>
                  <th className="py-2.5 pr-3">Gathiya</th>
                  <th className="py-2.5 pr-3">Wafers</th>
                  <th className="py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#FFFFFF10]">
                {acceptedOrders.map((o) => (
                  <tr key={o.id} className="hover:bg-[#FFFFFF05]">
                    <td className="py-2.5 pr-3 font-mono text-xs text-[#8FAFD4]">
                      #{String(o.id).padStart(3, '0')}
                    </td>
                    <td className="py-2.5 pr-3 font-semibold text-[#F4F6FA]">
                      {o.member_name}
                    </td>
                    <td className="py-2.5 pr-3 text-[#DCE3EC]">
                      {o.tea_price > 0 ? `₹${o.tea_price}` : 'None'}
                    </td>
                    <td className="py-2.5 pr-3 text-[#A8B3C4]">{o.gathiya_qty}</td>
                    <td className="py-2.5 pr-3 text-[#A8B3C4]">{o.wafers_qty}</td>
                    <td className="py-2.5 text-right font-bold text-[#DCE3EC]">
                      ₹{o.total_amount}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[#FFFFFF28] bg-[#101C30]/90 font-bold text-[#F4F6FA]">
                  <td className="py-3 pr-3 text-xs uppercase tracking-wider text-[#8FAFD4]">
                    GT
                  </td>
                  <td className="py-3 pr-3 text-xs text-[#A8B3C4]">
                    {gt.orderCount} orders
                  </td>
                  <td className="py-3 pr-3 text-xs text-[#DCE3EC]">
                    ₹10:{gt.tea10Count} &middot; ₹15:{gt.tea15Count} &middot; ₹20:{gt.tea20Count}
                  </td>
                  <td className="py-3 pr-3 text-[#F4F6FA]">{gt.gathiyaPackets}</td>
                  <td className="py-3 pr-3 text-[#F4F6FA]">{gt.wafersPackets}</td>
                  <td className="py-3 text-right text-base text-[#55C99A]">
                    ₹{gt.totalAmount}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
