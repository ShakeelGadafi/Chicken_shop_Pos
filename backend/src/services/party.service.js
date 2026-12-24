import { prisma } from '../config/prisma.js';
import { AppError } from '../middleware/error.js';

const gone = (what) => (err) => {
  if (err.code === 'P2025') throw new AppError(404, 'NOT_FOUND', `This ${what} no longer exists.`);
  throw err;
};

const toSupplier = (s) => ({
  id: s.id,
  name: s.name,
  phone: s.phone,
  address: s.address,
  creditDays: s.credit_days,
  supplies: s.supplies,
  isActive: s.is_active,
});
const supplierData = (b) => ({
  name: b.name,
  phone: b.phone,
  address: b.address,
  credit_days: b.creditDays,
  supplies: b.supplies,
  is_active: b.isActive,
});
export const listSuppliers = async () => (await prisma.supplier.findMany({ orderBy: { name: 'asc' } })).map(toSupplier);
export const createSupplier = async (b) => toSupplier(await prisma.supplier.create({ data: supplierData(b) }));
export const updateSupplier = async (id, b) =>
  toSupplier(await prisma.supplier.update({ where: { id }, data: supplierData(b) }).catch(gone('supplier')));

/** Credit bills with something still owed, oldest first. */
export const openBills = { status: 'PAID', method: 'CREDIT', credit_status: { not: 'PAID' } };
export const oldestFirst = [{ owed_from: 'asc' }, { id: 'asc' }];

export const customerOwes = async (id, db = prisma) => {
  const { _sum } = await db.bill.aggregate({
    where: { ...openBills, customer_id: id },
    _sum: { credit_amount: true, credit_paid: true },
  });
  return (_sum.credit_amount ?? 0) && _sum.credit_amount.sub(_sum.credit_paid);
};

const toCustomer = (c) => ({
  id: c.id,
  name: c.name,
  phone: c.phone,
  address: c.address,
  creditLimit: c.credit_limit,
  creditDays: c.credit_days,
  canBuyOnCredit: c.can_buy_on_credit,
  openBills: (c.bills ?? []).map((b) => ({
    id: b.id,
    billNo: b.bill_no,
    date: b.owed_from,
    dueDate: b.due_date,
    amount: b.credit_amount,
    left: b.credit_amount.sub(b.credit_paid),
    status: b.credit_status,
  })),
});
const customerData = (b) => ({
  name: b.name,
  phone: b.phone,
  address: b.address,
  credit_limit: b.creditLimit,
  credit_days: b.creditDays,
  can_buy_on_credit: b.canBuyOnCredit,
});
const withBills = { bills: { where: openBills, orderBy: oldestFirst } };

export const listCustomers = async () =>
  (await prisma.customer.findMany({ orderBy: { name: 'asc' }, include: withBills })).map(toCustomer);
export const createCustomer = async (b) => toCustomer(await prisma.customer.create({ data: customerData(b) }));
export const updateCustomer = async (id, b) =>
  toCustomer(
    await prisma.customer.update({ where: { id }, data: customerData(b), include: withBills }).catch(gone('customer')),
  );
