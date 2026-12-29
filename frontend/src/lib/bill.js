import { useState } from 'react';
import { cents, grams, lineCents, roundToRupee } from '@/lib/money';
import { isWholesale } from '@/lib/till';

// The bill being made. Kept in the tab, so a reload or a look at another page does not lose it.
const key = () => (isWholesale() ? 'bill-wholesale' : 'bill');

export const CARDS = { VISA: 'Visa', MASTER: 'Master', AMEX: 'Amex', OTHER: 'Other' };
/** "Visa 1234". Card bills from before this was asked have only "Card". */
export const cardName = (bill) => (bill.cardType ? `${bill.cardType === 'OTHER' ? 'Other card' : CARDS[bill.cardType]} ${bill.cardLast4}` : 'Card');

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
