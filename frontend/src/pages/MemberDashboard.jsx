import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Edit3,
  PlusCircle,
  Trash2,
  Wallet,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { Button, Card, Spinner, Alert, Badge } from '../components/ui/CommonUI';

const TEA_OPTIONS = [
  { value: 0, label: 'No Tea', priceText: '₹0' },
  { value: 10, label: 'Regular', priceText: '₹10' },
  { value: 15, label: 'Special', priceText: '₹15' },
  { value: 20, label: 'Large', priceText: '₹20' },
];

const SNACK_QTYS = [0, 1, 2, 3];

export function MemberDashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [teaPrice, setTeaPrice] = useState(10);
  const [gathiyaQty, setGathiyaQty] = useState(0);
  const [wafersQty, setWafersQty] = useState(0);
  const [editingOrderId, setEditingOrderId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [historyLimit, setHistoryLimit] = useState(10);
  const syncVersionRef = useRef(null);

  const loadDashboard = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiRequest('/member/dashboard');
      setData(res);
      if (res.syncVersion !== undefined) {
        syncVersionRef.current = res.syncVersion;
      }
      setError('');
    } catch (err) {
      if (!silent) setError(err.message || 'Failed to load dashboard');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const checkSyncAndRefresh = useCallback(async () => {
    try {
      const sync = await apiRequest('/sync/version');
      if (sync.syncVersion !== syncVersionRef.current) {
        await loadDashboard(true);
      }
    } catch {
      // Ignore transient network errors during background sync check
    }
  }, [loadDashboard]);

  useEffect(() => {
    loadDashboard(false);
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
  }, [loadDashboard, checkSyncAndRefresh]);

  const calculatedTotal = teaPrice + gathiyaQty * 5 + wafersQty * 5;
  const todayOrders = data?.summary?.todayOrders || [];
  const pendingOrders = useMemo(
    () => todayOrders.filter((o) => o.status === 'pending'),
    [todayOrders]
  );
  const orderHistory = data?.orderHistory || [];
  const visibleHistory = useMemo(
    () => orderHistory.slice(0, historyLimit),
    [orderHistory, historyLimit]
  );

  const startEditing = (ord) => {
    if (ord.status !== 'pending') return;
    setTeaPrice(ord.tea_price);
    setGathiyaQty(ord.gathiya_qty);
    setWafersQty(ord.wafers_qty);
    setEditingOrderId(ord.id);
    setFeedback('');
    setError('');
  };

  const resetForm = () => {
    setTeaPrice(10);
    setGathiyaQty(0);
    setWafersQty(0);
    setEditingOrderId(null);
  };

  const handleSubmitOrder = async (e) => {
    e.preventDefault();
    setError('');
    setFeedback('');

    if (calculatedTotal <= 0) {
      setError('Select at least one item (Tea, Gathiya, or Wafers).');
      return;
    }

    setSubmitting(true);
    try {
      if (editingOrderId) {
        const res = await apiRequest(`/orders/${editingOrderId}`, {
          method: 'PUT',
          body: JSON.stringify({
            tea_price: teaPrice,
            gathiya_qty: gathiyaQty,
            wafers_qty: wafersQty,
          }),
        });
        setFeedback(`Updated Order #${String(res.order.id).padStart(3, '0')}`);
        resetForm();
      } else {
        const idempotencyKey =
          typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random()}`;
        const res = await apiRequest('/orders', {
          method: 'POST',
          headers: { 'Idempotency-Key': idempotencyKey },
          body: JSON.stringify({
            tea_price: teaPrice,
            gathiya_qty: gathiyaQty,
            wafers_qty: wafersQty,
          }),
        });
        setFeedback(
          `Order #${String(res.order.id).padStart(3, '0')} submitted (₹${res.order.total_amount})`
        );
        resetForm();
      }
      await loadDashboard(true);
    } catch (err) {
      setError(err.message || 'Failed to save order');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelOrder = async (orderId) => {
    setError('');
    setFeedback('');
    // Optimistic removal
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        summary: {
          ...prev.summary,
          todayOrders: (prev.summary.todayOrders || []).filter((o) => o.id !== orderId),
        },
        orderHistory: (prev.orderHistory || []).filter((o) => o.id !== orderId),
      };
    });

    try {
      await apiRequest(`/orders/${orderId}`, { method: 'DELETE' });
      setFeedback(`Cancelled Order #${String(orderId).padStart(3, '0')}`);
      if (editingOrderId === orderId) resetForm();
    } catch (err) {
      setError(err.message || 'Failed to cancel order');
      await loadDashboard(true);
    }
  };

  if (loading) {
    return <Spinner label="Loading your Chai Khata..." />;
  }

  return (
    <div className="space-y-5">
      {/* 1. My Current Outstanding Amount */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#8FAFD4]">
              My Current Outstanding
            </p>
            <p className="text-4xl font-bold tracking-tight text-[#F4F6FA] mt-1">
              ₹{data?.summary?.currentOutstanding ?? 0}
            </p>
            <p className="text-xs text-[#A8B3C4] mt-1.5">
              Previous: ₹{data?.summary?.openingBalance ?? 0} &middot; New Accepted: ₹
              {data?.summary?.newAcceptedExpenses ?? 0} &middot; Today Accepted: ₹
              {data?.summary?.todayAcceptedTotal ?? 0}
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-[#FFFFFF0A] border border-[#FFFFFF18] flex items-center justify-center text-[#55C99A]">
            <Wallet className="w-6 h-6" strokeWidth={1.8} />
          </div>
        </div>
      </Card>

      {error && <Alert type="error">{error}</Alert>}
      {feedback && <Alert type="success">{feedback}</Alert>}

      {/* 2. Give Order (Multiple orders per day supported) */}
      <Card
        title={
          editingOrderId
            ? `Edit Pending Order #${String(editingOrderId).padStart(3, '0')}`
            : 'Give Order'
        }
        subtitle={`Date: ${data?.summary?.todayOrderDate} · Submit as many orders as you need`}
      >
        <form onSubmit={handleSubmitOrder} className="space-y-5">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#AAB7C8] mb-2">
                Tea
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {TEA_OPTIONS.map((opt) => {
                  const selected = teaPrice === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setTeaPrice(opt.value)}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        selected
                          ? 'mp-btn-platinum border-transparent'
                          : 'bg-[#101C30]/75 text-[#F4F6FA] border-[#FFFFFF1A] hover:border-[#8FAFD4]/50'
                      }`}
                    >
                      <div className="text-base font-bold">{opt.priceText}</div>
                      <div
                        className={`text-[11px] ${
                          selected ? 'text-[#080F1E]/80 font-medium' : 'text-[#A8B3C4]'
                        }`}
                      >
                        {opt.label}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#AAB7C8] mb-2">
                  Gathiya (₹5 / pkt)
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {SNACK_QTYS.map((qty) => (
                    <button
                      key={qty}
                      type="button"
                      onClick={() => setGathiyaQty(qty)}
                      className={`py-2.5 rounded-xl border text-sm font-semibold transition-all cursor-pointer ${
                        gathiyaQty === qty
                          ? 'mp-btn-platinum border-transparent'
                          : 'bg-[#101C30]/75 text-[#DCE3EC] border-[#FFFFFF1A]'
                      }`}
                    >
                      {qty}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#AAB7C8] mb-2">
                  Wafers (₹5 / pkt)
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {SNACK_QTYS.map((qty) => (
                    <button
                      key={qty}
                      type="button"
                      onClick={() => setWafersQty(qty)}
                      className={`py-2.5 rounded-xl border text-sm font-semibold transition-all cursor-pointer ${
                        wafersQty === qty
                          ? 'mp-btn-platinum border-transparent'
                          : 'bg-[#101C30]/75 text-[#DCE3EC] border-[#FFFFFF1A]'
                      }`}
                    >
                      {qty}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[#FFFFFF14]">
              <div>
                <p className="text-[11px] text-[#A8B3C4] uppercase tracking-wider">
                  Order Total
                </p>
                <p className="text-2xl font-bold text-[#F4F6FA]">₹{calculatedTotal}</p>
              </div>
              <div className="flex gap-2">
                {editingOrderId && (
                  <Button variant="secondary" onClick={resetForm}>
                    Cancel Edit
                  </Button>
                )}
                <Button type="submit" loading={submitting} size="lg">
                  <PlusCircle className="w-4 h-4" />
                  {editingOrderId ? 'Save Changes' : 'Give Order'}
                </Button>
              </div>
            </div>
          </form>
      </Card>

      {/* 3. My Pending Orders */}
      {pendingOrders.length > 0 && (
        <Card
          title={`My Pending Orders (${pendingOrders.length})`}
          subtitle="Waiting for Admin approval — editable or cancellable"
        >
          <div className="space-y-2.5">
            {pendingOrders.map((ord) => (
              <div
                key={ord.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#101C30]/80 border border-[#E8B45B]/25"
              >
                <div className="flex items-center gap-3">
                  <Clock className="w-4 h-4 text-[#E8B45B] shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-[#F4F6FA]">
                      #{String(ord.id).padStart(3, '0')} &middot;{' '}
                      {ord.tea_price > 0 ? `₹${ord.tea_price} Tea` : 'No Tea'}
                      {ord.gathiya_qty > 0 ? ` + ${ord.gathiya_qty} Gathiya` : ''}
                      {ord.wafers_qty > 0 ? ` + ${ord.wafers_qty} Wafers` : ''}
                    </p>
                    <p className="text-xs text-[#A8B3C4]">
                      Total: <strong className="text-[#DCE3EC]">₹{ord.total_amount}</strong>
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onClick={() => startEditing(ord)}>
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => handleCancelOrder(ord.id)}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Cancel
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* 4. My Accepted / Rejected Order History */}
      <Card title="My Order History" subtitle="All your submitted orders">
        {orderHistory.length === 0 ? (
          <p className="text-sm text-[#A8B3C4] py-4">No orders submitted yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#FFFFFF14] text-[11px] font-semibold text-[#AAB7C8] uppercase tracking-wider">
                  <th className="py-2.5 pr-3">Order</th>
                  <th className="py-2.5 pr-3">Date</th>
                  <th className="py-2.5 pr-3">Tea</th>
                  <th className="py-2.5 pr-3">Gathiya</th>
                  <th className="py-2.5 pr-3">Wafers</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#FFFFFF10]">
                {visibleHistory.map((ord) => {
                  const tone =
                    ord.status === 'accepted'
                      ? 'success'
                      : ord.status === 'rejected'
                        ? 'danger'
                        : 'warning';
                  return (
                    <tr key={ord.id} className="hover:bg-[#FFFFFF05]">
                      <td className="py-2.5 pr-3 font-mono text-xs text-[#8FAFD4]">
                        #{String(ord.id).padStart(3, '0')}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs text-[#F4F6FA]">
                        {ord.order_date}
                      </td>
                      <td className="py-2.5 pr-3 text-[#DCE3EC]">
                        {ord.tea_price > 0 ? `₹${ord.tea_price}` : 'None'}
                      </td>
                      <td className="py-2.5 pr-3 text-[#A8B3C4]">{ord.gathiya_qty}</td>
                      <td className="py-2.5 pr-3 text-[#A8B3C4]">{ord.wafers_qty}</td>
                      <td className="py-2.5 pr-3">
                        <Badge tone={tone}>{ord.status}</Badge>
                      </td>
                      <td className="py-2.5 text-right font-bold text-[#DCE3EC]">
                        ₹{ord.total_amount}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {orderHistory.length > historyLimit && (
              <div className="pt-3 text-center">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setHistoryLimit((n) => n + 10)}
                >
                  Show More ({orderHistory.length - historyLimit} remaining)
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
