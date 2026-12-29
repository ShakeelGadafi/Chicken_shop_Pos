import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { rs } from '../logic/billing.js';
import { businessDate } from '../logic/dates.js';
import { mayOpen } from '../logic/permissions.js';
import { RETAIL, WHOLESALE } from '../logic/till.js';
import { quantityText } from '../logic/stock.js';
import { backupState } from './backup.service.js';
import { currentDay } from './day.service.js';
import { listCustomers } from './party.service.js';
import { dayWeights, weighingState } from './reconcile.service.js';
import { listBatches } from './stock.service.js';
import { listOpenBills, OUR_CHEQUES } from './supplier-bill.service.js';

const { Decimal } = Prisma;
const EXPIRY_WARN_DAYS = 7;
const DUE_WARN_DAYS = 3;

const can = (user, ...wanted) => user.role === 'OWNER' || user.permissions.some((p) => wanted.some((w) => p.startsWith(w)));
export const seesCustomers = (user) => mayOpen(user, 'customers') && can(user, 'money.customer_payment', 'billing.credit');
const seesSuppliers = (user) => mayOpen(user, 'suppliers') && can(user, 'money.supplier_payment');

/** Whole days from today in the shop until this date. Below zero has passed. */
const daysLeft = (date) => Math.round((new Date(date) - new Date(businessDate())) / 86_400_000);
const late = (days) => `${days} ${days === 1 ? 'day' : 'days'} late`;
const inDays = (days) => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`);
const sumLeft = (bills) => bills.reduce((sum, b) => sum.add(b.left), new Decimal(0));
const isLate = (b) => daysLeft(b.dueDate) < 0;
const soonest = (bills) => Math.min(...bills.map((b) => daysLeft(b.dueDate)));

const dayNotices = async (till) => {
  const { day, notClosed } = await currentDay(till);
  const notWeighed = day && till === RETAIL ? (await weighingState(prisma, day.id)).filter((c) => !c.done && !c.mayWait) : [];
  return [
    notClosed && { id: 'day', tone: 'red', title: 'The last day was not closed', detail: 'Press here to close it', to: '/day-end/close' },
    notWeighed.length && { id: 'weigh', tone: 'red', title: 'Weigh the chicken now', detail: `Not weighed last time: ${notWeighed.map((c) => c.name).join(', ')}`, to: '/day-end' },
  ].filter(Boolean);
};

const priceNotices = async () => {
  const [settings, chicken, day] = await Promise.all([
    prisma.settings.findFirst(),
    prisma.item.count({ where: { is_active: true, chicken_role: { not: null } } }),
    prisma.day.findFirst({ where: { till: RETAIL, status: 'OPEN' } }),
  ]);
  // After midnight the open day still sells at its own prices.
  const today = day?.business_date ?? new Date(businessDate());
  return chicken && !(settings?.prices_checked_on >= today)
    ? [{ id: 'prices', tone: 'red', title: "Check today's chicken prices", detail: 'You are still selling at the old prices', to: '/items/prices' }]
    : [];
};

const backupNotices = async () => {
  const { available, dir, lastError } = await backupState();
  const to = '/settings/backup';
  if (lastError) return [{ id: 'backup', tone: 'red', title: 'The backup did not work', detail: lastError, to }];
  if (available && !dir) return [{ id: 'backup', tone: 'amber', title: 'Shop data has no backup', detail: 'If this computer breaks, you lose everything. Use a USB drive', to }];
  return [];
};

const customerNotices = async (till) =>
  (await listCustomers(till)).flatMap((c) => {
    const go = { to: '/customers', state: { customerId: c.id } };
    const overdue = c.openBills.filter(isLate);
    const owes = sumLeft(c.openBills);
    return [
      overdue.length && { id: `customer-late-${c.id}`, tone: 'red', title: `${c.name} is late to pay`, detail: `${rs(sumLeft(overdue))}, ${late(-soonest(overdue))}`, ...go },
      owes.gt(c.creditLimit) && { id: `customer-limit-${c.id}`, tone: 'amber', title: `${c.name} has too much credit`, detail: `Has to pay ${rs(owes)}. The limit is ${rs(c.creditLimit)}`, ...go },
    ].filter(Boolean);
  });

/** Cheques whose date has come, still in the shop. */
const chequeNotices = async (till) => {
  const { _sum, _count } = await prisma.cheque.aggregate({
    where: { till, status: 'IN_HAND', cheque_date: { lte: new Date(businessDate()) } },
    _sum: { amount: true },
    _count: true,
  });
  if (!_count) return [];
  return [{ id: 'cheques', tone: 'amber', title: `Take ${_count} ${_count === 1 ? 'cheque' : 'cheques'} to the bank`, detail: rs(_sum.amount), to: '/customers/cheques' }];
};

const supplierNotices = async () => {
  const names = new Map((await prisma.supplier.findMany()).map((s) => [s.id, s.name]));
  const due = Map.groupBy((await listOpenBills()).filter((b) => daysLeft(b.dueDate) <= DUE_WARN_DAYS), (b) => b.supplierId);
  return [...due].map(([supplierId, bills]) => {
    const days = soonest(bills);
    return {
      id: `supplier-${supplierId}`,
      tone: days <= 0 ? 'red' : 'amber',
      title: `Pay ${names.get(supplierId)}`,
      detail: `${rs(sumLeft(bills))}, ${days < 0 ? late(-days) : `pay ${inDays(days)}`}`,
      to: '/suppliers/bills',
      state: { supplierId },
    };
  });
};

/** The money for our own cheques must be in the bank before their date. */
const ourChequeNotices = async () => {
  const cheques = (await prisma.supplierPayment.findMany({ where: { ...OUR_CHEQUES, cheque_passed_at: null }, orderBy: { cheque_date: 'asc' } })).map((c) => ({
    ...c,
    days: daysLeft(c.cheque_date),
  }));
  const notice = (id, tone, list, title, detail) => list.length && { id, tone, title: title(rs(list.reduce((sum, c) => sum.add(c.amount), new Decimal(0)))), detail, to: '/suppliers/calendar' };
  const many = (list) => `${list.length} ${list.length === 1 ? 'cheque' : 'cheques'}`;
  const coming = cheques.filter((c) => c.days >= 0 && c.days <= DUE_WARN_DAYS);
  const gone = cheques.filter((c) => c.days < 0);
  return [
    notice('our-cheques', coming[0]?.days <= 1 ? 'red' : 'amber', coming, (sum) => `Keep ${sum} in the bank`, `For ${many(coming)} to suppliers, ${inDays(coming[0]?.days)}`),
    notice('our-cheques-gone', 'amber', gone, (sum) => `Did ${sum} leave the bank?`, `The date of ${many(gone)} has passed. Mark it on the calendar`),
  ].filter(Boolean);
};

const stockNotices = async () => {
  const all = await prisma.item.findMany({ where: { OR: [{ is_active: true }, { stock_qty: { not: 0 } }] }, orderBy: { name: 'asc' } });
  const byId = new Map(all.map((i) => [i.id, i]));
  const items = all.filter((i) => i.chicken_role !== 'PART'); // the stock of a part is the main chicken's
  const notice = (kind, tone, item, title, detail) => ({ id: `${kind}-${item.id}`, tone, title: `${item.name} ${title}`, detail, to: '/stock', state: { search: item.name } });

  const seen = new Set();
  const expiring = [];
  for (const b of await listBatches()) {
    const days = daysLeft(b.expiryDate);
    // Soonest date first, so the first one of an item is the one to show.
    if (days > EXPIRY_WARN_DAYS || seen.has(b.itemId)) continue;
    seen.add(b.itemId);
    const item = byId.get(b.itemId);
    const left = quantityText(b.qty, item.unit);
    expiring.push(days < 0 ? notice('expiry', 'red', item, 'has expired', `${left} left. Do not sell it`) : notice('expiry', 'amber', item, `expires ${inDays(days)}`, `${left} left`));
  }
  return [
    ...items
      .filter((i) => i.stock_qty.lt(0))
      .map((i) => notice('below', 'red', i, 'stock is wrong', `It shows ${quantityText(i.stock_qty, i.unit)}. Count it, or enter the purchase you forgot`)),
    ...expiring,
    ...items
      .filter((i) => i.low_stock_level.gt(0) && i.stock_qty.gte(0) && i.stock_qty.lte(i.low_stock_level))
      .map((i) => notice('low', 'amber', i, 'is almost finished', `Only ${quantityText(i.stock_qty, i.unit)} left`)),
  ];
};

/** What needs attention now, urgent first. Nothing is stored: a notice goes away when its cause does. */
export const listNotifications = async (user, till) => {
  // Prices, stock, suppliers and the backup are looked after in the shop.
  if (till === WHOLESALE) return [...(await dayNotices(till)), ...(await customerNotices(till)), ...(await chequeNotices(till))];
  const lists = await Promise.all([
    dayNotices(till),
    can(user, 'master.items') ? priceNotices() : [],
    user.role === 'OWNER' ? backupNotices() : [],
    seesCustomers(user) ? customerNotices(till) : [],
    seesCustomers(user) ? chequeNotices(till) : [],
    seesSuppliers(user) ? ourChequeNotices() : [],
    seesSuppliers(user) ? supplierNotices() : [],
    can(user, 'stock.') ? stockNotices() : [],
  ]);
  // Each notice leads to a page, so it is only for those who may open it.
  const all = lists.flat().filter((n) => mayOpen(user, n.to.split('/')[1]));
  return [...all.filter((n) => n.tone === 'red'), ...all.filter((n) => n.tone !== 'red')];
};

const daySales = async (user, till) => {
  const { _sum, _count } = await prisma.bill.aggregate({
    where: { day: { till, status: 'OPEN' }, kind: 'SALE', status: 'PAID' },
    _sum: { total: true, cash_amount: true, card_amount: true, cheque_amount: true, credit_amount: true },
    _count: true,
  });
  return {
    bills: _count,
    total: _sum.total ?? 0,
    ...(can(user, 'reports.view') && {
      split: { CASH: _sum.cash_amount ?? 0, CHEQUE: _sum.cheque_amount ?? 0, CARD: _sum.card_amount ?? 0, CREDIT: _sum.credit_amount ?? 0 },
    }),
  };
};
/** What was missing on the last day with a weighing, for each chicken. */
const lastWastage = async () => {
  const r = await prisma.reconcile.findFirst({ where: { replaced_at: null }, orderBy: { id: 'desc' }, include: { day: { select: { business_date: true } } } });
  if (!r) return null;
  const { _sum } = await prisma.reconcile.aggregate({ where: { day_id: r.day_id, replaced_at: null }, _sum: { loss_value: true } });
  return { date: r.day.business_date.toISOString().slice(0, 10), value: _sum.loss_value, chickens: (await dayWeights(r.day_id)).map(({ name, loss }) => ({ name, loss })) };
};
const owed = (bills) => ({ owed: sumLeft(bills), overdue: sumLeft(bills.filter(isLate)) });

/** The cash that should be in the drawer is never here: the count at day end is done without knowing it. */
export const homeFigures = async (user, till) => ({
  sales: await daySales(user, till),
  ...(can(user, 'reports.view') && { wastage: await lastWastage() }),
  ...(seesCustomers(user) && { customers: owed((await listCustomers(till)).flatMap((c) => c.openBills)) }),
  ...(seesSuppliers(user) && { suppliers: owed(await listOpenBills()) }),
});
