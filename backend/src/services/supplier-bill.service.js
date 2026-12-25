import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { rs } from '../logic/billing.js';
import { allocate, paidStatus } from '../logic/buying.js';
import { AppError } from '../middleware/error.js';
import { authorize } from '../middleware/permission.js';
import { logActivity } from './activity.service.js';
import { lockOpenDay } from './day.service.js';

const { Decimal } = Prisma;
const TX = { timeout: 20_000, maxWait: 10_000 };
const day = (date) => date && date.toISOString().slice(0, 10);

const open = { status: { in: ['UNPAID', 'PARTIAL'] } };
const oldestFirst = [{ owed_from: 'asc' }, { id: 'asc' }];

/** What is still owed to suppliers, oldest first. */
export const listOpenBills = async () => {
  const rows = await prisma.supplierBill.findMany({
    where: open,
    orderBy: oldestFirst,
    include: { grn: { select: { grn_no: true, invoice_no: true } } },
  });
  return rows.map((b) => ({
    id: b.id,
    supplierId: b.supplier_id,
    grnNo: b.grn?.grn_no ?? null,
    invoiceNo: b.grn?.invoice_no ?? '',
    owedFrom: day(b.owed_from),
    dueDate: day(b.due_date),
    amount: b.amount,
    left: b.amount.sub(b.paid_amount),
    status: b.status,
  }));
};

const include = {
  supplier: { select: { id: true, name: true } },
  user: { select: { name: true } },
  allocs: { orderBy: { id: 'asc' }, include: { bill: { select: { grn: { select: { grn_no: true } } } } } },
};
const toPayment = (p) => ({
  id: p.id,
  paymentNo: p.payment_no,
  supplier: p.supplier,
  amount: p.amount,
  method: p.method,
  chequeNo: p.cheque_no,
  chequeDate: day(p.cheque_date),
  fromDrawer: p.from_drawer,
  at: p.created_at,
  dayId: p.day_id,
  user: p.user.name,
  status: p.status,
  cancelReason: p.cancel_reason,
  paidFor: p.allocs.map((a) => ({ grnNo: a.bill.grn?.grn_no ?? null, amount: a.amount })),
});

export const listPayments = async () =>
  (await prisma.supplierPayment.findMany({ orderBy: { id: 'desc' }, take: 500, include })).map(toPayment);

export const METHOD = { CASH: 'in cash', BANK: 'by bank transfer', CHEQUE: 'by cheque' };
const setPaid = (tx, bill, paid) =>
  tx.supplierBill.update({ where: { id: bill.id }, data: { paid_amount: paid, status: paidStatus(bill.amount, paid) } });

export const paySupplier = (req) =>
  prisma.$transaction(async (tx) => {
    const { requestId, supplierId, amount, method, fromDrawer, chequeNo, chequeDate } = req.body;
    const openDay = await lockOpenDay(tx); // also keeps two payments from clearing the same bill
    const done = await tx.supplierPayment.findUnique({ where: { request_id: requestId }, include });
    if (done) {
      if (done.amount.equals(amount) && done.supplier_id === supplierId && done.method === method) return toPayment(done);
      throw new AppError(409, 'ALREADY_SAVED', `This payment was already saved as ${rs(done.amount)}. See Payments made.`);
    }

    const supplier = await tx.supplier.findUnique({ where: { id: supplierId } });
    if (!supplier) throw new AppError(400, 'NO_SUPPLIER', 'Choose the supplier.');
    const bills = await tx.supplierBill.findMany({ where: { ...open, supplier_id: supplierId }, orderBy: oldestFirst });
    const owed = bills.reduce((sum, b) => sum.add(b.amount.sub(b.paid_amount)), new Decimal(0));
    if (owed.lt(amount)) throw new AppError(409, 'TOO_MUCH', `Only ${rs(owed)} is owed to ${supplier.name}.`);

    const allowedBy = await authorize(req, [{ action: 'money.supplier_payment', summary: `Pay ${supplier.name} ${rs(amount)} ${METHOD[method]}` }], tx);

    const parts = allocate(bills.map((b) => ({ id: b.id, left: b.amount.sub(b.paid_amount) })), amount);
    const byId = new Map(bills.map((b) => [b.id, b]));
    for (const p of parts) await setPaid(tx, byId.get(p.id), byId.get(p.id).paid_amount.add(p.amount));
    const cheque = method === 'CHEQUE' && { cheque_no: chequeNo, cheque_date: new Date(chequeDate) };
    const summary = `Paid ${supplier.name} ${rs(amount)} ${METHOD[method]}`;
    await logActivity({ userId: req.user.id, action: 'supplier_payment', summary, allowedBy }, tx);
    return toPayment(
      await tx.supplierPayment.create({
        data: {
          request_id: requestId,
          supplier_id: supplierId,
          amount,
          method,
          ...cheque,
          from_drawer: fromDrawer,
          day_id: openDay.id,
          user_id: req.user.id,
          allocs: { create: parts.map((p) => ({ bill_id: p.id, amount: p.amount })) },
        },
        include,
      }),
    );
  }, TX);

export const cancelPayment = (req, id) =>
  prisma.$transaction(async (tx) => {
    const { reason, cashMoved } = req.body;
    const openDay = await lockOpenDay(tx);
    const payment = await tx.supplierPayment.findUnique({ where: { id }, include: { supplier: true, allocs: { include: { bill: true } } } });
    if (payment?.status !== 'ACTIVE') throw new AppError(409, 'NOT_ACTIVE', 'This payment was already cancelled.');
    // Today's drawer payment simply drops out of today's cash. An earlier day was already counted, so ask.
    const earlierCash = payment.from_drawer && payment.day_id !== openDay.id;
    if (earlierCash && cashMoved === undefined) {
      throw new AppError(400, 'ASK_CASH', 'Say whether the cash is going back into the drawer now.');
    }
    const summary = `Cancel payment ${payment.payment_no} to ${payment.supplier.name}, ${rs(payment.amount)}`;
    const allowedBy = await authorize(req, [{ action: 'money.payment_cancel', summary }], tx);

    for (const a of payment.allocs) await setPaid(tx, a.bill, a.bill.paid_amount.sub(a.amount));
    await tx.supplierPayment.update({
      where: { id },
      data: { status: 'CANCELLED', cancelled_by: req.user.id, cancelled_at: new Date(), cancel_reason: reason },
    });
    if (earlierCash && cashMoved) {
      await tx.cashMove.create({
        data: {
          day_id: openDay.id,
          direction: 'IN',
          reason: 'PAYMENT_CANCELLED',
          amount: payment.amount,
          note: `Payment ${payment.payment_no} to ${payment.supplier.name}`,
          user_id: req.user.id,
        },
      });
    }
    await logActivity(
      { userId: req.user.id, action: 'payment_cancelled', summary: `${summary.replace('Cancel', 'Cancelled')}: ${reason}`, allowedBy },
      tx,
    );
  }, TX);
