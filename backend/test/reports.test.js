import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { prisma } from '../src/config/prisma.js';
import { businessDate } from '../src/logic/dates.js';
import { call, login, reset, start, stop } from './helpers.js';

let token, asOwner, whole, leg, soap;
const today = businessDate();
before(start);
after(stop);
beforeEach(async () => {
  const { owner, cashier } = await reset();
  const chicken = await prisma.category.create({ data: { name: 'Chicken' } });
  const grocery = await prisma.category.create({ data: { name: 'Grocery' } });
  const make = (name, data) => prisma.item.create({ data: { name, unit: 'KG', ...data } });
  whole = await make('Whole', { sell_price: '1000', cost_price: '900', category_id: chicken.id, chicken_role: 'WHOLE' });
  leg = await make('Leg', { sell_price: '1200', cost_price: '500', category_id: chicken.id, chicken_role: 'PART' });
  soap = await make('Soap', { sell_price: '99.50', cost_price: '33.33', category_id: grocery.id, unit: 'EACH' });
  await prisma.settings.create({ data: { shop_name: 'Shop', whole_chicken_item_id: whole.id } });
  token = (await login(cashier, '1111')).body.token;
  asOwner = (await login(owner, '9876')).body.token;
  await call('POST', '/day/open', { token, body: { openingCash: '0' } });
});
const ok = (res) => {
  assert.ok(res.status < 300, JSON.stringify(res.body));
  return res.body;
};
const sell = async (lines, total, payment, discount = '0') =>
  ok(
    await call('POST', '/bills/pay', {
      token: asOwner,
      body: { requestId: randomUUID(), discount, lines: lines.map(([i, qty]) => ({ itemId: i.id, qty })), expectedTotal: total, payment },
    }),
  );
const get = (from = today, to = today, as = asOwner) => call('GET', `/reports?from=${from}&to=${to}`, { token: as });
const CARD = { method: 'CARD', cardType: 'VISA', cardLast4: '1234' };

test('sales, items, cutting loss and wastage add up to each other', async () => {
  ok(await call('POST', '/stock/count', { token: asOwner, body: { reason: 'Opening stock', items: [{ itemId: whole.id, stockQty: '0', counted: '10' }, { itemId: soap.id, stockQty: '0', counted: '20' }] } }));
  await sell([[whole, '1'], [leg, '1.5']], '2790', { method: 'CASH', cashReceived: '5000' }, '10');
  await sell([[soap, '3']], '299', CARD); // 298.50 is rounded up
  const wrong = await sell([[soap, '1']], '100', CARD);
  ok(await call('POST', `/bills/${wrong.id}/cancel`, { token: asOwner, body: { reason: 'Mistake' } }));
  ok(await call('POST', '/stock/wastage', { token: asOwner, body: { itemId: soap.id, qty: '2', stockQty: '17', reason: 'Damaged', note: '' } }));

  // 2.5 of 10 kg sold. Weighed twice: only the second loss counts.
  for (const weighed of ['7', '7.25']) ok(await call('POST', '/reconcile', { token: asOwner, body: { itemId: whole.id, stockQty: '7.5', weighed, reason: '' } }));

  const { sales, items, losses, wastage } = ok(await get());
  assert.deepEqual(sales, [
    { date: today, bills: 2, total: '3089', cash: '2790', cheque: '0', card: '299', credit: '0', discount: '10', rounding: '0.5', cost: '2349.99' },
  ]);
  assert.deepEqual(items.map((i) => [i.name, i.category, i.qty, i.total, i.cost]), [
    ['Leg', 'Chicken', '1.5', '1800', '1350'],
    ['Whole', 'Chicken', '1', '1000', '900'],
    ['Soap', 'Grocery', '3', '298.5', '99.99'],
  ]);
  const sum = (rows, key) => rows.reduce((n, r) => n + Number(r[key]), 0);
  assert.equal(sum(items, 'total') - 10 + 0.5, 3089);
  assert.equal(sum(items, 'cost').toFixed(2), '2349.99');
  assert.deepEqual(losses, [{ date: today, name: 'Whole', used: '2.75', sold: '2.5', loss: '0.25', lossPct: '9.09', value: '225' }]);
  assert.deepEqual(wastage.map((w) => [w.name, w.reason, w.qty, w.cost]), [['Whole', 'Missing when weighed', '0.25', '225'], ['Soap', 'Damaged', '2', '66.66']]);
});

test('an old weighing, with a line for every part, is one loss', async () => {
  // As it was saved before each chicken was weighed on its own: the main chicken first, then its parts.
  const { id: day_id, opened_by: user_id } = await prisma.day.findFirst();
  const line = (item) => ({ item_id: item.id, system_qty: '0', weighed_qty: '0', diff: '0', cost_before: '0', cost_per_kg: '0' });
  await prisma.reconcile.create({
    data: { day_id, user_id, whole_used: '5', parts_made: '4.5', loss_kg: '0.5', loss_pct: '10', loss_value: '450', lines: { create: [line(whole), line(leg)] } },
  });
  assert.deepEqual(ok(await get()).losses, [{ date: today, name: 'Whole', used: '5', sold: '4.5', loss: '0.5', lossPct: '10', value: '450' }]);
});

test('sales go to the business date of their day, and days of one date are added together', async () => {
  await sell([[soap, '2']], '199', CARD);
  await prisma.day.updateMany({ data: { business_date: new Date('2026-01-31'), status: 'CLOSED' } });
  for (const total of ['199', '199']) {
    ok(await call('POST', '/day/open', { token, body: { openingCash: '0' } }));
    await sell([[soap, '2']], total, CARD);
    await prisma.day.updateMany({ where: { status: 'OPEN' }, data: { status: 'CLOSED' } });
  }
  assert.deepEqual(ok(await get()).sales.map((s) => [s.date, s.bills, s.total]), [[today, 2, '398']]);
  assert.deepEqual(ok(await get('2026-01-31', '2026-01-31')).sales.map((s) => [s.date, s.total]), [['2026-01-31', '199']]);
  assert.deepEqual(ok(await get('2026-02-01', '2026-02-28')), { sales: [], items: [], losses: [], wastage: [] });
});

test('only people who may see reports, and only a sensible range', async () => {
  assert.equal((await get(today, today, token)).body.code, 'PAGE_NOT_ALLOWED');
  assert.equal((await get('2026-02-02', '2026-02-01')).status, 400);
  assert.equal((await get('2020-01-01', '2026-02-01')).status, 400);
  assert.equal((await get('x', 'y')).status, 400);
});
