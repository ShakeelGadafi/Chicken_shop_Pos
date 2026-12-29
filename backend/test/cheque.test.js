import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { prisma } from '../src/config/prisma.js';
import { businessDate } from '../src/logic/dates.js';
import { call, login, reset, start, stop } from './helpers.js';

let token, asOwner, soap, hotel;
const today = businessDate();
const TOMORROW = new Date(new Date(today).getTime() + 86_400_000).toISOString().slice(0, 10);
before(start);
after(stop);
beforeEach(async () => {
  const { owner, cashier } = await reset();
  const { id } = await prisma.category.create({ data: { name: 'All' } });
  soap = await prisma.item.create({ data: { name: 'Soap', unit: 'EACH', sell_price: '100', cost_price: '50', stock_qty: '100', category_id: id } });
  hotel = await prisma.customer.create({ data: { name: 'Hotel', credit_limit: '5000', credit_days: 30 } });
  token = (await login(cashier, '1111')).body.token;
  asOwner = (await login(owner, '9876')).body.token;
  ok(await call('POST', '/day/open', { token, body: { openingCash: '0' } }));
});
const ok = ({ status, body }) => {
  assert.ok(status < 300, `${status} ${JSON.stringify(body)}`);
  return body;
};
const details = (over) => ({ chequeNo: '1001', chequeBank: 'BOC', chequeDate: today, chequeOwner: '', ...over });
const sell = (qty, payment) =>
  call('POST', '/bills/pay', {
    token: asOwner,
    body: { requestId: randomUUID(), customerId: hotel.id, discount: '0', lines: [{ itemId: soap.id, qty: String(qty) }], expectedTotal: String(qty * 100), payment },
  });
const byCheque = async (qty, over) => ok(await sell(qty, { method: 'CHEQUE', ...details(over) }));
const list = async (as = token) => ok(await call('GET', '/cheques', { token: as }));
const move = (cheque, step, { as = asOwner, ...body } = {}) => call('POST', `/cheques/${cheque.id}/${step}`, { token: as, body });
const back = (cheque, charge = '0', as) => move(cheque, 'return', { as, reason: 'No money in the account', charge });
const pay = (amount, over) =>
  call('POST', '/customer-payments', { token, body: { requestId: randomUUID(), customerId: hotel.id, amount, method: 'CASH', intoDrawer: true, ...over } });
const owes = async () => ok(await call('GET', '/customers', { token }))[0].openBills.map((b) => [b.returnedCheque ?? b.billNo, b.left]);
const statement = async () => ok(await call('GET', `/customers/${hotel.id}/statement`, { token })).reduce((sum, e) => sum + (e.type === 'PAYMENT' ? -1 : 1) * Number(e.amount), 0);

test('a returned cheque: the customer owes it again with the bank charge, pays by a second cheque that also comes back, then in cash', async () => {
  const bill = await byCheque(10);
  let [first] = await list();
  assert.deepEqual([first.status, first.amount, first.billNo, first.customer.name, first.debt], ['IN_HAND', '1000', bill.billNo, 'Hotel', null]);
  ok(await sell(2, { method: 'CREDIT', paidNow: '0' })); // an older ordinary debt
  await prisma.bill.updateMany({ where: { method: 'CREDIT' }, data: { owed_from: new Date('2026-01-01') } });

  assert.equal((await back(first)).body.code, 'CHEQUE_CHANGED'); // it was never at the bank
  ok(await move(first, 'bank', { as: token }));
  first = ok(await back(first, '250'));
  assert.deepEqual([first.status, first.returned.reason, first.returned.charge, first.debt.amount, first.debt.left], ['RETURNED', 'No money in the account', '250', '1250', '1250']);
  assert.equal((await back(first)).body.code, 'CHEQUE_CHANGED'); // pressed twice

  // The second payment is for this cheque, although another debt is older.
  assert.equal((await pay('1250', { method: 'CHEQUE', intoDrawer: false })).body.code, 'INVALID');
  const again = ok(await pay('1250', { method: 'CHEQUE', intoDrawer: false, cheque: details({ chequeNo: '1002' }), debtId: first.debt.id }));
  assert.deepEqual([again.paidFor, again.chequeNo], [[{ billNo: null, returnedCheque: '1001', amount: '1250' }], '1002']);
  assert.deepEqual(await owes(), [[2, '200']]);

  let second = (await list()).find((c) => c.chequeNo === '1002');
  assert.deepEqual([second.status, second.amount, second.paymentNo], ['IN_HAND', '1250', again.paymentNo]);
  ok(await move(second, 'bank'));
  second = ok(await back(second));
  assert.deepEqual(await owes(), [[2, '200'], ['1002', '1250']]);

  ok(await pay('500', { debtId: second.debt.id }));
  ok(await pay('750', { method: 'BANK', intoDrawer: false, debtId: second.debt.id }));
  second = (await list()).find((c) => c.id === second.id);
  assert.deepEqual([second.debt.left, second.debt.payments.map((p) => [p.method, p.amount])], ['0', [['CASH', '500'], ['BANK', '750']]]);
  assert.deepEqual(await owes(), [[2, '200']]);
  assert.equal(await statement(), 200);

  // Only the cash is in the drawer, and the sales are still what was sold.
  ok(await call('POST', '/day/count', { token, body: { total: '500' } }));
  assert.equal(ok(await call('GET', '/day/end', { token })).count.expected, '500');
  assert.equal(ok(await call('GET', `/reports?from=${today}&to=${today}`, { token: asOwner })).sales[0].total, '1200');
});

test('the way of a good cheque, and its date', async () => {
  await byCheque(3, { chequeDate: TOMORROW });
  await byCheque(4, { chequeNo: '1003' });
  const notices = async () => ok(await call('GET', '/notifications', { token })).filter((n) => n.id === 'cheques').map((n) => [n.title, n.detail]);
  assert.deepEqual(await notices(), [['Take 1 cheque to the bank', 'Rs. 400.00']]);
  const [good, later] = await list();
  assert.deepEqual([good.chequeNo, later.chequeDate], ['1003', TOMORROW]); // the first date first
  assert.equal((await move(later, 'bank')).body.code, 'TOO_EARLY');
  assert.equal((await move(good, 'pass')).body.code, 'CHEQUE_CHANGED');
  assert.equal(ok(await move(good, 'bank')).banked.by, 'Owner');
  assert.equal(ok(await move(good, 'pass')).status, 'PASSED');
  assert.deepEqual(await notices(), []);
  assert.deepEqual(await owes(), []);
});

test('undo goes one step back, but not once the customer has paid', async () => {
  await byCheque(5);
  const [cheque] = await list();
  ok(await move(cheque, 'bank'));
  ok(await move(cheque, 'pass'));
  const returned = ok(await back(cheque)); // the bank can also take the money back later
  const paid = ok(await pay('100', { debtId: returned.debt.id }));
  assert.equal((await move(cheque, 'undo')).body.code, 'HAS_PAYMENTS');
  ok({ status: (await call('POST', `/customer-payments/${paid.id}/cancel`, { token: asOwner, body: { reason: 'Mistake' } })).status });
  assert.deepEqual([ok(await move(cheque, 'undo')).status, await owes(), await statement()], ['BANKED', [], 0]);
  assert.equal(ok(await move(cheque, 'undo')).status, 'IN_HAND');
  assert.equal((await move(cheque, 'undo')).body.code, 'CHEQUE_CHANGED');
  // It can be returned again afterwards, as a new debt.
  ok(await move(cheque, 'bank'));
  ok(await back(cheque));
  assert.deepEqual(await owes(), [['1001', '500']]);
});

test('cancelling a bill or a payment gives the cheque back, unless it is at the bank', async () => {
  const cancelBill = (b) => call('POST', `/bills/${b.id}/cancel`, { token: asOwner, body: { reason: 'Mistake' } });
  const cancelPayment = (p) => call('POST', `/customer-payments/${p.id}/cancel`, { token: asOwner, body: { reason: 'Mistake' } });
  const bill = await byCheque(5);
  const [cheque] = await list();
  ok(await move(cheque, 'bank'));
  assert.equal((await cancelBill(bill)).body.code, 'CHEQUE_USED');
  ok(await move(cheque, 'undo'));
  ok(await cancelBill(bill));
  assert.deepEqual(await list(), []);

  ok(await sell(5, { method: 'SPLIT', cash: '100', card: null, cheque: { amount: '150', ...details() }, credit: '250' }));
  const paid = ok(await pay('250', { method: 'CHEQUE', intoDrawer: false, cheque: details({ chequeNo: '7' }) }));
  assert.deepEqual((await list()).map((c) => [c.chequeNo, c.amount]), [['1001', '150'], ['7', '250']]);
  assert.equal((await cancelPayment(paid)).status, 204);
  assert.deepEqual([(await list()).map((c) => c.chequeNo), (await owes()).map(([, left]) => left)], [['1001'], ['250']]);
});

test('who may do it, and each till sees its own cheques', async () => {
  await byCheque(5);
  const [cheque] = await list();
  ok(await move(cheque, 'bank', { as: token }));
  const refused = await back(cheque, '0', token);
  assert.deepEqual([refused.status, await owes(), (await list())[0].status], [403, [], 'BANKED']);
  assert.equal((await move(cheque, 'undo', { as: token })).status, 403);
  assert.deepEqual(ok(await call('GET', '/cheques', { token: asOwner, headers: { 'X-Till': 'WHOLESALE' } })), []);
});
