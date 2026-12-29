import { prisma } from '../config/prisma.js';
import { RETAIL } from '../logic/till.js';
import { seesCustomers } from './home.service.js';
import { OTHER_ITEMS, OUR_CHEQUES } from './supplier-bill.service.js';

const day = (date) => date.toISOString().slice(0, 10);

/**
 * What must be paid and what comes in, each on its own day: supplier bills, our cheques to suppliers and customers' cheques.
 * Chicken purchases are not here: they are paid later, by cash or by bank, and the bell tells when.
 * Everything still open is here whatever its date, so nothing late is missed. What is done is only for the days asked for.
 */
export const moneyCalendar = async ({ from, to }, user) => {
  const range = { gte: new Date(from), lte: new Date(to) };
  const supplier = { select: { name: true } };
  // Both tills go to the same bank, but wholesale is for the owner only.
  const till = user.role === 'OWNER' ? {} : { till: RETAIL };
  const [bills, ours, theirs] = await Promise.all([
    prisma.supplierBill.findMany({ where: { status: { in: ['UNPAID', 'PARTIAL'] }, ...OTHER_ITEMS }, orderBy: { id: 'asc' }, include: { supplier, grn: { select: { grn_no: true } } } }),
    prisma.supplierPayment.findMany({ where: { ...OUR_CHEQUES, OR: [{ cheque_passed_at: null }, { cheque_date: range }] }, orderBy: { id: 'asc' }, include: { supplier } }),
    seesCustomers(user)
      ? prisma.cheque.findMany({ where: { ...till, OR: [{ status: { in: ['IN_HAND', 'BANKED'] } }, { status: 'PASSED', cheque_date: range }] }, orderBy: { id: 'asc' }, include: { customer: { select: { name: true } } } })
      : [],
  ]);
  return [
    ...bills.map((b) => ({ type: 'BILL', id: b.id, date: day(b.due_date), name: b.supplier.name, supplierId: b.supplier_id, grnNo: b.grn?.grn_no ?? null, amount: b.amount.sub(b.paid_amount), done: false })),
    ...ours.map((p) => ({ type: 'OUR_CHEQUE', id: p.id, date: day(p.cheque_date), name: p.supplier.name, chequeNo: p.cheque_no, bank: p.cheque_bank, amount: p.amount, done: Boolean(p.cheque_passed_at) })),
    ...theirs.map((c) => ({ type: 'THEIR_CHEQUE', id: c.id, date: day(c.cheque_date), name: c.customer.name, chequeNo: c.cheque_no, bank: c.bank, till: c.till, status: c.status, amount: c.amount, done: c.status === 'PASSED' })),
  ].sort((a, b) => a.date.localeCompare(b.date));
};
