import { ClipboardCheck, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ItemPhoto } from '@/components/ItemPhoto';
import { Button } from '@/components/ui/button';
import { Chips, SearchBox } from '@/components/ui/form';
import { Badge, Cell, ListState, Row, Table } from '@/components/ui/table';
import { WastageDialog } from '@/components/WastageDialog';
import { amount, cents, grams, lineCents, quantity, rs } from '@/lib/money';
import { matches } from '@/lib/items';
import { useBatches, useItems, useMovements } from '@/lib/queries';
import { dateText, expiryWarning, isLow, movementText, stockByDate } from '@/lib/stock';
import { cn, formatDate, formatTime } from '@/lib/utils';

const Warning = ({ date }) => {
  const warning = date && expiryWarning(date);
  return warning ? <Badge tone={warning[0]}>{warning[1]}</Badge> : null;
};

function StockPanel({ item, batches }) {
  const navigate = useNavigate();
  const movements = useMovements(item.id);
  const [wasting, setWasting] = useState(false);
  const byDate = stockByDate(item, batches);
  return (
    <aside className="flex w-[340px] shrink-0 flex-col border-l border-line">
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
        <div className="flex items-center gap-3">
          <ItemPhoto item={item} className="size-12 shrink-0 rounded-md" />
          <div>
            <h2 className="text-base font-bold">{item.name}</h2>
            <p className={cn('text-[13px] text-muted', grams(item.stockQty) < 0 && 'text-danger')}>{quantity(grams(item.stockQty), item.unit)} in stock</p>
          </div>
        </div>
        {(item.trackExpiry || byDate.some((b) => b.expiryDate)) && (
          <section>
            <h3 className="mb-1 font-bold">By expiry date</h3>
            {byDate.map((b) => (
              <p key={b.expiryDate} className="flex items-center gap-2 border-b border-line py-2 text-[13px]">
                <span>
                  {dateText(b.expiryDate)}
                  {b.batchNos?.length > 0 && <span className="block text-xs text-muted">Batch {b.batchNos.join(', ')}</span>}
                </span>
                <Warning date={b.expiryDate} />
                <span className="ml-auto font-semibold tabular-nums">{quantity(b.qty, item.unit)}</span>
              </p>
            ))}
            <p className="mt-2 text-[13px] text-muted">
              {byDate.some((b) => !b.expiryDate) ? 'Count this item to add the missing dates.' : 'Sales take what expires first.'}
            </p>
          </section>
        )}
        <section>
          <h3 className="mb-1 font-bold">Latest movements</h3>
          {movements.data?.length === 0 && <p className="text-[13px] text-muted">Nothing yet.</p>}
          {movements.data?.slice(0, 15).map((m) => (
            <p key={m.id} className="flex justify-between gap-3 border-b border-line py-2 text-[13px]">
              <span>
                {movementText(m)}
                <span className="block text-xs text-muted">
                  {formatDate(m.at)}, {formatTime(m.at)}, {m.user}
                  {m.expiryDate && <span className="block">Expiry {formatDate(m.expiryDate)}</span>}
                </span>
              </span>
              <span className={cn('font-semibold whitespace-nowrap tabular-nums', grams(m.qty) > 0 && 'text-good')}>
                {grams(m.qty) > 0 && '+'}
                {quantity(grams(m.qty), item.unit)}
              </span>
            </p>
          ))}
        </section>
      </div>
      <footer className="flex gap-2 border-t border-line p-4">
        <Button variant="outline" size="lg" className="flex-1" onClick={() => navigate('/stock/count', { state: { search: item.name } })}>
          <ClipboardCheck size={16} aria-hidden />
          Count
        </Button>
        <Button variant="outline" size="lg" className="flex-1" onClick={() => setWasting(true)}>
          <Trash2 size={16} aria-hidden />
          Wastage
        </Button>
      </footer>
      {wasting && <WastageDialog itemId={item.id} onClose={() => setWasting(false)} />}
    </aside>
  );
}

export function StockOnHand() {
  const items = useItems();
  const batches = useBatches();
  const { state } = useLocation();
  const [query, setQuery] = useState(state?.search ?? '');
  const [filter, setFilter] = useState('all');
  const [selectedId, setSelectedId] = useState(null);

  const all = (items.data ?? []).filter((i) => i.chickenRole !== 'PART' && (i.isActive || grams(i.stockQty) !== 0));
  const next = new Map(); // item id → its soonest date
  for (const b of batches.data ?? []) if (!next.has(b.itemId)) next.set(b.itemId, b.expiryDate);
  const tests = {
    all: () => true,
    below: (i) => grams(i.stockQty) < 0,
    low: isLow,
    expiring: (i) => next.has(i.id) && expiryWarning(next.get(i.id)),
  };
  const text = query.trim().toLowerCase();
  const shown = all.filter((i) => tests[filter](i) && matches(i, text));
  const selected = shown.find((i) => i.id === selectedId) ?? shown[0];
  const showCost = all.some((i) => i.costPrice !== undefined);
  const value = (i) => lineCents(cents(i.costPrice), Math.max(0, grams(i.stockQty)));

  return (
    <div className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
          <SearchBox label="Name, brand or code" value={query} onChange={(e) => setQuery(e.target.value)} className="w-56" />
          <Chips
            value={filter}
            onChange={setFilter}
            options={[
              ['all', 'All', all.length],
              ['below', 'Below zero', all.filter(tests.below).length],
              ['low', 'Almost finished', all.filter(tests.low).length],
              ['expiring', 'Expired or expiring', all.filter(tests.expiring).length],
            ]}
          />
          {showCost && <p className="ml-auto font-semibold">Stock value: {rs(all.reduce((sum, i) => sum + value(i), 0))}</p>}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <ListState query={items} isEmpty={!shown.length} empty={text ? 'No item matches.' : 'Nothing here.'}>
            <Table
              columns={[
                { label: 'Item' },
                { label: 'In stock', right: true },
                { label: 'Status' },
                { label: 'Low level', right: true },
                ...(showCost ? [{ label: 'Value', right: true }] : []),
              ]}
            >
              {shown.map((i) => {
                const stock = grams(i.stockQty);
                return (
                  <Row key={i.id} selected={i.id === selected?.id} onOpen={() => setSelectedId(i.id)}>
                    <Cell>
                      <span className="flex items-center gap-3">
                        <ItemPhoto item={i} className="size-9 shrink-0 rounded-md" />
                        <button type="button" className="text-left font-semibold">
                          {i.name}
                        </button>
                      </span>
                    </Cell>
                    <Cell right className={cn('font-semibold whitespace-nowrap', stock < 0 && 'text-danger')}>
                      {quantity(stock, i.unit)}
                    </Cell>
                    <Cell>
                      <span className="flex flex-wrap gap-1.5">
                        {stock < 0 && <Badge tone="red">Below zero</Badge>}
                        {isLow(i) && <Badge tone="amber">Low</Badge>}
                        <Warning date={next.get(i.id)} />
                      </span>
                    </Cell>
                    <Cell right className="whitespace-nowrap text-muted">
                      {grams(i.lowStockLevel) ? quantity(grams(i.lowStockLevel), i.unit) : ''}
                    </Cell>
                    {showCost && <Cell right>{amount(value(i))}</Cell>}
                  </Row>
                );
              })}
            </Table>
          </ListState>
        </div>
      </section>
      {selected && <StockPanel key={selected.id} item={selected} batches={batches.data} />}
    </div>
  );
}
