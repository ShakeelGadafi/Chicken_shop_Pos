import { useQueryClient } from '@tanstack/react-query';
import { Camera, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { sendBillPhoto, TakePhoto } from '@/components/BillPhoto';
import { ItemDialog, kindOf } from '@/components/ItemDialog';
import { ItemPhoto } from '@/components/ItemPhoto';
import { ItemPicker } from '@/components/ItemPicker';
import { ChequeDetails } from '@/components/ChequeFields';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Field, Form, NumberInput, Segmented, Select } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/table';
import { api } from '@/lib/api';
import { cartonCost, emptyDelivery, inUnits, plainQty, readDelivery, todayText, writeDelivery } from '@/lib/buying';
import { amount, cents, centsText, grams, gramsText, lineCents, quantity, rs } from '@/lib/money';
import { problem, useBuyingRefresh, useCategories, useCheck, useItems, useSave, useSupplierBills, useSuppliers } from '@/lib/queries';
import { purchaseForm } from '@/lib/schemas';
import { cn, formatDate } from '@/lib/utils';
import { SupplierDialog } from '@/pages/Suppliers';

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
  const queryClient = useQueryClient();
  const items = useItems();
  const categories = useCategories();
  const suppliers = useSuppliers();
  const bills = useSupplierBills();
  const refresh = useBuyingRefresh();
  const [form, setForm] = useState(readDelivery);
  const [adding, setAdding] = useState(null); // what is known of an item that is not in the shop yet
  const [open, setOpen] = useState(null); // 'supplier' or 'photo'

  const byId = new Map(items.data?.map((i) => [i.id, i]));
  const supplier = suppliers.data?.find((s) => s.id === Number(form.supplierId));
  const fromPo = form.poId !== null;
  const buyable = (items.data ?? []).filter((i) => i.isActive && i.chickenRole !== 'PART');
  const isChicken = (item) => kindOf(item, categories.data ?? []) === 'CHICKEN';
  // Chicken is not paid by cheque, so choosing Cheque and then adding chicken goes back to Later.
  const hasChicken = form.lines.some((l) => (l.qty.trim() || l.ordered === undefined) && byId.has(l.itemId) && isChicken(byId.get(l.itemId)));
  const payNow = hasChicken && form.payNow === 'CHEQUE' ? '' : (form.payNow ?? '');
  /** A heading gets its star only when a box under it must be filled in. */
  const star = (test) => form.lines.some((l) => byId.has(l.itemId) && test(byId.get(l.itemId), l)) && 'star';
  const sellOf = (l) => l.sellPrice ?? byId.get(l.itemId)?.sellPrice;
  const lineTotal = (l) => lineCents(cents(l.cost) ?? 0, grams(l.qty) ?? 0);
  const total = form.lines.reduce((sum, l) => sum + lineTotal(l), 0);
  const days = form.creditDays ?? String(supplier?.creditDays ?? '');
  const daysOk = /^\d{1,3}$/.test(days.trim()) && Number(days) <= 365;

  // A purchase kept in the tab from before our cheques were asked for does not have them.
  const { chequeNo = '', chequeBank = '', chequeDate = '' } = form;
  const { check, errors, forget } = useCheck(purchaseForm, {
    ...form,
    payNow,
    creditDays: days,
    chequeNo,
    chequeBank,
    chequeDate,
    lines: form.lines.map((l) => {
      const { name, unit, cartonQty, trackExpiry } = byId.get(l.itemId) ?? {};
      return { ...l, name, unit, cartonQty, trackExpiry };
    }),
  });
  const { save, busy, error, setError } = useSave(async () => {
    check();
    const lines = form.lines.filter((l) => l.qty.trim()); // an ordered item left empty did not come
    try {
      const { data } = await api.post('/deliveries', {
        requestId: form.requestId,
        supplierId: Number(form.supplierId),
        poId: form.poId,
        invoiceNo: form.invoiceNo,
        receivedDate: form.receivedDate,
        payNow: payNow || null,
        cheque: payNow === 'CHEQUE' ? { chequeNo, chequeBank, chequeDate } : null,
        creditDays: payNow ? undefined : Number(days),
        lines: lines.map((l) => ({
          itemId: l.itemId,
          qty: gramsText(inUnits(l, byId.get(l.itemId))[0]),
          cost: centsText(inUnits(l, byId.get(l.itemId))[1]),
          total: l.cartons ? centsText(lineTotal(l)) : undefined,
          sellPrice: l.sellPrice === undefined ? undefined : centsText(cents(l.sellPrice)),
          expiryDate: (byId.get(l.itemId)?.trackExpiry && l.expiryDate) || null,
          batchNo: byId.has(l.itemId) && !isChicken(byId.get(l.itemId)) ? l.batchNo : undefined,
        })),
      });
      writeDelivery(emptyDelivery());
      toast.success(`Purchase ${data.grnNo} saved and added to stock`);
      // The goods are in by now, so a photo that fails must not look like a failed delivery.
      if (form.photo) {
        await sendBillPhoto(data.id, form.photo).catch(() => toast.error('The purchase is saved, but the bill photo is not. Add the photo again.', { duration: 15_000 }));
      }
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
  /** Another supplier gives other days to pay. */
  const chooseSupplier = (supplierId) => change({ supplierId, creditDays: undefined });
  const changePrice = (itemId, sellPrice) => change({ lines: form.lines.map((l) => (l.itemId === itemId ? { ...l, sellPrice } : l)) });
  const changeLine = (key, update) => change({ lines: form.lines.map((l) => (l.key === key ? { ...l, ...update } : l)) });

  const addLine = (i) => {
    const same = form.lines.find((l) => l.itemId === i.id);
    const cartons = same ? Boolean(same.cartons) : Boolean(i.cartonQty);
    const unitCost = cents(i.costPrice) || 0;
    const usual = unitCost > 0 ? centsText(cartons ? cartonCost(unitCost, i.cartonQty) : unitCost) : '';
    change({ supplierId: form.supplierId || String(i.supplierId ?? ''), lines: [...form.lines, { key: crypto.randomUUID(), itemId: i.id, qty: '', cost: same?.cost ?? usual, cartons, expiryDate: '', sellPrice: same?.sellPrice }] });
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
  const dear = form.lines.filter((l) => byId.has(l.itemId) && inUnits(l, byId.get(l.itemId))[1] >= cents(sellOf(l)));
  const owed = (bills.data ?? []).filter((b) => b.supplierId === supplier?.id).reduce((sum, b) => sum + cents(b.left), 0);

  return (
    <>
      <Form onSave={save} setError={setError} className="flex h-full">
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="space-y-3 border-b border-line p-4">
            {fromPo && <Badge tone="blue">From Order {form.poNo}</Badge>}
            <div className="grid grid-cols-[1.7fr_1fr_1fr] gap-3">
              <div className="flex items-start gap-2">
                <Field label="Supplier" className="min-w-0 flex-1" error={errors.supplierId}>
                  <Select value={form.supplierId} disabled={fromPo} required onChange={(e) => chooseSupplier(e.target.value)}>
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
                {!fromPo && (
                  <Button variant="outline" aria-label="Add a new supplier" title="Add a new supplier" className="mt-6.5 shrink-0 px-3" onClick={() => setOpen('supplier')}>
                    <Plus size={16} aria-hidden /> New
                  </Button>
                )}
              </div>
              <Field label="Bill number">
                <Input value={form.invoiceNo} maxLength={60} autoComplete="off" onChange={(e) => change({ invoiceNo: e.target.value })} />
              </Field>
              <Field label="Date" error={errors.receivedDate}>
                <Input type="date" required max={todayText()} value={form.receivedDate} onChange={(e) => change({ receivedDate: e.target.value })} />
              </Field>
            </div>
            <div className="flex flex-wrap gap-2">
              {buyable.filter(isChicken).map((i) => (
                <button key={i.id} type="button" onClick={() => addLine(i)} className="flex h-14 items-center gap-3 rounded-lg border border-line pr-4 pl-2 font-semibold hover:border-primary hover:bg-primary-tint">
                  <ItemPhoto item={i} className="size-10 rounded" iconSize={22} />
                  {i.name}
                </button>
              ))}
            </div>
            {items.data && <ItemPicker items={buyable} onPick={addLine} onNew={setAdding} />}
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {!form.lines.length && <p className="p-4 text-muted">Press the chicken that came, or find another item above. For two expiry dates or batches of one item, add the item twice.</p>}
            {form.lines.length > 0 && items.data && (
              <table className="w-full text-left">
                <thead className="sticky top-0 bg-sunken text-[13px] text-muted">
                  <tr>
                    <th className="px-4 py-2 font-medium">Item</th>
                    {fromPo && <th className="px-1.5 py-2 text-right font-medium">Ordered</th>}
                    <th className={cn('px-1.5 py-2 text-right font-medium', star((item, l) => l.ordered === undefined))}>Came</th>
                    <th className="star px-1.5 py-2 text-right font-medium">Cost (Rs.)</th>
                    <th className={cn('px-1.5 py-2 text-right font-medium', star((item) => !isChicken(item)))}>Sell at (Rs.)</th>
                    <th className={cn('px-1.5 py-2 font-medium', star((item) => item.trackExpiry))}>Expiry date</th>
                    <th className="px-1.5 py-2 font-medium">Batch no</th>
                    <th className="px-1.5 py-2 text-right font-medium">Total</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {form.lines.map((l, i) => {
                    const item = byId.get(l.itemId);
                    const wrong = (box) => Boolean(errors[`lines.${i}.${box}`]);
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
                            <NumberInput aria-label={`How much ${item?.name} came`} aria-invalid={wrong('qty')} required={l.ordered === undefined} placeholder={item?.unit === 'KG' ? 'kg' : '0'} value={l.qty} autoFocus={!l.qty && l.ordered === undefined} onChange={(e) => changeLine(l.key, { qty: e.target.value })} className="h-9 min-w-16 px-2" />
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
                          <NumberInput aria-label={`Cost of ${item?.name}`} aria-invalid={wrong('cost')} required value={l.cost} onChange={(e) => changeLine(l.key, { cost: e.target.value })} className="h-9 min-w-20 px-2" />
                        </td>
                        <td className="px-1.5 py-2">
                          {/* Chicken has its price on the daily prices page. */}
                          {item && !isChicken(item) && (
                            <NumberInput aria-label={`Selling price of ${item.name}`} aria-invalid={wrong('sellPrice')} required value={sellOf(l)} onChange={(e) => changePrice(l.itemId, e.target.value)} className="h-9 min-w-20 px-2" />
                          )}
                        </td>
                        <td className="px-1.5 py-2">
                          {item?.trackExpiry && (
                            <Input type="date" aria-label={`Expiry date of ${item.name}`} aria-invalid={wrong('expiryDate')} required min={form.receivedDate} value={l.expiryDate} onChange={(e) => changeLine(l.key, { expiryDate: e.target.value })} className="h-9 w-34 px-2" />
                          )}
                        </td>
                        <td className="px-1.5 py-2">
                          {item && !isChicken(item) && <Input aria-label={`Batch number of ${item.name}`} maxLength={40} autoComplete="off" value={l.batchNo ?? ''} onChange={(e) => changeLine(l.key, { batchNo: e.target.value })} className="h-9 min-w-20 px-2" />}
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
        <aside className="flex w-[300px] shrink-0 flex-col border-l border-line">
          <div className="min-h-0 flex-1 divide-y divide-line overflow-y-auto px-4 *:py-4">
            {short.length + dear.length > 0 && (
              <div className="space-y-2">
                {short.map((l) => (
                  <p key={l.key} className="rounded-lg bg-warn-tint p-3 text-[13px] text-warn">
                    {byId.get(l.itemId)?.name}: {quantity(l.ordered - cameOf(l.itemId), byId.get(l.itemId)?.unit)} short. Order {form.poNo} stays open.
                  </p>
                ))}
                {dear.map((l) => (
                  <p key={l.key} className="rounded-lg bg-warn-tint p-3 text-[13px] text-warn">
                    {byId.get(l.itemId).name} costs as much as its selling price (Rs. {amount(cents(sellOf(l)))}) or more.
                  </p>
                ))}
              </div>
            )}
            <div className="flex items-center gap-3">
              {form.photo ? <img src={form.photo} alt="The supplier's bill" className="size-12 shrink-0 rounded-md border border-line object-cover" /> : <Camera size={18} aria-hidden className="shrink-0 text-muted" />}
              <h3 className="flex-1 font-semibold">Photo of the bill</h3>
              <Button variant="outline" size="sm" aria-label={form.photo ? 'Change the photo of the bill' : 'Add a photo of the bill'} onClick={() => setOpen('photo')}>
                {form.photo ? 'Change' : 'Add'}
              </Button>
            </div>
            <div className="space-y-2">
              <h3 className="font-semibold">Pay the supplier</h3>
              <Segmented
                label="How the supplier is paid"
                value={payNow}
                onChange={(payNow) => change({ payNow })}
                options={[
                  ['', 'Later'],
                  ['CASH', 'Cash'],
                  ['BANK', 'Bank'],
                  ...(hasChicken ? [] : [['CHEQUE', 'Cheque']]),
                ]}
              />
              {hasChicken && form.payNow === 'CHEQUE' && <p className="text-xs text-muted">Chicken is not paid by cheque.</p>}
              {payNow === 'CHEQUE' && <ChequeDetails text={(name) => ({ value: form[name] ?? '', onChange: (e) => change({ [name]: e.target.value }) })} errors={errors} className="grid grid-cols-2 gap-2 *:last:col-span-2" />}
              {!payNow && supplier && (
                <>
                  <Field label="Pay within (days)" error={errors.creditDays} className="grid grid-cols-[1fr_5rem] items-center gap-y-1 space-y-0 *:nth-3:col-span-2">
                    <NumberInput inputMode="numeric" maxLength={3} required value={days} onChange={(e) => change({ creditDays: e.target.value })} className="h-10" />
                  </Field>
                  {form.receivedDate && daysOk && <Fact label="Pay by" value={formatDate(payBy(form.receivedDate, Number(days)))} />}
                </>
              )}
              {payNow === 'CASH' && <p className="text-[13px] text-muted">Take {rs(total)} from the drawer.</p>}
            </div>
            {supplier && (
              <div>
                <h3 className="mb-1 font-semibold wrap-break-word">You owe {supplier.name}</h3>
                <Fact label="Now" value={rs(owed)} />
                <Fact strong label="After saving" value={rs(owed + (payNow ? 0 : total))} />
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
            <button
              type="button"
              className="mx-auto block h-9 rounded-md px-4 text-[13px] font-semibold text-muted enabled:hover:bg-sunken enabled:hover:text-danger disabled:opacity-50"
              disabled={busy}
              onClick={() => {
                change(emptyDelivery());
                forget();
                toast('Purchase cleared', { duration: 10_000, action: { label: 'Undo', onClick: () => change(form) } });
              }}
            >
              Clear
            </button>
          </footer>
        </aside>
      </Form>
      {/* Outside the form above, or saving the item would also save the delivery. */}
      {open === 'supplier' && (
        <SupplierDialog
          onClose={() => setOpen(null)}
          onSaved={async (saved) => {
            await queryClient.invalidateQueries({ queryKey: ['suppliers'] });
            chooseSupplier(String(saved.id));
            setOpen(null);
          }}
        />
      )}
      {open === 'photo' && (
        <TakePhoto
          onClose={() => setOpen(null)}
          onPhoto={(photo) => {
            change({ photo });
            setOpen(null);
          }}
        />
      )}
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
