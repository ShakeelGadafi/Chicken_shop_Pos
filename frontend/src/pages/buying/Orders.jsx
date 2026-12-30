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
import { amount, cents, grams, lineCents, quantity, rs } from '@/lib/money';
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
    toast.success(`Order ${order.poNo} deleted`);
    await onDeleted();
  });
  return (
    <Modal title={`Delete Order ${order.poNo}?`} description={`${order.supplier.name}, ${rs(orderTotal(order))}. It stays in the history.`} busy={busy} onClose={onClose} className="w-[420px]">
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

function OrderPopup({ order, items, onReceive, onEdit, onDelete, onClose }) {
  const came = order.grnNos.length > 0;
  return (
    <Modal
      title={
        <span className="flex items-center gap-2">
          Order {order.poNo} <Badge tone={STATUS[order.status][1]}>{STATUS[order.status][0]}</Badge>
        </span>
      }
      description={
        <>
          {order.supplier.name}, ordered {formatDate(order.at)} by {order.user}
          {order.expectedDate && <span className="block">Expected {formatDate(order.expectedDate)}</span>}
        </>
      }
      onClose={onClose}
      className="w-[720px]"
    >
      {/* Only the items scroll, so the total and the buttons stay in sight. */}
      <div className="max-h-[calc(100vh-18rem)] overflow-y-auto border-t border-line">
        <Table columns={[{ label: 'Item' }, { label: 'Ordered', right: true }, ...(came ? [{ label: 'Came', right: true }] : []), { label: 'Cost (Rs.)', right: true }, { label: 'Total (Rs.)', right: true }]}>
          {order.lines.map((l) => {
            const item = items.get(l.itemId);
            return (
              <Row key={l.itemId}>
                <Cell className="font-semibold">{item?.name}</Cell>
                <Cell right className="whitespace-nowrap">
                  {quantity(grams(l.qty), item?.unit)}
                </Cell>
                {came && (
                  <Cell right className="whitespace-nowrap">
                    {quantity(grams(l.received), item?.unit)}
                  </Cell>
                )}
                <Cell right>{amount(cents(l.cost))}</Cell>
                <Cell right className="font-semibold">
                  {amount(lineCents(cents(l.cost), grams(l.qty)))}
                </Cell>
              </Row>
            );
          })}
        </Table>
      </div>
      <p className="-mt-px flex justify-between border-t border-line px-4 py-3 text-base font-bold">
        Estimated total <span className="tabular-nums">{rs(orderTotal(order))}</span>
      </p>
      {came && <p className="px-4 pb-3 text-[13px] text-muted">Received on {order.grnNos.map((n) => `Purchase ${n}`).join(', ')}</p>}
      <div className="flex justify-end gap-2">
        {order.canChange && (
          <Button variant="outline" size="lg" className="mr-auto" onClick={onDelete}>
            Delete
          </Button>
        )}
        <Button variant="outline" size="lg" onClick={() => printOrder(order)}>
          <Printer size={16} aria-hidden />
          Print
        </Button>
        {order.canChange && (
          <Button variant="outline" size="lg" onClick={onEdit}>
            Edit
          </Button>
        )}
        {order.status !== 'RECEIVED' && (
          <Button size="lg" disabled={!items.size} onClick={onReceive}>
            <Truck size={16} aria-hidden />
            Receive goods
          </Button>
        )}
      </div>
    </Modal>
  );
}

export function Orders() {
  const orders = useOrders();
  const items = useItems();
  const suppliers = useSuppliers();
  const refresh = useBuyingRefresh();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [openId, setOpenId] = useState(null);
  const [dialog, setDialog] = useState(null); // 'new' | 'edit' | 'delete', in place of the open order

  const all = orders.data ?? [];
  const byId = new Map(items.data?.map((i) => [i.id, i]));
  const text = query.trim().toLowerCase();
  const shown = all.filter((o) => (filter === 'all' || o.status === filter) && `po-${o.poNo} ${o.supplier.name}`.toLowerCase().includes(text));
  const open = all.find((o) => o.id === openId);

  const receive = (order) => {
    if (readDelivery().lines.length) return toast.error('There is an unfinished purchase on the New purchase tab. Save or clear it first.');
    writeDelivery(fromOrder(order, byId));
    navigate('/buying');
  };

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
          <ListState query={orders} isEmpty={!shown.length} empty={all.length ? 'No order matches.' : 'No purchase orders yet. You can also receive goods without one, on the New purchase tab.'}>
            <Table columns={[{ label: 'PO' }, { label: 'Supplier' }, { label: 'Expected' }, { label: 'About Rs.', right: true }, { label: 'Status' }, { label: '' }]}>
              {shown.map((o) => (
                <Row key={o.id} onOpen={() => setOpenId(o.id)}>
                  <Cell>
                    <button type="button" className="font-mono text-[13px] whitespace-nowrap">
                      Order {o.poNo}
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
                  <Cell className="py-1">
                    {['SENT', 'PART_RECEIVED'].includes(o.status) && (
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`Receive goods of Order ${o.poNo}`}
                        disabled={!items.data}
                        onClick={(e) => {
                          e.stopPropagation(); // else the row also opens the order
                          receive(o);
                        }}
                      >
                        <Truck size={16} aria-hidden />
                        Receive goods
                      </Button>
                    )}
                  </Cell>
                </Row>
              ))}
            </Table>
          </ListState>
        </div>
      </section>
      {open && !dialog && (
        <OrderPopup order={open} items={byId} onReceive={() => receive(open)} onEdit={() => setDialog('edit')} onDelete={() => setDialog('delete')} onClose={() => setOpenId(null)} />
      )}
      {(dialog === 'new' || (open && dialog === 'edit')) && (
        <OrderDialog
          order={dialog === 'edit' ? open : null}
          items={items.data}
          suppliers={suppliers.data}
          onClose={() => setDialog(null)}
          onSaved={async () => {
            await refresh();
            setDialog(null);
          }}
        />
      )}
      {open && dialog === 'delete' && (
        <DeleteDialog
          order={open}
          onClose={() => setDialog(null)}
          onDeleted={async () => {
            setDialog(null);
            setOpenId(null);
            await refresh();
          }}
        />
      )}
    </div>
  );
}
