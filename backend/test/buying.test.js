import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { prisma } from '../src/config/prisma.js';
import { allocate, orderStatus, purchaseNo } from '../src/logic/buying.js';
import { businessDate } from '../src/logic/dates.js';
import { call, checkStock, login, reset, start, stop, stored, withOwnerPin } from './helpers.js';

let token, asOwner, bread, rice, farm, day;
const today = businessDate();
const SOON = '2099-01-02';
const LATER = '2099-01-09';
before(start);
after(stop);
beforeEach(async () => {
  const { owner, cashier } = await reset();
  const { id } = await prisma.category.create({ data: { name: 'All' } });
  const make = (data) => prisma.item.create({ data: { sell_price: '100', cost_price: '50', category_id: id, ...data } });
  bread = await make({ name: 'Bread', unit: 'EACH', track_expiry: true });
  rice = await make({ name: 'Rice', unit: 'KG' });
  farm = await prisma.supplier.create({ data: { name: 'Farm', credit_days: 30 } });
  token = (await login(cashier, '1111')).body.token;
  asOwner = (await login(owner, '9876')).body.token;
  day = (await call('POST', '/day/open', { token, body: { openingCash: '0' } })).body;
});
const it = (name, fn) =>
  test(name, async () => {
    await fn();
    await checkStock();
  });

const item = (i) => prisma.item.findUnique({ where: { id: i.id } });
const stock = async (i) => (await item(i)).stock_qty.toString();
const dates = async () => Object.fromEntries((await call('GET', '/stock/batches', { token })).body.map((b) => [b.expiryDate, b.qty]));
const breadLine = (qty = '10', over) => ({ itemId: bread.id, qty, cost: '60', expiryDate: SOON, ...over });
const riceLine = (qty = '5', over) => ({ itemId: rice.id, qty, cost: '40.50', expiryDate: null, ...over });
const delivery = (over) => ({ requestId: randomUUID(), supplierId: farm.id, poId: null, invoiceNo: '', receivedDate: today, lines: [breadLine()], ...over });
const receive = (over, as = token) => call('POST', '/deliveries', { token: as, body: delivery(over) });
const listed = async (query = '') => (await call('GET', `/deliveries${query}`, { token })).body;
const cancelDelivery = (d) => call('POST', `/deliveries/${d.id}/cancel`, { token: asOwner, body: { reason: 'Wrong' } });
const payment = (amount, over) => ({
  requestId: randomUUID(), supplierId: farm.id, amount, method: 'BANK', fromDrawer: false, chequeNo: '', chequeDate: null, ...over,
});
const pay = (amount, over) => call('POST', '/supplier-payments', { token: asOwner, body: payment(amount, over) });
const cancelPayment = (p, over) => call('POST', `/supplier-payments/${p.id}/cancel`, { token: asOwner, body: { reason: 'Bounced', ...over } });
const bills = async () => (await call('GET', '/supplier-bills', { token })).body.map((b) => [b.grnNo, b.left, b.status]);
const order = (over) => ({ supplierId: farm.id, expectedDate: null, send: true, lines: [{ itemId: bread.id, qty: '10', cost: '60' }, { itemId: rice.id, qty: '5', cost: '40' }], ...over });
const saveOrder = async (over) => (await call('POST', '/purchase-orders', { token: asOwner, body: order(over) })).body;
const orderNow = async () => (await call('GET', '/purchase-orders', { token })).body[0];
const sell = async (i, qty) => {
  const body = { requestId: randomUUID(), discount: '0', lines: [{ itemId: i.id, qty }], expectedTotal: String(qty * 100), payment: { method: 'CARD', cardType: 'VISA', cardLast4: '1234' } };
  assert.equal((await call('POST', '/bills/pay', { token, body })).status, 200);
};

test('order status and oldest-first payment', () => {
  const lines = [{ item_id: 1, qty: '10' }, { item_id: 2, qty: '5' }];
  const status = (got) => orderStatus(lines, new Map(got));
  assert.deepEqual([status([]), status([[1, '10']]), status([[1, '12'], [2, '5']])], ['SENT', 'PART_RECEIVED', 'RECEIVED']);
  const plain = (amount) => allocate([{ id: 1, left: '100' }, { id: 2, left: '50.50' }], amount).map((p) => [p.id, p.amount.toString()]);
  assert.deepEqual(plain('99.99'), [[1, '99.99']]);
  assert.deepEqual(plain('150.50'), [[1, '100'], [2, '50.5']]);
});

it('a line keeps its batch number, and stock shows it with the expiry date', async () => {
  // Rice does not track expiry: a date may be given, but need not be.
  const lines = [breadLine('10', { batchNo: ' LOT-7 ' }), breadLine('4', { batchNo: 'LOT-8' }), breadLine('3', { batchNo: 'LOT-8', expiryDate: LATER }), riceLine('5', { batchNo: 'R1' }), riceLine('2', { expiryDate: LATER })];
  const { status, body } = await receive({ lines });
  assert.equal(status, 200);
  assert.deepEqual(body.lines.map((l) => [l.batchNo, l.expiryDate]), [['LOT-7', SOON], ['LOT-8', SOON], ['LOT-8', LATER], ['R1', null], ['', LATER]]);
  const left = async () => (await call('GET', '/stock/batches', { token })).body.map((b) => [b.itemId, b.expiryDate, b.qty, b.batchNos]);
  assert.deepEqual(await left(), [[bread.id, SOON, '14', ['LOT-7', 'LOT-8']], [bread.id, LATER, '3', ['LOT-8']], [rice.id, LATER, '2', []]]);
  await sell(bread, '10'); // all of LOT-7
  assert.deepEqual((await left())[0], [bread.id, SOON, '4', ['LOT-8']]);
  assert.equal((await receive({ lines: [breadLine('1', { batchNo: 'x'.repeat(41) })] })).status, 400);
});

test('a purchase number has at least four digits', () => {
  assert.deepEqual([1, 42, 12345].map(purchaseNo), ['Pu 0001', 'Pu 0042', 'Pu 12345']);
});

it('the list can be cut to dates, and past 500 purchases it still has every unpaid one', async () => {
  const OLD = '2020-01-05';
  const unpaid = (await receive({ receivedDate: OLD })).body;
  const cancelled = (await receive({ receivedDate: OLD })).body;
  assert.equal((await cancelDelivery(cancelled)).status, 200);
  const now = (await receive()).body;
  const ids = async (query) => (await listed(query)).map((d) => d.id);
  assert.deepEqual(await ids(), [now.id, unpaid.id, cancelled.id]);
  assert.deepEqual(await ids(`?from=${OLD}&to=${OLD}`), [unpaid.id, cancelled.id]);
  assert.deepEqual([await ids('?from=2020-01-06'), await ids('?to=2020-01-04')], [[now.id], []]);
  assert.equal((await call('GET', '/deliveries?from=x', { token })).status, 400);

  const { id: user_id } = await prisma.user.findFirst();
  const dates = { owed_from: new Date(today), due_date: new Date(today) };
  const row = { supplier_id: farm.id, received_date: new Date(today), day_id: day.id, total: '1', user_id, status: 'CANCELLED' };
  const many = await prisma.grn.createManyAndReturn({ data: Array(500).fill(row), select: { id: true } });
  await prisma.supplierBill.createMany({ data: many.map((g) => ({ grn_id: g.id, supplier_id: farm.id, amount: '1', status: 'CANCELLED', ...dates })) });
  const latest = await ids();
  assert.deepEqual([latest.length, latest.includes(unpaid.id), latest.includes(cancelled.id)], [502, true, false]);
  assert.deepEqual(await ids(`?to=${OLD}`), [unpaid.id, cancelled.id]);
});

it('a purchase shows its order and the payments that still stand', async () => {
  const { id: poId } = await saveOrder();
  await receive({ poId });
  const bounced = (await pay('100')).body;
  assert.equal((await cancelPayment(bounced)).status, 204);
  await pay('200', { method: 'CHEQUE', chequeNo: '77', chequeDate: today });
  const [purchase] = await listed();
  assert.equal(purchase.poId, poId);
  assert.deepEqual(purchase.payments.map((p) => [p.amount, p.method, p.chequeNo]), [['200', 'CHEQUE', '77']]);
});

it('a delivery adds stock with its date, sets the cost, and creates the bill', async () => {
  const { status, body } = await receive({ lines: [breadLine('10'), breadLine('4', { expiryDate: LATER, cost: '62' }), riceLine('2.5')] });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.total, '949.25'); // 600 + 248 + 101.25
  assert.deepEqual([await stock(bread), await stock(rice), await dates()], ['14', '2.5', { [SOON]: '10', [LATER]: '4' }]);
  assert.deepEqual([(await item(bread)).cost_price.toString(), (await item(rice)).cost_price.toString()], ['62', '40.5']);
  assert.equal((new Date(body.dueDate) - new Date(today)) / 86_400_000, 30);
  assert.deepEqual((await bills()).map((b) => b.slice(1)), [['949.25', 'UNPAID']]);
  const [move] = (await call('GET', `/stock/movements?itemId=${rice.id}`, { token })).body;
  assert.deepEqual([move.type, move.grnNo], ['GRN', body.grnNo]);
});

it('a purchase paid later can have its own number of days to pay', async () => {
  const daysOf = (body) => (new Date(body.dueDate) - new Date(today)) / 86_400_000;
  for (const creditDays of [0, 7, 365]) {
    const { status, body } = await receive({ creditDays });
    assert.deepEqual([status, daysOf(body)], [200, creditDays], JSON.stringify(body));
  }
  for (const creditDays of [-1, 366, 1.5, '7']) assert.equal((await receive({ creditDays })).body.code, 'INVALID');
  // Sent again with other days after a lost answer: the first ones were saved, so say it.
  const body = delivery({ creditDays: 10 });
  const send = (over) => call('POST', '/deliveries', { token, body: { ...body, ...over } });
  assert.equal(daysOf((await send()).body), 10);
  assert.equal((await send()).status, 200);
  assert.equal((await send({ creditDays: 20 })).body.code, 'ALREADY_SAVED');
});

it('the same delivery sent twice at once is saved once', async () => {
  const body = delivery();
  const [a, b] = await Promise.all([1, 2].map(() => call('POST', '/deliveries', { token, body })));
  assert.deepEqual([a.status, b.status, a.body.id], [200, 200, b.body.id]);
  const edited = { ...body, lines: [breadLine('11')] };
  assert.equal((await call('POST', '/deliveries', { token, body: edited })).body.code, 'ALREADY_SAVED');
  assert.equal(await stock(bread), '10');
});

it('deliveries that do not make sense are refused, and nothing is saved', async () => {
  const tomorrow = businessDate(new Date(Date.now() + 86_400_000));
  const cases = [
    [{ lines: [breadLine('1', { expiryDate: null })] }, 'NO_EXPIRY'],
    [{ lines: [breadLine('1', { expiryDate: '2020-01-01' })] }, 'EXPIRED'],
    [{ lines: [breadLine('1.5')] }, 'WHOLE_UNITS'],
    [{ lines: [breadLine('1', { cost: '0' })] }, 'INVALID'],
    [{ lines: [breadLine('0')] }, 'INVALID'],
    [{ lines: [] }, 'INVALID'],
    [{ receivedDate: tomorrow }, 'FUTURE'],
    [{ supplierId: 999999 }, 'NO_SUPPLIER'],
  ];
  for (const [over, code] of cases) assert.equal((await receive(over)).body.code, code);
  assert.deepEqual([await prisma.grn.count(), await stock(bread)], [0, '0']);
  assert.equal((await receive({ invoiceNo: 'A-1' })).status, 200);
  assert.equal((await receive({ invoiceNo: 'a-1' })).body.code, 'INVOICE_USED');
});

it('an order follows its deliveries, also when one is cancelled', async () => {
  const po = await saveOrder();
  assert.deepEqual([po.status, po.canChange], ['SENT', true]);
  const first = (await receive({ poId: po.id, lines: [breadLine('4')] })).body;
  let now = await orderNow();
  assert.deepEqual([now.status, now.canChange, now.lines.map((l) => l.received)], ['PART_RECEIVED', false, ['4', '0']]);
  await receive({ poId: po.id, lines: [breadLine('6'), riceLine('5')] });
  assert.equal((await orderNow()).status, 'RECEIVED');
  assert.equal((await receive({ poId: po.id })).body.code, 'RECEIVED');
  await cancelDelivery(first);
  now = await orderNow();
  assert.deepEqual([now.status, now.lines[0].received], ['PART_RECEIVED', '6']);
  assert.equal((await call('DELETE', `/purchase-orders/${po.id}`, { token: asOwner })).body.code, 'HAS_DELIVERY');
});

it('orders: draft, edit, delete, owner PIN for cashiers, and the right supplier', async () => {
  const res = await withOwnerPin('POST', '/purchase-orders', { token, body: order({ send: false }) });
  assert.deepEqual([res.blocked.actions, res.status, res.body.status], [['stock.po'], 201, 'DRAFT']);
  const { id } = res.body;
  const edited = await call('PUT', `/purchase-orders/${id}`, { token: asOwner, body: order({ lines: [{ itemId: rice.id, qty: '3', cost: '40' }] }) });
  assert.deepEqual([edited.body.status, edited.body.lines.length], ['SENT', 1]);
  const other = await prisma.supplier.create({ data: { name: 'Other' } });
  assert.equal((await receive({ poId: id, supplierId: other.id })).body.code, 'OTHER_SUPPLIER');
  const twice = [{ itemId: rice.id, qty: '3', cost: '40' }, { itemId: rice.id, qty: '1', cost: '40' }];
  assert.equal((await call('POST', '/purchase-orders', { token: asOwner, body: order({ lines: twice }) })).body.code, 'INVALID');
  assert.equal((await call('DELETE', `/purchase-orders/${id}`, { token: asOwner })).status, 204);
  assert.match((await call('GET', '/activity', { token: asOwner })).body.entries[0].summary, /Deleted Order \d+ to Farm/);
});

it('cancelling a delivery: stock, date, cost and bill go back, once, with the owner PIN', async () => {
  await receive({ lines: [breadLine('5', { cost: '55', expiryDate: LATER })] });
  const { body } = await receive();
  await sell(bread, '3'); // from the second delivery, which expires first
  const res = await withOwnerPin('POST', `/deliveries/${body.id}/cancel`, { token, body: { reason: 'Wrong supplier' } });
  assert.deepEqual([res.blocked.actions, res.status, res.body.countAgain], [['stock.grn_cancel'], 200, []]);
  assert.deepEqual([await stock(bread), await dates()], ['2', { [LATER]: '2' }]);
  assert.equal((await item(bread)).cost_price.toString(), '55');
  assert.deepEqual((await bills()).map((b) => b[1]), ['275']);
  assert.equal((await cancelDelivery(body)).body.code, 'NOT_ACTIVE');
  assert.equal((await receive({ invoiceNo: '' })).status, 200);
});

it('a delivery into stock below zero, then cancelled: back to where it was', async () => {
  await sell(bread, '3');
  const { body } = await receive();
  assert.deepEqual([await stock(bread), await dates()], ['7', { [SOON]: '7' }]);
  await cancelDelivery(body);
  assert.deepEqual([await stock(bread), await dates()], ['-3', {}]);
});

it('cancelling after a count asks for a new count', async () => {
  const { body } = await receive({ lines: [breadLine(), riceLine()] });
  await call('POST', '/stock/count', { token: asOwner, body: { reason: 'Count', items: [{ itemId: rice.id, stockQty: '5', counted: '4' }] } });
  assert.deepEqual((await cancelDelivery(body)).body.countAgain, ['Rice']);
  assert.equal(await stock(rice), '-1');
});

it('payments clear the oldest bill first, and cancelling opens them again', async () => {
  const older = (await receive({ receivedDate: '2026-01-05', lines: [breadLine('10')] })).body; // 600
  const newer = (await receive({ lines: [riceLine('10')] })).body; // 405
  assert.equal((await pay('1005.01')).body.code, 'TOO_MUCH');
  const paid = (await pay('700', { method: 'CHEQUE', chequeNo: '0045', chequeDate: today })).body;
  assert.deepEqual(paid.paidFor, [{ grnNo: older.grnNo, amount: '600' }, { grnNo: newer.grnNo, amount: '100' }]);
  assert.deepEqual(await bills(), [[newer.grnNo, '305', 'PARTIAL']]);
  assert.equal((await cancelDelivery(newer)).body.code, 'HAS_PAYMENTS');
  await pay('5');
  assert.equal((await cancelPayment(paid)).status, 204);
  assert.deepEqual(await bills(), [[older.grnNo, '600', 'UNPAID'], [newer.grnNo, '400', 'PARTIAL']]);
  assert.equal((await cancelPayment(paid)).body.code, 'NOT_ACTIVE');
});

it('a payment: owner PIN, sent twice saved once, two at once cannot overpay, cheque needs its number', async () => {
  await receive(); // 600
  const body = payment('500', { method: 'CASH', fromDrawer: true });
  const res = await withOwnerPin('POST', '/supplier-payments', { token, body });
  assert.deepEqual([res.blocked.actions, res.status], [['money.supplier_payment'], 200]);
  assert.match(res.blocked.summary, /Pay Farm Rs\. 500\.00 in cash/);
  assert.equal((await call('POST', '/supplier-payments', { token: asOwner, body })).body.id, res.body.id);
  assert.equal((await call('POST', '/supplier-payments', { token: asOwner, body: { ...body, amount: '50' } })).body.code, 'ALREADY_SAVED');
  assert.equal((await pay('10', { method: 'CHEQUE' })).body.code, 'INVALID');
  assert.equal((await pay('10', { fromDrawer: true })).body.code, 'INVALID');
  const results = await Promise.all([pay('100'), pay('100')]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.deepEqual(await bills(), []);
});

it("cancelling an earlier day's cash payment asks if the cash is going back in the drawer", async () => {
  await receive();
  const first = (await pay('100', { method: 'CASH', fromDrawer: true })).body;
  const second = (await pay('100', { method: 'CASH', fromDrawer: true })).body;
  const sameDay = (await pay('100', { method: 'CASH', fromDrawer: true })).body;
  assert.equal((await cancelPayment(sameDay)).status, 204);
  await prisma.day.update({ where: { id: day.id }, data: { status: 'CLOSED' } });
  const next = (await call('POST', '/day/open', { token, body: { openingCash: '0' } })).body;
  assert.equal((await cancelPayment(first)).body.code, 'ASK_CASH');
  assert.equal((await cancelPayment(first, { cashMoved: false })).status, 204);
  assert.equal((await cancelPayment(second, { cashMoved: true })).status, 204);
  const moves = await prisma.cashMove.findMany();
  assert.deepEqual(moves.map((m) => [m.day_id, m.direction, m.reason, m.amount.toString()]), [[next.id, 'IN', 'PAYMENT_CANCELLED', '100']]);
});

it('people who neither receive, order, pay nor see reports cannot see costs', async () => {
  await prisma.user.updateMany({ where: { role: 'CASHIER' }, data: { permissions: ['billing.sell'] } });
  for (const path of ['/purchase-orders', '/deliveries', '/supplier-bills', '/supplier-payments']) {
    assert.equal((await call('GET', path, { token })).body.code, 'NOT_ALLOWED', path);
  }
});

it('cartons: the supplier is owed the exact carton price, and the unit cost is rounded', async () => {
  const line = { itemId: rice.id, qty: '48', cost: '166.67', total: '8000', expiryDate: null }; // 2 cartons of 24 at 4,000
  const { status, body } = await receive({ lines: [line] });
  assert.equal(status, 200);
  assert.deepEqual([body.total, body.lines[0].total, body.lines[0].cost], ['8000', '8000', '166.67']);
  assert.deepEqual(await bills(), [[body.grnNo, '8000', 'UNPAID']]);
  assert.equal(await stock(rice), '48');
  assert.equal((await receive({ lines: [{ ...line, total: '7000' }] })).body.code, 'BAD_TOTAL');
});

it('paid now: the delivery itself is paid, cash comes from the drawer, and a retry pays once', async () => {
  await receive({}, asOwner);
  const body = delivery({ payNow: 'CASH' });
  const send = (over) => call('POST', '/deliveries', { token: asOwner, body: { ...body, ...over } });
  const saved = await send();
  assert.deepEqual([saved.status, saved.body.billStatus, saved.body.paid], [200, 'PAID', '600']);
  assert.equal((await send()).body.id, saved.body.id);
  assert.equal((await send({ payNow: null })).body.code, 'ALREADY_SAVED');
  assert.equal((await send({ payNow: 'BANK' })).body.code, 'ALREADY_SAVED');
  assert.deepEqual((await bills()).map((b) => b.slice(1)), [['600', 'UNPAID']]); // the older one is still owed
  const payments = (await call('GET', '/supplier-payments', { token: asOwner })).body;
  assert.deepEqual(payments.map((p) => [p.amount, p.method, p.fromDrawer]), [['600', 'CASH', true]]);
  assert.equal((await cancelDelivery(saved.body)).body.code, 'HAS_PAYMENTS');
  assert.equal((await cancelPayment(payments[0])).status, 204);
  assert.equal((await cancelDelivery(saved.body)).status, 200);
});

it('one owner PIN covers paying now and a new selling price; without it nothing is saved', async () => {
  const body = delivery({ payNow: 'BANK', lines: [breadLine('4', { sellPrice: '110' }), breadLine('4', { sellPrice: '110', expiryDate: LATER })] });
  const res = await withOwnerPin('POST', '/deliveries', { token, body });
  assert.deepEqual(res.blocked.actions.sort(), ['master.items', 'money.supplier_payment']);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal((await item(bread)).sell_price.toString(), '110');
  assert.equal(await prisma.priceChange.count({ where: { item_id: bread.id } }), 1);
  assert.equal((await receive({ lines: [breadLine('1', { sellPrice: '110' })] })).status, 200); // the same price asks nothing
  await prisma.item.update({ where: { id: bread.id }, data: { printed_price: '120' } });
  assert.equal((await receive({ lines: [breadLine('1', { sellPrice: '130' })] }, asOwner)).body.code, 'ABOVE_PRINTED');
  assert.equal(await stock(bread), '9');
});

it('a bill photo is kept with its delivery, and only for those who see costs', async () => {
  const { id } = (await receive()).body;
  const put = (bytes, as = token) =>
    call('PUT', `/deliveries/${id}/photo`, { token: as, raw: Buffer.from(bytes), headers: { 'Content-Type': 'image/jpeg' } });
  assert.equal((await call('GET', `/deliveries/${id}/photo`, { token })).status, 404);
  assert.equal((await put([1, 2, 3, 4])).body.code, 'BAD_PHOTO');
  const hasPhoto = async () => (await listed())[0].hasPhoto;
  assert.equal(await hasPhoto(), false);
  await prisma.user.updateMany({ where: { role: 'CASHIER' }, data: { permissions: ['reports.view'] } });
  assert.equal((await put([0xff, 0xd8, 0xff, 1])).status, 204); // their own delivery
  assert.equal((await put([0xff, 0xd8, 0xff, 2])).body.code, 'NEEDS_OWNER_PIN'); // changing it
  assert.deepEqual([...stored.values()], [Buffer.from([0xff, 0xd8, 0xff, 1])]);
  assert.equal((await put([0xff, 0xd8, 0xff, 2], asOwner)).status, 204);
  assert.deepEqual([...stored.values()], [Buffer.from([0xff, 0xd8, 0xff, 2])]); // the first one is gone from R2
  assert.equal(await hasPhoto(), true);
  assert.equal((await call('GET', `/deliveries/${id}/photo`, { token })).status, 200);
  assert.equal((await call('GET', `/deliveries/${id}/photo`)).status, 401);
  await prisma.user.updateMany({ where: { role: 'CASHIER' }, data: { permissions: ['billing.sell'] } });
  assert.equal((await call('GET', `/deliveries/${id}/photo`, { token })).body.code, 'NOT_ALLOWED');
});

it('a bill photo can be deleted by those who may enter purchases, or with the owner PIN', async () => {
  const { id, grnNo } = (await receive()).body;
  const photo = `/deliveries/${id}/photo`;
  const add = async () => {
    const res = await call('PUT', photo, { token: asOwner, raw: Buffer.from([0xff, 0xd8, 0xff, 1]), headers: { 'Content-Type': 'image/jpeg' } });
    assert.equal(res.status, 204);
  };
  await add();
  assert.equal(stored.size, 1);
  assert.equal((await call('DELETE', photo, { token })).status, 204);
  assert.equal(stored.size, 0); // deleted from R2 too
  assert.equal((await call('GET', photo, { token })).status, 404);
  const [purchase] = await listed();
  assert.deepEqual([purchase.id, purchase.status, purchase.hasPhoto], [id, 'ACTIVE', false]); // only the photo is gone
  assert.equal((await call('DELETE', photo, { token })).body.message, 'There is no bill photo for this purchase.');

  await add();
  await prisma.user.updateMany({ where: { role: 'CASHIER' }, data: { permissions: ['reports.view'] } });
  const res = await withOwnerPin('DELETE', photo, { token });
  assert.deepEqual([res.blocked?.actions, res.status], [['stock.grn'], 204]);
  const deleted = (await call('GET', '/activity?area=buying', { token: asOwner })).body.entries.filter((e) => e.summary === `Deleted the bill photo of ${purchaseNo(grnNo)}`);
  assert.deepEqual(deleted.map((e) => [e.user, e.allowedBy]), [['Cashier', 'Owner'], ['Cashier', null]]);

  await add();
  await prisma.user.updateMany({ where: { role: 'CASHIER' }, data: { permissions: ['billing.sell'] } });
  assert.equal((await call('DELETE', photo, { token })).body.code, 'NOT_ALLOWED');
  assert.equal((await call('GET', photo, { token: asOwner })).status, 200);
});
