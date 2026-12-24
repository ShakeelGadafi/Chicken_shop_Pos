import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ItemPhoto } from '@/components/ItemPhoto';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Field, NumberInput, Segmented } from '@/components/ui/form';
import { Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { amount, cents, centsText, perUnit, roundToRupee } from '@/lib/money';
import { problem, useItems, useNotifications, useSave } from '@/lib/queries';
import { cn, formatDate, formatTime } from '@/lib/utils';

const signed = (value) => (value > 0 ? `+ ${amount(value)}` : `- ${amount(-value)}`);

function History({ item }) {
  const history = useQuery({
    queryKey: ['price-history', item.id],
    queryFn: async () => (await api.get(`/items/${item.id}/prices`)).data,
  });
  return (
    <section>
      <h2 className="mb-2 font-bold">Price history: {item.name}</h2>
      {history.data?.map((h) => (
        <p key={h.id} className="flex justify-between border-b border-line py-2 text-[13px]">
          <span className="text-muted">
            {formatDate(h.at)}, {formatTime(h.at)}, {h.user}
          </span>
          <span className="font-semibold tabular-nums">{amount(cents(h.price))}</span>
        </p>
      ))}
    </section>
  );
}

export function DailyPrices() {
  const queryClient = useQueryClient();
  const items = useItems();
  const yesterday = useQuery({
    queryKey: ['prices-yesterday'],
    queryFn: async () => (await api.get('/items/prices/yesterday')).data,
  });
  const expected = useQuery({ queryKey: ['items', 'expected-costs'], queryFn: async () => (await api.get('/items/costs/expected')).data });
  const notSet = useNotifications().data?.some((n) => n.id === 'prices');
  const [typed, setTyped] = useState({}); // item id → text, only for prices being changed
  const [selectedId, setSelectedId] = useState(null);
  const [raise, setRaise] = useState('');
  const [raiseBy, setRaiseBy] = useState('rs');

  const active = (items.data ?? []).filter((i) => i.isActive);
  const chicken = active.filter((i) => i.chickenRole);
  const selected = active.find((i) => i.id === selectedId) ?? active[0];
  const showCost = active.some((i) => i.costPrice !== undefined);
  const priceOf = (i) => (typed[i.id] === undefined ? cents(i.sellPrice) : cents(typed[i.id]));
  /** What a part should cost at today's farm price, until the chicken is weighed. */
  const costOf = (i) => cents(expected.data?.[i.id] ?? i.costPrice);
  const isBelowCost = (i) => showCost && priceOf(i) > 0 && priceOf(i) < costOf(i);
  const belowCost = active.filter(isBelowCost);
  const changed = active.filter((i) => typed[i.id] !== undefined && priceOf(i) !== cents(i.sellPrice));

  const { save, busy, error, setError } = useSave(async () => {
    const bad = changed.find((i) => !(priceOf(i) > 0));
    if (bad) throw problem(`Check the price of ${bad.name}.`);
    await api.put('/items/prices', { prices: changed.map((i) => ({ id: i.id, price: centsText(priceOf(i)) })) });
    toast.success(!changed.length ? "Today's prices are confirmed" : changed.length === 1 ? '1 price saved' : `${changed.length} prices saved`);
    await queryClient.invalidateQueries({ queryKey: ['items'] });
    queryClient.invalidateQueries({ queryKey: ['price-history'] });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
    setTyped({});
  });

  const applyRaise = () => {
    const by = cents(raise);
    if (by === null) return setError('Enter how much to raise by, for example 50 or -50.');
    setError('');
    const next = { ...typed };
    for (const i of chicken) {
      const now = priceOf(i) ?? cents(i.sellPrice);
      next[i.id] = centsText(Math.max(0, raiseBy === 'rs' ? now + by : roundToRupee(now + (now * by) / 10_000)));
    }
    setTyped(next);
  };
  const copyYesterday = () =>
    setTyped(Object.fromEntries(active.filter((i) => yesterday.data[i.id]).map((i) => [i.id, centsText(cents(yesterday.data[i.id]))])));

  return (
    <div className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <p>
            <span className="font-semibold">Prices for today, {formatDate(new Date())}</span>
            <span className="block text-[13px] text-muted">New prices reach the counter as soon as you save.</span>
          </p>
          <Button variant="outline" className="ml-auto" onClick={copyYesterday} disabled={!Object.keys(yesterday.data ?? {}).length}>
            <RotateCcw size={16} aria-hidden />
            Copy yesterday's prices
          </Button>
          <Button onClick={() => save()} disabled={(!changed.length && !notSet) || busy}>
            {notSet && !changed.length ? (
              <>
                <Check size={16} aria-hidden />
                Prices are right for today
              </>
            ) : (
              `Save ${changed.length || ''} ${changed.length === 1 ? 'price' : 'prices'}`
            )}
          </Button>
        </div>
        {belowCost.length > 0 && (
          <p role="alert" className="border-b border-line bg-danger-tint px-4 py-2.5 font-medium text-danger">
            You would lose money on {belowCost.map((i) => i.name).join(', ')}. The price is below the cost.
          </p>
        )}
        {error && (
          <div className="border-b border-line px-4 py-2">
            <FormError>{error}</FormError>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          <ListState query={items} isEmpty={!active.length} empty="No items to price yet. Add them on the Items tab.">
            <Table
              columns={[
                { label: 'Item' },
                ...(showCost ? [{ label: 'Cost', right: true }] : []),
                { label: 'Yesterday', right: true },
                { label: 'Today', right: true },
                { label: 'Change', right: true },
                ...(showCost ? [{ label: 'Margin', right: true }] : []),
              ]}
            >
              {active.map((i) => {
                const before = cents(yesterday.data?.[i.id]);
                const now = priceOf(i);
                const change = before !== null && now !== null ? now - before : 0;
                return (
                  <Row key={i.id} selected={i.id === selected?.id}>
                    <Cell>
                      <span className="flex items-center gap-3">
                        <ItemPhoto item={i} className="size-9 shrink-0 rounded-md" />
                        <span>
                          <span className="block font-semibold">{i.name}</span>
                          <span className="text-xs text-muted">{perUnit(i.unit).replace('/', 'per')}</span>
                        </span>
                      </span>
                    </Cell>
                    {showCost && (
                      <Cell right>
                        {amount(costOf(i))}
                        {expected.data?.[i.id] && <span className="block text-xs text-muted">expected</span>}
                      </Cell>
                    )}
                    <Cell right>{before === null ? 'New' : amount(before)}</Cell>
                    <Cell right className="w-40">
                      <NumberInput
                        aria-label={`Today's price of ${i.name}`}
                        value={typed[i.id] ?? centsText(cents(i.sellPrice))}
                        onChange={(e) => setTyped({ ...typed, [i.id]: e.target.value })}
                        onFocus={(e) => {
                          e.target.select();
                          setSelectedId(i.id);
                        }}
                        className={cn('h-9 min-w-28 font-semibold', changed.includes(i) && 'border-primary')}
                      />
                    </Cell>
                    <Cell right className={cn(change > 0 && 'text-good', change < 0 && 'text-danger')}>
                      {change ? signed(change) : ''}
                    </Cell>
                    {showCost && (
                      <Cell right className={cn(isBelowCost(i) && 'font-semibold text-danger')}>
                        {now > 0 ? `${Math.round(((now - costOf(i)) / now) * 100)}%` : ''}
                        {isBelowCost(i) && <span className="block text-xs">below cost</span>}
                      </Cell>
                    )}
                  </Row>
                );
              })}
            </Table>
          </ListState>
        </div>
      </section>
      <aside className="w-[300px] shrink-0 space-y-6 overflow-y-auto border-l border-line p-4">
        <section className="space-y-3">
          <div>
            <h2 className="font-bold">Change all chicken prices</h2>
            <p className="text-[13px] text-muted">Handy when the farm price goes up or down. Type a minus to lower.</p>
          </div>
          <div className="flex items-end gap-2">
            <Field label="Raise by" className="flex-1">
              <NumberInput value={raise} onChange={(e) => setRaise(e.target.value)} />
            </Field>
            <div className="w-28">
              <Segmented label="Raise in" value={raiseBy} onChange={setRaiseBy} options={[['rs', 'Rs.'], ['pct', '%']]} />
            </div>
          </div>
          <Button variant="outline" onClick={applyRaise} disabled={!chicken.length}>
            Apply to {chicken.length} chicken items
          </Button>
        </section>
        {Object.keys(expected.data ?? {}).length > 0 && (
          <p className="text-[13px] text-muted">Expected: what a part should cost at the new farm price. Weighing the chicken this evening gives the real cost.</p>
        )}
        {selected && <History item={selected} />}
      </aside>
    </div>
  );
}
