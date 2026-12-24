import { Prisma } from '@prisma/client';

const { Decimal } = Prisma;
const ZERO = new Decimal(0);

/**
 * whole: { system, weighed, cost }, parts: [{ id, system, weighed, sellPrice }]
 * `made` and `costs` are Maps by part id. `costs` has only the parts whose cost is now known.
 */
export const reconcile = ({ whole, parts }) => {
  const used = new Decimal(whole.system).sub(whole.weighed);
  const made = new Map(parts.map((p) => [p.id, new Decimal(p.weighed).sub(p.system)]));
  const totalMade = [...made.values()].reduce((sum, qty) => sum.add(qty), ZERO);
  const loss = used.sub(totalMade);
  const wrong = loss.isNegative() || used.isNegative();
  const lossPct = used.gt(0) ? loss.div(used).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP) : null;

  // The cost of the chicken used is shared by selling price, so breast carries more of it than back.
  const real = parts.filter((p) => made.get(p.id).gt(0));
  const value = real.reduce((sum, p) => sum.add(made.get(p.id).mul(p.sellPrice)), ZERO);
  const share = !wrong && used.gt(0) && value.gt(0) ? used.mul(whole.cost).div(value) : null;
  const costs = new Map(share ? real.map((p) => [p.id, share.mul(p.sellPrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)]) : []);
  return { used, made, totalMade, loss, lossPct, wrong, costs };
};
