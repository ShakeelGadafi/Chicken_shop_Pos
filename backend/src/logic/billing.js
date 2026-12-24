import { Prisma } from '@prisma/client';

const { Decimal } = Prisma;
const HALF_UP = Decimal.ROUND_HALF_UP;

export const lineTotal = (qty, price) => new Decimal(qty).mul(price).toDecimalPlaces(2, HALF_UP);

/** The bill is charged in whole rupees. `rounding` keeps the difference, so reports still add up. */
export const billTotals = (lineTotals, discount) => {
  const subtotal = lineTotals.reduce((sum, t) => sum.add(t), new Decimal(0));
  const exact = subtotal.sub(discount);
  const total = exact.toDecimalPlaces(0, HALF_UP);
  return { subtotal, discount: new Decimal(discount), rounding: total.sub(exact), total };
};

/** For messages and the activity log: Rs. 1,500.00 */
export const rs = (value) => `Rs. ${new Decimal(value).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',')}`;
