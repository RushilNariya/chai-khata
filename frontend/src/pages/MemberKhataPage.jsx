import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, IndianRupee, Receipt, Wallet } from 'lucide-react';
import { apiRequest } from '../api/client';
import { getCurrentMonthIST } from '../utils/date';
import { Alert, Button, Card, Spinner } from '../components/ui/CommonUI';

export function MemberKhataPage() {
  const [month, setMonth] = useState(() => getCurrentMonthIST());
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadKhata = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (startDate && endDate) {
        params.set('startDate', startDate);
        params.set('endDate', endDate);
      } else if (month) {
        params.set('month', month);
      }
      const res = await apiRequest(`/khata/my?${params.toString()}`);
      setData(res);
    } catch (err) {
      setError(err.message || 'Failed to load Khata');
    } finally {
      setLoading(false);
    }
  }, [month, startDate, endDate]);

  useEffect(() => {
    loadKhata();
    const interval = setInterval(loadKhata, 15000);
    return () => clearInterval(interval);
  }, [loadKhata]);

  if (loading && !data) {
    return <Spinner label="Loading your Khata..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#385B83]">
            Personal Ledger
          </p>
          <h2 className="text-2xl font-bold tracking-tight text-[#142B4A] mt-0.5">
            My Khata
          </h2>
          <p className="text-xs text-[#748197] mt-1">
            Daily, monthly, and all-time accepted tea &amp; snacks expenses.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={month}
            onChange={(e) => {
              setMonth(e.target.value);
              setStartDate('');
              setEndDate('');
            }}
            className="lg-input px-3 py-1.5 rounded-xl text-sm"
          />
          {(startDate || endDate) && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setStartDate('');
                setEndDate('');
              }}
            >
              Clear Dates
            </Button>
          )}
        </div>
      </div>

      {error && <Alert type="error">{error}</Alert>}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card elevated>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-[#748197] uppercase tracking-wider">
                Today&apos;s Expense
              </p>
              <p className="text-3xl font-bold tracking-tight text-[#142B4A] mt-1 tabular-nums">
                ₹{data?.totals?.dailyExpense ?? 0}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#DCE8F5] border border-[#E4EAF2] flex items-center justify-center text-[#142B4A]">
              <IndianRupee className="w-5 h-5" strokeWidth={1.8} />
            </div>
          </div>
        </Card>

        <Card elevated>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-[#748197] uppercase tracking-wider">
                Monthly ({month})
              </p>
              <p className="text-3xl font-bold tracking-tight text-[#142B4A] mt-1 tabular-nums">
                ₹{data?.totals?.monthlyExpense ?? 0}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#DCE8F5] border border-[#E4EAF2] flex items-center justify-center text-[#385B83]">
              <CalendarDays className="w-5 h-5" strokeWidth={1.8} />
            </div>
          </div>
        </Card>

        <Card glass elevated>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-[#748197] uppercase tracking-wider">
                All-Time Total
              </p>
              <p className="text-3xl font-bold tracking-tight text-[#269B70] mt-1 tabular-nums">
                ₹{data?.totals?.allTimeExpense ?? 0}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#269B70]/12 border border-[#269B70]/25 flex items-center justify-center text-[#269B70]">
              <Wallet className="w-5 h-5" strokeWidth={1.8} />
            </div>
          </div>
        </Card>
      </div>

      <Card
        elevated
        title="Date-wise Expense History"
        subtitle="Only accepted orders are recorded in your Khata"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="lg-input px-2.5 py-1 rounded-lg text-xs"
            />
            <span className="text-xs text-[#748197]">to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="lg-input px-2.5 py-1 rounded-lg text-xs"
            />
          </div>
        }
      >
        {(data?.history || []).length === 0 ? (
          <div className="py-10 text-center text-sm text-[#748197]">
            <Receipt className="w-8 h-8 mx-auto mb-2 text-[#385B83]/45" />
            No recorded expenses for the selected period.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4EAF2] text-[11px] font-semibold text-[#385B83] uppercase tracking-wider">
                  <th className="py-3 pr-4">Date</th>
                  <th className="py-3 pr-4">Tea</th>
                  <th className="py-3 pr-4">Gathiya</th>
                  <th className="py-3 pr-4">Wafers</th>
                  <th className="py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4EAF2] text-sm">
                {data.history.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F5F8FC] transition-colors">
                    <td className="py-3 pr-4 font-mono text-xs text-[#17263B]">
                      {item.expense_date}
                    </td>
                    <td className="py-3 pr-4 text-[#17263B]">
                      {item.tea_price > 0 ? `₹${item.tea_price}` : 'None'}
                    </td>
                    <td className="py-3 pr-4 text-[#748197]">{item.gathiya_qty} pkt</td>
                    <td className="py-3 pr-4 text-[#748197]">{item.wafers_qty} pkt</td>
                    <td className="py-3 text-right font-bold text-[#142B4A] tabular-nums">
                      ₹{item.amount}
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
