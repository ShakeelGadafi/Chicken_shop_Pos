import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { lineTotal, rs } from '../logic/billing.js';
import { orderStatus, purchaseNo } from '../logic/buying.js';
import { businessDate } from '../logic/dates.js';
import { changesOf } from '../logic/history.js';
import { quantityText } from '../logic/stock.js';
import { AppError } from '../middleware/error.js';
import { authorize } from '../middleware/permission.js';
import { logActivity, logEdit } from './activity.service.js';
import { lockOpenDay } from './day.service.js';
import { checkPhoto, checkPrinted, describePrices, setPrice } from './item.service.js';
import { binPhoto, emptyBin, keepPhoto, putPhoto, readStored } from './photo.service.js';
import { bringIn, checkOwnStock, checkWhole, takeBack } from './stock.service.js';
import { METHOD } from './supplier-bill.service.js';

const { Decimal } = Prisma;
const TX = { timeout: 30_000, maxWait: 10_000 };
const day = (date) => date && date.toISOString().slice(0, 10);

const findSupplier = async (tx, id) => {
  const supplier = await tx.supplier.findUnique({ where: { id } });
  if (!supplier) throw new AppError(400, 'NO_SUPPLIER', 'Choose the supplier.');
  return supplier;
};
const findItems = async (tx, lines) => {
  const items = await tx.item.findMany({ where: { id: { in: lines.map((l) => l.itemId) } } });
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const line of lines) {
    const item = byId.get(line.itemId);
    if (!item) throw new AppError(409, 'ITEM_GONE', 'An item no longer exists. Load the page again.');
    await checkOwnStock(tx, item);
    checkWhole(item, [line.qty]);
  }
  return byId;
};

// ---- Purchase orders: a plan only. They change no stock and no money.

const orderInclude = {
  supplier: { select: { id: true, name: true, phone: true } },
  user: { select: { name: true } },
  lines: { orderBy: { id: 'asc' } },
  grns: { select: { status: true, grn_no: true, lines: { select: { item_id: true, qty: true } } } },
};
const receivedOn = (order) => {
  const got = new Map();
  for (const grn of order.grns.filter((g) => g.status === 'ACTIVE')) {
    for (const l of grn.lines) got.set(l.item_id, l.qty.add(got.get(l.item_id) ?? 0));
  }
  return got;
};
const toOrder = (o) => {
  const received = receivedOn(o);
  return {
    id: o.id,
    poNo: o.po_no,
    status: o.status,
    supplier: o.supplier,
    at: o.created_at,
    expectedDate: day(o.expected_date),
    user: o.user.name,
    grnNos: o.grns.filter((g) => g.status === 'ACTIVE').map((g) => g.grn_no),
    canChange: !o.grns.length,
    lines: o.lines.map((l) => ({ itemId: l.item_id, qty: l.qty, cost: l.expected_cost, received: received.get(l.item_id) ?? '0' })),
  };
};

/** Locked, so an order cannot be edited while a delivery is being saved on it. */
const lockOrder = async (tx, id) => {
  await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${id} FOR UPDATE`;
  const order = await tx.purchaseOrder.findUnique({ where: { id }, include: orderInclude });
  if (!order) throw new AppError(404, 'NOT_FOUND', 'This purchase order no longer exists.');
  return order;
};
const lockUnreceived = async (tx, id) => {
  const order = await lockOrder(tx, id);
  if (order.grns.length) throw new AppError(409, 'HAS_DELIVERY', `A purchase was entered on Order ${order.po_no}, so it cannot be changed.`);
  return order;
};

export const listOrders = async () =>
  (await prisma.purchaseOrder.findMany({ orderBy: { id: 'desc' }, take: 500, include: orderInclude })).map(toOrder);

export const saveOrder = (req, id) =>
  prisma.$transaction(async (tx) => {
    const { supplierId, expectedDate, send, lines } = req.body;
    const old = id && (await lockUnreceived(tx, id));
    const supplier = await findSupplier(tx, supplierId);
    await findItems(tx, lines);
    const allowedBy = await authorize(req, [{ action: 'stock.po', summary: `Purchase order to ${supplier.name}` }], tx);
    const data = {
      supplier_id: supplierId,
      expected_date: expectedDate && new Date(expectedDate),
      status: send || old?.status === 'SENT' ? 'SENT' : 'DRAFT',
      lines: { create: lines.map((l) => ({ item_id: l.itemId, qty: l.qty, expected_cost: l.cost })) },
    };
    if (old) await tx.poLine.deleteMany({ where: { po_id: id } });
    const saved = old
      ? await tx.purchaseOrder.update({ where: { id }, data, include: orderInclude })
      : await tx.purchaseOrder.create({ data: { ...data, user_id: req.user.id }, include: orderInclude });
    // Each item is one line in the history, so a changed quantity or cost shows as from and to.
    const onOrder = await tx.item.findMany({ where: { id: { in: [...(old?.lines ?? []), ...saved.lines].map((l) => l.item_id) } } });
    const fields = [
      ['Supplier', (o) => o.supplier.name],
      ['Expected on', (o) => day(o.expected_date)],
      ['Status', (o) => o.status.toLowerCase()],
      ...onOrder.map((i) => [
        i.name,
        (o) => o.lines.filter((l) => l.item_id === i.id).map((l) => `${quantityText(l.qty, i.unit)} at ${rs(l.expected_cost)}`)[0],
      ]),
    ];
    const summary = `${old ? 'Changed' : 'Made'} Order ${saved.po_no} to ${supplier.name}`;
    await logEdit({ actor: req.user, allowedBy }, { action: 'order', summary, changes: changesOf(fields, old, saved) }, tx);
    return toOrder(saved);
  }, TX);

export const deleteOrder = (req, id) =>
  prisma.$transaction(async (tx) => {
    const order = await lockUnreceived(tx, id);
    const summary = `Delete Order ${order.po_no} to ${order.supplier.name}`;
    const allowedBy = await authorize(req, [{ action: 'stock.po', summary }], tx);
    await tx.poLine.deleteMany({ where: { po_id: id } });
    await tx.purchaseOrder.delete({ where: { id } });
    await logActivity({ userId: req.user.id, action: 'po_deleted', summary: summary.replace('Delete', 'Deleted'), allowedBy }, tx);
  }, TX);

const updateOrderStatus = async (tx, id) => {
  const order = await tx.purchaseOrder.findUnique({ where: { id }, include: orderInclude });
  await tx.purchaseOrder.update({ where: { id }, data: { status: orderStatus(order.lines, receivedOn(order)) } });
};

// ---- Deliveries (GRN)

const deliveryInclude = {
  supplier: { select: { id: true, name: true } },
  user: { select: { name: true } },
  canceller: { select: { name: true } },
  po: { select: { po_no: true } },
  lines: { orderBy: { id: 'asc' } },
  bill: { include: { allocs: { where: { payment: { status: 'ACTIVE' } }, orderBy: { id: 'asc' }, include: { payment: true } } } },
  photo: { select: { grn_id: true } },
};
const toDelivery = (g) => ({
  id: g.id,
  grnNo: g.grn_no,
  status: g.status,
  supplier: g.supplier,
  poId: g.po_id,
  poNo: g.po?.po_no ?? null,
  invoiceNo: g.invoice_no,
  receivedDate: day(g.received_date),
  at: g.created_at,
  total: g.total,
  user: g.user.name,
  cancelReason: g.cancel_reason,
  cancelledBy: g.canceller?.name ?? null,
  cancelledAt: g.cancelled_at,
  dueDate: day(g.bill.due_date),
  paid: g.bill.paid_amount,
  billStatus: g.bill.status,
  payments: g.bill.allocs.map(({ id, amount, payment: p }) => ({ id, amount, method: p.method, chequeNo: p.cheque_no, at: p.created_at })),
  hasPhoto: Boolean(g.photo),
  lines: g.lines.map((l) => ({
    id: l.id,
    itemId: l.item_id,
    qty: l.qty,
    cost: l.unit_cost,
    expiryDate: day(l.expiry_date),
    batchNo: l.batch_no,
    total: l.line_total,
  })),
});

/** Only the paid and cancelled ones stop at the latest 500. An unpaid one is always here, or a late one could be missed. */
export const listDeliveries = async ({ from, to }) => {
  const received_date = { gte: from && new Date(from), lte: to && new Date(to) };
  const find = (statuses, take) =>
    prisma.grn.findMany({ where: { received_date, bill: { status: { in: statuses } } }, orderBy: { id: 'desc' }, take, include: deliveryInclude });
  const rows = await Promise.all([find(['UNPAID', 'PARTIAL']), find(['PAID', 'CANCELLED'], 500)]);
  return rows.flat().map(toDelivery);
};

/** What a line cost. A total sent for cartons may differ from qty x cost only by the rounding of the unit cost. */
const paidFor = ({ qty, cost, total }) => {
  const worked = lineTotal(qty, cost);
  if (total === undefined) return worked;
  if (worked.sub(total).abs().gt(new Decimal(qty).mul('0.005').add('0.01'))) {
    throw new AppError(400, 'BAD_TOTAL', 'A line total does not match its cost. Load the page again.');
  }
  return new Decimal(total);
};

const dueOn = (receivedDate, days) => {
  const due = new Date(receivedDate);
  due.setUTCDate(due.getUTCDate() + days);
  return due;
};

export const receive = (req) =>
  prisma.$transaction(async (tx) => {
    const { requestId, supplierId, poId, invoiceNo, receivedDate, lines, payNow, creditDays } = req.body;
    const openDay = await lockOpenDay(tx);
    const total = lines.reduce((sum, l) => sum.add(paidFor(l)), new Decimal(0));
    const done = await tx.grn.findUnique({ where: { request_id: requestId }, include: deliveryInclude });
    if (done) {
      // Sent again after a lost connection. If the form was edited in between, say so.
      const payment = await tx.supplierPayment.findUnique({ where: { request_id: requestId } });
      const samePay = (payment?.method ?? null) === payNow && (creditDays === undefined || day(done.bill.due_date) === day(dueOn(receivedDate, creditDays)));
      if (samePay && done.total.equals(total) && done.lines.length === lines.length && done.supplier_id === supplierId) return toDelivery(done);
      throw new AppError(409, 'ALREADY_SAVED', `This purchase was already saved as ${purchaseNo(done.grn_no)}. Clear the form. To change it, cancel that one and enter it again.`);
    }

    const supplier = await findSupplier(tx, supplierId);
    const items = await findItems(tx, lines);
    if (receivedDate > businessDate()) throw new AppError(400, 'FUTURE', 'The purchase date is in the future.');
    for (const { itemId, expiryDate } of lines) {
      const item = items.get(itemId);
      if (item.track_expiry && !expiryDate) throw new AppError(400, 'NO_EXPIRY', `Enter the expiry date of ${item.name}.`);
      if (expiryDate && expiryDate < receivedDate) {
        throw new AppError(400, 'EXPIRED', `${item.name} expires before the purchase date. Check the date.`);
      }
    }
    if (poId) {
      const order = await lockOrder(tx, poId);
      if (order.supplier_id !== supplierId) throw new AppError(400, 'OTHER_SUPPLIER', `Order ${order.po_no} is for ${order.supplier.name}.`);
      if (order.status === 'RECEIVED') throw new AppError(409, 'RECEIVED', `Everything on Order ${order.po_no} was already received.`);
    }
    const same =
      invoiceNo &&
      (await tx.grn.findFirst({
        where: { supplier_id: supplierId, status: 'ACTIVE', invoice_no: { equals: invoiceNo, mode: 'insensitive' } },
      }));
    if (same) throw new AppError(409, 'INVOICE_USED', `Invoice ${invoiceNo} from ${supplier.name} was already entered as ${purchaseNo(same.grn_no)}.`);

    // An item on two lines, one for each expiry date, still has one selling price.
    const prices = [...new Map(lines.filter((l) => l.sellPrice).map((l) => [l.itemId, l.sellPrice]))].map(([id, price]) => ({ id, price }));
    for (const { id, price } of prices) if (!items.get(id).sell_price.equals(price)) checkPrinted(items.get(id), price);
    const newPrices = await describePrices(prices);

    const needs = [{ action: 'stock.grn', summary: `Receive goods from ${supplier.name}, ${rs(total)}` }];
    if (payNow) needs.push({ action: 'money.supplier_payment', summary: `Pay ${supplier.name} ${rs(total)} ${METHOD[payNow]}` });
    if (newPrices) needs.push({ action: 'master.items', summary: `Change prices. ${newPrices}` });
    const allowedBy = await authorize(req, needs, tx);

    const grn = await tx.grn.create({
      data: {
        request_id: requestId,
        supplier_id: supplierId,
        po_id: poId,
        invoice_no: invoiceNo,
        received_date: new Date(receivedDate),
        day_id: openDay.id,
        total,
        user_id: req.user.id,
        bill: {
          create: {
            supplier_id: supplierId,
            amount: total,
            owed_from: new Date(receivedDate),
            due_date: dueOn(receivedDate, creditDays ?? supplier.credit_days),
            ...(payNow && { paid_amount: total, status: 'PAID' }),
          },
        },
      },
      include: { bill: true },
    });
    for (const l of lines) {
      const expiry_date = l.expiryDate && new Date(l.expiryDate);
      const line = await tx.grnLine.create({ data: { grn_id: grn.id, item_id: l.itemId, qty: l.qty, unit_cost: l.cost, line_total: paidFor(l), expiry_date, batch_no: l.batchNo } });
      const batch =
        expiry_date &&
        (await tx.batch.create({ data: { item_id: l.itemId, grn_line_id: line.id, expiry_date, qty_in: l.qty, qty_left: 0 } }));
      await bringIn(tx, l.itemId, line.qty, batch?.id ?? null, {
        type: 'GRN', ref_type: 'GRN', ref_id: grn.id, unit_cost: l.cost, day_id: openDay.id, user_id: req.user.id,
      });
      await tx.item.update({ where: { id: l.itemId }, data: { cost_price: l.cost } });
    }
    for (const { id, price } of prices) await setPrice(tx, items.get(id), price, { actor: req.user, allowedBy });
    if (poId) await updateOrderStatus(tx, poId);
    const changes = lines.map((l) => {
      const { name, unit } = items.get(l.itemId);
      return { label: name, from: '', to: `${quantityText(l.qty, unit)}, ${rs(paidFor(l))}` };
    });
    const received = `Received ${purchaseNo(grn.grn_no)} from ${supplier.name}, ${rs(total)}`;
    await logActivity({ userId: req.user.id, action: 'delivery', summary: received, changes, allowedBy }, tx);
    if (payNow) {
      // Pays this delivery itself, not the oldest bill: the driver was paid for these goods.
      await tx.supplierPayment.create({
        data: {
          request_id: requestId,
          supplier_id: supplierId,
          amount: total,
          method: payNow,
          from_drawer: payNow === 'CASH',
          day_id: openDay.id,
          user_id: req.user.id,
          allocs: { create: { bill_id: grn.bill.id, amount: total } },
        },
      });
      await logActivity({ userId: req.user.id, action: 'supplier_payment', summary: `Paid ${supplier.name} ${rs(total)} ${METHOD[payNow]}`, allowedBy }, tx);
    }
    return toDelivery(await tx.grn.findUnique({ where: { id: grn.id }, include: deliveryInclude }));
  }, TX);

export const readBillPhoto = async (id) => {
  const photo = await readStored(await prisma.grnPhoto.findUnique({ where: { grn_id: id } }));
  if (!photo) throw new AppError(404, 'NOT_FOUND', 'There is no bill photo for this purchase.');
  return photo;
};

/** Locked, so of two people changing its photo at the same moment, the second sees what the first did. */
const lockWithPhoto = async (tx, id) => {
  await tx.$queryRaw`SELECT id FROM "Grn" WHERE id = ${id} FOR UPDATE`;
  return tx.grn.findUnique({ where: { id }, include: { photo: { select: { key: true } } } });
};

export const saveBillPhoto = async (req, id) => {
  checkPhoto(req.body);
  await prisma.$transaction(async (tx) => {
    const grn = await lockWithPhoto(tx, id);
    if (!grn) throw new AppError(404, 'NOT_FOUND', 'This purchase no longer exists.');
    const summary = `${grn.photo ? 'Changed' : 'Added'} the bill photo of ${purchaseNo(grn.grn_no)}`;
    // Whoever entered the delivery was allowed to, so their first photo asks for no second PIN.
    const first = !grn.photo && grn.user_id === req.user.id;
    const allowedBy = first ? null : await authorize(req, [{ action: 'stock.grn', summary }], tx);
    const key = await putPhoto('bills', req.body);
    await tx.grnPhoto.upsert({ where: { grn_id: id }, create: { grn_id: id, key }, update: { key, data: null } });
    await keepPhoto(tx, key, grn.photo?.key);
    await logActivity({ userId: req.user.id, action: 'delivery', summary, allowedBy }, tx);
  }, TX);
  await emptyBin();
};

export const deleteBillPhoto = async (req, id) => {
  await prisma.$transaction(async (tx) => {
    const grn = await lockWithPhoto(tx, id);
    if (!grn?.photo) throw new AppError(404, 'NOT_FOUND', 'There is no bill photo for this purchase.');
    const summary = `Delete the bill photo of ${purchaseNo(grn.grn_no)}`;
    const allowedBy = await authorize(req, [{ action: 'stock.grn', summary }], tx);
    await tx.grnPhoto.delete({ where: { grn_id: id } });
    if (grn.photo.key) await binPhoto(tx, grn.photo.key);
    await logActivity({ userId: req.user.id, action: 'delivery', summary: summary.replace('Delete', 'Deleted'), allowedBy }, tx);
  }, TX);
  await emptyBin();
};

export const cancelDelivery = (req, id) =>
  prisma.$transaction(async (tx) => {
    const { reason } = req.body;
    const openDay = await lockOpenDay(tx);
    const grn = await tx.grn.findUnique({ where: { id }, include: { ...deliveryInclude, lines: { include: { batches: true, item: true } } } });
    if (grn?.status !== 'ACTIVE') throw new AppError(409, 'NOT_ACTIVE', 'This purchase was already cancelled.');
    if (!grn.bill.paid_amount.isZero()) {
      throw new AppError(409, 'HAS_PAYMENTS', `${rs(grn.bill.paid_amount)} was paid for this purchase. Cancel that payment first.`);
    }
    const summary = `Cancel ${purchaseNo(grn.grn_no)} from ${grn.supplier.name}, ${rs(grn.total)}`;
    const allowedBy = await authorize(req, [{ action: 'stock.grn_cancel', summary }], tx);

    // Items weighed or counted since then already had the right stock, so taking the delivery out makes them wrong.
    const firstMove = await tx.stockMovement.findFirst({ where: { ref_type: 'GRN', ref_id: id }, orderBy: { id: 'asc' } });
    const itemIds = [...new Set(grn.lines.map((l) => l.item_id))];
    const checked = await tx.stockMovement.findMany({
      where: { item_id: { in: itemIds }, id: { gt: firstMove.id }, OR: [{ type: 'ADJUST' }, { ref_type: 'RECONCILE' }] },
      distinct: ['item_id'],
      include: { item: { select: { name: true } } },
    });

    await tx.grn.update({
      where: { id },
      data: { status: 'CANCELLED', cancelled_by: req.user.id, cancelled_at: new Date(), cancel_reason: reason },
    });
    await tx.supplierBill.update({ where: { grn_id: id }, data: { status: 'CANCELLED' } });
    for (const l of grn.lines) {
      await takeBack(tx, l.item_id, l.qty, l.batches[0]?.id, {
        type: 'GRN_CANCEL', reason, ref_type: 'GRN', ref_id: id, unit_cost: l.unit_cost, day_id: openDay.id, user_id: req.user.id,
      });
    }
    for (const itemId of itemIds) {
      const last = await tx.grnLine.findFirst({ where: { item_id: itemId, grn: { status: 'ACTIVE' } }, orderBy: { id: 'desc' } });
      if (last) await tx.item.update({ where: { id: itemId }, data: { cost_price: last.unit_cost } });
    }
    if (grn.po_id) await updateOrderStatus(tx, grn.po_id);
    await logActivity(
      { userId: req.user.id, action: 'grn_cancelled', summary: `${summary.replace('Cancel', 'Cancelled')}: ${reason}`, allowedBy },
      tx,
    );
    return { countAgain: checked.map((m) => m.item.name) };
  }, TX);
