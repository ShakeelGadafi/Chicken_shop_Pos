import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { rs } from '../logic/billing.js';
import { RETAIL } from '../logic/till.js';
import { AppError } from '../middleware/error.js';
import { authorize } from '../middleware/permission.js';
import { logActivity } from './activity.service.js';
import { lockOpenDay } from './day.service.js';
import { takeCash } from './drawer.service.js';
import { seesCustomers } from './home.service.js';
import { billsToPay, forReceipt, include, METHOD, ourCheque, payBills } from './supplier-bill.service.js';

const TX = { timeout: 20_000, maxWait: 10_000 };

/** Customers' cheques that are still with us. Wholesale ones are for the owner only. */
const withUs = (user) => ({ status: 'IN_HAND', ...(user.role !== 'OWNER' && { till: RETAIL }) });
const inOrder = { orderBy: [{ cheque_date: 'asc' }, { id: 'asc' }], include: { customer: { select: { name: true } } } };

export const listPartyCheques = async (user) => {
  if (!seesCustomers(user)) return [];
  const cheques = await prisma.cheque.findMany({ where: withUs(user), ...inOrder });
  return cheques.map((c) => ({ id: c.id, till: c.till, customer: c.customer.name, amount: c.amount, chequeNo: c.cheque_no, bank: c.bank, chequeDate: c.cheque_date.toISOString().slice(0, 10) }));
};

/**
 * Pays a supplier in parts: cash, bank, our cheque and customers' cheques, all saved together or not at all.
 * Each part is a payment of its own, so a cheque that is returned opens only its own part again.
 */
export const payInParts = (req) =>
  prisma.$transaction(async (tx) => {
    const { requestId, supplierId, cash, fromDrawer, bank, cheque, chequeIds } = req.body;
    const openDay = await lockOpenDay(tx); // the same lock as every change of a cheque
    const own = [
      Number(cash) > 0 && { key: 'CASH', amount: cash, data: { method: 'CASH', from_drawer: fromDrawer } },
      Number(bank) > 0 && { key: 'BANK', amount: bank, data: { method: 'BANK' } },
      cheque && { key: 'CHEQUE', amount: cheque.amount, data: { method: 'CHEQUE' } },
    ].filter(Boolean);
    const amounts = new Map([...own.map((p) => [`${requestId}:${p.key}`, p.amount]), ...chequeIds.map((id) => [`${requestId}:${id}`, null])]);
    const done = await tx.supplierPayment.findMany({ where: { request_id: { startsWith: `${requestId}:` } }, orderBy: { id: 'asc' }, include });
    if (done.length) {
      const same = (p) => p.supplier_id === supplierId && amounts.has(p.request_id) && (amounts.get(p.request_id) === null || p.amount.equals(amounts.get(p.request_id)));
      if (done.length === amounts.size && done.every(same)) return forReceipt(tx, supplierId, done);
      throw new AppError(409, 'ALREADY_SAVED', 'This payment was already saved with other amounts. See Suppliers, Payments.');
    }
    const supplier = await tx.supplier.findUnique({ where: { id: supplierId } });
    if (!supplier) throw new AppError(400, 'NO_SUPPLIER', 'Choose the supplier.');
    const theirs = chequeIds.length && seesCustomers(req.user) ? await tx.cheque.findMany({ where: { id: { in: chequeIds }, ...withUs(req.user) }, ...inOrder }) : [];
    if (theirs.length !== chequeIds.length) throw new AppError(409, 'CHEQUE_CHANGED', 'One of these cheques is no longer with us. Look at the list again.');
    const total = [...own, ...theirs].reduce((sum, p) => sum.add(p.amount), new Prisma.Decimal(0));
    await billsToPay(tx, supplier, total);
    if (cheque) Object.assign(own.at(-1).data, await ourCheque(tx, cheque));

    const how = [...own.map((p) => `${rs(p.amount)} ${METHOD[p.key]}`), ...theirs.map((c) => `${rs(c.amount)} by cheque ${c.cheque_no} of ${c.customer.name}`)].join(', ');
    const more = fromDrawer && Number(cash) > 0 ? await takeCash(req, tx, openDay, cash) : [];
    const allowedBy = await authorize(req, [{ action: 'money.supplier_payment', summary: `Pay ${supplier.name} ${rs(total)}: ${how}` }, ...more], tx);
    const pay = async (key, amount, data) =>
      payBills(tx, await billsToPay(tx, supplier, amount), { ...data, request_id: `${requestId}:${key}`, supplier_id: supplierId, amount, day_id: openDay.id, user_id: req.user.id });
    const payments = [];
    for (const p of own) payments.push(await pay(p.key, p.amount, p.data));
    for (const c of theirs) {
      const payment = await pay(c.id, c.amount, { method: 'PARTY_CHEQUE', cheque_no: c.cheque_no, cheque_bank: c.bank, cheque_date: c.cheque_date });
      await tx.cheque.update({ where: { id: c.id }, data: { status: 'GIVEN', supplier_payment_id: payment.id } });
      payments.push({ ...payment, party_cheque: c });
    }
    await logActivity({ userId: req.user.id, action: 'supplier_payment', summary: `Paid ${supplier.name} ${rs(total)}: ${how}`, allowedBy }, tx);
    return forReceipt(tx, supplierId, payments);
  }, TX);
