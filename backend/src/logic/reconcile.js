import { Prisma } from '@prisma/client';

const { Decimal } = Prisma;

/** What the scale does not find is lost: bones, trimming, water. A negative loss is more chicken than the system has. */
export const reconcile = ({ system, weighed, sold }) => {
  const loss = new Decimal(system).sub(weighed);
  const used = loss.add(sold);
  const lossPct = used.gt(0) && !loss.isNegative() ? loss.div(used).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP) : null;
  return { loss, used, lossPct };
};
