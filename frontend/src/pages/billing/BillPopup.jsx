import { Printer } from 'lucide-react';
import { ItemPhoto } from '@/components/ItemPhoto';
import { printReceipt } from '@/components/Receipt';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { cardName } from '@/lib/bill';
import { amount, cents, grams, lineQuantity, rs } from '@/lib/money';
import { billCode } from '@/lib/till';
import { formatDate, formatTime } from '@/lib/utils';

const Sum = ({ label, value }) => (
  <p className="flex justify-between">
    <span>{label}</span>
    <span className="tabular-nums">{value}</span>
  </p>
);

/** The finished bill, large enough to show the customer. Enter goes on to the next one. */
export function BillPopup({ bill, items, onClose, returnFocus }) {
  const byId = new Map(items.map((i) => [i.id, i]));
  return (
    <Modal
      title={`Bill ${billCode(bill.billNo)} finished`}
      description={`${bill.customer?.name ?? 'Walk-in customer'}, ${formatDate(bill.at)}, ${formatTime(bill.at)}`}
      onClose={onClose}
      onCloseAutoFocus={returnFocus}
      className="w-[800px]"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_250px] items-start gap-6 text-base">
        <ul className="max-h-[calc(100vh-9rem)] divide-y divide-line overflow-y-auto border-y border-line">
          {bill.lines.map((l) => (
            <li key={l.id} className="flex items-center gap-3 py-1.5">
              {byId.has(l.itemId) && <ItemPhoto item={byId.get(l.itemId)} className="size-10 shrink-0 rounded-md" />}
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{l.name}</span>
                <span className="text-muted">
                  {lineQuantity(grams(l.qty), byId.get(l.itemId)?.unit)} x {amount(cents(l.price))}
                </span>
              </span>
              <span className="text-lg font-bold tabular-nums">{amount(cents(l.total))}</span>
            </li>
          ))}
        </ul>
        <div className="space-y-4">
          {bill.method === 'CASH' && (
            <p className="rounded-lg bg-good-tint p-4 font-bold text-good">
              Change to give <span className="block text-3xl tabular-nums">{rs(cents(bill.changeGiven))}</span>
            </p>
          )}
          <div className="space-y-1">
            {cents(bill.discount) > 0 && <Sum label="Discount" value={`-${amount(cents(bill.discount))}`} />}
            {cents(bill.rounding) !== 0 && <Sum label="Rounding" value={amount(cents(bill.rounding))} />}
            <p className="font-bold">
              Total <span className="block text-3xl tabular-nums">{rs(cents(bill.total))}</span>
            </p>
            {bill.method === 'CASH' && <Sum label="Cash received" value={amount(cents(bill.cashReceived))} />}
            {bill.method === 'CARD' && <Sum label={cardName(bill)} value={amount(cents(bill.total))} />}
            {bill.method === 'CREDIT' && (
              <>
                <Sum label="Paid now" value={amount(cents(bill.paidNow))} />
                <Sum label="On credit" value={amount(cents(bill.creditAmount))} />
              </>
            )}
          </div>
          <div className="space-y-2">
            <Button autoFocus size="lg" className="w-full" onClick={onClose}>
              Next customer (Enter)
            </Button>
            <Button variant="outline" size="lg" className="w-full" onClick={() => printReceipt(bill)}>
              <Printer size={18} aria-hidden /> Print
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
