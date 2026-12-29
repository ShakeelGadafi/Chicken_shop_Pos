import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useItems, useSettings } from '@/lib/queries';
import { reportGroups } from '@/lib/dayEnd';
import { cardName, CARDS, paymentLines } from '@/lib/bill';
import { billName, orderTotal, supplierReceipt } from '@/lib/buying';
import { amount, cents, grams, lineCents, lineQuantity, quantity } from '@/lib/money';
import { billCode } from '@/lib/till';
import { formatDate, formatTime } from '@/lib/utils';

// Sent through the window: a variable of this file would be a different one after a live update, and Print would do nothing.
const show = (job) => window.dispatchEvent(new CustomEvent('print-paper', { detail: job }));
/** Prints a bill. In the shop Chrome sends it straight to the 80mm printer. */
export const printReceipt = (bill, { copy = false } = {}) => show({ bill, copy });
export const printPayment = (payment, { copy = false } = {}) => show({ payment, copy });
/** { payments, owesNow, copy } */
export const printSupplierPayment = (supplierPayment) => show({ supplierPayment });
export const printStatement = (statement) => show({ statement });
export const printOrder = (order) => show({ order });
/** Finished card bills, to check against the card machine. */
export const printCards = (cards) => show({ cards });
/** A daily or monthly report: { title, name, bills, groups: [title, [{ label, value (cents), strong }]] } */
export const printPeriod = (period) => show({ period });
export const printReport = (report, { copy = false } = {}) => show({ report, copy });

const Line = ({ label, value, strong }) => (
  <p className={strong ? 'mt-1 flex justify-between text-[16px] font-bold' : 'flex justify-between'}>
    <span>{label}</span>
    <span>{value}</span>
  </p>
);

const BillLines = ({ bill, copy, items }) => (
  <>
    <Line label={`Bill ${billCode(bill.billNo)}${copy ? ' (copy)' : ''}`} value={`${formatDate(bill.at)} ${formatTime(bill.at)}`} />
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
    {bill.method !== 'CASH' && paymentLines(bill).map(([label, value]) => <Line key={label} label={label} value={value} />)}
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
    <Line strong label="About Rs." value={amount(orderTotal(order))} />
  </>
);

const PAID_BY = { CASH: 'Cash', CARD: 'Card', BANK: 'Bank transfer', CHEQUE: 'Cheque' };
const PaymentLines = ({ payment, copy }) => (
  <>
    <Line label={`Payment ${payment.paymentNo}${copy ? ' (copy)' : ''}`} value={`${formatDate(payment.at)} ${formatTime(payment.at)}`} />
    <Line label={`Received by: ${payment.user}`} />
    <Line label={`Customer: ${payment.customer.name}`} />
    <hr />
    <Line strong label="PAID Rs." value={amount(cents(payment.amount))} />
    <Line label="By" value={PAID_BY[payment.method]} />
    {payment.chequeNo && (
      <>
        <Line label="Cheque no" value={payment.chequeNo} />
        <Line label="Bank" value={payment.chequeBank} />
        <Line label="Cheque date" value={formatDate(payment.chequeDate)} />
        {payment.chequeOwner && <Line label="Cheque of" value={payment.chequeOwner} />}
      </>
    )}
    <hr />
    {payment.paidFor.map((a, i) => (
      <Line key={i} label={billName(a)} value={amount(cents(a.amount))} />
    ))}
    {/* Not on a copy: more may have been bought or paid since. */}
    {payment.owesNow && <Line strong label="Still to pay Rs." value={amount(cents(payment.owesNow))} />}
  </>
);

const SupplierPaymentLines = ({ receipt }) => (
  <>
    <Line strong label="Payment to supplier" />
    {supplierReceipt(receipt).map((group, i) => (
      <div key={i}>
        {i > 0 && <hr />}
        {group.map(([label, value, strong], n) => (
          <Line key={n} label={label} value={value} strong={strong} />
        ))}
      </div>
    ))}
    <hr />
    <p className="mt-8">Signature of supplier: ....................</p>
  </>
);

const StatementLines = ({ statement }) => (
  <>
    <Line strong label="Statement" value={formatDate(new Date())} />
    <Line label={`Customer: ${statement.customer.name}`} />
    <hr />
    <Line label={`To pay before ${formatDate(statement.from)}`} value={amount(statement.before)} />
    {statement.rows.map((r) => (
      <div key={r.key} className="mb-1">
        <p>{formatDate(r.date)}</p>
        <Line label={r.name} value={amount(r.change)} />
      </div>
    ))}
    <hr />
    <Line strong label="To pay now Rs." value={amount(statement.owes)} />
  </>
);

const sum = (bills) => amount(bills.reduce((total, b) => total + cents(b.cardAmount), 0));
const CardLines = ({ cards: { title, bills } }) => (
  <>
    <Line strong label="Card sales" value={title} />
    <Line label="Printed" value={`${formatDate(new Date())} ${formatTime(new Date())}`} />
    <hr />
    {bills.map((b) => (
      <div key={b.id} className="mb-1">
        <Line label={`${billCode(b.billNo)}  ${cardName(b)}`} value={amount(cents(b.cardAmount))} />
        <p>
          {formatDate(b.at)} {formatTime(b.at)}
        </p>
      </div>
    ))}
    <hr />
    {[...Object.keys(CARDS), null].map((type) => {
      const same = bills.filter((b) => b.cardType === type);
      return same.length > 0 && <Line key={type} label={`${CARDS[type] ?? 'Type not saved'} (${same.length})`} value={sum(same)} />;
    })}
    <Line strong label={`TOTAL Rs. (${bills.length})`} value={sum(bills)} />
  </>
);

const ReportLines = ({ report, copy }) => (
  <>
    <Line strong label={`${report.till === 'WHOLESALE' ? 'Wholesale day report' : 'Day report'}${copy ? ' (copy)' : ''}`} />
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

const PeriodLines = ({ period: { title, name, bills, groups } }) => (
  <>
    <Line strong label={title} />
    <Line label={name} value={`${bills} ${bills === 1 ? 'bill' : 'bills'}`} />
    {groups.map(([group, rows]) => (
      <div key={group}>
        <hr />
        <p className="font-bold">{group}</p>
        {rows.filter((r) => r.strong || r.value).map((r) => (
          <Line key={r.label} label={r.label} value={amount(r.value)} strong={r.strong} />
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
    const print = (event) => setJob(event.detail);
    window.addEventListener('print-paper', print);
    return () => window.removeEventListener('print-paper', print);
  }, []);
  useEffect(() => {
    if (job) window.print();
  }, [job]);

  if (!job || !settings.data) return null;
  const { bill, copy, order, payment, statement, report, period, cards, supplierPayment } = job;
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
      {supplierPayment && <SupplierPaymentLines receipt={supplierPayment} />}
      {statement && <StatementLines statement={statement} />}
      {cards && <CardLines cards={cards} />}
      {report && <ReportLines report={report} copy={copy} />}
      {period && <PeriodLines period={period} />}
      {bill && <BillLines bill={bill} copy={copy} items={byId} />}
      <hr />
      {!order && !report && !period && !cards && !supplierPayment && <p className="text-center">{shop.receiptFooter}</p>}
    </div>,
    document.body,
  );
}
