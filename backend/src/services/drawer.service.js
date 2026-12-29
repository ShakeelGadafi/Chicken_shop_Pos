import { Prisma } from '@prisma/client';
import { rs } from '../logic/billing.js';
import { expectedCash } from '../logic/cash.js';
import { AppError } from '../middleware/error.js';
import { logActivity } from './activity.service.js';

const ZERO = new Prisma.Decimal(0);

/** What went in and out of the drawer. Cancelled bills and payments are left out: their cash went back. */
export const drawer = async (tx, day) => {
  const sum = async (model, field, where) => (await tx[model].aggregate({ where: { day_id: day.id, ...where }, _sum: { [field]: true } }))._sum[field] ?? ZERO;
  const sale = { kind: 'SALE', status: 'PAID' };
  const cash = {
    opening: day.opening_cash,
    cashBills: await sum('bill', 'cash_amount', { ...sale, method: { not: 'CREDIT' } }),
    paidNow: await sum('bill', 'cash_amount', { ...sale, method: 'CREDIT' }),
    customerPayments: await sum('customerPayment', 'amount', { status: 'ACTIVE', into_drawer: true }),
    cashIn: await sum('cashMove', 'amount', { direction: 'IN', reason: { not: 'OWNER' } }),
    cashOut: await sum('cashMove', 'amount', { direction: 'OUT', reason: { not: 'OWNER' } }),
    ownerIn: await sum('cashMove', 'amount', { direction: 'IN', reason: 'OWNER' }),
    ownerOut: await sum('cashMove', 'amount', { direction: 'OUT', reason: 'OWNER' }),
    supplierPayments: await sum('supplierPayment', 'amount', { status: 'ACTIVE', from_drawer: true }),
  };
  return { ...cash, expected: expectedCash(cash) };
};

/**
 * Call before cash leaves the drawer of the open day: the drawer can never go below zero.
 * If the cash is not enough, the screen asks for the owner's cash and sends the request again with the header X-Owner-Cash.
 * That cash is then saved with the payment. Returns what `authorize` must also ask for: only the owner can say it was given.
 */
export const takeCash = async (req, tx, day, amount) => {
  const { expected } = await drawer(tx, day);
  const given = req.get('X-Owner-Cash');
  if (given !== undefined && !(/^\d{1,9}(\.\d{1,2})?$/.test(given) && Number(given) > 0)) throw new AppError(400, 'INVALID', 'Check the cash of the owner.');
  const short = new Prisma.Decimal(amount).sub(expected).sub(given ?? 0);
  if (short.gt(0)) {
    // Not part of tx, which is undone now. The owner can see who tried, because the answer shows what is in the drawer.
    await logActivity({ userId: req.user.id, action: 'cash_not_enough', summary: `Not enough cash in the drawer to pay out ${rs(amount)}` });
    throw new AppError(409, 'NEEDS_OWNER_CASH', 'Not enough cash in the drawer. Pay less, pay another way, or ask the owner for cash.', { inDrawer: expected, amount, short: short.add(given ?? 0) });
  }
  if (!given) return [];
  const summary = `The owner put ${rs(given)} in the drawer`;
  await tx.cashMove.create({ data: { day_id: day.id, direction: 'IN', reason: 'OWNER', amount: given, user_id: req.user.id } });
  await logActivity({ userId: req.user.id, action: 'cash_move', summary }, tx);
  return [{ action: 'money.cash_out', summary, overLimit: true }];
};
