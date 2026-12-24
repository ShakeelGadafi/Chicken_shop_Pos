import { CalendarDays, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { ItemPhoto } from '@/components/ItemPhoto';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Chips, NumberInput, SearchBox } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { grams, gramsText, quantity } from '@/lib/money';
import { problem, useBatches, useCategories, useItems, useSave, useStockRefresh } from '@/lib/queries';
import { stockByDate } from '@/lib/stock';
import { cn } from '@/lib/utils';

// Kept in the tab, so serving a customer in the middle of a count does not lose it.
const KEY = 'count';
const readCount = () => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY)) ?? {};
  } catch {
    return {};
  }
};
/** Quantities on screen: whole numbers without decimals */
const plain = (value, unit) => (unit === 'KG' ? gramsText(value) : String(value / 1000));

/** How many of each expiry date. The total becomes the count. */
function DatesDialog({ item, batches, entry, onSave, onClose }) {
  const stock = stockByDate(item, batches);
  const undated = stock.find((b) => !b.expiryDate)?.qty;
  const [rows, setRows] = useState(() => {
    if (entry?.dates) {
      const dated = entry.dates.map((d) => ({ key: d.expiryDate, date: d.expiryDate, qty: plain(grams(d.qty), item.unit) }));
      const rest = grams(entry.text) - entry.dates.reduce((sum, d) => sum + grams(d.qty), 0);
      return [...dated, { key: 'none', date: null, qty: rest ? plain(rest, item.unit) : '' }];
    }
    const dated = stock.filter((b) => b.expiryDate).map((b) => ({ key: b.expiryDate, date: b.expiryDate, qty: plain(b.qty, item.unit) }));
    // Starts empty: adding dates to that same stock would otherwise count it twice.
    return [...dated, { key: 'none', date: null, qty: '' }];
  });
  const [error, setError] = useState('');
  const change = (key, update) => setRows(rows.map((r) => (r.key === key ? { ...r, ...update } : r)));
  const total = rows.reduce((sum, r) => sum + (grams(r.qty) ?? 0), 0);

  const submit = (event) => {
    event.preventDefault();
    const filled = rows.filter((r) => r.qty.trim() && grams(r.qty) !== 0);
    if (filled.some((r) => !(grams(r.qty) > 0) || (item.unit !== 'KG' && grams(r.qty) % 1000))) return setError('Check the quantities.');
    const dated = filled.filter((r) => r.date !== null);
    if (dated.some((r) => !r.date)) return setError('Enter the expiry date.');
    if (new Set(dated.map((r) => r.date)).size !== dated.length) return setError('The same date is there twice. Put them together.');
    onSave({ text: plain(total, item.unit), dates: dated.map((r) => ({ expiryDate: r.date, qty: gramsText(grams(r.qty)) })) });
  };

  return (
    <Modal title={item.name} description="Count each expiry date" onClose={onClose} className="w-[440px]">
      <form onSubmit={submit} className="space-y-3">
        {rows.map((r) => (
          <div key={r.key} className="flex items-center gap-2">
            {r.date === null ? (
              <span className="flex-1">
                No date
                {undated && <span className="block text-xs text-muted">System has {quantity(undated, item.unit)} without a date</span>}
              </span>
            ) : (
              <Input type="date" aria-label="Expiry date" value={r.date} onChange={(e) => change(r.key, { date: e.target.value })} className="flex-1" />
            )}
            <NumberInput aria-label="Quantity" placeholder="0" value={r.qty} onChange={(e) => change(r.key, { qty: e.target.value })} className="w-28" />
            {r.date === null ? (
              <span className="size-9" />
            ) : (
              <button
                type="button"
                aria-label="Remove this date"
                onClick={() => setRows(rows.filter((x) => x.key !== r.key))}
                className="grid size-9 place-items-center rounded-md text-muted hover:bg-sunken hover:text-danger"
              >
                <X size={16} aria-hidden />
              </button>
            )}
          </div>
        ))}
        <Button variant="outline" size="sm" onClick={() => setRows([{ key: crypto.randomUUID(), date: '', qty: '' }, ...rows])}>
          <Plus size={15} aria-hidden />
          Add a date
        </Button>
        <p className="flex justify-between font-semibold">
          Total counted <span className="tabular-nums">{quantity(total, item.unit)}</span>
        </p>
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <Button variant="outline" size="lg" className="w-28" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="lg" className="flex-1">
            Use this count
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function Count() {
  const { state } = useLocation();
  const items = useItems();
  const batches = useBatches();
  const categories = useCategories();
  const refresh = useStockRefresh();
  // item id → { text, dates, stockQty: the stock when it was counted }
  const [entries, setEntries] = useState(readCount);
  const [query, setQuery] = useState(state?.search ?? '');
  const [category, setCategory] = useState('all');
  const [reason, setReason] = useState('Stock count');
  const [dating, setDating] = useState(null); // the item whose dates are open

  const active = (items.data ?? []).filter((i) => i.isActive || grams(i.stockQty) !== 0);
  const text = query.trim().toLowerCase();
  const shown = active.filter((i) => (category === 'all' || i.categoryId === category) && (i.name.toLowerCase().includes(text) || i.barcode === text));
  const counted = active.filter((i) => entries[i.id]);

  const keep = (next) => {
    sessionStorage.setItem(KEY, JSON.stringify(next));
    setEntries(next);
  };
  const enter = (item, entry) => {
    const { [item.id]: old, ...rest } = entries;
    keep(entry.text.trim() ? { ...rest, [item.id]: { ...entry, stockQty: old?.stockQty ?? item.stockQty } } : rest);
  };

  const { save, busy, error, setError } = useSave(async () => {
    const bad = counted.find((i) => {
      const qty = grams(entries[i.id].text);
      return qty === null || qty < 0 || (i.unit !== 'KG' && qty % 1000);
    });
    if (bad) throw problem(`Check the count of ${bad.name}.`);
    if (!reason.trim()) throw problem('Enter the reason.');
    try {
      const { data } = await api.post('/stock/count', {
        reason,
        items: counted.map((i) => ({
          itemId: i.id,
          stockQty: entries[i.id].stockQty,
          counted: gramsText(grams(entries[i.id].text)),
          dates: entries[i.id].dates,
        })),
      });
      keep({});
      toast.success(`Count saved. ${data.changed ? `Stock corrected for ${data.changed} of ${data.counted}` : 'Everything matched'}.`);
    } catch (err) {
      const { code, itemId } = err.response?.data ?? {};
      if (code === 'STOCK_CHANGED') {
        const { [itemId]: _gone, ...rest } = entries;
        keep(rest);
        await refresh();
      }
      if (!err.response) throw problem('No answer from the server. Press Save again: it will not be saved twice.');
      throw err;
    }
    await refresh();
  });

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
        <SearchBox label="Search name or barcode" value={query} onChange={(e) => setQuery(e.target.value)} className="w-56" />
        <Chips
          value={category}
          onChange={setCategory}
          options={[
            ['all', 'All', active.length],
            ...(categories.data ?? []).map((c) => [c.id, c.name, active.filter((i) => i.categoryId === c.id).length]),
          ]}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <ListState query={items} isEmpty={!shown.length} empty={text ? 'No item matches.' : 'No items here.'}>
          <Table columns={[{ label: 'Item' }, { label: 'System says', right: true }, { label: 'You counted', right: true }, { label: '' }, { label: 'Difference', right: true }]}>
            {shown.map((i) => {
              const entry = entries[i.id];
              const qty = entry && grams(entry.text);
              const diff = entry && qty !== null ? qty - grams(entry.stockQty) : 0;
              return (
                <Row key={i.id} selected={Boolean(entry)}>
                  <Cell>
                    <span className="flex items-center gap-3">
                      <ItemPhoto item={i} className="size-9 shrink-0 rounded-md" />
                      <span>
                        <span className="block font-semibold">{i.name}</span>
                        {i.chickenRole === 'PART' && <span className="block text-xs text-muted">Only for opening stock</span>}
                      </span>
                    </span>
                  </Cell>
                  <Cell right className="whitespace-nowrap">
                    {quantity(grams(i.stockQty), i.unit)}
                  </Cell>
                  <Cell right className="w-40">
                    <NumberInput
                      aria-label={`Counted ${i.name}`}
                      value={entry?.text ?? ''}
                      onChange={(e) => {
                        enter(i, { text: e.target.value });
                        setError('');
                      }}
                      className={cn('h-9 min-w-28 font-semibold', entry && 'border-primary')}
                    />
                  </Cell>
                  <Cell>
                    {i.trackExpiry && (
                      <Button variant="outline" size="sm" disabled={!batches.data} onClick={() => setDating(i)}>
                        <CalendarDays size={15} aria-hidden />
                        {entry?.dates ? 'Dates entered' : 'Dates'}
                      </Button>
                    )}
                  </Cell>
                  <Cell right className={cn('whitespace-nowrap', diff > 0 && 'text-good', diff < 0 && 'text-danger')}>
                    {entry && qty !== null && (diff ? `${diff > 0 ? '+' : ''}${quantity(diff, i.unit)}` : 'Matches')}
                  </Cell>
                </Row>
              );
            })}
          </Table>
        </ListState>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
        className="flex flex-wrap items-center gap-3 border-t border-line p-3"
      >
        <p>
          <span className="font-semibold">{counted.length} counted</span>
          <span className="block text-[13px] text-muted">Items left empty are not changed.</span>
        </p>
        <label className="ml-auto flex items-center gap-2 text-[13px]">
          Reason
          <Input value={reason} onChange={(e) => setReason(e.target.value)} list="count-reasons" maxLength={200} className="w-52" />
          <datalist id="count-reasons">
            {['Stock count', 'Opening stock', 'Correct a mistake'].map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </label>
        <Button variant="outline" disabled={!counted.length || busy} onClick={() => keep({})}>
          Clear
        </Button>
        <Button type="submit" disabled={!counted.length || busy}>
          Save count
        </Button>
        {error && (
          <div className="w-full">
            <FormError>{error}</FormError>
          </div>
        )}
      </form>
      {dating && (
        <DatesDialog
          item={dating}
          batches={batches.data}
          entry={entries[dating.id]}
          onClose={() => setDating(null)}
          onSave={(entry) => {
            enter(dating, entry);
            setDating(null);
          }}
        />
      )}
    </div>
  );
}
