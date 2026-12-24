import { cents, centsText, grams, gramsText, lineCents } from '@/lib/money';
import { daysLeft } from '@/lib/stock';

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' });
export const todayText = () => today.format(new Date());

/** For an input box: whole numbers without decimals */
export const plainQty = (value, unit) => (unit === 'KG' ? gramsText(value) : String(value / 1000));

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

/** A supplier's bill, a credit bill, or money owed from before this system. */
export const billName = (b) => (b.grnNo ? `GRN-${b.grnNo}` : b.billNo ? `B-${b.billNo}` : 'Opening balance');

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
  lines: [], // { key, itemId, qty, cost, expiryDate, ordered (thousandths, only from an order) }
});
export const readDelivery = () => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY)) ?? emptyDelivery();
  } catch {
    return emptyDelivery();
  }
};
export const writeDelivery = (delivery) => sessionStorage.setItem(KEY, JSON.stringify(delivery));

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
