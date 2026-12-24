import { X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ItemDialog } from '@/components/ItemDialog';
import { ItemPicker } from '@/components/ItemPicker';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Field, NumberInput, Select } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/table';
import { api } from '@/lib/api';
import { cartonCost, emptyDelivery, inUnits, plainQty, readDelivery, todayText, writeDelivery } from '@/lib/buying';
import { amount, cents, centsText, grams, gramsText, lineCents, quantity, rs } from '@/lib/money';
import { problem, useBuyingRefresh, useItems, useSave, useSupplierBills, useSuppliers } from '@/lib/queries';
import { cn, formatDate } from '@/lib/utils';

const payBy = (date, days) => {
  const due = new Date(date);
  due.setUTCDate(due.getUTCDate() + days);
  return due;
};
const Fact = ({ label, value, strong }) => (
  <p className={cn('flex justify-between gap-2 py-1 text-[13px]', strong && 'text-sm font-bold')}>
    <span>{label}</span>
    <span className="whitespace-nowrap tabular-nums">{value}</span>
  </p>
);

export function NewDelivery() {
  const navigate = useNavigate();
  const items = useItems();
  const suppliers = useSuppliers();
  const bills = useSupplierBills();
  const refresh = useBuyingRefresh();
  const [form, setForm] = useState(readDelivery);
  const [adding, setAdding] = useState(null); // what is known of an item that is not in the shop yet

  const byId = new Map(items.data?.map((i) => [i.id, i]));
  const supplier = suppliers.data?.find((s) => s.id === Number(form.supplierId));
  const fromPo = form.poId !== null;
  const lineTotal = (l) => lineCents(cents(l.cost) ?? 0, grams(l.qty) ?? 0);
  const total = form.lines.reduce((sum, l) => sum + lineTotal(l), 0);

  const { save, busy, error, setError } = useSave(async () => {
    if (!form.supplierId) throw problem('Choose the supplier.');
    if (!form.receivedDate) throw problem('Enter the delivery date.');
    // An ordered item left empty did not come. An item added by hand must be filled in.
    const lines = form.lines.filter((l) => l.qty.trim() || l.ordered === undefined);
    if (!lines.length) throw problem('Add what was delivered.');
    for (const l of lines) {
      const item = byId.get(l.itemId);
      if (!(grams(l.qty) > 0)) throw problem(`Enter how much ${item?.name} came. If none came, ${l.ordered === undefined ? 'remove it' : 'leave it empty'}.`);
      if (!(cents(l.cost) > 0)) throw problem(`Enter the cost of ${item?.name}.`);
      if (!(inUnits(l, item)[1] > 0)) throw problem(`Check the carton cost of ${item.name}.`);
      if (item?.trackExpiry && !l.expiryDate) throw problem(`Enter the expiry date of ${item.name}.`);
    }
    try {
      const { data } = await api.post('/deliveries', {
        requestId: form.requestId,
        supplierId: Number(form.supplierId),
        poId: form.poId,
        invoiceNo: form.invoiceNo,
        receivedDate: form.receivedDate,
        lines: lines.map((l) => ({
          itemId: l.itemId,
          qty: gramsText(inUnits(l, byId.get(l.itemId))[0]),
          cost: centsText(inUnits(l, byId.get(l.itemId))[1]),
          total: l.cartons ? centsText(lineTotal(l)) : undefined,
          expiryDate: (byId.get(l.itemId)?.trackExpiry && l.expiryDate) || null,
        })),
      });
      writeDelivery(emptyDelivery());
      toast.success(`GRN-${data.grnNo} saved and added to stock`);
      refresh();
      navigate('/buying/deliveries', { state: { id: data.id } });
    } catch (err) {
      if (!err.response) throw problem('No answer from the server. Press Save again: it will not be saved twice.');
      throw err;
    }
  });

  const change = (update) => {
    const next = { ...form, ...update };
    writeDelivery(next);
    setForm(next);
    setError('');
  };
  const changeLine = (key, update) => change({ lines: form.lines.map((l) => (l.key === key ? { ...l, ...update } : l)) });

  const addLine = (i) => {
    const same = form.lines.find((l) => l.itemId === i.id);
    const cartons = same ? Boolean(same.cartons) : Boolean(i.cartonQty);
    const unitCost = cents(i.costPrice) || 0;
    const usual = unitCost > 0 ? centsText(cartons ? cartonCost(unitCost, i.cartonQty) : unitCost) : '';
    change({ supplierId: form.supplierId || String(i.supplierId ?? ''), lines: [...form.lines, { key: crypto.randomUUID(), itemId: i.id, qty: '', cost: same?.cost ?? usual, cartons, expiryDate: '' }] });
  };
  /** Cartons or single units: what was typed is worked out again. */
  const switchTo = (l, item, cartons) => {
    if (Boolean(l.cartons) === cartons) return;
    const size = item.cartonQty;
    const [qty, cost] = [grams(l.qty), cents(l.cost)];
    const nextQty = cartons ? qty / size : qty * size;
    changeLine(l.key, {
      cartons,
      qty: qty > 0 && nextQty % 1000 === 0 ? plainQty(nextQty, 'EACH') : '',
      cost: cost > 0 ? centsText(cartons ? cartonCost(cost, size) : Math.round(cost / size)) : '',
    });
  };

  // The same ordered item may be on two lines, one for each expiry date.
  const cameOf = (itemId) => form.lines.filter((l) => l.itemId === itemId).reduce((sum, l) => sum + inUnits(l, byId.get(itemId) ?? {})[0], 0);
  const short = form.lines.filter((l) => l.ordered !== undefined && cameOf(l.itemId) < l.ordered);
  const dear = form.lines.filter((l) => byId.has(l.itemId) && inUnits(l, byId.get(l.itemId))[1] >= cents(byId.get(l.itemId).sellPrice));
  const owed = (bills.data ?? []).filter((b) => b.supplierId === supplier?.id).reduce((sum, b) => sum + cents(b.left), 0);

  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
        className="flex h-full"
      >
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="space-y-3 border-b border-line p-4">
            <h2 className="flex items-center gap-2 text-base font-bold">
              New delivery {fromPo && <Badge tone="blue">From PO-{form.poNo}</Badge>}
            </h2>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Supplier">
                <Select value={form.supplierId} disabled={fromPo} onChange={(e) => change({ supplierId: e.target.value })}>
                  <option value="">Choose a supplier</option>
                  {suppliers.data
                    ?.filter((s) => s.isActive || s.id === supplier?.id)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </Select>
              </Field>
              <Field label="Supplier invoice no">
                <Input value={form.invoiceNo} maxLength={60} autoComplete="off" onChange={(e) => change({ invoiceNo: e.target.value })} />
              </Field>
              <Field label="Delivery date">
                <Input type="date" max={todayText()} value={form.receivedDate} onChange={(e) => change({ receivedDate: e.target.value })} />
              </Field>
            </div>
            {items.data && (
              <ItemPicker
                items={items.data.filter((i) => i.isActive)}
                onPick={addLine}
                onNew={setAdding}
              />
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {!form.lines.length && <p className="p-4 text-muted">Add what was delivered. For two expiry dates of one item, add the item twice.</p>}
            {form.lines.length > 0 && items.data && (
              <table className="w-full text-left">
                <thead className="sticky top-0 bg-sunken text-[13px] text-muted">
                  <tr>
                    <th className="px-4 py-2 font-medium">Item</th>
                    {fromPo && <th className="px-1.5 py-2 text-right font-medium">Ordered</th>}
                    <th className="px-1.5 py-2 text-right font-medium">Came</th>
                    <th className="px-1.5 py-2 text-right font-medium">Cost (Rs.)</th>
                    <th className="px-1.5 py-2 font-medium">Expiry date</th>
                    <th className="px-1.5 py-2 text-right font-medium">Total</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {form.lines.map((l) => {
                    const item = byId.get(l.itemId);
                    const [units, unitCost] = item ? inUnits(l, item) : [];
                    return (
                      <tr key={l.key} className={cn('border-b border-line', short.includes(l) && 'bg-warn-tint')}>
                        <td className="px-4 py-2">
                          <span className="font-semibold">{item?.name}</span>
                          {l.cartons && units > 0 && unitCost > 0 && (
                            <span className="block text-xs text-muted">
                              {quantity(units, item.unit)} at {amount(unitCost)}
                            </span>
                          )}
                        </td>
                        {fromPo && <td className="px-1.5 py-2 text-right whitespace-nowrap text-muted">{l.ordered !== undefined && quantity(l.ordered, item?.unit)}</td>}
                        <td className="px-1.5 py-2">
                          <span className="flex gap-1.5">
                            <NumberInput aria-label={`How much ${item?.name} came`} placeholder={item?.unit === 'KG' ? 'kg' : '0'} value={l.qty} autoFocus={!l.qty && l.ordered === undefined} onChange={(e) => changeLine(l.key, { qty: e.target.value })} className="h-9 min-w-16 px-2" />
                            {item?.cartonQty && (
                              <Select aria-label={`${item.name} counted in`} value={l.cartons ? 'cartons' : 'units'} onChange={(e) => switchTo(l, item, e.target.value === 'cartons')} className="h-9 w-32 shrink-0 px-1.5 text-[13px]">
                                <option value="cartons">
                                  {item.unit === 'KG' ? 'sacks' : 'cartons'} of {item.cartonQty}
                                </option>
                                <option value="units">{{ KG: 'kg', EACH: 'single', PACK: 'packs', BOTTLE: 'bottles' }[item.unit]}</option>
                              </Select>
                            )}
                          </span>
                        </td>
                        <td className="px-1.5 py-2">
                          <NumberInput aria-label={`Cost of ${item?.name}`} value={l.cost} onChange={(e) => changeLine(l.key, { cost: e.target.value })} className="h-9 min-w-20 px-2" />
                        </td>
                        <td className="px-1.5 py-2">
                          {item?.trackExpiry && (
                            <Input type="date" aria-label={`Expiry date of ${item.name}`} min={form.receivedDate} value={l.expiryDate} onChange={(e) => changeLine(l.key, { expiryDate: e.target.value })} className="h-9 w-34 px-2" />
                          )}
                        </td>
                        <td className="px-1.5 py-2 text-right font-semibold tabular-nums">{amount(lineTotal(l))}</td>
                        <td className="pr-2">
                          <button type="button" aria-label={`Remove ${item?.name}`} onClick={() => change({ lines: form.lines.filter((x) => x.key !== l.key) })} className="grid size-9 place-items-center rounded-md text-muted hover:bg-line hover:text-danger">
                            <X size={16} aria-hidden />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
        <aside className="flex w-[264px] shrink-0 flex-col border-l border-line">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            <h3 className="font-bold">Check before saving</h3>
            {short.map((l) => (
              <p key={l.key} className="rounded-lg bg-warn-tint p-3 text-[13px] text-warn">
                {byId.get(l.itemId)?.name}: {quantity(l.ordered - cameOf(l.itemId), byId.get(l.itemId)?.unit)} short. PO-{form.poNo} stays open.
              </p>
            ))}
            {dear.map((l) => (
              <p key={l.key} className="rounded-lg bg-warn-tint p-3 text-[13px] text-warn">
                {byId.get(l.itemId).name} costs as much as its selling price (Rs. {amount(cents(byId.get(l.itemId).sellPrice))}) or more.
              </p>
            ))}
            {supplier && (
              <div>
                <Fact label="Owed before" value={rs(owed)} />
                <Fact label="This delivery" value={rs(total)} />
                <Fact strong label="Owed after" value={rs(owed + total)} />
                {form.receivedDate && <Fact label="Pay by" value={formatDate(payBy(form.receivedDate, supplier.creditDays))} />}
              </div>
            )}
          </div>
          <footer className="space-y-2 border-t border-line p-4">
            <p className="flex items-baseline justify-between font-semibold">
              Total <span className="text-xl font-bold tabular-nums">{rs(total)}</span>
            </p>
            <FormError>{error}</FormError>
            <Button type="submit" size="lg" className="w-full" disabled={busy || !form.lines.length || !items.data}>
              Save, add to stock
            </Button>
            <Button variant="outline" className="w-full" disabled={busy} onClick={() => change(emptyDelivery())}>
              Clear
            </Button>
          </footer>
        </aside>
      </form>
      {/* Outside the form above, or saving the item would also save the delivery. */}
      {adding && (
        <ItemDialog
          start={{ ...adding, supplierId: form.supplierId }}
          onClose={() => setAdding(null)}
          onSaved={(saved) => {
            setAdding(null);
            addLine(saved);
          }}
        />
      )}
    </>
  );
}
