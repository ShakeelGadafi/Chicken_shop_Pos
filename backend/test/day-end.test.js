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
import { businessDate } from '../src/logic/dates.js';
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
const stockUp = async (kg = '10') =>
  ok(await call('POST', '/stock/count', { token: asOwner, body: { reason: 'Opening stock', items: [{ itemId: whole.id, stockQty: String((await item(whole)).stock_qty), counted: kg }] } }));
const sell = async (i, qty, price, payment, customerId) =>
  ok(
    await call('POST', '/bills/pay', {
      token: asOwner,
      body: {
        requestId: randomUUID(), customerId, discount: '0', lines: [{ itemId: i.id, qty }],
        expectedTotal: String(Math.round(Number(qty) * price)), payment: payment ?? { method: 'CARD', cardType: 'VISA', cardLast4: '1234' },
      },
    }),
  );
const CASH = { method: 'CASH', cashReceived: '99999' };
const sheets = async () => ok(await call('GET', '/reconcile', { token }));
const sheet = async (i = whole) => (await sheets()).find((s) => s.item.id === i.id);
const weigh = async (weighed, { reason = '', as = token, of = whole } = {}) =>
  call('POST', '/reconcile', { token: as, body: { itemId: of.id, stockQty: (await sheet(of)).stockQty, weighed, reason } });
const count = async (denominations, as = token) => call('POST', '/day/count', { token: as, body: { denominations } });
const close = (over, as = asOwner) => call('POST', '/day/close', { token: as, body: { dayId, cashLeft: '500', reason: '', ...over } });
const moveCash = (over) => call('POST', '/cash-moves', { token, body: { requestId: randomUUID(), direction: 'OUT', reason: 'ICE', amount: '200', note: '', ...over } });

/** 1.6 kg sold whole, 1.0 breast and 0.5 leg, out of 10 kg. */
const exampleDay = async () => {
  await stockUp();
  await sell(whole, '1.6', 1000);
  await sell(breast, '1', 1500);
  await sell(leg, '0.5', 1200);
};

test('the sums: loss and percentage', () => {
  const sums = (system, weighed, sold) => Object.values(reconcile({ system, weighed, sold })).map(String);
  assert.deepEqual(sums('10', '4', '90'), ['6', '96', '6.25']); // 100 kg bought, 90 sold, 4 on the scale
  assert.deepEqual(sums('5', '5', '0'), ['0', '0', 'null']);
  assert.deepEqual(sums('5', '6', '3'), ['-1', '2', 'null']);
  assert.equal(countedTotal({ 5000: 2, 100: 7, 1: 3 }).toString(), '10703');
});

it('a part comes off the main chicken when it is sold, at its cost, and goes back when the bill is cancelled', async () => {
  await exampleDay();
  assert.deepEqual(await stocks(), [6.9, 0, 0, 0]);
  const lines = await prisma.billLine.findMany({ orderBy: { id: 'asc' } });
  assert.deepEqual(lines.map((l) => [l.name, Number(l.cost_at_sale)]), [['Whole', 900], ['Breast', 900], ['Leg', 900]]);
  const shown = ok(await call('GET', '/items', { token: asOwner })).find((i) => i.id === leg.id);
  assert.deepEqual([shown.stockQty, shown.costPrice], ['6.9', '900']);
  const bill = await prisma.bill.findFirst({ orderBy: { id: 'desc' } });
  ok(await call('POST', `/bills/${bill.id}/cancel`, { token: asOwner, body: { reason: 'Mistake' } }));
  assert.deepEqual(await stocks(), [7.4, 0, 0, 0]);
  const [back] = ok(await call('GET', `/stock/movements?itemId=${whole.id}`, { token: asOwner }));
  assert.deepEqual([back.type, back.note, back.qty], ['CANCEL', 'Leg', '0.5']);
});

it('one weight: what is missing is wastage, and stock equals the scale', async () => {
  await exampleDay();
  const done = ok(await weigh('6.5'));
  assert.deepEqual([done.sold, done.used, done.loss, done.lossPct], ['3.1', '3.5', '0.4', '11.43']);
  assert.deepEqual(await stocks(), [6.5, 0, 0, 0]);
  const [loss] = (await call('GET', '/stock/wastage', { token: asOwner })).body;
  assert.deepEqual([loss.qty, loss.reason], ['-0.4', 'Missing when weighed']);
  const home = async (as) => ok(await call('GET', '/home', { token: as })).wastage;
  assert.deepEqual(await home(asOwner), { date: businessDate(), value: '360', chickens: [{ name: 'Whole', loss: '0.4' }] });
  assert.equal(await home(token), undefined); // staff do not see what it cost
  assert.equal(Number((await prisma.reconcile.findFirst()).loss_value), 360);
});

it('weighing again starts from the same place and replaces the first one', async () => {
  await exampleDay();
  const first = await sheet();
  ok(await weigh('6.5'));
  const again = await sheet();
  assert.deepEqual([again.stockQty, again.sold, again.done.loss], [first.stockQty, first.sold, '0.4']);

  // Sold after weighing: the second weighing sees it.
  await sell(wings, '0.5', 1000);
  const done = ok(await weigh('6.1'));
  assert.deepEqual([done.sold, done.loss], ['3.6', '0.3']);
  assert.deepEqual(await stocks(), [6.1, 0, 0, 0]);
  const rows = await prisma.reconcile.findMany({ orderBy: { id: 'asc' } });
  assert.deepEqual(rows.map((r) => r.replaced_at === null), [false, true]);
  const wastage = (await call('GET', '/stock/wastage', { token: asOwner })).body;
  assert.deepEqual(wastage.map((w) => w.qty), ['-0.3']);
});

it('chicken with skin is weighed on its own, and only while there is some', async () => {
  const skin = await prisma.item.create({ data: { name: 'With skin', unit: 'KG', sell_price: '1300', cost_price: '800', category_id: whole.category_id } });
  const fill = async (counted) =>
    ok(await call('POST', '/stock/count', { token: asOwner, body: { reason: 'Bought', items: [{ itemId: skin.id, stockQty: String((await item(skin)).stock_qty), counted }] } }));
  const nextDay = async (over) => {
    ok(await count({ 1000: 1 }));
    const res = await close({ reason: 'x', ...over });
    if (res.status < 300) dayId = ok(await call('POST', '/day/open', { token, body: { openingCash: '1000' } })).id;
    return res;
  };
  const wrong = (i) => call('POST', '/reconcile', { token: asOwner, body: { itemId: i.id, stockQty: '0', weighed: '1', reason: 'x' } });
  await exampleDay();
  assert.deepEqual((await sheets()).map((s) => s.item.name), ['Whole']); // none in the shop
  assert.deepEqual([(await wrong(leg)).body.code, (await wrong(soap)).body.code], ['NOT_WEIGHED_HERE', 'NOT_WEIGHED_HERE']);

  await fill('20');
  await sell(skin, '4', 1300);
  assert.deepEqual([(await sheet(skin)).sold, (await sheet()).sold], ['4', '3.1']);
  ok(await weigh('6.5'));
  assert.match((await nextDay()).body.message, /With skin/);
  const done = ok(await weigh('15.5', { of: skin }));
  assert.deepEqual([done.sold, done.loss, done.lossPct], ['4', '0.5', '11.11']);
  assert.deepEqual([Number((await item(skin)).stock_qty), (await stocks())[0]], [15.5, 6.5]);
  // Again: only its own weight is replaced.
  assert.equal(ok(await weigh('15.6', { of: skin })).loss, '0.4');
  assert.deepEqual((await call('GET', '/day/end', { token })).body.chickens.map((c) => [c.name, c.done.loss]), [['Whole', '0.4'], ['With skin', '0.4']]);
  assert.deepEqual(ok(await call('GET', '/home', { token: asOwner })).wastage, { date: businessDate(), value: '680', chickens: [{ name: 'Whole', loss: '0.4' }, { name: 'With skin', loss: '0.4' }] });
  const report = ok(await nextDay());
  assert.deepEqual(report.chickens.map((c) => [c.name, c.sold, c.weighed]), [['Whole', '3.1', '6.5'], ['With skin', '4', '15.6']]);

  // Left for the morning: each one goes to the day before, and neither can wait twice.
  const evening = dayId;
  ok(await nextDay({ weighLater: true }));
  assert.ok((await sheet(skin)).forDate);
  ok(await weigh('6.5'));
  assert.match((await nextDay({ weighLater: true })).body.message, /^Weigh this first: With skin\.$/);
  ok(await weigh('0', { of: skin, as: asOwner }));
  assert.equal(await prisma.reconcile.count({ where: { day_id: evening, replaced_at: null } }), 2);
  ok(await nextDay({ weighLater: true }));

  // Sold out that evening and bought in the morning: there was nothing to weigh, so nothing is late.
  assert.deepEqual((await sheets()).map((s) => s.item.name), ['Whole']);
  await fill('5');
  assert.equal((await sheet(skin)).forDate, null);
});

it('a high loss needs the owner PIN', async () => {
  await exampleDay();
  const done = await withOwnerPin('POST', '/reconcile', { token, body: { itemId: whole.id, stockQty: '6.9', weighed: '6', reason: '' } });
  assert.deepEqual(done.blocked.actions, ['stock.reconcile']);
  assert.equal(done.body.lossPct, '22.5');
  assert.ok((await prisma.reconcile.findFirst()).override_by);
});

it('more chicken than the system has needs a reason, then the owner PIN', async () => {
  await stockUp();
  assert.equal((await weigh('11')).body.code, 'CHECK_WEIGHTS');
  assert.deepEqual(await stocks(), [10, 0, 0, 0]);
  const done = await withOwnerPin('POST', '/reconcile', { token, body: { itemId: whole.id, stockQty: '10', weighed: '11', reason: 'Delivery not entered' } });
  assert.ok(done.blocked);
  assert.equal(ok(done).loss, '-1');
  assert.deepEqual(await stocks(), [11, 0, 0, 0]);
  assert.equal(await prisma.stockMovement.count({ where: { type: 'WASTAGE' } }), 0);
});

it('the weight is checked against the stock the screen showed', async () => {
  await stockUp();
  const { stockQty } = await sheet();
  await sell(leg, '1', 1200);
  const changed = await call('POST', '/reconcile', { token, body: { itemId: whole.id, stockQty, weighed: '9', reason: '' } });
  assert.equal(changed.body.code, 'STOCK_CHANGED');
  assert.equal(await prisma.reconcile.count(), 0);
});

it('weighing can wait for the next morning, but not two days in a row', async () => {
  const nextDay = async (over) => {
    ok(await count({ 1000: 1 }));
    const res = await close({ reason: 'x', ...over });
    if (res.status < 300) dayId = ok(await call('POST', '/day/open', { token, body: { openingCash: '1000' } })).id;
    return res;
  };
  const bell = async () => (await call('GET', '/notifications', { token })).body.some((n) => n.id === 'weigh');
  await exampleDay();
  const first = dayId;
  assert.equal((await nextDay()).body.code, 'NOT_WEIGHED');
  assert.equal(await bell(), false);
  ok(await nextDay({ weighLater: true }));
  assert.equal(await bell(), true);
  assert.ok((await sheet()).forDate);
  const done = ok(await weigh('6.5'));
  assert.deepEqual([done.sold, done.loss], ['3.1', '0.4']);
  assert.equal((await prisma.reconcile.findFirst()).day_id, first);
  assert.equal(await bell(), false);

  // The evening weight is today's own, and counts only what was sold since the morning.
  await sell(leg, '1', 1200);
  assert.equal((await sheet()).forDate, null);
  assert.deepEqual([ok(await weigh('5.4')).sold, (await prisma.reconcile.count({ where: { day_id: dayId } }))], ['1', 1]);
  ok(await nextDay());
  ok(await nextDay({ weighLater: true }));
  await sell(leg, '1', 1200); // sold before weighing, so this weight is for both days
  assert.equal((await nextDay({ weighLater: true })).body.code, 'NOT_WEIGHED');
  ok(await weigh('4.3'));
  ok(await nextDay());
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
  const receipt = ok(
    await call('POST', '/supplier-payments', {
      token: asOwner,
      body: { requestId: randomUUID(), supplierId: farm.id, amount: '250', method: 'CASH', fromDrawer: true, chequeNo: '', chequeDate: null },
    }),
  );
  return receipt.payments[0];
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

it('the drawer never goes below zero: the owner puts in what is missing, saved together with the payment', async () => {
  const state = async () => ok(await call('GET', '/day/end', { token }));
  const moves = async () => (await prisma.cashMove.findMany({ orderBy: { id: 'asc' } })).map((m) => [m.direction, m.reason, Number(m.amount)]);
  const own = (cash, as) => ({ token: as, headers: { 'X-Owner-Cash': cash } });
  ok(await call('POST', '/opening-balances', { token: asOwner, body: { type: 'supplier', partyId: farm.id, amount: '9000', owedFrom: '2026-01-10', note: '' } }));
  const body = { requestId: randomUUID(), supplierId: farm.id, amount: '1500', method: 'CASH', fromDrawer: true, chequeNo: '', chequeDate: null };
  const pay = (over, options = { token: asOwner }) => call('POST', '/supplier-payments', { ...options, body: { ...body, ...over } });

  // 1000 in the drawer
  const refused = await pay();
  assert.deepEqual([refused.status, refused.body.code, refused.body.inDrawer, refused.body.short], [409, 'NEEDS_OWNER_CASH', '1000', '500']);
  assert.equal((await pay({}, own('499.99', asOwner))).body.short, '500'); // not enough
  assert.equal((await pay({}, own('-5', asOwner))).body.code, 'INVALID');
  assert.deepEqual([await prisma.supplierPayment.count(), await moves()], [0, []]);
  assert.equal(await prisma.activityLog.count({ where: { action: 'cash_not_enough' } }), 2);

  // A cashier needs the owner PIN for both, asked once. Sent twice, saved once.
  const paid = await withOwnerPin('POST', '/supplier-payments', { ...own('500', token), body });
  assert.match(paid.blocked.summary, /Pay Farm.*The owner put Rs\. 500\.00 in the drawer/);
  assert.equal(paid.status, 200);
  ok(await pay({}, own('500', asOwner)));
  assert.deepEqual([await prisma.supplierPayment.count(), await moves()], [1, [['IN', 'OWNER', 500]]]);

  // The drawer is empty now. Everything that takes cash out is stopped; what does not is not.
  const parts = { requestId: randomUUID(), supplierId: farm.id, cash: '10', fromDrawer: true, bank: '10', cheque: null, chequeIds: [] };
  assert.equal((await call('POST', '/supplier-payments/parts', { token: asOwner, body: parts })).body.code, 'NEEDS_OWNER_CASH');
  ok(await call('POST', '/supplier-payments/parts', { token: asOwner, body: { ...parts, fromDrawer: false } }));
  assert.equal((await moveCash()).body.code, 'NEEDS_OWNER_CASH');
  ok(await pay({ requestId: randomUUID(), amount: '10', method: 'BANK', fromDrawer: false }));
  const delivery = { requestId: randomUUID(), supplierId: farm.id, poId: null, invoiceNo: '', receivedDate: businessDate(), payNow: 'CASH', lines: [{ itemId: soap.id, qty: '1', cost: '50', expiryDate: null }] };
  assert.equal((await call('POST', '/deliveries', { token: asOwner, body: delivery })).body.code, 'NEEDS_OWNER_CASH');
  ok(await call('POST', '/deliveries', { ...own('50', asOwner), body: delivery }));

  const sold = await sell(soap, '1', 100, CASH);
  ok(await moveCash({ amount: '100' }));
  const cancelBill = (options) => call('POST', `/bills/${sold.id}/cancel`, { ...options, body: { reason: 'Mistake' } });
  assert.equal((await cancelBill({ token: asOwner })).body.short, '100');
  ok(await cancelBill(own('100', asOwner)));
  await sell(soap, '1', 100, { method: 'CREDIT', paidNow: '0' }, hotel.id);
  const received = ok(await customerPayment('100'));
  ok(await moveCash({ amount: '100' }));
  assert.equal((await call('POST', `/customer-payments/${received.id}/cancel`, { token: asOwner, body: { reason: 'Mistake' } })).body.code, 'NEEDS_OWNER_CASH');

  // Only the owner can say that the owner gave cash. It is apart from other cash in.
  assert.equal((await moveCash({ direction: 'IN', reason: 'OWNER' })).body.code, 'NEEDS_OWNER_PIN');
  ok(await count({ 100: 0 }));
  const { count: saved, short } = await state();
  assert.deepEqual([saved.expected, saved.difference, short], ['0', '0', null]);
});

it('a day that is already below zero is put right before it is closed', async () => {
  await noChicken();
  await prisma.cashMove.create({ data: { day_id: dayId, direction: 'OUT', reason: 'OTHER', amount: '1200', user_id: (await prisma.user.findFirst()).id } });
  ok(await count({ 100: 3 }));
  assert.equal((await call('GET', '/day/end', { token })).body.short, '200');
  assert.equal((await close({ cashLeft: '0', reason: 'x' })).body.code, 'CASH_BELOW_ZERO');
  ok(await call('POST', '/cash-moves', { token: asOwner, body: { requestId: randomUUID(), direction: 'IN', reason: 'OWNER', amount: '500', note: '' } }));
  assert.equal((await close({ cashLeft: '0' })).body.code, 'COUNT_AGAIN');
  ok(await count({ 100: 3 }));
  const report = ok(await close({ cashLeft: '0' }));
  assert.deepEqual([report.drawer.ownerIn, report.drawer.cashIn, report.drawer.expected, report.difference], ['500', '0', '300', '0']);
});

it('the cash can be typed as one total', async () => {
  const { count: saved } = ok(await call('POST', '/day/count', { token, body: { total: '2700.50' } }));
  assert.deepEqual([saved.counted, saved.difference, saved.denominations], ['2700.5', '1700.5', {}]);
  assert.equal((await call('POST', '/day/count', { token, body: {} })).body.code, 'INVALID');
});

it('closing needs the chicken, no held bills and an up to date count', async () => {
  const codes = async (over) => (await close(over)).body.code;
  assert.equal(await codes(), 'NOT_WEIGHED');
  ok(await weigh('0'));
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
  await sell(soap, '3', 100, { method: 'CHEQUE', chequeNo: '77', chequeBank: 'BOC', chequeDate: '2027-01-15' }, hotel.id); // paid, but not in the drawer
  const paid = ok(await customerPayment('400'));
  ok(await count({ 1000: 1, 100: 4 }));
  const report = ok(await close());
  assert.deepEqual([report.bills, report.sales.cheque, report.sales.credit, report.creditGiven, report.customerPayments, report.drawer.expected], [2, '300', '1000', '1000', '400', '1400']);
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

it('a part costs what the main chicken costs, and the owner is told when a price is below it', async () => {
  const { blocked } = await withOwnerPin('PUT', '/items/prices', { token, body: { prices: [{ id: leg.id, price: '1300' }, { id: breast.id, price: '850' }] } });
  assert.match(blocked.summary, /^Change prices\. Breast: Rs\. 1,500\.00 to Rs\. 850\.00 \(below cost\), Leg: Rs\. 1,200\.00 to Rs\. 1,300\.00$/);
});
