import { Prisma } from '@prisma/client';
import { CHICKEN } from './item.service.js';
import { prisma } from '../config/prisma.js';
import { RETAIL } from '../logic/till.js';

const day = (date) => date.toISOString().slice(0, 10);

/** Everything about the money of some days on one page. Kept to the same rules as the other reports. */
export const summary = async ({ from, to }, till) => {
  const business_date = { gte: new Date(from), lte: new Date(to) };
  const inRange = { day: { till, business_date } };
  const shop = till === RETAIL; // purchases and suppliers belong to the shop
  // A cheque can come back while no day is open, so it goes by the clock.
  const returned_at = { gte: new Date(`${from}T00:00:00+05:30`), lte: new Date(`${to}T23:59:59.999+05:30`) };
  const byMethod = (rows) => Object.fromEntries(rows.map((r) => [r.method, r._sum.amount]));
  const [{ sales, wastage }, purchases, chicken, toSuppliers, fromCustomers, returned, moves, closed] = await Promise.all([
    report({ from, to }, till),
    prisma.grn.aggregate({ where: { status: 'ACTIVE', received_date: business_date }, _sum: { total: true }, _count: true }),
    prisma.grnLine.aggregate({ where: { grn: { status: 'ACTIVE', received_date: business_date }, item: CHICKEN }, _sum: { line_total: true } }),
    prisma.supplierPayment.groupBy({ by: ['method'], where: { status: 'ACTIVE', ...inRange }, _sum: { amount: true } }),
    prisma.customerPayment.groupBy({ by: ['method'], where: { status: 'ACTIVE', ...inRange }, _sum: { amount: true } }),
    prisma.cheque.aggregate({ where: { till, status: 'RETURNED', returned_at }, _sum: { amount: true } }),
    prisma.cashMove.groupBy({ by: ['direction', 'reason'], where: inRange, _sum: { amount: true } }),
    prisma.day.aggregate({ where: { till, status: 'CLOSED', business_date }, _sum: { difference: true } }),
  ]);
  const add = (rows, key) => rows.reduce((sum, r) => sum.add(r[key] ?? 0), new Prisma.Decimal(0));
  return {
    bills: sales.reduce((n, s) => n + s.bills, 0),
    sales: Object.fromEntries(['cash', 'card', 'cheque', 'credit', 'total', 'discount', 'cost'].map((k) => [k, add(sales, k)])),
    wastage: add(wastage, 'cost'),
    purchases: shop ? { count: purchases._count, total: purchases._sum.total ?? 0, chicken: chicken._sum.line_total ?? 0 } : null,
    toSuppliers: shop ? byMethod(toSuppliers) : null,
    fromCustomers: byMethod(fromCustomers),
    returnedCheques: returned._sum.amount ?? 0,
    cashMoves: moves.map((m) => ({ direction: m.direction, reason: m.reason, amount: m._sum.amount })),
    cashDifference: closed._sum.difference ?? 0,
  };
};

/** Dates are business dates: a sale after midnight still belongs to the day that was open. */
export const report = async ({ from, to }, till) => {
  const [start, end] = [new Date(from), new Date(to)];
  const [sales, items, losses, wastage] = await prisma.$transaction([
    prisma.$queryRaw`
      SELECT d.business_date AS date, count(*)::int AS bills, sum(b.total) AS total,
             sum(b.cash_amount) AS cash,
             sum(b.cheque_amount) AS cheque,
             sum(b.card_amount) AS card,
             sum(b.credit_amount) AS credit,
             sum(b.discount) AS discount, sum(b.rounding) AS rounding, sum(l.cost) AS cost
      FROM "Bill" b
      JOIN "Day" d ON d.id = b.day_id
      JOIN LATERAL (SELECT sum(round(qty * cost_at_sale, 2)) AS cost FROM "BillLine" WHERE bill_id = b.id) l ON true
      WHERE b.till = ${till}::"Till" AND b.kind = 'SALE' AND b.status = 'PAID' AND d.business_date BETWEEN ${start}::date AND ${end}::date
      GROUP BY d.business_date`,
    prisma.$queryRaw`
      SELECT l.item_id AS "itemId", i.name, i.unit, c.name AS category,
             sum(l.qty) AS qty, sum(l.line_total) AS total, sum(round(l.qty * l.cost_at_sale, 2)) AS cost
      FROM "BillLine" l
      JOIN "Bill" b ON b.id = l.bill_id
      JOIN "Day" d ON d.id = b.day_id
      JOIN "Item" i ON i.id = l.item_id
      JOIN "Category" c ON c.id = i.category_id
      WHERE b.till = ${till}::"Till" AND b.kind = 'SALE' AND b.status = 'PAID' AND d.business_date BETWEEN ${start}::date AND ${end}::date
      GROUP BY l.item_id, i.name, i.unit, c.name
      ORDER BY total DESC, i.name`,
    // The first line is the main chicken. Old weighings also have a line for every part after it.
    prisma.$queryRaw`
      SELECT d.business_date AS date, i.name, r.whole_used AS used, r.parts_made AS sold, r.loss_kg AS loss, r.loss_pct AS "lossPct", r.loss_value AS value
      FROM "Reconcile" r
      JOIN "Day" d ON d.id = r.day_id
      JOIN LATERAL (SELECT item_id FROM "ReconcileLine" WHERE reconcile_id = r.id ORDER BY id LIMIT 1) l ON true
      JOIN "Item" i ON i.id = l.item_id
      WHERE r.replaced_at IS NULL AND d.business_date BETWEEN ${start}::date AND ${end}::date
      ORDER BY d.business_date DESC, r.id DESC`,
    // With the loss found by weighing. A weighing that was done again adds up to nothing here.
    prisma.$queryRaw`
      SELECT d.business_date AS date, m.item_id AS "itemId", i.name, i.unit, m.reason,
             -sum(m.qty) AS qty, sum(round(-m.qty * coalesce(m.unit_cost, 0), 2)) AS cost
      FROM "StockMovement" m
      JOIN "Day" d ON d.id = m.day_id
      JOIN "Item" i ON i.id = m.item_id
      WHERE m.type = 'WASTAGE' AND d.business_date BETWEEN ${start}::date AND ${end}::date
      GROUP BY d.business_date, m.item_id, i.name, i.unit, m.reason
      HAVING sum(m.qty) <> 0
      ORDER BY d.business_date DESC, cost DESC, i.name`,
  ]);
  const withDay = (rows) => rows.map((r) => ({ ...r, date: day(r.date) }));
  // The stock is looked after in the shop, so what was lost counts only there.
  const lost = (rows) => (till === RETAIL ? withDay(rows) : []);
  return { sales: withDay(sales), items, losses: lost(losses), wastage: lost(wastage) };
};
