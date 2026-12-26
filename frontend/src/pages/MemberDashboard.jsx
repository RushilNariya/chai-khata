import { useCallback, useEffect, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  Coffee,
  Edit3,
  Lock,
  Trash2,
  Wallet,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { Alert, Badge, Button, Card, Spinner } from '../components/ui/CommonUI';

const TEA_OPTIONS = [
  { value: 0, label: 'No Tea', priceText: '₹0' },
  { value: 10, label: 'Regular Tea', priceText: '₹10' },
  { value: 15, label: 'Special Tea', priceText: '₹15' },
  { value: 20, label: 'Large / Masala', priceText: '₹20' },
];

const SNACK_QTYS = [0, 1, 2, 3];

export function MemberDashboard() {
  const [data, setData] = useState(null);
  const [orderHistory, setOrderHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [teaPrice, setTeaPrice] = useState(10);
  const [gathiyaQty, setGathiyaQty] = useState(0);
  const [wafersQty, setWafersQty] = useState(0);
  const [isEditing, setIsEditing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadDashboard = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [res, hist] = await Promise.all([
        apiRequest('/member/dashboard'),
        apiRequest('/orders/history'),
      ]);
      setData(res);
      setOrderHistory(hist.orders || []);
      setError('');
    } catch (err) {
      if (!silent) setError(err.message || 'Failed to load dashboard');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard(false);
    const interval = setInterval(() => loadDashboard(true), 15000);
    return () => clearInterval(interval);
  }, [loadDashboard]);

  const todayOrder = data?.summary?.todayOrder || null;
  const calculatedTotal = teaPrice + gathiyaQty * 5 + wafersQty * 5;

  const startEditing = () => {
    if (!todayOrder || todayOrder.status !== 'pending') return;
    setTeaPrice(todayOrder.tea_price);
    setGathiyaQty(todayOrder.gathiya_qty);
    setWafersQty(todayOrder.wafers_qty);
    setIsEditing(true);
    setFeedback('');
    setError('');
  };

  const handleSubmitOrder = async (e) => {
    e.preventDefault();
    setError('');
    setFeedback('');

    if (calculatedTotal <= 0) {
      setError('Please select at least one item (Tea, Gathiya, or Wafers).');
      return;
    }

    setSubmitting(true);
    try {
      if (isEditing && todayOrder) {
        const res = await apiRequest(`/orders/${todayOrder.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            tea_price: teaPrice,
            gathiya_qty: gathiyaQty,
            wafers_qty: wafersQty,
          }),
        });
        setFeedback(res.message || 'Order updated');
        setIsEditing(false);
      } else {
        const res = await apiRequest('/orders', {
          method: 'POST',
          body: JSON.stringify({
            tea_price: teaPrice,
            gathiya_qty: gathiyaQty,
            wafers_qty: wafersQty,
          }),
        });
        setFeedback(res.message || 'Order submitted');
      }
      await loadDashboard(true);
    } catch (err) {
      setError(err.message || 'Failed to save order');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!todayOrder || todayOrder.status !== 'pending') return;
    setError('');
    setFeedback('');
    setSubmitting(true);
    try {
      const res = await apiRequest(`/orders/${todayOrder.id}`, {
        method: 'DELETE',
      });
      setFeedback(res.message || 'Order cancelled');
      setIsEditing(false);
      setTeaPrice(10);
      setGathiyaQty(0);
      setWafersQty(0);
      await loadDashboard(true);
    } catch (err) {
      setError(err.message || 'Failed to cancel order');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <Spinner label="Loading Member Dashboard..." />;
  }

  const statusTone =
    todayOrder?.status === 'accepted'
      ? 'success'
      : todayOrder?.status === 'rejected'
        ? 'danger'
        : todayOrder?.status === 'pending'
          ? 'warning'
          : 'platinum';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8FAFD4]">
            Member Overview
          </p>
          <h2 className="text-2xl font-bold tracking-tight text-[#F4F6FA] mt-0.5">
            Welcome, {data?.member?.name}
          </h2>
          <p className="text-xs text-[#A8B3C4] mt-1">
            Date: <span className="font-mono text-[#DCE3EC]">{data?.summary?.todayOrderDate}</span> &middot; Daily tea &amp; snacks ordering
          </p>
        </div>
        <Badge tone={data?.system?.dbConnected ? 'success' : 'danger'}>
          {data?.system?.dbConnected ? 'System Online' : 'System Offline'}
        </Badge>
      </div>

      {error && <Alert type="error">{error}</Alert>}
      {feedback && <Alert type="success">{feedback}</Alert>}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-[#A8B3C4] uppercase tracking-wider">
                Today&apos;s Order
              </p>
              <div className="mt-2.5">
                <Badge tone={statusTone}>
                  {todayOrder ? todayOrder.status.toUpperCase() : 'NOT SUBMITTED'}
                </Badge>
              </div>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#FFFFFF0A] border border-[#FFFFFF18] flex items-center justify-center text-[#DCE3EC]">
              <Coffee className="w-5 h-5" strokeWidth={1.8} />
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-[#A8B3C4] uppercase tracking-wider">
                Monthly Expense
              </p>
              <p className="text-3xl font-bold tracking-tight text-[#F4F6FA] mt-1">
                ₹{data?.summary?.monthlyExpense ?? 0}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#FFFFFF0A] border border-[#FFFFFF18] flex items-center justify-center text-[#8FAFD4]">
              <CalendarDays className="w-5 h-5" strokeWidth={1.8} />
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-[#A8B3C4] uppercase tracking-wider">
                All-Time Khata
              </p>
              <p className="text-3xl font-bold tracking-tight text-[#DCE3EC] mt-1">
                ₹{data?.summary?.allTimeExpense ?? 0}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#FFFFFF0A] border border-[#FFFFFF18] flex items-center justify-center text-[#55C99A]">
              <Wallet className="w-5 h-5" strokeWidth={1.8} />
            </div>
          </div>
        </Card>
      </div>

      {/* Existing Today's Order Summary */}
      {todayOrder && !isEditing ? (
        <Card
          title="Today's Order Request"
          subtitle={`Submitted for ${todayOrder.order_date}`}
          action={<Badge tone={statusTone}>{todayOrder.status.toUpperCase()}</Badge>}
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#101C30]/80 p-4 rounded-xl border border-[#FFFFFF18]">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[#A8B3C4]">Tea</p>
                <p className="text-base font-semibold text-[#F4F6FA] mt-0.5">
                  {todayOrder.tea_price > 0 ? `₹${todayOrder.tea_price} Tea` : 'None'}
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[#A8B3C4]">
                  Gathiya (₹5)
                </p>
                <p className="text-base font-semibold text-[#F4F6FA] mt-0.5">
                  {todayOrder.gathiya_qty} pkt(s)
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[#A8B3C4]">
                  Wafers (₹5)
                </p>
                <p className="text-base font-semibold text-[#F4F6FA] mt-0.5">
                  {todayOrder.wafers_qty} pkt(s)
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[#A8B3C4]">
                  Order Total
                </p>
                <p className="text-xl font-bold text-[#DCE3EC] mt-0.5">
                  ₹{todayOrder.total_amount}
                </p>
              </div>
            </div>

            {todayOrder.status === 'pending' && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-xs text-[#E8B45B] flex items-center gap-1.5">
                  <Clock className="w-4 h-4 shrink-0" />
                  Awaiting Admin approval. Editable or cancellable while pending.
                </p>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onClick={startEditing}>
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit Order
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    loading={submitting}
                    onClick={handleCancelOrder}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Cancel Order
                  </Button>
                </div>
              </div>
            )}

            {todayOrder.status === 'accepted' && (
              <div className="flex items-center gap-2.5 text-sm text-[#55C99A] bg-[#55C99A]/10 border border-[#55C99A]/30 px-4 py-3 rounded-xl">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Order accepted &amp; locked (<Lock className="w-3.5 h-3.5 inline mx-0.5" />).
                  Recorded in your Khata ledger
                  {todayOrder.reviewed_at ? ` at ${todayOrder.reviewed_at}` : ''}.
                </span>
              </div>
            )}

            {todayOrder.status === 'rejected' && (
              <div className="flex items-center gap-2.5 text-sm text-[#E47783] bg-[#E47783]/10 border border-[#E47783]/30 px-4 py-3 rounded-xl">
                <XCircle className="w-4 h-4 shrink-0" />
                <span>
                  This order was rejected by Admin
                  {todayOrder.reviewed_at ? ` at ${todayOrder.reviewed_at}` : ''} and cannot be modified.
                </span>
              </div>
            )}
          </div>
        </Card>
      ) : (
        /* Order Submission / Edit Form */
        <Card
          title={isEditing ? "Edit Today's Pending Order" : "Submit Today's Order"}
          subtitle="Select your tea preference and snack packets (1 request per day)"
        >
          <form onSubmit={handleSubmitOrder} className="space-y-6">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#AAB7C8] mb-2.5">
                1. Tea Option
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {TEA_OPTIONS.map((opt) => {
                  const selected = teaPrice === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setTeaPrice(opt.value)}
                      className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                        selected
                          ? 'mp-btn-platinum border-transparent'
                          : 'bg-[#101C30]/75 text-[#F4F6FA] border-[#FFFFFF1A] hover:border-[#8FAFD4]/50 hover:bg-[#1B2B43]/60'
                      }`}
                    >
                      <div className="text-lg font-bold">{opt.priceText}</div>
                      <div
                        className={`text-xs mt-0.5 ${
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#AAB7C8] mb-2.5">
                  2. Gathiya (₹5 / packet)
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {SNACK_QTYS.map((qty) => {
                    const selected = gathiyaQty === qty;
                    return (
                      <button
                        key={qty}
                        type="button"
                        onClick={() => setGathiyaQty(qty)}
                        className={`py-2.5 rounded-xl border text-sm font-semibold transition-all cursor-pointer ${
                          selected
                            ? 'mp-btn-platinum border-transparent'
                            : 'bg-[#101C30]/75 text-[#DCE3EC] border-[#FFFFFF1A] hover:border-[#8FAFD4]/50'
                        }`}
                      >
                        {qty}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#AAB7C8] mb-2.5">
                  3. Wafers (₹5 / packet)
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {SNACK_QTYS.map((qty) => {
                    const selected = wafersQty === qty;
                    return (
                      <button
                        key={qty}
                        type="button"
                        onClick={() => setWafersQty(qty)}
                        className={`py-2.5 rounded-xl border text-sm font-semibold transition-all cursor-pointer ${
                          selected
                            ? 'mp-btn-platinum border-transparent'
                            : 'bg-[#101C30]/75 text-[#DCE3EC] border-[#FFFFFF1A] hover:border-[#8FAFD4]/50'
                        }`}
                      >
                        {qty}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-[#FFFFFF14]">
              <div>
                <p className="text-[11px] text-[#A8B3C4] uppercase tracking-wider font-medium">
                  Calculated Total
                </p>
                <p className="text-3xl font-bold tracking-tight text-[#F4F6FA]">
                  ₹{calculatedTotal}
                </p>
              </div>
              <div className="flex gap-2">
                {isEditing && (
                  <Button
                    variant="secondary"
                    onClick={() => setIsEditing(false)}
                  >
                    Cancel Edit
                  </Button>
                )}
                <Button type="submit" loading={submitting} size="lg">
                  {isEditing ? 'Save Changes' : 'Submit Order'}
                </Button>
              </div>
            </div>
          </form>
        </Card>
      )}

      {/* Ordered List (Recent Orders History) */}
      <Card
        title="My Ordered List"
        subtitle="Your recent daily requests and their approval status"
      >
        {orderHistory.length === 0 ? (
          <p className="text-sm text-[#A8B3C4] py-4">No orders submitted yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#FFFFFF14] text-[11px] font-semibold text-[#AAB7C8] uppercase tracking-wider">
                  <th className="py-3 pr-4">Date</th>
                  <th className="py-3 pr-4">Tea</th>
                  <th className="py-3 pr-4">Gathiya</th>
                  <th className="py-3 pr-4">Wafers</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#FFFFFF10]">
                {orderHistory.map((ord) => {
                  const tone =
                    ord.status === 'accepted'
                      ? 'success'
                      : ord.status === 'rejected'
                        ? 'danger'
                        : 'warning';
                  return (
                    <tr key={ord.id} className="hover:bg-[#FFFFFF05] transition-colors">
                      <td className="py-2.5 pr-4 font-mono text-xs text-[#F4F6FA]">
                        {ord.order_date}
                      </td>
                      <td className="py-2.5 pr-4 text-[#DCE3EC]">
                        {ord.tea_price > 0 ? `₹${ord.tea_price}` : 'None'}
                      </td>
                      <td className="py-2.5 pr-4 text-[#A8B3C4]">{ord.gathiya_qty} pkt</td>
                      <td className="py-2.5 pr-4 text-[#A8B3C4]">{ord.wafers_qty} pkt</td>
                      <td className="py-2.5 pr-4">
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
          </div>
        )}
      </Card>
    </div>
  );
}
