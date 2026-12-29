import { useState } from 'react';
import { amount, cents, grams, lineCents, lineQuantity, roundToRupee } from '@/lib/money';
import { billCode, isWholesale } from '@/lib/till';
import { formatDate, formatTime } from '@/lib/utils';

// The bill being made. Kept in the tab, so a reload or a look at another page does not lose it.
const key = () => (isWholesale() ? 'bill-wholesale' : 'bill');

export const CARDS = { VISA: 'Visa', MASTER: 'Master', AMEX: 'Amex', OTHER: 'Other' };
/** "Visa 1234". Card bills from before this was asked have only "Card". */
export const cardName = (bill) => (bill.cardType ? `${bill.cardType === 'OTHER' ? 'Other card' : CARDS[bill.cardType]} ${bill.cardLast4}` : 'Card');

export const chequeName = (bill) => `Cheque ${bill.chequeNo}`;
// Suggestions only: any bank can be typed.
export const BANKS = ['Bank of Ceylon', "People's Bank", 'Commercial Bank', 'Hatton National Bank', 'Sampath Bank', 'Seylan Bank', 'Nations Trust Bank', 'NDB Bank', 'DFCC Bank', 'Pan Asia Bank', 'Union Bank', 'National Savings Bank', 'Amana Bank', 'Cargills Bank'];

/** What a bill was paid with. A bill paid in parts has more than one: [[key, name, cents]] */
export const paidWith = (bill) =>
  [
    ['CASH', 'Cash', bill.cashAmount],
    ['CHEQUE', chequeName(bill), bill.chequeAmount],
    ['CARD', cardName(bill), bill.cardAmount],
    ['CREDIT', 'On credit', bill.creditAmount],
  ]
    .map(([key, name, value]) => [key, name, cents(value)])
    .filter(([, , value]) => value > 0);
/** The same as lines of [label, text], with the details of each part below it. */
export const paymentLines = (bill) => {
  const details = {
    // Bills from before the bank was asked do not have one.
    CHEQUE: () => [['Bank', bill.chequeBank], ['Cheque date', formatDate(bill.chequeDate)], ['Cheque from', bill.chequeOwner ?? bill.customer.name]].filter(([, value]) => value),
    CREDIT: () => [['Pay by', formatDate(bill.dueDate)]],
  };
  return paidWith(bill).flatMap(([key, name, value]) => [[name, amount(value)], ...(details[key]?.() ?? [])]);
};

/** The bill as text for a message, with the same facts as the paper one. */
export const billText = (bill, shop, items) => {
  const units = new Map(items.map((i) => [i.id, i.unit]));
  const money = (text) => amount(cents(text));
  return [
    shop.shopName,
    shop.address,
    shop.phone,
    '',
    `Bill ${billCode(bill.billNo)}, ${formatDate(bill.at)} ${formatTime(bill.at)}`,
    bill.customer && `Customer: ${bill.customer.name}`,
    bill.status === 'CANCELLED' && 'CANCELLED',
    '',
    ...bill.lines.map((l) => `${l.name}\n${lineQuantity(grams(l.qty), units.get(l.itemId))} x ${money(l.price)} = ${money(l.total)}`),
    '',
    cents(bill.discount) > 0 && `Discount: -${money(bill.discount)}`,
    cents(bill.rounding) !== 0 && `Rounding: ${money(bill.rounding)}`,
    `TOTAL: Rs. ${money(bill.total)}`,
    ...(bill.method === 'CASH' ? [['Cash', money(bill.cashReceived)], ['Change', money(bill.changeGiven)]] : paymentLines(bill)).map(([label, value]) => `${label}: ${value}`),
    '',
    shop.receiptFooter,
  ]
    .filter((line) => line || line === '')
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

/** The statement as text for a message, with the same facts as the paper one. */
export const statementText = ({ customer, from, before, rows, owes }, shop) =>
  [
    [shop.shopName, shop.address, shop.phone].filter(Boolean).join('\n'),
    `Statement, ${formatDate(new Date())}\nCustomer: ${customer.name}`,
    [`To pay before ${formatDate(from)}: ${amount(before)}`, ...rows.map((r) => `${formatDate(r.date)}\n${r.name}: ${amount(r.change)}`)].join('\n\n'),
    `TO PAY NOW: Rs. ${amount(owes)}`,
  ].join('\n\n');

/** 077 123 4567 as WhatsApp wants it: 94771234567. Empty when it is not a Sri Lankan number, and WhatsApp then asks who to send to. */
export const whatsAppNumber = (phone) => {
  const local = (phone ?? '').replace(/\D/g, '').replace(/^(?:0094|94|0)(?=\d{9}$)/, '');
  return local.length === 9 ? `94${local}` : '';
};

export const emptyBill = () => ({
  requestId: crypto.randomUUID(), // the backend uses this to never save one sale twice
  heldId: null,
  heldNo: null,
  customerId: null,
  discount: '',
  lines: [], // { key, itemId, qty (grams or units x 1000), price (cents, only when changed by hand) }
});

export const readBill = () => {
  try {
    return JSON.parse(sessionStorage.getItem(key())) ?? emptyBill();
  } catch {
    return emptyBill();
  }
};
export const writeBill = (bill) => sessionStorage.setItem(key(), JSON.stringify(bill));

export const useBill = () => {
  const [bill, setBill] = useState(readBill);
  const change = (update) => {
    const next = { ...bill, ...update };
    writeBill(next);
    setBill(next);
  };
  return [bill, change];
};

/** A held bill from the backend, back on the counter. */
export const fromHeld = (held) => ({
  ...emptyBill(),
  heldId: held.id,
  heldNo: held.billNo,
  customerId: held.customer?.id ?? null,
  discount: cents(held.discount) ? held.discount : '',
  lines: held.lines.map((l) => ({
    key: crypto.randomUUID(),
    itemId: l.itemId,
    qty: grams(l.qty),
    ...(l.originalPrice && { price: cents(l.price) }),
  })),
});

/** Lines with their item, price and total filled in. An item that was removed is dropped. */
export const priceBill = (bill, items) => {
  const byId = new Map(items.map((i) => [i.id, i]));
  const lines = bill.lines
    .filter((l) => byId.has(l.itemId))
    .map((l) => {
      const item = byId.get(l.itemId);
      const price = l.price ?? cents(item.sellPrice);
      return { ...l, item, price, changedPrice: l.price !== undefined, total: lineCents(price, l.qty) };
    });
  const subtotal = lines.reduce((sum, l) => sum + l.total, 0);
  const discount = cents(bill.discount || '0');
  const total = roundToRupee(subtotal - (discount ?? 0));
  return { lines, subtotal, discount, total, rounding: total - (subtotal - (discount ?? 0)) };
};
