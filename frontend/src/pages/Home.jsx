import { Link, useOutletContext } from 'react-router-dom';
import { NoticeList } from '@/components/Notices';
import { difference } from '@/lib/dayEnd';
import { amount, cents, rs } from '@/lib/money';
import { useDays, useHome } from '@/lib/queries';
import { cn, errorMessage, formatDate, formatTime } from '@/lib/utils';

const Figure = ({ label, value, to, children }) => (
  <Link to={to} className="block rounded-lg border border-line p-4 hover:bg-sunken">
    <p className="text-[13px] text-muted">{label}</p>
    <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
    <p className="mt-1 text-[13px] text-muted">{children}</p>
  </Link>
);
const Overdue = ({ value }) => (cents(value) ? <span className="font-semibold text-danger">{rs(cents(value))} overdue</span> : 'Nothing overdue');

export function Home() {
  const { day } = useOutletContext();
  const home = useHome();
  const days = useDays().data ?? [];
  const { sales, customers, suppliers } = home.data ?? {};

  return (
    <div className="space-y-5 p-5">
      {home.error && !home.data && <p role="alert">{errorMessage(home.error)}</p>}
      {sales && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
          <Figure label="Sold today" value={rs(cents(sales.total))} to="/bills">
            {sales.bills} {sales.bills === 1 ? 'bill' : 'bills'}
            {sales.split && (
              <span className="block">
                Cash {amount(cents(sales.split.CASH))}, card {amount(cents(sales.split.CARD))}, credit {amount(cents(sales.split.CREDIT))}
              </span>
            )}
          </Figure>
          {customers && (
            <Figure label="Customers owe us" value={rs(cents(customers.owed))} to="/customers">
              <Overdue value={customers.overdue} />
            </Figure>
          )}
          {suppliers && (
            <Figure label="We owe suppliers" value={rs(cents(suppliers.owed))} to="/suppliers/bills">
              <Overdue value={suppliers.overdue} />
            </Figure>
          )}
        </div>
      )}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(340px,1fr))] items-start gap-4">
        <section className="overflow-hidden rounded-lg border border-line">
          <h2 className="border-b border-line px-4 py-3 font-bold">Needs attention</h2>
          <NoticeList />
        </section>
        <section className="overflow-hidden rounded-lg border border-line">
          <h2 className="border-b border-line px-4 py-3 font-bold">Days</h2>
          <p className="px-4 py-2.5 text-[13px]">
            <span className="font-semibold">{formatDate(day.businessDate)} is open.</span> {day.openedBy} opened it at {formatTime(day.openedAt)} with {rs(cents(day.openingCash))}.
          </p>
          {days.slice(0, 7).map(({ id, report: r }) => {
            const off = cents(r.difference);
            return (
              <p key={id} className="flex items-baseline gap-3 border-t border-line px-4 py-2.5 text-[13px]">
                <span className="flex-1">{formatDate(r.businessDate)}</span>
                <span className={cn(off < 0 ? 'text-danger' : 'text-muted')}>{off ? `Cash ${difference(off)}` : 'Cash correct'}</span>
                <span className="w-24 text-right font-semibold tabular-nums">{amount(cents(r.sales.total))}</span>
              </p>
            );
          })}
          {days.length > 0 && (
            <Link to="/day-end/past" className="block border-t border-line px-4 py-2.5 text-[13px] font-semibold text-primary hover:underline">
              See all days
            </Link>
          )}
        </section>
      </div>
    </div>
  );
}
