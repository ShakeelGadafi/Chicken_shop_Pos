import { prisma } from '../config/prisma.js';
import { rs } from '../logic/billing.js';
import { changesOf } from '../logic/history.js';
import { AppError } from '../middleware/error.js';
import { logEdit } from './activity.service.js';

const gone = (what) => (err) => {
  if (err.code === 'P2025') throw new AppError(404, 'NOT_FOUND', `This ${what} no longer exists.`);
  throw err;
};

/** Saves and writes the history in one go. `table` is also the name used in the history. */
const saveParty = (table, fields, id, data, by, include, where = { id }) =>
  prisma.$transaction(async (tx) => {
    const old = id && (await tx[table].findUnique({ where }));
    const saved = id ? await tx[table].update({ where, data, include }) : await tx[table].create({ data, include });
    await logEdit(by, { action: table, entityId: saved.id, summary: `${id ? 'Changed' : 'Added'} ${table} ${saved.name}`, changes: changesOf(fields, old, saved) }, tx);
    return saved;
  });
const CONTACT = [
  ['Name', (p) => p.name],
  ['Phone', (p) => p.phone],
  ['Address', (p) => p.address],
  ['Days to pay', (p) => p.credit_days],
];
const SUPPLIER_FIELDS = [...CONTACT, ['What they supply', (s) => s.supplies], ['Active', (s) => s.is_active]];
const CUSTOMER_FIELDS = [...CONTACT, ['Credit limit', (c) => rs(c.credit_limit)], ['Can buy on credit', (c) => c.can_buy_on_credit]];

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
export const createSupplier = async (b, by) => toSupplier(await saveParty('supplier', SUPPLIER_FIELDS, null, supplierData(b), by));
export const updateSupplier = async (id, b, by) =>
  toSupplier(await saveParty('supplier', SUPPLIER_FIELDS, id, supplierData(b), by).catch(gone('supplier')));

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

/** What a debt is called when it is not a sale: money owed again for a returned cheque. */
export const debtOf = (bill) => bill.kind === 'CHEQUE' && { returnedCheque: bill.cheque_no };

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
    ...debtOf(b),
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

export const listCustomers = async (till) =>
  (await prisma.customer.findMany({ where: { till }, orderBy: { name: 'asc' }, include: withBills })).map(toCustomer);
export const createCustomer = async (b, by, till) => toCustomer(await saveParty('customer', CUSTOMER_FIELDS, null, { ...customerData(b), till }, by));
export const updateCustomer = async (id, b, by, till) =>
  toCustomer(await saveParty('customer', CUSTOMER_FIELDS, id, customerData(b), by, withBills, { id, till }).catch(gone('customer')));
