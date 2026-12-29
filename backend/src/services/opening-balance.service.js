import { prisma } from '../config/prisma.js';
import { rs } from '../logic/billing.js';
import { paidStatus } from '../logic/buying.js';
import { businessDate } from '../logic/dates.js';
import { AppError } from '../middleware/error.js';
import { logActivity } from './activity.service.js';
import { lockDay } from './day.service.js';

const day = (date) => date.toISOString().slice(0, 10);

// A customer's opening balance is a Bill and a supplier's is a SupplierBill, so payments clear them like any other bill.
const KINDS = {
  customer: {
    table: 'bill',
    own: (till) => ({ till }),
    party: 'customer',
    amount: 'credit_amount',
    paid: 'credit_paid',
    paidStatus: 'credit_status',
    stands: { status: 'PAID' },
    create: (userId) => ({ status: 'PAID', method: 'CREDIT', created_by: userId }),
    remove: (userId) => ({ status: 'CANCELLED', cancelled_by: userId, cancelled_at: new Date(), cancel_reason: 'Old debt deleted' }),
    says: (name) => `${name} has to pay`,
  },
  supplier: {
    table: 'supplierBill',
    own: () => ({}), // suppliers are shared
    party: 'supplier',
    amount: 'amount',
    paid: 'paid_amount',
    paidStatus: 'status',
    stands: { status: { not: 'CANCELLED' } },
    create: () => ({}),
    remove: () => ({ status: 'CANCELLED' }),
    says: (name) => `we have to pay ${name}`,
  },
};

const toBalance = (type, b) => {
  const k = KINDS[type];
  return {
    id: b.id,
    type,
    party: { id: b[k.party].id, name: b[k.party].name },
    amount: b[k.amount],
    paid: b[k.paid],
    owedFrom: day(b.owed_from),
    dueDate: day(b.due_date),
    note: b.note ?? '',
  };
};

export const listBalances = async (till) => {
  const lists = await Promise.all(
    Object.entries(KINDS).map(async ([type, k]) => {
      const where = { kind: 'OPENING', ...k.stands, ...k.own(till) };
      const rows = await prisma[k.table].findMany({ where, orderBy: [{ owed_from: 'asc' }, { id: 'asc' }], include: { [k.party]: true } });
      return rows.map((b) => toBalance(type, b));
    }),
  );
  return lists.flat();
};

const terms = (party, { owedFrom, note }) => {
  if (owedFrom > businessDate()) throw new AppError(400, 'FUTURE', 'The date it was owed from cannot be in the future.');
  const due = new Date(owedFrom);
  due.setUTCDate(due.getUTCDate() + party.credit_days);
  return { owed_from: new Date(owedFrom), due_date: due, note: note || null };
};

const find = async (tx, k, id, till) => {
  const balance = await tx[k.table].findFirst({ where: { id, kind: 'OPENING', ...k.stands, ...k.own(till) }, include: { [k.party]: true } });
  if (!balance) throw new AppError(404, 'NOT_FOUND', 'This old debt was already deleted.');
  return balance;
};

// Payments take the day lock too, so a balance cannot be paid and changed at the same moment.
const change = (action) =>
  prisma.$transaction(async (tx) => {
    await lockDay(tx);
    return action(tx);
  });
const log = (tx, { actor, allowedBy }, summary) =>
  logActivity({ userId: actor.id, action: 'opening_balance', summary: `Old debt ${summary}`, allowedBy }, tx);

export const addBalance = ({ type, partyId, amount, ...rest }, by) =>
  change(async (tx) => {
    const k = KINDS[type];
    const party = await tx[k.party].findUnique({ where: { id: partyId, ...k.own(by.till) } });
    if (!party) throw new AppError(400, 'NO_PARTY', `Choose the ${type}.`);
    const data = terms(party, rest);
    const key = { kind: 'OPENING', [`${k.party}_id`]: partyId, [k.amount]: amount };
    if (await tx[k.table].findFirst({ where: { ...key, ...k.stands, owed_from: data.owed_from } })) {
      throw new AppError(409, 'ALREADY_SAVED', `${rs(amount)} from this date was already entered for ${party.name}.`);
    }
    const saved = await tx[k.table].create({
      data: { ...key, ...k.own(by.till), ...data, ...k.create(by.actor.id), [k.paidStatus]: 'UNPAID' },
      include: { [k.party]: true },
    });
    await log(tx, by, `added: ${k.says(party.name)} ${rs(amount)} from ${rest.owedFrom}`);
    return toBalance(type, saved);
  });

export const editBalance = (type, id, { amount, ...rest }, by) =>
  change(async (tx) => {
    const k = KINDS[type];
    const old = await find(tx, k, id, by.till);
    if (old[k.paid].gt(amount)) {
      throw new AppError(409, 'BELOW_PAID', `${rs(old[k.paid])} of this was already paid, so it cannot be less than that.`);
    }
    const saved = await tx[k.table].update({
      where: { id },
      data: { ...terms(old[k.party], rest), [k.amount]: amount },
      include: { [k.party]: true },
    });
    await tx[k.table].update({ where: { id }, data: { [k.paidStatus]: paidStatus(saved[k.amount], saved[k.paid]) } });
    const was = `${rs(old[k.amount])} from ${day(old.owed_from)}`;
    await log(tx, by, `changed: ${k.says(old[k.party].name)} ${rs(amount)} from ${rest.owedFrom} (was ${was})`);
    return toBalance(type, saved);
  });

export const deleteBalance = (type, id, by) =>
  change(async (tx) => {
    const k = KINDS[type];
    const old = await find(tx, k, id, by.till);
    if (!old[k.paid].isZero()) throw new AppError(409, 'HAS_PAYMENTS', 'Part of this was already paid. Cancel that payment first.');
    // Kept as cancelled: a cancelled payment may still point at it.
    await tx[k.table].update({ where: { id }, data: k.remove(by.actor.id) });
    await log(tx, by, `deleted: ${k.says(old[k.party].name)} ${rs(old[k.amount])} from ${day(old.owed_from)}`);
  });
