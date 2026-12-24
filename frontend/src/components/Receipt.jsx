import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useItems, useSettings } from '@/lib/queries';
import { reportGroups } from '@/lib/dayEnd';
import { billName, orderTotal } from '@/lib/buying';
import { amount, cents, grams, lineCents, lineQuantity, quantity } from '@/lib/money';
import { formatDate, formatTime } from '@/lib/utils';

let show = () => {};
/** Prints a bill. In the shop Chrome sends it straight to the 80mm printer. */
export const printReceipt = (bill, { copy = false } = {}) => show({ bill, copy });
export const printPayment = (payment, { copy = false } = {}) => show({ payment, copy });
export const printStatement = (statement) => show({ statement });
export const printOrder = (order) => show({ order });
export const printReport = (report, { copy = false } = {}) => show({ report, copy });

const Line = ({ label, value, strong }) => (
  <p className={strong ? 'mt-1 flex justify-between text-[16px] font-bold' : 'flex justify-between'}>
    <span>{label}</span>
    <span>{value}</span>
  </p>
);

const BillLines = ({ bill, copy, items }) => (
  <>
    <Line label={`Bill B-${bill.billNo}${copy ? ' (copy)' : ''}`} value={`${formatDate(bill.at)} ${formatTime(bill.at)}`} />
    <Line label={`Cashier: ${bill.cashier}`} />
    {bill.customer && <Line label={`Customer: ${bill.customer.name}`} />}
    {bill.status === 'CANCELLED' && <p className="text-center text-[16px] font-bold">CANCELLED</p>}
    <hr />
    {bill.lines.map((line) => (
      <div key={line.id} className="mb-1">
        <p>{line.name}</p>
        <Line label={`${lineQuantity(grams(line.qty), items.get(line.itemId)?.unit)} x ${amount(cents(line.price))}`} value={amount(cents(line.total))} />
      </div>
    ))}
    <hr />
    <Line label="Subtotal" value={amount(cents(bill.subtotal))} />
    {cents(bill.discount) > 0 && <Line label="Discount" value={`-${amount(cents(bill.discount))}`} />}
    {cents(bill.rounding) !== 0 && <Line label="Rounding" value={amount(cents(bill.rounding))} />}
    <Line strong label="TOTAL Rs." value={amount(cents(bill.total))} />
    {bill.method === 'CASH' && (
      <>
        <Line label="Cash" value={amount(cents(bill.cashReceived))} />
        <Line label="Change" value={amount(cents(bill.changeGiven))} />
      </>
    )}
    {bill.method === 'CARD' && <Line label="Paid by card" value={amount(cents(bill.total))} />}
    {bill.method === 'CREDIT' && (
      <>
        <Line label="Paid now" value={amount(cents(bill.paidNow))} />
        <Line label="On credit" value={amount(cents(bill.creditAmount))} />
        <Line label="Pay by" value={formatDate(bill.dueDate)} />
      </>
    )}
  </>
);

const OrderLines = ({ order, items }) => (
  <>
    <Line strong label={`Purchase order PO-${order.poNo}`} />
    <Line label={formatDate(order.at)} />
    <Line label={`To: ${order.supplier.name}`} value={order.supplier.phone} />
    {order.expectedDate && <Line label={`Deliver by: ${formatDate(order.expectedDate)}`} />}
    <hr />
    {order.lines.map((l) => (
      <div key={l.itemId} className="mb-1">
        <p>{items.get(l.itemId)?.name}</p>
        <Line label={`${quantity(grams(l.qty), items.get(l.itemId)?.unit)} x ${amount(cents(l.cost))}`} value={amount(lineCents(cents(l.cost), grams(l.qty)))} />
      </div>
    ))}
    <hr />
    <Line strong label="Estimated Rs." value={amount(orderTotal(order))} />
  </>
);

const PAID_BY = { CASH: 'Cash', CARD: 'Card', BANK: 'Bank transfer' };
const PaymentLines = ({ payment, copy }) => (
  <>
    <Line label={`Payment ${payment.paymentNo}${copy ? ' (copy)' : ''}`} value={`${formatDate(payment.at)} ${formatTime(payment.at)}`} />
    <Line label={`Received by: ${payment.user}`} />
    <Line label={`Customer: ${payment.customer.name}`} />
    <hr />
    <Line strong label="PAID Rs." value={amount(cents(payment.amount))} />
    <Line label="By" value={PAID_BY[payment.method]} />
    <hr />
    {payment.paidFor.map((a, i) => (
      <Line key={i} label={billName(a)} value={amount(cents(a.amount))} />
    ))}
    {/* Not on a copy: more may have been bought or paid since. */}
    {payment.owesNow && <Line strong label="Still owes Rs." value={amount(cents(payment.owesNow))} />}
  </>
);

const StatementLines = ({ statement }) => (
  <>
    <Line strong label="Statement" value={formatDate(new Date())} />
    <Line label={`Customer: ${statement.customer.name}`} />
    <hr />
    <Line label={`Owed before ${formatDate(statement.from)}`} value={amount(statement.before)} />
    {statement.rows.map((r) => (
      <div key={r.key} className="mb-1">
        <p>{formatDate(r.date)}</p>
        <Line label={r.name} value={amount(r.change)} />
      </div>
    ))}
    <hr />
    <Line strong label="Owes now Rs." value={amount(statement.owes)} />
  </>
);

const ReportLines = ({ report, copy }) => (
  <>
    <Line strong label={`Day report${copy ? ' (copy)' : ''}`} />
    <Line label={formatDate(report.businessDate)} />
    {reportGroups(report).map(([title, rows]) => (
      <div key={title}>
        <hr />
        <p className="font-bold">{title}</p>
        {rows.map(([label, value, strong]) => (
          <Line key={label} label={label} value={value} strong={strong} />
        ))}
      </div>
    ))}
  </>
);

/** Sits outside the app and is only visible on paper (see "print" in index.css). */
export function ReceiptPrinter() {
  const settings = useSettings();
  const items = useItems();
  const [job, setJob] = useState(null);

  useEffect(() => {
    show = setJob;
    return () => (show = () => {});
  }, []);
  useEffect(() => {
    if (job) window.print();
  }, [job]);

  if (!job || !settings.data) return null;
  const { bill, copy, order, payment, statement, report } = job;
  const shop = settings.data;
  const byId = new Map(items.data?.map((i) => [i.id, i]));

  return createPortal(
    <div id="receipt">
      <header className="text-center">
        <p className="text-[16px] font-bold">{shop.shopName}</p>
        <p>{shop.address}</p>
        <p>{shop.phone}</p>
      </header>
      <hr />
      {order && <OrderLines order={order} items={byId} />}
      {payment && <PaymentLines payment={payment} copy={copy} />}
      {statement && <StatementLines statement={statement} />}
      {report && <ReportLines report={report} copy={copy} />}
      {bill && <BillLines bill={bill} copy={copy} items={byId} />}
      <hr />
      {!order && !report && <p className="text-center">{shop.receiptFooter}</p>}
    </div>,
    document.body,
  );
}
