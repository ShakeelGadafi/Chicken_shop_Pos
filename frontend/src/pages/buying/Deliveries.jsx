import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { readBillPhoto, sendBillPhoto, ShowBillPhoto, TakePhoto } from '@/components/BillPhoto';
import { ReasonDialog } from '@/components/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Checkbox, Chips, SearchBox } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Badge, Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { dueBadge, fromPurchase, readDelivery, writeDelivery } from '@/lib/buying';
import { amount, cents, grams, lineQuantity, rs } from '@/lib/money';
import { canOpen } from '@/lib/permissions';
import { problem, useBuyingRefresh, useDeliveries, useItems, useOrders } from '@/lib/queries';
import { cn, formatDate, isPast, purchaseNo } from '@/lib/utils';
import { METHOD } from '@/pages/Payments';

const BILL = { UNPAID: ['Not paid', 'amber'], PARTIAL: ['Part paid', 'amber'], PAID: ['Paid', 'green'], CANCELLED: ['Cancelled', 'red'] };
const Tag = ({ value }) => <Badge tone={BILL[value][1]}>{BILL[value][0]}</Badge>;
const DueBadge = ({ purchase }) => {
  const [tone, text] = dueBadge(purchase);
  return <Badge tone={tone}>{text}</Badge>;
};
const Fact = ({ label, value, strong, small }) => (
  <p className={cn('flex justify-between py-1', strong && 'text-base font-bold', small && 'text-[13px] text-muted')}>
    <span>{label}</span>
    <span className="tabular-nums">{value}</span>
  </p>
);

// key: [label, its own column, what it says when empty]
const TABS = {
  all: ['All', 'Status', 'No purchases yet. Enter one on the New purchase tab.'],
  overdue: ['Overdue', 'Pay by', 'Nothing is late.'],
  pending: ['Pending', 'Pay by', 'Nothing is waiting to be paid.'],
  completed: ['Completed', 'Paid on', 'Nothing is fully paid yet.'],
  cancelled: ['Cancelled', 'Cancelled on', 'Nothing was cancelled.'],
};
const tabOf = (d) => {
  if (d.status === 'CANCELLED') return 'cancelled';
  if (d.billStatus === 'PAID') return 'completed';
  return isPast(d.dueDate) ? 'overdue' : 'pending';
};
/** When it was fully paid, or cancelled */
const endedAt = (d) => d.cancelledAt ?? d.payments.at(-1).at;
const stillToPay = (d) => cents(d.total) - cents(d.paid);
const owes = (d) => ['overdue', 'pending'].includes(tabOf(d));
const LATEST = 500; // how many paid and cancelled ones the backend sends, see listDeliveries
const ANY = { from: '', to: '' };

export function Deliveries() {
  const { user } = useAuth();
  const { state } = useLocation(); // { id } of a purchase that was just saved
  const navigate = useNavigate();
  const [{ from, to }, setDates] = useState(ANY);
  const deliveries = useDeliveries(from, to);
  const items = useItems();
  const orders = useOrders();
  const refresh = useBuyingRefresh();
  const [query, setQuery] = useState('');
  const [noPhoto, setNoPhoto] = useState(false);
  const [picked, setPicked] = useState(null); // the tab
  const [selectedId, setSelectedId] = useState(state?.id ?? null);
  // These hold their own purchase: the list can change behind an open box, and then another one is selected.
  const [cancelling, setCancelling] = useState(null);
  const [again, setAgain] = useState(false);
  const [photo, setPhoto] = useState(null); // { purchase, take }

  const all = deliveries.data ?? [];
  const byId = new Map(items.data?.map((i) => [i.id, i]));
  const saved = all.find((d) => d.id === state?.id);
  const tab = picked ?? (saved ? tabOf(saved) : all.some((d) => tabOf(d) === 'overdue') ? 'overdue' : 'pending');
  const toPay = tab === 'overdue' || tab === 'pending';

  const text = query.trim().toLowerCase();
  const textOf = (d) =>
    [purchaseNo(d.grnNo), `Pu ${d.grnNo}`, d.supplier.name, d.invoiceNo, d.poNo && `Order ${d.poNo}`, ...d.lines.flatMap((l) => [byId.get(l.itemId)?.name, l.batchNo])].join(' ').toLowerCase();
  const inTab = (d, key) => key === 'all' || tabOf(d) === key;
  const found = all.filter((d) => textOf(d).includes(text) && (!noPhoto || (d.status === 'ACTIVE' && !d.hasPhoto)));
  const shown = found.filter((d) => inTab(d, tab));
  shown.sort((a, b) => {
    if (toPay) return a.dueDate.localeCompare(b.dueDate) || a.id - b.id;
    if (tab === 'all') return b.receivedDate.localeCompare(a.receivedDate) || b.id - a.id;
    return endedAt(b).localeCompare(endedAt(a));
  });
  const selected = shown.find((d) => d.id === selectedId) ?? shown[0];
  const paid = selected && cents(selected.paid) > 0;
  const unpaid = selected && owes(selected);
  const seesSuppliers = canOpen(user, '/suppliers');
  const filtered = text || noPhoto || from || to;
  const changeDates = (next) => {
    setPicked(tab); // stay here, even when the new dates have nothing late
    setDates(next);
  };

  const cancel = async (reason) => {
    let next;
    if (again) {
      if (readDelivery().lines.length) throw problem('There is an unfinished purchase on the New purchase tab. Save or clear it first.');
      // Read before cancelling: if this fails, nothing has changed yet.
      const bill = cancelling.hasPhoto ? await readBillPhoto(cancelling.id) : null;
      next = fromPurchase(cancelling, byId, orders.data?.find((o) => o.id === cancelling.poId), bill);
    }
    const { data } = await api.post(`/deliveries/${cancelling.id}/cancel`, { reason });
    toast.success(`${purchaseNo(cancelling.grnNo)} cancelled. Its goods were taken out of stock.`);
    if (data.countAgain.length) {
      toast.warning(`These were counted after the purchase, so their stock is wrong now. Count them again: ${data.countAgain.join(', ')}.`, { duration: Infinity, closeButton: true });
    }
    if (next) {
      writeDelivery(next);
      refresh();
      return navigate('/buying');
    }
    setPicked(tab);
    setCancelling(null);
    await refresh();
  };

  return (
    <div className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 px-3 pt-3">
          <Chips value={tab} onChange={setPicked} options={Object.entries(TABS).map(([key, [label]]) => [key, label, found.filter((d) => inTab(d, key)).length])} />
          {toPay && <p className="font-semibold">Still to pay: {rs(shown.reduce((sum, d) => sum + stillToPay(d), 0))}</p>}
          {tab === 'completed' && <p className="font-semibold">Total: {rs(shown.reduce((sum, d) => sum + cents(d.total), 0))}</p>}
          {tab === 'all' && <p className="font-semibold">Total without cancelled: {rs(shown.reduce((sum, d) => sum + (d.status === 'ACTIVE' ? cents(d.total) : 0), 0))}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
          <SearchBox label="Pu ID, supplier, invoice, order, item or batch" value={query} onChange={(e) => setQuery(e.target.value)} className="w-80" />
          <label className="flex items-center gap-2 text-[13px] font-medium">
            From
            <Input type="date" value={from} max={to || undefined} onChange={(e) => changeDates({ from: e.target.value, to })} className="h-10 w-38" />
          </label>
          <label className="flex items-center gap-2 text-[13px] font-medium">
            To
            <Input type="date" value={to} min={from || undefined} onChange={(e) => changeDates({ from, to: e.target.value })} className="h-10 w-38" />
          </label>
          {(from || to) && (
            <Button variant="outline" onClick={() => changeDates(ANY)}>
              All dates
            </Button>
          )}
          <Checkbox label="No bill photo" checked={noPhoto} onChange={(e) => setNoPhoto(e.target.checked)} />
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <ListState query={deliveries} isEmpty={!shown.length} empty={filtered ? 'No purchase matches here. The numbers above show if another tab has one.' : TABS[tab][2]}>
            <Table
              columns={[
                { label: 'Pu ID' },
                { label: 'Date' },
                { label: 'Supplier' },
                { label: 'Invoice no' },
                { label: TABS[tab][1] },
                { label: toPay ? 'Still to pay' : 'Total', right: true },
              ]}
            >
              {shown.map((d) => (
                <Row key={d.id} selected={d.id === selected.id} onOpen={() => setSelectedId(d.id)}>
                  <Cell>
                    <button type="button" className="font-mono text-[13px] whitespace-nowrap">
                      {purchaseNo(d.grnNo)}
                    </button>
                  </Cell>
                  <Cell className="whitespace-nowrap">{formatDate(d.receivedDate)}</Cell>
                  <Cell>
                    {d.supplier.name}
                    {!d.hasPhoto && d.status === 'ACTIVE' && <span className="block text-xs text-warn">No bill photo</span>}
                  </Cell>
                  <Cell>{d.invoiceNo || <span className="text-muted">None</span>}</Cell>
                  <Cell>
                    {tab !== 'all' && <span className="block whitespace-nowrap">{formatDate(toPay ? d.dueDate : endedAt(d))}</span>}
                    {tab === 'all' && tabOf(d) !== 'overdue' && <Tag value={d.billStatus} />}
                    {(toPay || tabOf(d) === 'overdue') && <DueBadge purchase={d} />}
                  </Cell>
                  <Cell right className="font-semibold">
                    {amount(toPay ? stillToPay(d) : cents(d.total))}
                    {toPay && d.billStatus === 'PARTIAL' && <span className="block text-xs font-normal text-muted">of {amount(cents(d.total))}</span>}
                  </Cell>
                </Row>
              ))}
            </Table>
            {!toPay && all.filter((d) => !owes(d)).length >= LATEST && (
              <p className="p-4 text-center text-[13px] text-muted">Only the latest {LATEST} paid and cancelled purchases are here. Choose dates to see older ones.</p>
            )}
          </ListState>
        </div>
      </section>
      {selected && (
        <aside className="flex w-[360px] shrink-0 flex-col border-l border-line">
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-bold">{purchaseNo(selected.grnNo)}</h2>
                <p className="text-[13px] text-muted">
                  {selected.supplier.name}
                  {selected.invoiceNo && `, invoice ${selected.invoiceNo}`}
                  <br />
                  {formatDate(selected.receivedDate)}, entered by {selected.user}
                  {selected.poNo && `, Order ${selected.poNo}`}
                </p>
              </div>
              <Tag value={selected.billStatus} />
            </div>
            {selected.cancelReason && (
              <p className="mt-3 rounded-md bg-danger-tint p-3 text-[13px] text-danger">
                Cancelled by {selected.cancelledBy}: {selected.cancelReason}
              </p>
            )}
            {(selected.hasPhoto || selected.status === 'ACTIVE') && (
              <Button variant="outline" className="mt-3 w-full" onClick={() => setPhoto({ purchase: selected, take: !selected.hasPhoto })}>
                {selected.hasPhoto ? 'See the bill photo' : 'Add the bill photo'}
              </Button>
            )}
            <ul className="my-3 divide-y divide-line border-y border-line">
              {selected.lines.map((l) => (
                <li key={l.id} className="flex items-center justify-between py-2">
                  <span>
                    <span className="font-semibold">{byId.get(l.itemId)?.name}</span>
                    <span className="block text-[13px] text-muted">
                      {lineQuantity(grams(l.qty), byId.get(l.itemId)?.unit)} x {amount(cents(l.cost))}
                      {(l.expiryDate || l.batchNo) && (
                        <span className="block">{[l.expiryDate && `Expiry ${formatDate(l.expiryDate)}`, l.batchNo && `Batch ${l.batchNo}`].filter(Boolean).join(', ')}</span>
                      )}
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums">{amount(cents(l.total))}</span>
                </li>
              ))}
            </ul>
            <Fact strong label="Total" value={rs(cents(selected.total))} />
            {selected.status === 'ACTIVE' && <Fact label="Paid" value={rs(cents(selected.paid))} />}
            {selected.payments.map((p) => (
              <Fact key={p.id} small label={[formatDate(p.at), METHOD[p.method], p.chequeNo].filter(Boolean).join(', ')} value={rs(cents(p.amount))} />
            ))}
            {paid && seesSuppliers && (
              <button type="button" onClick={() => navigate('/suppliers/payments', { state: { query: purchaseNo(selected.grnNo) } })} className="py-1 text-[13px] font-medium text-primary underline">
                Open the payment
              </button>
            )}
            {unpaid && (
              <>
                <Fact strong label="Still to pay" value={rs(stillToPay(selected))} />
                <Fact label="Pay by" value={formatDate(selected.dueDate)} />
                <p className="text-right">
                  <DueBadge purchase={selected} />
                </p>
              </>
            )}
          </div>
          {selected.status === 'ACTIVE' && (
            <footer className="space-y-3 border-t border-line p-4">
              {paid && <p className="text-[13px] text-muted">To cancel this purchase, cancel its payment first.</p>}
              {unpaid && seesSuppliers && <p className="text-[13px] text-muted">Payments to {selected.supplier.name} clear the oldest bill first.</p>}
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="lg"
                  className="flex-1"
                  disabled={paid}
                  onClick={() => {
                    setAgain(false);
                    setCancelling(selected);
                  }}
                >
                  Cancel purchase
                </Button>
                {unpaid && seesSuppliers && (
                  <Button size="lg" className="flex-1" onClick={() => navigate('/suppliers/bills', { state: { supplierId: selected.supplier.id } })}>
                    Pay supplier
                  </Button>
                )}
              </div>
            </footer>
          )}
        </aside>
      )}
      {photo && !photo.take && (
        <ShowBillPhoto
          delivery={photo.purchase}
          onRetake={() => setPhoto({ ...photo, take: true })}
          onDelete={async () => {
            await api.delete(`/deliveries/${photo.purchase.id}/photo`);
            toast.success('Bill photo deleted');
            setPhoto(null);
            await refresh();
          }}
          onClose={() => setPhoto(null)}
        />
      )}
      {photo?.take && (
        <TakePhoto
          onClose={() => setPhoto(null)}
          onPhoto={async (data) => {
            await sendBillPhoto(photo.purchase.id, data);
            toast.success('Bill photo saved');
            setPhoto(null);
            await refresh();
          }}
        />
      )}
      {cancelling && (
        <ReasonDialog
          title={`Cancel ${purchaseNo(cancelling.grnNo)}?`}
          description={`${rs(cents(cancelling.total))} from ${cancelling.supplier.name}. The goods are taken out of stock and the bill is cancelled.`}
          confirm="Cancel purchase"
          suggestions={['Entered twice', 'Wrong supplier', 'Wrong quantity or cost', 'Goods sent back']}
          onConfirm={cancel}
          onClose={() => setCancelling(null)}
        >
          <Checkbox
            checked={again}
            onChange={(e) => setAgain(e.target.checked)}
            disabled={!items.data || Boolean(cancelling.poId && !orders.data)}
            label="Enter it again"
            hint="Opens New purchase already filled in. The goods are out of stock until you save it."
          />
        </ReasonDialog>
      )}
    </div>
  );
}
