import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Chips } from '@/components/ui/form';
import { Badge, Cell, ListState, Row, Table } from '@/components/ui/table';
import { WastageDialog } from '@/components/WastageDialog';
import { amount, cents, grams, quantity, rs } from '@/lib/money';
import { useItems, useWastage } from '@/lib/queries';
import { WASTAGE_REASONS } from '@/lib/stock';
import { formatDate, formatTime } from '@/lib/utils';

const TONES = { Spoiled: 'red', Expired: 'amber', Damaged: 'blue' };

export function Wastage() {
  const wastage = useWastage();
  const items = useItems();
  const [filter, setFilter] = useState('all');
  const [adding, setAdding] = useState(false);

  const all = wastage.data ?? [];
  const byId = new Map(items.data?.map((i) => [i.id, i]));
  const reasons = [...new Set([...WASTAGE_REASONS, ...all.map((w) => w.reason)])]; // cutting loss joins once there is some
  const shown = all.filter((w) => filter === 'all' || w.reason === filter);
  const showCost = all.some((w) => w.cost !== undefined);

  return (
    <div className="flex h-full flex-col">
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
        <Button onClick={() => setAdding(true)}>
          <Plus size={16} aria-hidden />
          Record wastage
        </Button>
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
      {adding && <WastageDialog onClose={() => setAdding(false)} />}
    </div>
  );
}
