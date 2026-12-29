import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Badge, ListState } from '@/components/ui/table';
import { api } from '@/lib/api';
import { billName, todayText } from '@/lib/buying';
import { amount, cents, rs } from '@/lib/money';
import { addMonths, monthName, monthRange } from '@/lib/months';
import { useBuyingRefresh, useMoneyCalendar, useSave } from '@/lib/queries';
import { daysLeft } from '@/lib/stock';
import { cn, formatDate } from '@/lib/utils';

const sum = (list) => list.reduce((n, e) => n + cents(e.amount), 0);
const isOut = (e) => e.type !== 'THEIR_CHEQUE';
const color = (e) => {
  if (e.done) return 'bg-sunken text-muted line-through';
  if (!isOut(e)) return 'bg-good-tint text-good';
  return daysLeft(e.date) < 0 ? 'bg-danger-tint text-danger' : e.type === 'BILL' ? 'bg-warn-tint text-warn' : 'bg-primary-tint text-primary';
};
const WHAT = { BILL: 'Bill to pay', OUR_CHEQUE: 'Our cheque', THEIR_CHEQUE: 'Cheque from customer' };

const Box = ({ label, value, note, tone, onClick }) => (
  <button type="button" onClick={onClick} className="rounded-lg border border-line px-4 py-1 text-left hover:bg-sunken">
    <span className="text-[13px] text-muted">{label}</span>
    <span className={cn('block text-lg font-bold tabular-nums', tone)}>{value}</span>
    <span className="text-xs text-muted">{note}</span>
  </button>
);

function Entry({ entry: e, showDate, onPassed, busy }) {
  const late = !e.done && daysLeft(e.date) < 0;
  return (
    <li className="space-y-1.5 py-3">
      <div className="flex justify-between gap-3">
        <span>
          <span className="block font-semibold">{e.name}</span>
          <span className="block text-[13px] text-muted">
            {WHAT[e.type]}, {e.type === 'BILL' ? billName(e) : [`No ${e.chequeNo}`, e.bank, e.till === 'WHOLESALE' && 'wholesale'].filter(Boolean).join(', ')}
          </span>
          {showDate && <span className="block text-[13px] text-muted">{formatDate(e.date)}</span>}
        </span>
        <span className="text-right">
          <span className="block font-bold tabular-nums">{amount(cents(e.amount))}</span>
          {late && <Badge tone={isOut(e) ? 'red' : 'amber'}>Late</Badge>}
          {e.done && <Badge tone="green">{isOut(e) ? 'Paid by the bank' : 'Money received'}</Badge>}
        </span>
      </div>
      {e.type === 'BILL' && (
        <Link to="/suppliers/bills" state={{ supplierId: e.supplierId }} className="font-semibold text-primary hover:underline">
          Pay now
        </Link>
      )}
      {e.type === 'THEIR_CHEQUE' && !e.done && e.till === 'RETAIL' && (
        <Link to="/customers/cheques" className="font-semibold text-primary hover:underline">
          {e.status === 'BANKED' ? 'In the bank. See the cheque' : 'See the cheque'}
        </Link>
      )}
      {e.type === 'OUR_CHEQUE' && (e.done || daysLeft(e.date) <= 0) && (
        <span className="flex items-center gap-3">
          <Button variant="outline" size="sm" disabled={busy} onClick={() => onPassed(e)}>
            {e.done ? 'Pressed by mistake? Money is still there' : 'Money left the bank'}
          </Button>
          {!e.done && (
            <Link to="/suppliers/payments" className="text-[13px] text-primary hover:underline">
              Cheque returned? Cancel it
            </Link>
          )}
        </span>
      )}
    </li>
  );
}

/** What must be paid and what comes in, on a month. Press a day or a box to see its list. */
export function MoneyCalendar() {
  const today = todayText();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [chosen, setChosen] = useState('week'); // a day, or 'late' or 'week'
  const [first, last] = monthRange(month);
  const query = useMoneyCalendar(first, last);
  const refresh = useBuyingRefresh();
  const all = query.data ?? [];
  const { save, busy, error, setError } = useSave(async (e) => {
    await api.post(`/supplier-payments/${e.id}/passed`, { passed: !e.done });
    toast.success(e.done ? 'Marked: the money is still in the bank' : `Cheque ${e.chequeNo}: money left the bank`);
    await refresh();
  });

  const open = all.filter((e) => !e.done);
  const late = open.filter((e) => daysLeft(e.date) < 0);
  const week = open.filter((e) => daysLeft(e.date) >= 0 && daysLeft(e.date) < 7);
  const bankWeek = open.filter((e) => e.type === 'OUR_CHEQUE' && daysLeft(e.date) < 7);
  const byDay = Map.groupBy(all, (e) => e.date);
  const lists = { late: ['Late', late], week: ['Next 7 days', week], bank: ['Our cheques, next 7 days', bankWeek] };
  const [title, list] = lists[chosen] ?? [formatDate(chosen), byDay.get(chosen) ?? []];
  const choose = (what) => {
    setError('');
    setChosen(what);
  };

  // Monday first
  const before = (new Date(first).getUTCDay() + 6) % 7;
  const days = Array.from({ length: Number(last.slice(8)) }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const banks = Object.entries(Object.groupBy(bankWeek, (e) => e.bank ?? 'Bank not entered'));

  return (
    <ListState query={query} isEmpty={false}>
      <div className="flex h-full">
        <section className="min-w-0 flex-1 overflow-auto p-4">
          <div className="mb-2 grid grid-cols-4 gap-3">
            <Box label="Late to pay" value={rs(sum(late.filter(isOut)))} tone={late.some(isOut) && 'text-danger'} note="Press to see" onClick={() => choose('late')} />
            <Box label="To pay in 7 days" value={rs(sum(week.filter(isOut)))} note="Bills and our cheques" onClick={() => choose('week')} />
            <Box label="Keep in the bank" value={rs(sum(bankWeek))} tone={bankWeek.length > 0 && 'text-primary'} note="For our cheques, 7 days" onClick={() => choose('bank')} />
            <Box label="Coming in 7 days" value={rs(sum(week.filter((e) => !isOut(e))))} tone="text-good" note="Cheques from customers" onClick={() => choose('week')} />
          </div>
          <div className="mb-2 flex items-center gap-2">
            <Button variant="outline" size="sm" aria-label="Month before" onClick={() => setMonth(addMonths(month, -1))}>
              <ChevronLeft size={16} aria-hidden />
            </Button>
            <h2 className="w-40 text-center text-base font-bold">{monthName(month)}</h2>
            <Button variant="outline" size="sm" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}>
              <ChevronRight size={16} aria-hidden />
            </Button>
            <p className="ml-auto flex gap-2 text-xs">
              {[
                ['Late', 'bg-danger-tint text-danger'],
                ['Bill to pay', 'bg-warn-tint text-warn'],
                ['Our cheque', 'bg-primary-tint text-primary'],
                ['Money in', 'bg-good-tint text-good'],
              ].map(([label, style]) => (
                <span key={label} className={cn('rounded px-2 py-0.5 font-medium', style)}>
                  {label}
                </span>
              ))}
            </p>
          </div>
          <div className="grid grid-cols-7 gap-1">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
              <p key={d} className="text-center text-xs text-muted">
                {d}
              </p>
            ))}
            {Array.from({ length: before }, (_, i) => (
              <span key={i} />
            ))}
            {days.map((d) => {
              const entries = byDay.get(d) ?? [];
              return (
                <button
                  key={d}
                  type="button"
                  aria-label={`${formatDate(d)}, ${entries.length} to see`}
                  onClick={() => choose(d)}
                  className={cn('flex min-h-[58px] min-w-0 flex-col gap-0.5 rounded-md border p-1 text-left align-top hover:bg-sunken', chosen === d ? 'border-primary outline-1 outline-primary' : 'border-line')}
                >
                  <span className={cn('px-1 text-xs font-semibold', d === today && 'rounded-full bg-primary text-white')}>{Number(d.slice(8))}</span>
                  {entries.slice(0, entries.length > 2 ? 1 : 2).map((e) => (
                    <span key={e.type + e.id} className={cn('block w-full truncate rounded px-1 text-[11px] font-medium', color(e))}>
                      {amount(cents(e.amount)).slice(0, -3)} {e.name}
                    </span>
                  ))}
                  {entries.length > 2 && <span className="px-1 text-[11px] text-muted">+{entries.length - 1} more</span>}
                </button>
              );
            })}
          </div>
        </section>
        <aside className="w-[340px] shrink-0 overflow-y-auto border-l border-line p-4">
          <h2 className="text-base font-bold">{title}</h2>
          {chosen === 'bank' && banks.length > 0 && (
            <div className="mt-2 rounded-lg bg-primary-tint p-3">
              {banks.map(([bank, cheques]) => (
                <p key={bank} className="flex justify-between gap-3 py-0.5">
                  {bank} <b className="tabular-nums">{rs(sum(cheques))}</b>
                </p>
              ))}
            </div>
          )}
          <FormError>{error}</FormError>
          {list.length ? (
            <ul className="divide-y divide-line">
              {list.map((e) => (
                <Entry key={e.type + e.id} entry={e} showDate={chosen in lists} busy={busy} onPassed={save} />
              ))}
            </ul>
          ) : (
            <p className="py-3 text-muted">Nothing to pay and no cheques.</p>
          )}
          <p className="border-t border-line pt-3 text-[13px] text-muted">
            Chicken purchases are not here. See them in{' '}
            <Link to="/suppliers/bills" className="text-primary hover:underline">
              Bills to pay
            </Link>
            .
          </p>
        </aside>
      </div>
    </ListState>
  );
}
