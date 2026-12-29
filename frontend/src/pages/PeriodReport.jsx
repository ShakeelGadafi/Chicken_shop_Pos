import { ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import { useState } from 'react';
import { printPeriod } from '@/components/Receipt';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Cell, ListState, Row, Table } from '@/components/ui/table';
import { todayText } from '@/lib/buying';
import { amount, cents, grams, quantity } from '@/lib/money';
import { addDays, addMonths, monthName, monthRange } from '@/lib/months';
import { useReport, useSummary } from '@/lib/queries';
import { cn, formatDate } from '@/lib/utils';

const REASON = { CHANGE: 'Change money', ICE: 'Ice', TRANSPORT: 'Transport', OWNER: 'Owner took cash', PAYMENT_CANCELLED: 'Payment cancelled', OTHER: 'Other' };
const METHOD = { CASH: 'Cash', CARD: 'Card', BANK: 'Bank', CHEQUE: 'Cheque', PARTY_CHEQUE: 'Customer cheques given' };

/** The report as groups of [label, cents, { strong, down }]. `down`: less of it is better. */
const groupsOf = (s) => {
  const c = (text) => cents(text ?? '0');
  const all = (methods) => Object.values(methods).reduce((sum, v) => sum + c(v), 0);
  const methods = (paid, names) => names.map((m) => [METHOD[m], c(paid[m])]);
  const moves = (direction) => s.cashMoves.filter((m) => m.direction === direction);
  const total = (list) => list.reduce((sum, m) => sum + c(m.amount), 0);
  return [
    [
      'Sales',
      [
        ['Cash', c(s.sales.cash)],
        ['Card', c(s.sales.card)],
        ['Cheque', c(s.sales.cheque)],
        ['Credit', c(s.sales.credit)],
        ['Total sales', c(s.sales.total), { strong: true }],
        ['Discounts given', c(s.sales.discount), { down: true }],
      ],
    ],
    [
      'Profit',
      [
        ['Cost of what was sold', c(s.sales.cost)],
        ...(s.purchases ? [['Wastage', c(s.wastage), { down: true }]] : []),
        ['Profit', c(s.sales.total) - c(s.sales.cost) - c(s.wastage), { strong: true }],
      ],
    ],
    ...(s.purchases
      ? [
          ['Bought from suppliers', [['Chicken', c(s.purchases.chicken)], ['Other items', c(s.purchases.total) - c(s.purchases.chicken)], ['Total bought', c(s.purchases.total), { strong: true }]]],
          ['Paid to suppliers', [...methods(s.toSuppliers, ['CASH', 'BANK', 'CHEQUE', 'PARTY_CHEQUE']), ['Total paid', all(s.toSuppliers), { strong: true }]]],
        ]
      : []),
    [
      'Old debts paid by customers',
      [
        ...methods(s.fromCustomers, ['CASH', 'CARD', 'BANK', 'CHEQUE']),
        ['Total received', all(s.fromCustomers), { strong: true }],
        ['Cheques returned by the bank', c(s.returnedCheques), { down: true }],
      ],
    ],
    [
      'Cash in and out of the drawer',
      [
        ['Owner gave cash', total(moves('IN').filter((m) => m.reason === 'OWNER'))],
        ['Other cash in', total(moves('IN').filter((m) => m.reason !== 'OWNER'))],
        ...Object.keys(REASON).map((r) => [`Out: ${REASON[r]}`, total(moves('OUT').filter((m) => m.reason === r)), { down: true }]),
        ['Cash short or extra at closing', c(s.cashDifference)],
      ],
    ],
  ];
};

/** One day beside the day before, or one month beside the month before. */
export function PeriodReport({ monthly }) {
  const today = todayText();
  const now = monthly ? today.slice(0, 7) : today;
  const [period, setPeriod] = useState(now);
  const step = (n) => (monthly ? addMonths(period, n) : addDays(period, n));
  const range = (p) => (monthly ? monthRange(p) : [p, p]);
  const before = step(-1);
  // A month that is not over yet is compared with the same days of the month before.
  const [from, to] = range(period);
  const [beforeFrom, beforeLast] = range(before);
  const sameDay = `${before}${today.slice(7)}`;
  const part = monthly && period === now && sameDay < beforeLast;
  const beforeTo = part ? sameDay : beforeLast;

  const current = useSummary(from, to);
  const previous = useSummary(beforeFrom, beforeTo);
  const items = useReport(from, to);
  const name = monthly ? monthName(period) : formatDate(period);
  const beforeName = monthly ? (part ? `${monthName(before)}, to day ${Number(today.slice(8))}` : monthName(before)) : 'Day before';

  const ready = current.data && previous.data;
  const old = ready && groupsOf(previous.data);
  // Lines with nothing on both sides only make the page long.
  const groups = ready
    ? groupsOf(current.data)
        .map(([title, rows], g) => [title, rows.map(([label, value, style], r) => ({ label, value, was: old[g][1][r][1], ...style })).filter((r) => r.strong || r.value || r.was)])
    : [];

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <Button variant="outline" size="sm" aria-label={monthly ? 'Month before' : 'Day before'} onClick={() => setPeriod(step(-1))}>
          <ChevronLeft size={16} aria-hidden />
        </Button>
        <Input
          type={monthly ? 'month' : 'date'}
          aria-label={monthly ? 'Month' : 'Day'}
          value={period}
          max={now}
          onChange={(e) => e.target.value && e.target.value <= now && setPeriod(e.target.value)}
          className="h-9 w-44"
        />
        <Button variant="outline" size="sm" aria-label={monthly ? 'Next month' : 'Next day'} disabled={period >= now} onClick={() => setPeriod(step(1))}>
          <ChevronRight size={16} aria-hidden />
        </Button>
        <h2 className="ml-2 text-base font-bold">{name}</h2>
        <Button variant="outline" className="ml-auto" disabled={!ready} onClick={() => printPeriod({ title: monthly ? 'Monthly report' : 'Daily report', name, bills: current.data.bills, groups })}>
          <Printer size={16} aria-hidden /> Print
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <ListState query={previous.error && !previous.data ? previous : current} isEmpty={false}>
          {ready && (
            <div className="grid grid-cols-[minmax(0,1fr)_320px] items-start">
              <Table columns={[{ label: `${current.data.bills} ${current.data.bills === 1 ? 'bill' : 'bills'}` }, { label: name, right: true }, { label: beforeName, right: true }, { label: 'More or less', right: true }]}>
                {groups.map(([title, rows]) => [
                  <tr key={title} className="bg-sunken">
                    <th scope="colgroup" colSpan={4} className="px-4 py-1.5 text-left text-[13px] font-bold">
                      {title}
                    </th>
                  </tr>,
                  ...rows.map(({ label, value, was, strong, down }) => {
                    const change = value - was;
                    return (
                      <Row key={title + label}>
                        <Cell className={cn('py-1.5', strong && 'font-bold')}>{label}</Cell>
                        <Cell right className={cn('py-1.5', strong && 'font-bold', value < 0 && 'text-danger')}>
                          {amount(value)}
                        </Cell>
                        <Cell right className="py-1.5 text-muted">
                          {amount(was)}
                        </Cell>
                        <Cell right className={cn('py-1.5', change && (strong || down) && title !== 'Bought from suppliers' && title !== 'Paid to suppliers' ? (change > 0 === !down ? 'text-good' : 'text-danger') : 'text-muted')}>
                          {change ? `${change > 0 ? '+' : ''}${amount(change)}` : 'Same'}
                        </Cell>
                      </Row>
                    );
                  }),
                ])}
              </Table>
              <section className="border-l border-line p-4">
                <h3 className="mb-1 font-bold">Sold most</h3>
                {items.data?.items.length === 0 && <p className="text-muted">Nothing was sold.</p>}
                <ol className="divide-y divide-line">
                  {items.data?.items.slice(0, 10).map((i) => (
                    <li key={i.itemId} className="flex justify-between gap-3 py-2">
                      <span>
                        {i.name}
                        <span className="block text-xs text-muted">{quantity(grams(i.qty), i.unit)}</span>
                      </span>
                      <span className="font-semibold tabular-nums">{amount(cents(i.total))}</span>
                    </li>
                  ))}
                </ol>
                <p className="mt-3 text-[13px] text-muted">Rent, wages and cash taken out are not in the profit.</p>
              </section>
            </div>
          )}
        </ListState>
      </div>
    </div>
  );
}
