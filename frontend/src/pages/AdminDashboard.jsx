import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCheck,
  Coffee,
  Database,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { getTodayIST } from '../utils/date';
import { Alert, Badge, Button, Card, Spinner } from '../components/ui/CommonUI';

export function AdminDashboard() {
  const [overview, setOverview] = useState(null);
  const [ordersData, setOrdersData] = useState(null);
  const [selectedDate, setSelectedDate] = useState(() => getTodayIST());
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [resetTarget, setResetTarget] = useState(null);
  const [newPin, setNewPin] = useState('');
  const [resetting, setResetting] = useState(false);

  const loadAll = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [ov, ord] = await Promise.all([
          apiRequest('/admin/overview'),
          apiRequest(`/admin/orders?date=${encodeURIComponent(selectedDate)}`),
        ]);
        setOverview(ov);
        setOrdersData(ord);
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
    const interval = setInterval(() => loadAll(true), 15000);
    return () => clearInterval(interval);
  }, [loadAll]);

  const handleOrderAction = async (orderId, action) => {
    setError('');
    setFeedback('');
    setActionLoading(true);
    try {
      const res = await apiRequest(`/admin/orders/${orderId}/${action}`, {
        method: 'POST',
      });
      setFeedback(res.message);
      await loadAll(true);
    } catch (err) {
      setError(err.message || `Failed to ${action} order`);
    } finally {
      setActionLoading(false);
    }
  };

  const handleAcceptAll = async () => {
    setError('');
    setFeedback('');
    setActionLoading(true);
    try {
      const res = await apiRequest('/admin/orders/accept-all', {
        method: 'POST',
        body: JSON.stringify({ date: selectedDate }),
      });
      setFeedback(res.message);
      await loadAll(true);
    } catch (err) {
      setError(err.message || 'Failed to accept all pending orders');
    } finally {
      setActionLoading(false);
    }
  };

  const handleResetPin = async (e) => {
    e.preventDefault();
    if (!resetTarget) return;
    setFeedback('');
    setError('');
    setResetting(true);
    try {
      const res = await apiRequest(`/admin/members/${resetTarget.id}/reset-pin`, {
        method: 'PUT',
        body: JSON.stringify({ newPin }),
      });
      setFeedback(res.message);
      setResetTarget(null);
      setNewPin('');
      await loadAll(true);
    } catch (err) {
      setError(err.message || 'Failed to reset PIN');
    } finally {
      setResetting(false);
    }
  };

  if (loading) {
    return <Spinner label="Loading Admin Dashboard..." />;
  }

  const orders = ordersData?.orders || [];
  const activeSummary = ordersData?.summary?.active || {
    orderCount: 0,
    tea10Count: 0,
    tea15Count: 0,
    tea20Count: 0,
    gathiyaPackets: 0,
    wafersPackets: 0,
    totalAmount: 0,
  };
  const acceptedSummary = ordersData?.summary?.accepted || { totalAmount: 0 };
  const pendingCount = ordersData?.summary?.pendingCount || 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8FAFD4]">
            Admin Command Center
          </p>
          <h2 className="text-2xl font-bold tracking-tight text-[#F4F6FA] mt-0.5">
            Admin Dashboard
          </h2>
          <p className="text-xs text-[#A8B3C4] mt-1">
            Approve daily requests, view consolidated shopkeeper totals, and manage members.
          </p>
        </div>
        <div className="flex items-center gap-2">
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

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-[#A8B3C4] uppercase tracking-wider">
                Active Members
              </p>
              <p className="text-3xl font-bold tracking-tight text-[#F4F6FA] mt-1">
                {overview?.system?.activeMembers ?? 0}{' '}
                <span className="text-lg font-medium text-[#A8B3C4]">
                  / {overview?.system?.totalMembers ?? 0}
                </span>
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#FFFFFF0A] border border-[#FFFFFF18] flex items-center justify-center text-[#DCE3EC]">
              <Users className="w-5 h-5" strokeWidth={1.8} />
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-[#A8B3C4] uppercase tracking-wider">
                Database Layer
              </p>
              <p className="text-3xl font-bold tracking-tight text-[#DCE3EC] mt-1 uppercase">
                {overview?.system?.dbType || 'sqlite'}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#FFFFFF0A] border border-[#FFFFFF18] flex items-center justify-center text-[#8FAFD4]">
              <Database className="w-5 h-5" strokeWidth={1.8} />
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-[#A8B3C4] uppercase tracking-wider">
                Connectivity
              </p>
              <div className="mt-2.5">
                <Badge tone={overview?.system?.dbConnected ? 'success' : 'danger'}>
                  {overview?.system?.dbConnected ? 'Connected' : 'Disconnected'}
                </Badge>
              </div>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#FFFFFF0A] border border-[#FFFFFF18] flex items-center justify-center text-[#55C99A]">
              <ShieldCheck className="w-5 h-5" strokeWidth={1.8} />
            </div>
          </div>
        </Card>
      </div>

      {/* Consolidated Daily Shopkeeper Order Summary */}
      <Card
        title="Consolidated Shopkeeper Order Summary"
        subtitle={`Date: ${selectedDate} (Pending + Accepted orders)`}
        action={
          <div className="text-right">
            <span className="text-[11px] uppercase tracking-wider text-[#A8B3C4] block">
              Total Order Amount
            </span>
            <span className="text-2xl font-bold tracking-tight text-[#DCE3EC]">
              ₹{activeSummary.totalAmount}
            </span>
          </div>
        }
      >
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[
            { label: '₹10 Tea', value: activeSummary.tea10Count },
            { label: '₹15 Tea', value: activeSummary.tea15Count },
            { label: '₹20 Tea', value: activeSummary.tea20Count },
            { label: 'Gathiya (₹5)', value: `${activeSummary.gathiyaPackets} pkts` },
            { label: 'Wafers (₹5)', value: `${activeSummary.wafersPackets} pkts` },
          ].map((tile) => (
            <div
              key={tile.label}
              className="p-3.5 rounded-xl bg-[#101C30]/80 border border-[#FFFFFF18]"
            >
              <p className="text-[11px] uppercase tracking-wider text-[#A8B3C4]">
                {tile.label}
              </p>
              <p className="text-xl font-bold text-[#F4F6FA] mt-1">{tile.value}</p>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between text-xs text-[#A8B3C4]">
          <span>
            Active Orders:{' '}
            <strong className="text-[#F4F6FA]">{activeSummary.orderCount}</strong>{' '}
            &middot; Pending:{' '}
            <strong className="text-[#E8B45B]">{pendingCount}</strong>
          </span>
          <span>
            Accepted Khata Total:{' '}
            <strong className="text-[#55C99A]">₹{acceptedSummary.totalAmount}</strong>
          </span>
        </div>
      </Card>

      {/* Daily Member Requests Queue */}
      <Card
        title="Member Order Requests"
        subtitle={`All requests for ${selectedDate}`}
        action={
          <Button
            size="sm"
            disabled={pendingCount === 0 || actionLoading}
            loading={actionLoading}
            onClick={handleAcceptAll}
          >
            <CheckCheck className="w-4 h-4" />
            Accept All ({pendingCount})
          </Button>
        }
      >
        {orders.length === 0 ? (
          <div className="py-10 text-center text-sm text-[#A8B3C4]">
            <Coffee className="w-8 h-8 mx-auto mb-2 text-[#8FAFD4]/50" />
            No orders submitted for {selectedDate} yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#FFFFFF14] text-[11px] font-semibold text-[#AAB7C8] uppercase tracking-wider">
                  <th className="py-3 pr-4">Member</th>
                  <th className="py-3 pr-4">Tea</th>
                  <th className="py-3 pr-4">Gathiya</th>
                  <th className="py-3 pr-4">Wafers</th>
                  <th className="py-3 pr-4">Total</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#FFFFFF10] text-sm">
                {orders.map((o) => {
                  const tone =
                    o.status === 'accepted'
                      ? 'success'
                      : o.status === 'rejected'
                        ? 'danger'
                        : 'warning';
                  return (
                    <tr key={o.id} className="hover:bg-[#FFFFFF05] transition-colors">
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-[#F4F6FA]">
                          {o.member_name}
                        </div>
                        <div className="text-xs text-[#8FAFD4] font-mono">
                          @{o.member_username}
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-[#DCE3EC]">
                        {o.tea_price > 0 ? `₹${o.tea_price}` : 'None'}
                      </td>
                      <td className="py-3 pr-4 text-[#A8B3C4]">{o.gathiya_qty} pkt</td>
                      <td className="py-3 pr-4 text-[#A8B3C4]">{o.wafers_qty} pkt</td>
                      <td className="py-3 pr-4 font-bold text-[#DCE3EC]">
                        ₹{o.total_amount}
                      </td>
                      <td className="py-3 pr-4">
                        <Badge tone={tone}>{o.status}</Badge>
                        {o.reviewed_at && (
                          <div className="text-[11px] text-[#A8B3C4] mt-1 font-mono">
                            {o.reviewed_at}
                          </div>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        {o.status === 'pending' ? (
                          <div className="inline-flex gap-1.5">
                            <Button
                              size="sm"
                              disabled={actionLoading}
                              onClick={() => handleOrderAction(o.id, 'accept')}
                            >
                              <Check className="w-3.5 h-3.5" />
                              Accept
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              disabled={actionLoading}
                              onClick={() => handleOrderAction(o.id, 'reject')}
                            >
                              <X className="w-3.5 h-3.5" />
                              Reject
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-[#A8B3C4]">Locked</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Reset PIN Inline Panel */}
      {resetTarget && (
        <Card
          title={`Reset PIN for ${resetTarget.name}`}
          subtitle={`Username: @${resetTarget.username}`}
        >
          <form onSubmit={handleResetPin} className="flex flex-col sm:flex-row gap-3 items-end">
            <div className="flex-1 w-full">
              <label className="block text-xs font-medium uppercase tracking-wider text-[#AAB7C8] mb-1.5">
                New PIN (4–6 digits)
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                required
                className="mp-input w-full px-3.5 py-2 rounded-xl text-sm tracking-[0.35em]"
              />
            </div>
            <div className="flex gap-2">
              <Button type="submit" loading={resetting}>
                Save PIN
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setResetTarget(null);
                  setNewPin('');
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Member Directory */}
      <Card
        title="Member Accounts (6)"
        subtitle="Role-based access and PIN management"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#FFFFFF14] text-[11px] font-semibold text-[#AAB7C8] uppercase tracking-wider">
                <th className="py-3 pr-4">ID</th>
                <th className="py-3 pr-4">Name</th>
                <th className="py-3 pr-4">Username</th>
                <th className="py-3 pr-4">Role</th>
                <th className="py-3 pr-4">Status</th>
                <th className="py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#FFFFFF10] text-sm">
              {(overview?.members || []).map((m) => (
                <tr key={m.id} className="hover:bg-[#FFFFFF05] transition-colors">
                  <td className="py-3 pr-4 font-mono text-xs text-[#A8B3C4]">#{m.id}</td>
                  <td className="py-3 pr-4 font-semibold text-[#F4F6FA]">{m.name}</td>
                  <td className="py-3 pr-4 font-mono text-xs text-[#8FAFD4]">
                    @{m.username}
                  </td>
                  <td className="py-3 pr-4">
                    <Badge tone={m.role === 'admin' ? 'platinum' : 'navy'}>
                      {m.role}
                    </Badge>
                  </td>
                  <td className="py-3 pr-4">
                    <Badge tone={m.is_active ? 'success' : 'danger'}>
                      {m.is_active ? 'Active' : 'Inactive'}
                    </Badge>
                  </td>
                  <td className="py-3 text-right">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setResetTarget(m);
                        setNewPin('');
                        setFeedback('');
                      }}
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Reset PIN
                    </Button>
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
