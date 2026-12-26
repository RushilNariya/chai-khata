import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCheck,
  Coffee,
  Lock,
  RefreshCw,
  Unlock,
  X,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { getTodayIST } from '../utils/date';
import { Alert, Badge, Button, Card, Spinner } from '../components/ui/CommonUI';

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
  const [previousDays, setPreviousDays] = useState([]);
  const [selectedDate, setSelectedDate] = useState(() => getTodayIST());
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const loadAll = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [ord, hist] = await Promise.all([
          apiRequest(`/admin/orders?date=${encodeURIComponent(selectedDate)}`),
          apiRequest('/admin/day/history'),
        ]);
        setOrdersData(ord);
        setPreviousDays(hist.days || []);
        setError('');
      } catch (err) {
        if (!silent) setError(err.message || 'Failed to load admin dashboard');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [selectedDate]
  );

  useEffect(() => {
    loadAll(false);
    const onVisible = () => {
      if (!document.hidden) loadAll(true);
    };
    const interval = setInterval(() => {
      if (!document.hidden) loadAll(true);
    }, 5000);
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadAll]);

  const handleOrderAction = async (orderId, action) => {
    setError('');
    setFeedback('');
    const nextStatus = action === 'accept' ? 'accepted' : 'rejected';
    const snapshot = ordersData;

    // Optimistic UI update: immediately update status & cumulative summary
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

    // Optimistic UI update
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

  const handleCloseDay = async () => {
    if (
      !window.confirm(
        `Close account for ${selectedDate}? All accepted orders and balances will be preserved.`
      )
    ) {
      return;
    }
    setError('');
    setFeedback('');
    setActionLoading(true);
    try {
      const res = await apiRequest('/admin/day/close', {
        method: 'POST',
        body: JSON.stringify({ date: selectedDate }),
      });
      setFeedback(res.message);
      await loadAll(true);
    } catch (err) {
      setError(err.message || 'Failed to close day');
    } finally {
      setActionLoading(false);
    }
  };

  const handleReopenDay = async () => {
    setError('');
    setFeedback('');
    setActionLoading(true);
    try {
      const res = await apiRequest('/admin/day/reopen', {
        method: 'POST',
        body: JSON.stringify({ date: selectedDate }),
      });
      setFeedback(res.message);
      await loadAll(true);
    } catch (err) {
      setError(err.message || 'Failed to reopen day');
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return <Spinner label="Loading Admin Orders..." />;
  }

  const orders = ordersData?.orders || [];
  const pendingOrders = orders.filter((o) => o.status === 'pending');
  const acceptedOrders = orders.filter((o) => o.status === 'accepted');
  const acceptedSummary = ordersData?.summary?.accepted || computeAcceptedSummary(orders);
  const dayClosed = ordersData?.dayStatus === 'closed';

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
          {dayClosed ? (
            <Button
              variant="secondary"
              size="sm"
              loading={actionLoading}
              onClick={handleReopenDay}
            >
              <Unlock className="w-3.5 h-3.5" />
              Reopen Day
            </Button>
          ) : (
            <Button
              variant="danger"
              size="sm"
              loading={actionLoading}
              onClick={handleCloseDay}
            >
              <Lock className="w-3.5 h-3.5" />
              Close Today&apos;s Account
            </Button>
          )}
        </div>
      </div>

      {error && <Alert type="error">{error}</Alert>}
      {feedback && <Alert type="success">{feedback}</Alert>}
      {dayClosed && (
        <Alert type="warning">
          Account for <strong>{selectedDate}</strong> is closed. All accepted orders and balances are preserved.
        </Alert>
      )}

      {/* 1. Pending Requests */}
      <Card
        title={`Pending Requests (${pendingOrders.length})`}
        subtitle="Accept or reject incoming member orders"
        action={
          <Button
            size="sm"
            disabled={pendingOrders.length === 0 || actionLoading || dayClosed}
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
                          disabled={dayClosed}
                          onClick={() => handleOrderAction(o.id, 'accept')}
                        >
                          <Check className="w-3.5 h-3.5" />
                          Accept
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={dayClosed}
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

      {/* 2. Cumulative Daily Summary (ALL Accepted Orders for Selected Date) */}
      <Card
        title="Today's Cumulative Accepted Summary"
        subtitle={`All accepted orders for ${selectedDate} (${acceptedSummary.orderCount} orders)`}
        action={
          <div className="text-right">
            <span className="text-[11px] uppercase tracking-wider text-[#A8B3C4] block">
              Grand Total
            </span>
            <span className="text-2xl font-bold tracking-tight text-[#55C99A]">
              ₹{acceptedSummary.totalAmount}
            </span>
          </div>
        }
      >
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-5">
          {[
            { label: '₹10 Tea', value: `${acceptedSummary.tea10Count} cups` },
            { label: '₹15 Tea', value: `${acceptedSummary.tea15Count} cups` },
            { label: '₹20 Tea', value: `${acceptedSummary.tea20Count} cups` },
            { label: 'Gathiya (₹5)', value: `${acceptedSummary.gathiyaPackets} pkts` },
            { label: 'Wafers (₹5)', value: `${acceptedSummary.wafersPackets} pkts` },
          ].map((tile) => (
            <div
              key={tile.label}
              className="p-3 rounded-xl bg-[#101C30]/80 border border-[#FFFFFF18]"
            >
              <p className="text-[11px] uppercase tracking-wider text-[#A8B3C4]">
                {tile.label}
              </p>
              <p className="text-lg font-bold text-[#F4F6FA] mt-0.5">{tile.value}</p>
            </div>
          ))}
        </div>

        {acceptedOrders.length === 0 ? (
          <p className="text-sm text-[#A8B3C4]">No accepted orders for {selectedDate} yet.</p>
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
                    <td className="py-2.5 text-right font-bold text-[#55C99A]">
                      ₹{o.total_amount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* 3. Previous Daily Summaries */}
      <Card
        title="Previous Daily Summaries"
        subtitle="Click any date to inspect its preserved orders"
      >
        {previousDays.length === 0 ? (
          <p className="text-sm text-[#A8B3C4]">No previous daily summaries yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#FFFFFF14] text-[11px] font-semibold text-[#AAB7C8] uppercase tracking-wider">
                  <th className="py-2.5 pr-3">Date</th>
                  <th className="py-2.5 pr-3">Orders</th>
                  <th className="py-2.5 pr-3">Tea (10/15/20)</th>
                  <th className="py-2.5 pr-3">Snacks (G/W)</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#FFFFFF10]">
                {previousDays.map((d) => (
                  <tr
                    key={d.orderDate}
                    onClick={() => setSelectedDate(d.orderDate)}
                    className="hover:bg-[#FFFFFF08] cursor-pointer transition-colors"
                  >
                    <td className="py-2.5 pr-3 font-mono text-xs text-[#8FAFD4]">
                      {d.orderDate}
                    </td>
                    <td className="py-2.5 pr-3 text-[#F4F6FA]">{d.acceptedCount}</td>
                    <td className="py-2.5 pr-3 text-[#A8B3C4]">
                      {d.tea10Count} / {d.tea15Count} / {d.tea20Count}
                    </td>
                    <td className="py-2.5 pr-3 text-[#A8B3C4]">
                      {d.gathiyaPackets} / {d.wafersPackets}
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge tone={d.dayStatus === 'closed' ? 'platinum' : 'success'}>
                        {d.dayStatus}
                      </Badge>
                    </td>
                    <td className="py-2.5 text-right font-bold text-[#DCE3EC]">
                      ₹{d.totalAmount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
