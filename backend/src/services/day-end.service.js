import { Prisma } from '@prisma/client';
import { logger } from '../config/logger.js';
import { prisma } from '../config/prisma.js';
import { rs } from '../logic/billing.js';
import { countedTotal, expectedCash } from '../logic/cash.js';
import { RETAIL, tillLabel } from '../logic/till.js';
import { AppError } from '../middleware/error.js';
import { authorize } from '../middleware/permission.js';
import { logActivity } from './activity.service.js';
import { runBackup } from './backup.service.js';
import { lockOpenDay } from './day.service.js';
import { dayWeights, weighingState } from './reconcile.service.js';

const { Decimal } = Prisma;
const TX = { timeout: 30_000, maxWait: 10_000 };
const ZERO = new Decimal(0);
const REASON = { CHANGE: 'Change money', ICE: 'Ice', TRANSPORT: 'Transport', PAYMENT_CANCELLED: 'Payment cancelled', OTHER: 'Other' };

const toMove = (m) => ({
  id: m.id,
  direction: m.direction,
  reason: REASON[m.reason],
  amount: m.amount,
  note: m.note,
  at: m.created_at,
  user: m.user.name,
});
const withUser = { user: { select: { name: true } } };

export const listCashMoves = async (till) =>
  (await prisma.cashMove.findMany({ where: { day: { till, status: 'OPEN' } }, orderBy: { id: 'desc' }, include: withUser })).map(toMove);

export const moveCash = (req) =>
  prisma.$transaction(async (tx) => {
    const { requestId, direction, reason, amount, note } = req.body;
    const openDay = await lockOpenDay(tx, req.till);
    const done = await tx.cashMove.findUnique({ where: { request_id: requestId }, include: withUser });
    if (done) {
      if (done.amount.equals(amount) && done.direction === direction) return toMove(done);
      throw new AppError(409, 'ALREADY_SAVED', `This was already saved as ${rs(done.amount)}. Check the list.`);
    }
    const summary = `${tillLabel(req.till)}Cash ${direction.toLowerCase()} ${rs(amount)}, ${REASON[reason].toLowerCase()}${note && ` (${note})`}`;
    const allowedBy = await authorize(req, [{ action: 'money.cash_out', summary }], tx);
    await logActivity({ userId: req.user.id, action: 'cash_move', summary, allowedBy }, tx);
    return toMove(
      await tx.cashMove.create({
        data: { request_id: requestId, day_id: openDay.id, direction, reason, amount, note, user_id: req.user.id },
        include: withUser,
      }),
    );
  }, TX);

/** What went in and out of the drawer. Cancelled bills and payments are left out: their cash went back. */
const drawer = async (tx, day) => {
  const sum = async (model, field, where) => (await tx[model].aggregate({ where: { day_id: day.id, ...where }, _sum: { [field]: true } }))._sum[field] ?? ZERO;
  const sale = { kind: 'SALE', status: 'PAID' };
  const cash = {
    opening: day.opening_cash,
    cashBills: await sum('bill', 'cash_amount', { ...sale, method: { not: 'CREDIT' } }),
    paidNow: await sum('bill', 'cash_amount', { ...sale, method: 'CREDIT' }),
    customerPayments: await sum('customerPayment', 'amount', { status: 'ACTIVE', into_drawer: true }),
    cashIn: await sum('cashMove', 'amount', { direction: 'IN' }),
    cashOut: await sum('cashMove', 'amount', { direction: 'OUT' }),
    supplierPayments: await sum('supplierPayment', 'amount', { status: 'ACTIVE', from_drawer: true }),
  };
  return { ...cash, expected: expectedCash(cash) };
};

const findOpen = async (tx, till) => tx.day.findUnique({ where: { id: (await lockOpenDay(tx, till)).id }, include: { opener: true } });
/** The chicken and the stock belong to the shop: wholesale closes with its cash alone. */
const toWeigh = async (tx, day) => (day.till === RETAIL ? weighingState(tx, day.id) : []);
const heldBills = (tx, day) => tx.bill.count({ where: { day_id: day.id, status: 'HELD' } });

/** Expected cash is left out until a count is saved. Only the owner has wholesale, and sees all its figures at once. */
export const dayEndState = (till) =>
  prisma.$transaction(async (tx) => {
    const day = await findOpen(tx, till);
    const below = till !== RETAIL ? [] : await tx.item.findMany({ where: { stock_qty: { lt: 0 } }, orderBy: { name: 'asc' } });
    return {
      dayId: day.id,
      chickens: await toWeigh(tx, day),
      held: await heldBills(tx, day),
      ...(till !== RETAIL && { today: await buildReport(tx, day) }),
      belowZero: below.map((i) => ({ id: i.id, name: i.name, unit: i.unit, stockQty: i.stock_qty })),
      count: day.counted_cash && {
        denominations: day.denominations,
        counted: day.counted_cash,
        expected: day.expected_cash,
        difference: day.difference,
        outOfDate: !(await drawer(tx, day)).expected.equals(day.expected_cash),
      },
    };
  }, TX);

export const saveCount = (req) =>
  prisma.$transaction(async (tx) => {
    const { total } = req.body;
    const denominations = total === undefined ? req.body.denominations : {};
    const day = await findOpen(tx, req.till);
    const counted = total === undefined ? countedTotal(denominations) : new Decimal(total);
    const { expected } = await drawer(tx, day);
    const again = day.counted_cash !== null;
    await tx.day.update({
      where: { id: day.id },
      data: {
        denominations,
        counted_cash: counted,
        expected_cash: expected,
        difference: counted.sub(expected),
        ...(!again && { first_counted_cash: counted }),
      },
    });
    const was = again ? ` again (was ${rs(day.counted_cash)}, first ${rs(day.first_counted_cash)})` : '';
    await logActivity({ userId: req.user.id, action: 'cash_count', summary: `${tillLabel(req.till)}Cash counted${was}: ${rs(counted)}, expected ${rs(expected)}` }, tx);
  }, TX);

/** Kept on the day as it was at closing, so nothing entered later changes it. */
const buildReport = async (tx, day) => {
  const sale = { day_id: day.id, kind: 'SALE' };
  const bills = await tx.bill.groupBy({
    by: ['status'],
    where: { ...sale, status: { in: ['PAID', 'CANCELLED'] } },
    _sum: { total: true, discount: true, cash_amount: true, card_amount: true, cheque_amount: true, credit_amount: true },
    _count: true,
  });
  const of = (test, field) => bills.filter(test).reduce((sum, b) => sum.add(field === 'count' ? b._count : (b._sum[field] ?? 0)), ZERO);
  const paid = (b) => b.status === 'PAID';
  const cancelled = (b) => b.status === 'CANCELLED';
  const payments = await tx.customerPayment.aggregate({ where: { day_id: day.id, status: 'ACTIVE' }, _sum: { amount: true } });
  return {
    till: day.till,
    businessDate: day.business_date.toISOString().slice(0, 10),
    openedBy: day.opener.name,
    openedAt: day.created_at,
    bills: Number(of(paid, 'count')),
    sales: {
      cash: of(paid, 'cash_amount'),
      cheque: of(paid, 'cheque_amount'),
      card: of(paid, 'card_amount'),
      credit: of(paid, 'credit_amount'),
      total: of(paid, 'total'),
    },
    discount: of(paid, 'discount'),
    creditGiven: of(paid, 'credit_amount'),
    cancelledBills: Number(of(cancelled, 'count')),
    cancelledTotal: of(cancelled, 'total'),
    customerPayments: payments._sum.amount ?? ZERO,
    drawer: await drawer(tx, day),
    counted: day.counted_cash,
    difference: day.difference,
    chickens: await dayWeights(day.id, tx),
  };
};

export const closeDay = async (req) => {
  const report = await prisma.$transaction(async (tx) => {
    const { dayId, cashLeft, reason, weighLater } = req.body;
    // Sent again after a lost connection, or two people closing at once.
    const [asked] = await tx.$queryRaw`SELECT id FROM "Day" WHERE id = ${dayId} FOR UPDATE`;
    const day = asked && (await tx.day.findUnique({ where: { id: dayId, till: req.till }, include: { opener: true } }));
    if (!day) throw new AppError(404, 'NOT_FOUND', 'This day does not exist.');
    if (day.status === 'CLOSED') throw new AppError(409, 'DAY_CLOSED', 'This day is already closed.');

    const missing = (await toWeigh(tx, day)).filter((c) => !c.done && !(weighLater && c.mayWait));
    if (missing.length) throw new AppError(409, 'NOT_WEIGHED', `Weigh this first: ${missing.map((c) => c.name).join(', ')}.`);
    const held = await heldBills(tx, day);
    if (held) throw new AppError(409, 'HELD_BILLS', `${held} ${held === 1 ? 'bill is' : 'bills are'} still on hold. Finish or delete ${held === 1 ? 'it' : 'them'} first.`);
    if (day.counted_cash === null) throw new AppError(409, 'NOT_COUNTED', 'Count the cash first.');
    const { expected } = await drawer(tx, day);
    if (!expected.equals(day.expected_cash)) {
      throw new AppError(409, 'COUNT_AGAIN', 'Cash moved in or out after the count. Count the drawer again.');
    }
    const { cash_diff_limit: limit } = await tx.settings.findUniqueOrThrow({ where: { id: 1 } });
    if (day.difference.abs().gt(limit) && !reason) {
      throw new AppError(400, 'REASON', `The difference is more than ${rs(limit)}. Enter the reason.`);
    }
    if (day.counted_cash.lt(cashLeft)) throw new AppError(400, 'TOO_MUCH', `Only ${rs(day.counted_cash)} was counted, so no more than that can stay in the drawer.`);

    const off = day.difference.isZero() ? '' : `, ${rs(day.difference.abs())} ${day.difference.isNegative() ? 'short' : 'extra'}`;
    const summary = `${tillLabel(day.till)}Close ${day.business_date.toISOString().slice(0, 10)}: counted ${rs(day.counted_cash)}${off}`;
    const allowedBy = await authorize(req, [{ action: 'money.close_day', summary }], tx);
    const closedAt = new Date();
    const saved = {
      ...(await buildReport(tx, day)),
      differenceReason: reason || null,
      cashLeft: new Decimal(cashLeft),
      taken: day.counted_cash.sub(cashLeft),
      closedBy: req.user.name,
      closedAt,
    };
    const plain = JSON.parse(JSON.stringify(saved));
    await tx.day.update({
      where: { id: day.id },
      data: { status: 'CLOSED', closed_by: req.user.id, closed_at: closedAt, difference_reason: reason || null, cash_left: cashLeft, report: plain },
    });
    await logActivity({ userId: req.user.id, action: 'day_closed', summary: `${summary.replace('Close', 'Closed')}${reason ? `. ${reason}` : ''}`, allowedBy }, tx);
    logger.info('Day closed', { dayId: day.id, userId: req.user.id });
    return plain;
  }, TX);
  runBackup(); // not waited for: the day stays closed whatever happens to the copy
  return report;
};

/** The person who closed a day may always see its report. Others need permission. */
export const listDays = async (user, till) => {
  const all = user.role === 'OWNER' || ['reports.view', 'money.close_day'].some((p) => user.permissions.includes(p));
  const days = await prisma.day.findMany({
    where: { till, status: 'CLOSED', ...(!all && { closed_by: user.id }) },
    orderBy: { id: 'desc' },
    take: 60,
  });
  return days.filter((d) => d.report).map((d) => ({ id: d.id, report: d.report }));
};
