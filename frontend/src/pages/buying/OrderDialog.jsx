import { Plus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { ItemPicker } from '@/components/ItemPicker';
import { FormError } from '@/components/LoginCard';
import { printOrder } from '@/components/Receipt';
import { Button } from '@/components/ui/button';
import { Field, Form, NumberInput, Select } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { api } from '@/lib/api';
import { plainQty, todayText } from '@/lib/buying';
import { amount, cents, centsText, grams, gramsText, lineCents, quantity, rs } from '@/lib/money';
import { useCheck, useSave } from '@/lib/queries';
import { orderForm } from '@/lib/schemas';
import { isLow } from '@/lib/stock';
import { cn } from '@/lib/utils';

export function OrderDialog({ order, items, suppliers, onSaved, onClose }) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const [supplierId, setSupplierId] = useState(String(order?.supplier.id ?? ''));
  const [expectedDate, setExpectedDate] = useState(order?.expectedDate ?? '');
  const [lines, setLines] = useState(
    () => order?.lines.map((l) => ({ itemId: l.itemId, qty: plainQty(grams(l.qty), byId.get(l.itemId)?.unit), cost: centsText(cents(l.cost)) })) ?? [],
  );
  const available = items.filter((i) => i.isActive && i.chickenRole !== 'PART' && !lines.some((l) => l.itemId === i.id));
  const fromSupplier = available.filter((i) => supplierId && i.supplierId === Number(supplierId)).sort((a, b) => isLow(b) - isLow(a));
  // Add item shows every item to press, the supplier's own first.
  const [showAll, setShowAll] = useState(false);
  const picker = useRef(null);
  const sorted = [...available].sort((a, b) => fromSupplier.includes(b) - fromSupplier.includes(a));
  const choices = showAll ? sorted : fromSupplier;
  const add = (i) => {
    setShowAll(false);
    setLines([...lines, { itemId: i.id, qty: '', cost: i.costPrice > 0 ? centsText(cents(i.costPrice)) : '' }]);
    setError('');
  };
  const change = (itemId, update) => setLines(lines.map((l) => (l.itemId === itemId ? { ...l, ...update } : l)));
  const lineTotal = (l) => lineCents(cents(l.cost) ?? 0, grams(l.qty) ?? 0);

  const { check, errors } = useCheck(orderForm, {
    supplierId,
    expectedDate,
    oldDate: order?.expectedDate,
    lines: lines.map((l) => ({ ...l, name: byId.get(l.itemId)?.name, unit: byId.get(l.itemId)?.unit })),
  });
  const { save, busy, error, setError } = useSave(async (send) => {
    check();
    const body = {
      supplierId: Number(supplierId),
      expectedDate: expectedDate || null,
      send,
      lines: lines.map((l) => ({ itemId: l.itemId, qty: gramsText(grams(l.qty)), cost: centsText(cents(l.cost)) })),
    };
    const saved = (order ? await api.put(`/purchase-orders/${order.id}`, body) : await api.post('/purchase-orders', body)).data;
    toast.success(`Order ${saved.poNo} saved`);
    if (send) printOrder(saved);
    await onSaved(saved.id);
  });

  return (
    <Modal title={order ? `Edit Order ${order.poNo}` : 'New purchase order'} description="A plan to buy. Stock changes only when the goods arrive." busy={busy} onClose={onClose} className="w-[720px]">
      <Form onSave={() => save(true)} setError={setError} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Supplier" error={errors.supplierId}>
            <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} autoFocus required>
              <option value="">Choose a supplier</option>
              {suppliers
                .filter((s) => s.isActive || s.id === order?.supplier.id)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Expected on (optional)" error={errors.expectedDate}>
            <Input type="date" min={todayText()} value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />
          </Field>
        </div>
        <div ref={picker}>
          <ItemPicker items={sorted} onPick={add} />
        </div>
        {choices.length > 0 && (
          <div className="flex max-h-32 flex-wrap gap-2 overflow-y-auto">
            {choices.map((i) => (
              <button
                key={i.id}
                type="button"
                onClick={() => add(i)}
                className={cn('rounded-md border px-3 py-1.5 text-left text-[13px] hover:border-primary', isLow(i) ? 'border-warn/40 bg-warn-tint' : 'border-line')}
              >
                <span className="font-semibold">{i.name}</span>{' '}
                <span className={isLow(i) ? 'text-warn' : 'text-muted'}>
                  {quantity(grams(i.stockQty), i.unit)} left{isLow(i) && ', low'}
                </span>
              </button>
            ))}
          </div>
        )}
        {lines.length > 0 && (
          <div className="max-h-[40vh] overflow-y-auto">
            <table className="w-full text-left">
              <thead className="sticky top-0 bg-sunken text-[13px] text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Item</th>
                  <th className="star w-32 px-2 py-2 text-right font-medium">Quantity</th>
                  <th className="star w-32 px-2 py-2 text-right font-medium">Cost (Rs.)</th>
                  <th className="w-28 px-2 py-2 text-right font-medium">Total</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => {
                  const name = byId.get(l.itemId)?.name;
                  return (
                    <tr key={l.itemId} className="border-b border-line">
                      <td className="px-3 py-1.5 font-semibold">{name}</td>
                      <td className="px-2 py-1.5">
                        <NumberInput aria-label={`Quantity of ${name}`} aria-invalid={Boolean(errors[`lines.${i}.qty`])} required placeholder={byId.get(l.itemId)?.unit === 'KG' ? 'kg' : '0'} value={l.qty} onChange={(e) => change(l.itemId, { qty: e.target.value })} autoFocus={!l.qty} className="h-9" />
                      </td>
                      <td className="px-2 py-1.5">
                        <NumberInput aria-label={`Cost of ${name}`} aria-invalid={Boolean(errors[`lines.${i}.cost`])} required value={l.cost} onChange={(e) => change(l.itemId, { cost: e.target.value })} className="h-9" />
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{amount(lineTotal(l))}</td>
                      <td>
                        <button type="button" aria-label={`Remove ${name}`} onClick={() => setLines(lines.filter((x) => x !== l))} className="grid size-9 place-items-center rounded-md text-muted hover:bg-sunken hover:text-danger">
                          <X size={16} aria-hidden />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="flex justify-between font-semibold">
          Estimated total <span className="text-lg font-bold tabular-nums">{rs(lines.reduce((sum, l) => sum + lineTotal(l), 0))}</span>
        </p>
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <Button variant="outline" size="lg" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="ml-auto"
            disabled={busy || !available.length}
            onClick={() => {
              setShowAll(true);
              picker.current.querySelector('input').focus();
            }}
          >
            <Plus size={16} aria-hidden /> Add item
          </Button>
          <Button variant="outline" size="lg" onClick={() => save(false)} disabled={busy}>
            {order?.status === 'SENT' ? 'Save' : 'Save draft'}
          </Button>
          <Button type="submit" size="lg" disabled={busy}>
            Save and print
          </Button>
        </div>
      </Form>
    </Modal>
  );
}
