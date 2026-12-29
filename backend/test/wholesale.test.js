// The owner's wholesale: a till of its own, on the same stock.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { prisma } from '../src/config/prisma.js';
import { call, checkStock, login, reset, start, stop } from './helpers.js';

let owner, cashier, whole, breast, shopCustomer;
before(start);
after(stop);
beforeEach(async () => {
  const users = await reset();
  const { id: category_id } = await prisma.category.create({ data: { name: 'Chicken' } });
  const make = (name, sell_price, chicken_role) => prisma.item.create({ data: { name, unit: 'KG', sell_price, cost_price: '900', category_id, chicken_role } });
  whole = await make('Whole', '1000', 'WHOLE');
  breast = await make('Breast', '1500', 'PART');
  await prisma.settings.create({ data: { shop_name: 'Shop', whole_chicken_item_id: whole.id } });
  owner = (await login(users.owner, '9876')).body.token;
  cashier = (await login(users.cashier, '1111')).body.token;
  await shop('POST', '/day/open', { openingCash: '1000' });
  await shop('POST', '/stock/count', { reason: 'Opening stock', items: [{ itemId: whole.id, stockQty: '0', counted: '100' }] });
  shopCustomer = await shop('POST', '/customers', customer('Hotel'));
});

const W = { 'X-Till': 'WHOLESALE' };
const ok = (res) => {
  assert.ok(res.status < 300, JSON.stringify(res.body));
  return res.body;
};
const shop = async (method, path, body) => ok(await call(method, path, { token: owner, body }));
const ask = (method, path, body, token = owner) => call(method, path, { token, body, headers: W });
const wholesale = async (method, path, body) => ok(await ask(method, path, body));
const customer = (name, over) => ({ name, phone: '', address: '', creditLimit: '50000', creditDays: 14, canBuyOnCredit: true, ...over });
const bill = (item, qty, price, over) => ({
  requestId: randomUUID(), discount: '0', lines: [{ itemId: item.id, qty: String(qty), price: String(price) }],
  expectedTotal: String(qty * price), payment: { method: 'CASH', cashReceived: '99999' }, ...over,
});
const stock = async () => Number((await prisma.item.findUnique({ where: { id: whole.id } })).stock_qty);
const it = (name, fn) =>
  test(name, async () => {
    await fn();
    await checkStock();
  });

it('is for the owner only', async () => {
  for (const path of ['/day/current', '/bills', '/customers', '/items', '/reports?from=2026-01-01&to=2026-01-02']) {
    assert.equal((await ask('GET', path, undefined, cashier)).body.code, 'OWNER_ONLY', path);
  }
  assert.equal((await ask('POST', '/day/open', { openingCash: '1' }, cashier)).body.code, 'OWNER_ONLY');
});

it('has its own day, drawer and bill numbers, and sells from the same stock', async () => {
  assert.equal((await wholesale('GET', '/day/current')).day, null);
  assert.equal((await ask('POST', '/bills/pay', bill(whole, 1, 950))).body.code, 'DAY_NOT_OPEN');
  await wholesale('POST', '/day/open', { openingCash: '5000' });
  assert.equal((await ask('POST', '/day/open', { openingCash: '1' })).body.code, 'DAY_ALREADY_OPEN');

  assert.equal((await shop('POST', '/bills/pay', bill(whole, 2, 1000))).billNo, 1);
  const sold = await wholesale('POST', '/bills/pay', bill(breast, 20, 1100)); // a wholesale price
  assert.deepEqual([sold.billNo, sold.lines[0].price, sold.lines[0].originalPrice], [1, '1100', '1500']);
  assert.equal(await stock(), 78);

  assert.deepEqual((await shop('GET', '/bills')).map((b) => b.total), ['2000']);
  assert.deepEqual((await wholesale('GET', '/bills')).map((b) => b.total), ['22000']);
  assert.deepEqual((await shop('GET', '/stock/movements')).slice(0, 2).map((m) => m.billCode), ['W-1', 'B-1']);
  assert.equal((await shop('GET', '/home')).sales.total, '2000');

  await wholesale('POST', '/cash-moves', { requestId: randomUUID(), direction: 'OUT', reason: 'TRANSPORT', amount: '500', note: '' });
  assert.equal((await shop('GET', '/cash-moves')).length, 0);
  assert.equal((await wholesale('POST', '/day/count', { total: '26500' })).count.difference, '0'); // 5000 + 22000 - 500
  assert.equal((await shop('POST', '/day/count', { total: '3000' })).count.difference, '0'); // 1000 + 2000

  // A bill belongs to its own till.
  assert.equal((await call('POST', `/bills/${sold.id}/cancel`, { token: owner, body: { reason: 'Mistake' } })).body.code, 'DAY_CLOSED');
  await wholesale('POST', `/bills/${sold.id}/cancel`, { reason: 'Mistake' });
  assert.equal(await stock(), 98);
});

it('has its own customers, credit and payments', async () => {
  await wholesale('POST', '/day/open', { openingCash: '0' });
  const dealer = await wholesale('POST', '/customers', customer('Dealer'));
  assert.deepEqual((await wholesale('GET', '/customers')).map((c) => c.name), ['Dealer']);
  assert.deepEqual((await shop('GET', '/customers')).map((c) => c.name), ['Hotel']);

  const onCredit = (id) => bill(whole, 10, 950, { customerId: id, payment: { method: 'CREDIT', paidNow: '1500' } });
  assert.equal((await ask('POST', '/bills/pay', onCredit(shopCustomer.id))).body.code, 'NO_CUSTOMER');
  assert.equal((await call('POST', '/bills/pay', { token: owner, body: onCredit(dealer.id) })).body.code, 'NO_CUSTOMER');
  assert.equal((await ask('POST', '/bills/pay', bill(whole, 1, 950, { customerId: shopCustomer.id }))).body.code, 'NO_CUSTOMER'); // cash too
  assert.equal((await wholesale('POST', '/bills/pay', onCredit(dealer.id))).creditAmount, '8000');

  const pay = { requestId: randomUUID(), customerId: dealer.id, amount: '3000', method: 'CASH', intoDrawer: true };
  assert.equal((await call('POST', '/customer-payments', { token: owner, body: { ...pay, requestId: randomUUID() } })).body.code, 'NO_CUSTOMER');
  const paid = await wholesale('POST', '/customer-payments', pay);
  assert.equal(paid.owesNow, '5000');
  assert.equal((await shop('GET', '/customer-payments')).length, 0);
  assert.equal((await shop('GET', `/customers/${dealer.id}/statement`)).length, 0);
  assert.equal((await wholesale('GET', `/customers/${dealer.id}/statement`)).length, 2);
  assert.equal((await call('POST', `/customer-payments/${paid.id}/cancel`, { token: owner, body: { reason: 'x' } })).status, 409);
  assert.equal((await call('PUT', `/customers/${dealer.id}`, { token: owner, body: customer('Mine') })).status, 404);
  const { today } = await wholesale('GET', '/day/end'); // seen before counting
  assert.equal(today.drawer.expected, '4500');
  assert.equal(Number(today.sales.cash) + Number(today.sales.card) + Number(today.sales.cheque) + Number(today.sales.credit), Number(today.sales.total));
  assert.equal((await shop('GET', '/day/end')).today, undefined); // the shop counts without knowing
  assert.equal((await wholesale('POST', '/day/count', { total: '4500' })).count.difference, '0'); // 1500 paid now + 3000

  const debt = { type: 'customer', partyId: dealer.id, amount: '700', owedFrom: '2026-01-01', note: '' };
  assert.equal((await call('POST', '/opening-balances', { token: owner, body: debt })).body.code, 'NO_PARTY');
  const old = await wholesale('POST', '/opening-balances', debt);
  assert.equal((await shop('GET', '/opening-balances')).length, 0);
  assert.equal((await call('DELETE', `/opening-balances/customer/${old.id}`, { token: owner })).status, 404);
  assert.deepEqual((await wholesale('GET', '/notifications')).map((n) => n.title), ['Dealer is late to pay']);
  assert.ok(!(await shop('GET', '/notifications')).some((n) => /Dealer/.test(n.title)));
});

it('a held bill stays in its own till', async () => {
  await wholesale('POST', '/day/open', { openingCash: '0' });
  const held = await wholesale('POST', '/bills/hold', { discount: '0', lines: [{ itemId: whole.id, qty: '1', price: '950' }] });
  assert.equal((await shop('GET', '/bills?view=held')).length, 0);
  assert.equal((await call('POST', `/bills/${held.id}/discard`, { token: owner, body: { reason: 'x' } })).body.code, 'NOT_HELD');
  assert.equal((await ask('POST', '/day/count', { total: '0' })).status, 200);
  const { id: dayId } = (await wholesale('GET', '/day/current')).day;
  assert.equal((await ask('POST', '/day/close', { dayId, cashLeft: '0', reason: '' })).body.code, 'HELD_BILLS');
});

it('closes on its own without weighing, and the shop still weighs what both sold', async () => {
  await wholesale('POST', '/day/open', { openingCash: '0' });
  await shop('POST', '/bills/pay', bill(whole, 10, 1000));
  await wholesale('POST', '/bills/pay', bill(whole, 40, 950));
  assert.deepEqual((await wholesale('GET', '/day/end')).chickens, []);
  await wholesale('POST', '/day/count', { total: '38000' });
  const day = (await wholesale('GET', '/day/current')).day;
  assert.equal((await call('POST', '/day/close', { token: owner, body: { dayId: day.id, cashLeft: '0', reason: '' } })).status, 404);
  const report = await wholesale('POST', '/day/close', { dayId: day.id, cashLeft: '3000', reason: '' });
  assert.deepEqual([report.till, report.sales.total, report.chickens], ['WHOLESALE', '38000', []]);
  assert.equal((await wholesale('GET', '/day/current')).suggestedOpeningCash, '3000');
  assert.equal((await wholesale('GET', '/days')).length, 1);
  assert.equal((await shop('GET', '/days')).length, 0);
  assert.ok((await shop('GET', '/day/current')).day); // the shop is still open

  const [sheet] = await shop('GET', '/reconcile');
  assert.deepEqual([sheet.sold, sheet.stockQty, sheet.forDate], ['50', '50', null]);
  assert.equal((await shop('POST', '/reconcile', { itemId: whole.id, stockQty: '50', weighed: '48', reason: '' })).loss, '2');

  const range = `/reports?from=${day.businessDate}&to=${day.businessDate}`;
  const [retail, own] = [await shop('GET', range), await wholesale('GET', range)];
  assert.deepEqual([retail.sales[0].total, retail.losses.length, retail.wastage.length], ['10000', 1, 1]);
  assert.deepEqual([own.sales[0].total, own.sales[0].cost, own.losses, own.wastage], ['38000', '36000', [], []]);
});

it('what wholesale sells in the morning counts before the late weighing', async () => {
  await wholesale('POST', '/day/open', { openingCash: '0' });
  const close = async (over) => {
    await shop('POST', '/day/count', { total: '1000' });
    const { id: dayId } = (await shop('GET', '/day/current')).day;
    await shop('POST', '/day/close', { dayId, cashLeft: '1000', reason: '', ...over });
    await shop('POST', '/day/open', { openingCash: '1000' });
  };
  await close({ weighLater: true });
  assert.ok((await shop('GET', '/reconcile'))[0].forDate);
  await wholesale('POST', '/bills/pay', bill(whole, 5, 950));
  assert.equal((await shop('GET', '/reconcile'))[0].forDate, null); // chicken already left today
});

it('two tills selling at the same moment keep the stock and the numbers right', async () => {
  await wholesale('POST', '/day/open', { openingCash: '0' });
  const sales = Array.from({ length: 12 }, (_, i) => (i % 2 ? shop : wholesale)('POST', '/bills/pay', bill(i % 3 ? whole : breast, 1, 1000)));
  const numbers = (await Promise.all(sales)).map((b) => b.billNo);
  assert.deepEqual(numbers.filter((_, i) => i % 2).sort(), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(numbers.filter((_, i) => !(i % 2)).sort(), [1, 2, 3, 4, 5, 6]);
  assert.equal(await stock(), 88);
});
