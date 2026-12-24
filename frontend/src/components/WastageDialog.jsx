import { toast } from 'sonner';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Field, NumberInput, Segmented, Select } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { api } from '@/lib/api';
import { cents, grams, gramsText, lineCents, quantity, rs } from '@/lib/money';
import { problem, useBatches, useForm, useItems, useSave, useStockRefresh } from '@/lib/queries';
import { dateText, expiryWarning, stockByDate, WASTAGE_REASONS } from '@/lib/stock';

const NO_DATE = 'none';

/** `itemId` is chosen already when it is opened from an item. */
export function WastageDialog({ itemId, onClose }) {
  const refresh = useStockRefresh();
  const items = (useItems().data ?? []).filter((i) => i.isActive || grams(i.stockQty) > 0);
  const batches = useBatches().data;
  const form = useForm({ itemId: String(itemId ?? ''), date: '', qty: '', reason: 'Spoiled', note: '' });
  const { values } = form;

  const item = items.find((i) => i.id === Number(values.itemId));
  const byDate = item ? stockByDate(item, batches ?? []) : [];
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
    await refresh();
    onClose();
  });

  return (
    <Modal title="Record wastage" description="Goods you have to throw away. They are taken out of stock." busy={busy} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
        className="space-y-3"
      >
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
          <NumberInput {...form.text('qty')} autoFocus={Boolean(itemId)} />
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
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <Button variant="outline" size="lg" className="w-28" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" size="lg" className="flex-1" disabled={busy || !batches}>
            Save wastage
          </Button>
        </div>
      </form>
    </Modal>
  );
}
