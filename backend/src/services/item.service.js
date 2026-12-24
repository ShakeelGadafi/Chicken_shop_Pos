import { prisma } from '../config/prisma.js';
import { rs } from '../logic/billing.js';
import { businessDate } from '../logic/dates.js';
import { changesOf } from '../logic/history.js';
import { AppError } from '../middleware/error.js';
import { logActivity, logEdit } from './activity.service.js';

export const canSeeCost = (user) => user.role === 'OWNER' || user.permissions.includes('reports.view');

const toItem = (i, user) => ({
  id: i.id,
  name: i.name,
  categoryId: i.category_id,
  unit: i.unit,
  sellPrice: i.sell_price,
  ...(canSeeCost(user) && { costPrice: i.cost_price }),
  code: i.code,
  barcode: i.barcode,
  brand: i.brand,
  supplierId: i.supplier_id,
  cartonQty: i.carton_qty,
  printedPrice: i.printed_price,
  lowStockLevel: i.low_stock_level,
  chickenRole: i.chicken_role,
  trackExpiry: i.track_expiry,
  isActive: i.is_active,
  stockQty: i.stock_qty,
  photo: i.photo_at && `/photos/${i.id}?v=${i.photo_at.getTime()}`,
});

const withNames = { category: true, supplier: true };
const FIELDS = [
  ['Name', (i) => i.name],
  ['Product code', (i) => i.code],
  ['Barcode', (i) => i.barcode],
  ['Brand', (i) => i.brand],
  ['Category', (i) => i.category.name],
  ['Supplier', (i) => i.supplier?.name],
  ['Sold by', (i) => i.unit.toLowerCase()],
  ['How many in a carton', (i) => i.carton_qty],
  ['Cost price', (i) => rs(i.cost_price)],
  ['Price printed on pack', (i) => i.printed_price && rs(i.printed_price)],
  ['Selling price', (i) => rs(i.sell_price)],
  ['Low-stock level', (i) => i.low_stock_level],
  ['Cut from whole chicken', (i) => i.chicken_role === 'PART'],
  ['Track expiry dates', (i) => i.track_expiry],
  ['Sold in the shop', (i) => i.is_active],
];

const clash = (err) => {
  if (err.code === 'P2002' && String(err.meta?.target).includes('barcode')) {
    throw new AppError(409, 'BARCODE_USED', 'Another item already has this barcode.');
  }
  if (err.code === 'P2002') throw new AppError(409, 'CODE_USED', 'Another item already has this product code.');
  if (err.code === 'P2003') throw new AppError(400, 'NO_CATEGORY', 'Choose the category and the supplier again.');
  throw err;
};

export const listItems = async (user) => {
  const items = await prisma.item.findMany({ orderBy: [{ category: { sort: 'asc' } }, { id: 'asc' }] });
  return items.map((i) => toItem(i, user));
};

/** Every selling price is recorded, so "yesterday" and the price history can be shown. */
const setPrice = async (tx, item, price, { actor, allowedBy }) => {
  if (item.sell_price.equals(price)) return;
  await tx.item.update({ where: { id: item.id }, data: { sell_price: price } });
  await tx.priceChange.create({ data: { item_id: item.id, price, user_id: actor.id } });
  const changes = [{ label: 'Selling price', from: rs(item.sell_price), to: rs(price) }];
  const summary = `${item.name}: price ${rs(item.sell_price)} to ${rs(price)}`;
  await logActivity({ userId: actor.id, action: 'item_price', entityId: item.id, summary, changes, allowedBy }, tx);
};

const toData = (body, user) => ({
  name: body.name,
  category_id: body.categoryId,
  unit: body.unit,
  ...(body.costPrice !== undefined && canSeeCost(user) && { cost_price: body.costPrice }),
  barcode: body.barcode,
  supplier_id: body.supplierId,
  carton_qty: body.cartonQty,
  printed_price: body.printedPrice,
  low_stock_level: body.lowStockLevel,
  track_expiry: body.trackExpiry,
  is_active: body.isActive,
});

/** The brand, spelled as it already is on other items, so "ANCHOR" and "Anchor" stay one brand. */
const brandOf = async (tx, brand) =>
  (brand && (await tx.item.findFirst({ where: { brand: { equals: brand, mode: 'insensitive' } }, orderBy: { id: 'asc' } }))?.brand) || brand;

const nextCode = async (tx) =>
  (await tx.$queryRaw`SELECT (coalesce(max(code::int), 100) + 1)::text AS code FROM "Item" WHERE code ~ '^[0-9]{1,6}$'`)[0].code;

/** A code and a barcode are typed into the same box, so one number must never mean two items. */
const checkCodes = async (tx, { code, barcode }, id) => {
  const other = await tx.item.findFirst({
    where: { id: { not: id }, OR: [...(code ? [{ barcode: code }] : []), ...(barcode ? [{ code: barcode }] : [])] },
  });
  if (other) throw new AppError(409, 'CODE_USED', `${other.name} already uses this number as its code or barcode.`);
};

export const createItem = (body, by) =>
  prisma
    .$transaction(async (tx) => {
      const { actor: user } = by;
      const code = body.code ?? (await nextCode(tx));
      await checkCodes(tx, { code, barcode: body.barcode });
      const brand = await brandOf(tx, body.brand);
      const item = await tx.item.create({
        data: { ...toData(body, user), code, brand, sell_price: body.sellPrice, chicken_role: body.chickenPart ? 'PART' : null },
        include: withNames,
      });
      await tx.priceChange.create({ data: { item_id: item.id, price: item.sell_price, user_id: user.id } });
      const changes = changesOf(FIELDS, null, item).filter((c) => c.to !== 'No');
      await logEdit(by, { action: 'item', entityId: item.id, summary: `Added item ${item.name}`, changes }, tx);
      return toItem(item, user);
    })
    .catch(clash);

export const updateItem = (id, body, by) =>
  prisma
    .$transaction(async (tx) => {
      const old = await tx.item.findUnique({ where: { id }, include: { ...withNames, _count: { select: { movements: true } } } });
      if (!old) throw new AppError(404, 'NOT_FOUND', 'This item no longer exists.');
      if (old.unit !== body.unit && old._count.movements) {
        throw new AppError(409, 'UNIT_FIXED', 'This item already has stock history, so how it is sold cannot change. Make a new item instead.');
      }
      const isWhole = old.chicken_role === 'WHOLE';
      if (isWhole && (body.chickenPart || !body.isActive)) {
        throw new AppError(409, 'WHOLE_CHICKEN', 'This is the whole chicken item. Choose a different one in Settings first.');
      }
      const code = body.code ?? old.code;
      await checkCodes(tx, { code, barcode: body.barcode }, id);
      const brand = await brandOf(tx, body.brand);
      await setPrice(tx, old, body.sellPrice, by);
      const chicken_role = isWhole ? 'WHOLE' : body.chickenPart ? 'PART' : null;
      const item = await tx.item.update({ where: { id }, data: { ...toData(body, by.actor), code, brand, chicken_role }, include: withNames });
      // The selling price already has its own entry.
      const changes = changesOf(FIELDS, { ...old, sell_price: item.sell_price }, item);
      await logEdit(by, { action: 'item', entityId: id, summary: `Changed item ${item.name}`, changes }, tx);
      return toItem(item, by.actor);
    })
    .catch(clash);

/**
 * After a delivery at a new farm price, a part still has the cost of the last cutting. Until the next weighing
 * its cost is expected to move as much as the whole chicken did. Item id → cost, only where that differs.
 * A cost typed in by hand since the last cutting is left alone.
 */
export const expectedCosts = async () => {
  const [parts, whole] = await Promise.all([
    prisma.$queryRaw`
      SELECT DISTINCT ON (l.item_id) l.item_id AS id, l.cost_per_kg AS cost, w.cost_per_kg AS whole
      FROM "ReconcileLine" l
      JOIN "Reconcile" r ON r.id = l.reconcile_id AND r.replaced_at IS NULL AND r.whole_used > 0 AND r.loss_kg >= 0
      JOIN "Item" i ON i.id = l.item_id AND i.chicken_role = 'PART'
      JOIN "ReconcileLine" w ON w.reconcile_id = r.id
      JOIN "Item" wi ON wi.id = w.item_id AND wi.chicken_role = 'WHOLE'
      WHERE l.diff > 0
      ORDER BY l.item_id, l.id DESC`,
    prisma.item.findFirst({ where: { chicken_role: 'WHOLE' } }),
  ]);
  const items = new Map((await prisma.item.findMany({ where: { id: { in: parts.map((p) => p.id) } } })).map((i) => [i.id, i]));
  return Object.fromEntries(
    parts
      .filter((p) => p.whole.gt(0) && !p.whole.equals(whole.cost_price) && items.get(p.id).cost_price.equals(p.cost))
      .map((p) => [p.id, p.cost.mul(whole.cost_price).div(p.whole).toDecimalPlaces(2)]),
  );
};

const NAMED = 4;
/** What the owner is asked to allow. It says "below cost" without the figure, since the cashier is looking too. */
export const describePrices = async (prices) => {
  const [items, expected] = await Promise.all([prisma.item.findMany({ where: { id: { in: prices.map((p) => p.id) } } }), expectedCosts()]);
  const byId = new Map(items.map((i) => [i.id, i]));
  const changes = prices
    .filter((p) => byId.has(p.id) && !byId.get(p.id).sell_price.equals(p.price))
    .map((p) => ({ ...p, item: byId.get(p.id), low: (expected[p.id] ?? byId.get(p.id).cost_price).gt(p.price) }))
    .sort((a, b) => b.low - a.low); // the ones to worry about are never among the "more"
  const named = changes.slice(0, NAMED).map((c) => `${c.item.name}: ${rs(c.item.sell_price)} to ${rs(c.price)}${c.low ? ' (below cost)' : ''}`);
  if (changes.length > NAMED) named.push(`and ${changes.length - NAMED} more`);
  return named.join(', ');
};

/** Selling above the price printed on the pack is an offence, so not even the owner PIN allows it. */
export const checkPrinted = (item, price) => {
  if (item.printed_price?.lt(price)) {
    throw new AppError(409, 'ABOVE_PRINTED', `${item.name} has ${rs(item.printed_price)} printed on the pack. It cannot be sold for more.`);
  }
};
export const refuseAbovePrinted = async (prices) => {
  const items = await prisma.item.findMany({ where: { id: { in: prices.map((p) => p.id) } } });
  for (const { id, price } of prices) checkPrinted(items.find((i) => i.id === id) ?? {}, price);
};

/** An empty list says that today's prices are right as they are. */
export const updatePrices = (prices, by) =>
  prisma.$transaction(
    async (tx) => {
      await tx.settings.updateMany({ data: { prices_checked_on: new Date(businessDate()) } });
      const items = await tx.item.findMany({ where: { id: { in: prices.map((p) => p.id) } } });
      const byId = new Map(items.map((i) => [i.id, i]));
      for (const { id, price } of prices) if (byId.has(id)) await setPrice(tx, byId.get(id), price, by);
      if (!prices.length) await logActivity({ userId: by.actor.id, action: 'prices_confirmed', summary: "Confirmed today's prices", allowedBy: by.allowedBy }, tx);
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

export const savePhoto = async (id, data, by) => {
  // The browser sends a shrunk JPEG. Anything else is refused, since photos are served back to every screen.
  if (!Buffer.isBuffer(data) || data.readUIntBE(0, 3) !== 0xffd8ff) {
    throw new AppError(400, 'BAD_PHOTO', 'This photo could not be read. Try a JPG or PNG.');
  }
  if (!(await prisma.item.count({ where: { id } }))) throw new AppError(404, 'NOT_FOUND', 'This item no longer exists.');
  const [, item] = await prisma.$transaction([
    prisma.itemPhoto.upsert({ where: { item_id: id }, create: { item_id: id, data }, update: { data } }),
    prisma.item.update({ where: { id }, data: { photo_at: new Date() } }),
  ]);
  await logActivity({ userId: by.actor.id, action: 'item', entityId: id, summary: `Changed the photo of ${item.name}`, allowedBy: by.allowedBy });
  return toItem(item, by.actor);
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
const logCategory = ({ actor, allowedBy }, summary, tx) => logActivity({ userId: actor.id, action: 'item_category', summary, allowedBy }, tx);
export const createCategory = ({ name }, by) =>
  prisma
    .$transaction(async (tx) => {
      const last = await tx.category.aggregate({ _max: { sort: true } });
      const saved = await tx.category.create({ data: { name, sort: (last._max.sort ?? -1) + 1 } });
      await logCategory(by, `Added category ${name}`, tx);
      return saved;
    })
    .catch(categoryClash);
export const renameCategory = (id, { name }, by) =>
  prisma
    .$transaction(async (tx) => {
      const old = await tx.category.findUniqueOrThrow({ where: { id } });
      const saved = await tx.category.update({ where: { id }, data: { name } });
      if (old.name !== name) await logCategory(by, `Renamed category ${old.name} to ${name}`, tx);
      return saved;
    })
    .catch(categoryClash);
export const deleteCategory = (id, by) =>
  prisma
    .$transaction(async (tx) => {
      const { name } = await tx.category.delete({ where: { id } });
      await logCategory(by, `Deleted category ${name}`, tx);
    })
    .catch(categoryClash);
