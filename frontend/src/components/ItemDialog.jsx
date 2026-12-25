import { useQueryClient } from '@tanstack/react-query';
import { Drumstick, ImageUp, Plus, Scissors, ShoppingBasket } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { HistoryButton } from '@/components/History';
import { ItemPhoto, shrinkPhoto } from '@/components/ItemPhoto';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, NumberInput, Segmented, Select } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { api } from '@/lib/api';
import { cents, centsText, grams, gramsText, perUnit } from '@/lib/money';
import { problem, useCategories, useForm, useItems, useSave, useSuppliers } from '@/lib/queries';
import { SupplierDialog } from '@/pages/Suppliers';

const KINDS = [
  ['GROCERY', 'Grocery', 'Packets, bottles, rice, frozen', ShoppingBasket],
  ['CHICKEN', 'Chicken from supplier', 'With skin or skinless, by kg', Drumstick],
  ['PART', 'Chicken part we cut', 'Breast, leg, wings', Scissors],
];
const isChicken = (category) => /chicken/i.test(category?.name ?? '');

/** Anything with details only groceries have is a grocery, so saving it never empties them. */
export const kindOf = (item, categories) => {
  if (item.chickenRole) return item.chickenRole === 'PART' ? 'PART' : 'CHICKEN';
  const plain = !item.barcode && !item.brand && !item.cartonQty && !item.printedPrice && !item.trackExpiry;
  return plain && item.unit === 'KG' && isChicken(categories.find((c) => c.id === item.categoryId)) ? 'CHICKEN' : 'GROCERY';
};
const money = (value) => (Number(value) ? centsText(cents(value)) : '');

function ItemForm({ item, start, items, categories, suppliers, busyRef, onSaved, onClose }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const nameInput = useRef(null);
  const showCost = user.role === 'OWNER' || user.permissions.includes('reports.view');
  const isWhole = item?.chickenRole === 'WHOLE';
  const [photo, setPhoto] = useState(null); // { file, preview }
  const [addingSupplier, setAddingSupplier] = useState(false);
  const categoryFor = (chicken) =>
    String((categories.find((c) => (chicken ? isChicken(c) : /grocer/i.test(c.name))) ?? categories.find((c) => isChicken(c) === chicken) ?? categories[0])?.id ?? '');
  const form = useForm({
    kind: item ? kindOf(item, categories) : 'GROCERY',
    name: item?.name ?? start?.name ?? '',
    code: item?.code ?? '',
    barcode: item?.barcode ?? start?.barcode ?? '',
    brand: item?.brand ?? '',
    categoryId: item ? String(item.categoryId) : categoryFor(false),
    supplierId: String(item?.supplierId ?? start?.supplierId ?? ''),
    unit: item?.unit ?? 'PACK',
    cartonQty: item?.cartonQty ? String(item.cartonQty) : '',
    printedPrice: money(item?.printedPrice),
    costPrice: money(item?.costPrice),
    sellPrice: money(item?.sellPrice),
    lowStockLevel: item ? String(Number(item.lowStockLevel)) : '',
    trackExpiry: item?.trackExpiry ?? false,
    isActive: item?.isActive ?? true,
  });
  const { values } = form;
  const grocery = values.kind === 'GROCERY';
  const [sell, cost, printed] = [cents(values.sellPrice), cents(values.costPrice || '0'), cents(values.printedPrice)];
  const abovePrinted = grocery && printed > 0 && sell > printed;
  const sameBarcode = grocery && values.barcode.trim() && items.find((i) => i.id !== item?.id && i.barcode === values.barcode.trim());
  const brands = [...new Set(items.map((i) => i.brand).filter(Boolean))].sort();

  const setKind = (kind) => {
    const chicken = kind !== 'GROCERY';
    // The category follows, unless it already fits.
    const fits = isChicken(categories.find((c) => c.id === Number(values.categoryId))) === chicken;
    form.set({ kind, ...(chicken ? { unit: 'KG' } : !item && { unit: 'PACK' }), ...(!fits && { categoryId: categoryFor(chicken) }) });
  };

  const { save, busy, error } = useSave(async () => {
    const low = grams(values.lowStockLevel || '0');
    const carton = values.cartonQty.trim();
    if (sameBarcode) throw problem(`${sameBarcode.name} already has this barcode.`);
    if (!(sell > 0)) throw problem('Enter the selling price.');
    if (cost === null || cost < 0) throw problem('Check the cost price.');
    if (low === null || low < 0) throw problem('Check the low-stock level.');
    if (grocery && carton && !/^[1-9]\d{0,3}$/.test(carton)) throw problem('Check how many come in a carton.');
    if (grocery && values.printedPrice.trim() && !(printed > 0)) throw problem('Check the printed price.');
    if (abovePrinted) throw problem('The selling price cannot be more than the price printed on the pack.');
    const body = {
      name: values.name,
      code: values.code,
      categoryId: Number(values.categoryId),
      unit: values.unit,
      sellPrice: centsText(sell),
      costPrice: showCost && values.kind !== 'PART' ? centsText(cost) : undefined,
      lowStockLevel: gramsText(values.kind === 'PART' ? 0 : low),
      isActive: values.isActive,
      chickenPart: values.kind === 'PART',
      supplierId: values.kind === 'PART' ? null : Number(values.supplierId) || null,
      barcode: grocery ? values.barcode : '',
      brand: grocery ? values.brand : '',
      cartonQty: grocery && carton ? Number(carton) : null,
      printedPrice: grocery && printed > 0 ? centsText(printed) : null,
      trackExpiry: grocery && values.trackExpiry,
    };
    busyRef.current = true;
    try {
      const saved = (item ? await api.put(`/items/${item.id}`, body) : await api.post('/items', body)).data;
      let photoSaved = true;
      if (photo) {
        // The item is already saved, so a photo problem must not look like a failed save.
        try {
          await api.put(`/items/${saved.id}/photo`, await shrinkPhoto(photo.file), { headers: { 'Content-Type': 'image/jpeg' } });
        } catch {
          photoSaved = false;
        }
      }
      if (photoSaved) toast.success(`${saved.name} saved, code ${saved.code}`);
      else toast.error('The item was saved, but the photo was not. Try the photo again.');
      await queryClient.invalidateQueries({ queryKey: ['items'] });
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      onSaved(saved);
    } finally {
      busyRef.current = false;
    }
  });

  const supplierField = (
    <Field label={grocery ? 'Main supplier' : 'Supplier'}>
      <span className="flex gap-2">
        <Select {...form.text('supplierId')} className="min-w-0 flex-1">
          <option value="">Not chosen</option>
          {suppliers
            .filter((s) => s.isActive || s.id === item?.supplierId)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
        </Select>
        <Button variant="outline" aria-label="Add a new supplier" title="Add a new supplier" className="w-11 shrink-0 px-0" onClick={() => setAddingSupplier(true)}>
          <Plus size={16} aria-hidden />
        </Button>
      </span>
    </Field>
  );

  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
        className="space-y-4"
      >
        {!isWhole && (
          <fieldset className="grid grid-cols-3 gap-2">
            <legend className="sr-only">What kind of item</legend>
            {KINDS.map(([kind, label, hint, Icon]) => (
              <label
                key={kind}
                className="flex cursor-pointer items-center gap-3 rounded-lg border border-line p-3 hover:bg-sunken has-checked:border-primary has-checked:bg-primary-tint has-focus-visible:outline-2 has-focus-visible:outline-primary"
              >
                <input type="radio" name="kind" className="sr-only" checked={values.kind === kind} onChange={() => setKind(kind)} />
                <Icon size={20} aria-hidden className="shrink-0 text-primary" />
                <span className="leading-tight">
                  <span className="block font-semibold">{label}</span>
                  <span className="text-xs text-muted">{hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}

        <div className="grid grid-cols-[168px_1fr] gap-4">
          <div className="relative self-start">
            {photo ? (
              <img src={photo.preview} alt="" className="h-40 w-full rounded-lg object-cover" />
            ) : (
              <ItemPhoto item={item ?? { name: values.name, categoryId: Number(values.categoryId), chickenRole: grocery ? null : 'PART' }} iconSize={40} className="h-40 w-full rounded-lg" />
            )}
            <label className="absolute right-2 bottom-2 flex h-9 cursor-pointer items-center gap-2 rounded-md bg-surface px-3 text-[13px] font-semibold shadow-sm hover:bg-sunken has-focus-visible:outline-2 has-focus-visible:outline-primary">
              <ImageUp size={16} aria-hidden />
              {photo || item?.photo ? 'Change' : 'Add photo'}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files[0];
                  if (file) setPhoto({ file, preview: URL.createObjectURL(file) });
                }}
              />
            </label>
          </div>
          <div className="grid grid-cols-2 content-start gap-3">
            {grocery && (
              <Field label="Barcode">
                <Input
                  {...form.text('barcode')}
                  placeholder="Scan the pack"
                  maxLength={50}
                  autoComplete="off"
                  autoFocus={!item && !start?.barcode}
                  aria-invalid={Boolean(sameBarcode)}
                  // A scanner ends with Enter, which would save a half-filled form.
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return;
                    event.preventDefault();
                    nameInput.current.focus();
                  }}
                />
                {sameBarcode && <span className="block text-xs font-medium text-danger">{sameBarcode.name} already has this barcode</span>}
              </Field>
            )}
            <Field label="Product code">
              <Input {...form.text('code')} placeholder="Given by itself" maxLength={10} autoComplete="off" />
            </Field>
            {!grocery && (
              <Field label="Category">
                <CategorySelect form={form} categories={categories} />
              </Field>
            )}
            <Field label="Item name" className="col-span-2">
              <Input
                {...form.text('name')}
                ref={nameInput}
                placeholder={{ GROCERY: 'With the size, like Milk powder 400g', CHICKEN: 'Like Whole chicken', PART: 'Like Chicken breast' }[values.kind]}
                maxLength={120}
                autoComplete="off"
                autoFocus={!item && Boolean(start?.barcode)}
                required
              />
            </Field>
          </div>
        </div>

        {grocery && (
          <div className="grid grid-cols-3 gap-3">
            <Field label="Brand">
              <Input {...form.text('brand')} list="brands" placeholder="Choose or type a new one" maxLength={60} autoComplete="off" />
              <datalist id="brands">
                {brands.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
            </Field>
            <Field label="Category">
              <CategorySelect form={form} categories={categories} />
            </Field>
            {supplierField}
            <div className="col-span-2 space-y-1.5">
              <span className="block text-[13px] font-medium">Sold by</span>
              <Segmented
                label="Sold by"
                value={values.unit}
                onChange={(unit) => form.set({ unit })}
                options={[
                  ['PACK', 'Pack'],
                  ['EACH', 'Each'],
                  ['BOTTLE', 'Bottle'],
                  ['KG', 'Kg'],
                ]}
              />
            </div>
            <Field label={values.unit === 'KG' ? 'Kg in one sack' : 'How many in a carton'}>
              <NumberInput {...form.text('cartonQty')} inputMode="numeric" placeholder="If bought that way" />
            </Field>
          </div>
        )}
        {values.kind === 'CHICKEN' && (
          <div className="grid grid-cols-2 items-end gap-3">
            {supplierField}
            <p className="pb-1 text-[13px] text-muted">
              {isWhole ? 'Parts are cut from this chicken. It is chosen in Settings.' : 'Has its own stock. The chicken you cut parts from is chosen in Settings.'}
            </p>
          </div>
        )}
        {values.kind === 'PART' && (
          <p className="rounded-md bg-sunken p-3 text-[13px]">
            Cut from the main chicken. Every sale takes its weight off the main chicken stock, so it needs no stock, cost or supplier.
          </p>
        )}

        <div className="grid grid-cols-4 gap-3">
          {showCost && values.kind !== 'PART' && (
            <Field label={`Cost (Rs. ${perUnit(values.unit)})`}>
              <NumberInput {...form.text('costPrice')} placeholder="0.00" />
            </Field>
          )}
          {grocery && (
            <Field label="Price printed on pack">
              <NumberInput {...form.text('printedPrice')} placeholder="None" />
            </Field>
          )}
          <Field label={`Selling price (Rs. ${perUnit(values.unit)})`}>
            <NumberInput {...form.text('sellPrice')} placeholder="0.00" aria-invalid={abovePrinted} required />
            {abovePrinted ? (
              <span className="block text-xs font-medium text-danger">More than the printed price</span>
            ) : (
              showCost && values.kind !== 'PART' && sell > 0 && sell < cost && <span className="block text-xs font-medium text-danger">Below the cost price</span>
            )}
          </Field>
          {values.kind !== 'PART' && (
            <Field label="Warn when stock is">
              <NumberInput {...form.text('lowStockLevel')} placeholder="No warning" />
            </Field>
          )}
        </div>
        <div className="flex flex-wrap gap-x-8 gap-y-3">
          {grocery && <Checkbox {...form.tick('trackExpiry')} label="Track expiry dates" hint="Asks for a date on each purchase" />}
          {item && !isWhole && <Checkbox {...form.tick('isActive')} label="Sold in the shop" hint="Untick to hide it from billing" />}
        </div>

        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <Button variant="outline" size="lg" className="w-28" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <HistoryButton record="item" id={item?.id} name={item?.name} />
          <Button type="submit" size="lg" className="flex-1" disabled={busy}>
            Save item
          </Button>
        </div>
      </form>
      {addingSupplier && (
        <SupplierDialog
          onClose={() => setAddingSupplier(false)}
          onSaved={async (saved) => {
            await queryClient.invalidateQueries({ queryKey: ['suppliers'] });
            form.set({ supplierId: String(saved.id) });
            setAddingSupplier(false);
          }}
        />
      )}
    </>
  );
}

const CategorySelect = ({ form, categories }) => (
  <Select {...form.text('categoryId')} required>
    {categories.map((c) => (
      <option key={c.id} value={c.id}>
        {c.name}
      </option>
    ))}
  </Select>
);

/** Adds an item, or edits `item`. `start` fills a new one: { name, barcode, supplierId }. */
export function ItemDialog({ item, start, onSaved, onClose }) {
  const items = useItems();
  const categories = useCategories();
  const suppliers = useSuppliers();
  const busy = useRef(false);
  const ready = items.data && categories.data && suppliers.data;
  return (
    <Modal
      title={item ? 'Edit item' : 'New item'}
      description={item ? item.name : 'What are you adding?'}
      onClose={() => !busy.current && onClose()}
      className="w-[760px]"
    >
      {ready && (
        <ItemForm item={item} start={start} items={items.data} categories={categories.data} suppliers={suppliers.data} busyRef={busy} onSaved={onSaved} onClose={onClose} />
      )}
    </Modal>
  );
}
