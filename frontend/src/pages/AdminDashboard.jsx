import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCheck, Coffee, Edit3, RefreshCw, X } from 'lucide-react';
import { apiRequest } from '../api/client';
import { formatTimeIST, getTodayIST } from '../utils/date';
import { Alert, Badge, Button, Card, Spinner } from '../components/ui/CommonUI';

function summarizeOrders(list) {
  return {
    orderCount: list.length,
    tea10Count: list.filter((o) => o.tea_price === 10).length,
    tea15Count: list.filter((o) => o.tea_price === 15).length,
    tea20Count: list.filter((o) => o.tea_price === 20).length,
    gathiyaPackets: list.reduce((s, o) => s + Number(o.gathiya_qty), 0),
    wafersPackets: list.reduce((s, o) => s + Number(o.wafers_qty), 0),
    totalAmount: list.reduce((s, o) => s + Number(o.total_amount), 0),
  };
}

function computeAcceptedSummary(orders) {
  return summarizeOrders(orders.filter((o) => o.status === 'accepted'));
}

function MobileOrderSummaryBox({ label, summary, tone = 'success' }) {
  const accentColor = tone === 'warning' ? 'text-[#D99A35]' : 'text-[#269B70]';
  const boxBg =
    tone === 'warning'
      ? 'bg-[#D99A35]/8 border-[#D99A35]/28'
      : 'bg-[#DCE8F5]/45 border-[#DCE8F5]';
  return (
    <div className={`p-3.5 rounded-xl border ${boxBg} space-y-2.5`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-[#142B4A]">
          {label} ({summary.orderCount} orders)
        </span>
        <span className={`text-base font-bold tabular-nums ${accentColor}`}>
          ₹{summary.totalAmount}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="p-2 rounded-lg bg-white/85 border border-[#E4EAF2]">
          <span className="block text-[10px] text-[#748197]">₹10 Tea</span>
          <span className="text-sm font-bold text-[#142B4A] tabular-nums">{summary.tea10Count}</span>
        </div>
        <div className="p-2 rounded-lg bg-white/85 border border-[#E4EAF2]">
          <span className="block text-[10px] text-[#748197]">₹15 Tea</span>
          <span className="text-sm font-bold text-[#142B4A] tabular-nums">{summary.tea15Count}</span>
        </div>
        <div className="p-2 rounded-lg bg-white/85 border border-[#E4EAF2]">
          <span className="block text-[10px] text-[#748197]">₹20 Tea</span>
          <span className="text-sm font-bold text-[#142B4A] tabular-nums">{summary.tea20Count}</span>
        </div>
        <div className="p-2 rounded-lg bg-white/85 border border-[#E4EAF2]">
          <span className="block text-[10px] text-[#748197]">Gathiya</span>
          <span className="text-sm font-bold text-[#142B4A] tabular-nums">{summary.gathiyaPackets} pkt</span>
        </div>
        <div className="p-2 rounded-lg bg-white/85 border border-[#E4EAF2]">
          <span className="block text-[10px] text-[#748197]">Wafers</span>
          <span className="text-sm font-bold text-[#142B4A] tabular-nums">{summary.wafersPackets} pkt</span>
        </div>
        <div className="p-2 rounded-lg bg-white/85 border border-[#E4EAF2]">
          <span className="block text-[10px] text-[#748197]">Total</span>
          <span className={`text-sm font-bold tabular-nums ${accentColor}`}>₹{summary.totalAmount}</span>
        </div>
      </div>
    </div>
  );
}

export function AdminDashboard() {
  const [ordersData, setOrdersData] = useState(null);
  const [pinResets, setPinResets] = useState([]);
  const [pinResetBusyId, setPinResetBusyId] = useState(null);
  const [selectedDate, setSelectedDate] = useState(() => getTodayIST());
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [adjustOrder, setAdjustOrder] = useState(null);
  const [propTeaPrice, setPropTeaPrice] = useState(10);
  const [propGathiyaQty, setPropGathiyaQty] = useState(0);
  const [propWafersQty, setPropWafersQty] = useState(0);
  const [propExplanation, setPropExplanation] = useState('');
  const [propReplaceExisting, setPropReplaceExisting] = useState(false);
  const [propSubmitting, setPropSubmitting] = useState(false);
  const syncVersionRef = useRef(null);

  const loadAll = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [ord, resets] = await Promise.all([
          apiRequest(`/admin/orders?date=${encodeURIComponent(selectedDate)}`),
          apiRequest('/admin/pin-resets').catch(() => ({ requests: [] })),
        ]);
        setOrdersData(ord);
        setPinResets(resets?.requests || []);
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

  const handlePinResetAction = async (reqItem, action) => {
    setError('');
    setFeedback('');
    setPinResetBusyId(reqItem.id);
    try {
      const res = await apiRequest(`/admin/pin-resets/${reqItem.id}/${action}`, {
        method: 'POST',
      });
      setFeedback(res.message);
      await loadAll(true);
    } catch (err) {
      setError(err.message || `Failed to ${action} Forgot PIN request`);
    } finally {
      setPinResetBusyId(null);
    }
  };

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
    const onNotifNav = () => {
      loadAll(true);
    };
    window.addEventListener('focus', onVisible);
    window.addEventListener('ck:notification-nav', onNotifNav);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('ck:notification-nav', onNotifNav);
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

  const openAdjustModal = (order, replaceExisting = false) => {
    setAdjustOrder(order);
    setPropTeaPrice(Number(order.tea_price));
    setPropGathiyaQty(Number(order.gathiya_qty));
    setPropWafersQty(Number(order.wafers_qty));
    setPropExplanation('');
    setPropReplaceExisting(replaceExisting);
  };

  const handleSubmitAdjustment = async (e) => {
    e.preventDefault();
    if (!adjustOrder) return;
    setError('');
    setFeedback('');
    setPropSubmitting(true);
    try {
      const res = await apiRequest(`/admin/orders/${adjustOrder.id}/adjustments`, {
        method: 'POST',
        body: JSON.stringify({
          tea_price: propTeaPrice,
          gathiya_qty: propGathiyaQty,
          wafers_qty: propWafersQty,
          explanation: propExplanation,
          replaceExisting: propReplaceExisting,
        }),
      });
      setFeedback(res.message || 'Adjustment proposal sent for Member approval.');
      setAdjustOrder(null);
      await loadAll(true);
    } catch (err) {
      setError(err.message || 'Failed to submit adjustment proposal');
    } finally {
      setPropSubmitting(false);
    }
  };

  const handleCancelProposal = async (proposalId) => {
    setError('');
    setFeedback('');
    try {
      const res = await apiRequest(`/admin/adjustments/${proposalId}/cancel`, {
        method: 'POST',
      });
      setFeedback(res.message || 'Adjustment proposal cancelled.');
      await loadAll(true);
    } catch (err) {
      setError(err.message || 'Failed to cancel proposal');
    }
  };

  const orders = ordersData?.orders || [];
  const pendingOrders = useMemo(
    () => orders.filter((o) => o.status === 'pending'),
    [orders]
  );
  const pendingGt = useMemo(
    () => summarizeOrders(pendingOrders),
    [pendingOrders]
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
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#385B83]">
            Daily Operations
          </p>
          <h2 className="text-2xl font-bold tracking-tight text-[#142B4A] mt-0.5">
            Admin Orders &amp; Summary
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="lg-input px-3 py-1.5 rounded-xl text-sm"
          />
          <Button variant="secondary" size="sm" onClick={() => loadAll(true)}>
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </Button>
        </div>
      </div>

      {error && <Alert type="error">{error}</Alert>}
      {feedback && <Alert type="success">{feedback}</Alert>}

      {pinResets.length > 0 && (
        <Card
          glass
          elevated
          title={`Forgot PIN Requests (${pinResets.length})`}
          subtitle="Approve so the member can set a new PIN on the login screen"
        >
          <div className="space-y-2.5">
            {pinResets.map((pr) => {
              const busy = pinResetBusyId === pr.id;
              return (
                <div
                  key={pr.id}
                  className="p-3.5 rounded-xl bg-[#D99A35]/8 border border-[#D99A35]/30 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <p className="font-semibold text-sm text-[#17263B]">
                      {pr.member_name}
                    </p>
                    <p className="text-xs text-[#748197]">
                      Requested a PIN reset
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      loading={busy}
                      onClick={() => handlePinResetAction(pr, 'approve')}
                    >
                      <Check className="w-3.5 h-3.5" />
                      Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={busy}
                      onClick={() => handlePinResetAction(pr, 'reject')}
                    >
                      <X className="w-3.5 h-3.5" />
                      Reject
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* 1. Pending Requests */}
      <Card
        elevated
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
          <div className="py-6 text-center text-sm text-[#748197]">
            <Coffee className="w-7 h-7 mx-auto mb-1.5 text-[#385B83]/45" />
            No pending requests for {selectedDate}.
          </div>
        ) : (
          <>
            <div className="space-y-2.5 md:hidden">
              {pendingOrders.map((o) => (
                <div
                  key={o.id}
                  className="p-3.5 rounded-xl bg-[#F5F8FC] border border-[#E4EAF2] space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-xs text-[#385B83] mr-2">
                        #{String(o.id).padStart(3, '0')}
                      </span>
                      <span className="font-semibold text-sm text-[#17263B]">
                        {o.member_name}
                      </span>
                      {o.created_at && (
                        <span className="ml-2 text-[11px] text-[#748197]">
                          {formatTimeIST(o.created_at)}
                        </span>
                      )}
                    </div>
                    <span className="font-bold text-sm text-[#142B4A] tabular-nums">
                      ₹{o.total_amount}
                    </span>
                  </div>
                  <p className="text-xs text-[#748197]">
                    {o.tea_price > 0 ? `₹${o.tea_price} Tea` : 'No Tea'} · Gathiya: {o.gathiya_qty} · Wafers: {o.wafers_qty}
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <Button
                      size="sm"
                      onClick={() => handleOrderAction(o.id, 'accept')}
                      className="w-full"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Accept
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openAdjustModal(o)}
                      className="w-full"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Adjust
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => handleOrderAction(o.id, 'reject')}
                      className="w-full"
                    >
                      <X className="w-3.5 h-3.5" />
                      Reject
                    </Button>
                  </div>
                </div>
              ))}
              <MobileOrderSummaryBox
                label="Pending Summary (GT)"
                summary={pendingGt}
                tone="warning"
              />
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#E4EAF2] text-[11px] font-semibold text-[#385B83] uppercase tracking-wider">
                    <th className="py-2.5 pr-3">Order</th>
                    <th className="py-2.5 pr-3">Member</th>
                    <th className="py-2.5 pr-3">Tea</th>
                    <th className="py-2.5 pr-3">Gathiya</th>
                    <th className="py-2.5 pr-3">Wafers</th>
                    <th className="py-2.5 pr-3">Total</th>
                    <th className="py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4EAF2]">
                  {pendingOrders.map((o) => (
                    <tr key={o.id} className="hover:bg-[#F5F8FC]">
                      <td className="py-3 pr-3 font-mono text-xs text-[#385B83]">
                        #{String(o.id).padStart(3, '0')}
                      </td>
                      <td className="py-3 pr-3 font-semibold text-[#17263B]">
                        <span>{o.member_name}</span>
                        {o.created_at && (
                          <span className="block text-[11px] font-normal text-[#748197]">
                            {formatTimeIST(o.created_at)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-3 text-[#17263B]">
                        {o.tea_price > 0 ? `₹${o.tea_price}` : 'None'}
                      </td>
                      <td className="py-3 pr-3 text-[#748197]">{o.gathiya_qty}</td>
                      <td className="py-3 pr-3 text-[#748197]">{o.wafers_qty}</td>
                      <td className="py-3 pr-3 font-bold text-[#142B4A] tabular-nums">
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
                            variant="secondary"
                            size="sm"
                            onClick={() => openAdjustModal(o)}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Adjust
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
                <tfoot>
                  <tr className="border-t-2 border-[#D99A35]/30 bg-[#D99A35]/6 font-bold text-[#142B4A]">
                    <td className="py-3 pr-3 text-xs uppercase tracking-wider text-[#D99A35]">
                      GT
                    </td>
                    <td className="py-3 pr-3 text-xs text-[#748197]">
                      {pendingGt.orderCount} pending
                    </td>
                    <td className="py-3 pr-3 text-xs text-[#17263B]">
                      ₹10:{pendingGt.tea10Count} &middot; ₹15:{pendingGt.tea15Count} &middot; ₹20:{pendingGt.tea20Count}
                    </td>
                    <td className="py-3 pr-3 tabular-nums">{pendingGt.gathiyaPackets}</td>
                    <td className="py-3 pr-3 tabular-nums">{pendingGt.wafersPackets}</td>
                    <td className="py-3 pr-3 text-base text-[#D99A35] tabular-nums">
                      ₹{pendingGt.totalAmount}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </Card>

      {/* 2. Single Accepted Orders & GT (Grand Total) Table */}
      <Card
        elevated
        title="Accepted Orders"
        subtitle={`Date: ${selectedDate} · All accepted orders with Grand Total (GT)`}
        action={
          <div className="text-right">
            <span className="text-[11px] uppercase tracking-wider text-[#748197] block">
              GT
            </span>
            <span className="text-2xl font-bold tracking-tight text-[#269B70] tabular-nums">
              ₹{gt.totalAmount}
            </span>
          </div>
        }
      >
        {acceptedOrders.length === 0 ? (
          <p className="text-sm text-[#748197] py-4">
            No accepted orders for {selectedDate} yet.
          </p>
        ) : (
          <>
            <div className="space-y-2.5 md:hidden">
              {acceptedOrders.map((o) => (
                <div
                  key={o.id}
                  className="p-3 rounded-xl bg-[#F5F8FC] border border-[#E4EAF2] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-[#385B83]">
                        #{String(o.id).padStart(3, '0')}
                      </span>
                      <span className="font-semibold text-sm text-[#17263B] truncate">
                        {o.member_name}
                      </span>
                      {o.created_at && (
                        <span className="text-[11px] text-[#748197] shrink-0">
                          {formatTimeIST(o.created_at)}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#748197] mt-0.5">
                      {o.tea_price > 0 ? `₹${o.tea_price} Tea` : 'No Tea'} · Gathiya {o.gathiya_qty} · Wafers {o.wafers_qty}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-bold text-sm text-[#142B4A] tabular-nums">
                      ₹{o.total_amount}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openAdjustModal(o)}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
              <MobileOrderSummaryBox
                label="Accepted Summary (GT)"
                summary={gt}
                tone="success"
              />
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#E4EAF2] text-[11px] font-semibold text-[#385B83] uppercase tracking-wider">
                    <th className="py-2.5 pr-3">Order</th>
                    <th className="py-2.5 pr-3">Member</th>
                    <th className="py-2.5 pr-3">Tea</th>
                    <th className="py-2.5 pr-3">Gathiya</th>
                    <th className="py-2.5 pr-3">Wafers</th>
                    <th className="py-2.5 pr-3">Amount</th>
                    <th className="py-2.5 text-right">Adjust</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4EAF2]">
                  {acceptedOrders.map((o) => (
                    <tr key={o.id} className="hover:bg-[#F5F8FC]">
                      <td className="py-2.5 pr-3 font-mono text-xs text-[#385B83]">
                        #{String(o.id).padStart(3, '0')}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-[#17263B]">
                        <span>{o.member_name}</span>
                        {o.created_at && (
                          <span className="block text-[11px] font-normal text-[#748197]">
                            {formatTimeIST(o.created_at)}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-[#17263B]">
                        {o.tea_price > 0 ? `₹${o.tea_price}` : 'None'}
                      </td>
                      <td className="py-2.5 pr-3 text-[#748197]">{o.gathiya_qty}</td>
                      <td className="py-2.5 pr-3 text-[#748197]">{o.wafers_qty}</td>
                      <td className="py-2.5 pr-3 font-bold text-[#142B4A] tabular-nums">
                        ₹{o.total_amount}
                      </td>
                      <td className="py-2.5 text-right">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openAdjustModal(o)}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Adjust
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-[#DCE8F5] bg-[#F5F8FC] font-bold text-[#142B4A]">
                    <td className="py-3 pr-3 text-xs uppercase tracking-wider text-[#385B83]">
                      GT
                    </td>
                    <td className="py-3 pr-3 text-xs text-[#748197]">
                      {gt.orderCount} orders
                    </td>
                    <td className="py-3 pr-3 text-xs text-[#17263B]">
                      ₹10:{gt.tea10Count} &middot; ₹15:{gt.tea15Count} &middot; ₹20:{gt.tea20Count}
                    </td>
                    <td className="py-3 pr-3 text-[#142B4A] tabular-nums">{gt.gathiyaPackets}</td>
                    <td className="py-3 pr-3 text-[#142B4A] tabular-nums">{gt.wafersPackets}</td>
                    <td className="py-3 pr-3 text-base text-[#269B70] tabular-nums">
                      ₹{gt.totalAmount}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </Card>

      {/* 3. Order Adjustment Proposals & History */}
      {(ordersData?.adjustments || []).length > 0 && (
        <Card
          elevated
          title="Order Adjustment Proposals"
          subtitle="Member approval status and audit history for order adjustments"
        >
          <div className="space-y-2.5">
            {(ordersData?.adjustments || []).map((p) => {
              const matchingOrder = (ordersData?.orders || []).find((o) => o.id === p.order_id);
              return (
                <div
                  key={p.id}
                  className="p-3.5 rounded-xl bg-[#F5F8FC] border border-[#E4EAF2] space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#385B83]">
                        Order #{String(p.order_id).padStart(3, '0')} · v{p.version}
                      </span>
                      <span className="font-semibold text-sm text-[#17263B]">
                        {p.member_name}
                      </span>
                      <Badge
                        tone={
                          p.status === 'pending'
                            ? 'warning'
                            : p.status === 'accepted'
                              ? 'success'
                              : p.status === 'rejected'
                                ? 'error'
                                : 'neutral'
                        }
                      >
                        {p.status === 'pending' ? 'Awaiting Member Approval' : p.status}
                      </Badge>
                    </div>
                    <span className="text-[11px] text-[#748197]">
                      {p.order_date} · {formatTimeIST(p.created_at)}
                    </span>
                  </div>
                  <p className="text-xs text-[#17263B]">
                    Original: ₹{p.orig_total_amount} ({p.orig_tea_price > 0 ? `₹${p.orig_tea_price} Tea` : 'No Tea'}, G:{p.orig_gathiya_qty}, W:{p.orig_wafers_qty}) → Proposed: <strong>₹{p.prop_total_amount}</strong> ({p.prop_tea_price > 0 ? `₹${p.prop_tea_price} Tea` : 'No Tea'}, G:{p.prop_gathiya_qty}, W:{p.prop_wafers_qty})
                  </p>
                  <p className="text-xs text-[#748197]">
                    Explanation: {p.explanation}
                  </p>
                  {p.status === 'pending' && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {matchingOrder && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => openAdjustModal(matchingOrder, true)}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Replace Proposal
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => handleCancelProposal(p.id)}
                      >
                        <X className="w-3.5 h-3.5" />
                        Cancel Proposal
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Order Adjustment Modal */}
      {adjustOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#142B4A]/35 backdrop-blur-xs">
          <div className="w-full max-w-md">
            <Card
              className="lg-3d-card !border-[#DCE8F5]"
              title={
                propReplaceExisting
                  ? `Replace Proposal for Order #${String(adjustOrder.id).padStart(3, '0')}`
                  : `Propose Adjustment for Order #${String(adjustOrder.id).padStart(3, '0')}`
              }
              subtitle={`${adjustOrder.member_name} · Current Total: ₹${adjustOrder.total_amount}`}
            >
              <form onSubmit={handleSubmitAdjustment} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[#748197] mb-1.5">
                    Proposed Tea
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {[0, 10, 15, 20].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setPropTeaPrice(v)}
                        className={`py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                          propTeaPrice === v
                            ? 'lg-btn-navy border-transparent'
                            : 'bg-[#F5F8FC] text-[#17263B] border-[#E4EAF2]'
                        }`}
                      >
                        {v === 0 ? 'None' : `₹${v}`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-[#748197] mb-1.5">
                      Gathiya (₹5)
                    </label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[0, 1, 2, 3].map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => setPropGathiyaQty(q)}
                          className={`py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                            propGathiyaQty === q
                              ? 'lg-btn-navy border-transparent'
                              : 'bg-[#F5F8FC] text-[#17263B] border-[#E4EAF2]'
                          }`}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-[#748197] mb-1.5">
                      Wafers (₹5)
                    </label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[0, 1, 2, 3].map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => setPropWafersQty(q)}
                          className={`py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                            propWafersQty === q
                              ? 'lg-btn-navy border-transparent'
                              : 'bg-[#F5F8FC] text-[#17263B] border-[#E4EAF2]'
                          }`}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-[#F5F8FC] border border-[#DCE8F5] flex items-center justify-between text-xs">
                  <span className="text-[#748197]">Proposed Final Amount</span>
                  <span className="font-bold text-sm text-[#142B4A] tabular-nums">
                    ₹{propTeaPrice + propGathiyaQty * 5 + propWafersQty * 5}
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[#748197] mb-1.5">
                    Mandatory Explanation
                  </label>
                  <textarea
                    rows={2}
                    required
                    minLength={3}
                    value={propExplanation}
                    onChange={(e) => setPropExplanation(e.target.value)}
                    placeholder="e.g. Shopkeeper only had 1 wafer packet left"
                    className="lg-input w-full px-3 py-2 rounded-xl text-sm"
                  />
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button type="submit" loading={propSubmitting} className="flex-1">
                    Send for Member Approval
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setAdjustOrder(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
