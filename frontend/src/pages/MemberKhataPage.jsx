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
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8FAFD4]">
            Personal Ledger
          </p>
          <h2 className="text-2xl font-bold tracking-tight text-[#F4F6FA] mt-0.5">
            My Khata
          </h2>
          <p className="text-xs text-[#A8B3C4] mt-1">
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
            className="mp-input px-3 py-1.5 rounded-xl text-sm"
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
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-[#A8B3C4] uppercase tracking-wider">
                Today&apos;s Expense
              </p>
              <p className="text-3xl font-bold tracking-tight text-[#F4F6FA] mt-1">
                ₹{data?.totals?.dailyExpense ?? 0}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#FFFFFF0A] border border-[#FFFFFF18] flex items-center justify-center text-[#DCE3EC]">
              <IndianRupee className="w-5 h-5" strokeWidth={1.8} />
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-[#A8B3C4] uppercase tracking-wider">
                Monthly ({month})
              </p>
              <p className="text-3xl font-bold tracking-tight text-[#F4F6FA] mt-1">
                ₹{data?.totals?.monthlyExpense ?? 0}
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
                All-Time Total
              </p>
              <p className="text-3xl font-bold tracking-tight text-[#55C99A] mt-1">
                ₹{data?.totals?.allTimeExpense ?? 0}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#FFFFFF0A] border border-[#FFFFFF18] flex items-center justify-center text-[#55C99A]">
              <Wallet className="w-5 h-5" strokeWidth={1.8} />
            </div>
          </div>
        </Card>
      </div>

      <Card
        title="Date-wise Expense History"
        subtitle="Only accepted orders are recorded in your Khata"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="mp-input px-2.5 py-1 rounded-lg text-xs"
            />
            <span className="text-xs text-[#A8B3C4]">to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="mp-input px-2.5 py-1 rounded-lg text-xs"
            />
          </div>
        }
      >
        {(data?.history || []).length === 0 ? (
          <div className="py-10 text-center text-sm text-[#A8B3C4]">
            <Receipt className="w-8 h-8 mx-auto mb-2 text-[#8FAFD4]/50" />
            No recorded expenses for the selected period.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#FFFFFF14] text-[11px] font-semibold text-[#AAB7C8] uppercase tracking-wider">
                  <th className="py-3 pr-4">Date</th>
                  <th className="py-3 pr-4">Tea</th>
                  <th className="py-3 pr-4">Gathiya</th>
                  <th className="py-3 pr-4">Wafers</th>
                  <th className="py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#FFFFFF10] text-sm">
                {data.history.map((item) => (
                  <tr key={item.id} className="hover:bg-[#FFFFFF05] transition-colors">
                    <td className="py-3 pr-4 font-mono text-xs text-[#F4F6FA]">
                      {item.expense_date}
                    </td>
                    <td className="py-3 pr-4 text-[#DCE3EC]">
                      {item.tea_price > 0 ? `₹${item.tea_price}` : 'None'}
                    </td>
                    <td className="py-3 pr-4 text-[#A8B3C4]">{item.gathiya_qty} pkt</td>
                    <td className="py-3 pr-4 text-[#A8B3C4]">{item.wafers_qty} pkt</td>
                    <td className="py-3 text-right font-bold text-[#DCE3EC]">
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
