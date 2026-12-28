import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Edit3,
  IndianRupee,
  PlusCircle,
  Trash2,
  Wallet,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { formatTimeIST } from '../utils/date';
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
  const [showPayConfirm, setShowPayConfirm] = useState(() => {
    try {
      return sessionStorage.getItem('chai_khata_awaiting_pay') === '1';
    } catch {
      return false;
    }
  });
  const [upiRef, setUpiRef] = useState('');
  const [claimingPay, setClaimingPay] = useState(false);
  const [confirmProposal, setConfirmProposal] = useState(null);
  const [proposalBusy, setProposalBusy] = useState(false);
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
    const onNotifNav = () => {
      loadDashboard(true);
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
  const adjustmentProposals = data?.adjustmentProposals || [];
  const pendingApprovals = useMemo(
    () => adjustmentProposals.filter((p) => p.status === 'pending'),
    [adjustmentProposals]
  );
  const pastApprovals = useMemo(
    () => adjustmentProposals.filter((p) => p.status !== 'pending').slice(0, 10),
    [adjustmentProposals]
  );

  const handleProposalDecision = async () => {
    if (!confirmProposal) return;
    const { proposal, action } = confirmProposal;
    setError('');
    setFeedback('');
    setProposalBusy(true);
    try {
      const res = await apiRequest(`/orders/adjustments/${proposal.id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ version: proposal.version }),
      });
      setFeedback(res.message || `Adjustment ${action}ed.`);
      setConfirmProposal(null);
      await loadDashboard(true);
    } catch (err) {
      setError(err.message || `Failed to ${action} adjustment`);
      setConfirmProposal(null);
      await loadDashboard(true);
    } finally {
      setProposalBusy(false);
    }
  };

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

  const handleGooglePay = () => {
    const amount = Number(data?.summary?.currentOutstanding || 0);
    if (amount <= 0) return;

    const adminUpiId = (data?.adminUpiId || '').trim();
    if (!adminUpiId) {
      setError(
        `Ask ${data?.adminName || 'Admin'} to save their Google Pay / UPI ID in Balances & Pay first.`
      );
      return;
    }

    setError('');
    try {
      sessionStorage.setItem('chai_khata_awaiting_pay', '1');
    } catch {
      // Ignore storage errors
    }
    setShowPayConfirm(true);
    const payeeName = data?.adminName || 'Prince';
    const note = `Chai Khata (${data?.member?.name || 'Member'})`;
    const upiUrl = `upi://pay?pa=${encodeURIComponent(adminUpiId)}&pn=${encodeURIComponent(
      payeeName
    )}&am=${amount}&cu=INR&tn=${encodeURIComponent(note)}`;
    window.location.href = upiUrl;
  };

  const dismissPayPrompt = () => {
    try {
      sessionStorage.removeItem('chai_khata_awaiting_pay');
    } catch {
      // Ignore
    }
    setShowPayConfirm(false);
    setUpiRef('');
  };

  const handleConfirmIPaid = async (e) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    setClaimingPay(true);
    try {
      const res = await apiRequest('/member/payment-claim', {
        method: 'POST',
        body: JSON.stringify({ upi_ref: upiRef.trim() }),
      });
      dismissPayPrompt();
      setFeedback(res.message);
      await loadDashboard(true);
    } catch (err) {
      setError(err.message || 'Failed to submit payment confirmation');
    } finally {
      setClaimingPay(false);
    }
  };

  if (loading) {
    return <Spinner label="Loading your Chai Khata..." />;
  }

  return (
    <div className="space-y-5">
      {/* 1. My Current Outstanding Amount */}
      <Card glass elevated>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#385B83]">
              My Current Outstanding
            </p>
            <p className="text-4xl font-bold tracking-tight text-[#142B4A] mt-1 tabular-nums">
              ₹{data?.summary?.currentOutstanding ?? 0}
            </p>
            <p className="text-xs text-[#748197] mt-1.5">
              Previous: ₹{data?.summary?.openingBalance ?? 0} &middot; New Accepted: ₹
              {data?.summary?.newAcceptedExpenses ?? 0} &middot; Today Accepted: ₹
              {data?.summary?.todayAcceptedTotal ?? 0}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {(data?.summary?.currentOutstanding ?? 0) > 0 && (
              <Button type="button" size="lg" onClick={handleGooglePay}>
                <IndianRupee className="w-4 h-4" />
                Pay ₹{data?.summary?.currentOutstanding}
              </Button>
            )}
            <div className="w-12 h-12 rounded-2xl bg-[#DCE8F5] border border-[#E4EAF2] flex items-center justify-center text-[#142B4A]">
              <Wallet className="w-6 h-6" strokeWidth={1.8} />
            </div>
          </div>
        </div>

        {data?.pendingSettlementClaim && (
          <div className="mt-3.5 pt-3 border-t border-[#E4EAF2] flex flex-wrap items-center justify-between gap-2">
            <Badge tone="warning">
              Payment Pending Confirmation · ₹{data.pendingSettlementClaim.amount}
            </Badge>
            <span className="text-xs text-[#748197]">
              Waiting for {data?.adminName || 'Admin'} to verify &amp; reset your balance to ₹0
            </span>
          </div>
        )}
      </Card>

      {showPayConfirm &&
        (data?.summary?.currentOutstanding ?? 0) > 0 &&
        !data?.pendingSettlementClaim && (
          <Card
            elevated
            title="Payment completed in Google Pay?"
            subtitle={`Confirm your ₹${data?.summary?.currentOutstanding} payment so ${
              data?.adminName || 'Admin'
            } can verify and reset your balance to ₹0`}
          >
            <form onSubmit={handleConfirmIPaid} className="space-y-3">
              <input
                type="text"
                value={upiRef}
                onChange={(e) => setUpiRef(e.target.value)}
                placeholder="Optional: UPI Ref / Note"
                maxLength={80}
                className="lg-input w-full px-3.5 py-2 rounded-xl text-sm"
              />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" loading={claimingPay}>
                  <Check className="w-4 h-4" />
                  Yes, I Paid ₹{data?.summary?.currentOutstanding}
                </Button>
                <Button type="button" variant="secondary" onClick={dismissPayPrompt}>
                  Not Yet
                </Button>
              </div>
            </form>
          </Card>
        )}

      {error && <Alert type="error">{error}</Alert>}
      {feedback && <Alert type="success">{feedback}</Alert>}

      {/* Approval Requests for Admin Order Adjustments */}
      {adjustmentProposals.length > 0 && (
        <Card
          elevated
          title={`Approval Requests (${pendingApprovals.length} pending)`}
          subtitle="Review order changes proposed by Admin before they affect your balance"
        >
          {pendingApprovals.length === 0 ? (
            <p className="text-xs text-[#748197] py-1">
              No pending approval requests right now.
            </p>
          ) : (
            <div className="space-y-3">
              {pendingApprovals.map((p) => {
                const diff = Number(p.prop_total_amount) - Number(p.orig_total_amount);
                const diffText = diff >= 0 ? `+₹${diff}` : `-₹${Math.abs(diff)}`;
                return (
                  <div
                    key={p.id}
                    className="p-3.5 rounded-xl bg-[#F5F8FC] border border-[#DCE8F5] space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-[#385B83]">
                          Order #{String(p.order_id).padStart(3, '0')} · v{p.version}
                        </span>
                        <Badge tone="warning">Awaiting Member Approval</Badge>
                      </div>
                      <span className="text-[11px] text-[#748197]">
                        {p.order_date} · {formatTimeIST(p.created_at)}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div className="p-2.5 rounded-lg bg-white border border-[#E4EAF2]">
                        <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#748197]">
                          Original Amount
                        </span>
                        <p className="font-bold text-base text-[#142B4A] mt-1 tabular-nums">
                          ₹{p.orig_total_amount}
                        </p>
                      </div>

                      <div className="p-2.5 rounded-lg bg-white border border-[#385B83]/35">
                        <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#385B83]">
                          Proposed New Amount
                        </span>
                        <div className="flex items-center gap-2 mt-1">
                          <span className="font-bold text-base text-[#142B4A] tabular-nums">
                            ₹{p.prop_total_amount}
                          </span>
                          <span
                            className={`text-xs font-bold tabular-nums ${
                              diff > 0 ? 'text-[#D65D69]' : 'text-[#269B70]'
                            }`}
                          >
                            ({diffText})
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-lg bg-white/80 border border-[#E4EAF2] text-xs text-[#17263B]">
                      <span className="font-semibold text-[#385B83]">Description: </span>
                      {p.explanation}
                    </div>

                    {confirmProposal?.proposal?.id === p.id ? (
                      <div className="p-3 rounded-xl bg-white border border-[#DCE8F5] space-y-2.5">
                        <p className="text-xs font-semibold text-[#142B4A]">
                          {confirmProposal.action === 'accept'
                            ? `Confirm ACCEPTING this adjustment? Your order and balance will update to ₹${p.prop_total_amount}.`
                            : 'Confirm REJECTING this adjustment? Your original order and balance will remain unchanged.'}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant={confirmProposal.action === 'accept' ? 'primary' : 'danger'}
                            loading={proposalBusy}
                            onClick={handleProposalDecision}
                          >
                            Confirm {confirmProposal.action === 'accept' ? 'Accept' : 'Reject'}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={proposalBusy}
                            onClick={() => setConfirmProposal(null)}
                          >
                            Back
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          size="sm"
                          onClick={() => setConfirmProposal({ proposal: p, action: 'accept' })}
                          className="w-full"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Accept Changes
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => setConfirmProposal({ proposal: p, action: 'reject' })}
                          className="w-full"
                        >
                          Reject Changes
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {pastApprovals.length > 0 && (
            <div className="mt-4 pt-3 border-t border-[#E4EAF2] space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#748197]">
                Adjustment History
              </p>
              {pastApprovals.map((p) => (
                <div
                  key={p.id}
                  className="p-2.5 rounded-lg bg-[#F5F8FC] border border-[#E4EAF2] flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-mono text-[#385B83] mr-1.5">
                      #{String(p.order_id).padStart(3, '0')} v{p.version}
                    </span>
                    <span className="font-medium text-[#17263B]">
                      ₹{p.orig_total_amount} → ₹{p.prop_total_amount}
                    </span>
                    <span className="text-[#748197] ml-1.5">· {p.explanation}</span>
                  </div>
                  <Badge
                    tone={
                      p.status === 'accepted'
                        ? 'success'
                        : p.status === 'rejected'
                          ? 'error'
                          : 'neutral'
                    }
                  >
                    {p.status}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* 2. Give Order (Multiple orders per day supported) */}
      <Card
        elevated
        title={
          editingOrderId
            ? `Edit Pending Order #${String(editingOrderId).padStart(3, '0')}`
            : 'Give Order'
        }
        subtitle={`Date: ${data?.summary?.todayOrderDate} · Submit as many orders as you need`}
      >
        <form onSubmit={handleSubmitOrder} className="space-y-5">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#748197] mb-2">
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
                          ? 'lg-btn-navy border-transparent'
                          : 'bg-[#F5F8FC] text-[#17263B] border-[#E4EAF2] hover:border-[#385B83]/45 hover:bg-white'
                      }`}
                    >
                      <div className="text-base font-bold">{opt.priceText}</div>
                      <div
                        className={`text-[11px] ${
                          selected ? 'text-white/80 font-medium' : 'text-[#748197]'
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
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#748197] mb-2">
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
                          ? 'lg-btn-navy border-transparent'
                          : 'bg-[#F5F8FC] text-[#17263B] border-[#E4EAF2] hover:border-[#385B83]/45 hover:bg-white'
                      }`}
                    >
                      {qty}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#748197] mb-2">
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
                          ? 'lg-btn-navy border-transparent'
                          : 'bg-[#F5F8FC] text-[#17263B] border-[#E4EAF2] hover:border-[#385B83]/45 hover:bg-white'
                      }`}
                    >
                      {qty}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[#E4EAF2]">
              <div>
                <p className="text-[11px] text-[#748197] uppercase tracking-wider">
                  Order Total
                </p>
                <p className="text-2xl font-bold text-[#142B4A] tabular-nums">₹{calculatedTotal}</p>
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
                className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#D99A35]/8 border border-[#D99A35]/28"
              >
                <div className="flex items-center gap-3">
                  <Clock className="w-4 h-4 text-[#D99A35] shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-[#17263B]">
                      #{String(ord.id).padStart(3, '0')} &middot;{' '}
                      {ord.tea_price > 0 ? `₹${ord.tea_price} Tea` : 'No Tea'}
                      {ord.gathiya_qty > 0 ? ` + ${ord.gathiya_qty} Gathiya` : ''}
                      {ord.wafers_qty > 0 ? ` + ${ord.wafers_qty} Wafers` : ''}
                    </p>
                    <p className="text-xs text-[#748197]">
                      Total: <strong className="text-[#142B4A]">₹{ord.total_amount}</strong>
                      {ord.created_at ? ` · ${formatTimeIST(ord.created_at)}` : ''}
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
      <Card elevated title="My Order History" subtitle="Last 30 days of your submitted orders">
        {orderHistory.length === 0 ? (
          <p className="text-sm text-[#748197] py-4">No orders submitted yet.</p>
        ) : (
          <>
            <div className="space-y-2.5 md:hidden">
              {visibleHistory.map((ord) => {
                const tone =
                  ord.status === 'accepted'
                    ? 'success'
                    : ord.status === 'rejected'
                      ? 'danger'
                      : 'warning';
                const hasEditedAmount =
                  ord.original_amount !== null &&
                  ord.original_amount !== undefined &&
                  Number(ord.original_amount) !== Number(ord.total_amount);
                const pendingProp = adjustmentProposals.find(
                  (p) => p.order_id === ord.id && p.status === 'pending'
                );
                const rejectedProp = adjustmentProposals.find(
                  (p) => p.order_id === ord.id && p.status === 'rejected'
                );
                return (
                  <div
                    key={ord.id}
                    className="p-3 rounded-xl bg-[#F5F8FC] border border-[#E4EAF2] space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-semibold text-[#385B83]">
                            #{String(ord.id).padStart(3, '0')}
                          </span>
                          <span className="font-mono text-xs text-[#748197]">
                            {ord.order_date}
                            {ord.created_at ? ` · ${formatTimeIST(ord.created_at)}` : ''}
                          </span>
                          <Badge tone={tone}>{ord.status}</Badge>
                        </div>
                        <p className="text-xs text-[#17263B] mt-1">
                          {ord.tea_price > 0 ? `₹${ord.tea_price} Tea` : 'No Tea'}
                          {ord.gathiya_qty > 0 ? ` · ${ord.gathiya_qty} Gathiya` : ''}
                          {ord.wafers_qty > 0 ? ` · ${ord.wafers_qty} Wafers` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        {hasEditedAmount ? (
                          <div>
                            <span className="line-through text-xs text-[#748197] mr-1.5">
                              ₹{ord.original_amount}
                            </span>
                            <span className="font-bold text-sm text-[#142B4A]">
                              ₹{ord.total_amount}
                            </span>
                          </div>
                        ) : (
                          <span className="font-bold text-sm text-[#142B4A]">
                            ₹{ord.total_amount}
                          </span>
                        )}
                      </div>
                    </div>
                    {hasEditedAmount && (
                      <div className="text-[11px] text-[#385B83] bg-white/80 rounded-lg px-2.5 py-1.5 border border-[#E4EAF2]">
                        <div>
                          Original amount: <span className="line-through">₹{ord.original_amount}</span> · Final amount: <strong>₹{ord.total_amount}</strong>
                        </div>
                        {ord.accepted_description && (
                          <div className="text-[#17263B] mt-0.5">
                            Description: &ldquo;{ord.accepted_description}&rdquo;
                          </div>
                        )}
                        <div className="text-[#269B70] font-semibold mt-0.5">
                          Status: Accepted by member
                        </div>
                      </div>
                    )}
                    {pendingProp && (
                      <div className="text-[11px] text-[#D99A35] font-medium">
                        Proposed: ₹{pendingProp.prop_total_amount} · Pending Approval
                      </div>
                    )}
                    {!hasEditedAmount && !pendingProp && rejectedProp && (
                      <div className="text-[11px] text-[#D65D69]">
                        Rejected proposal: ₹{rejectedProp.prop_total_amount} · &ldquo;{rejectedProp.explanation}&rdquo;
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#E4EAF2] text-[11px] font-semibold text-[#385B83] uppercase tracking-wider">
                    <th className="py-2.5 pr-3">Order</th>
                    <th className="py-2.5 pr-3">Date</th>
                    <th className="py-2.5 pr-3">Tea</th>
                    <th className="py-2.5 pr-3">Gathiya</th>
                    <th className="py-2.5 pr-3">Wafers</th>
                    <th className="py-2.5 pr-3">Status</th>
                    <th className="py-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4EAF2]">
                  {visibleHistory.map((ord) => {
                    const tone =
                      ord.status === 'accepted'
                        ? 'success'
                        : ord.status === 'rejected'
                          ? 'danger'
                          : 'warning';
                    const hasEditedAmount =
                      ord.original_amount !== null &&
                      ord.original_amount !== undefined &&
                      Number(ord.original_amount) !== Number(ord.total_amount);
                    const pendingProp = adjustmentProposals.find(
                      (p) => p.order_id === ord.id && p.status === 'pending'
                    );
                    const rejectedProp = adjustmentProposals.find(
                      (p) => p.order_id === ord.id && p.status === 'rejected'
                    );
                    return (
                      <tr key={ord.id} className="hover:bg-[#F5F8FC]">
                        <td className="py-2.5 pr-3 font-mono text-xs text-[#385B83]">
                          #{String(ord.id).padStart(3, '0')}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-xs text-[#17263B]">
                          <span>{ord.order_date}</span>
                          {ord.created_at && (
                            <span className="block text-[11px] text-[#748197]">
                              {formatTimeIST(ord.created_at)}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-[#17263B]">
                          {ord.tea_price > 0 ? `₹${ord.tea_price}` : 'None'}
                        </td>
                        <td className="py-2.5 pr-3 text-[#748197]">{ord.gathiya_qty}</td>
                        <td className="py-2.5 pr-3 text-[#748197]">{ord.wafers_qty}</td>
                        <td className="py-2.5 pr-3">
                          <Badge tone={tone}>{ord.status}</Badge>
                          {hasEditedAmount && (
                            <span className="block text-[11px] text-[#269B70] font-medium mt-0.5">
                              Accepted by member
                            </span>
                          )}
                          {pendingProp && (
                            <span className="block text-[11px] text-[#D99A35] font-medium mt-0.5">
                              Pending Approval
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 text-right tabular-nums">
                          {hasEditedAmount ? (
                            <div>
                              <span className="line-through text-xs text-[#748197] mr-1.5">
                                ₹{ord.original_amount}
                              </span>
                              <span className="font-bold text-[#142B4A]">
                                ₹{ord.total_amount}
                              </span>
                              {ord.accepted_description && (
                                <span className="block text-[11px] text-[#385B83]">
                                  &ldquo;{ord.accepted_description}&rdquo;
                                </span>
                              )}
                            </div>
                          ) : (
                            <div>
                              <span className="font-bold text-[#142B4A]">
                                ₹{ord.total_amount}
                              </span>
                              {pendingProp && (
                                <span className="block text-[11px] text-[#D99A35]">
                                  Proposed: ₹{pendingProp.prop_total_amount}
                                </span>
                              )}
                              {!pendingProp && rejectedProp && (
                                <span className="block text-[11px] text-[#D65D69]">
                                  Rejected: ₹{rejectedProp.prop_total_amount} ({rejectedProp.explanation})
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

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
          </>
        )}
      </Card>
    </div>
  );
}
