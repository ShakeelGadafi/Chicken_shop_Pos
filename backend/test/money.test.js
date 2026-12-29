import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { prisma } from '../src/config/prisma.js';
import { businessDate, dateTimeNo } from '../src/logic/dates.js';
import { call, login, reset, start, stop } from './helpers.js';

let token, asOwner, soap, farm, hotel;
const today = businessDate();
const inDays = (n) => new Date(new Date(today).getTime() + n * 86_400_000).toISOString().slice(0, 10);
before(start);
after(stop);
beforeEach(async () => {
  const { owner, cashier } = await reset();
  const { id } = await prisma.category.create({ data: { name: 'All' } });
  soap = await prisma.item.create({ data: { name: 'Soap', unit: 'EACH', sell_price: '100', cost_price: '50', category_id: id } });
  await prisma.settings.create({ data: { shop_name: 'Shop' } });
  farm = await prisma.supplier.create({ data: { name: 'Farm', credit_days: 14 } });
  hotel = await prisma.customer.create({ data: { name: 'Hotel', credit_limit: '5000', credit_days: 30 } });
  token = (await login(cashier, '1111')).body.token;
  asOwner = (await login(owner, '9876')).body.token;
  ok(await call('POST', '/day/open', { token, body: { openingCash: '5000' } }));
});
const ok = ({ status, body }) => {
  assert.ok(status < 300, `${status} ${JSON.stringify(body)}`);
  return body;
};
const post = (path, body, as = asOwner) => call('POST', path, { token: as, body });
const cheque = (over) => ({ chequeNo: '501', chequeBank: 'BOC', chequeDate: inDays(2), ...over });
const buy = (qty, over) =>
  post('/deliveries', { requestId: randomUUID(), supplierId: farm.id, poId: null, invoiceNo: '', receivedDate: today, lines: [{ itemId: soap.id, qty, cost: '50', expiryDate: null }], ...over });
const calendar = async (from = today, to = inDays(30)) => ok(await call('GET', `/money-calendar?from=${from}&to=${to}`, { token: asOwner }));
const notices = async () => ok(await call('GET', '/notifications', { token: asOwner })).filter((n) => n.id.startsWith('our-cheques')).map((n) => [n.tone, n.title, n.detail]);
const summary = async (headers) => ok(await call('GET', `/reports/summary?from=${today}&to=${today}`, { token: asOwner, headers }));

test('a purchase is numbered by its date and time, and no number is used twice', async () => {
  assert.equal(dateTimeNo(new Date('2026-12-29T12:52:00Z')), '20261229-1822');
  assert.equal(dateTimeNo(new Date('2026-12-28T18:35:00Z')), '20261229-0005');
  const numbers = [];
  for (let i = 0; i < 3; i++) numbers.push(ok(await buy('1')).grnNo);
  assert.equal(new Set(numbers).size, 3);
  for (const no of numbers) assert.match(no, /^\d{8}-\d{4}(-\d)?$/);
});

test('a purchase paid by our cheque: the reminder, the calendar, and the money leaving the bank', async () => {
  assert.equal((await buy('10', { payNow: 'CHEQUE' })).body.code, 'INVALID');
  ok(await buy('10', { payNow: 'CHEQUE', cheque: cheque() }));
  ok(await buy('4'));
  assert.equal((await buy('1', { payNow: 'CHEQUE', cheque: cheque({ chequeBank: 'boc' }) })).body.code, 'CHEQUE_USED');
  assert.deepEqual(await notices(), [['amber', 'Keep Rs. 500.00 in the bank', 'For 1 cheque to suppliers, in 2 days']]);
  let list = await calendar();
  assert.deepEqual(list.map((e) => [e.type, e.date, e.name, e.amount, e.done]), [['OUR_CHEQUE', inDays(2), 'Farm', '500', false], ['BILL', inDays(14), 'Farm', '200', false]]);

  const [{ id }] = list;
  assert.equal((await post(`/supplier-payments/${id}/passed`, { passed: true })).body.code, 'TOO_EARLY');
  await prisma.supplierPayment.update({ where: { id }, data: { cheque_date: new Date(inDays(-1)) } });
  assert.deepEqual(await notices(), [['amber', 'Did Rs. 500.00 leave the bank?', 'The date of 1 cheque has passed. Mark it on the calendar']]);
  assert.equal((await calendar())[0].id, id); // late, so it is here although its day was not asked for
  ok(await post(`/supplier-payments/${id}/passed`, { passed: true }));
  assert.deepEqual([await notices(), (await calendar()).length, (await calendar(inDays(-1)))[0].done], [[], 1, true]);
  assert.equal(ok(await post(`/supplier-payments/${id}/passed`, { passed: false })).chequePassedAt, null);

  // Our cheque came back: the bill is open again, and the cheque is off the calendar.
  assert.equal((await post(`/supplier-payments/${id}/cancel`, { reason: 'Cheque bounced' })).status, 204);
  assert.equal((await post(`/supplier-payments/${id}/passed`, { passed: true })).body.code, 'NOT_ACTIVE');
  assert.deepEqual((await calendar()).map((e) => [e.type, e.amount]), [['BILL', '500'], ['BILL', '200']]);
});

test('a purchase with chicken in it is not paid by cheque, and is not on the calendar', async () => {
  const chicken = await prisma.category.create({ data: { name: 'Chicken' } });
  const add = (data) => prisma.item.create({ data: { sell_price: '1000', cost_price: '900', category_id: chicken.id, unit: 'KG', ...data } });
  const main = await add({ name: 'Skinless', chicken_role: 'WHOLE' });
  const skin = await add({ name: 'With skin' });
  const sausage = await add({ name: 'Sausage', unit: 'EACH' });
  const line = (item, cost = '900') => ({ itemId: item.id, qty: '1', cost, expiryDate: null });
  const byCheque = { payNow: 'CHEQUE', cheque: cheque() };
  for (const item of [main, skin]) assert.equal((await buy('1', { ...byCheque, lines: [line(soap, '50'), line(item)] })).body.code, 'NO_CHEQUE');
  ok(await buy('1', { lines: [line(soap, '50'), line(skin)] }));
  assert.deepEqual([await calendar(), (await summary()).purchases], [[], { count: 1, total: '950', chicken: '900' }]);

  // A cheque from Bills to pay: for chicken only it is left out, with another bill in it the bank needs it all.
  const pay = (amount, chequeNo) => post('/supplier-payments', { requestId: randomUUID(), supplierId: farm.id, amount, method: 'CHEQUE', fromDrawer: false, note: '', ...cheque({ chequeNo }) });
  ok(await pay('900', '1'));
  assert.deepEqual([await calendar(), await notices()], [[], []]);
  ok(await buy('1', { ...byCheque, lines: [line(sausage)] }));
  ok(await buy('4'));
  ok(await pay('250', '2'));
  assert.deepEqual((await calendar()).map((e) => [e.type, e.amount]), [['OUR_CHEQUE', '900'], ['OUR_CHEQUE', '250']]);
  assert.equal((await notices())[0][1], 'Keep Rs. 1,150.00 in the bank');
});

test('customer cheques are on the calendar, wholesale ones only for the owner', async () => {
  const W = { 'X-Till': 'WHOLESALE' };
  ok(await buy('50'));
  ok(await call('POST', '/day/open', { token: asOwner, headers: W, body: { openingCash: '0' } }));
  const dealer = ok(await call('POST', '/customers', { token: asOwner, headers: W, body: { name: 'Dealer', phone: '', address: '', creditLimit: '0', creditDays: 30, canBuyOnCredit: true } }));
  const sell = async (customerId, chequeNo, headers) =>
    ok(await call('POST', '/bills/pay', { token: asOwner, headers, body: { requestId: randomUUID(), customerId, discount: '0', lines: [{ itemId: soap.id, qty: '1' }], expectedTotal: '100', payment: { method: 'CHEQUE', ...cheque({ chequeNo }), chequeOwner: '' } } }));
  await sell(hotel.id, '1');
  await sell(dealer.id, '2', W);
  const theirs = async (as) => ok(await call('GET', `/money-calendar?from=${today}&to=${today}`, { token: as })).filter((e) => e.type === 'THEIR_CHEQUE').map((e) => e.name);
  assert.deepEqual(await theirs(asOwner), ['Hotel', 'Dealer']);
  await prisma.user.updateMany({ where: { role: 'CASHIER' }, data: { pages: ['suppliers', 'customers'], permissions: ['money.supplier_payment', 'money.customer_payment'] } });
  assert.deepEqual(await theirs(token), ['Hotel']);
});

test('the summary has the sales, the buying and all money in and out', async () => {
  ok(await buy('20', { payNow: 'CASH' }));
  ok(await buy('10', { payNow: 'CHEQUE', cheque: cheque() }));
  const cancelled = ok(await buy('2'));
  ok(await post(`/deliveries/${cancelled.id}/cancel`, { reason: 'Mistake' }));
  const sell = async (qty, payment) => ok(await post('/bills/pay', { requestId: randomUUID(), customerId: hotel.id, discount: '0', lines: [{ itemId: soap.id, qty }], expectedTotal: String(qty * 100), payment }));
  await sell('3', { method: 'CASH', cashReceived: '300' });
  await sell('2', { method: 'CREDIT', paidNow: '50' });
  ok(await post('/customer-payments', { requestId: randomUUID(), customerId: hotel.id, amount: '100', method: 'CASH', intoDrawer: true }));
  ok(await post('/cash-moves', { requestId: randomUUID(), direction: 'OUT', reason: 'ICE', amount: '70', note: '' }));
  const s = await summary();
  assert.deepEqual([s.bills, s.sales.total, s.sales.cash, s.sales.credit, s.sales.cost], [2, '500', '350', '150', '250']);
  assert.deepEqual([s.purchases, s.toSuppliers, s.fromCustomers], [{ count: 2, total: '1500', chicken: 0 }, { CASH: '1000', CHEQUE: '500' }, { CASH: '100' }]);
  assert.deepEqual(s.cashMoves, [{ direction: 'OUT', reason: 'ICE', amount: '70' }]);
  const w = await summary({ 'X-Till': 'WHOLESALE' });
  assert.deepEqual([w.bills, w.purchases, w.toSuppliers], [0, null, null]);
  assert.equal((await call('GET', `/reports/summary?from=${today}&to=${today}`, { token })).status, 403);
});
