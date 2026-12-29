import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { prisma } from '../src/config/prisma.js';
import { quantityText, takeFrom } from '../src/logic/stock.js';
import { call, checkStock, login, reset, start, stop, withOwnerPin } from './helpers.js';

let token, asOwner, bread, leg;
before(start);
after(stop);
beforeEach(async () => {
  const { owner, cashier } = await reset();
  const { id } = await prisma.category.create({ data: { name: 'All' } });
  const make = (data) => prisma.item.create({ data: { sell_price: '100', cost_price: '80', category_id: id, ...data } });
  bread = await make({ name: 'Bread', unit: 'EACH', track_expiry: true });
  leg = await make({ name: 'Leg', unit: 'KG', chicken_role: 'PART' });
  token = (await login(cashier, '1111')).body.token;
  asOwner = (await login(owner, '9876')).body.token;
  await call('POST', '/day/open', { token, body: { openingCash: '0' } });
});

const it = (name, fn) =>
  test(name, async () => {
    await fn();
    await checkStock();
  });

const SOON = '2027-01-02';
const LATER = '2027-01-09';
const seen = async (item) => (await prisma.item.findUnique({ where: { id: item.id } })).stock_qty.toString();
const dates = async () =>
  Object.fromEntries((await call('GET', '/stock/batches', { token })).body.map((b) => [b.expiryDate, b.qty]));
const count = async (item, counted, byDate, over = {}) =>
  call('POST', '/stock/count', {
    token: asOwner,
    body: {
      reason: 'Stock count',
      items: [
        {
          itemId: item.id, stockQty: await seen(item), counted,
          dates: byDate && Object.entries(byDate).map(([expiryDate, qty]) => ({ expiryDate, qty })), ...over,
        },
      ],
    },
  });
const waste = async (item, qty, over = {}, send = call) =>
  send('POST', '/stock/wastage', { token, body: { itemId: item.id, qty, stockQty: await seen(item), reason: 'Spoiled', ...over } });
const sell = async (item, qty) => {
  const total = String(Number(qty) * 100);
  const res = await call('POST', '/bills/pay', {
    token,
    body: {
      requestId: randomUUID(), discount: '0', lines: [{ itemId: item.id, qty }], expectedTotal: total, payment: { method: 'CARD', cardType: 'VISA', cardLast4: '1234' },
    },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
const cancel = (bill) => call('POST', `/bills/${bill.id}/cancel`, { token: asOwner, body: { reason: 'Mistake' } });

test('taking from batches: in order, and the rest without a date', () => {
  const batches = [{ id: 1, qty_left: '2' }, { id: 2, qty_left: '5' }];
  const plain = (qty) => takeFrom(batches, qty).map((p) => [p.batchId, p.qty.toString()]);
  assert.deepEqual(plain('1'), [[1, '1']]);
  assert.deepEqual(plain('3'), [[1, '2'], [2, '1']]);
  assert.deepEqual(plain('8'), [[1, '2'], [2, '5'], [null, '1']]);
  assert.deepEqual([quantityText('1.5', 'KG'), quantityText('1', 'PACK'), quantityText('3', 'BOTTLE'), quantityText('2', 'EACH')], ['1.500 kg', '1 pack', '3 bottles', '2']);
});

it('a sale takes what expires first, and cancelling puts each part back', async () => {
  assert.equal((await count(bread, '10', { [LATER]: '6', [SOON]: '3' })).status, 200);
  const bill = await sell(bread, '5');
  assert.deepEqual(await dates(), { [LATER]: '4' });
  assert.equal((await cancel(bill)).status, 200);
  assert.deepEqual(await dates(), { [SOON]: '3', [LATER]: '6' });
  assert.equal(await seen(bread), '10');
});

it('sold below zero, then cancelled out of order: batches never pass the stock', async () => {
  await count(bread, '4', { [SOON]: '4' });
  const first = await sell(bread, '4');
  const second = await sell(bread, '3');
  assert.equal(await seen(bread), '-3');
  await cancel(first);
  assert.deepEqual([await seen(bread), await dates()], ['1', { [SOON]: '1' }]);
  await checkStock();
  await cancel(second);
  assert.equal(await seen(bread), '4');
});

it('wastage: from the chosen date, logged, cost hidden from cashiers', async () => {
  await count(bread, '10', { [SOON]: '3', [LATER]: '6' });
  assert.equal((await waste(bread, '2', { expiryDate: LATER, reason: 'Damaged' })).status, 204);
  assert.deepEqual(await dates(), { [SOON]: '3', [LATER]: '4' });
  assert.equal((await waste(bread, '1', { expiryDate: null })).status, 204);
  assert.equal((await waste(bread, '1', { expiryDate: null })).body.code, 'BATCH_SHORT');
  assert.equal((await waste(bread, '5', { expiryDate: LATER })).body.code, 'BATCH_SHORT');
  assert.equal((await waste(bread, '1', { expiryDate: '2030-01-01' })).body.code, 'BATCH_SHORT');
  assert.equal((await waste(bread, '1')).status, 204);
  assert.deepEqual(await dates(), { [SOON]: '2', [LATER]: '4' });

  const mine = (await call('GET', '/stock/wastage', { token })).body;
  assert.equal(mine.length, 3);
  assert.ok(!('cost' in mine[0]));
  assert.equal((await call('GET', '/stock/wastage', { token: asOwner })).body.at(-1).cost, '160');
  assert.match((await call('GET', '/activity', { token: asOwner })).body.entries[0].summary, /Bread 1, spoiled/);
});

it('wastage of a chicken part may go below zero; bad entries are refused', async () => {
  assert.equal((await waste(leg, '0.350')).status, 204);
  assert.equal(await seen(leg), '-0.35');
  assert.equal((await waste(bread, '0.5')).body.code, 'WHOLE_UNITS');
  assert.equal((await waste(bread, '0')).body.code, 'INVALID');
  assert.equal((await waste(bread, '1', { reason: 'Other' })).body.code, 'INVALID');
  assert.equal((await waste(bread, '1', { reason: 'Cutting loss' })).body.code, 'INVALID');
});

it('the same wastage sent twice at once is saved once', async () => {
  await count(leg, '5');
  const body = { itemId: leg.id, qty: '1', stockQty: '5', reason: 'Spoiled' };
  const results = await Promise.all([1, 2].map(() => call('POST', '/stock/wastage', { token, body })));
  assert.deepEqual(results.map((r) => r.status).sort(), [204, 409]);
  assert.equal(await seen(leg), '4');
});

it('a count: needs the owner PIN, lowers the soonest date, adds without a date', async () => {
  await count(bread, '9', { [SOON]: '3', [LATER]: '6' });
  const body = { reason: 'Weekly count', items: [{ itemId: bread.id, stockQty: '9', counted: '5' }] };
  const res = await withOwnerPin('POST', '/stock/count', { token, body });
  assert.deepEqual(res.blocked.actions, ['stock.adjust']);
  assert.match(res.blocked.summary, /Bread 9 to 5/);
  assert.deepEqual(res.body, { counted: 1, changed: 1 });
  assert.deepEqual(await dates(), { [LATER]: '5' });
  await count(bread, '8');
  assert.deepEqual(await dates(), { [LATER]: '5' });
  await count(bread, '8', { [SOON]: '2', [LATER]: '4' });
  assert.deepEqual([await seen(bread), await dates()], ['8', { [SOON]: '2', [LATER]: '4' }]);
  await count(bread, '0', {});
  assert.deepEqual([await seen(bread), await dates()], ['0', {}]);
});

it('counts that do not make sense are refused, and nothing is saved', async () => {
  await sell(bread, '2');
  const stale = await count(bread, '5', undefined, { stockQty: '0' });
  assert.deepEqual([stale.body.code, stale.body.itemId], ['STOCK_CHANGED', bread.id]);
  assert.equal((await count(bread, '1.5')).body.code, 'WHOLE_UNITS');
  assert.equal((await count(bread, '5', { [SOON]: '6' })).body.code, 'DATES_OVER');
  assert.equal((await count(bread, '5', { 'not a date': '1' })).body.code, 'INVALID');
  const twice = [{ expiryDate: SOON, qty: '1' }, { expiryDate: SOON, qty: '2' }];
  assert.equal((await count(bread, '5', undefined, { dates: twice })).body.code, 'SAME_DATE');
  assert.equal(await seen(bread), '-2');
  assert.equal(await prisma.batch.count(), 0);
});

it('movements show the bill, the date and who did it', async () => {
  await count(bread, '3', { [SOON]: '3' });
  const { billNo } = await sell(bread, '1');
  await waste(leg, '1');
  const { body } = await call('GET', `/stock/movements?itemId=${bread.id}`, { token });
  assert.deepEqual(
    body.map((m) => [m.type, m.qty, m.billCode, m.expiryDate, m.user]),
    [['SALE', '-1', `B-${billNo}`, SOON, 'Cashier'], ['ADJUST', '3', null, SOON, 'Owner']],
  );
  assert.equal((await call('GET', '/stock/movements', { token })).body.length, 3);
});

it('with a main chicken, a bad part comes off it, and a part cannot be counted or delivered', async () => {
  const main = await prisma.item.create({ data: { name: 'Skinless', unit: 'KG', sell_price: '100', cost_price: '80', category_id: leg.category_id, chicken_role: 'WHOLE' } });
  await count(main, '5');
  assert.equal((await waste(leg, '1', { stockQty: '5' })).status, 204);
  assert.deepEqual([await seen(main), await seen(leg)], ['4', '0']);
  assert.equal((await waste(leg, '1', { stockQty: '5' })).body.code, 'STOCK_CHANGED');
  assert.equal((await count(leg, '1')).body.code, 'NO_OWN_STOCK');
  const farm = await prisma.supplier.create({ data: { name: 'Farm' } });
  const lines = [{ itemId: leg.id, qty: '1', cost: '80', expiryDate: null }];
  const body = { requestId: randomUUID(), supplierId: farm.id, poId: null, invoiceNo: '', receivedDate: '2026-01-01', lines };
  assert.equal((await call('POST', '/deliveries', { token: asOwner, body })).body.code, 'NO_OWN_STOCK');
});
