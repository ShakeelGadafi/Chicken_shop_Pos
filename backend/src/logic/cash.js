import { Prisma } from '@prisma/client';

const { Decimal } = Prisma;

/** Rupee notes and coins */
export const DENOMINATIONS = [5000, 2000, 1000, 500, 100, 50, 20, 10, 5, 2, 1];

/** { 5000: 2, 100: 7 } → 10700 */
export const countedTotal = (counts) =>
  Object.entries(counts).reduce((sum, [value, pieces]) => sum.add(new Decimal(value).mul(pieces)), new Decimal(0));

export const expectedCash = (c) =>
  c.opening.add(c.cashBills).add(c.paidNow).add(c.customerPayments).add(c.cashIn).add(c.ownerIn).sub(c.cashOut).sub(c.ownerOut).sub(c.supplierPayments);
