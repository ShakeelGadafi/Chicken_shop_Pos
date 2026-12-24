import { Plus } from 'lucide-react';
import { useState } from 'react';
import { ItemDialog } from '@/components/ItemDialog';
import { ItemPhoto } from '@/components/ItemPhoto';
import { Button } from '@/components/ui/button';
import { Chips, SearchBox } from '@/components/ui/form';
import { Badge, Cell, ListState, Row, Table } from '@/components/ui/table';
import { matches } from '@/lib/items';
import { amount, cents, grams, quantity } from '@/lib/money';
import { useCategories, useItems, useSuppliers } from '@/lib/queries';
import { cn } from '@/lib/utils';

const SOLD_BY = { KG: 'By kg', EACH: 'By each', PACK: 'By pack', BOTTLE: 'By bottle' };

export function Items() {
  const items = useItems();
  const categories = useCategories();
  const suppliers = useSuppliers();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [openId, setOpenId] = useState(null); // an item id, 'new' or null

  const all = items.data ?? [];
  const names = new Map(categories.data?.map((c) => [c.id, c.name]));
  const supplierNames = new Map(suppliers.data?.map((s) => [s.id, s.name]));
  const text = query.trim().toLowerCase();
  const shown = all.filter(
    (i) => (category === 'all' || i.categoryId === category) && (matches(i, text) || i.barcode?.includes(text)),
  );
  const open = all.find((i) => i.id === openId);
  const showCost = all.some((i) => i.costPrice !== undefined);

  return (
    <div className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
          <SearchBox label="Name, brand, code or barcode" value={query} onChange={(e) => setQuery(e.target.value)} className="w-72" />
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
                { label: 'Code' },
                { label: 'Item' },
                { label: 'Category' },
                { label: 'Supplier' },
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
                    <Cell className="text-muted tabular-nums">{i.code}</Cell>
                    <Cell>
                      <span className="flex items-center gap-3">
                        <ItemPhoto item={i} className="size-9 shrink-0 rounded-md" />
                        <span>
                          <button type="button" className={cn('text-left font-semibold', !i.isActive && 'text-muted')}>
                            {i.name}
                          </button>
                          {(i.brand || i.barcode) && <span className="block text-xs text-muted">{[i.brand, i.barcode].filter(Boolean).join(', ')}</span>}
                        </span>
                      </span>
                    </Cell>
                    <Cell>{names.get(i.categoryId)}</Cell>
                    <Cell>{supplierNames.get(i.supplierId)}</Cell>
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
      {(open || openId === 'new') && <ItemDialog key={openId} item={open} onClose={() => setOpenId(null)} onSaved={() => setOpenId(null)} />}
    </div>
  );
}
