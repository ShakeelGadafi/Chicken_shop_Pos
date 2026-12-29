import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { reconcile } from '../logic/reconcile.js';
import { quantityText } from '../logic/stock.js';
import { RETAIL } from '../logic/till.js';
import { AppError } from '../middleware/error.js';
import { authorize } from '../middleware/permission.js';
import { logActivity } from './activity.service.js';
import { lockOpenDay } from './day.service.js';
import { mainChicken } from './item.service.js';
import { bringIn, findItem, takeBack, takeOut } from './stock.service.js';

const { Decimal } = Prisma;
const TX = { timeout: 30_000, maxWait: 10_000 };
const kg = (qty) => quantityText(qty, 'KG');
const day = (date) => date.toISOString().slice(0, 10);

/** The weighing that counts: one for each chicken and day. */
const current = { replaced_at: null };
const of = (item) => ({ ...current, lines: { some: { item_id: item.id } } });
const ref = (id) => ({ ref_type: 'RECONCILE', ref_id: id });

const toResult = (r) =>
  r && {
    itemId: r.lines[0].item_id,
    name: r.lines[0].item.name,
    used: r.whole_used,
    sold: r.parts_made,
    loss: r.loss_kg,
    lossPct: r.loss_pct,
    weighed: r.lines[0].weighed_qty,
    at: r.created_at,
    user: r.user.name,
  };
const include = { user: { select: { name: true } }, lines: { include: { item: { select: { name: true } } } } };
/** The weight of each chicken on this day. */
export const dayWeights = async (dayId, db = prisma) =>
  (await db.reconcile.findMany({ where: { day_id: dayId, ...current }, orderBy: { id: 'asc' }, include })).map(toResult);

/** Chicken with a stock of its own next to the main chicken, like chicken with skin: same category, sold by kg, not a part. */
const besides = (main) => ({ unit: 'KG', chicken_role: null, category_id: main.category_id });

/** What goes on the scale on this day, the main chicken first. The others only while there is some, or when already weighed. */
const chickens = async (db, dayId) => {
  const main = await mainChicken(db);
  if (!main) return [];
  const weighed = { reconcile_lines: { some: { reconcile: { day_id: dayId, ...current } } } };
  return [main, ...(await db.item.findMany({ where: { ...besides(main), OR: [{ is_active: true, stock_qty: { not: 0 } }, weighed] }, orderBy: { name: 'asc' } }))];
};

/** The last closed day, if this chicken was left to be weighed the next morning. */
const unweighedDay = async (db, item) => {
  const last = await db.day.findFirst({ where: { till: RETAIL, status: 'CLOSED' }, orderBy: { id: 'desc' }, include: { reconciles: { where: of(item) } } });
  if (!last || last.reconciles.length) return null;
  if (item.chicken_role === 'WHOLE') return last;
  // None was left that evening, so there was nothing to weigh.
  const { _sum } = await db.stockMovement.aggregate({ where: { item_id: item.id, created_at: { gt: last.closed_at } }, _sum: { qty: true } });
  return item.stock_qty.equals(_sum.qty ?? 0) ? null : last;
};

/** Each chicken to weigh on this day. `mayWait`: it may be left for tomorrow, but never two days in a row. */
export const weighingState = async (db, dayId) => {
  const done = await dayWeights(dayId, db);
  const list = [];
  for (const item of await chickens(db, dayId)) {
    list.push({ id: item.id, name: item.name, done: done.find((d) => d.itemId === item.id) ?? null, mayWait: !(await unweighedDay(db, item)) });
  }
  return list;
};

/** A morning weight belongs to the day before, unless this chicken was already sold today. */
const lateDay = async (tx, openDay, item) => {
  const today = await tx.reconcile.count({ where: { day_id: openDay.id, ...of(item) } });
  const late = today ? null : await unweighedDay(tx, item);
  // By time, not by day: wholesale sells from the same chicken in a day of its own.
  const sold = late && (await tx.stockMovement.count({ where: { item_id: item.id, type: 'SALE', created_at: { gt: late.closed_at } } }));
  return sold ? null : late;
};

/** Everything sold from this chicken since it was last weighed, the parts included. */
const soldSince = async (tx, item, exceptId) => {
  const last = await tx.reconcile.findFirst({ where: { ...of(item), id: { not: exceptId } }, orderBy: { id: 'desc' } });
  const { _sum } = await tx.stockMovement.aggregate({
    where: { item_id: item.id, type: { in: ['SALE', 'CANCEL'] }, created_at: last ? { gt: last.created_at } : undefined },
    _sum: { qty: true },
  });
  return Decimal.max(0, new Decimal(_sum.qty ?? 0).neg());
};

/** One sheet for each chicken. `stockQty` is the stock as if this day's weighing had not been done, so weighing again starts from the same place. */
export const reconcileSheet = async () => {
  const open = await prisma.day.findFirst({ where: { till: RETAIL, status: 'OPEN' } });
  if (!open) throw new AppError(409, 'DAY_NOT_OPEN', 'Open the day first.');
  return prisma.$transaction(async (tx) => {
    const sheets = [];
    for (const item of await chickens(tx, open.id)) {
      const old = await tx.reconcile.findFirst({ where: { day_id: open.id, ...of(item) }, include });
      const moved = old && (await tx.stockMovement.aggregate({ where: { item_id: item.id, ...ref(old.id) }, _sum: { qty: true } }));
      const late = await lateDay(tx, open, item);
      sheets.push({
        done: toResult(old),
        item: { id: item.id, name: item.name, hasParts: item.chicken_role === 'WHOLE' },
        stockQty: item.stock_qty.sub(moved?._sum.qty ?? 0),
        sold: await soldSince(tx, item, old?.id),
        forDate: late && day(late.business_date),
      });
    }
    return sheets;
  });
};

const undo = async (tx, old, entry) => {
  const moves = await tx.stockMovement.findMany({ where: ref(old.id), orderBy: { id: 'desc' } });
  for (const m of moves) {
    const back = { ...entry, ...ref(old.id), type: m.type, reason: m.reason, note: 'Weighed again', unit_cost: m.unit_cost };
    if (m.qty.isNegative()) await bringIn(tx, m.item_id, m.qty.neg(), m.batch_id, back);
    else await takeBack(tx, m.item_id, m.qty, m.batch_id, back);
  }
  await tx.reconcile.update({ where: { id: old.id }, data: { replaced_at: new Date() } });
};

export const saveReconcile = (req) =>
  prisma.$transaction(async (tx) => {
    const { itemId, stockQty, weighed, reason } = req.body;
    const openDay = await lockOpenDay(tx);
    const old = await tx.reconcile.findFirst({ where: { day_id: openDay.id, ...of({ id: itemId }) } });
    if (old) await undo(tx, old, { day_id: openDay.id, user_id: req.user.id });

    const main = await mainChicken(tx);
    if (!main) throw new AppError(409, 'NO_WHOLE_CHICKEN', 'Choose the main chicken in Settings first.');
    const item = await tx.item.findFirst({ where: { id: itemId, OR: [{ id: main.id }, besides(main)] } });
    if (!item) throw new AppError(409, 'NOT_WEIGHED_HERE', 'This item is not weighed here. Load the page again.');
    await findItem(tx, item.id, stockQty);
    const late = await lateDay(tx, openDay, item);
    const sold = await soldSince(tx, item);
    const r = reconcile({ system: item.stock_qty, weighed, sold });
    const extra = r.loss.isNegative();
    if (extra && !reason) {
      throw new AppError(409, 'CHECK_WEIGHTS', 'There is more chicken than there should be. Did you forget to enter a purchase? If the weight is right, enter the reason.');
    }

    const settings = await tx.settings.findUniqueOrThrow({ where: { id: 1 } });
    const high = r.lossPct?.gte(settings.normal_loss_pct.add(settings.loss_pin_points));
    const figures = `sold ${kg(sold)}, left ${kg(weighed)}, wastage ${kg(r.loss)}${r.lossPct ? ` (${r.lossPct}%)` : ''}`;
    const summary = `${item.name} weighed${old ? ' again' : ''}${late ? ` for ${day(late.business_date)}` : ''}: ${figures}`;
    const allowedBy = await authorize(req, [{ action: 'stock.reconcile', summary, overLimit: extra || high }], tx);

    const day_id = (late ?? openDay).id;
    const saved = await tx.reconcile.create({
      data: {
        day_id,
        whole_used: r.used,
        parts_made: sold,
        loss_kg: r.loss,
        loss_pct: r.lossPct,
        loss_value: extra ? 0 : r.loss.mul(item.cost_price).toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
        user_id: req.user.id,
        override_by: allowedBy,
        override_reason: reason || null,
        lines: {
          create: { item_id: item.id, system_qty: item.stock_qty, weighed_qty: weighed, diff: r.loss.neg(), cost_before: item.cost_price, cost_per_kg: item.cost_price },
        },
      },
      include,
    });
    const entry = { ...ref(saved.id), day_id, user_id: req.user.id, unit_cost: item.cost_price };
    if (extra) await bringIn(tx, item.id, r.loss.neg(), null, { ...entry, type: 'RECONCILE' });
    else await takeOut(tx, item.id, r.loss, { ...entry, type: 'WASTAGE', reason: 'Missing when weighed' });

    await logActivity({ userId: req.user.id, action: 'reconcile', summary: reason ? `${summary}. ${reason}` : summary, allowedBy }, tx);
    return toResult(saved);
  }, TX);
