import { useQueryClient } from '@tanstack/react-query';
import { Banknote, Clock, Trash2, X } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Link, useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import { CashMoveDialog } from '@/components/CashMoveDialog';
import { ItemPhoto } from '@/components/ItemPhoto';
import { printReceipt } from '@/components/Receipt';
import { Button } from '@/components/ui/button';
import { Chips, NumberInput, Select } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Badge, ListState } from '@/components/ui/table';
import { api } from '@/lib/api';
import { emptyBill, priceBill, useBill } from '@/lib/bill';
import { findExact, isScan, matches } from '@/lib/items';
import { amount, cents, grams, lineQuantity, perUnit, quantity, rs } from '@/lib/money';
import { useBills, useCategories, useCustomers, useItems, useSave, useSettings } from '@/lib/queries';
import { isLow } from '@/lib/stock';
import { billCode, isWholesale } from '@/lib/till';
import { cn, errorMessage } from '@/lib/utils';
import { BillPopup } from './BillPopup';
import { forBackend, PayDialog } from './PayDialog';
import { QuantityDialog } from './QuantityDialog';

function Tile({ item, marked, onPick }) {
  const stock = grams(item.stockQty);
  return (
    <button
      type="button"
      onClick={onPick}
      className={cn('flex flex-col rounded-lg border bg-surface p-2 text-left transition-colors hover:border-primary active:bg-primary-tint', marked ? 'border-primary outline-1 outline-primary' : 'border-line')}
    >
      <ItemPhoto item={item} iconSize={32} className="mb-2 h-20 w-full rounded-md" />
      <span className="mb-0.5 line-clamp-2 text-[15px] leading-tight font-semibold">{item.name}</span>
      <span className="block">
        <span className="font-bold text-primary">Rs. {amount(cents(item.sellPrice))}</span> <span className="text-muted">{perUnit(item.unit)}</span>
      </span>
      <span className="flex justify-between gap-2 text-[13px] text-muted">
        <span className={cn(stock < 0 && 'text-danger', isLow(item) && 'text-warn')}>
          {quantity(Math.abs(stock), item.unit)} {stock < 0 ? 'below zero' : 'in stock'}
        </span>
        <span className="tabular-nums">{item.code}</span>
      </span>
    </button>
  );
}

export function Billing() {
  const queryClient = useQueryClient();
  const { toolbar } = useOutletContext();
  const items = useItems();
  const categories = useCategories();
  const customers = useCustomers();
  const settings = useSettings();
  const held = useBills('held');
  const search = useRef(null);
  const customerSelect = useRef(null);
  const recentLine = useRef(null);

  const [bill, change] = useBill();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [recent, setRecent] = useState(null); // key of the line just added or changed
  const [editing, setEditing] = useState(null); // { item, line? }
  const [paying, setPaying] = useState(false);
  const [movingCash, setMovingCash] = useState(false);
  const [last, setLast] = useState(null); // the bill just finished
  const [popup, setPopup] = useState(false); // that bill, large

  const active = (items.data ?? []).filter((i) => i.isActive);
  const priced = priceBill(bill, active);
  const { lines } = priced;
  const badDiscount = priced.discount === null || priced.discount < 0 || priced.total < 0;
  const canPay = lines.length > 0 && !badDiscount;

  const tests = { all: () => true, below: (i) => grams(i.stockQty) < 0, low: isLow };
  const text = query.trim().toLowerCase();
  const exact = findExact(active, text);
  const shown = active
    .filter((i) => (text ? matches(i, text) : (tests[filter] ?? ((x) => x.categoryId === filter))(i)))
    .sort((a, b) => (b === exact) - (a === exact));

  const focusSearch = (event) => {
    event?.preventDefault(); // Radix would otherwise put focus back on the tile
    // After paying, the finished bill is already open and keeps the cursor on its button.
    if (!document.querySelector('[role="dialog"]')) search.current?.focus();
  };
  const reset = () => {
    change(emptyBill());
    setQuery('');
  };

  const setLines = (next, key) => {
    setRecent(key);
    setLast(null);
    change({ lines: next });
  };
  const pick = (item) => {
    setQuery('');
    // In wholesale the price is agreed for each sale, so it is always asked.
    if (item.unit === 'KG' || isWholesale()) return setEditing({ item });
    const same = bill.lines.find((l) => l.itemId === item.id && l.price === undefined);
    const key = same?.key ?? crypto.randomUUID();
    setLines(
      same ? bill.lines.map((l) => (l === same ? { ...l, qty: l.qty + 1000 } : l)) : [...bill.lines, { key, itemId: item.id, qty: 1000 }],
      key,
    );
    search.current.focus();
  };
  const saveLine = ({ qty, price }) => {
    const { item, line } = editing;
    const key = line?.key ?? crypto.randomUUID();
    setLines(line ? bill.lines.map((l) => (l.key === key ? { ...l, qty, price } : l)) : [...bill.lines, { key, itemId: item.id, qty, price }], key);
    setEditing(null);
  };

  const onSearchKey = (event) => {
    if (event.key !== 'Enter' || !text) return;
    event.preventDefault();
    // A scanned number must match exactly, or the wrong item could be sold.
    const match = exact ?? (isScan(text) ? null : shown[0]);
    if (match) return pick(match);
    toast.error(`No item found for "${query.trim()}"`);
    event.target.select();
  };

  const { save: hold, busy: holding } = useSave(async () => {
    try {
      const { data } = await api.post('/bills/hold', forBackend(bill, priced));
      toast.success(`Bill ${billCode(data.billNo)} is on hold`);
      reset();
      queryClient.invalidateQueries({ queryKey: ['bills'] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
    search.current?.focus();
  });

  const onPaid = (paid, print) => {
    setPaying(false);
    reset();
    setLast(paid);
    setPopup(true);
    for (const key of ['items', 'customers', 'bills']) queryClient.invalidateQueries({ queryKey: [key] });
    if (print) printReceipt(paid);
  };

  // On a long bill, what was just added must be seen.
  useEffect(() => {
    recentLine.current?.scrollIntoView({ block: 'nearest' });
  }, [bill.lines]);

  const onKeyDown = useEffectEvent((event) => {
    const typing = event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.altKey && !event.metaKey;
    // The next customer's item is scanned while the last bill still shows: close it first, or the scan is lost.
    if (popup && typing) {
      flushSync(() => setPopup(false));
      search.current.focus();
      return;
    }
    if (event.repeat || editing || paying || document.querySelector('[role="dialog"]')) return;
    const act = {
      F2: focusSearch,
      F4: () => {
        const line = lines.at(-1);
        if (text && shown[0]) setEditing({ item: shown[0] });
        else if (line) setEditing({ item: line.item, line });
      },
      F8: () => customerSelect.current.focus(),
      F9: () => canPay && setPaying(true),
    }[event.key];
    if (act) {
      event.preventDefault();
      return act(event);
    }
    // Typing or scanning anywhere on the page goes to the search box.
    if (typing && !event.target.closest('input, select')) search.current.focus();
  });
  useEffect(() => {
    const listener = (event) => onKeyDown(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  return (
    <div className="flex h-full">
      {/* In the top bar, so the bill has the full height. */}
      {toolbar &&
        createPortal(
          <>
          <Select
            ref={customerSelect}
            className="h-9 max-w-72 min-w-0 flex-1"
            aria-label="Customer (F8)"
            value={bill.customerId ?? ''}
            onChange={(e) => change({ customerId: Number(e.target.value) || null })}
          >
            <option value="">Walk-in customer (F8)</option>
            {customers.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.phone ? `${c.name}, ${c.phone}` : c.name}
              </option>
            ))}
          </Select>
          <Button variant="outline" size="sm" disabled={!canPay || holding} onClick={() => hold()}>
            <Clock size={15} aria-hidden />
            Hold
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!lines.length || holding}
            onClick={() => {
              if (bill.heldNo) toast(`Bill ${billCode(bill.heldNo)} is still on hold, as it was before.`);
              reset();
              search.current.focus();
            }}
          >
            <Trash2 size={15} aria-hidden />
            Clear
          </Button>
          </>,
          toolbar,
        )}
      <section className="flex min-w-0 flex-1 flex-col gap-3 p-4 pb-0">
        <div className="flex gap-3">
          <Input
            ref={search}
            type="search"
            aria-label="Scan a barcode, or type a name or code (F2)"
            placeholder="Scan a barcode, or type a name or code (F2)"
            autoComplete="off"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKey}
          />
          {held.data?.length > 0 && (
            <Link to="/bills/held" className="inline-flex h-11 shrink-0 items-center gap-2 rounded-md border border-line px-4 font-semibold hover:bg-sunken">
              <Clock size={16} aria-hidden />
              {held.data.length} on hold
            </Link>
          )}
          <Button variant="outline" className="h-11 shrink-0" onClick={() => setMovingCash(true)}>
            <Banknote size={16} aria-hidden />
            Cash in/out
          </Button>
        </div>
        <Chips
          value={text ? null : filter}
          onChange={(next) => {
            setFilter(next);
            setQuery('');
          }}
          options={[
            ['all', 'All', active.length],
            ...(categories.data ?? []).map((c) => [c.id, c.name, active.filter((i) => i.categoryId === c.id).length]),
            ['below', 'Below zero', active.filter(tests.below).length],
            ['low', 'Almost finished', active.filter(isLow).length],
          ].filter(([key, , count]) => count || key === 'all' || key === filter)}
        />
        <div className="min-h-0 flex-1 overflow-y-auto p-0.5 pb-4">
          <ListState query={items} isEmpty={!shown.length} empty={text ? `No item matches "${query.trim()}".` : 'No items here.'}>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3">
              {shown.map((item, i) => (
                <Tile key={item.id} item={item} marked={Boolean(text) && i === 0} onPick={() => pick(item)} />
              ))}
            </div>
          </ListState>
        </div>
      </section>

      <aside className="flex w-[400px] shrink-0 xl:w-[440px] flex-col border-l border-line">
        <h2 className="sr-only">Current bill</h2>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {!lines.length && last && (
            <div role="status" className="m-4 rounded-lg bg-good-tint p-4 text-good">
              <p className="font-semibold">Bill {billCode(last.billNo)} finished</p>
              {last.method === 'CASH' && (
                <>
                  <p className="mt-2 text-[13px]">Change to give</p>
                  <p className="text-3xl font-bold tabular-nums">{rs(cents(last.changeGiven))}</p>
                </>
              )}
              {last.method === 'CREDIT' && <p className="mt-1">{rs(cents(last.creditAmount))} on credit</p>}
              <Button variant="outline" size="sm" className="mt-3 text-ink" onClick={() => setPopup(true)}>
                See the bill
              </Button>
            </div>
          )}
          {!lines.length && !last && <p className="grid h-full place-items-center p-4 text-center text-muted">Scan or choose an item to start</p>}
          <ul>
            {lines.map((line) => (
              <li
                key={line.key}
                ref={line.key === recent ? recentLine : null}
                className={cn('flex items-center border-b border-line pr-2', line.key === recent ? 'bg-primary-tint' : 'hover:bg-sunken')}
              >
                <button type="button" onClick={() => setEditing({ item: line.item, line })} className="flex min-w-0 flex-1 items-center gap-3 py-1.5 pl-4 text-left">
                  <ItemPhoto item={line.item} className="size-10 shrink-0 rounded-md" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-base leading-5 font-bold">{line.item.name}</span>
                    <span className="block text-sm">
                      {lineQuantity(line.qty, line.item.unit)} x {amount(line.price)}
                    </span>
                    {line.changedPrice && !isWholesale() && <Badge tone="blue">Price changed</Badge>}{' '}
                    {grams(line.item.stockQty) < line.qty && <Badge tone="amber">Stock below zero</Badge>}
                  </span>
                  <span className="text-lg font-bold tabular-nums">{amount(line.total)}</span>
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${line.item.name}`}
                  onClick={() => {
                    setLines(bill.lines.filter((l) => l.key !== line.key));
                    search.current.focus();
                  }}
                  className="ml-1 grid size-9 place-items-center rounded-md text-muted hover:bg-line hover:text-danger"
                >
                  <X size={16} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-2 border-t border-line px-4 py-3">
          <div className="flex items-center justify-between text-[13px]">
            <span>
              {bill.heldNo && <b>Bill {billCode(bill.heldNo)}, </b>}
              {lines.length} {lines.length === 1 ? 'item' : 'items'}
              {priced.discount > 0 && `, ${rs(priced.subtotal)}`}
            </span>
            <label className="flex items-center gap-2">
              Discount (Rs.)
              <NumberInput
                value={bill.discount}
                placeholder="0.00"
                onChange={(e) => change({ discount: e.target.value })}
                aria-invalid={badDiscount}
                className={cn('h-8 w-24', badDiscount && 'border-danger')}
              />
            </label>
          </div>
          {badDiscount && (
            <p role="alert" className="text-right text-[13px] text-danger">
              Check the discount.
            </p>
          )}
          <p className="flex items-center justify-between rounded-lg border border-primary/40 bg-primary-tint px-4 py-2 font-semibold text-primary">
            <span>
              Total
              {priced.rounding !== 0 && !badDiscount && <span className="block text-xs font-normal">Rounding {amount(priced.rounding)}</span>}
            </span>
            <span className="text-3xl font-bold tabular-nums">{rs(badDiscount ? priced.subtotal : priced.total)}</span>
          </p>
          <Button size="lg" className="w-full" disabled={!canPay} onClick={() => setPaying(true)}>
            Pay (F9)
          </Button>
        </div>
      </aside>

      {editing && (
        <QuantityDialog
          item={editing.item}
          line={editing.line && bill.lines.find((l) => l.key === editing.line.key)}
          onSave={saveLine}
          onClose={() => setEditing(null)}
          returnFocus={focusSearch}
        />
      )}
      {popup && last && <BillPopup bill={last} items={items.data ?? []} onClose={() => setPopup(false)} returnFocus={focusSearch} />}
      {movingCash && <CashMoveDialog onClose={() => setMovingCash(false)} onCloseAutoFocus={focusSearch} />}
      {paying && (
        <PayDialog
          bill={bill}
          priced={priced}
          customers={customers.data ?? []}
          printByDefault={settings.data?.printAfterSale ?? false}
          onCustomer={(customerId) => change({ customerId })}
          onPaid={onPaid}
          onPricesChanged={(message) => {
            setPaying(false);
            queryClient.invalidateQueries({ queryKey: ['items'] });
            toast.error(message);
          }}
          onClose={() => setPaying(false)}
          returnFocus={focusSearch}
        />
      )}
    </div>
  );
}
