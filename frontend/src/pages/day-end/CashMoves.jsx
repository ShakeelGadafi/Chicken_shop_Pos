import { Plus } from 'lucide-react';
import { useState } from 'react';
import { CashMoveDialog } from '@/components/CashMoveDialog';
import { Button } from '@/components/ui/button';
import { Cell, ListState, Row, Table } from '@/components/ui/table';
import { amount, cents } from '@/lib/money';
import { useCashMoves } from '@/lib/queries';
import { cn, formatTime } from '@/lib/utils';

export function CashMoves() {
  const moves = useCashMoves();
  const [adding, setAdding] = useState(false);
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-line p-3">
        <p className="text-[13px] text-muted">Today, apart from sales and payments</p>
        <Button className="ml-auto" onClick={() => setAdding(true)}>
          <Plus size={16} aria-hidden />
          Cash in or out
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <ListState query={moves} empty="No cash was put in or taken out today.">
          <Table columns={[{ label: 'When' }, { label: 'What for' }, { label: 'By' }, { label: 'In', right: true }, { label: 'Out', right: true }]}>
            {moves.data?.map((m) => (
              <Row key={m.id}>
                <Cell className="whitespace-nowrap">{formatTime(m.at)}</Cell>
                <Cell>
                  <span className="font-semibold">{m.reason}</span>
                  <span className="block text-xs text-muted">{m.note}</span>
                </Cell>
                <Cell>{m.user}</Cell>
                {['IN', 'OUT'].map((d) => (
                  <Cell key={d} right className={cn('font-semibold', d === 'IN' ? 'text-good' : 'text-danger')}>
                    {m.direction === d && amount(cents(m.amount))}
                  </Cell>
                ))}
              </Row>
            ))}
          </Table>
        </ListState>
      </div>
      {adding && <CashMoveDialog onClose={() => setAdding(false)} />}
    </div>
  );
}
