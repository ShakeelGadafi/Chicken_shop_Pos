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
const CARD = { method: 'CARD' };

test('sales, items, cutting loss and wastage add up to each other', async () => {
  ok(await call('POST', '/stock/count', { token: asOwner, body: { reason: 'Opening stock', items: [{ itemId: whole.id, stockQty: '0', counted: '10' }, { itemId: soap.id, stockQty: '0', counted: '20' }] } }));
  await sell([[whole, '1'], [leg, '1.5']], '2790', { method: 'CASH', cashReceived: '5000' }, '10');
  await sell([[soap, '3']], '299', CARD); // 298.50 is rounded up
  const wrong = await sell([[soap, '1']], '100', CARD);
  ok(await call('POST', `/bills/${wrong.id}/cancel`, { token: asOwner, body: { reason: 'Mistake' } }));
  ok(await call('POST', '/stock/wastage', { token: asOwner, body: { itemId: soap.id, qty: '2', stockQty: '17', reason: 'Damaged', note: '' } }));

  // 4 kg cut into 3.6 kg of leg, which costs 1000 a kg because of the 0.4 kg lost
  const weigh = async (legLeft) => {
    const items = ok(await call('GET', '/reconcile', { token })).items.map((i) => ({ itemId: i.id, stockQty: i.stockQty, weighed: i.id === whole.id ? '5' : legLeft }));
    return ok(await call('POST', '/reconcile', { token: asOwner, body: { items, reason: '' } }));
  };
  await weigh('2');
  await weigh('2.1');

  const { sales, items, losses, wastage } = ok(await get());
  assert.deepEqual(sales, [
    { date: today, bills: 2, total: '3089', cash: '2790', card: '299', credit: '0', discount: '10', rounding: '0.5', cost: '2499.99' },
  ]);
  assert.deepEqual(items.map((i) => [i.name, i.category, i.qty, i.total, i.cost]), [
    ['Leg', 'Chicken', '1.5', '1800', '1500'],
    ['Whole', 'Chicken', '1', '1000', '900'],
    ['Soap', 'Grocery', '3', '298.5', '99.99'],
  ]);
  const sum = (rows, key) => rows.reduce((n, r) => n + Number(r[key]), 0);
  assert.equal(sum(items, 'total') - 10 + 0.5, 3089);
  assert.equal(sum(items, 'cost').toFixed(2), '2499.99');
  assert.deepEqual(losses, [{ date: today, used: '4', made: '3.6', loss: '0.4', lossPct: '10', value: '360' }]);
  assert.deepEqual(wastage.map((w) => [w.name, w.reason, w.qty, w.cost]), [['Soap', 'Damaged', '2', '66.66']]);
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
