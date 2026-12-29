import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { prisma } from '../src/config/prisma.js';
import { businessDate } from '../src/logic/dates.js';
import { call, login, reset, start, stop } from './helpers.js';

let token, asOwner, cashier, categoryId, hotel, farm;
before(start);
after(stop);
beforeEach(async () => {
  const users = await reset();
  cashier = users.cashier;
  categoryId = (await prisma.category.create({ data: { name: 'All' } })).id;
  hotel = await prisma.customer.create({ data: { name: 'Hotel', credit_limit: '1000', credit_days: 30 } });
  farm = await prisma.supplier.create({ data: { name: 'Farm', credit_days: 14 } });
  await prisma.settings.create({ data: { shop_name: 'Shop', backup_dir: 'E:\\backup', prices_checked_on: inDays(0) } });
  token = (await login(cashier, '1111')).body.token;
  asOwner = (await login(users.owner, '9876')).body.token;
  await call('POST', '/day/open', { token, body: { openingCash: '777' } });
});

/** A date this many days from today in the shop */
const inDays = (n) => new Date(new Date(businessDate()).getTime() + n * 86_400_000);
const makeItem = (name, stock_qty, over) =>
  prisma.item.create({ data: { name, unit: 'EACH', sell_price: '100', cost_price: '50', category_id: categoryId, stock_qty, ...over } });
const addBatch = (item, days, qty) => prisma.batch.create({ data: { item_id: item.id, expiry_date: inDays(days), qty_in: qty, qty_left: qty } });
const owe = (days, amount, supplier = farm) =>
  prisma.supplierBill.create({ data: { kind: 'OPENING', supplier_id: supplier.id, amount, owed_from: inDays(-60), due_date: inDays(days) } });
const customerOwes = async (days, amount, paid = '0') =>
  prisma.bill.create({
    data: {
      kind: 'OPENING', status: 'PAID', method: 'CREDIT', customer_id: hotel.id, total: amount, credit_amount: amount, credit_paid: paid,
      credit_status: 'UNPAID', owed_from: inDays(-60), due_date: inDays(days), created_by: cashier.id,
    },
  });
const notices = async (as = asOwner) => {
  const res = await call('GET', '/notifications', { token: as });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.map((n) => [n.tone, n.title, n.detail]);
};

test('nothing to say when all is well', async () => {
  await makeItem('Soap', '20', { low_stock_level: '5' });
  await owe(4, '100');
  await customerOwes(0, '1000'); // due today, and exactly at the limit
  assert.deepEqual(await notices(), []);
});

test('stock: below zero, low and expiry dates, but not chicken parts or used up batches', async () => {
  await makeItem('Bread', '-2');
  await makeItem('Breast', '-3', { unit: 'KG', chicken_role: 'PART' });
  await makeItem('Eggs', '5', { low_stock_level: '5' });
  await makeItem('Old', '0', { low_stock_level: '5', is_active: false });
  const milk = await makeItem('Milk', '9');
  await addBatch(milk, 7, '4');
  await addBatch(milk, -1, '3');
  await addBatch(milk, -9, '0');
  const curd = await makeItem('Curd', '2');
  await addBatch(curd, 7, '2');
  const jam = await makeItem('Jam', '2');
  await addBatch(jam, 8, '2');
  const tofu = await makeItem('Tofu', '1');
  await addBatch(tofu, 0, '1');
  const list = await notices();
  assert.deepEqual(list.map(([tone, title]) => [tone, title]), [
    ['red', 'Bread stock is wrong'],
    ['red', 'Milk has expired'],
    ['amber', 'Tofu expires today'],
    ['amber', 'Curd expires in 7 days'],
    ['amber', 'Eggs is almost finished'],
  ]);
  assert.match(list[1][2], /^3\b/);
});

test('money: one line for each supplier and customer, with what is late', async () => {
  await owe(-2, '100');
  await owe(3, '50');
  await owe(4, '900');
  await owe(3, '70', await prisma.supplier.create({ data: { name: 'Mill', credit_days: 7 } }));
  await customerOwes(-1, '600', '100');
  await customerOwes(5, '501');
  assert.deepEqual(await notices(), [
    ['red', 'Hotel is late to pay', 'Rs. 500.00, 1 day late'],
    ['red', 'Pay Farm', 'Rs. 150.00, 2 days late'],
    ['amber', 'Hotel has too much credit', 'Has to pay Rs. 1,001.00. The limit is Rs. 1,000.00'],
    ['amber', 'Pay Mill', 'Rs. 70.00, pay in 3 days'],
  ]);
});

test('an earlier day left open, and backups', async () => {
  await prisma.day.updateMany({ data: { business_date: inDays(-1) } });
  await prisma.settings.updateMany({ data: { last_backup_error: 'No drive' } });
  assert.deepEqual((await notices()).map((n) => n[1]), ['The last day was not closed', 'The backup did not work']);
  await prisma.settings.updateMany({ data: { last_backup_error: null, backup_dir: '' } });
  assert.equal((await notices())[1][1], 'Shop data has no backup');
  assert.equal((await notices(token)).length, 1);
});

test('each person sees only their own areas', async () => {
  await makeItem('Bread', '-2');
  await owe(-2, '100');
  await customerOwes(-1, '600');
  assert.deepEqual((await notices(token)).map((n) => n[1]), ['Hotel is late to pay', 'Bread stock is wrong']);
  const seen = (await call('GET', '/home', { token })).body;
  assert.deepEqual([seen.suppliers, seen.sales.split, seen.customers], [undefined, undefined, { owed: '600', overdue: '600' }]);

  await prisma.user.update({ where: { id: cashier.id }, data: { permissions: ['billing.sell'] } });
  assert.deepEqual(await notices(token), []);
  assert.deepEqual(Object.keys((await call('GET', '/home', { token })).body), ['sales']);
});

test('home adds up the sales of the open day, without cancelled bills or opening balances', async () => {
  const soap = await makeItem('Soap', '0');
  const sell = async (qty, payment, customerId) => {
    const body = { requestId: randomUUID(), customerId, discount: '0', lines: [{ itemId: soap.id, qty }], expectedTotal: String(qty * 100), payment };
    const res = await call('POST', '/bills/pay', { token: asOwner, body });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  };
  await sell('3', { method: 'CASH', cashReceived: '300' });
  await sell('2', { method: 'CARD', cardType: 'VISA', cardLast4: '1234' });
  await sell('4', { method: 'CREDIT', paidNow: '100' }, hotel.id);
  const wrong = await sell('5', { method: 'CASH', cashReceived: '500' });
  await call('POST', `/bills/${wrong.id}/cancel`, { token: asOwner, body: { reason: 'Mistake' } });
  await customerOwes(-1, '50');
  await owe(-1, '80');
  const { body } = await call('GET', '/home', { token: asOwner });
  assert.deepEqual(body, {
    sales: { bills: 3, total: '900', split: { CASH: '400', CHEQUE: '0', CARD: '200', CREDIT: '300' } },
    wastage: null, // the chicken was never weighed
    customers: { owed: '350', overdue: '50' },
    suppliers: { owed: '80', overdue: '80' },
  });
  assert.doesNotMatch(JSON.stringify(body), /777/);
});

test("chicken prices: a reminder until they are saved or confirmed for the day", async () => {
  await prisma.settings.updateMany({ data: { prices_checked_on: inDays(-1) } });
  assert.deepEqual(await notices(), []); // a shop with no chicken items is not asked
  const leg = await makeItem('Leg', '1', { unit: 'KG', chicken_role: 'PART' });
  assert.equal((await notices())[0][1], "Check today's chicken prices");
  assert.deepEqual(await notices(token), []); // the cashier cannot change them
  assert.equal((await call('PUT', '/items/prices', { token: asOwner, body: { prices: [] } })).status, 204);
  assert.deepEqual(await notices(), []);

  await prisma.settings.updateMany({ data: { prices_checked_on: inDays(-1) } });
  await call('PUT', '/items/prices', { token: asOwner, body: { prices: [{ id: leg.id, price: '120' }] } });
  assert.deepEqual(await notices(), []);

  // Yesterday is still open just after midnight: its prices were checked yesterday.
  await prisma.settings.updateMany({ data: { prices_checked_on: inDays(-1) } });
  await prisma.day.updateMany({ data: { business_date: inDays(-1) } });
  assert.deepEqual((await notices()).map((n) => n[1]), ['The last day was not closed']);
});
