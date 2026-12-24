import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Chips, Field, NumberInput, Segmented, Select } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Badge, Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { amount, cents, grams, gramsText, lineCents, quantity, rs } from '@/lib/money';
import { problem, useBatches, useForm, useItems, useSave, useStockRefresh, useWastage } from '@/lib/queries';
import { dateText, expiryWarning, stockByDate, WASTAGE_REASONS } from '@/lib/stock';
import { formatDate, formatTime } from '@/lib/utils';

const TONES = { Spoiled: 'red', Expired: 'amber', Damaged: 'blue' };
const NO_DATE = 'none';

function WastageForm({ items, batches, startWith }) {
  const refresh = useStockRefresh();
  const empty = { itemId: '', date: '', qty: '', reason: 'Spoiled', note: '' };
  const form = useForm({ ...empty, itemId: String(startWith ?? '') });
  const { values } = form;

  const item = items.find((i) => i.id === Number(values.itemId));
  const byDate = item ? stockByDate(item, batches) : [];
  const hasDates = byDate.some((b) => b.expiryDate);
  const chosen = byDate.find((b) => (b.expiryDate ?? NO_DATE) === values.date) ?? byDate[0];
  const qty = grams(values.qty);

  const { save, busy, error, setError } = useSave(async () => {
    if (!item) throw problem('Choose the item.');
    if (!(qty > 0)) throw problem(item.unit === 'KG' ? 'Enter the weight.' : 'Enter how many.');
    if (values.reason === 'Other' && !values.note.trim()) throw problem('Write a note to say what happened.');
    try {
      await api.post('/stock/wastage', {
        itemId: item.id,
        qty: gramsText(qty),
        stockQty: item.stockQty,
        ...(hasDates && { expiryDate: chosen.expiryDate }),
        reason: values.reason,
        note: values.note,
      });
    } catch (err) {
      if (err.response?.status === 409) await refresh();
      if (!err.response) throw problem('No answer from the server. Check the list before you try again.');
      throw err;
    }
    toast.success(`Wastage saved: ${item.name}, ${quantity(qty, item.unit)}`);
    form.set(empty);
    await refresh();
  });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      className="flex w-[340px] shrink-0 flex-col border-l border-line"
    >
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        <h2 className="text-base font-bold">Record wastage</h2>
        <Field label="Item" hint={item && `${quantity(grams(item.stockQty), item.unit)} in stock`}>
          <Select
            value={values.itemId}
            onChange={(e) => {
              form.set({ itemId: e.target.value, date: '', qty: '' });
              setError('');
            }}
          >
            <option value="">Choose an item</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </Select>
        </Field>
        {hasDates && (
          <Field label="Expiry date">
            <Select value={chosen.expiryDate ?? NO_DATE} onChange={(e) => form.set({ date: e.target.value })}>
              {byDate.map((b) => (
                <option key={b.expiryDate} value={b.expiryDate ?? NO_DATE}>
                  {dateText(b.expiryDate)}, {quantity(b.qty, item.unit)} left{b.expiryDate && expiryWarning(b.expiryDate)?.[1] === 'Expired' ? ' (expired)' : ''}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label={item?.unit === 'KG' ? 'Weight (kg)' : 'How many'}>
          <NumberInput {...form.text('qty')} />
        </Field>
        <div>
          <p className="mb-1.5 text-[13px] font-medium">Reason</p>
          <Segmented label="Reason" value={values.reason} onChange={(reason) => form.set({ reason })} options={WASTAGE_REASONS.map((r) => [r, r])} />
        </div>
        <Field label={values.reason === 'Other' ? 'Note' : 'Note (optional)'}>
          <Input {...form.text('note')} maxLength={200} />
        </Field>
        {item?.costPrice !== undefined && qty > 0 && (
          <p className="flex justify-between text-[13px]">
            Cost lost <span className="font-semibold text-danger tabular-nums">{rs(lineCents(cents(item.costPrice), qty))}</span>
          </p>
        )}
        {item && !hasDates && item.chickenRole !== 'PART' && qty > Math.max(0, grams(item.stockQty)) && (
          <p className="rounded-lg bg-warn-tint p-3 text-[13px] text-warn">This is more than the stock shows, so stock will go below zero. Count the item afterwards.</p>
        )}
      </div>
      <footer className="border-t border-line p-4">
        <FormError>{error}</FormError>
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          Save wastage
        </Button>
      </footer>
    </form>
  );
}

export function Wastage() {
  const { state } = useLocation();
  const wastage = useWastage();
  const items = useItems();
  const batches = useBatches();
  const [filter, setFilter] = useState('all');

  const all = wastage.data ?? [];
  const byId = new Map(items.data?.map((i) => [i.id, i]));
  const reasons = [...new Set([...WASTAGE_REASONS, ...all.map((w) => w.reason)])]; // cutting loss joins once there is some
  const shown = all.filter((w) => filter === 'all' || w.reason === filter);
  const showCost = all.some((w) => w.cost !== undefined);

  return (
    <div className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
          <Chips
            value={filter}
            onChange={setFilter}
            options={[['all', 'All', all.length], ...reasons.map((r) => [r, r, all.filter((w) => w.reason === r).length])]}
          />
          <p className="ml-auto text-[13px] text-muted">
            Last 30 days
            {showCost && <span className="ml-2 text-sm font-semibold text-danger">{rs(shown.reduce((sum, w) => sum + (cents(w.cost) ?? 0), 0))} lost</span>}
          </p>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <ListState query={wastage} isEmpty={!shown.length || !items.data} empty={all.length ? 'Nothing here.' : 'No wastage in the last 30 days.'}>
            <Table
              columns={[
                { label: 'When' },
                { label: 'Item' },
                { label: 'Quantity', right: true },
                { label: 'Reason' },
                ...(showCost ? [{ label: 'Cost lost', right: true }] : []),
                { label: 'By' },
              ]}
            >
              {shown.map((w) => {
                const item = byId.get(w.itemId);
                return (
                  <Row key={w.id}>
                    <Cell>
                      <span className="whitespace-nowrap">{formatDate(w.at)}</span>
                      <span className="block text-xs text-muted">{formatTime(w.at)}</span>
                    </Cell>
                    <Cell>
                      <span className="font-semibold">{item?.name}</span>
                      {w.expiryDate && <span className="block text-xs text-muted">Expiry {formatDate(w.expiryDate)}</span>}
                    </Cell>
                    <Cell right className="whitespace-nowrap">
                      {quantity(-grams(w.qty), item?.unit)}
                    </Cell>
                    <Cell>
                      <Badge tone={TONES[w.reason]}>{w.reason}</Badge>
                      {w.note && <span className="block text-xs text-muted">{w.note}</span>}
                    </Cell>
                    {showCost && <Cell right>{amount(cents(w.cost) ?? 0)}</Cell>}
                    <Cell>{w.user}</Cell>
                  </Row>
                );
              })}
            </Table>
          </ListState>
        </div>
      </section>
      {items.data && batches.data && <WastageForm items={items.data.filter((i) => i.isActive || grams(i.stockQty) > 0)} batches={batches.data} startWith={state?.itemId} />}
    </div>
  );
}
