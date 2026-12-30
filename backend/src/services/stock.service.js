import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { quantityText, takeFrom } from '../logic/stock.js';
import { billCode } from '../logic/till.js';
import { AppError } from '../middleware/error.js';
import { authorize } from '../middleware/permission.js';
import { logActivity } from './activity.service.js';
import { lockOpenDay } from './day.service.js';
import { canSeeCost, mainChicken } from './item.service.js';

const { Decimal } = Prisma;
const TX = { timeout: 30_000, maxWait: 10_000 };
const ZERO = new Decimal(0);
const total = (rows) => rows.reduce((sum, r) => sum.add(r.qty_left ?? r.qty), ZERO);
const day = (date) => date.toISOString().slice(0, 10);

const batchesOf = (tx, itemId) =>
  tx.batch.findMany({ where: { item_id: itemId, qty_left: { gt: 0 } }, orderBy: [{ expiry_date: 'asc' }, { id: 'asc' }] });

/**
 * The only place that changes stock: the ledger, the expiry batches and the cached balance, together.
 * parts: [{ batchId or null, qty (signed) }]. The caller holds the open day's lock.
 */
const move = async (tx, itemId, parts, entry) => {
  const real = parts.filter((p) => !p.qty.isZero());
  if (!real.length) return;
  await tx.stockMovement.createMany({ data: real.map((p) => ({ ...entry, item_id: itemId, batch_id: p.batchId, qty: p.qty })) });
  for (const p of real) {
    if (p.batchId) await tx.batch.update({ where: { id: p.batchId }, data: { qty_left: { increment: p.qty } } });
  }
  await tx.item.update({ where: { id: itemId }, data: { stock_qty: { increment: total(real) } } });
};

const minus = (parts) => parts.map((p) => ({ ...p, qty: p.qty.neg() }));

/** What expires first goes first. Stock may go below zero: a sale is never blocked. */
export const takeOut = async (tx, itemId, qty, entry) =>
  move(tx, itemId, minus(takeFrom(await batchesOf(tx, itemId), qty)), entry);

/** Into a batch, or null for no date. Stock that is below zero is filled first, so batches never hold more than the stock. */
export const bringIn = async (tx, itemId, qty, batchId, entry) => {
  if (!batchId) return move(tx, itemId, [{ batchId: null, qty }], entry);
  const item = await tx.item.findUnique({ where: { id: itemId } });
  const room = Decimal.max(0, item.stock_qty.add(qty).sub(total(await batchesOf(tx, itemId))));
  const dated = Decimal.min(qty, room);
  return move(tx, itemId, [{ batchId, qty: dated }, { batchId: null, qty: qty.sub(dated) }], entry);
};

/** Undoes a delivery: its own batch first, then stock without a date, then what expires first. */
export const takeBack = async (tx, itemId, qty, batchId, entry) => {
  const item = await tx.item.findUnique({ where: { id: itemId } });
  const batches = await batchesOf(tx, itemId);
  const own = batches.filter((b) => b.id === batchId);
  const undated = { id: null, qty_left: Decimal.max(0, item.stock_qty.sub(total(batches))) };
  const others = batches.filter((b) => b.id !== batchId);
  return move(tx, itemId, minus(takeFrom([...own, undated, ...others], qty)), entry);
};

export const findItem = async (tx, id, stockSeen) => {
  const item = await tx.item.findUnique({ where: { id } });
  if (!item) throw new AppError(404, 'NOT_FOUND', 'This item no longer exists.');
  if (!item.stock_qty.equals(stockSeen)) {
    throw new AppError(
      409,
      'STOCK_CHANGED',
      `Stock of ${item.name} changed from ${quantityText(stockSeen, item.unit)} to ${quantityText(item.stock_qty, item.unit)} in the meantime. Check it and enter it again.`,
      { itemId: id },
    );
  }
  return item;
};
export const checkWhole = (item, qtys) => {
  if (item.unit !== 'KG' && qtys.some((q) => !new Decimal(q).isInteger())) {
    throw new AppError(400, 'WHOLE_UNITS', `${item.name} is counted in whole units.`);
  }
};

/** Refused for a chicken part, unless no main chicken is chosen. */
export const checkOwnStock = async (tx, item) => {
  if (item.chicken_role === 'PART' && (await mainChicken(tx))) {
    throw new AppError(409, 'NO_OWN_STOCK', `${item.name} is cut from the main chicken and has no stock of its own. Enter the main chicken instead.`);
  }
};

export const recordWastage = (req) =>
  prisma.$transaction(async (tx) => {
    const { itemId, qty, stockQty, expiryDate, reason, note } = req.body;
    const openDay = await lockOpenDay(tx);
    // A bad part is taken off the main chicken it was cut from.
    const part = await tx.item.findFirst({ where: { id: itemId, chicken_role: 'PART' } });
    const main = part && (await mainChicken(tx));
    const item = await findItem(tx, main?.id ?? itemId, stockQty);
    const name = part?.name ?? item.name;
    checkWhole(item, [qty]);

    const batches = await batchesOf(tx, item.id);
    let from = batches;
    if (expiryDate !== undefined) {
      from = batches.filter((b) => day(b.expiry_date) === expiryDate);
      const there = expiryDate ? total(from) : item.stock_qty.sub(total(batches));
      // Without dated batches, stock may go below zero, as it does for a sale.
      if (batches.length && there.lt(qty)) {
        throw new AppError(409, 'BATCH_SHORT', `Only ${quantityText(there, item.unit)} of ${item.name} has this date.`);
      }
      if (expiryDate && !from.length) throw new AppError(409, 'BATCH_SHORT', `No ${item.name} has this date.`);
    }

    const summary = `Wastage: ${name} ${quantityText(qty, item.unit)}, ${reason.toLowerCase()}${note && ` (${note})`}`;
    const allowedBy = await authorize(req, [{ action: 'stock.wastage', summary }], tx);
    await move(tx, item.id, minus(takeFrom(from, qty)), {
      type: 'WASTAGE', reason, note: [main && name, note].filter(Boolean).join(', ') || null, unit_cost: item.cost_price, day_id: openDay.id, user_id: req.user.id,
    });
    await logActivity({ userId: req.user.id, action: 'wastage', summary, allowedBy }, tx);
  }, TX);

/** For a count by date: what each date must gain or lose. New stock of a date gets its own batch. */
const dateParts = async (tx, item, counted, dates) => {
  const wanted = new Map(dates.map((d) => [d.expiryDate, new Decimal(d.qty)]));
  if (wanted.size !== dates.length) throw new AppError(400, 'SAME_DATE', `${item.name} has the same expiry date twice.`);
  const dated = total([...wanted.values()].map((qty) => ({ qty })));
  if (dated.gt(counted)) throw new AppError(400, 'DATES_OVER', `The dates of ${item.name} add up to more than the count.`);

  const batches = await batchesOf(tx, item.id);
  const parts = [];
  for (const date of new Set([...batches.map((b) => day(b.expiry_date)), ...wanted.keys()])) {
    const have = batches.filter((b) => day(b.expiry_date) === date);
    const diff = (wanted.get(date) ?? ZERO).sub(total(have));
    if (diff.isNegative()) parts.push(...minus(takeFrom(have, diff.neg())));
    else if (diff.gt(0)) {
      const batch = await tx.batch.create({ data: { item_id: item.id, expiry_date: new Date(date), qty_in: diff, qty_left: 0 } });
      parts.push({ batchId: batch.id, qty: diff });
    }
  }
  return [...parts, { batchId: null, qty: counted.sub(item.stock_qty).sub(total(parts)) }];
};

export const saveCount = (req) =>
  prisma.$transaction(async (tx) => {
    const { reason, items } = req.body;
    const openDay = await lockOpenDay(tx);
    const work = [];
    for (const row of items) {
      const item = await findItem(tx, row.itemId, row.stockQty);
      await checkOwnStock(tx, item);
      checkWhole(item, [row.counted, ...(row.dates ?? []).map((d) => d.qty)]);
      work.push({ ...row, item, counted: new Decimal(row.counted) });
    }

    const changed = work.filter((w) => !w.counted.equals(w.item.stock_qty));
    const lines = changed.map((w) => `${w.item.name} ${quantityText(w.item.stock_qty, w.item.unit)} to ${quantityText(w.counted, w.item.unit)}`);
    const text = lines.join(', ') || 'no difference';
    const shown = lines.length > 3 ? `${lines.slice(0, 3).join(', ')} and ${lines.length - 3} more` : text;
    const allowedBy = await authorize(req, [{ action: 'stock.adjust', summary: `Stock count: ${shown}` }], tx);

    for (const { item, counted, dates } of work) {
      const entry = { type: 'ADJUST', reason, unit_cost: item.cost_price, day_id: openDay.id, user_id: req.user.id };
      const diff = counted.sub(item.stock_qty);
      if (dates) await move(tx, item.id, await dateParts(tx, item, counted, dates), entry);
      else if (diff.isNegative()) await takeOut(tx, item.id, diff.neg(), entry);
      else await bringIn(tx, item.id, diff, null, entry);
    }
    await logActivity({ userId: req.user.id, action: 'stock_count', summary: `Stock count, ${work.length} counted: ${text}. ${reason}`, allowedBy }, tx);
    return { counted: work.length, changed: changed.length };
  }, TX);

/** What is left of each expiry date, soonest first, and the batch numbers it came with. */
export const listBatches = async () => {
  const rows = await prisma.batch.groupBy({
    by: ['item_id', 'expiry_date'],
    where: { qty_left: { gt: 0 } },
    _sum: { qty_left: true },
    orderBy: [{ expiry_date: 'asc' }, { item_id: 'asc' }],
  });
  const keyOf = (b) => `${b.item_id} ${day(b.expiry_date)}`;
  const numbered = await prisma.batch.findMany({
    where: { qty_left: { gt: 0 }, grn_line: { batch_no: { not: '' } } },
    select: { item_id: true, expiry_date: true, grn_line: { select: { batch_no: true } } },
    orderBy: { id: 'asc' },
  });
  const byDate = Map.groupBy(numbered, keyOf);
  return rows.map((r) => ({
    itemId: r.item_id,
    expiryDate: day(r.expiry_date),
    qty: r._sum.qty_left,
    batchNos: [...new Set(byDate.get(keyOf(r))?.map((b) => b.grn_line.batch_no))],
  }));
};

/** The newest movements, of one item or of all. */
export const listMovements = async (user, { itemId, type, since, where } = {}) => {
  const rows = await prisma.stockMovement.findMany({
    where: { item_id: itemId, type, created_at: since && { gte: since }, ...where },
    orderBy: { id: 'desc' },
    take: itemId ? 50 : 1000,
    include: { user: { select: { name: true } }, batch: { select: { expiry_date: true } } },
  });
  const billIds = [...new Set(rows.filter((r) => r.ref_type === 'BILL').map((r) => r.ref_id))];
  const bills = await prisma.bill.findMany({ where: { id: { in: billIds } }, select: { id: true, till: true, bill_no: true } });
  const billNo = new Map(bills.map((b) => [b.id, billCode(b)]));
  const grnIds = [...new Set(rows.filter((r) => r.ref_type === 'GRN').map((r) => r.ref_id))];
  const grns = await prisma.grn.findMany({ where: { id: { in: grnIds } }, select: { id: true, grn_no: true } });
  const grnNo = new Map(grns.map((g) => [g.id, g.grn_no]));
  return rows.map((r) => ({
    id: r.id,
    itemId: r.item_id,
    at: r.created_at,
    qty: r.qty,
    type: r.type,
    reason: r.reason,
    note: r.note,
    billCode: r.ref_type === 'BILL' ? billNo.get(r.ref_id) : null,
    grnNo: r.ref_type === 'GRN' ? grnNo.get(r.ref_id) : null,
    expiryDate: r.batch && day(r.batch.expiry_date),
    user: r.user.name,
    ...(canSeeCost(user) && { cost: r.unit_cost && r.unit_cost.mul(r.qty.abs()).toDecimalPlaces(2, Decimal.ROUND_HALF_UP) }),
  }));
};

export const listWastage = async (user) => {
  const since = new Date(Date.now() - 30 * 86_400_000);
  // Cutting loss of a reconcile that was done again no longer counts.
  const replaced = await prisma.reconcile.findMany({ where: { replaced_at: { gte: since } }, select: { id: true } });
  // Only cutting loss has a ref_id. Asked as OR, because "not in" alone would also drop rows without one.
  const where = { OR: [{ ref_id: null }, { ref_id: { notIn: replaced.map((r) => r.id) } }] };
  return listMovements(user, { type: 'WASTAGE', since, where });
};
