import { useQueryClient } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import { ReasonDialog } from '@/components/ReasonDialog';
import { printCards, printReceipt } from '@/components/Receipt';
import { ShareBill } from '@/components/ShareBill';
import { Button } from '@/components/ui/button';
import { Chips, SearchBox } from '@/components/ui/form';
import { Badge, Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { cardName, CARDS, chequeName, emptyBill, fromHeld, paidWith, paymentLines, readBill, writeBill } from '@/lib/bill';
import { amount, cents, grams, lineQuantity, rs } from '@/lib/money';
import { useBills, useItems } from '@/lib/queries';
import { billCode } from '@/lib/till';
import { cn, formatDate, formatTime } from '@/lib/utils';

const METHOD = { CASH: ['Cash', 'plain'], CHEQUE: ['Cheque', 'plain'], CARD: ['Card', 'blue'], CREDIT: ['Credit', 'amber'] };
/** A bill paid in parts is in the list of each of its parts. */
const paidBy = (bill, key) => paidWith(bill).some(([k]) => k === key);
const STATUS = { PAID: ['Finished', 'green'], CANCELLED: ['Cancelled', 'red'], HELD: ['On hold', 'blue'] };
const EMPTY = {
  today: 'No bills yet today.',
  week: 'No bills in the last 7 days.',
  held: 'No bills on hold.',
  cancelled: 'No cancelled bills in the last 7 days.',
};
const Tag = ({ of, value }) => (value ? <Badge tone={of[value][1]}>{of[value][0]}</Badge> : null);

const Fact = ({ label, value, strong }) => (
  <p className={cn('flex justify-between py-1', strong && 'text-base font-bold')}>
    <span>{label}</span>
    <span className="tabular-nums">{value}</span>
  </p>
);

function BillPanel({ bill, units, onAsk }) {
  const { day } = useOutletContext();
  const navigate = useNavigate();
  const isHeld = bill.status === 'HELD';
  const canCancel = bill.status === 'PAID' && bill.dayId === day.id;

  const bringBack = () => {
    const present = readBill();
    if (present.lines.length && present.heldId !== bill.id) {
      return toast.error('There is an unfinished bill at the counter. Pay, hold or clear it first.');
    }
    writeBill(fromHeld(bill));
    navigate('/billing');
  };

  return (
    <aside className="flex w-[360px] shrink-0 flex-col border-l border-line">
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-base font-bold">Bill {billCode(bill.billNo)}</h2>
            <p className="text-[13px] text-muted">
              {formatDate(bill.at)}, {formatTime(bill.at)}
              <br />
              {bill.customer?.name ?? 'Walk-in'}, served by {bill.cashier}
            </p>
          </div>
          <Tag of={STATUS} value={bill.status} />
        </div>
        {bill.cancelReason && <p className="mt-3 rounded-md bg-danger-tint p-3 text-[13px] text-danger">Cancelled: {bill.cancelReason}</p>}
        <ul className="my-3 divide-y divide-line border-y border-line">
          {bill.lines.map((l) => (
            <li key={l.id} className="flex items-center justify-between py-2">
              <span>
                <span className="font-semibold">{l.name}</span>
                <span className="block text-[13px] text-muted">
                  {lineQuantity(grams(l.qty), units.get(l.itemId))} x {amount(cents(l.price))}
                  {l.originalPrice && ` (was ${amount(cents(l.originalPrice))})`}
                </span>
              </span>
              <span className="font-semibold tabular-nums">{amount(cents(l.total))}</span>
            </li>
          ))}
        </ul>
        <Fact label="Subtotal" value={rs(cents(bill.subtotal))} />
        {cents(bill.discount) > 0 && <Fact label="Discount" value={rs(-cents(bill.discount))} />}
        {cents(bill.rounding) !== 0 && <Fact label="Rounding" value={rs(cents(bill.rounding))} />}
        <Fact strong label="Total" value={rs(cents(bill.total))} />
        {bill.method === 'CASH' && (
          <>
            <Fact label="Cash received" value={rs(cents(bill.cashReceived))} />
            <Fact label="Change given" value={rs(cents(bill.changeGiven))} />
          </>
        )}
        {bill.method !== 'CASH' && paymentLines(bill).map(([label, value]) => <Fact key={label} label={label} value={value} />)}
      </div>
      <footer className="space-y-3 border-t border-line p-4">
        {canCancel && <p className="text-[13px] text-muted">Cancelling puts the items back in stock. It needs permission or the owner PIN.</p>}
        {!isHeld && <ShareBill bill={bill} />}
        <div className="flex gap-2">
          {isHeld ? (
            <>
              <Button variant="outline" size="lg" className="flex-1" onClick={() => onAsk('discard')}>
                Delete
              </Button>
              <Button size="lg" className="flex-1" onClick={bringBack}>
                Bring back
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" size="lg" className="flex-1" onClick={() => printReceipt(bill, { copy: true })}>
                <Printer size={16} aria-hidden />
                Reprint
              </Button>
              {canCancel && (
                <Button variant="danger" size="lg" className="flex-1" onClick={() => onAsk('cancel')}>
                  Cancel bill
                </Button>
              )}
            </>
          )}
        </div>
      </footer>
    </aside>
  );
}

export function Bills({ view }) {
  const queryClient = useQueryClient();
  const bills = useBills(view);
  const items = useItems();
  const [query, setQuery] = useState('');
  const [method, setMethod] = useState('all');
  const [card, setCard] = useState('all'); // used while method is CARD
  const [selectedId, setSelectedId] = useState(null);
  const [asking, setAsking] = useState(null); // 'cancel' | 'discard'

  const all = bills.data ?? [];
  const text = query.trim().toLowerCase();
  const ofCard = (b) => paidBy(b, 'CARD') && (card === 'all' || b.cardType === card);
  const shown = all.filter(
    (b) =>
      (method === 'all' || (method === 'CARD' ? ofCard(b) : paidBy(b, method))) &&
      `${billCode(b.billNo)} ${paidWith(b).map(([, name]) => name).join(' ')} ${b.chequeBank ?? ''} ${b.chequeOwner ?? ''} ${b.customer?.name ?? 'walk-in'} ${b.customer?.phone ?? ''}`.toLowerCase().includes(text),
  );
  const selected = shown.find((b) => b.id === selectedId) ?? shown[0];
  const units = new Map(items.data?.map((i) => [i.id, i.unit]));
  const soldCards = shown.filter((b) => b.status === 'PAID');
  const sold = (method === 'CARD' ? soldCards : all).filter((b) => b.status === 'PAID').reduce((sum, b) => sum + cents(method === 'CARD' ? b.cardAmount : b.total), 0);

  const confirm = async (reason) => {
    await api.post(`/bills/${selected.id}/${asking}`, { reason });
    if (asking === 'cancel') {
      const cheque = cents(selected.chequeAmount) > 0 ? ` Give back ${chequeName(selected).toLowerCase()}.` : '';
      const back = cents(selected.cashAmount);
      toast.success(`Bill ${billCode(selected.billNo)} cancelled.${back ? ` Give back ${rs(back)} in cash.` : ''}${cheque}`, { duration: 15_000 });
    } else {
      if (readBill().heldId === selected.id) writeBill(emptyBill());
      toast.success(`Held bill ${billCode(selected.billNo)} deleted`);
    }
    setAsking(null);
    for (const key of ['bills', 'items', 'customers']) queryClient.invalidateQueries({ queryKey: [key] });
  };

  return (
    <div className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
          <SearchBox label="Bill, name, card or cheque" value={query} onChange={(e) => setQuery(e.target.value)} className="w-64" />
          {view !== 'held' && (
            <Chips
              value={method}
              onChange={setMethod}
              options={[
                ['all', 'All', all.length],
                ...Object.entries(METHOD).map(([key, [label]]) => [key, label, all.filter((b) => paidBy(b, key)).length]),
              ]}
            />
          )}
          {view !== 'held' && view !== 'cancelled' && (
            <p className="ml-auto font-semibold">
              {method === 'CARD' ? 'Card sales' : 'Sold'}: {rs(sold)}
            </p>
          )}
          {method === 'CARD' && (
            <div className="flex w-full flex-wrap items-center gap-3">
              <Chips
                value={card}
                onChange={setCard}
                options={[['all', 'All cards'], ...Object.entries(CARDS)].map(([key, label]) => [
                  key,
                  label,
                  all.filter((b) => paidBy(b, 'CARD') && (key === 'all' || b.cardType === key)).length,
                ])}
              />
              {view !== 'cancelled' && (
                <Button
                  variant="outline"
                  className="ml-auto"
                  disabled={!soldCards.length}
                  onClick={() => printCards({ title: view === 'today' ? 'Today' : 'Last 7 days', bills: soldCards })}
                >
                  <Printer size={16} aria-hidden />
                  Print this list
                </Button>
              )}
            </div>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <ListState query={bills} isEmpty={!shown.length} empty={all.length ? 'No bill matches.' : EMPTY[view]}>
            <Table
              columns={[
                { label: 'Bill' },
                { label: view === 'today' ? 'Time' : 'Date' },
                { label: 'Customer' },
                { label: 'Items', right: true },
                { label: 'Paid by' },
                { label: 'Total', right: true },
                { label: 'Status' },
                { label: 'Cashier' },
              ]}
            >
              {shown.map((b) => (
                <Row key={b.id} selected={b.id === selected?.id} onOpen={() => setSelectedId(b.id)}>
                  <Cell>
                    <button type="button" className="font-mono text-[13px] whitespace-nowrap">
                      {billCode(b.billNo)}
                    </button>
                  </Cell>
                  <Cell className="whitespace-nowrap">
                    {view !== 'today' && `${formatDate(b.at)}, `}
                    {formatTime(b.at)}
                  </Cell>
                  <Cell>{b.customer?.name ?? 'Walk-in'}</Cell>
                  <Cell right>{b.lines.length}</Cell>
                  <Cell>
                    <span className="flex flex-wrap gap-1">
                      {paidWith(b).map(([key]) => (key === 'CARD' ? <Badge key={key} tone="blue">{cardName(b)}</Badge> : <Tag key={key} of={METHOD} value={key} />))}
                    </span>
                  </Cell>
                  <Cell right className="font-semibold">
                    {amount(cents(b.total))}
                  </Cell>
                  <Cell>
                    <Tag of={STATUS} value={b.status} />
                  </Cell>
                  <Cell>{b.cashier}</Cell>
                </Row>
              ))}
            </Table>
          </ListState>
        </div>
      </section>
      {selected && <BillPanel bill={selected} units={units} onAsk={setAsking} />}
      {asking && (
        <ReasonDialog
          title={asking === 'cancel' ? `Cancel bill ${billCode(selected.billNo)}?` : `Delete held bill ${billCode(selected.billNo)}?`}
          description={asking === 'cancel' ? `${rs(cents(selected.total))}. The items go back in stock.` : 'It stays in the history.'}
          confirm={asking === 'cancel' ? 'Cancel bill' : 'Delete held bill'}
          suggestions={asking === 'cancel' ? ['Customer changed their mind', 'Wrong item', 'Wrong weight', 'Wrong payment type'] : ['Customer left', 'Made by mistake']}
          onConfirm={confirm}
          onClose={() => setAsking(null)}
        />
      )}
    </div>
  );
}
