import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { prisma } from '../src/config/prisma.js';
import { countedTotal } from '../src/logic/cash.js';
import { reconcile } from '../src/logic/reconcile.js';
import { runBackup } from '../src/services/backup.service.js';
import { call, checkStock, login, reset, start, stop, withOwnerPin } from './helpers.js';

let token, asOwner, whole, breast, leg, wings, soap, hotel, farm, dayId;
before(start);
after(stop);
beforeEach(async () => {
  const { owner, cashier } = await reset();
  const { id } = await prisma.category.create({ data: { name: 'All' } });
  const make = (name, sell_price, chicken_role, over) =>
    prisma.item.create({ data: { name, unit: 'KG', sell_price, cost_price: '500', category_id: id, chicken_role, ...over } });
  whole = await make('Whole', '1000', 'WHOLE', { cost_price: '900' });
  breast = await make('Breast', '1500', 'PART');
  leg = await make('Leg', '1200', 'PART');
  wings = await make('Wings', '1000', 'PART');
  soap = await make('Soap', '100', null, { unit: 'EACH' });
  hotel = await prisma.customer.create({ data: { name: 'Hotel', credit_limit: '100000', credit_days: 30 } });
  farm = await prisma.supplier.create({ data: { name: 'Farm', credit_days: 14 } });
  await prisma.settings.create({ data: { shop_name: 'Shop', whole_chicken_item_id: whole.id } });
  token = (await login(cashier, '1111')).body.token;
  asOwner = (await login(owner, '9876')).body.token;
  dayId = (await call('POST', '/day/open', { token, body: { openingCash: '1000' } })).body.id;
});
const it = (name, fn) =>
  test(name, async () => {
    await fn();
    await checkStock();
  });

const ok = (res) => {
  assert.ok(res.status < 300, JSON.stringify(res.body));
  return res.body;
};
const item = (i) => prisma.item.findUnique({ where: { id: i.id } });
const stocks = async () => (await Promise.all([whole, breast, leg, wings].map(item))).map((i) => Number(i.stock_qty));
const costs = async () => (await Promise.all([breast, leg, wings].map(item))).map((i) => Number(i.cost_price));
const stockUp = async (kg = '10') =>
  ok(await call('POST', '/stock/count', { token: asOwner, body: { reason: 'Opening stock', items: [{ itemId: whole.id, stockQty: String((await item(whole)).stock_qty), counted: kg }] } }));
const sell = async (i, qty, price, payment, customerId) =>
  ok(
    await call('POST', '/bills/pay', {
      token: asOwner,
      body: {
        requestId: randomUUID(), customerId, discount: '0', lines: [{ itemId: i.id, qty }],
        expectedTotal: String(Math.round(Number(qty) * price)), payment: payment ?? { method: 'CARD' },
      },
    }),
  );
const CASH = { method: 'CASH', cashReceived: '99999' };
const sheet = async () => ok(await call('GET', '/reconcile', { token }));
/** Weights in the order whole, breast, leg, wings */
const body = async (weights, reason = '') => ({
  reason,
  items: (await sheet()).items.map((i, n) => ({ itemId: i.id, stockQty: i.stockQty, weighed: weights[n] })),
});
const weigh = async (weights, { reason, as = token } = {}) => call('POST', '/reconcile', { token: as, body: await body(weights, reason) });
const count = async (denominations, as = token) => call('POST', '/day/count', { token: as, body: { denominations } });
const close = (over, as = asOwner) => call('POST', '/day/close', { token: as, body: { dayId, cashLeft: '500', reason: '', ...over } });
const moveCash = (over) => call('POST', '/cash-moves', { token, body: { requestId: randomUUID(), direction: 'OUT', reason: 'ICE', amount: '200', note: '', ...over } });

/** The example from the business logic: 1.6 kg whole, 1.0 breast and 0.5 leg sold out of 10 kg. */
const exampleDay = async () => {
  await stockUp();
  await sell(whole, '1.6', 1000);
  await sell(breast, '1', 1500);
  await sell(leg, '0.5', 1200);
};
const EXAMPLE = ['4.4', '0', '0.6', '1.5'];

test('the sums: loss, percentage and costs that add back up', () => {
  const part = (id, system, weighed, sellPrice) => ({ id, system, weighed, sellPrice });
  const parts = [part(1, '-1', '0', '1500'), part(2, '-0.5', '0.6', '1200'), part(3, '0', '0.8', '1000'), part(4, '0', '0.7', '500')];
  const r = reconcile({ whole: { system: '8.4', weighed: '4.4', cost: '900' }, parts });
  assert.deepEqual([r.used, r.totalMade, r.loss, r.lossPct, r.wrong].map(String), ['4', '3.6', '0.4', '10', 'false']);
  const back = parts.reduce((sum, p) => sum + Number(r.made.get(p.id)) * Number(r.costs.get(p.id)), 0);
  assert.ok(Math.abs(back - 3600) < 0.05, `costs add up to ${back}`);

  const none = reconcile({ whole: { system: '5', weighed: '5', cost: '900' }, parts: [part(1, '0', '0', '1500')] });
  assert.deepEqual([none.loss.toString(), none.lossPct, none.wrong, none.costs.size], ['0', null, false, 0]);
  const negative = reconcile({ whole: { system: '5', weighed: '4', cost: '900' }, parts: [part(1, '-2', '0', '1500')] });
  assert.deepEqual([negative.loss.toString(), negative.wrong, negative.costs.size], ['-1', true, 0]);
  assert.equal(countedTotal({ 5000: 2, 100: 7, 1: 3 }).toString(), '10703');
});

it('the example day ends with every stock equal to the scale, and the costs are shared by selling price', async () => {
  await exampleDay();
  const done = ok(await weigh(EXAMPLE));
  assert.deepEqual([done.used, done.made, done.loss, done.lossPct], ['4', '3.6', '0.4', '10']);
  assert.deepEqual(await stocks(), [4.4, 0, 0.6, 1.5]);
  assert.deepEqual(await costs(), [1250, 1000, 833.33]);
  const lines = await prisma.billLine.findMany({ orderBy: { id: 'asc' } });
  assert.deepEqual(lines.map((l) => Number(l.cost_at_sale)), [900, 1250, 1000]);
  const [loss] = (await call('GET', '/stock/wastage', { token: asOwner })).body;
  assert.deepEqual([loss.qty, loss.reason], ['-0.4', 'Cutting loss']);
  assert.equal(Number((await prisma.reconcile.findFirst()).loss_value), 360);
});

it('weighing again starts from the same place and replaces the first one', async () => {
  await exampleDay();
  ok(await call('POST', '/stock/wastage', { token: asOwner, body: { itemId: soap.id, qty: '1', stockQty: '0', reason: 'Other', note: 'Broken' } }));
  const first = await sheet();
  ok(await weigh(EXAMPLE));
  const again = await sheet();
  assert.deepEqual(again.items, first.items);
  assert.equal(again.done.loss, '0.4');

  // Sold after weighing: the second weighing sees it.
  await sell(wings, '0.5', 1000);
  const done = ok(await weigh(['4.4', '0', '0.6', '1.1']));
  assert.deepEqual([done.made, done.loss], ['3.7', '0.3']);
  assert.deepEqual(await stocks(), [4.4, 0, 0.6, 1.1]);
  const rows = await prisma.reconcile.findMany({ orderBy: { id: 'asc' } });
  assert.deepEqual(rows.map((r) => r.replaced_at === null), [false, true]);
  const wastage = (await call('GET', '/stock/wastage', { token: asOwner })).body;
  assert.deepEqual(wastage.map((w) => w.reason).sort(), ['Cutting loss', 'Other']);
  assert.equal(wastage.find((w) => w.reason === 'Cutting loss').qty, '-0.3');
  const costNow = await costs();
  for (const l of await prisma.billLine.findMany({ where: { item_id: wings.id } })) assert.equal(Number(l.cost_at_sale), costNow[2]);
});

it('a high loss needs the owner PIN', async () => {
  await stockUp();
  const high = await body(['6', '1', '1', '1.3']);
  const done = await withOwnerPin('POST', '/reconcile', { token, body: high });
  assert.deepEqual(done.blocked.actions, ['stock.reconcile']);
  assert.equal(done.body.lossPct, '17.5');
  assert.ok((await prisma.reconcile.findFirst()).override_by);
});

it('more chicken than the system has needs a reason, then the owner PIN', async () => {
  await stockUp();
  const weights = ['8', '3', '0', '0'];
  assert.equal((await weigh(weights)).body.code, 'CHECK_WEIGHTS');
  assert.deepEqual(await stocks(), [10, 0, 0, 0]);
  const before = await costs();
  const done = await withOwnerPin('POST', '/reconcile', { token, body: await body(weights, 'Delivery not entered') });
  assert.ok(done.blocked);
  assert.equal(ok(done).loss, '-1');
  assert.deepEqual(await stocks(), [8, 3, 0, 0]);
  assert.deepEqual(await costs(), before);
  assert.equal(await prisma.stockMovement.count({ where: { type: 'WASTAGE' } }), 0);

  // Whole chicken above the system
  const up = await withOwnerPin('POST', '/reconcile', { token, body: await body(['11', '0', '0', '0'], 'Delivery not entered') });
  assert.equal(ok(up).used, '-1');
  assert.deepEqual(await stocks(), [11, 0, 0, 0]);
});

it('every chicken item must be weighed, against the stock the screen showed', async () => {
  await stockUp();
  const full = await body(['9', '0.4', '0.3', '0.2']);
  const missing = await call('POST', '/reconcile', { token, body: { ...full, items: full.items.slice(0, 3) } });
  assert.equal(missing.body.code, 'NOT_WEIGHED');
  await sell(whole, '1', 1000);
  const changed = await call('POST', '/reconcile', { token, body: full });
  assert.deepEqual([changed.body.code, changed.body.itemId], ['STOCK_CHANGED', whole.id]);
  assert.equal(await prisma.reconcile.count(), 0);
});

it('cash in and out is saved once, and other reasons need a note', async () => {
  const request = { requestId: randomUUID(), direction: 'OUT', reason: 'ICE', amount: '200', note: '' };
  const sent = await Promise.all([1, 2].map(() => call('POST', '/cash-moves', { token, body: request })));
  assert.deepEqual(sent.map((r) => r.status), [200, 200]);
  assert.equal((await call('GET', '/cash-moves', { token })).body.length, 1);
  assert.equal((await moveCash({ requestId: request.requestId, amount: '300' })).body.code, 'ALREADY_SAVED');
  assert.equal((await moveCash({ reason: 'OTHER' })).body.code, 'INVALID');
  ok(await moveCash({ reason: 'OTHER', note: 'Bags' }));
  await prisma.user.updateMany({ where: { name: 'Cashier' }, data: { permissions: [] } });
  assert.equal((await moveCash()).body.code, 'NEEDS_OWNER_PIN');
});

const supplierPayment = async () => {
  ok(await call('POST', '/opening-balances', { token: asOwner, body: { type: 'supplier', partyId: farm.id, amount: '500', owedFrom: '2026-01-10', note: '' } }));
  return ok(
    await call('POST', '/supplier-payments', {
      token: asOwner,
      body: { requestId: randomUUID(), supplierId: farm.id, amount: '250', method: 'CASH', fromDrawer: true, chequeNo: '', chequeDate: null },
    }),
  );
};
const customerPayment = (amount) =>
  call('POST', '/customer-payments', { token: asOwner, body: { requestId: randomUUID(), customerId: hotel.id, amount, method: 'CASH', intoDrawer: true } });
/** Without chicken the day can be closed straight after the count. */
const noChicken = () => prisma.item.updateMany({ data: { chicken_role: null } });

it('expected cash counts every way money enters and leaves the drawer', async () => {
  await sell(soap, '5', 100, CASH); // +500
  await sell(soap, '9', 100); // card
  await sell(soap, '10', 100, { method: 'CREDIT', paidNow: '300' }, hotel.id); // +300
  ok(await customerPayment('400')); // +400
  await supplierPayment(); // -250
  ok(await moveCash({ direction: 'IN', reason: 'CHANGE', amount: '1000' })); // +1000
  ok(await moveCash()); // -200
  const wrong = await sell(soap, '7', 100, CASH);
  ok(await call('POST', `/bills/${wrong.id}/cancel`, { token: asOwner, body: { reason: 'Mistake' } }));
  const refunded = ok(await customerPayment('100'));
  ok(await call('POST', `/customer-payments/${refunded.id}/cancel`, { token: asOwner, body: { reason: 'Mistake' } }));

  const before = (await call('GET', '/day/end', { token })).body;
  assert.equal(before.count, null);
  assert.doesNotMatch(JSON.stringify(before), /expected/);
  const { count: saved } = ok(await count({ 1000: 2, 500: 1, 100: 2 }));
  assert.deepEqual([saved.counted, saved.expected, saved.difference, saved.outOfDate], ['2700', '2750', '-50', false]);

  ok(await count({ 1000: 2, 500: 1, 100: 2, 50: 1 }));
  const day = await prisma.day.findUnique({ where: { id: dayId } });
  assert.deepEqual([Number(day.first_counted_cash), Number(day.counted_cash)], [2700, 2750]);
  assert.equal((await count({ 3: 1 })).body.code, 'INVALID');
});

it('closing needs the chicken, no held bills and an up to date count', async () => {
  const codes = async (over) => (await close(over)).body.code;
  assert.equal(await codes(), 'NOT_WEIGHED');
  ok(await weigh(['0', '0', '0', '0']));
  const held = ok(await call('POST', '/bills/hold', { token, body: { discount: '0', lines: [{ itemId: soap.id, qty: '1' }] } }));
  assert.equal(await codes(), 'HELD_BILLS');
  assert.equal((await call('GET', '/day/end', { token })).body.held, 1);
  ok(await call('POST', `/bills/${held.id}/discard`, { token: asOwner, body: { reason: 'Mistake' } }));
  assert.equal(await codes(), 'NOT_COUNTED');
  ok(await count({ 1000: 1 }));
  ok(await moveCash());
  assert.equal((await call('GET', '/day/end', { token })).body.count.outOfDate, true);
  assert.equal(await codes(), 'COUNT_AGAIN');
  ok(await count({ 500: 1, 100: 2 })); // 100 short of 800
  assert.equal(await codes(), 'REASON');
  assert.equal(await codes({ reason: 'Lost', cashLeft: '701' }), 'TOO_MUCH');
  const closing = { dayId, cashLeft: '500', reason: 'Lost' };
  const done = await withOwnerPin('POST', '/day/close', { token, body: closing });
  assert.deepEqual(done.blocked.actions, ['money.close_day']);
  const report = ok(done);
  assert.deepEqual([report.difference, report.cashLeft, report.taken, report.closedBy], ['-100', '500', '200', 'Cashier']);
  assert.equal((await call('GET', '/day/end', { token })).body.code, 'DAY_NOT_OPEN');
  assert.equal((await call('GET', '/day/current', { token })).body.suggestedOpeningCash, '500');
});

it('two people closing at once close it once', async () => {
  await noChicken();
  ok(await count({ 1000: 1 }));
  const sent = await Promise.all([close(), close()]);
  assert.deepEqual(sent.map((r) => r.body.code ?? 'closed').sort(), ['DAY_CLOSED', 'closed']);
  assert.equal(await prisma.activityLog.count({ where: { action: 'day_closed' } }), 1);
});

it('a report stays as it was, and only some people see every day', async () => {
  await noChicken();
  await sell(soap, '10', 100, { method: 'CREDIT', paidNow: '0' }, hotel.id);
  const paid = ok(await customerPayment('400'));
  ok(await count({ 1000: 1, 100: 4 }));
  const report = ok(await close());
  assert.deepEqual([report.bills, report.sales.credit, report.creditGiven, report.customerPayments, report.drawer.expected], [1, '1000', '1000', '400', '1400']);
  assert.equal(JSON.stringify(report).includes('cost'), false);

  ok(await call('POST', '/day/open', { token, body: { openingCash: '500' } }));
  ok(await call('POST', `/customer-payments/${paid.id}/cancel`, { token: asOwner, body: { reason: 'Mistake', cashMoved: true } }));
  const [day] = (await call('GET', '/days', { token: asOwner })).body;
  assert.deepEqual(day, { id: dayId, report });
  assert.deepEqual((await call('GET', '/days', { token })).body, []);
  const { id } = await prisma.user.findFirst({ where: { name: 'Cashier' } });
  await prisma.day.update({ where: { id: dayId }, data: { closed_by: id } });
  assert.equal((await call('GET', '/days', { token })).body.length, 1);
});

test('the backup keeps the newest 30, leaves other files alone and reports a missing drive', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pos-backup-'));
  try {
    assert.equal((await call('GET', '/backup', { token })).status, 403);
    const send = (method, body) => call(method, '/backup', { token: asOwner, body });
    assert.equal((await send('POST')).body.code, 'NO_FOLDER');
    assert.equal((await send('PUT', { dir: 'backup' })).body.code, 'BAD_FOLDER');
    ok(await send('PUT', { dir }));
    for (let i = 10; i < 41; i++) await writeFile(join(dir, `chicken-pos-20200101-0000${i}.dump`), 'old');
    await writeFile(join(dir, 'family photo.jpg'), 'mine');
    const state = ok(await send('POST'));
    assert.equal(state.lastError, null);
    assert.ok(state.lastAt);
    const files = await readdir(dir);
    assert.equal(files.length, 31);
    assert.ok(files.includes('family photo.jpg') && !files.includes('chicken-pos-20200101-000011.dump'));

    // A file where the folder should be: the drive cannot be used, and the day still closes.
    await prisma.settings.update({ where: { id: 1 }, data: { backup_dir: join(dir, 'family photo.jpg') } });
    await noChicken();
    ok(await count({ 1000: 1 }));
    ok(await close());
    await runBackup();
    assert.match((await call('GET', '/day/current', { token })).body.backupError, /USB drive/);
    assert.equal((await prisma.day.findUnique({ where: { id: dayId } })).status, 'CLOSED');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('a new farm price moves the expected cost of the parts until the next weighing', async () => {
  const expected = async (as = asOwner) => ok(await call('GET', '/items/costs/expected', { token: as }));
  await exampleDay();
  assert.deepEqual(await expected(), {}); // never cut
  ok(await weigh(EXAMPLE));
  assert.deepEqual(await expected(), {}); // the farm price is the same
  const [breastCost, legCost] = await costs();
  await prisma.item.update({ where: { id: whole.id }, data: { cost_price: '990' } }); // 900 before: 10% up
  const now = await expected();
  assert.deepEqual([Number(now[breast.id]), Number(now[leg.id])], [breastCost, legCost].map((c) => Math.round(c * 110) / 100));
  assert.deepEqual(await expected(token), {}); // costs are not for the cashier

  // A cost typed in by hand is not touched.
  await prisma.item.update({ where: { id: leg.id }, data: { cost_price: '700' } });
  assert.deepEqual(Object.keys(await expected()), [breast, wings].map((i) => String(i.id)));

  // The owner is told what they are allowing. Between the old cost and the expected one is already below cost.
  const price = String(Math.floor(breastCost * 1.05));
  const { blocked } = await withOwnerPin('PUT', '/items/prices', { token, body: { prices: [{ id: leg.id, price: '1300' }, { id: breast.id, price }] } });
  assert.match(blocked.summary, /^Change prices\. Breast: Rs\. 1,500\.00 to Rs\. [\d,]+\.00 \(below cost\), Leg: Rs\. 1,200\.00 to Rs\. 1,300\.00$/);
});
