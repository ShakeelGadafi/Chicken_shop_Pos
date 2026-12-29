import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { prisma } from '../src/config/prisma.js';
import { businessDate } from '../src/logic/dates.js';
import { call, login, reset, start, stop, withOwnerPin } from './helpers.js';

let token, asOwner, soap, hotel, farm, day;
const today = businessDate();
before(start);
after(stop);
beforeEach(async () => {
  const { owner, cashier } = await reset();
  const { id } = await prisma.category.create({ data: { name: 'All' } });
  soap = await prisma.item.create({ data: { name: 'Soap', unit: 'EACH', sell_price: '100', cost_price: '50', category_id: id } });
  hotel = await prisma.customer.create({ data: { name: 'Hotel', credit_limit: '1000', credit_days: 30 } });
  farm = await prisma.supplier.create({ data: { name: 'Farm', credit_days: 14 } });
  token = (await login(cashier, '1111')).body.token;
  asOwner = (await login(owner, '9876')).body.token;
  day = (await call('POST', '/day/open', { token, body: { openingCash: '0' } })).body;
});
/** What the customer owes is always their bills minus the payments that stand. */
const it = (name, fn) =>
  test(name, async () => {
    await fn();
    for (const b of await prisma.bill.findMany({ include: { allocs: { include: { payment: true } } } })) {
      const paid = b.allocs.filter((a) => a.payment.status === 'ACTIVE').reduce((sum, a) => sum + Number(a.amount), 0);
      assert.equal(paid.toFixed(2), Number(b.credit_paid).toFixed(2));
      assert.ok(paid <= Number(b.credit_amount));
    }
  });

const sellOnCredit = async (qty, paidNow = '0') => {
  const body = {
    requestId: randomUUID(), customerId: hotel.id, discount: '0', lines: [{ itemId: soap.id, qty: String(qty) }],
    expectedTotal: String(qty * 100), payment: { method: 'CREDIT', paidNow },
  };
  const res = await call('POST', '/bills/pay', { token: asOwner, body });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
const payment = (amount, over) => ({ requestId: randomUUID(), customerId: hotel.id, amount, method: 'CASH', intoDrawer: true, ...over });
const pay = (amount, over) => call('POST', '/customer-payments', { token, body: payment(amount, over) });
const cancel = (p, over) => call('POST', `/customer-payments/${p.id}/cancel`, { token: asOwner, body: { reason: 'Wrong', ...over } });
const openBills = async () => (await call('GET', '/customers', { token })).body[0].openBills.map((b) => [b.billNo, b.left, b.status]);
const balance = (over) => ({ type: 'customer', partyId: hotel.id, amount: '500', owedFrom: '2026-01-10', note: '', ...over });
const add = (over, as = asOwner) => call('POST', '/opening-balances', { token: as, body: balance(over) });
const edit = (b, over) =>
  call('PUT', `/opening-balances/${b.type}/${b.id}`, { token: asOwner, body: { amount: '500', owedFrom: '2026-01-10', note: '', ...over } });
const remove = (b) => call('DELETE', `/opening-balances/${b.type}/${b.id}`, { token: asOwner });

it('a payment clears the oldest bill first and says what is still owed', async () => {
  const first = await sellOnCredit(3, '50');
  const second = await sellOnCredit(2);
  const { status, body } = await pay('300');
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual([body.owesNow, body.intoDrawer, body.dayId], ['150', true, day.id]);
  assert.deepEqual(body.paidFor, [{ billNo: first.billNo, amount: '250' }, { billNo: second.billNo, amount: '50' }]);
  assert.deepEqual(await openBills(), [[second.billNo, '150', 'PARTIAL']]);
  assert.equal((await pay('150.01')).body.code, 'TOO_MUCH');
  assert.equal((await pay('150', { method: 'CARD', intoDrawer: true })).body.code, 'INVALID');
  assert.equal((await pay('150', { method: 'BANK', intoDrawer: false })).body.owesNow, '0');
  assert.deepEqual(await openBills(), []);
  assert.equal((await pay('1')).body.code, 'TOO_MUCH');
});

it('the same payment sent twice at once is taken once', async () => {
  await sellOnCredit(3);
  const body = payment('100');
  const sent = await Promise.all([1, 2].map(() => call('POST', '/customer-payments', { token, body })));
  assert.deepEqual(sent.map((r) => [r.status, r.body.owesNow]), [[200, '200'], [200, '200']]);
  assert.equal(await prisma.customerPayment.count(), 1);
  assert.equal((await call('POST', '/customer-payments', { token, body: { ...body, amount: '150' } })).body.code, 'ALREADY_SAVED');
  const race = await Promise.all([pay('200'), pay('200')]);
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
});

it('cancelling a payment opens its bills again, and needs the owner PIN', async () => {
  const bill = await sellOnCredit(3);
  const paid = (await pay('300')).body;
  const blockedBill = await call('POST', `/bills/${bill.id}/cancel`, { token: asOwner, body: { reason: 'Wrong' } });
  assert.equal(blockedBill.body.code, 'HAS_PAYMENTS');
  const done = await withOwnerPin('POST', `/customer-payments/${paid.id}/cancel`, { token, body: { reason: 'Wrong amount' } });
  assert.deepEqual([done.blocked.actions, done.status], [['money.payment_cancel'], 204]);
  assert.deepEqual(await openBills(), [[bill.billNo, '300', 'UNPAID']]);
  assert.equal((await cancel(paid)).body.code, 'NOT_ACTIVE');
  assert.equal(await prisma.cashMove.count(), 0);
  assert.equal((await call('POST', `/bills/${bill.id}/cancel`, { token: asOwner, body: { reason: 'Wrong' } })).status, 200);
});

it('cancelling a drawer payment of an earlier day asks about the cash', async () => {
  await sellOnCredit(3);
  const [kept, given, card] = [(await pay('50')).body, (await pay('60')).body, (await pay('70', { method: 'CARD', intoDrawer: false })).body];
  await prisma.day.update({ where: { id: day.id }, data: { status: 'CLOSED' } });
  const next = (await call('POST', '/day/open', { token, body: { openingCash: '60' } })).body;
  assert.equal((await cancel(kept)).body.code, 'ASK_CASH');
  assert.equal((await cancel(kept, { cashMoved: false })).status, 204);
  assert.equal((await cancel(card)).status, 204);
  assert.equal(await prisma.cashMove.count(), 0);
  assert.equal((await cancel(given, { cashMoved: true })).status, 204);
  const [move] = await prisma.cashMove.findMany();
  assert.deepEqual([move.day_id, move.direction, move.amount.toString(), move.reason], [next.id, 'OUT', '60', 'PAYMENT_CANCELLED']);
});

it('an older opening balance is paid before newer bills, counts to the limit, and is not a sale', async () => {
  const bill = await sellOnCredit(3);
  const opening = await add();
  assert.equal(opening.status, 201, JSON.stringify(opening.body));
  assert.equal(opening.body.dueDate, '2026-02-09');
  assert.deepEqual(await openBills(), [[null, '500', 'UNPAID'], [bill.billNo, '300', 'UNPAID']]);
  const over = await call('POST', '/bills/pay', {
    token,
    body: { requestId: randomUUID(), customerId: hotel.id, discount: '0', lines: [{ itemId: soap.id, qty: '3' }], expectedTotal: '300', payment: { method: 'CREDIT', paidNow: '0' } },
  });
  assert.deepEqual(over.body.actions, ['billing.over_limit']);
  assert.deepEqual((await pay('550')).body.paidFor, [{ billNo: null, amount: '500' }, { billNo: bill.billNo, amount: '50' }]);
  for (const view of ['today', 'week']) assert.equal((await call('GET', `/bills?view=${view}`, { token })).body.length, 1);
});

for (const [type, party, payIt] of [
  ['customer', () => hotel, (amount) => pay(amount)],
  [
    'supplier',
    () => farm,
    (amount) =>
      call('POST', '/supplier-payments', {
        token: asOwner,
        body: { requestId: randomUUID(), supplierId: farm.id, amount, method: 'BANK', fromDrawer: false, chequeNo: '', chequeDate: null },
      }),
  ],
]) {
  it(`a ${type} opening balance can be changed until it is paid`, async () => {
    const b = (await add({ type, partyId: party().id })).body;
    assert.equal((await add({ type, partyId: party().id })).body.code, 'ALREADY_SAVED');
    assert.equal((await add({ type, partyId: party().id, owedFrom: '2999-01-01' })).body.code, 'FUTURE');
    assert.equal((await add({ type, partyId: 0 })).status, 400);
    const { body } = await payIt('200');
    const paid = body.payments?.[0] ?? body;
    assert.equal((await edit(b, { amount: '199.99' })).body.code, 'BELOW_PAID');
    assert.equal((await remove(b)).body.code, 'HAS_PAYMENTS');
    assert.equal((await edit(b, { amount: '200', owedFrom: '2026-02-01', note: 'Old book' })).status, 200);
    assert.equal((await payIt('1')).body.code, 'TOO_MUCH'); // lowered to what was paid, so nothing is owed
    assert.equal((await edit(b, { amount: '250' })).status, 200);
    assert.equal((await payIt('50')).status, 200);

    const last = (await call('GET', type === 'customer' ? '/customer-payments' : '/supplier-payments', { token: asOwner })).body[0];
    for (const p of [last, paid]) {
      assert.equal((await call('POST', `/${type}-payments/${p.id}/cancel`, { token: asOwner, body: { reason: 'Wrong' } })).status, 204);
    }
    assert.equal((await remove(b)).status, 204);
    assert.equal((await remove(b)).status, 404);
    assert.deepEqual((await call('GET', '/opening-balances', { token: asOwner })).body, []);
    assert.equal((await payIt('1')).body.code, 'TOO_MUCH');
    assert.equal(await prisma.activityLog.count({ where: { action: 'opening_balance' } }), 4);
  });
}

it('opening balances are only for people who edit customers and suppliers', async () => {
  for (const res of [await add({}, token), await call('GET', '/opening-balances', { token })]) {
    assert.deepEqual([res.status, res.body.code], [403, 'NOT_ALLOWED']);
  }
  assert.equal((await call('PUT', '/opening-balances/user/1', { token: asOwner, body: balance() })).status, 400);
});

it('an opening balance can be entered while no day is open', async () => {
  await prisma.day.update({ where: { id: day.id }, data: { status: 'CLOSED' } });
  assert.equal((await add()).status, 201);
});

it('a statement lists what still stands, oldest first', async () => {
  const bill = await sellOnCredit(3, '100');
  const gone = await sellOnCredit(1);
  await call('POST', `/bills/${gone.id}/cancel`, { token: asOwner, body: { reason: 'Wrong' } });
  await cancel((await pay('10')).body);
  const paid = (await pay('20')).body;
  await add();
  const { body } = await call('GET', `/customers/${hotel.id}/statement`, { token });
  assert.deepEqual(body.map((e) => [e.type, e.no, e.date, e.amount]), [
    ['OPENING', null, '2026-01-10', '500'],
    ['SALE', bill.billNo, today, '200'],
    ['PAYMENT', paid.paymentNo, today, '20'],
  ]);
});
