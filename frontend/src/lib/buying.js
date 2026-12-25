import { cents, centsText, grams, gramsText, lineCents, roundToRupee } from '@/lib/money';
import { daysLeft } from '@/lib/stock';
import { purchaseNo } from '@/lib/utils';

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

/** A supplier's bill, a credit bill, or money owed from before this system. */
export const billName = (b) => (b.grnNo ? purchaseNo(b.grnNo) : b.billNo ? `B-${b.billNo}` : 'Old debt');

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
  payNow: '', // CASH, BANK, or empty for later
  creditDays: undefined, // days to pay, only once changed: otherwise what the supplier usually gives
  photo: null, // of the supplier's bill, as a data URL
  bill: null, // what the AI read on the photo and is still to be settled: { total, supplierName (when it is not the supplier chosen), unknown }
  lines: [], // { key, itemId, qty, cost, cartons (qty and cost are per carton), expiryDate, batchNo, sellPrice (only once changed), ordered (thousandths, only from an order), fromBill }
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

/** Puts a line of the bill on `line`. What the bill does not say stays as it was. */
const fillLine = (line, read, item) => {
  const cartons = read.inCartons && Boolean(item.cartonQty);
  const qty = read.inCartons && !cartons ? null : read.qty; // cartons of nobody knows how many
  return {
    ...line,
    ...(qty && { qty: plainQty(Math.round(qty * 1000), cartons ? 'EACH' : item.unit), cartons }),
    ...(qty && read.lineTotal && { cost: centsText(Math.round((read.lineTotal * 100) / qty)) }),
    ...(read.expiryDate && { expiryDate: read.expiryDate }),
    ...(read.batchNo && { batchNo: read.batchNo }),
  };
};
const newLine = (read, item) => fillLine({ key: crypto.randomUUID(), itemId: item.id, qty: '', cost: '', cartons: false, expiryDate: '', fromBill: true }, read, item);

/** The purchase with what the AI read on its bill. `items` is a Map of what can be bought. */
export const fillFromBill = (form, read, items) => {
  const lines = [...form.lines];
  const unknown = [];
  const filled = new Set();
  for (const r of read.lines) {
    const item = items.get(r.itemId);
    if (!item) {
      unknown.push({ ...r, key: crypto.randomUUID() });
      continue;
    }
    const at = lines.findIndex((l) => l.itemId === item.id && !filled.has(l.key));
    if (at < 0) lines.push(newLine(r, item));
    else lines[at] = fillLine(lines[at], r, item);
    filled.add(lines.at(at).key); // -1 is the last one, which was just added
  }
  const supplierId = form.poId === null && read.supplierId ? String(read.supplierId) : form.supplierId;
  return {
    ...form,
    supplierId,
    creditDays: supplierId === form.supplierId ? form.creditDays : undefined,
    invoiceNo: read.invoiceNo || form.invoiceNo,
    receivedDate: read.date ?? form.receivedDate,
    bill: { total: read.total, unknown, supplierName: String(read.supplierId) === supplierId ? '' : read.supplierName },
    // A better photo of the bill: what only the photo before it gave is gone.
    lines: lines.filter((l) => !l.fromBill || filled.has(l.key)),
  };
};
/** Staff say which item an unknown line of the bill is. Without an item the line is left out. */
export const placeUnknown = (form, key, item) => ({
  ...form,
  bill: { ...form.bill, unknown: form.bill.unknown.filter((u) => u.key !== key) },
  lines: item ? [...form.lines, newLine(form.bill.unknown.find((u) => u.key === key), item)] : form.lines,
});
/** The bill asks for another amount than the lines make. A unit cost is in whole cents, so a little is only rounding. */
export const billDiffers = (form, total) => Boolean(form.bill?.total) && Math.abs(form.bill.total * 100 - total) > Math.max(100, total / 1000);

/** A purchase to enter again. `order` is the one it came on, as it was before the purchase is cancelled. */
export const fromPurchase = (purchase, items, order, photo) => {
  const orderedOf = (itemId) => {
    const line = order?.lines.find((l) => l.itemId === itemId);
    if (!line) return undefined;
    const came = purchase.lines.filter((l) => l.itemId === itemId).reduce((sum, l) => sum + grams(l.qty), 0);
    return Math.max(0, grams(line.qty) - grams(line.received) + came);
  };
  return {
    ...emptyDelivery(),
    supplierId: String(purchase.supplier.id),
    poId: purchase.poId,
    poNo: purchase.poNo,
    invoiceNo: purchase.invoiceNo,
    receivedDate: purchase.receivedDate,
    creditDays: String((new Date(purchase.dueDate) - new Date(purchase.receivedDate)) / 86_400_000),
    photo,
    lines: purchase.lines.map((l) => {
      const { unit, cartonQty } = items.get(l.itemId) ?? {};
      const [qty, cost, total] = [grams(l.qty), cents(l.cost), cents(l.total)];
      // Typed in cartons when the rounded unit cost does not give the exact total.
      const cartons = Boolean(cartonQty) && lineCents(cost, qty) !== total;
      return {
        key: crypto.randomUUID(),
        itemId: l.itemId,
        qty: cartons ? plainQty(qty / cartonQty, 'EACH') : plainQty(qty, unit),
        cost: centsText(cartons ? Math.round((total * 1000 * cartonQty) / qty) : cost),
        cartons,
        expiryDate: l.expiryDate ?? '',
        batchNo: l.batchNo,
        ordered: orderedOf(l.itemId),
      };
    }),
  };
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
