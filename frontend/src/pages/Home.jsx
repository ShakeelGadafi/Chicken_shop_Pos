import { Banknote, Trash2, Truck, User } from 'lucide-react';
import { Link, useOutletContext } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { kindOf } from '@/components/ItemDialog';
import { ItemPhoto } from '@/components/ItemPhoto';
import { NoticeList } from '@/components/Notices';
import { jobs, links } from '@/components/Shell';
import { difference } from '@/lib/dayEnd';
import { amount, cents, grams, quantity, rs } from '@/lib/money';
import { canOpen, seesReports } from '@/lib/permissions';
import { useCategories, useDays, useHome, useItems } from '@/lib/queries';
import { cn, errorMessage, formatDate, formatTime } from '@/lib/utils';

/** "Rs. 24,983", with cents only when there are any. */
const short = (value) => rs(value).replace('.00', '');
const Icon = ({ of: Of }) => (
  <span className="grid size-10 shrink-0 place-items-center rounded-md bg-primary-tint text-primary">
    <Of size={22} aria-hidden />
  </span>
);

const Figure = ({ label, value, to, picture, children }) => {
  const { user } = useAuth();
  const [Box, link] = canOpen(user, to) ? [Link, { to }] : ['div'];
  return (
    <Box {...link} className={cn('block rounded-lg border border-line p-4', link && 'transition-colors hover:bg-sunken')}>
      <div className="flex min-h-10 items-center gap-2.5">
        {picture}
        <p className="leading-5 font-semibold">{label}</p>
      </div>
      <p className="mt-2 text-[26px] leading-9 font-bold whitespace-nowrap tabular-nums">{value}</p>
      <div className="mt-1 text-sm text-muted">{children}</div>
    </Box>
  );
};
const Late = ({ value }) => (cents(value) ? <span className="font-semibold text-danger">Late: {short(cents(value))}</span> : 'Nothing is late');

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

function OwnerHome() {
  const { day } = useOutletContext();
  const { user } = useAuth();
  const home = useHome();
  const days = useDays().data ?? [];
  const items = useItems().data;
  const categories = useCategories().data;
  const chicken = (categories && items?.filter((i) => i.isActive && kindOf(i, categories) === 'CHICKEN')) || [];
  const { sales, customers, suppliers, wastage } = home.data ?? {};

  return (
    <div className="space-y-4 p-5">
      {home.error && !home.data && <p role="alert">{errorMessage(home.error)}</p>}
      {sales && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
          <Figure label="Sold today" value={short(cents(sales.total))} to="/bills" picture={<Icon of={Banknote} />}>
            {sales.bills} {sales.bills === 1 ? 'bill' : 'bills'}
            {sales.split &&
              [
                ['Cash', sales.split.CASH],
                ['Cheque', sales.split.CHEQUE],
                ['Card', sales.split.CARD],
                ['Credit', sales.split.CREDIT],
              ].map(([name, value]) => (
                <p key={name} className="flex justify-between">
                  {name} <span className="font-semibold text-ink tabular-nums">{short(cents(value))}</span>
                </p>
              ))}
          </Figure>
          {customers && (
            <Figure label="Customers have to pay us" value={short(cents(customers.owed))} to="/customers" picture={<Icon of={User} />}>
              <Late value={customers.overdue} />
            </Figure>
          )}
          {suppliers && (
            <Figure label="We have to pay suppliers" value={short(cents(suppliers.owed))} to="/suppliers/bills" picture={<Icon of={Truck} />}>
              <Late value={suppliers.overdue} />
            </Figure>
          )}
          {chicken.map((i) => (
            <Figure key={i.id} label={`${i.name} left`} value={quantity(grams(i.stockQty), i.unit)} to="/stock" picture={<ItemPhoto item={i} className="size-10 shrink-0 rounded-md" />}>
              1 kg = {short(cents(i.sellPrice))}
            </Figure>
          ))}
          {wastage && (
            <Figure label="Chicken wastage" value={quantity(wastage.chickens.reduce((sum, c) => sum + Math.max(0, grams(c.loss)), 0), 'KG')} to="/reports/losses" picture={<Icon of={Trash2} />}>
              {wastage.chickens.length > 1 &&
                wastage.chickens.map((c) => (
                  <p key={c.name} className="flex justify-between gap-2">
                    {c.name} <span className="font-semibold whitespace-nowrap text-ink tabular-nums">{quantity(Math.max(0, grams(c.loss)), 'KG')}</span>
                  </p>
                ))}
              Lost {short(cents(wastage.value))}
              <span className="block">Weighed on {formatDate(wastage.date)}</span>
            </Figure>
          )}
        </div>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(320px,1fr)]">
        <section className="overflow-hidden rounded-lg border border-line lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <h2 className="border-b border-line px-5 py-3 font-bold">Please check</h2>
          <NoticeList />
        </section>
        {sales && (
          <section className="rounded-lg border border-line">
            <h2 className="border-b border-line px-5 py-3 font-bold">Sales in the last 14 days</h2>
            <SalesChart days={days} today={day.businessDate} soldToday={cents(sales.total)} />
          </section>
        )}
        <section className="overflow-hidden rounded-lg border border-line">
          <h2 className="border-b border-line px-5 py-3 font-bold">Each day</h2>
          <p className="px-5 py-3 text-[13px]">
            <span className="font-semibold">Shop is open now.</span> {day.openedBy} opened it at {formatTime(day.openedAt)}. Cash at the start: {short(cents(day.openingCash))}.
          </p>
          {days.slice(0, 7).map(({ id, report: r }) => {
            const off = cents(r.difference);
            return (
              <p key={id} className="flex items-baseline gap-3 border-t border-line px-5 py-3 text-[13px]">
                <span className="flex-1">{formatDate(r.businessDate)}</span>
                <span className={cn(off < 0 ? 'text-danger' : 'text-muted')}>{off ? `Cash ${difference(off)}` : 'Cash is OK'}</span>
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

/** What the staff do each day, as large picture buttons. */
function StaffHome() {
  const { user } = useAuth();
  const mine = (list) => list.filter((l) => canOpen(user, l.to));
  const more = mine(links).filter((l) => l.to !== '/' && l.to !== '/day-end' && !jobs.some((j) => j.to === l.to));
  return (
    <div className="mx-auto max-w-4xl space-y-5 p-6">
      <nav aria-label="Daily work" className="grid grid-cols-2 gap-4">
        {mine(jobs).map(({ label, icon: Icon, to }) => (
          <Link key={to} to={to} className="flex h-40 flex-col items-center justify-center gap-3 rounded-xl border border-line bg-primary-tint text-2xl font-bold text-primary transition-colors hover:border-primary">
            <Icon size={56} strokeWidth={1.5} aria-hidden />
            {label}
          </Link>
        ))}
      </nav>
      {more.length > 0 && (
        <nav aria-label="Other pages" className="flex gap-3">
          {more.map(({ label, icon: Icon, to }) => (
            <Link key={to} to={to} className="flex h-14 flex-1 items-center justify-center gap-2.5 rounded-lg border border-line text-base font-semibold hover:bg-sunken">
              <Icon size={22} strokeWidth={1.75} aria-hidden />
              {label}
            </Link>
          ))}
        </nav>
      )}
      <section className="overflow-hidden rounded-lg border border-line">
        <h2 className="border-b border-line px-5 py-3 font-bold">Please check</h2>
        <NoticeList />
      </section>
    </div>
  );
}

export const Home = () => (seesReports(useAuth().user) ? <OwnerHome /> : <StaffHome />);
