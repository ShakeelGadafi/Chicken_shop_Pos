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
import { Modal } from '@/components/ui/modal';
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

function BillDetails({ bill, units, onAsk, onBringBack, onClose }) {
  const { day } = useOutletContext();
  const isHeld = bill.status === 'HELD';
  return (
    <Modal
      title={
        <span className="flex items-center gap-2">
          Bill {billCode(bill.billNo)} <Tag of={STATUS} value={bill.status} />
        </span>
      }
      description={`${formatDate(bill.at)}, ${formatTime(bill.at)}. ${bill.customer?.name ?? 'Walk-in'}, served by ${bill.cashier}`}
      onClose={onClose}
      className="w-[760px]"
    >
      {bill.cancelReason && <p className="mb-4 rounded-md bg-danger-tint p-3 text-[13px] text-danger">Cancelled: {bill.cancelReason}</p>}
      {/* Each side scrolls on its own, so the total and the buttons stay in sight. */}
      <div className="grid grid-cols-[minmax(0,1fr)_280px] items-start gap-6">
        <ul className="max-h-[calc(100vh-17rem)] divide-y divide-line overflow-y-auto border-y border-line">
          {bill.lines.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-3 py-2">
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
        <div className="max-h-[calc(100vh-17rem)] overflow-y-auto">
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
      </div>
      <div className="mt-5 flex justify-end gap-2">
        {isHeld ? (
          <>
            <Button variant="outline" size="lg" className="mr-auto" onClick={() => onAsk('discard')}>
              Delete
            </Button>
            <Button size="lg" onClick={onBringBack}>
              Bring back
            </Button>
          </>
        ) : (
          <>
            {bill.status === 'PAID' && bill.dayId === day.id && (
              <Button variant="outline" size="lg" className="mr-auto text-danger" onClick={() => onAsk('cancel')}>
                Cancel bill
              </Button>
            )}
            <ShareBill bill={bill} />
            <Button variant="outline" size="lg" onClick={() => printReceipt(bill, { copy: true })}>
              <Printer size={16} aria-hidden />
              Reprint
            </Button>
          </>
        )}
      </div>
    </Modal>
  );
}

export function Bills({ view }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const bills = useBills(view);
  const items = useItems();
  const [query, setQuery] = useState('');
  const [method, setMethod] = useState('all');
  const [card, setCard] = useState('all'); // used while method is CARD
  const [openId, setOpenId] = useState(null);
  const [asking, setAsking] = useState(null); // 'cancel' | 'discard', in place of the open bill

  const all = bills.data ?? [];
  const text = query.trim().toLowerCase();
  const ofCard = (b) => paidBy(b, 'CARD') && (card === 'all' || b.cardType === card);
  const shown = all.filter(
    (b) =>
      (method === 'all' || (method === 'CARD' ? ofCard(b) : paidBy(b, method))) &&
      `${billCode(b.billNo)} ${paidWith(b).map(([, name]) => name).join(' ')} ${b.chequeBank ?? ''} ${b.chequeOwner ?? ''} ${b.customer?.name ?? 'walk-in'} ${b.customer?.phone ?? ''}`.toLowerCase().includes(text),
  );
  const open = all.find((b) => b.id === openId);
  const units = new Map(items.data?.map((i) => [i.id, i.unit]));
  const soldCards = shown.filter((b) => b.status === 'PAID');
  const sold = (method === 'CARD' ? soldCards : all).filter((b) => b.status === 'PAID').reduce((sum, b) => sum + cents(method === 'CARD' ? b.cardAmount : b.total), 0);

  const bringBack = (bill) => {
    const present = readBill();
    if (present.lines.length && present.heldId !== bill.id) {
      return toast.error('There is an unfinished bill at the counter. Pay, hold or clear it first.');
    }
    writeBill(fromHeld(bill));
    navigate('/billing');
  };

  const confirm = async (reason) => {
    await api.post(`/bills/${open.id}/${asking}`, { reason });
    if (asking === 'cancel') {
      const cheque = cents(open.chequeAmount) > 0 ? ` Give back ${chequeName(open).toLowerCase()}.` : '';
      const back = cents(open.cashAmount);
      toast.success(`Bill ${billCode(open.billNo)} cancelled.${back ? ` Give back ${rs(back)} in cash.` : ''}${cheque}`, { duration: 15_000 });
    } else {
      if (readBill().heldId === open.id) writeBill(emptyBill());
      toast.success(`Held bill ${billCode(open.billNo)} deleted`);
    }
    setAsking(null);
    setOpenId(null);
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
                ...(view === 'held' ? [{ label: '' }] : []),
              ]}
            >
              {shown.map((b) => (
                <Row key={b.id} onOpen={() => setOpenId(b.id)}>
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
                  {view === 'held' && (
                    <Cell className="py-1">
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`Bring back bill ${billCode(b.billNo)}`}
                        onClick={(e) => {
                          e.stopPropagation(); // else the row also opens the bill
                          bringBack(b);
                        }}
                      >
                        Bring back
                      </Button>
                    </Cell>
                  )}
                </Row>
              ))}
            </Table>
          </ListState>
        </div>
      </section>
      {open && !asking && <BillDetails bill={open} units={units} onAsk={setAsking} onBringBack={() => bringBack(open)} onClose={() => setOpenId(null)} />}
      {open && asking && (
        <ReasonDialog
          title={asking === 'cancel' ? `Cancel bill ${billCode(open.billNo)}?` : `Delete held bill ${billCode(open.billNo)}?`}
          description={asking === 'cancel' ? `${rs(cents(open.total))}. The items go back in stock.` : 'It stays in the history.'}
          confirm={asking === 'cancel' ? 'Cancel bill' : 'Delete held bill'}
          suggestions={asking === 'cancel' ? ['Customer changed their mind', 'Wrong item', 'Wrong weight', 'Wrong payment type'] : ['Customer left', 'Made by mistake']}
          onConfirm={confirm}
          onClose={() => setAsking(null)}
        />
      )}
    </div>
  );
}
