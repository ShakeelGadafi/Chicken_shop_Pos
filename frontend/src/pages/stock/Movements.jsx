import { useState } from 'react';
import { SearchBox } from '@/components/ui/form';
import { Cell, ListState, Row, Table } from '@/components/ui/table';
import { grams, quantity } from '@/lib/money';
import { useItems, useMovements } from '@/lib/queries';
import { movementText } from '@/lib/stock';
import { cn, formatDate, formatTime } from '@/lib/utils';

export function Movements() {
  const movements = useMovements();
  const items = useItems();
  const [query, setQuery] = useState('');
  const byId = new Map(items.data?.map((i) => [i.id, i]));
  const text = query.trim().toLowerCase();
  const shown = (movements.data ?? []).filter((m) => `${byId.get(m.itemId)?.name} ${movementText(m)} ${m.user}`.toLowerCase().includes(text));

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-line p-3">
        <SearchBox label="Item, bill no, reason or person" value={query} onChange={(e) => setQuery(e.target.value)} className="w-80" />
        <p className="ml-auto text-[13px] text-muted">Latest 1,000 changes. Open an item on the On hand tab for its own history.</p>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <ListState query={movements} isEmpty={!shown.length || !items.data} empty={text ? 'Nothing matches.' : 'No stock has moved yet.'}>
          <Table columns={[{ label: 'When' }, { label: 'Item' }, { label: 'What' }, { label: 'Quantity', right: true }, { label: 'Expiry' }, { label: 'By' }]}>
            {shown.map((m) => (
              <Row key={m.id}>
                <Cell className="whitespace-nowrap">
                  {formatDate(m.at)}, {formatTime(m.at)}
                </Cell>
                <Cell className="font-semibold">{byId.get(m.itemId)?.name}</Cell>
                <Cell>{movementText(m)}</Cell>
                <Cell right className={cn('font-semibold whitespace-nowrap', grams(m.qty) > 0 && 'text-good')}>
                  {grams(m.qty) > 0 && '+'}
                  {quantity(grams(m.qty), byId.get(m.itemId)?.unit)}
                </Cell>
                <Cell className="whitespace-nowrap">{m.expiryDate && formatDate(m.expiryDate)}</Cell>
                <Cell>{m.user}</Cell>
              </Row>
            ))}
          </Table>
        </ListState>
      </div>
    </div>
  );
}
