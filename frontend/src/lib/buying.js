import { amount, cents, centsText, grams, gramsText, lineCents, roundToRupee } from '@/lib/money';
import { daysLeft } from '@/lib/stock';
import { billCode } from '@/lib/till';
import { formatDate, formatTime } from '@/lib/utils';

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' });
export const todayText = () => today.format(new Date());

/** For an input box: whole numbers without decimals */
export const plainQty = (value, unit) => (unit === 'KG' ? gramsText(value) : String(value / 1000));

/** A delivery line typed in cartons is turned into units: [quantity in thousandths, cost of one in cents]. */
export const inUnits = (line, item) => {
  const size = (line.cartons && item?.cartonQty) || 1;
  return [grams(line.qty) * size, Math.round(cents(line.cost) / size)];
};
/** The usual cost of a carton. A unit cost was rounded to a cent, so the carton comes back to the nearest rupee it could be. */
export const cartonCost = (unitCost, size) => {
  const rupee = roundToRupee(unitCost * size);
  return Math.abs(rupee - unitCost * size) <= size / 2 ? rupee : unitCost * size;
};

export const orderTotal = (order) => order.lines.reduce((sum, l) => sum + lineCents(cents(l.cost), grams(l.qty)), 0);
/** What has not come yet */
export const remaining = (line) => Math.max(0, grams(line.qty) - grams(line.received));

/** [tone, text] */
export const dueBadge = (bill) => {
  const days = daysLeft(bill.dueDate);
  if (days < 0) return ['red', days === -1 ? '1 day late' : `${-days} days late`];
  if (days === 0) return ['red', 'Due today'];
  if (days <= 3) return ['amber', days === 1 ? 'Due tomorrow' : `Due in ${days} days`];
  return ['plain', `Due in ${days} days`];
};

/** A supplier's bill, a credit bill, a returned cheque, or money owed from before this system. */
export const billName = (b) => (b.grnNo ? `Purchase ${b.grnNo}` : b.returnedCheque ? `Returned cheque ${b.returnedCheque}` : b.billNo ? billCode(b.billNo) : 'Old debt');

const PAID_BY = { CASH: 'Cash', BANK: 'Bank transfer', CHEQUE: 'Cheque', PARTY_CHEQUE: 'Customer cheque' };
/** What a supplier receipt says, as groups of [label, value, strong]. One payment, or all parts of a split one. For the paper and for the text. */
export const supplierReceipt = ({ payments, owesNow, copy }) => {
  const [first] = payments;
  const paidFor = new Map();
  for (const a of payments.flatMap((p) => p.paidFor)) {
    const name = [billName(a), a.invoiceNo && `Invoice ${a.invoiceNo}`].filter(Boolean).join(', ');
    paidFor.set(name, (paidFor.get(name) ?? 0) + cents(a.amount));
  }
  return [
    [
      [`Payment ${payments.map((p) => p.paymentNo).join(', ')}${copy ? ' (copy)' : ''}`],
      ['Date', `${formatDate(first.at)} ${formatTime(first.at)}`],
      ['Supplier', first.supplier.name],
      ['Paid by', first.user],
    ],
    [['PAID Rs.', amount(payments.reduce((sum, p) => sum + cents(p.amount), 0)), true]],
    payments.flatMap((p) =>
      [
        [PAID_BY[p.method], amount(cents(p.amount))],
        p.chequeNo && ['Cheque no', p.chequeNo],
        p.chequeBank && ['Bank', p.chequeBank],
        p.chequeDate && ['Cheque date', formatDate(p.chequeDate)],
        p.chequeOf && ['Cheque of', p.chequeOf],
      ].filter(Boolean),
    ),
    [['Paid for'], ...[...paidFor].map(([name, value]) => [name, amount(value)])],
    // Not on a copy: more may have been bought or paid since.
    owesNow === undefined ? [] : [['Still to pay Rs.', amount(cents(owesNow)), true]],
  ].filter((group) => group.length);
};
export const supplierReceiptText = (receipt, shop) =>
  [
    [shop.shopName, shop.address, shop.phone].filter(Boolean).join('\n'),
    'PAYMENT TO SUPPLIER',
    ...supplierReceipt(receipt).map((group) => group.map(([label, value]) => (value === undefined ? label : `${label}: ${value}`.replace(' Rs.: ', ': Rs. '))).join('\n')),
  ].join('\n\n');

/** Oldest bill first, the same as the backend does it. */
export const splitPayment = (bills, amount) => {
  let left = amount;
  return bills.map((b) => {
    const part = Math.min(left, cents(b.left));
    left -= part;
    return { bill: b, part, clears: part > 0 && part === cents(b.left) };
  });
};

// The delivery being entered. Kept in the tab, so serving a customer in between does not lose it.
const KEY = 'delivery';
export const emptyDelivery = () => ({
  requestId: crypto.randomUUID(), // the backend uses this to never receive one delivery twice
  supplierId: '',
  poId: null,
  poNo: null,
  invoiceNo: '',
  receivedDate: todayText(),
  payNow: '', // CASH, BANK, CHEQUE, or empty for later
  chequeNo: '',
  chequeBank: '',
  chequeDate: '',
  creditDays: undefined, // days to pay, only once changed: otherwise what the supplier usually gives
  photo: null, // of the supplier's bill, as a data URL
  lines: [], // { key, itemId, qty, cost, cartons (qty and cost are per carton), expiryDate, batchNo, sellPrice (only once changed), ordered (thousandths, only from an order) }
});
export const readDelivery = () => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY)) ?? emptyDelivery();
  } catch {
    return emptyDelivery();
  }
};
export const writeDelivery = (delivery) => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(delivery));
  } catch {
    sessionStorage.setItem(KEY, JSON.stringify({ ...delivery, photo: null })); // no room for the photo; the typing matters more
  }
};

export const fromOrder = (order, items) => ({
  ...emptyDelivery(),
  supplierId: String(order.supplier.id),
  poId: order.id,
  poNo: order.poNo,
  lines: order.lines
    .filter((l) => remaining(l) > 0)
    .map((l) => ({
      key: crypto.randomUUID(),
      itemId: l.itemId,
      qty: plainQty(remaining(l), items.get(l.itemId)?.unit),
      cost: centsText(cents(l.cost)),
      expiryDate: '',
      ordered: remaining(l),
    })),
});
