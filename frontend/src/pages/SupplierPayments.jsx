import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import { ReasonDialog } from '@/components/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Checkbox, SearchBox } from '@/components/ui/form';
import { Badge, Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { amount, cents, rs } from '@/lib/money';
import { useBuyingRefresh, useSupplierPayments } from '@/lib/queries';
import { formatDate, formatTime } from '@/lib/utils';

const METHOD = { CASH: 'Cash', BANK: 'Bank', CHEQUE: 'Cheque' };
const how = (p) => {
  if (p.method === 'CHEQUE') return `No ${p.chequeNo}, ${formatDate(p.chequeDate)}`;
  return p.method === 'CASH' ? (p.fromDrawer ? 'From the drawer' : 'Not from the drawer') : '';
};

export function SupplierPayments() {
  const { day } = useOutletContext();
  const payments = useSupplierPayments();
  const refresh = useBuyingRefresh();
  const [query, setQuery] = useState('');
  const [cancelling, setCancelling] = useState(null);
  const [cashMoved, setCashMoved] = useState(false);

  const all = payments.data ?? [];
  const text = query.trim().toLowerCase();
  const shown = all.filter((p) => `${p.supplier.name} ${p.chequeNo ?? ''} ${p.paidFor.map((a) => `grn-${a.grnNo}`).join(' ')}`.toLowerCase().includes(text));
  // That day's cash was already counted, so ask if the cash is really coming back now.
  const asksCash = cancelling?.fromDrawer && cancelling.dayId !== day.id;

  const cancel = async (reason) => {
    await api.post(`/supplier-payments/${cancelling.id}/cancel`, { reason, ...(asksCash && { cashMoved }) });
    toast.success(`Payment of ${rs(cents(cancelling.amount))} to ${cancelling.supplier.name} cancelled. Its bills are open again.`);
    setCancelling(null);
    await refresh();
  };

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line p-3">
        <SearchBox label="Supplier, GRN or cheque no" value={query} onChange={(e) => setQuery(e.target.value)} className="w-80" />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <ListState query={payments} isEmpty={!shown.length} empty={all.length ? 'No payment matches.' : 'No payments yet. Pay a supplier on the Bills to pay tab.'}>
          <Table columns={[{ label: 'When' }, { label: 'Supplier' }, { label: 'Paid for' }, { label: 'Paid by' }, { label: 'Amount', right: true }, { label: '' }]}>
            {shown.map((p) => (
              <Row key={p.id}>
                <Cell>
                  <span className="whitespace-nowrap">{formatDate(p.at)}</span>
                  <span className="block text-xs text-muted">
                    {formatTime(p.at)}, {p.user}
                  </span>
                </Cell>
                <Cell className="font-semibold">{p.supplier.name}</Cell>
                <Cell className="text-[13px]">{p.paidFor.map((a) => (a.grnNo ? `GRN-${a.grnNo}` : 'Opening balance')).join(', ')}</Cell>
                <Cell>
                  {METHOD[p.method]}
                  <span className="block text-xs text-muted">{how(p)}</span>
                </Cell>
                <Cell right className="font-semibold">
                  {amount(cents(p.amount))}
                </Cell>
                <Cell>
                  {p.status === 'CANCELLED' ? (
                    <>
                      <Badge tone="red">Cancelled</Badge>
                      <span className="block text-xs text-muted">{p.cancelReason}</span>
                    </>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setCashMoved(false);
                        setCancelling(p);
                      }}
                    >
                      Cancel
                    </Button>
                  )}
                </Cell>
              </Row>
            ))}
          </Table>
        </ListState>
      </div>
      {cancelling && (
        <ReasonDialog
          title="Cancel this payment?"
          description={`${rs(cents(cancelling.amount))} to ${cancelling.supplier.name}. The bills it paid become unpaid again.`}
          confirm="Cancel payment"
          suggestions={['Cheque bounced', 'Wrong amount', 'Wrong supplier', 'Entered twice']}
          onConfirm={cancel}
          onClose={() => setCancelling(null)}
        >
          {asksCash && (
            <Checkbox
              checked={cashMoved}
              onChange={(e) => setCashMoved(e.target.checked)}
              label="The cash is going back into the drawer now"
              hint="This was paid on an earlier day, which was already counted. Tick only if the money is really coming back today."
            />
          )}
        </ReasonDialog>
      )}
    </div>
  );
}
