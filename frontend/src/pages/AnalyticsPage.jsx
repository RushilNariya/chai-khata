import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Calendar,
  Download,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  TrendingUp,
  Users,
} from 'lucide-react';
import { apiDownload, apiRequest } from '../api/client';
import { formatTimeIST, getTodayIST } from '../utils/date';
import { Alert, Badge, Button, Card, Spinner } from '../components/ui/CommonUI';

const DATE_PRESETS = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'last7', label: 'Last 7 Days' },
  { key: 'last30', label: 'Last 30 Days' },
  { key: 'this_month', label: 'This Month' },
  { key: 'prev_month', label: 'Prev Month' },
  { key: 'custom', label: 'Custom' },
];

function safeFilePart(name) {
  return String(name || 'Member')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'Member';
}

function DailyTrendChart({ days, title }) {
  const maxVal = useMemo(
    () => Math.max(10, ...days.map((d) => Number(d.totalAmount || 0))),
    [days]
  );

  if (days.length === 0) {
    return (
      <p className="text-sm text-[#748197] py-6 text-center">
        No accepted orders in this date range.
      </p>
    );
  }

  return (
    <div>
      {title && (
        <p className="text-xs font-semibold uppercase tracking-wider text-[#385B83] mb-3">
          {title}
        </p>
      )}
      <div className="flex items-end gap-1.5 sm:gap-2 h-36 pt-4 pb-1 overflow-x-auto">
        {days.map((d) => {
          const pct = Math.max(6, Math.round((Number(d.totalAmount) / maxVal) * 100));
          return (
            <div
              key={d.date}
              className="flex-1 min-w-[28px] max-w-[48px] flex flex-col items-center justify-end h-full gap-1"
              title={`${d.date}: ₹${d.totalAmount} (${d.orderCount} orders)`}
            >
              <span className="text-[10px] font-semibold text-[#142B4A] tabular-nums">
                ₹{d.totalAmount}
              </span>
              <div className="w-full flex-1 flex items-end">
                <div
                  className="w-full rounded-t-lg bg-gradient-to-t from-[#142B4A] to-[#385B83] transition-all"
                  style={{ height: `${pct}%` }}
                />
              </div>
              <span className="text-[10px] font-mono text-[#748197] truncate max-w-full">
                {d.date.slice(5)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AnalyticsPage() {
  const [rangeKey, setRangeKey] = useState('last7');
  const [customStart, setCustomStart] = useState(() => getTodayIST());
  const [customEnd, setCustomEnd] = useState(() => getTodayIST());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const syncVersionRef = useRef(null);

  const buildQueryString = useCallback(() => {
    const params = new URLSearchParams({ range: rangeKey });
    if (rangeKey === 'custom') {
      params.set('startDate', customStart);
      params.set('endDate', customEnd);
    }
    return params.toString();
  }, [rangeKey, customStart, customEnd]);

  const loadAnalytics = useCallback(
    async (silent = false) => {
      if (rangeKey === 'custom' && (!customStart || !customEnd || customStart > customEnd)) {
        if (!silent) setError('Select a valid start and end date.');
        return;
      }
      if (!silent) setLoading(true);
      try {
        const res = await apiRequest(`/analytics/dashboard?${buildQueryString()}`);
        setData(res);
        if (res.syncVersion !== undefined) {
          syncVersionRef.current = res.syncVersion;
        }
        setError('');
      } catch (err) {
        if (!silent) setError(err.message || 'Failed to load analytics');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [buildQueryString, rangeKey, customStart, customEnd]
  );

  const checkSyncAndRefresh = useCallback(async () => {
    try {
      const sync = await apiRequest('/sync/version');
      if (sync.syncVersion !== syncVersionRef.current) {
        await loadAnalytics(true);
      }
    } catch {
      // Ignore transient background errors
    }
  }, [loadAnalytics]);

  useEffect(() => {
    loadAnalytics(false);
    const interval = setInterval(() => {
      if (!document.hidden) checkSyncAndRefresh();
    }, 5000);
    return () => clearInterval(interval);
  }, [loadAnalytics, checkSyncAndRefresh]);

  const handleExport = async (kind) => {
    setError('');
    setFeedback('');
    setDownloading(kind);
    try {
      const qs = buildQueryString();
      const memberPart = safeFilePart(data?.member?.member?.name);
      const tag = data?.range?.fileTag || 'Report';
      let filename = '';

      if (kind === 'my-pdf') {
        filename = `Chai-Khata-${memberPart}-${tag}-Report.pdf`;
        await apiDownload(`/analytics/export/my.pdf?${qs}`, filename);
      } else if (kind === 'my-xlsx') {
        filename = `Chai-Khata-${memberPart}-${tag}-Report.xlsx`;
        await apiDownload(`/analytics/export/my.xlsx?${qs}`, filename);
      } else if (kind === 'group-pdf') {
        filename = `Chai-Khata-Group-${tag}-Report.pdf`;
        await apiDownload(`/analytics/export/group.pdf?${qs}`, filename);
      } else if (kind === 'group-xlsx') {
        filename = `Chai-Khata-Group-${tag}-Report.xlsx`;
        await apiDownload(`/analytics/export/group.xlsx?${qs}`, filename);
      }
      if (filename) {
        setFeedback(`Downloaded ${filename}`);
      }
    } catch (err) {
      setError(err.message || 'Failed to export report');
    } finally {
      setDownloading('');
    }
  };

  if (loading && !data) {
    return <Spinner label="Loading Data Analytics..." />;
  }

  const my = data?.member;
  const group = data?.group;
  const activeRange = data?.range;

  return (
    <div className="space-y-5">
      {/* Header + Date Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#385B83]">
            Insights &amp; Reports
          </p>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#142B4A] mt-0.5">
            Data Analytics
          </h2>
          {activeRange && (
            <p className="text-xs text-[#748197] mt-0.5">
              {activeRange.label} ({activeRange.startDate} to {activeRange.endDate})
            </p>
          )}
        </div>
        <Button variant="secondary" size="sm" onClick={() => loadAnalytics(false)}>
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </Button>
      </div>

      {/* Date Filter Bar */}
      <Card glass className="!p-3.5 sm:!p-4">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#385B83] mb-2.5">
          <Calendar className="w-3.5 h-3.5" />
          <span>Date Filter (IST)</span>
        </div>
        <div className="flex flex-wrap gap-1.5 sm:gap-2">
          {DATE_PRESETS.map((p) => {
            const active = rangeKey === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => setRangeKey(p.key)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer min-h-[38px] ${
                  active
                    ? 'lg-btn-navy'
                    : 'bg-[#F5F8FC] text-[#17263B] border border-[#E4EAF2] hover:bg-white'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {rangeKey === 'custom' && (
          <div className="mt-3 pt-3 border-t border-[#E4EAF2] grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
            <div>
              <label className="block text-[11px] font-medium text-[#748197] mb-1">
                Start Date
              </label>
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="lg-input w-full px-3 py-2 rounded-xl text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#748197] mb-1">
                End Date
              </label>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="lg-input w-full px-3 py-2 rounded-xl text-xs"
              />
            </div>
            <Button size="sm" onClick={() => loadAnalytics(false)} className="w-full sm:w-auto">
              Apply Range
            </Button>
          </div>
        )}
      </Card>

      {error && <Alert type="error">{error}</Alert>}
      {feedback && <Alert type="success">{feedback}</Alert>}

      {/* Export Center */}
      <Card
        elevated
        title="Export Reports (PDF & Excel)"
        subtitle="Downloads match your selected date range"
        action={<Download className="w-4 h-4 text-[#385B83]" />}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <Button
            size="md"
            loading={downloading === 'my-pdf'}
            onClick={() => handleExport('my-pdf')}
            className="w-full justify-center"
          >
            <FileText className="w-4 h-4 shrink-0" />
            <span className="truncate">Download My Report (PDF)</span>
          </Button>
          <Button
            size="md"
            variant="secondary"
            loading={downloading === 'my-xlsx'}
            onClick={() => handleExport('my-xlsx')}
            className="w-full justify-center"
          >
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            <span className="truncate">Download My Report (Excel)</span>
          </Button>
          <Button
            size="md"
            loading={downloading === 'group-pdf'}
            onClick={() => handleExport('group-pdf')}
            className="w-full justify-center"
          >
            <FileText className="w-4 h-4 shrink-0" />
            <span className="truncate">Download Group Report (PDF)</span>
          </Button>
          <Button
            size="md"
            variant="secondary"
            loading={downloading === 'group-xlsx'}
            onClick={() => handleExport('group-xlsx')}
            className="w-full justify-center"
          >
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            <span className="truncate">Download Group Report (Excel)</span>
          </Button>
        </div>
      </Card>

      {/* PART A: Individual Member Analytics */}
      {my && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#142B4A]" />
              <h3 className="text-base sm:text-lg font-bold text-[#142B4A]">
                My Analytics — {my.member.name}
              </h3>
            </div>
            <Badge tone="navy">Avg ₹{my.summary.averagePerDay}/day</Badge>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
            <Card glass elevated className="!p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-[#748197]">Spent</p>
              <p className="text-2xl font-bold text-[#142B4A] mt-0.5 tabular-nums">
                ₹{my.summary.grandTotal}
              </p>
            </Card>
            <Card elevated className="!p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-[#748197]">Orders</p>
              <p className="text-2xl font-bold text-[#142B4A] mt-0.5 tabular-nums">
                {my.summary.acceptedOrderCount}
              </p>
            </Card>
            <Card elevated className="!p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-[#748197]">Chai Cups</p>
              <p className="text-2xl font-bold text-[#385B83] mt-0.5 tabular-nums">
                {my.summary.totalChaiCups}
              </p>
            </Card>
            <Card elevated className="!p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-[#748197]">Gathiya</p>
              <p className="text-2xl font-bold text-[#17263B] mt-0.5 tabular-nums">
                {my.summary.gathiyaPackets}
              </p>
            </Card>
            <Card elevated className="!p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-[#748197]">Wafers</p>
              <p className="text-2xl font-bold text-[#17263B] mt-0.5 tabular-nums">
                {my.summary.wafersPackets}
              </p>
            </Card>
            <Card elevated className="!p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-[#748197]">Outstanding</p>
              <p className="text-2xl font-bold text-[#269B70] mt-0.5 tabular-nums">
                ₹{my.summary.currentOutstanding}
              </p>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card elevated title="My Item-wise Spending" subtitle="Accepted orders only">
              <div className="space-y-2.5">
                {my.itemBreakdown.map((it) => {
                  const pct =
                    my.summary.grandTotal > 0
                      ? Math.round((it.amount / my.summary.grandTotal) * 100)
                      : 0;
                  return (
                    <div key={it.key} className="space-y-1">
                      <div className="flex items-center justify-between text-xs sm:text-sm">
                        <span className="font-semibold text-[#17263B]">{it.label}</span>
                        <span className="text-[#748197] tabular-nums">
                          {it.quantity} {it.unit} &middot;{' '}
                          <strong className="text-[#142B4A]">₹{it.amount}</strong>
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[#F5F8FC] border border-[#E4EAF2] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#142B4A]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
                <div className="pt-2 border-t border-[#E4EAF2] flex items-center justify-between text-sm font-bold text-[#142B4A]">
                  <span>Total</span>
                  <span className="tabular-nums">₹{my.summary.grandTotal}</span>
                </div>
              </div>
            </Card>

            <Card elevated title="My Daily Spending Trend" subtitle="Accepted expense per day">
              <DailyTrendChart days={my.dailyBreakdown} />
            </Card>
          </div>

          <Card
            elevated
            title={`My Orders in Range (${my.orders.length})`}
            subtitle="Only accepted orders count toward totals"
          >
            {my.orders.length === 0 ? (
              <p className="text-sm text-[#748197] py-4">No orders in this date range.</p>
            ) : (
              <>
                <div className="space-y-2.5 md:hidden">
                  {my.orders.map((o) => {
                    const tone =
                      o.status === 'accepted'
                        ? 'success'
                        : o.status === 'rejected'
                          ? 'danger'
                          : 'warning';
                    return (
                      <div
                        key={o.id}
                        className="p-3 rounded-xl bg-[#F5F8FC] border border-[#E4EAF2] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-[#385B83]">
                              #{String(o.id).padStart(3, '0')}
                            </span>
                            <span className="font-mono text-xs text-[#748197]">
                              {o.order_date}
                              {o.created_at ? ` · ${formatTimeIST(o.created_at)}` : ''}
                            </span>
                            <Badge tone={tone}>{o.status}</Badge>
                          </div>
                          <p className="text-xs text-[#17263B] mt-1 truncate">
                            {o.tea_price > 0 ? `₹${o.tea_price} Chai` : 'No Tea'}
                            {o.gathiya_qty > 0 ? ` · ${o.gathiya_qty} Gathiya` : ''}
                            {o.wafers_qty > 0 ? ` · ${o.wafers_qty} Wafers` : ''}
                          </p>
                        </div>
                        <span className="font-bold text-sm text-[#142B4A] tabular-nums shrink-0">
                          ₹{o.total_amount}
                        </span>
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
                      {my.orders.map((o) => {
                        const tone =
                          o.status === 'accepted'
                            ? 'success'
                            : o.status === 'rejected'
                              ? 'danger'
                              : 'warning';
                        return (
                          <tr key={o.id} className="hover:bg-[#F5F8FC]">
                            <td className="py-2.5 pr-3 font-mono text-xs text-[#385B83]">
                              #{String(o.id).padStart(3, '0')}
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-xs text-[#17263B]">
                              <span>{o.order_date}</span>
                              {o.created_at && (
                                <span className="block text-[11px] text-[#748197]">
                                  {formatTimeIST(o.created_at)}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 pr-3 text-[#17263B]">
                              {o.tea_price > 0 ? `₹${o.tea_price}` : 'None'}
                            </td>
                            <td className="py-2.5 pr-3 text-[#748197]">{o.gathiya_qty}</td>
                            <td className="py-2.5 pr-3 text-[#748197]">{o.wafers_qty}</td>
                            <td className="py-2.5 pr-3">
                              <Badge tone={tone}>{o.status}</Badge>
                            </td>
                            <td className="py-2.5 text-right font-bold text-[#142B4A] tabular-nums">
                              ₹{o.total_amount}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>
        </div>
      )}

      {/* PART B: Combined Group Analytics */}
      {group && (
        <div className="space-y-4 pt-2">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#142B4A]" />
              <h3 className="text-base sm:text-lg font-bold text-[#142B4A]">
                Combined Group Analytics
              </h3>
            </div>
            <Badge tone="success">Grand Total ₹{group.summary.grandTotal}</Badge>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
            <Card glass elevated className="!p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-[#748197]">Group Total</p>
              <p className="text-2xl font-bold text-[#142B4A] mt-0.5 tabular-nums">
                ₹{group.summary.grandTotal}
              </p>
            </Card>
            <Card elevated className="!p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-[#748197]">Total Chai</p>
              <p className="text-2xl font-bold text-[#385B83] mt-0.5 tabular-nums">
                {group.summary.totalChaiCups}
              </p>
            </Card>
            <Card elevated className="!p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-[#748197]">₹10 / ₹15 / ₹20</p>
              <p className="text-sm font-bold text-[#17263B] mt-2 tabular-nums">
                {group.summary.tea10Count} / {group.summary.tea15Count} / {group.summary.tea20Count}
              </p>
            </Card>
            <Card elevated className="!p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-[#748197]">Gathiya</p>
              <p className="text-2xl font-bold text-[#17263B] mt-0.5 tabular-nums">
                {group.summary.gathiyaPackets}
              </p>
            </Card>
            <Card elevated className="!p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-[#748197]">Wafers</p>
              <p className="text-2xl font-bold text-[#17263B] mt-0.5 tabular-nums">
                {group.summary.wafersPackets}
              </p>
            </Card>
            <Card elevated className="!p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-[#748197]">Orders</p>
              <p className="text-2xl font-bold text-[#269B70] mt-0.5 tabular-nums">
                {group.summary.acceptedOrderCount}
              </p>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card
              elevated
              title="Member-wise Contribution"
              subtitle="Accepted orders share across all 6 members"
              action={<BarChart3 className="w-4 h-4 text-[#385B83]" />}
            >
              <div className="space-y-3">
                {group.memberBreakdown.map((m) => (
                  <div key={m.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs sm:text-sm">
                      <span className="font-semibold text-[#17263B]">
                        {m.name}{' '}
                        <span className="text-[11px] font-normal text-[#748197]">
                          ({m.orderCount} orders)
                        </span>
                      </span>
                      <span className="font-bold text-[#142B4A] tabular-nums">
                        ₹{m.totalAmount}{' '}
                        <span className="text-[11px] font-normal text-[#748197]">
                          ({m.sharePercent}%)
                        </span>
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#F5F8FC] border border-[#E4EAF2] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#142B4A] to-[#385B83]"
                        style={{ width: `${m.sharePercent}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card elevated title="Group Daily Spending Trend" subtitle="Collective accepted spending">
              <DailyTrendChart days={group.dailyBreakdown} />
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
