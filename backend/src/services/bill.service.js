import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { billTotals, lineTotal, rs } from '../logic/billing.js';
import { billCode } from '../logic/till.js';
import { AppError } from '../middleware/error.js';
import { authorize } from '../middleware/permission.js';
import { logActivity } from './activity.service.js';
import { giveBackCheque, receiveCheque } from './cheque.service.js';
import { lockOpenDay } from './day.service.js';
import { takeCash } from './drawer.service.js';
import { checkPrinted, cutFrom, mainChicken } from './item.service.js';
import { customerOwes } from './party.service.js';
import { bringIn, takeOut } from './stock.service.js';

const TX = { timeout: 20_000, maxWait: 10_000 };

const include = {
  lines: { orderBy: { id: 'asc' } },
  customer: { select: { id: true, name: true, phone: true } },
  creator: { select: { name: true } },
};

const toBill = (b) => ({
  id: b.id,
  billNo: b.bill_no,
  status: b.status,
  customer: b.customer,
  cashier: b.creator.name,
  at: b.paid_at ?? b.created_at,
  subtotal: b.subtotal,
  discount: b.discount,
  rounding: b.rounding,
  total: b.total,
  method: b.method,
  cardType: b.card_type,
  cardLast4: b.card_last4,
  chequeNo: b.cheque_no,
  chequeDate: b.cheque_date,
  chequeBank: b.cheque_bank,
  chequeOwner: b.cheque_owner,
  cashAmount: b.cash_amount,
  cardAmount: b.card_amount,
  chequeAmount: b.cheque_amount,
  cashReceived: b.cash_received,
  changeGiven: b.change_given,
  creditAmount: b.credit_amount,
  dueDate: b.due_date,
  cancelReason: b.cancel_reason,
  dayId: b.day_id,
  lines: b.lines.map((l) => ({
    id: l.id,
    itemId: l.item_id,
    name: l.name,
    qty: l.qty,
    price: l.unit_price,
    originalPrice: l.original_price,
    total: l.line_total,
  })),
});

const nextBillNo = async (tx, till) => ((await tx.bill.aggregate({ where: { till }, _max: { bill_no: true } }))._max.bill_no ?? 0) + 1;

const findHeld = async (tx, id, till) => {
  const bill = await tx.bill.findUnique({ where: { id } });
  if (bill?.status !== 'HELD' || bill.till !== till) throw new AppError(409, 'NOT_HELD', 'This held bill was already finished or deleted.');
  return bill;
};

/** Each till sells only to its own customers. */
const checkCustomer = async (tx, id, till) => {
  if (id && !(await tx.customer.count({ where: { id, till } }))) throw new AppError(400, 'NO_CUSTOMER', 'Choose the customer again.');
};

/** Works out every price and total from the database. What the screen showed is never trusted. */
const priceLines = async (tx, lines, discount) => {
  const items = await tx.item.findMany({ where: { id: { in: lines.map((l) => l.itemId) } } });
  const main = await mainChicken(tx);
  const byId = new Map(items.map((i) => [i.id, cutFrom(i, main)]));
  const rows = lines.map((line) => {
    const item = byId.get(line.itemId);
    if (!item?.is_active) {
      throw new AppError(409, 'ITEM_GONE', `${item?.name ?? 'An item'} is no longer sold. Remove it from the bill.`);
    }
    const qty = new Prisma.Decimal(line.qty);
    if (item.unit !== 'KG' && !qty.isInteger()) {
      throw new AppError(400, 'WHOLE_UNITS', `${item.name} is sold in whole units.`);
    }
    const price = new Prisma.Decimal(line.price ?? item.sell_price);
    checkPrinted(item, price);
    return {
      item_id: item.id,
      name: item.name,
      qty,
      unit_price: price,
      original_price: price.equals(item.sell_price) ? null : item.sell_price,
      line_total: lineTotal(qty, price),
      cost_at_sale: item.cost_price,
    };
  });
  const totals = billTotals(rows.map((r) => r.line_total), discount);
  if (totals.total.isNegative()) throw new AppError(400, 'DISCOUNT', 'The discount is more than the bill.');
  return { rows, totals, main, partIds: new Set(items.filter((i) => main && i.chicken_role === 'PART').map((i) => i.id)) };
};

const saveBill = async (tx, heldId, data, rows) => {
  if (heldId) {
    await tx.billLine.deleteMany({ where: { bill_id: heldId } });
    return tx.bill.update({ where: { id: heldId }, data: { ...data, lines: { create: rows } }, include });
  }
  return tx.bill.create({ data: { ...data, bill_no: await nextBillNo(tx, data.till), lines: { create: rows } }, include });
};

const creditTerms = async (tx, { customerId, credit, total, day }) => {
  // Locked, so two bills cannot both slip under the same limit.
  if (customerId) await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customerId} FOR UPDATE`;
  const customer = customerId && (await tx.customer.findUnique({ where: { id: customerId } }));
  if (!customer) throw new AppError(400, 'NO_CUSTOMER', 'Choose the customer who is buying on credit.');
  if (!customer.can_buy_on_credit) {
    throw new AppError(409, 'NO_CREDIT', `${customer.name} is not allowed to buy on credit.`);
  }
  if (!credit.isPositive() || credit.isZero()) {
    throw new AppError(400, 'NOTHING_ON_CREDIT', 'Nothing is left for credit. Choose Cash instead.');
  }
  const owes = credit.add(await customerOwes(customer.id, tx));
  const due = new Date(day.business_date);
  due.setUTCDate(due.getUTCDate() + customer.credit_days);
  return {
    data: { method: 'CREDIT', paid_now: total.sub(credit), credit_amount: credit, credit_status: 'UNPAID', owed_from: day.business_date, due_date: due },
    needs: [
      { action: 'billing.credit', summary: `Sell on credit to ${customer.name}` },
      ...(owes.gt(customer.credit_limit)
        ? [
            {
              action: 'billing.over_limit',
              summary: `${customer.name} will have to pay ${rs(owes)}. The limit is ${rs(customer.credit_limit)}`,
            },
          ]
        : []),
    ],
  };
};

const cashTerms = (total, payment) => {
  const change = new Prisma.Decimal(payment.cashReceived).sub(total);
  if (change.isNegative()) throw new AppError(400, 'SHORT', 'The cash received is less than the total.');
  return { data: { method: 'CASH', cash_amount: total, cash_received: payment.cashReceived, change_given: change }, needs: [] };
};

/** A cheque can come back unpaid, so the bill must say whose it is. */
const chequeData = (customerId, amount, cheque) => {
  if (!customerId) throw new AppError(400, 'NO_CUSTOMER', 'Choose the customer who gave the cheque.');
  return {
    cheque_amount: amount,
    cheque_no: cheque.chequeNo,
    cheque_bank: cheque.chequeBank,
    cheque_date: new Date(cheque.chequeDate),
    cheque_owner: cheque.chequeOwner || null,
  };
};
const cardData = (amount, card) => ({ card_amount: amount, card_type: card.cardType, card_last4: card.cardLast4 });

const splitTerms = async (tx, { customerId, payment, total, day }) => {
  const { cash, card, cheque, credit } = payment;
  const parts = [cash, card?.amount ?? 0, cheque?.amount ?? 0, credit].map((v) => new Prisma.Decimal(v));
  if (!parts.reduce((sum, p) => sum.add(p)).equals(total)) throw new AppError(400, 'SPLIT', `The parts must add up to ${rs(total)}.`);
  if (parts.filter((p) => !p.isZero()).length < 2) throw new AppError(400, 'SPLIT', 'Enter at least two ways to pay.');
  const owed = parts[3].isZero() ? { data: { method: 'SPLIT' }, needs: [] } : await creditTerms(tx, { customerId, credit: parts[3], total, day });
  return {
    data: { ...owed.data, cash_amount: parts[0], ...(card && cardData(parts[1], card)), ...(cheque && chequeData(customerId, parts[2], cheque)) },
    needs: owed.needs,
  };
};

const paymentTerms = async (tx, { customerId, payment, total, day }) => {
  if (payment.method === 'CASH') return cashTerms(total, payment);
  if (payment.method === 'CARD') return { data: { method: 'CARD', ...cardData(total, payment) }, needs: [] };
  if (payment.method === 'CHEQUE') return { data: { method: 'CHEQUE', ...chequeData(customerId, total, payment) }, needs: [] };
  if (payment.method === 'SPLIT') return splitTerms(tx, { customerId, payment, total, day });
  const { data, needs } = await creditTerms(tx, { customerId, credit: total.sub(payment.paidNow), total, day });
  return { data: { ...data, cash_amount: payment.paidNow }, needs };
};

export const pay = (req) =>
  prisma.$transaction(async (tx) => {
    const { heldId, customerId, lines, discount, expectedTotal, payment, requestId } = req.body;
    const day = await lockOpenDay(tx, req.till);

    const done = await tx.bill.findUnique({ where: { request_id: requestId }, include });
    if (done) {
      // The same sale sent again, e.g. after a lost connection. If the bill was edited in between, say so.
      if (done.total.equals(expectedTotal) && done.lines.length === lines.length) return toBill(done);
      throw new AppError(409, 'ALREADY_SAVED', `This sale was already saved as bill ${billCode(done)} for ${rs(done.total)}. Clear it and start a new bill.`);
    }

    if (heldId) await findHeld(tx, heldId, req.till);
    await checkCustomer(tx, customerId, req.till);
    const { rows, totals, main, partIds } = await priceLines(tx, lines, discount);
    if (!totals.total.equals(expectedTotal)) {
      throw new AppError(409, 'PRICES_CHANGED', 'A price was changed. Check the new total before taking payment.');
    }

    const terms = await paymentTerms(tx, { customerId, payment, total: totals.total, day });

    const changed = rows.filter((r) => r.original_price);
    const priceSummary = changed.map((r) => `${r.name}: ${rs(r.original_price)} to ${rs(r.unit_price)}`).join(', ');
    const limit = totals.subtotal.mul(req.user.discount_limit_pct).div(100);
    await authorize(
      req,
      [
        { action: 'billing.sell', summary: 'Sell' },
        ...(changed.length ? [{ action: 'billing.change_price', summary: `Change price, ${priceSummary}` }] : []),
        ...(totals.discount.isZero()
          ? []
          : [
              {
                action: 'billing.discount',
                summary: `Give ${rs(totals.discount)} discount on ${rs(totals.subtotal)}`,
                overLimit: totals.discount.gt(limit),
              },
            ]),
        ...terms.needs,
      ],
      tx,
    );

    const bill = await saveBill(
      tx,
      heldId,
      {
        ...totals,
        ...terms.data,
        till: req.till,
        request_id: requestId,
        status: 'PAID',
        customer_id: customerId ?? null,
        day_id: day.id,
        created_by: req.user.id,
        paid_at: new Date(),
      },
      rows,
    );
    const cheque = payment.method === 'CHEQUE' ? payment : payment.cheque;
    if (cheque) await receiveCheque(tx, { till: req.till, customerId, amount: bill.cheque_amount, cheque, userId: req.user.id, bill_id: bill.id });
    const entry = { type: 'SALE', ref_type: 'BILL', ref_id: bill.id, day_id: day.id, user_id: req.user.id };
    for (const l of bill.lines) {
      const part = partIds.has(l.item_id);
      await takeOut(tx, part ? main.id : l.item_id, l.qty, { ...entry, unit_cost: l.cost_at_sale, note: part ? l.name : null });
    }
    if (changed.length) {
      await logActivity({ userId: req.user.id, action: 'bill_price', summary: `Bill ${billCode(bill)}, ${priceSummary}` }, tx);
    }
    return toBill(bill);
  }, TX);

export const hold = (req) =>
  prisma.$transaction(async (tx) => {
    const { heldId, customerId, lines, discount } = req.body;
    const day = await lockOpenDay(tx, req.till);
    if (heldId) await findHeld(tx, heldId, req.till);
    await checkCustomer(tx, customerId, req.till);
    const { rows, totals } = await priceLines(tx, lines, discount);
    await authorize(req, [{ action: 'billing.sell', summary: 'Hold a bill' }], tx);
    const data = { ...totals, till: req.till, status: 'HELD', customer_id: customerId ?? null, day_id: day.id, created_by: req.user.id };
    return toBill(await saveBill(tx, heldId, data, rows));
  }, TX);

export const discard = (req, id) =>
  prisma.$transaction(async (tx) => {
    await lockOpenDay(tx, req.till);
    const bill = await findHeld(tx, id, req.till);
    await authorize(req, [{ action: 'billing.sell', summary: `Delete held bill ${billCode(bill)}` }], tx);
    await tx.bill.update({
      where: { id },
      data: { status: 'DISCARDED', cancelled_by: req.user.id, cancelled_at: new Date(), cancel_reason: req.body.reason },
    });
    await logActivity(
      { userId: req.user.id, action: 'held_deleted', summary: `Deleted held bill ${billCode(bill)}, ${rs(bill.total)}: ${req.body.reason}` },
      tx,
    );
  }, TX);

export const cancel = (req, id) =>
  prisma.$transaction(async (tx) => {
    const day = await lockOpenDay(tx, req.till);
    const bill = await tx.bill.findUnique({ where: { id }, include });
    if (bill?.status !== 'PAID' || bill.kind !== 'SALE') {
      throw new AppError(409, 'NOT_PAID', 'Only a finished bill can be cancelled.');
    }
    if (bill.day_id !== day.id) throw new AppError(409, 'DAY_CLOSED', "This bill's day is closed, so it cannot be cancelled.");
    if (await tx.customerPaymentAlloc.count({ where: { bill_id: id, payment: { status: 'ACTIVE' } } })) {
      throw new AppError(409, 'HAS_PAYMENTS', 'The customer has paid towards this bill. Cancel that payment first.');
    }
    const more = bill.cash_amount.gt(0) ? await takeCash(req, tx, day, bill.cash_amount) : [];
    const allowedBy = await authorize(
      req,
      [{ action: 'billing.cancel', summary: `Cancel bill ${billCode(bill)}, ${rs(bill.total)}` }, ...more],
      tx,
    );
    await giveBackCheque(tx, { bill_id: id });
    // Each part goes back to the expiry batch it was sold from.
    const sold = await tx.stockMovement.findMany({ where: { type: 'SALE', ref_type: 'BILL', ref_id: id }, orderBy: { id: 'asc' } });
    const entry = { type: 'CANCEL', ref_type: 'BILL', ref_id: id, day_id: day.id, user_id: req.user.id };
    for (const m of sold) await bringIn(tx, m.item_id, m.qty.neg(), m.batch_id, { ...entry, unit_cost: m.unit_cost, note: m.note });
    await logActivity(
      { userId: req.user.id, action: 'bill_cancelled', summary: `Cancelled bill ${billCode(bill)}, ${rs(bill.total)}: ${req.body.reason}`, allowedBy },
      tx,
    );
    return toBill(
      await tx.bill.update({
        where: { id },
        data: { status: 'CANCELLED', cancelled_by: req.user.id, cancelled_at: new Date(), cancel_reason: req.body.reason },
        include,
      }),
    );
  }, TX);

/** view: today (the open day) | week | held | cancelled */
export const list = async (view, till) => {
  const weekAgo = new Date(Date.now() - 7 * 86_400_000);
  const where = {
    today: { status: { in: ['PAID', 'CANCELLED'] }, day: { status: 'OPEN' } },
    week: { status: { in: ['PAID', 'CANCELLED'] }, paid_at: { gte: weekAgo } },
    held: { status: 'HELD' },
    cancelled: { status: 'CANCELLED', paid_at: { gte: weekAgo } },
  }[view];
  if (!where) throw new AppError(400, 'INVALID', 'Unknown list of bills.');
  const bills = await prisma.bill.findMany({ where: { ...where, till, kind: 'SALE' }, orderBy: { bill_no: 'desc' }, take: 2000, include });
  return bills.map(toBill);
};
