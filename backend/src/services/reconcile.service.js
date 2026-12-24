import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { reconcile } from '../logic/reconcile.js';
import { quantityText } from '../logic/stock.js';
import { AppError } from '../middleware/error.js';
import { authorize } from '../middleware/permission.js';
import { logActivity } from './activity.service.js';
import { lockOpenDay } from './day.service.js';
import { bringIn, findItem, takeBack, takeOut } from './stock.service.js';

const { Decimal } = Prisma;
const TX = { timeout: 30_000, maxWait: 10_000 };
const kg = (qty) => quantityText(qty, 'KG');

/** Everything that must be weighed: the whole chicken and its parts. */
const chickenItems = (db) =>
  db.item.findMany({
    where: { chicken_role: { not: null }, OR: [{ is_active: true }, { stock_qty: { not: 0 } }] },
    orderBy: [{ chicken_role: 'asc' }, { id: 'asc' }],
  });
export const needsReconcile = async (db) => (await chickenItems(db)).length > 0;
const current = { replaced_at: null };
const ref = (id) => ({ ref_type: 'RECONCILE', ref_id: id });

const toResult = (r) =>
  r && {
    used: r.whole_used,
    made: r.parts_made,
    loss: r.loss_kg,
    lossPct: r.loss_pct,
    at: r.created_at,
    user: r.user.name,
    lines: r.lines.map((l) => ({ itemId: l.item_id, weighed: l.weighed_qty, made: l.diff })),
  };
const include = { user: { select: { name: true } }, lines: { orderBy: { id: 'asc' } } };
export const currentReconcile = async (dayId, db = prisma) =>
  toResult(await db.reconcile.findFirst({ where: { day_id: dayId, ...current }, include }));

/** `stockQty` is the stock as if this day's reconcile had not been done, so a redo starts from the same place. */
export const reconcileSheet = async () => {
  const open = await prisma.day.findFirst({ where: { status: 'OPEN' } });
  if (!open) throw new AppError(409, 'DAY_NOT_OPEN', 'Open the day first.');
  return prisma.$transaction(async (tx) => {
    const old = await tx.reconcile.findFirst({ where: { day_id: open.id, ...current } });
    const moved = old ? await tx.stockMovement.groupBy({ by: ['item_id'], where: ref(old.id), _sum: { qty: true } }) : [];
    const byItem = new Map(moved.map((m) => [m.item_id, m._sum.qty]));
    return {
      done: await currentReconcile(open.id, tx),
      items: (await chickenItems(tx)).map((i) => ({
        id: i.id,
        name: i.name,
        role: i.chicken_role,
        stockQty: i.stock_qty.sub(byItem.get(i.id) ?? 0),
      })),
    };
  });
};

const soldToday = (dayId, itemId) => ({ item_id: itemId, bill: { day_id: dayId, kind: 'SALE' } });

const undo = async (tx, old, entry) => {
  const moves = await tx.stockMovement.findMany({ where: ref(old.id), orderBy: { id: 'desc' } });
  for (const m of moves) {
    const back = { ...entry, ...ref(old.id), type: m.type, reason: m.reason, note: 'Weighed again', unit_cost: m.unit_cost };
    if (m.qty.isNegative()) await bringIn(tx, m.item_id, m.qty.neg(), m.batch_id, back);
    else await takeBack(tx, m.item_id, m.qty, m.batch_id, back);
  }
  for (const l of old.lines.filter((x) => !x.cost_per_kg.equals(x.cost_before))) {
    // A delivery since then may have set a newer cost. That one stays.
    await tx.item.updateMany({ where: { id: l.item_id, cost_price: l.cost_per_kg }, data: { cost_price: l.cost_before } });
    await tx.billLine.updateMany({ where: soldToday(old.day_id, l.item_id), data: { cost_at_sale: l.cost_before } });
  }
  await tx.reconcile.update({ where: { id: old.id }, data: { replaced_at: new Date() } });
};

export const saveReconcile = (req) =>
  prisma.$transaction(async (tx) => {
    const { items: weighed, reason } = req.body;
    const openDay = await lockOpenDay(tx);
    const entry = { day_id: openDay.id, user_id: req.user.id };
    const old = await tx.reconcile.findFirst({ where: { day_id: openDay.id, ...current }, include: { lines: true } });
    if (old) await undo(tx, old, entry);

    const items = await chickenItems(tx);
    const wholes = items.filter((i) => i.chicken_role === 'WHOLE');
    if (wholes.length !== 1) throw new AppError(409, 'NO_WHOLE_CHICKEN', 'Choose the whole chicken item in Settings first.');
    const byId = new Map(weighed.map((w) => [w.itemId, w]));
    const missing = items.find((i) => !byId.has(i.id));
    if (missing) throw new AppError(400, 'NOT_WEIGHED', `Weigh ${missing.name} too. Enter 0 if none is left.`);
    for (const i of items) await findItem(tx, i.id, byId.get(i.id).stockQty);

    const [whole] = wholes;
    const parts = items.filter((i) => i !== whole);
    const row = (i) => ({ id: i.id, system: i.stock_qty, weighed: byId.get(i.id).weighed, cost: i.cost_price, sellPrice: i.sell_price });
    const r = reconcile({ whole: row(whole), parts: parts.map(row) });

    if (r.wrong && !reason) {
      throw new AppError(409, 'CHECK_WEIGHTS', 'The weights do not add up: there is more chicken than the system has. Did you forget a delivery? If the weights are right, enter the reason.');
    }
    const settings = await tx.settings.findUniqueOrThrow({ where: { id: 1 } });
    const high = r.lossPct?.gte(settings.normal_loss_pct.add(settings.loss_pin_points));
    const figures = `used ${kg(r.used)}, made ${kg(r.totalMade)}, loss ${kg(r.loss)}${r.lossPct ? ` (${r.lossPct}%)` : ''}`;
    const summary = `Chicken weighed${old ? ' again' : ''}: ${figures}`;
    const allowedBy = await authorize(req, [{ action: 'stock.reconcile', summary, overLimit: r.wrong || high }], tx);

    const saved = await tx.reconcile.create({
      data: {
        day_id: openDay.id,
        whole_used: r.used,
        parts_made: r.totalMade,
        loss_kg: r.loss,
        loss_pct: r.lossPct,
        loss_value: r.wrong ? 0 : r.loss.mul(whole.cost_price).toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
        user_id: req.user.id,
        override_by: allowedBy,
        override_reason: reason || null,
        lines: {
          create: items.map((i) => ({
            item_id: i.id,
            system_qty: i.stock_qty,
            weighed_qty: byId.get(i.id).weighed,
            diff: r.made.get(i.id) ?? r.used.neg(),
            cost_before: i.cost_price,
            cost_per_kg: r.costs.get(i.id) ?? i.cost_price,
          })),
        },
      },
      include,
    });

    const move = (item, qty, over) => {
      const data = { ...entry, ...ref(saved.id), type: 'RECONCILE', unit_cost: r.costs.get(item.id) ?? item.cost_price, ...over };
      return qty.isNegative() ? takeOut(tx, item.id, qty.neg(), data) : bringIn(tx, item.id, qty, null, data);
    };
    for (const p of parts) {
      await move(p, r.made.get(p.id));
      if (!r.costs.has(p.id)) continue;
      const cost = r.costs.get(p.id);
      await tx.item.update({ where: { id: p.id }, data: { cost_price: cost } });
      await tx.billLine.updateMany({ where: soldToday(openDay.id, p.id), data: { cost_at_sale: cost } });
    }
    if (r.loss.isNegative()) await move(whole, r.used.neg());
    else {
      await move(whole, r.totalMade.neg());
      await move(whole, r.loss.neg(), { type: 'WASTAGE', reason: 'Cutting loss' });
    }
    for (const i of await tx.item.findMany({ where: { id: { in: items.map((x) => x.id) } } })) {
      if (!i.stock_qty.equals(byId.get(i.id).weighed)) throw new Error(`Reconcile left ${i.name} at ${i.stock_qty}`);
    }

    await logActivity({ userId: req.user.id, action: 'reconcile', summary: reason ? `${summary}. ${reason}` : summary, allowedBy }, tx);
    return toResult(saved);
  }, TX);
