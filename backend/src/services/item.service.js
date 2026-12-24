import { prisma } from '../config/prisma.js';
import { rs } from '../logic/billing.js';
import { businessDate } from '../logic/dates.js';
import { AppError } from '../middleware/error.js';
import { logActivity } from './activity.service.js';

export const canSeeCost = (user) => user.role === 'OWNER' || user.permissions.includes('reports.view');

const toItem = (i, user) => ({
  id: i.id,
  name: i.name,
  categoryId: i.category_id,
  unit: i.unit,
  sellPrice: i.sell_price,
  ...(canSeeCost(user) && { costPrice: i.cost_price }),
  barcode: i.barcode,
  lowStockLevel: i.low_stock_level,
  chickenRole: i.chicken_role,
  trackExpiry: i.track_expiry,
  isActive: i.is_active,
  stockQty: i.stock_qty,
  photo: i.photo_at && `/photos/${i.id}?v=${i.photo_at.getTime()}`,
});

const clash = (err) => {
  if (err.code === 'P2002') throw new AppError(409, 'BARCODE_USED', 'Another item already has this barcode.');
  if (err.code === 'P2003') throw new AppError(400, 'NO_CATEGORY', 'Choose a category.');
  throw err;
};

export const listItems = async (user) => {
  const items = await prisma.item.findMany({ orderBy: [{ category: { sort: 'asc' } }, { id: 'asc' }] });
  return items.map((i) => toItem(i, user));
};

/** Every selling price is recorded, so "yesterday" and the price history can be shown. */
const setPrice = async (tx, item, price, userId) => {
  if (item.sell_price.equals(price)) return;
  await tx.item.update({ where: { id: item.id }, data: { sell_price: price } });
  await tx.priceChange.create({ data: { item_id: item.id, price, user_id: userId } });
  await logActivity(
    { userId, action: 'item_price', summary: `${item.name}: price ${rs(item.sell_price)} to ${rs(price)}` },
    tx,
  );
};

const toData = (body, user) => ({
  name: body.name,
  category_id: body.categoryId,
  unit: body.unit,
  ...(body.costPrice !== undefined && canSeeCost(user) && { cost_price: body.costPrice }),
  barcode: body.barcode,
  low_stock_level: body.lowStockLevel,
  track_expiry: body.trackExpiry,
  is_active: body.isActive,
});

export const createItem = (body, user) =>
  prisma
    .$transaction(async (tx) => {
      const item = await tx.item.create({
        data: { ...toData(body, user), sell_price: body.sellPrice, chicken_role: body.chickenPart ? 'PART' : null },
      });
      await tx.priceChange.create({ data: { item_id: item.id, price: item.sell_price, user_id: user.id } });
      return toItem(item, user);
    })
    .catch(clash);

export const updateItem = (id, body, user) =>
  prisma
    .$transaction(async (tx) => {
      const old = await tx.item.findUnique({ where: { id }, include: { _count: { select: { movements: true } } } });
      if (!old) throw new AppError(404, 'NOT_FOUND', 'This item no longer exists.');
      if (old.unit !== body.unit && old._count.movements) {
        throw new AppError(409, 'UNIT_FIXED', 'This item already has stock history, so how it is sold cannot change. Make a new item instead.');
      }
      const isWhole = old.chicken_role === 'WHOLE';
      if (isWhole && (body.chickenPart || !body.isActive)) {
        throw new AppError(409, 'WHOLE_CHICKEN', 'This is the whole chicken item. Choose a different one in Settings first.');
      }
      await setPrice(tx, old, body.sellPrice, user.id);
      const chicken_role = isWhole ? 'WHOLE' : body.chickenPart ? 'PART' : null;
      return toItem(await tx.item.update({ where: { id }, data: { ...toData(body, user), chicken_role } }), user);
    })
    .catch(clash);

export const updatePrices = (prices, user) =>
  prisma.$transaction(
    async (tx) => {
      const items = await tx.item.findMany({ where: { id: { in: prices.map((p) => p.id) } } });
      const byId = new Map(items.map((i) => [i.id, i]));
      for (const { id, price } of prices) if (byId.has(id)) await setPrice(tx, byId.get(id), price, user.id);
    },
    { timeout: 30_000 },
  );

/** What each item cost the customer at the end of yesterday. Items added today have none. */
export const yesterdayPrices = async () => {
  const midnight = new Date(`${businessDate()}T00:00:00+05:30`);
  const rows = await prisma.priceChange.findMany({
    where: { created_at: { lt: midnight } },
    distinct: ['item_id'],
    orderBy: [{ item_id: 'asc' }, { id: 'desc' }],
  });
  return Object.fromEntries(rows.map((r) => [r.item_id, r.price]));
};

export const priceHistory = async (id) => {
  const rows = await prisma.priceChange.findMany({
    where: { item_id: id },
    orderBy: { id: 'desc' },
    take: 10,
    include: { user: { select: { name: true } } },
  });
  return rows.map((r) => ({ id: r.id, price: r.price, at: r.created_at, user: r.user.name }));
};

export const savePhoto = async (id, data, user) => {
  // The browser sends a shrunk JPEG. Anything else is refused, since photos are served back to every screen.
  if (!Buffer.isBuffer(data) || data.readUIntBE(0, 3) !== 0xffd8ff) {
    throw new AppError(400, 'BAD_PHOTO', 'This photo could not be read. Try a JPG or PNG.');
  }
  if (!(await prisma.item.count({ where: { id } }))) throw new AppError(404, 'NOT_FOUND', 'This item no longer exists.');
  const [, item] = await prisma.$transaction([
    prisma.itemPhoto.upsert({ where: { item_id: id }, create: { item_id: id, data }, update: { data } }),
    prisma.item.update({ where: { id }, data: { photo_at: new Date() } }),
  ]);
  return toItem(item, user);
};

export const readPhoto = async (id) => (await prisma.itemPhoto.findUnique({ where: { item_id: id } }))?.data;

export const listCategories = async () => {
  const rows = await prisma.category.findMany({
    orderBy: [{ sort: 'asc' }, { id: 'asc' }],
    include: { _count: { select: { items: true } } },
  });
  return rows.map((c) => ({ id: c.id, name: c.name, items: c._count.items }));
};

const categoryClash = (err) => {
  if (err.code === 'P2002') throw new AppError(409, 'NAME_USED', 'There is already a category with this name.');
  if (err.code === 'P2025') throw new AppError(404, 'NOT_FOUND', 'This category no longer exists.');
  if (err.code === 'P2003') throw new AppError(409, 'CATEGORY_USED', 'Move its items to another category first.');
  throw err;
};
export const createCategory = async ({ name }) => {
  const last = await prisma.category.aggregate({ _max: { sort: true } });
  return prisma.category.create({ data: { name, sort: (last._max.sort ?? -1) + 1 } }).catch(categoryClash);
};
export const renameCategory = (id, { name }) =>
  prisma.category.update({ where: { id }, data: { name } }).catch(categoryClash);
export const deleteCategory = (id) => prisma.category.delete({ where: { id } }).catch(categoryClash);
