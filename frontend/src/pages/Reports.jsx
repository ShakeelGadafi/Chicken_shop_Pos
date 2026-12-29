import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Chips } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Cell, ListState, Row, Table } from '@/components/ui/table';
import { todayText } from '@/lib/buying';
import { amount, cents, grams, lineCents, quantity, rs } from '@/lib/money';
import { useCategories, useCustomers, useItems, useReport, useSupplierBills, useSuppliers } from '@/lib/queries';
import { cn, errorMessage, formatDate, isPast } from '@/lib/utils';

const KEY = 'report-range';
const daysAgo = (n) => new Date(new Date(todayText()).getTime() - n * 86_400_000).toISOString().slice(0, 10);
const PRESETS = {
  today: () => [todayText(), todayText()],
  week: () => [daysAgo(6), todayText()],
  month: () => [`${todayText().slice(0, 7)}-01`, todayText()],
  lastMonth: () => {
    const end = new Date(`${todayText().slice(0, 7)}-01`);
    end.setUTCDate(0);
    const last = end.toISOString().slice(0, 10);
    return [`${last.slice(0, 7)}-01`, last];
  },
};
/** Kept while moving between the report tabs. */
const readRange = () => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY));
    return saved?.key === 'custom' || PRESETS[saved?.key] ? saved : { key: 'week' };
  } catch {
    return { key: 'week' };
  }
};

const total = (rows, key) => rows.reduce((sum, r) => sum + cents(r[key]), 0);
const percent = (part, whole) => (whole ? `${((part / whole) * 100).toFixed(1)}%` : '');
const Total = ({ children }) => <tr className="border-t-2 border-line bg-sunken font-bold">{children}</tr>;
const Heading = ({ children }) => <h2 className="px-4 pt-5 pb-2 font-bold">{children}</h2>;
const right = (label) => ({ label, right: true });
const None = ({ children }) => <p className="px-4 pb-3 text-muted">{children}</p>;

function Sales({ data }) {
  const wasted = (date) => total(data.wastage.filter((w) => w.date === date), 'cost');
  // A day can have wastage and no sales.
  const dates = [...new Set([...data.sales, ...data.wastage].map((r) => r.date))].sort().reverse();
  const byDate = new Map(data.sales.map((s) => [s.date, s]));
  const sold = total(data.sales, 'total');
  const cost = total(data.sales, 'cost');
  const waste = total(data.wastage, 'cost');
  if (!dates.length) return <p className="p-6 text-muted">Nothing was sold in these days.</p>;
  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-4 border-b border-line p-4">
        {[
          ['Sales', rs(sold)],
          ['Cost of what was sold', rs(cost)],
          ['Wastage', rs(waste)],
          ['Profit', rs(sold - cost - waste), percent(sold - cost - waste, sold)],
        ].map(([label, value, note]) => (
          <p key={label} className="text-[13px] text-muted">
            {label}
            <span className={cn('block text-xl font-bold tabular-nums', value.includes('-') ? 'text-danger' : 'text-ink')}>{value}</span>
            {note && `${note} of sales`}
          </p>
        ))}
      </div>
      <Table columns={[{ label: 'Day' }, right('Bills'), right('Cash'), right('Cheque'), right('Card'), right('Credit'), right('Sales'), right('Cost'), right('Wastage'), right('Profit')]}>
        {dates.map((date) => {
          const s = byDate.get(date);
          const profit = (s ? cents(s.total) - cents(s.cost) : 0) - wasted(date);
          return (
            <Row key={date}>
              <Cell className="whitespace-nowrap">{formatDate(date)}</Cell>
              <Cell right>{s?.bills ?? 0}</Cell>
              {['cash', 'cheque', 'card', 'credit', 'total', 'cost'].map((k) => (
                <Cell key={k} right className={cn(k === 'total' && 'font-semibold')}>
                  {amount(s ? cents(s[k]) : 0)}
                </Cell>
              ))}
              <Cell right>{amount(wasted(date))}</Cell>
              <Cell right className={cn('font-semibold', profit < 0 && 'text-danger')}>
                {amount(profit)}
              </Cell>
            </Row>
          );
        })}
        <Total>
          <Cell>Total</Cell>
          <Cell right>{data.sales.reduce((n, s) => n + s.bills, 0)}</Cell>
          {['cash', 'cheque', 'card', 'credit', 'total', 'cost'].map((k) => (
            <Cell key={k} right>
              {amount(total(data.sales, k))}
            </Cell>
          ))}
          <Cell right>{amount(waste)}</Cell>
          <Cell right>{amount(sold - cost - waste)}</Cell>
        </Total>
      </Table>
      <p className="px-4 py-3 text-[13px] text-muted">
        A chicken part costs the same per kg as the main chicken. What is lost in cutting is in Wastage once the chicken is weighed. Rent, wages and money taken out for ice or transport are not in the profit.
      </p>
    </>
  );
}

function ByItem({ data }) {
  const [category, setCategory] = useState('all');
  const categories = Object.entries(Object.groupBy(data.items, (i) => i.category)).sort((a, b) => total(b[1], 'total') - total(a[1], 'total'));
  const shown = data.items.filter((i) => category === 'all' || i.category === category);
  const waste = total(data.wastage, 'cost');
  const off = total(data.sales, 'rounding') - total(data.sales, 'discount');
  const line = (label, rows, strong) => {
    const [t, c] = [total(rows, 'total'), total(rows, 'cost')];
    return (
      <>
        <Cell className={cn(strong && 'font-semibold')}>{label}</Cell>
        <Cell right>{amount(t)}</Cell>
        <Cell right>{amount(c)}</Cell>
        <Cell right>{amount(t - c)}</Cell>
        <Cell right>{percent(t - c, t)}</Cell>
      </>
    );
  };
  if (!data.items.length) return <p className="p-6 text-muted">Nothing was sold in these days.</p>;
  return (
    <>
      <Heading>By category</Heading>
      <Table columns={[{ label: 'Category' }, right('Sales'), right('Cost'), right('Profit'), right('Margin')]}>
        {categories.map(([name, rows]) => (
          <Row key={name}>{line(name, rows, true)}</Row>
        ))}
        {off !== 0 && (
          <Row>
            <Cell className="text-muted">Bill discounts and rounding</Cell>
            <Cell right>{amount(off)}</Cell>
            <Cell />
            <Cell right>{amount(off)}</Cell>
            <Cell />
          </Row>
        )}
        {waste !== 0 && (
          <Row>
            <Cell className="text-muted">Wastage</Cell>
            <Cell />
            <Cell right>{amount(waste)}</Cell>
            <Cell right>{amount(-waste)}</Cell>
            <Cell />
          </Row>
        )}
        <Total>
          <Cell>Total</Cell>
          <Cell right>{amount(total(data.sales, 'total'))}</Cell>
          <Cell right>{amount(total(data.sales, 'cost') + waste)}</Cell>
          <Cell right>{amount(total(data.sales, 'total') - total(data.sales, 'cost') - waste)}</Cell>
          <Cell />
        </Total>
      </Table>
      <div className="flex flex-wrap items-center gap-3 px-4 pt-5 pb-2">
        <h2 className="font-bold">By item</h2>
        <Chips value={category} onChange={setCategory} options={[['all', 'All', data.items.length], ...categories.map(([name, rows]) => [name, name, rows.length])]} />
      </div>
      <Table columns={[{ label: 'Item' }, right('Sold'), right('Sales'), right('Cost'), right('Profit'), right('Margin')]}>
        {shown.map((i) => {
          const profit = cents(i.total) - cents(i.cost);
          return (
            <Row key={i.itemId}>
              <Cell className="font-semibold">{i.name}</Cell>
              <Cell right className="whitespace-nowrap">
                {quantity(grams(i.qty), i.unit)}
              </Cell>
              <Cell right>{amount(cents(i.total))}</Cell>
              <Cell right>{amount(cents(i.cost))}</Cell>
              <Cell right className={cn(profit < 0 && 'text-danger')}>
                {amount(profit)}
              </Cell>
              <Cell right>{percent(profit, cents(i.total))}</Cell>
            </Row>
          );
        })}
      </Table>
    </>
  );
}

function Losses({ data }) {
  const kg = (value) => quantity(value, 'KG');
  const sum = (key) => data.losses.reduce((n, l) => n + grams(l[key]), 0);
  return (
    <>
      <Heading>Chicken weighed each day</Heading>
      {data.losses.length ? (
        <Table columns={[{ label: 'Day' }, { label: 'Chicken' }, right('Sold'), right('Sold and lost'), right('Wastage'), right('Wastage %'), right('Value')]}>
          {data.losses.map((l, n) => (
            <Row key={n}>
              <Cell>{formatDate(l.date)}</Cell>
              <Cell className="font-semibold">{l.name}</Cell>
              <Cell right>{kg(grams(l.sold))}</Cell>
              <Cell right>{kg(grams(l.used))}</Cell>
              <Cell right className="font-semibold">
                {kg(grams(l.loss))}
              </Cell>
              <Cell right>{l.lossPct !== null && percent(grams(l.loss), grams(l.used))}</Cell>
              <Cell right>{amount(cents(l.value))}</Cell>
            </Row>
          ))}
          <Total>
            <Cell>Total</Cell>
            <Cell />
            <Cell right>{kg(sum('sold'))}</Cell>
            <Cell right>{kg(sum('used'))}</Cell>
            <Cell right>{kg(sum('loss'))}</Cell>
            <Cell right>{percent(sum('loss'), sum('used'))}</Cell>
            <Cell right>{amount(total(data.losses, 'value'))}</Cell>
          </Total>
        </Table>
      ) : (
        <None>The chicken was not weighed in these days.</None>
      )}
      <Heading>All wastage</Heading>
      {data.wastage.length ? (
        <Table columns={[{ label: 'Day' }, { label: 'Item' }, { label: 'Reason' }, right('Quantity'), right('Cost lost')]}>
          {data.wastage.map((w) => (
            <Row key={`${w.date} ${w.itemId} ${w.reason}`}>
              <Cell>{formatDate(w.date)}</Cell>
              <Cell className="font-semibold">{w.name}</Cell>
              <Cell>{w.reason}</Cell>
              <Cell right>{quantity(grams(w.qty), w.unit)}</Cell>
              <Cell right>{amount(cents(w.cost))}</Cell>
            </Row>
          ))}
          <Total>
            <Cell>Total</Cell>
            <Cell />
            <Cell />
            <Cell />
            <Cell right>{amount(total(data.wastage, 'cost'))}</Cell>
          </Total>
        </Table>
      ) : (
        <None>Nothing was thrown away in these days.</None>
      )}
    </>
  );
}

const VIEWS = { sales: Sales, items: ByItem, losses: Losses };

export function Reports({ view }) {
  const [range, setRange] = useState(readRange);
  const [from, to] = range.key === 'custom' ? [range.from, range.to] : PRESETS[range.key]();
  const report = useReport(from, to);
  const View = VIEWS[view];
  const choose = (next) => {
    sessionStorage.setItem(KEY, JSON.stringify(next));
    setRange(next);
  };
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
        <Chips
          value={range.key}
          onChange={(key) => choose({ key })}
          options={[
            ['today', 'Today'],
            ['week', 'Last 7 days'],
            ['month', 'This month'],
            ['lastMonth', 'Last month'],
          ]}
        />
        <div className="flex items-center gap-2 text-[13px]">
          <Input type="date" aria-label="First day" value={from} max={to} required onChange={(e) => e.target.value && choose({ key: 'custom', from: e.target.value, to })} className="h-9 w-38" />
          to
          <Input type="date" aria-label="Last day" value={to} min={from} required onChange={(e) => e.target.value && choose({ key: 'custom', from, to: e.target.value })} className="h-9 w-38" />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <ListState query={report} isEmpty={false}>
          <View data={report.data} />
        </ListState>
      </div>
    </div>
  );
}

/** As it is now, not for a range of dates. */
export function StockAndDebts() {
  const queries = [useItems(), useCategories(), useCustomers(), useSuppliers(), useSupplierBills()];
  const failed = queries.find((q) => q.error && !q.data);
  if (failed) return <p className="p-6">{errorMessage(failed.error)}</p>;
  if (queries.some((q) => !q.data)) return <p className="p-6 text-muted">Loading.</p>;
  const [items, categories, customers, suppliers, bills] = queries.map((q) => q.data);
  if (items.some((i) => i.costPrice === undefined)) return <p className="p-6">You are not allowed to see reports. Ask the owner.</p>;

  // Below zero is a mistake or chicken not weighed yet. It is not worth less than nothing.
  const value = (list, price) => list.reduce((sum, i) => sum + lineCents(cents(i[price]), Math.max(0, grams(i.stockQty))), 0);
  const owedBy = (list) => {
    const left = (rows) => rows.reduce((sum, b) => sum + cents(b.left), 0);
    return { owed: left(list), late: left(list.filter((b) => isPast(b.dueDate))) };
  };
  const debts = (people) => people.filter((p) => p.owed).sort((a, b) => b.owed - a.owed);
  const lists = [
    ['Customers have to pay us', '/customers', debts(customers.map((c) => ({ id: c.id, name: c.name, state: { customerId: c.id }, ...owedBy(c.openBills) })))],
    ['We have to pay suppliers', '/suppliers/bills', debts(suppliers.map((s) => ({ id: s.id, name: s.name, state: { supplierId: s.id }, ...owedBy(bills.filter((b) => b.supplierId === s.id)) })))],
  ];
  return (
    <div className="pb-6">
      <Heading>Stock and its value</Heading>
      <Table columns={[{ label: 'Category' }, right('Items in stock'), right('Value at cost'), right('Value at selling price')]}>
        {categories.map((c) => {
          const list = items.filter((i) => i.categoryId === c.id && grams(i.stockQty) > 0);
          return (
            <Row key={c.id}>
              <Cell className="font-semibold">{c.name}</Cell>
              <Cell right>{list.length}</Cell>
              <Cell right>{amount(value(list, 'costPrice'))}</Cell>
              <Cell right>{amount(value(list, 'sellPrice'))}</Cell>
            </Row>
          );
        })}
        <Total>
          <Cell>Total</Cell>
          <Cell right>{items.filter((i) => grams(i.stockQty) > 0).length}</Cell>
          <Cell right>{amount(value(items, 'costPrice'))}</Cell>
          <Cell right>{amount(value(items, 'sellPrice'))}</Cell>
        </Total>
      </Table>
      {lists.map(([title, to, people]) => (
        <section key={title}>
          <Heading>{title}</Heading>
          {people.length ? (
            <Table columns={[{ label: 'Name' }, right('Late'), right('To pay')]}>
              {people.map((p) => (
                <Row key={p.id}>
                  <Cell>
                    <Link to={to} state={p.state} className="font-semibold text-primary hover:underline">
                      {p.name}
                    </Link>
                  </Cell>
                  <Cell right className={cn(p.late && 'text-danger')}>
                    {amount(p.late)}
                  </Cell>
                  <Cell right className="font-semibold">
                    {amount(p.owed)}
                  </Cell>
                </Row>
              ))}
              <Total>
                <Cell>Total</Cell>
                <Cell right>{amount(people.reduce((sum, p) => sum + p.late, 0))}</Cell>
                <Cell right>{amount(people.reduce((sum, p) => sum + p.owed, 0))}</Cell>
              </Total>
            </Table>
          ) : (
            <None>Nothing to pay.</None>
          )}
        </section>
      ))}
    </div>
  );
}
