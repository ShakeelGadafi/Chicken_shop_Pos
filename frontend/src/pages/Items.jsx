import { useQueryClient } from '@tanstack/react-query';
import { ImageUp, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { ItemPhoto, shrinkPhoto } from '@/components/ItemPhoto';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Checkbox, Chips, Field, NumberInput, SearchBox, Segmented, Select } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Badge, Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { amount, cents, centsText, grams, gramsText, quantity } from '@/lib/money';
import { problem, useCategories, useForm, useItems, useSave } from '@/lib/queries';
import { cn } from '@/lib/utils';

const SOLD_BY = { KG: 'By kg', EACH: 'By each', PACK: 'By pack', BOTTLE: 'By bottle' };

function ItemForm({ item, categories, onSaved, onClose }) {
  const { user } = useAuth();
  const showCost = user.role === 'OWNER' || user.permissions.includes('reports.view');
  const isWhole = item?.chickenRole === 'WHOLE';
  const [photo, setPhoto] = useState(null); // { file, preview }
  const form = useForm({
    name: item?.name ?? '',
    categoryId: String(item?.categoryId ?? categories[0]?.id ?? ''),
    unit: item?.unit ?? 'KG',
    sellPrice: item ? centsText(cents(item.sellPrice)) : '',
    costPrice: item?.costPrice ? centsText(cents(item.costPrice)) : '',
    barcode: item?.barcode ?? '',
    lowStockLevel: item ? String(Number(item.lowStockLevel)) : '0',
    chickenPart: item?.chickenRole === 'PART',
    trackExpiry: item?.trackExpiry ?? false,
    isActive: item?.isActive ?? true,
  });
  const { values } = form;

  const { save, busy, error } = useSave(async () => {
    const [sell, cost, low] = [cents(values.sellPrice), cents(values.costPrice || '0'), grams(values.lowStockLevel || '0')];
    if (!sell || sell < 0) throw problem('Enter the selling price.');
    if (cost === null || cost < 0) throw problem('Check the cost price.');
    if (low === null || low < 0) throw problem('Check the low-stock level.');
    const body = {
      ...values,
      categoryId: Number(values.categoryId),
      sellPrice: centsText(sell),
      costPrice: showCost ? centsText(cost) : undefined,
      lowStockLevel: gramsText(low),
      chickenPart: values.chickenPart && values.unit === 'KG',
    };
    const saved = (item ? await api.put(`/items/${item.id}`, body) : await api.post('/items', body)).data;
    let photoProblem = '';
    if (photo) {
      // The item is already saved, so a photo problem must not look like a failed save.
      try {
        await api.put(`/items/${saved.id}/photo`, await shrinkPhoto(photo.file), { headers: { 'Content-Type': 'image/jpeg' } });
      } catch {
        photoProblem = 'The item was saved, but the photo was not. Try the photo again.';
      }
    }
    if (photoProblem) toast.error(photoProblem);
    else toast.success(`${saved.name} saved`);
    onSaved(saved.id);
  });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      className="flex h-full flex-col"
    >
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">{item ? 'Edit item' : 'New item'}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="grid size-8 place-items-center rounded-md hover:bg-sunken">
            <X size={16} aria-hidden />
          </button>
        </div>
        <div className="relative">
          {photo ? (
            <img src={photo.preview} alt="" className="h-36 w-full rounded-lg object-cover" />
          ) : (
            <ItemPhoto item={item ?? {}} iconSize={40} className="h-36 w-full rounded-lg" />
          )}
          <label className="absolute right-2 bottom-2 flex h-9 cursor-pointer items-center gap-2 rounded-md bg-surface px-3 text-[13px] font-semibold shadow-sm hover:bg-sunken has-focus-visible:outline-2 has-focus-visible:outline-primary">
            <ImageUp size={16} aria-hidden />
            {photo || item?.photo ? 'Change photo' : 'Add photo'}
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
        <Field label="Item name">
          <Input {...form.text('name')} maxLength={120} required />
        </Field>
        <Field label="Category">
          <Select {...form.text('categoryId')} required>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Segmented
          label="Sold by"
          value={values.unit}
          onChange={(unit) => form.set({ unit })}
          options={[
            ['KG', 'Kg'],
            ['EACH', 'Each'],
            ['PACK', 'Pack'],
            ['BOTTLE', 'Bottle'],
          ]}
        />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Selling price">
            <NumberInput {...form.text('sellPrice')} required />
          </Field>
          {showCost && (
            <Field label="Cost price">
              <NumberInput {...form.text('costPrice')} />
            </Field>
          )}
          <Field label="Barcode">
            <Input
              {...form.text('barcode')}
              maxLength={50}
              autoComplete="off"
              // A scanner ends with Enter, which would save a half-filled form.
              onKeyDown={(event) => event.key === 'Enter' && event.preventDefault()}
            />
          </Field>
          <Field label="Low-stock level">
            <NumberInput {...form.text('lowStockLevel')} />
          </Field>
        </div>
        {isWhole ? (
          <p className="rounded-md bg-sunken p-3 text-[13px]">This is the whole chicken item. It is chosen in Settings.</p>
        ) : (
          values.unit === 'KG' && (
            <Checkbox
              {...form.tick('chickenPart')}
              label="Chicken part (cut from whole chicken)"
              hint="Can go below zero in the day. Weighed at day end."
            />
          )
        )}
        <Checkbox {...form.tick('trackExpiry')} label="Track expiry dates" hint="Asks for a date on each delivery" />
        {!isWhole && <Checkbox {...form.tick('isActive')} label="Sold in the shop" hint="Untick to hide it from billing" />}
      </div>
      <footer className="border-t border-line p-4">
        <FormError>{error}</FormError>
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          Save item
        </Button>
      </footer>
    </form>
  );
}

export function Items() {
  const queryClient = useQueryClient();
  const items = useItems();
  const categories = useCategories();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [openId, setOpenId] = useState(null); // an item id, 'new' or null

  const all = items.data ?? [];
  const names = new Map(categories.data?.map((c) => [c.id, c.name]));
  const text = query.trim().toLowerCase();
  const shown = all.filter(
    (i) => (category === 'all' || i.categoryId === category) && (i.name.toLowerCase().includes(text) || i.barcode?.includes(text)),
  );
  const open = all.find((i) => i.id === openId);
  const showCost = all.some((i) => i.costPrice !== undefined);

  return (
    <div className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
          <SearchBox label="Search name or barcode" value={query} onChange={(e) => setQuery(e.target.value)} className="w-64" />
          <Chips
            value={category}
            onChange={setCategory}
            options={[
              ['all', 'All', all.length],
              ...(categories.data ?? []).map((c) => [c.id, c.name, all.filter((i) => i.categoryId === c.id).length]),
            ]}
          />
          <Button className="ml-auto" onClick={() => setOpenId('new')} disabled={!categories.data?.length}>
            <Plus size={16} aria-hidden />
            New item
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <ListState query={items} isEmpty={!shown.length} empty={text ? 'No item matches.' : 'No items here yet. Press New item to add one.'}>
            <Table
              columns={[
                { label: 'Item' },
                { label: 'Category' },
                { label: 'Sold by' },
                { label: 'Price', right: true },
                ...(showCost ? [{ label: 'Cost', right: true }] : []),
                { label: 'In stock', right: true },
                { label: 'Tracks' },
              ]}
            >
              {shown.map((i) => {
                const stock = grams(i.stockQty);
                const low = grams(i.lowStockLevel);
                return (
                  <Row key={i.id} selected={i.id === openId} onOpen={() => setOpenId(i.id)}>
                    <Cell>
                      <span className="flex items-center gap-3">
                        <ItemPhoto item={i} className="size-9 shrink-0 rounded-md" />
                        <span>
                          <button type="button" className={cn('text-left font-semibold', !i.isActive && 'text-muted')}>
                            {i.name}
                          </button>
                          {i.barcode && <span className="block text-xs text-muted">{i.barcode}</span>}
                        </span>
                      </span>
                    </Cell>
                    <Cell>{names.get(i.categoryId)}</Cell>
                    <Cell>{SOLD_BY[i.unit]}</Cell>
                    <Cell right className="font-semibold">
                      {amount(cents(i.sellPrice))}
                    </Cell>
                    {showCost && <Cell right>{amount(cents(i.costPrice))}</Cell>}
                    <Cell right className={cn(stock < 0 ? 'text-danger' : low > 0 && stock <= low && 'text-warn')}>
                      {quantity(stock, i.unit)}
                    </Cell>
                    <Cell>
                      <span className="flex gap-1.5">
                        {!i.isActive && <Badge tone="red">Not sold</Badge>}
                        {i.chickenRole === 'WHOLE' && <Badge>Whole chicken</Badge>}
                        {i.chickenRole === 'PART' && <Badge>Chicken part</Badge>}
                        {i.trackExpiry && <Badge tone="blue">Expiry</Badge>}
                      </span>
                    </Cell>
                  </Row>
                );
              })}
            </Table>
          </ListState>
        </div>
      </section>
      {(open || openId === 'new') && (
        <aside className="w-[360px] shrink-0 border-l border-line">
          <ItemForm
            key={openId}
            item={open}
            categories={categories.data ?? []}
            onClose={() => setOpenId(null)}
            onSaved={async () => {
              await queryClient.invalidateQueries({ queryKey: ['items'] });
              queryClient.invalidateQueries({ queryKey: ['categories'] });
              setOpenId(null);
            }}
          />
        </aside>
      )}
    </div>
  );
}
