import { prisma } from '../config/prisma.js';

const day = (date) => date.toISOString().slice(0, 10);

/** Dates are business dates: a sale after midnight still belongs to the day that was open. */
export const report = async ({ from, to }) => {
  const [start, end] = [new Date(from), new Date(to)];
  const [sales, items, losses, wastage] = await prisma.$transaction([
    prisma.$queryRaw`
      SELECT d.business_date AS date, count(*)::int AS bills, sum(b.total) AS total,
             coalesce(sum(b.total) FILTER (WHERE b.method = 'CASH'), 0) AS cash,
             coalesce(sum(b.total) FILTER (WHERE b.method = 'CARD'), 0) AS card,
             coalesce(sum(b.total) FILTER (WHERE b.method = 'CREDIT'), 0) AS credit,
             sum(b.discount) AS discount, sum(b.rounding) AS rounding, sum(l.cost) AS cost
      FROM "Bill" b
      JOIN "Day" d ON d.id = b.day_id
      JOIN LATERAL (SELECT sum(round(qty * cost_at_sale, 2)) AS cost FROM "BillLine" WHERE bill_id = b.id) l ON true
      WHERE b.kind = 'SALE' AND b.status = 'PAID' AND d.business_date BETWEEN ${start}::date AND ${end}::date
      GROUP BY d.business_date`,
    prisma.$queryRaw`
      SELECT l.item_id AS "itemId", i.name, i.unit, c.name AS category,
             sum(l.qty) AS qty, sum(l.line_total) AS total, sum(round(l.qty * l.cost_at_sale, 2)) AS cost
      FROM "BillLine" l
      JOIN "Bill" b ON b.id = l.bill_id
      JOIN "Day" d ON d.id = b.day_id
      JOIN "Item" i ON i.id = l.item_id
      JOIN "Category" c ON c.id = i.category_id
      WHERE b.kind = 'SALE' AND b.status = 'PAID' AND d.business_date BETWEEN ${start}::date AND ${end}::date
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
  return { sales: withDay(sales), items, losses: withDay(losses), wastage: withDay(wastage) };
};
