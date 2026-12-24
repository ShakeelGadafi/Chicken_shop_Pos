import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { ReasonDialog } from '@/components/ReasonDialog';
import { Button } from '@/components/ui/button';
import { SearchBox } from '@/components/ui/form';
import { Badge, Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { amount, cents, grams, lineQuantity, rs } from '@/lib/money';
import { canOpen } from '@/lib/permissions';
import { useBuyingRefresh, useDeliveries, useItems } from '@/lib/queries';
import { cn, formatDate } from '@/lib/utils';

const BILL = { UNPAID: ['Not paid', 'amber'], PARTIAL: ['Part paid', 'amber'], PAID: ['Paid', 'green'], CANCELLED: ['Cancelled', 'red'] };
const Tag = ({ value }) => <Badge tone={BILL[value][1]}>{BILL[value][0]}</Badge>;
const Fact = ({ label, value, strong }) => (
  <p className={cn('flex justify-between py-1', strong && 'text-base font-bold')}>
    <span>{label}</span>
    <span className="tabular-nums">{value}</span>
  </p>
);

export function Deliveries() {
  const { user } = useAuth();
  const { state } = useLocation();
  const navigate = useNavigate();
  const deliveries = useDeliveries();
  const items = useItems();
  const refresh = useBuyingRefresh();
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(state?.id ?? null);
  const [cancelling, setCancelling] = useState(false);

  const all = deliveries.data ?? [];
  const byId = new Map(items.data?.map((i) => [i.id, i]));
  const text = query.trim().toLowerCase();
  const shown = all.filter((d) => `grn-${d.grnNo} ${d.supplier.name} ${d.invoiceNo} ${d.poNo ? `po-${d.poNo}` : ''}`.toLowerCase().includes(text));
  const selected = shown.find((d) => d.id === selectedId) ?? shown[0];
  const paid = selected && cents(selected.paid) > 0;

  const cancel = async (reason) => {
    const { data } = await api.post(`/deliveries/${selected.id}/cancel`, { reason });
    toast.success(`GRN-${selected.grnNo} cancelled. Its goods were taken out of stock.`);
    if (data.countAgain.length) {
      toast.warning(`These were counted after the delivery, so their stock is wrong now. Count them again: ${data.countAgain.join(', ')}.`, { duration: Infinity, closeButton: true });
    }
    setCancelling(false);
    await refresh();
  };

  return (
    <div className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="border-b border-line p-3">
          <SearchBox label="GRN, PO, invoice no or supplier" value={query} onChange={(e) => setQuery(e.target.value)} className="w-80" />
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <ListState query={deliveries} isEmpty={!shown.length} empty={all.length ? 'No delivery matches.' : 'No deliveries yet. Enter one on the New delivery tab.'}>
            <Table columns={[{ label: 'GRN' }, { label: 'Date' }, { label: 'Supplier' }, { label: 'Total', right: true }, { label: 'Bill' }]}>
              {shown.map((d) => (
                <Row key={d.id} selected={d.id === selected?.id} onOpen={() => setSelectedId(d.id)}>
                  <Cell>
                    <button type="button" className="font-mono text-[13px] whitespace-nowrap">
                      GRN-{d.grnNo}
                    </button>
                  </Cell>
                  <Cell className="whitespace-nowrap">{formatDate(d.receivedDate)}</Cell>
                  <Cell>
                    {d.supplier.name}
                    {d.invoiceNo && <span className="block text-xs text-muted">Invoice {d.invoiceNo}</span>}
                  </Cell>
                  <Cell right className="font-semibold">
                    {amount(cents(d.total))}
                  </Cell>
                  <Cell>
                    <Tag value={d.billStatus} />
                  </Cell>
                </Row>
              ))}
            </Table>
          </ListState>
        </div>
      </section>
      {selected && (
        <aside className="flex w-[360px] shrink-0 flex-col border-l border-line">
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-bold">GRN-{selected.grnNo}</h2>
                <p className="text-[13px] text-muted">
                  {selected.supplier.name}
                  {selected.invoiceNo && `, invoice ${selected.invoiceNo}`}
                  <br />
                  {formatDate(selected.receivedDate)}, entered by {selected.user}
                  {selected.poNo && `, PO-${selected.poNo}`}
                </p>
              </div>
              <Tag value={selected.billStatus} />
            </div>
            {selected.cancelReason && (
              <p className="mt-3 rounded-md bg-danger-tint p-3 text-[13px] text-danger">
                Cancelled by {selected.cancelledBy}: {selected.cancelReason}
              </p>
            )}
            <ul className="my-3 divide-y divide-line border-y border-line">
              {selected.lines.map((l) => (
                <li key={l.id} className="flex items-center justify-between py-2">
                  <span>
                    <span className="font-semibold">{byId.get(l.itemId)?.name}</span>
                    <span className="block text-[13px] text-muted">
                      {lineQuantity(grams(l.qty), byId.get(l.itemId)?.unit)} x {amount(cents(l.cost))}
                      {l.expiryDate && `, expiry ${formatDate(l.expiryDate)}`}
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums">{amount(cents(l.total))}</span>
                </li>
              ))}
            </ul>
            <Fact strong label="Total" value={rs(cents(selected.total))} />
            {selected.status === 'ACTIVE' && (
              <>
                <Fact label="Paid" value={rs(cents(selected.paid))} />
                <Fact label="Pay by" value={formatDate(selected.dueDate)} />
              </>
            )}
          </div>
          {selected.status === 'ACTIVE' && (
            <footer className="space-y-3 border-t border-line p-4">
              {paid && <p className="text-[13px] text-muted">To cancel this delivery, cancel its payment first (Suppliers, Payments).</p>}
              <div className="flex gap-2">
                <Button variant="outline" size="lg" className="flex-1" disabled={paid} onClick={() => setCancelling(true)}>
                  Cancel delivery
                </Button>
                {selected.billStatus !== 'PAID' && canOpen(user, '/suppliers') && (
                  <Button size="lg" className="flex-1" onClick={() => navigate('/suppliers/bills', { state: { supplierId: selected.supplier.id } })}>
                    Pay supplier
                  </Button>
                )}
              </div>
            </footer>
          )}
        </aside>
      )}
      {cancelling && (
        <ReasonDialog
          title={`Cancel GRN-${selected.grnNo}?`}
          description={`${rs(cents(selected.total))} from ${selected.supplier.name}. The goods are taken out of stock and the bill is cancelled.`}
          confirm="Cancel delivery"
          suggestions={['Entered twice', 'Wrong supplier', 'Wrong quantity or cost', 'Goods sent back']}
          onConfirm={cancel}
          onClose={() => setCancelling(false)}
        />
      )}
    </div>
  );
}
