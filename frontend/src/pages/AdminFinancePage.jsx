import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Edit3,
  IndianRupee,
  RefreshCw,
  Smartphone,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { getCurrentMonthIST, getTodayIST } from '../utils/date';
import { Alert, Badge, Button, Card, Spinner } from '../components/ui/CommonUI';

function formatISTDateTime(iso) {
  if (!iso) return '';
  try {
    const normalized = String(iso).includes('T')
      ? iso
      : `${String(iso).replace(' ', 'T')}Z`;
    const dt = new Date(normalized);
    if (Number.isNaN(dt.getTime())) return String(iso);
    return dt.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return String(iso);
  }
}

function IosContextMenu({ menu, onClose }) {
  if (!menu) return null;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const menuW = 216;
  const estH = 52 + menu.actions.length * 46;
  const left = Math.max(12, Math.min(menu.x - menuW / 2, vw - menuW - 12));
  const top = Math.max(16, Math.min(menu.y - 16, vh - estH - 20));

  return (
    <div
      className="fixed inset-0 z-50 bg-[#142B4A]/20 backdrop-blur-[2px]"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ left, top, width: menuW }}
        className="fixed rounded-2xl bg-white/95 backdrop-blur-xl border border-[#DCE8F5] shadow-[0_24px_48px_-12px_rgba(20,43,74,0.34),inset_0_1px_0_#ffffff] overflow-hidden"
      >
        {menu.title && (
          <div className="px-3.5 py-2 border-b border-[#E4EAF2] bg-[#F5F8FC]/80">
            <p className="text-[11px] font-semibold text-[#385B83] truncate">
              {menu.title}
            </p>
          </div>
        )}
        <div className="divide-y divide-[#E4EAF2]">
          {menu.actions.map((act) => {
            const Icon = act.icon;
            return (
              <button
                key={act.label}
                type="button"
                onClick={() => {
                  onClose();
                  act.onClick();
                }}
                className={`w-full px-3.5 py-3 flex items-center justify-between gap-2 text-sm font-medium transition-colors cursor-pointer ${
                  act.danger
                    ? 'text-[#D65D69] hover:bg-[#D65D69]/8'
                    : 'text-[#142B4A] hover:bg-[#F5F8FC]'
                }`}
              >
                <span>{act.label}</span>
                {Icon && <Icon className="w-4 h-4 shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function AdminFinancePage() {
  const [overview, setOverview] = useState(null);
  const [paymentsData, setPaymentsData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [payAmount, setPayAmount] = useState('');
  const [paying, setPaying] = useState(false);
  const [confirmShopkeeperPay, setConfirmShopkeeperPay] = useState(false);

  const [contextMenu, setContextMenu] = useState(null);
  const [editingPayment, setEditingPayment] = useState(null);
  const [editPaymentAmount, setEditPaymentAmount] = useState('');
  const [savingPaymentEdit, setSavingPaymentEdit] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const syncVersionRef = useRef(null);
  const longPressTimerRef = useRef(null);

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

  const handlePayShopkeeper = (e) => {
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
    setConfirmShopkeeperPay(true);
  };

  const handleConfirmShopkeeperPayment = async () => {
    setError('');
    setFeedback('');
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
      setConfirmShopkeeperPay(false);
      setFeedback(res.message);
      setPayAmount('');
      await loadFinance(true);
    } catch (err) {
      setError(err.message || 'Failed to record payment');
    } finally {
      setPaying(false);
    }
  };

  const handleConfirmPaid = async (member) => {
    setError('');
    setFeedback('');
    setBusyId(`member-${member.id}`);
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()}`;
      const res = await apiRequest(`/khata/admin/members/${member.id}/settle`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
      });
      setFeedback(res.message);
      await loadFinance(true);
    } catch (err) {
      setError(err.message || `Failed to settle ${member.name}'s account`);
    } finally {
      setBusyId(null);
    }
  };

  const handleClaimAction = async (claim, action) => {
    setError('');
    setFeedback('');
    setBusyId(`claim-${claim.id}`);
    try {
      const res = await apiRequest(
        `/khata/admin/settlement-claims/${claim.id}/${action}`,
        { method: 'POST' }
      );
      setFeedback(res.message);
      await loadFinance(true);
    } catch (err) {
      setError(err.message || `Failed to ${action} payment claim`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePayment = async (payment) => {
    setError('');
    setFeedback('');
    setBusyId(`pay-${payment.id}`);
    try {
      const res = await apiRequest(`/khata/admin/payments/${payment.id}`, {
        method: 'DELETE',
      });
      setFeedback(res.message);
      await loadFinance(true);
    } catch (err) {
      setError(err.message || 'Failed to delete payment');
    } finally {
      setBusyId(null);
    }
  };

  const handleSavePaymentEdit = async (e) => {
    e.preventDefault();
    if (!editingPayment) return;
    const nextAmt = Number(editPaymentAmount);
    if (!Number.isInteger(nextAmt) || nextAmt <= 0) {
      setError('Enter a valid positive whole rupee amount.');
      return;
    }
    setError('');
    setFeedback('');
    setSavingPaymentEdit(true);
    try {
      const res = await apiRequest(`/khata/admin/payments/${editingPayment.id}`, {
        method: 'PUT',
        body: JSON.stringify({ amount: nextAmt }),
      });
      setEditingPayment(null);
      setFeedback(res.message);
      await loadFinance(true);
    } catch (err) {
      setError(err.message || 'Failed to update payment');
    } finally {
      setSavingPaymentEdit(false);
    }
  };

  const startHold = (e, buildMenu) => {
    const x = e.clientX || (e.touches?.[0]?.clientX ?? 195);
    const y = e.clientY || (e.touches?.[0]?.clientY ?? 300);
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      setContextMenu({ x, y, ...buildMenu() });
    }, 450);
  };

  const cancelHold = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  if (loading && !overview) {
    return <Spinner label="Loading Balances..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#385B83]">
            Accounts &amp; Settlements
          </p>
          <h2 className="text-2xl font-bold tracking-tight text-[#142B4A] mt-0.5">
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

      {(overview?.pendingSettlementClaims || []).length > 0 && (
        <Card
          glass
          elevated
          title={`Pending Payment Verifications (${overview.pendingSettlementClaims.length})`}
          subtitle="Hold any item to verify paid (₹0) or reject"
        >
          <div className="space-y-2.5">
            {overview.pendingSettlementClaims.map((claim) => (
              <div
                key={claim.id}
                onPointerDown={(e) =>
                  startHold(e, () => ({
                    title: `${claim.member_name} · ₹${claim.amount}`,
                    actions: [
                      {
                        label: 'Verify Paid (₹0)',
                        icon: Check,
                        onClick: () => handleClaimAction(claim, 'confirm'),
                      },
                      {
                        label: 'Reject',
                        icon: X,
                        danger: true,
                        onClick: () => handleClaimAction(claim, 'reject'),
                      },
                    ],
                  }))
                }
                onPointerUp={cancelHold}
                onPointerLeave={cancelHold}
                onPointerCancel={cancelHold}
                onContextMenu={(e) => e.preventDefault()}
                className="p-3.5 rounded-xl bg-[#D99A35]/8 border border-[#D99A35]/30 flex items-center justify-between gap-3 select-none cursor-pointer active:scale-[0.99] transition-transform"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-[#17263B]">
                    {claim.member_name} &middot;{' '}
                    <span className="text-[#142B4A] font-bold tabular-nums">
                      ₹{claim.amount}
                    </span>
                  </p>
                  {claim.upi_ref && (
                    <p className="text-xs text-[#748197] mt-0.5 font-mono truncate">
                      Ref: {claim.upi_ref}
                    </p>
                  )}
                </div>
                <Badge tone="warning">
                  {busyId === `claim-${claim.id}` ? 'Updating...' : 'Hold to verify'}
                </Badge>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* 1. Simple Shopkeeper Balance & Payment */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card
          glass
          elevated
          title="Shopkeeper Account"
          subtitle="Remaining balance and payment recording"
        >
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#F5F8FC] border border-[#E4EAF2] flex items-center justify-between">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[#748197]">
                  Remaining Amount
                </p>
                <p className="text-4xl font-bold tracking-tight text-[#D99A35] mt-1 tabular-nums">
                  ₹{shopkeeper.pendingAmount}
                </p>
              </div>
              <div className="w-12 h-12 rounded-xl bg-[#D99A35]/12 border border-[#D99A35]/30 flex items-center justify-center text-[#D99A35]">
                <Wallet className="w-6 h-6" />
              </div>
            </div>

            <form
              onSubmit={handlePayShopkeeper}
              className="space-y-3 pt-2 border-t border-[#E4EAF2]"
            >
              <label className="block text-xs font-medium uppercase tracking-wider text-[#748197]">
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
                  className="lg-input flex-1 px-3.5 py-2.5 rounded-xl text-sm"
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

        {confirmShopkeeperPay && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#142B4A]/35 backdrop-blur-xs">
            <div className="w-full max-w-xs">
              <Card
                className="lg-3d-card !border-[#DCE8F5]"
                title="Confirm Payment"
                subtitle={`Amount: ₹${parsedPay} · New Remaining: ₹${previewRemaining ?? 0}`}
              >
                <p className="text-sm text-[#17263B] mb-4">You already paid?</p>
                <div className="grid grid-cols-2 gap-2.5">
                  <Button
                    type="button"
                    loading={paying}
                    onClick={handleConfirmShopkeeperPayment}
                  >
                    Yes
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={paying}
                    onClick={() => setConfirmShopkeeperPay(false)}
                  >
                    No
                  </Button>
                </div>
              </Card>
            </div>
          </div>
        )}

        {/* Payment History */}
        <Card
          elevated
          title="Shopkeeper Payment History"
          subtitle="When and how much you paid · Hold any record to edit or delete"
        >
          {(paymentsData?.payments || []).length === 0 ? (
            <p className="text-sm text-[#748197] py-6">No payments recorded yet.</p>
          ) : (
            <>
              <div className="space-y-2 md:hidden max-h-72 overflow-y-auto">
                {paymentsData.payments.map((p) => (
                  <div
                    key={p.id}
                    onPointerDown={(e) =>
                      startHold(e, () => ({
                        title: `Payment ₹${p.amount} · ${p.payment_date}`,
                        actions: [
                          {
                            label: 'Edit',
                            icon: Edit3,
                            onClick: () => {
                              setEditingPayment(p);
                              setEditPaymentAmount(String(p.amount));
                            },
                          },
                          {
                            label: 'Delete',
                            icon: Trash2,
                            danger: true,
                            onClick: () => handleDeletePayment(p),
                          },
                        ],
                      }))
                    }
                    onPointerUp={cancelHold}
                    onPointerLeave={cancelHold}
                    onPointerCancel={cancelHold}
                    onContextMenu={(e) => e.preventDefault()}
                    className="p-3 rounded-xl bg-[#F5F8FC] border border-[#E4EAF2] flex items-center justify-between gap-2 select-none active:scale-[0.99] transition-transform"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold text-[#17263B]">
                        {p.payment_date}
                      </p>
                      <p className="text-[11px] text-[#748197]">
                        Paid by {p.recorded_by_name}
                      </p>
                      {p.updated_at && (
                        <p className="text-[10px] text-[#385B83] mt-0.5">
                          Edited on {formatISTDateTime(p.updated_at)}
                        </p>
                      )}
                    </div>
                    <span className="font-bold text-sm text-[#269B70] tabular-nums shrink-0">
                      {busyId === `pay-${p.id}` ? '...' : `₹${p.amount}`}
                    </span>
                  </div>
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto max-h-72">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-[#E4EAF2] text-[11px] text-[#385B83] uppercase tracking-wider">
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Recorded By</th>
                      <th className="py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4EAF2]">
                    {paymentsData.payments.map((p) => (
                      <tr
                        key={p.id}
                        onPointerDown={(e) =>
                          startHold(e, () => ({
                            title: `Payment ₹${p.amount} · ${p.payment_date}`,
                            actions: [
                              {
                                label: 'Edit',
                                icon: Edit3,
                                onClick: () => {
                                  setEditingPayment(p);
                                  setEditPaymentAmount(String(p.amount));
                                },
                              },
                              {
                                label: 'Delete',
                                icon: Trash2,
                                danger: true,
                                onClick: () => handleDeletePayment(p),
                              },
                            ],
                          }))
                        }
                        onPointerUp={cancelHold}
                        onPointerLeave={cancelHold}
                        onPointerCancel={cancelHold}
                        onContextMenu={(e) => e.preventDefault()}
                        className="hover:bg-[#F5F8FC] select-none cursor-pointer"
                      >
                        <td className="py-2.5 pr-3">
                          <span className="font-mono text-xs text-[#17263B] block">
                            {p.payment_date}
                          </span>
                          {p.updated_at && (
                            <span className="text-[10px] text-[#385B83] block">
                              Edited on {formatISTDateTime(p.updated_at)}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-[#748197]">{p.recorded_by_name}</td>
                        <td className="py-2.5 text-right font-bold text-[#269B70] tabular-nums">
                          {busyId === `pay-${p.id}` ? '...' : `₹${p.amount}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>

        {editingPayment && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#142B4A]/35 backdrop-blur-xs">
            <div className="w-full max-w-xs">
              <Card
                className="lg-3d-card !border-[#DCE8F5]"
                title="Edit Shopkeeper Payment"
                subtitle={`Date: ${editingPayment.payment_date}`}
              >
                <form onSubmit={handleSavePaymentEdit} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-medium uppercase tracking-wider text-[#748197] mb-1.5">
                      Paid Amount (₹)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={editPaymentAmount}
                      onChange={(e) => setEditPaymentAmount(e.target.value)}
                      required
                      className="lg-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <Button type="submit" loading={savingPaymentEdit}>
                      Save
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={savingPaymentEdit}
                      onClick={() => setEditingPayment(null)}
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

      {/* 2. Individual Member Balances */}
      <Card
        elevated
        title="Individual Member Balances"
        subtitle="Hold any member row to mark Paid & reset their balance to ₹0"
        action={<Users className="w-4 h-4 text-[#385B83]" />}
      >
        <div className="mb-4 px-3 py-2.5 rounded-xl bg-[#F5F8FC] border border-[#E4EAF2] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-[#748197]">
            <Smartphone className="w-4 h-4 text-[#385B83] shrink-0" />
            <span>Google Pay / UPI ID:</span>
            <strong className="font-mono text-[#142B4A]">
              {overview?.adminUpiId || 'Not set'}
            </strong>
          </div>
          <span className="text-[11px] text-[#748197]">Edit in Profile &amp; PIN</span>
        </div>

        <div className="space-y-2.5 md:hidden">
          {(overview?.memberSummaries || []).map((m) => {
            const outstanding = m.currentOutstanding ?? m.allTimeExpense;
            const hasActivity =
              outstanding > 0 || m.orderCount > 0 || (m.openingBalance ?? 0) > 0;
            return (
              <div
                key={m.id}
                onPointerDown={(e) => {
                  if (!hasActivity) return;
                  startHold(e, () => ({
                    title: `${m.name} · ₹${outstanding}`,
                    actions: [
                      {
                        label: 'Paid (Settle to ₹0)',
                        icon: Check,
                        onClick: () => handleConfirmPaid(m),
                      },
                    ],
                  }));
                }}
                onPointerUp={cancelHold}
                onPointerLeave={cancelHold}
                onPointerCancel={cancelHold}
                onContextMenu={(e) => e.preventDefault()}
                className="p-3.5 rounded-xl bg-[#F5F8FC] border border-[#E4EAF2] flex items-center justify-between gap-2 select-none active:scale-[0.99] transition-transform"
              >
                <div>
                  <p className="font-semibold text-sm text-[#17263B]">{m.name}</p>
                  <p className="text-[11px] text-[#748197] tabular-nums">
                    Prev: ₹{m.openingBalance ?? 0} · Orders ({m.orderCount}): ₹
                    {m.newAcceptedExpenses ?? 0}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span className="font-bold text-base text-[#142B4A] tabular-nums block">
                    ₹{outstanding}
                  </span>
                  <span className="text-[10px] text-[#748197]">
                    {busyId === `member-${m.id}`
                      ? 'Settling...'
                      : hasActivity
                        ? 'Hold to settle'
                        : 'Settled'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#E4EAF2] text-[11px] font-semibold text-[#385B83] uppercase tracking-wider">
                <th className="py-3 pr-4">Member</th>
                <th className="py-3 pr-4">Previous Balance</th>
                <th className="py-3 pr-4">New Accepted Orders</th>
                <th className="py-3 pr-4">Orders</th>
                <th className="py-3 pr-4 text-right">Current Outstanding</th>
                <th className="py-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4EAF2]">
              {(overview?.memberSummaries || []).map((m) => {
                const outstanding = m.currentOutstanding ?? m.allTimeExpense;
                const hasActivity =
                  outstanding > 0 || m.orderCount > 0 || (m.openingBalance ?? 0) > 0;
                return (
                  <tr
                    key={m.id}
                    onPointerDown={(e) => {
                      if (!hasActivity) return;
                      startHold(e, () => ({
                        title: `${m.name} · ₹${outstanding}`,
                        actions: [
                          {
                            label: 'Paid (Settle to ₹0)',
                            icon: Check,
                            onClick: () => handleConfirmPaid(m),
                          },
                        ],
                      }));
                    }}
                    onPointerUp={cancelHold}
                    onPointerLeave={cancelHold}
                    onPointerCancel={cancelHold}
                    onContextMenu={(e) => e.preventDefault()}
                    className="hover:bg-[#F5F8FC] select-none cursor-pointer"
                  >
                    <td className="py-3 pr-4 font-semibold text-[#17263B]">{m.name}</td>
                    <td className="py-3 pr-4 text-[#748197] tabular-nums">
                      ₹{m.openingBalance ?? 0}
                    </td>
                    <td className="py-3 pr-4 text-[#385B83] tabular-nums">
                      ₹{m.newAcceptedExpenses ?? 0}
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-[#748197]">
                      {m.orderCount}
                    </td>
                    <td className="py-3 pr-4 text-right font-bold text-[#142B4A] tabular-nums">
                      ₹{outstanding}
                    </td>
                    <td className="py-3 text-right">
                      {busyId === `member-${m.id}` ? (
                        <Badge tone="warning">Settling...</Badge>
                      ) : hasActivity ? (
                        <span className="text-[11px] text-[#748197]">Hold to settle</span>
                      ) : (
                        <Badge tone="success">Settled</Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <IosContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />
    </div>
  );
}
