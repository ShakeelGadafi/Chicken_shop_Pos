import { Plus, Printer, Truck } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { printOrder } from '@/components/Receipt';
import { Button } from '@/components/ui/button';
import { Chips, SearchBox } from '@/components/ui/form';
import { Modal } from '@/components/ui/modal';
import { Badge, Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { fromOrder, orderTotal, readDelivery, writeDelivery } from '@/lib/buying';
import { amount, cents, grams, quantity, rs } from '@/lib/money';
import { useBuyingRefresh, useItems, useOrders, useSave, useSuppliers } from '@/lib/queries';
import { formatDate } from '@/lib/utils';
import { FormError } from '@/components/LoginCard';
import { OrderDialog } from './OrderDialog';

const STATUS = {
  DRAFT: ['Draft', 'plain'],
  SENT: ['Sent', 'blue'],
  PART_RECEIVED: ['Part received', 'amber'],
  RECEIVED: ['Received', 'green'],
};

function DeleteDialog({ order, onDeleted, onClose }) {
  const { save, busy, error } = useSave(async () => {
    await api.delete(`/purchase-orders/${order.id}`);
    toast.success(`PO-${order.poNo} deleted`);
    await onDeleted();
  });
  return (
    <Modal title={`Delete PO-${order.poNo}?`} description={`${order.supplier.name}, ${rs(orderTotal(order))}. It stays in the activity log.`} busy={busy} onClose={onClose} className="w-[420px]">
      <FormError>{error}</FormError>
      <div className="flex gap-2">
        <Button variant="outline" size="lg" className="w-28" onClick={onClose} disabled={busy}>
          Back
        </Button>
        <Button variant="danger" size="lg" className="flex-1" onClick={() => save()} disabled={busy}>
          Delete order
        </Button>
      </div>
    </Modal>
  );
}

function OrderPanel({ order, items, onEdit, onDelete }) {
  const navigate = useNavigate();
  const receive = () => {
    if (readDelivery().lines.length) return toast.error('There is an unfinished delivery on the New delivery tab. Save or clear it first.');
    writeDelivery(fromOrder(order, items));
    navigate('/buying/new-delivery');
  };
  return (
    <aside className="flex w-[360px] shrink-0 flex-col border-l border-line">
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold">PO-{order.poNo}</h2>
            <p className="text-[13px] text-muted">
              {order.supplier.name}
              <br />
              Ordered {formatDate(order.at)} by {order.user}
              {order.expectedDate && (
                <>
                  <br />
                  Expected {formatDate(order.expectedDate)}
                </>
              )}
            </p>
          </div>
          <Badge tone={STATUS[order.status][1]}>{STATUS[order.status][0]}</Badge>
        </div>
        <ul className="my-3 divide-y divide-line border-y border-line">
          {order.lines.map((l) => {
            const item = items.get(l.itemId);
            return (
              <li key={l.itemId} className="flex justify-between gap-3 py-2">
                <span>
                  <span className="font-semibold">{item?.name}</span>
                  <span className="block text-[13px] text-muted">at Rs. {amount(cents(l.cost))}</span>
                </span>
                <span className="text-right whitespace-nowrap tabular-nums">
                  {quantity(grams(l.qty), item?.unit)}
                  {order.grnNos.length > 0 && <span className="block text-[13px] text-muted">{quantity(grams(l.received), item?.unit)} came</span>}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="flex justify-between font-bold">
          Estimated total <span className="tabular-nums">{rs(orderTotal(order))}</span>
        </p>
        {order.grnNos.length > 0 && <p className="mt-2 text-[13px] text-muted">Received on {order.grnNos.map((n) => `GRN-${n}`).join(', ')}</p>}
      </div>
      <footer className="space-y-2 border-t border-line p-4">
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={() => printOrder(order)}>
            <Printer size={16} aria-hidden />
            Print
          </Button>
          {order.canChange && (
            <>
              <Button variant="outline" className="flex-1" onClick={onEdit}>
                Edit
              </Button>
              <Button variant="outline" className="flex-1" onClick={onDelete}>
                Delete
              </Button>
            </>
          )}
        </div>
        {order.status !== 'RECEIVED' && (
          <Button size="lg" className="w-full" onClick={receive}>
            <Truck size={16} aria-hidden />
            Receive goods
          </Button>
        )}
      </footer>
    </aside>
  );
}

export function Orders() {
  const orders = useOrders();
  const items = useItems();
  const suppliers = useSuppliers();
  const refresh = useBuyingRefresh();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [selectedId, setSelectedId] = useState(null);
  const [dialog, setDialog] = useState(null); // 'new' | 'edit' | 'delete'

  const all = orders.data ?? [];
  const byId = new Map(items.data?.map((i) => [i.id, i]));
  const text = query.trim().toLowerCase();
  const shown = all.filter((o) => (filter === 'all' || o.status === filter) && `po-${o.poNo} ${o.supplier.name}`.toLowerCase().includes(text));
  const selected = shown.find((o) => o.id === selectedId) ?? shown[0];

  return (
    <div className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
          <SearchBox label="PO number or supplier" value={query} onChange={(e) => setQuery(e.target.value)} className="w-56" />
          <Chips
            value={filter}
            onChange={setFilter}
            options={[['all', 'All', all.length], ...Object.entries(STATUS).map(([key, [label]]) => [key, label, all.filter((o) => o.status === key).length])]}
          />
          <Button className="ml-auto" onClick={() => setDialog('new')} disabled={!items.data || !suppliers.data}>
            <Plus size={16} aria-hidden />
            New order
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <ListState query={orders} isEmpty={!shown.length} empty={all.length ? 'No order matches.' : 'No purchase orders yet. You can also receive goods without one, on the New delivery tab.'}>
            <Table columns={[{ label: 'PO' }, { label: 'Supplier' }, { label: 'Expected' }, { label: 'Estimated', right: true }, { label: 'Status' }]}>
              {shown.map((o) => (
                <Row key={o.id} selected={o.id === selected?.id} onOpen={() => setSelectedId(o.id)}>
                  <Cell>
                    <button type="button" className="font-mono text-[13px] whitespace-nowrap">
                      PO-{o.poNo}
                    </button>
                  </Cell>
                  <Cell>{o.supplier.name}</Cell>
                  <Cell className="whitespace-nowrap">{o.expectedDate && formatDate(o.expectedDate)}</Cell>
                  <Cell right className="font-semibold">
                    {amount(orderTotal(o))}
                  </Cell>
                  <Cell>
                    <Badge tone={STATUS[o.status][1]}>{STATUS[o.status][0]}</Badge>
                  </Cell>
                </Row>
              ))}
            </Table>
          </ListState>
        </div>
      </section>
      {selected && <OrderPanel order={selected} items={byId} onEdit={() => setDialog('edit')} onDelete={() => setDialog('delete')} />}
      {(dialog === 'new' || dialog === 'edit') && (
        <OrderDialog
          order={dialog === 'edit' ? selected : null}
          items={items.data}
          suppliers={suppliers.data}
          onClose={() => setDialog(null)}
          onSaved={async (id) => {
            await refresh();
            setSelectedId(id);
            setDialog(null);
          }}
        />
      )}
      {dialog === 'delete' && (
        <DeleteDialog
          order={selected}
          onClose={() => setDialog(null)}
          onDeleted={async () => {
            setDialog(null);
            await refresh();
          }}
        />
      )}
    </div>
  );
}
