import { Prisma } from '@prisma/client';

const { Decimal } = Prisma;

/** The same as purchaseNo in frontend/src/lib/utils.js. */
export const purchaseNo = (no) => `Pu ${String(no).padStart(4, '0')}`;

/** lines: [{ item_id, qty }], received: Map of item id → quantity on deliveries that still stand */
export const orderStatus = (lines, received) => {
  const got = (l) => new Decimal(received.get(l.item_id) ?? 0);
  if (lines.every((l) => got(l).gte(l.qty))) return 'RECEIVED';
  return lines.some((l) => got(l).gt(0)) ? 'PART_RECEIVED' : 'SENT';
};

/** Clears bills in the order given: [{ id, left }] → [{ id, amount }]. The caller checks there is enough owed. */
export const allocate = (bills, amount) => {
  let left = new Decimal(amount);
  const parts = [];
  for (const bill of bills) {
    const part = Decimal.min(left, bill.left);
    if (part.gt(0)) parts.push({ id: bill.id, amount: part });
    left = left.sub(part);
  }
  return parts;
};

export const paidStatus = (amount, paid) => (paid.isZero() ? 'UNPAID' : paid.gte(amount) ? 'PAID' : 'PARTIAL');
