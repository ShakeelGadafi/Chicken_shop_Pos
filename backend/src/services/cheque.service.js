import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { rs } from '../logic/billing.js';
import { businessDate } from '../logic/dates.js';
import { AppError } from '../middleware/error.js';
import { authorize } from '../middleware/permission.js';
import { logActivity } from './activity.service.js';
import { lockDay } from './day.service.js';
import { cancelPaid, restorePaid } from './supplier-bill.service.js';

const { Decimal } = Prisma;
const TX = { timeout: 20_000, maxWait: 10_000 };
const day = (date) => date.toISOString().slice(0, 10);
const name = { select: { name: true } };

const include = {
  customer: { select: { id: true, name: true, phone: true } },
  bill: { select: { bill_no: true } },
  payment: { select: { payment_no: true } },
  receiver: name,
  banker: name,
  passer: name,
  returner: name,
  supplier_payment: { include: { supplier: name, user: name } },
  debt: { include: { allocs: { where: { payment: { status: 'ACTIVE' } }, orderBy: { id: 'asc' }, include: { payment: { include: { cheque: true, user: name } } } } } },
};

const toCheque = (c) => ({
  id: c.id,
  customer: c.customer,
  billNo: c.bill?.bill_no ?? null,
  paymentNo: c.payment?.payment_no ?? null,
  amount: c.amount,
  chequeNo: c.cheque_no,
  bank: c.bank,
  chequeDate: day(c.cheque_date),
  owner: c.owner,
  status: c.status,
  received: { at: c.created_at, by: c.receiver.name },
  banked: c.banked_at && { at: c.banked_at, by: c.banker.name },
  passed: c.passed_at && { at: c.passed_at, by: c.passer.name },
  given: c.supplier_payment && { at: c.supplier_payment.created_at, by: c.supplier_payment.user.name, supplier: c.supplier_payment.supplier.name },
  returned: c.returned_at && { at: c.returned_at, by: c.returner.name, reason: c.return_reason, charge: c.bank_charge },
  debt: c.debt && {
    id: c.debt.id,
    amount: c.debt.credit_amount,
    left: c.debt.credit_amount.sub(c.debt.credit_paid),
    payments: c.debt.allocs.map((a) => ({
      id: a.id,
      paymentNo: a.payment.payment_no,
      at: a.payment.created_at,
      by: a.payment.user.name,
      method: a.payment.method,
      chequeNo: a.payment.cheque?.cheque_no ?? null,
      amount: a.amount,
    })),
  },
});

/** Every cheque that still needs something done, and the last finished ones. */
export const listCheques = async (till) => {
  const waiting = { OR: [{ status: { in: ['IN_HAND', 'BANKED'] } }, { status: 'RETURNED', debt: { credit_status: { not: 'PAID' } } }] };
  const [open, finished] = await prisma.$transaction([
    prisma.cheque.findMany({ where: { till, ...waiting }, orderBy: [{ cheque_date: 'asc' }, { id: 'asc' }], include }),
    prisma.cheque.findMany({ where: { till, status: { not: 'VOID' }, NOT: waiting }, orderBy: { id: 'desc' }, take: 500, include }),
  ]);
  return [...open, ...finished].map(toCheque);
};

/** `from` is the bill or the payment it was given for. */
export const receiveCheque = (tx, { till, customerId, amount, cheque, userId, ...from }) =>
  tx.cheque.create({
    data: {
      ...from,
      till,
      customer_id: customerId,
      amount,
      cheque_no: cheque.chequeNo,
      bank: cheque.chequeBank,
      cheque_date: new Date(cheque.chequeDate),
      owner: cheque.chequeOwner || null,
      received_by: userId,
    },
  });

/** When its bill or payment is cancelled, the cheque goes back to the customer. That works only while it is still here. */
export const giveBackCheque = async (tx, from) => {
  const cheque = await tx.cheque.findUnique({ where: from });
  if (!cheque) return;
  if (cheque.status !== 'IN_HAND') {
    throw new AppError(409, 'CHEQUE_USED', `Cheque ${cheque.cheque_no} was already taken to the bank or given to a supplier. See Customers, Cheques.`);
  }
  await tx.cheque.update({ where: { id: cheque.id }, data: { status: 'VOID' } });
};

/** One change of one cheque. It takes the same lock as payments, so a debt cannot be paid and taken away at the same moment. */
const change = (req, id, from, action) =>
  prisma.$transaction(async (tx) => {
    await lockDay(tx, req.till);
    const cheque = await tx.cheque.findUnique({ where: { id, till: req.till }, include });
    if (!cheque) throw new AppError(404, 'NOT_FOUND', 'This cheque does not exist.');
    if (!from.includes(cheque.status)) throw new AppError(409, 'CHEQUE_CHANGED', 'This cheque was already changed. Look at the list again.');
    const { permission, summary, data } = await action(tx, cheque, `cheque ${cheque.cheque_no} of ${cheque.customer.name}, ${rs(cheque.amount)}`);
    const allowedBy = await authorize(req, [{ action: permission, summary }], tx);
    // Written after the permission: a refused change is rolled back as a whole.
    const saved = await tx.cheque.update({ where: { id }, data: await data(), include });
    await logActivity({ userId: req.user.id, action: 'cheque', summary, allowedBy }, tx);
    return toCheque(saved);
  }, TX);

export const bankCheque = (req, id) =>
  change(req, id, ['IN_HAND'], (tx, cheque, label) => {
    if (day(cheque.cheque_date) > businessDate()) {
      throw new AppError(409, 'TOO_EARLY', `The date on this cheque is ${day(cheque.cheque_date)}. The bank will not take it before that day.`);
    }
    return { permission: 'money.customer_payment', summary: `Put in the bank: ${label}`, data: () => ({ status: 'BANKED', banked_by: req.user.id, banked_at: new Date() }) };
  });

export const passCheque = (req, id) =>
  change(req, id, ['BANKED'], (tx, cheque, label) => ({
    permission: 'money.customer_payment',
    summary: `Money received for ${label}`,
    data: () => ({ status: 'PASSED', passed_by: req.user.id, passed_at: new Date() }),
  }));

/** Also for a cheque that was given to a supplier: the supplier is then owed again.
 * The bill it paid stays as it was. What the customer owes again is a debt of its own, so nothing of a closed day changes. */
export const returnCheque = (req, id) =>
  change(req, id, ['BANKED', 'PASSED', 'GIVEN'], (tx, cheque, label) => {
    const { reason, charge } = req.body;
    return {
      permission: 'money.payment_cancel',
      summary: `Returned by the bank: ${label}. ${reason}${Number(charge) ? `. Bank charge ${rs(charge)}` : ''}`,
      data: async () => {
        if (cheque.supplier_payment_id) await cancelPaid(tx, cheque.supplier_payment_id, `Cheque returned by the bank: ${reason}`, req.user.id);
        const owed = cheque.amount.add(charge);
        const today = new Date(businessDate());
        const debt = await tx.bill.create({
          data: {
            kind: 'CHEQUE',
            till: cheque.till,
            status: 'PAID',
            method: 'CREDIT',
            customer_id: cheque.customer_id,
            cheque_no: cheque.cheque_no,
            credit_amount: owed,
            credit_status: 'UNPAID',
            owed_from: today,
            due_date: today,
            created_by: req.user.id,
          },
        });
        return { status: 'RETURNED', returned_by: req.user.id, returned_at: new Date(), return_reason: reason, bank_charge: charge, debt_id: debt.id };
      },
    };
  });

const UNDO = {
  BANKED: { status: 'IN_HAND', banked_by: null, banked_at: null },
  PASSED: { status: 'BANKED', passed_by: null, passed_at: null },
  RETURNED: { status: 'BANKED', passed_by: null, passed_at: null, returned_by: null, returned_at: null, return_reason: null, bank_charge: new Decimal(0), debt_id: null },
};
/** One step back, for a button pressed by mistake. */
export const undoCheque = (req, id) =>
  change(req, id, Object.keys(UNDO), (tx, cheque, label) => {
    if (cheque.debt && !cheque.debt.credit_paid.isZero()) {
      throw new AppError(409, 'HAS_PAYMENTS', 'The customer has already paid for this cheque. Cancel that payment first.');
    }
    return {
      permission: 'money.payment_cancel',
      summary: `Undo "${{ BANKED: 'put in the bank', PASSED: 'money received', RETURNED: 'returned' }[cheque.status]}": ${label}`,
      data: async () => {
        // Kept as cancelled: a cancelled payment may still point at it.
        if (cheque.debt) {
          await tx.bill.update({
            where: { id: cheque.debt.id },
            data: { status: 'CANCELLED', cancelled_by: req.user.id, cancelled_at: new Date(), cancel_reason: 'Cheque was not returned' },
          });
        }
        if (!cheque.supplier_payment_id) return UNDO[cheque.status];
        await restorePaid(tx, cheque.supplier_payment_id);
        return { ...UNDO.RETURNED, status: 'GIVEN' };
      },
    };
  });
