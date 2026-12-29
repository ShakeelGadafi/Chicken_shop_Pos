import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { rs } from '../logic/billing.js';
import { allocate, paidStatus } from '../logic/buying.js';
import { AppError } from '../middleware/error.js';
import { authorize } from '../middleware/permission.js';
import { logActivity } from './activity.service.js';
import { lockOpenDay } from './day.service.js';
import { takeCash } from './drawer.service.js';
import { giveBackCheque, receiveCheque } from './cheque.service.js';
import { customerOwes, debtOf, oldestFirst, openBills } from './party.service.js';

const { Decimal } = Prisma;
const TX = { timeout: 20_000, maxWait: 10_000 };

const include = {
  customer: { select: { id: true, name: true, phone: true } },
  user: { select: { name: true } },
  allocs: { orderBy: { id: 'asc' }, include: { bill: { select: { bill_no: true, kind: true, cheque_no: true } } } },
  cheque: true,
};
const toPayment = (p) => ({
  id: p.id,
  paymentNo: p.payment_no,
  customer: p.customer,
  amount: p.amount,
  method: p.method,
  intoDrawer: p.into_drawer,
  at: p.created_at,
  dayId: p.day_id,
  user: p.user.name,
  status: p.status,
  cancelReason: p.cancel_reason,
  paidFor: p.allocs.map((a) => ({ billNo: a.bill.bill_no, ...debtOf(a.bill), amount: a.amount })),
  ...(p.cheque && { chequeNo: p.cheque.cheque_no, chequeBank: p.cheque.bank, chequeDate: p.cheque.cheque_date, chequeOwner: p.cheque.owner }),
});

export const listPayments = async (till) =>
  (await prisma.customerPayment.findMany({ where: { customer: { till } }, orderBy: { id: 'desc' }, take: 500, include })).map(toPayment);

const METHOD = { CASH: 'in cash', CARD: 'by card', BANK: 'by bank transfer', CHEQUE: 'by cheque' };
const setPaid = (tx, bill, paid) =>
  tx.bill.update({ where: { id: bill.id }, data: { credit_paid: paid, credit_status: paidStatus(bill.credit_amount, paid) } });

export const takePayment = (req) =>
  prisma.$transaction(async (tx) => {
    const { requestId, customerId, amount, method, intoDrawer, cheque, debtId } = req.body;
    const openDay = await lockOpenDay(tx, req.till); // also keeps two payments from clearing the same bill
    const saved = async (payment) => ({ ...toPayment(payment), owesNow: new Decimal(await customerOwes(customerId, tx)) });
    const done = await tx.customerPayment.findUnique({ where: { request_id: requestId }, include });
    if (done) {
      if (done.amount.equals(amount) && done.customer_id === customerId && done.method === method) return saved(done);
      throw new AppError(409, 'ALREADY_SAVED', `This payment was already saved as ${rs(done.amount)}. See Payments.`);
    }

    const customer = await tx.customer.findUnique({ where: { id: customerId, till: req.till } });
    if (!customer) throw new AppError(400, 'NO_CUSTOMER', 'Choose the customer.');
    const open = await tx.bill.findMany({ where: { ...openBills, customer_id: customerId }, orderBy: oldestFirst });
    const bills = [...open.filter((b) => b.id === debtId), ...open.filter((b) => b.id !== debtId)];
    const owed = bills.reduce((sum, b) => sum.add(b.credit_amount.sub(b.credit_paid)), new Decimal(0));
    if (owed.lt(amount)) throw new AppError(409, 'TOO_MUCH', `${customer.name} has to pay only ${rs(owed)}.`);

    const allowedBy = await authorize(req, [{ action: 'money.customer_payment', summary: `Take ${rs(amount)} from ${customer.name} ${METHOD[method]}` }], tx);

    const parts = allocate(bills.map((b) => ({ id: b.id, left: b.credit_amount.sub(b.credit_paid) })), amount);
    const byId = new Map(bills.map((b) => [b.id, b]));
    for (const p of parts) await setPaid(tx, byId.get(p.id), byId.get(p.id).credit_paid.add(p.amount));
    const payment = await tx.customerPayment.create({
      data: {
        request_id: requestId,
        customer_id: customerId,
        amount,
        method,
        into_drawer: intoDrawer,
        day_id: openDay.id,
        user_id: req.user.id,
        allocs: { create: parts.map((p) => ({ bill_id: p.id, amount: p.amount })) },
      },
      include,
    });
    if (cheque) payment.cheque = await receiveCheque(tx, { till: req.till, customerId, amount, cheque, userId: req.user.id, payment_id: payment.id });
    const summary = `Took ${rs(amount)} from ${payment.customer.name} ${METHOD[method]}, payment ${payment.payment_no}`;
    await logActivity({ userId: req.user.id, action: 'customer_payment', summary, allowedBy }, tx);
    return saved(payment);
  }, TX);

export const cancelPayment = (req, id) =>
  prisma.$transaction(async (tx) => {
    const { reason, cashMoved } = req.body;
    const openDay = await lockOpenDay(tx, req.till);
    const payment = await tx.customerPayment.findUnique({ where: { id }, include: { customer: true, allocs: { include: { bill: true } } } });
    if (payment?.status !== 'ACTIVE' || payment.customer.till !== req.till) throw new AppError(409, 'NOT_ACTIVE', 'This payment was already cancelled.');
    // Today's drawer payment simply drops out of today's cash. An earlier day was already counted, so ask.
    const earlierCash = payment.into_drawer && payment.day_id !== openDay.id;
    if (earlierCash && cashMoved === undefined) {
      throw new AppError(400, 'ASK_CASH', 'Say whether the cash is being given back from the drawer now.');
    }
    const summary = `Cancel payment ${payment.payment_no} from ${payment.customer.name}, ${rs(payment.amount)}`;
    // The cash goes back to the customer.
    const more = payment.into_drawer && (!earlierCash || cashMoved) ? await takeCash(req, tx, openDay, payment.amount) : [];
    const allowedBy = await authorize(req, [{ action: 'money.payment_cancel', summary }, ...more], tx);

    await giveBackCheque(tx, { payment_id: id });
    for (const a of payment.allocs) await setPaid(tx, a.bill, a.bill.credit_paid.sub(a.amount));
    await tx.customerPayment.update({
      where: { id },
      data: { status: 'CANCELLED', cancelled_by: req.user.id, cancelled_at: new Date(), cancel_reason: reason },
    });
    if (earlierCash && cashMoved) {
      await tx.cashMove.create({
        data: {
          day_id: openDay.id,
          direction: 'OUT',
          reason: 'PAYMENT_CANCELLED',
          amount: payment.amount,
          note: `Payment ${payment.payment_no} from ${payment.customer.name}`,
          user_id: req.user.id,
        },
      });
    }
    await logActivity(
      { userId: req.user.id, action: 'payment_cancelled', summary: `${summary.replace('Cancel', 'Cancelled')}: ${reason}`, allowedBy },
      tx,
    );
  }, TX);

/** Every credit bill, opening balance and payment that still stands, oldest first. */
export const statement = async (customerId, till) => {
  const [bills, payments] = await prisma.$transaction([
    prisma.bill.findMany({ where: { customer_id: customerId, customer: { till }, status: 'PAID', method: 'CREDIT' } }),
    prisma.customerPayment.findMany({ where: { customer_id: customerId, customer: { till }, status: 'ACTIVE' }, include: { day: true } }),
  ]);
  const day = (date) => date.toISOString().slice(0, 10);
  return [
    ...bills.map((b) => ({ type: b.kind, no: b.bill_no, ...debtOf(b), date: day(b.owed_from), amount: b.credit_amount, at: b.created_at })),
    ...payments.map((p) => ({ type: 'PAYMENT', no: p.payment_no, date: day(p.day.business_date), amount: p.amount, at: p.created_at })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
};
