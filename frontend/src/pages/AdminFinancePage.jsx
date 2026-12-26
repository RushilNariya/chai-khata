import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Cloud,
  Download,
  FileSpreadsheet,
  IndianRupee,
  Receipt,
  RefreshCw,
  Upload,
  Wallet,
} from 'lucide-react';
import { apiDownload, apiRequest, apiUpload } from '../api/client';
import { getCurrentMonthIST, getTodayIST } from '../utils/date';
import { Alert, Badge, Button, Card, Spinner } from '../components/ui/CommonUI';

export function AdminFinancePage() {
  const [month, setMonth] = useState(() => getCurrentMonthIST());
  const [memberFilter, setMemberFilter] = useState('');
  const [overview, setOverview] = useState(null);
  const [paymentsData, setPaymentsData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Payment form
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(() => getTodayIST());
  const [payMode, setPayMode] = useState('cash');
  const [payNote, setPayNote] = useState('');
  const [paying, setPaying] = useState(false);

  // Excel backup & Google Sheets sync
  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [sheetsStatus, setSheetsStatus] = useState(null);
  const [syncingSheets, setSyncingSheets] = useState(false);
  const fileInputRef = useRef(null);

  const loadFinance = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    if (!silent) setError('');
    try {
      const params = new URLSearchParams();
      if (month) params.set('month', month);
      if (memberFilter) params.set('memberId', memberFilter);

      const [ov, pay, sheets] = await Promise.all([
        apiRequest(`/khata/admin/overview?${params.toString()}`),
        apiRequest('/khata/admin/payments'),
        apiRequest('/admin/sheets/status'),
      ]);
      setOverview(ov);
      setPaymentsData(pay);
      setSheetsStatus(sheets);
    } catch (err) {
      if (!silent) setError(err.message || 'Failed to load financial data');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [month, memberFilter]);

  useEffect(() => {
    loadFinance(false);
    const interval = setInterval(() => loadFinance(true), 15000);
    return () => clearInterval(interval);
  }, [loadFinance]);

  const handleRecordPayment = async (e) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    setPaying(true);
    try {
      const res = await apiRequest('/khata/admin/payments', {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(payAmount),
          payment_date: payDate,
          payment_mode: payMode,
          note: payNote,
        }),
      });
      setFeedback(res.message);
      setPayAmount('');
      setPayNote('');
      await loadFinance();
    } catch (err) {
      setError(err.message || 'Failed to record payment');
    } finally {
      setPaying(false);
    }
  };

  const handleExportExcel = async () => {
    setError('');
    setFeedback('');
    setExporting(true);
    try {
      const today = new Date().toLocaleDateString('en-CA');
      await apiDownload('/backup/export', `chai_khata_backup_${today}.xlsx`);
      setFeedback('Excel backup downloaded successfully.');
    } catch (err) {
      setError(err.message || 'Excel export failed');
    } finally {
      setExporting(false);
    }
  };

  const handleRestoreExcel = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setFeedback('');
    setRestoring(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiUpload('/backup/restore', formData);
      setFeedback(
        `${res.message}: ${res.restoredOrders} orders, ${res.restoredExpenses} expenses, ${res.restoredPayments} payments.`
      );
      await loadFinance();
    } catch (err) {
      setError(err.message || 'Backup restoration failed');
    } finally {
      setRestoring(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSheetsSync = async () => {
    setError('');
    setFeedback('');
    setSyncingSheets(true);
    try {
      const res = await apiRequest('/admin/sheets/sync', { method: 'POST' });
      setFeedback(
        `Google Sheets synchronized (${res.expenseCount} expenses, ${res.paymentCount} payments).`
      );
      await loadFinance();
    } catch (err) {
      setError(err.message || 'Google Sheets sync failed');
    } finally {
      setSyncingSheets(false);
    }
  };

  if (loading && !overview) {
    return <Spinner label="Loading Khata & Payments..." />;
  }

  const shopkeeper = paymentsData?.shopkeeper || overview?.shopkeeper || {
    totalBill: 0,
    totalPaid: 0,
    pendingAmount: 0,
  };

  const maxMemberAllTime = Math.max(
    1,
    ...(overview?.memberSummaries || []).map((m) => m.allTimeExpense)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8FAFD4]">
            Treasury &amp; Ledger
          </p>
          <h2 className="text-2xl font-bold tracking-tight text-[#F4F6FA] mt-0.5">
            Khata, Expenses &amp; Payments
          </h2>
          <p className="text-xs text-[#A8B3C4] mt-1">
            Group expense ledger, shopkeeper settlements, monthly analytics, and backups.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="mp-input px-3 py-1.5 rounded-xl text-sm"
          />
          <Button variant="secondary" size="sm" onClick={() => loadFinance(false)}>
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </Button>
        </div>
      </div>

      {error && <Alert type="error">{error}</Alert>}
      {feedback && <Alert type="success">{feedback}</Alert>}

      {/* Shopkeeper Balance & Group Totals */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-[#A8B3C4] uppercase tracking-wider">
                Total Shopkeeper Bill
              </p>
              <p className="text-3xl font-bold tracking-tight text-[#F4F6FA] mt-1">
                ₹{shopkeeper.totalBill}
              </p>
              <p className="text-xs text-[#A8B3C4] mt-1">
                Today: ₹{overview?.groupTotals?.todayTotal ?? 0} &middot; Month: ₹
                {overview?.groupTotals?.monthlyTotal ?? 0}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#FFFFFF0A] border border-[#FFFFFF18] flex items-center justify-center text-[#DCE3EC]">
              <Receipt className="w-5 h-5" strokeWidth={1.8} />
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-[#A8B3C4] uppercase tracking-wider">
                Total Amount Paid
              </p>
              <p className="text-3xl font-bold tracking-tight text-[#55C99A] mt-1">
                ₹{shopkeeper.totalPaid}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#55C99A]/10 border border-[#55C99A]/25 flex items-center justify-center text-[#55C99A]">
              <IndianRupee className="w-5 h-5" strokeWidth={1.8} />
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-[#A8B3C4] uppercase tracking-wider">
                Remaining Pending
              </p>
              <p className="text-3xl font-bold tracking-tight text-[#E8B45B] mt-1">
                ₹{shopkeeper.pendingAmount}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#E8B45B]/10 border border-[#E8B45B]/25 flex items-center justify-center text-[#E8B45B]">
              <Wallet className="w-5 h-5" strokeWidth={1.8} />
            </div>
          </div>
        </Card>
      </div>

      {/* Record Shopkeeper Payment & Excel / Sheets Backup */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card
          title="Record Shopkeeper Payment"
          subtitle={`Max payable: ₹${shopkeeper.pendingAmount}`}
        >
          <form onSubmit={handleRecordPayment} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium uppercase tracking-wider text-[#AAB7C8] mb-1.5">
                  Amount (₹)
                </label>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, shopkeeper.pendingAmount)}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder="e.g. 100"
                  required
                  className="mp-input w-full px-3 py-2 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium uppercase tracking-wider text-[#AAB7C8] mb-1.5">
                  Payment Date
                </label>
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  required
                  className="mp-input w-full px-3 py-2 rounded-xl text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium uppercase tracking-wider text-[#AAB7C8] mb-1.5">
                  Mode
                </label>
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value)}
                  className="mp-input w-full px-3 py-2 rounded-xl text-sm"
                >
                  <option value="cash" className="bg-[#101C30]">Cash</option>
                  <option value="upi" className="bg-[#101C30]">UPI</option>
                  <option value="bank" className="bg-[#101C30]">Bank Transfer</option>
                  <option value="other" className="bg-[#101C30]">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium uppercase tracking-wider text-[#AAB7C8] mb-1.5">
                  Note (Optional)
                </label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="e.g. Weekly settlement"
                  maxLength={250}
                  className="mp-input w-full px-3 py-2 rounded-xl text-sm"
                />
              </div>
            </div>
            <Button
              type="submit"
              loading={paying}
              disabled={shopkeeper.pendingAmount <= 0}
            >
              Record Payment
            </Button>
          </form>
        </Card>

        <Card
          title="Excel Export, Backup &amp; Cloud Sync"
          subtitle="Download .xlsx archive, restore backup, or sync Google Sheets"
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3 text-sm text-[#A8B3C4]">
              <FileSpreadsheet className="w-5 h-5 text-[#8FAFD4] shrink-0 mt-0.5" />
              <p>
                Exports all Members, Daily Orders, Expenses, and Shopkeeper Payments into a
                multi-sheet <span className="font-mono text-[#DCE3EC]">.xlsx</span> workbook.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button onClick={handleExportExcel} loading={exporting}>
                <Download className="w-4 h-4" />
                Export Excel (.xlsx)
              </Button>

              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx"
                onChange={handleRestoreExcel}
                className="hidden"
              />
              <Button
                variant="secondary"
                loading={restoring}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="w-4 h-4" />
                Restore Backup (.xlsx)
              </Button>
            </div>

            <div className="pt-3 border-t border-[#FFFFFF14] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-[#A8B3C4]">
                <Cloud className="w-4 h-4 text-[#8FAFD4]" />
                <span>
                  Google Sheets:{' '}
                  <strong className="text-[#DCE3EC]">
                    {sheetsStatus?.configured ? 'Configured' : 'Not Configured'}
                  </strong>
                  {sheetsStatus?.lastSyncAt ? ` (Last: ${sheetsStatus.lastSyncAt})` : ''}
                </span>
              </div>
              <Button
                variant="secondary"
                size="sm"
                loading={syncingSheets}
                onClick={handleSheetsSync}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Sync Sheets
              </Button>
            </div>
          </div>
        </Card>
      </div>

      {/* Member-wise Khata Summary with visual share bar */}
      <Card
        title="Member-wise Khata Summary"
        subtitle={`Individual totals for ${month} and All-Time`}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#FFFFFF14] text-[11px] font-semibold text-[#AAB7C8] uppercase tracking-wider">
                <th className="py-3 pr-4">Member</th>
                <th className="py-3 pr-4">Today</th>
                <th className="py-3 pr-4">Month ({month})</th>
                <th className="py-3 pr-4">All-Time</th>
                <th className="py-3 pr-4 w-36 hidden sm:table-cell">Share</th>
                <th className="py-3 text-right">Orders</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#FFFFFF10] text-sm">
              {(overview?.memberSummaries || []).map((m) => {
                const pct = Math.round((m.allTimeExpense / maxMemberAllTime) * 100);
                return (
                  <tr key={m.id} className="hover:bg-[#FFFFFF05] transition-colors">
                    <td className="py-3 pr-4 font-semibold text-[#F4F6FA]">
                      {m.name}
                    </td>
                    <td className="py-3 pr-4 text-[#A8B3C4]">₹{m.todayExpense}</td>
                    <td className="py-3 pr-4 text-[#A8B3C4]">₹{m.monthlyExpense}</td>
                    <td className="py-3 pr-4 font-bold text-[#DCE3EC]">
                      ₹{m.allTimeExpense}
                    </td>
                    <td className="py-3 pr-4 hidden sm:table-cell">
                      <div className="w-full h-1.5 rounded-full bg-[#101C30] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#8FAFD4] to-[#DCE3EC]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-3 text-right font-mono text-xs text-[#AAB7C8]">
                      {m.orderCount}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Monthly Expense Reports & Payment History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card title="Monthly Expense Reports" subtitle="Aggregated by month">
          {(overview?.monthlyReport || []).length === 0 ? (
            <p className="text-sm text-[#A8B3C4] py-4">No monthly expenses yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#FFFFFF14] text-[11px] text-[#AAB7C8] uppercase tracking-wider">
                    <th className="py-2.5 pr-3">Month</th>
                    <th className="py-2.5 pr-3">Orders</th>
                    <th className="py-2.5 pr-3">Gathiya</th>
                    <th className="py-2.5 pr-3">Wafers</th>
                    <th className="py-2.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#FFFFFF10]">
                  {overview.monthlyReport.map((r) => (
                    <tr key={r.month}>
                      <td className="py-2.5 pr-3 font-mono text-xs font-semibold text-[#F4F6FA]">
                        {r.month}
                      </td>
                      <td className="py-2.5 pr-3 text-[#A8B3C4]">{r.orderCount}</td>
                      <td className="py-2.5 pr-3 text-[#A8B3C4]">{r.gathiyaPackets}</td>
                      <td className="py-2.5 pr-3 text-[#A8B3C4]">{r.wafersPackets}</td>
                      <td className="py-2.5 text-right font-bold text-[#DCE3EC]">
                        ₹{r.totalAmount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Shopkeeper Payment History" subtitle="Recorded settlements">
          {(paymentsData?.payments || []).length === 0 ? (
            <p className="text-sm text-[#A8B3C4] py-4">No payments recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#FFFFFF14] text-[11px] text-[#AAB7C8] uppercase tracking-wider">
                    <th className="py-2.5 pr-3">Date</th>
                    <th className="py-2.5 pr-3">Mode</th>
                    <th className="py-2.5 pr-3">Note</th>
                    <th className="py-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#FFFFFF10]">
                  {paymentsData.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-3 font-mono text-xs text-[#F4F6FA]">
                        {p.payment_date}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge tone="platinum">{p.payment_mode}</Badge>
                      </td>
                      <td className="py-2.5 pr-3 text-[#A8B3C4]">{p.note || '—'}</td>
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

      {/* Filtered Expense Ledger */}
      <Card
        title="Group Expense History"
        subtitle="Filter by member"
        action={
          <select
            value={memberFilter}
            onChange={(e) => setMemberFilter(e.target.value)}
            className="mp-input px-3 py-1.5 rounded-xl text-xs"
          >
            <option value="" className="bg-[#101C30]">All Members</option>
            {(overview?.memberSummaries || []).map((m) => (
              <option key={m.id} value={m.id} className="bg-[#101C30]">
                {m.name}
              </option>
            ))}
          </select>
        }
      >
        {(overview?.expenses || []).length === 0 ? (
          <p className="text-sm text-[#A8B3C4] py-4">No expenses match this filter.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#FFFFFF14] text-[11px] font-semibold text-[#AAB7C8] uppercase tracking-wider">
                  <th className="py-3 pr-4">Date</th>
                  <th className="py-3 pr-4">Member</th>
                  <th className="py-3 pr-4">Tea</th>
                  <th className="py-3 pr-4">Gathiya</th>
                  <th className="py-3 pr-4">Wafers</th>
                  <th className="py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#FFFFFF10]">
                {overview.expenses.map((e) => (
                  <tr key={e.id} className="hover:bg-[#FFFFFF05] transition-colors">
                    <td className="py-2.5 pr-4 font-mono text-xs text-[#F4F6FA]">
                      {e.expense_date}
                    </td>
                    <td className="py-2.5 pr-4 text-[#DCE3EC]">{e.member_name}</td>
                    <td className="py-2.5 pr-4 text-[#A8B3C4]">
                      {e.tea_price > 0 ? `₹${e.tea_price}` : 'None'}
                    </td>
                    <td className="py-2.5 pr-4 text-[#A8B3C4]">{e.gathiya_qty} pkt</td>
                    <td className="py-2.5 pr-4 text-[#A8B3C4]">{e.wafers_qty} pkt</td>
                    <td className="py-2.5 text-right font-bold text-[#DCE3EC]">
                      ₹{e.amount}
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
