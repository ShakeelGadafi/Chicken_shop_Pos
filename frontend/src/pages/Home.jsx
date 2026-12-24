import { Link, useOutletContext } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { NoticeList } from '@/components/Notices';
import { difference } from '@/lib/dayEnd';
import { amount, cents, rs } from '@/lib/money';
import { canOpen } from '@/lib/permissions';
import { useDays, useHome } from '@/lib/queries';
import { cn, errorMessage, formatDate, formatTime } from '@/lib/utils';

const Figure = ({ label, value, to, children }) => {
  const { user } = useAuth();
  const [Box, link] = canOpen(user, to) ? [Link, { to }] : ['div'];
  return (
    <Box {...link} className={cn('block rounded-lg border border-line p-5', link && 'transition-colors hover:bg-sunken')}>
      <p className="text-[13px] text-muted">{label}</p>
      <p className="mt-1 text-[28px] leading-9 font-semibold tabular-nums">{value}</p>
      <p className="mt-1 text-[13px] text-muted">{children}</p>
    </Box>
  );
};
const Overdue = ({ value }) => (cents(value) ? <span className="font-semibold text-danger">{rs(cents(value))} overdue</span> : 'Nothing overdue');

const DAYS = 14;
const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
/** The next round amount above the highest day, in cents: 1, 2 or 5 and zeros. */
const ceiling = (value) => {
  const unit = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 5, 10].map((n) => n * unit).find((n) => n >= value);
};

/** Sales of each of the last two weeks' dates. Two days closed on one date are added up. */
function SalesChart({ days, today, soldToday }) {
  const sold = new Map([[today, soldToday]]);
  for (const { report: r } of days) sold.set(r.businessDate, (sold.get(r.businessDate) ?? 0) + cents(r.sales.total));
  const bars = Array.from({ length: DAYS }, (_, i) => {
    const date = new Date(new Date(today).getTime() - (DAYS - 1 - i) * 86_400_000);
    return { date, value: sold.get(date.toISOString().slice(0, 10)) ?? 0, isToday: i === DAYS - 1 };
  });
  const highest = Math.max(...bars.map((b) => b.value));
  if (!highest) return <p className="px-5 py-16 text-center text-muted">Sales of the last two weeks will show here</p>;
  const top = ceiling(highest);
  return (
    <div className="flex gap-3 p-5">
      <div aria-hidden className="flex h-52 flex-col justify-between text-right font-mono text-xs text-muted">
        {[top, top / 2, 0].map((v) => (
          <span key={v} className="-my-2 leading-4">
            {(v / 100).toLocaleString('en-US')}
          </span>
        ))}
      </div>
      <ol className="flex min-w-0 flex-1 gap-1.5 bg-[linear-gradient(var(--color-line)_1px,transparent_1px)] bg-[length:100%_104px] bg-[position:0_0]">
        {bars.map(({ date, value, isToday }) => (
          <li key={date.toISOString()} title={`${formatDate(date)}: ${rs(value)}`} className="flex min-w-0 flex-1 flex-col items-center">
            <span className="flex h-52 w-full items-end justify-center">
              <span
                className={cn('w-full max-w-10 rounded-t-[4px]', isToday ? 'bg-primary' : 'bg-primary/25')}
                style={{ height: value ? `max(2px, ${(value / top) * 100}%)` : 0 }}
              />
            </span>
            <span aria-hidden className={cn('mt-2 text-center text-xs leading-4', isToday ? 'font-semibold text-primary' : 'text-muted')}>
              {weekday.format(date)}
              <span className="block tabular-nums">{date.getUTCDate()}</span>
            </span>
            <span className="sr-only">
              {formatDate(date)}: {rs(value)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function Home() {
  const { day } = useOutletContext();
  const { user } = useAuth();
  const home = useHome();
  const days = useDays().data ?? [];
  const { sales, customers, suppliers } = home.data ?? {};

  return (
    <div className="space-y-4 p-5">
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
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(320px,1fr)]">
        <section className="overflow-hidden rounded-lg border border-line lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <h2 className="border-b border-line px-5 py-3 font-bold">Needs attention</h2>
          <NoticeList />
        </section>
        {sales && (
          <section className="rounded-lg border border-line">
            <h2 className="border-b border-line px-5 py-3 font-bold">Sales, last 14 days</h2>
            <SalesChart days={days} today={day.businessDate} soldToday={cents(sales.total)} />
          </section>
        )}
        <section className="overflow-hidden rounded-lg border border-line">
          <h2 className="border-b border-line px-5 py-3 font-bold">Days</h2>
          <p className="px-5 py-3 text-[13px]">
            <span className="font-semibold">{formatDate(day.businessDate)} is open.</span> {day.openedBy} opened it at {formatTime(day.openedAt)} with {rs(cents(day.openingCash))}.
          </p>
          {days.slice(0, 7).map(({ id, report: r }) => {
            const off = cents(r.difference);
            return (
              <p key={id} className="flex items-baseline gap-3 border-t border-line px-5 py-3 text-[13px]">
                <span className="flex-1">{formatDate(r.businessDate)}</span>
                <span className={cn(off < 0 ? 'text-danger' : 'text-muted')}>{off ? `Cash ${difference(off)}` : 'Cash correct'}</span>
                <span className="w-24 text-right font-semibold tabular-nums">{amount(cents(r.sales.total))}</span>
              </p>
            );
          })}
          {days.length > 0 && canOpen(user, '/day-end') && (
            <Link to="/day-end/past" className="block border-t border-line px-5 py-3 text-[13px] font-semibold text-primary hover:underline">
              See all days
            </Link>
          )}
        </section>
      </div>
    </div>
  );
}
