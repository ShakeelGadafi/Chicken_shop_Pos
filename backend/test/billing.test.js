import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { prisma } from '../src/config/prisma.js';
import { billTotals, lineTotal, rs } from '../src/logic/billing.js';
import { call, login, reset, start, stop, withOwnerPin } from './helpers.js';

let owner, cashier, token, asOwner, breast, eggs, day;
before(start);
after(stop);
beforeEach(async () => {
  ({ owner, cashier } = await reset());
  const { id } = await prisma.category.create({ data: { name: 'All' } });
  const make = (name, unit, sell_price, stock_qty) =>
    prisma.item.create({ data: { name, unit, sell_price, stock_qty, cost_price: 10, category_id: id } });
  breast = await make('Breast', 'KG', '1890', '1');
  eggs = await make('Eggs', 'EACH', '48', '100');
  token = (await login(cashier, '1111')).body.token;
  asOwner = (await login(owner, '9876')).body.token;
  day = (await call('POST', '/day/open', { token, body: { openingCash: '5000' } })).body;
});

const sale = (over = {}) => ({
  requestId: randomUUID(),
  discount: '0',
  lines: [{ itemId: breast.id, qty: '0.741' }, { itemId: eggs.id, qty: '10' }],
  expectedTotal: '1880', // 0.741 x 1890 = 1400.49, + 480 = 1880.49
  payment: { method: 'CASH', cashReceived: '2000' },
  ...over,
});
const pay = (body, as = token) => call('POST', '/bills/pay', { token: as, body });
const stock = async (item) => (await prisma.item.findUnique({ where: { id: item.id } })).stock_qty.toString();
const ledger = async (item) =>
  (await prisma.stockMovement.aggregate({ where: { item_id: item.id }, _sum: { qty: true } }))._sum.qty.toString();
const addCustomer = (over) =>
  prisma.customer.create({ data: { name: 'Sunil', credit_limit: '2000', credit_days: 30, ...over } });
const credit = (customer, paidNow = '0', over) => sale({ customerId: customer.id, payment: { method: 'CREDIT', paidNow }, ...over });

test('money rules: half a cent and half a rupee round up, and the parts add up', () => {
  assert.equal(lineTotal('0.741', '1890').toString(), '1400.49');
  assert.equal(lineTotal('0.001', '1005').toString(), '1.01');
  const t = billTotals([lineTotal('0.529', '1890')], '0'); // "Rs. 1,000 worth" = 999.81
  assert.equal(t.total.toString(), '1000');
  assert.equal(t.subtotal.sub(t.discount).add(t.rounding).toString(), t.total.toString());
  assert.equal(billTotals([lineTotal('1', '10.50')], '0').total.toString(), '11');
  assert.deepEqual(['0', '999.5', '1500', '-1234567.891'].map(rs), ['Rs. 0.00', 'Rs. 999.50', 'Rs. 1,500.00', 'Rs. -1,234,567.89']);
});

test('a cash sale: total, change, bill number and stock', async () => {
  const { status, body } = await pay(sale());
  assert.equal(status, 200);
  assert.deepEqual([body.billNo, body.total, body.rounding, body.changeGiven], [1, '1880', '-0.49', '120']);
  assert.equal((await pay(sale())).body.billNo, 2);
  assert.equal(await stock(eggs), '80');
  assert.equal(await ledger(eggs), '-20');
});

test('stock below zero never blocks a sale', async () => {
  const body = sale({ lines: [{ itemId: breast.id, qty: '3' }], expectedTotal: '5670', payment: { method: 'CARD', cardType: 'VISA', cardLast4: '1234' } });
  assert.equal((await pay(body)).status, 200);
  assert.equal(await stock(breast), '-2');
});

test('a cheque sale needs its number, date and customer, and never counts as cash or credit', async () => {
  const customer = await prisma.customer.create({ data: { name: 'Hotel', credit_limit: '0' } });
  const cheque = (more, customerId = customer.id) => pay(sale({ customerId, payment: { method: 'CHEQUE', chequeNo: ' 004512 ', chequeBank: 'BOC', chequeDate: '2027-01-15', ...more } }));
  for (const wrong of [{ chequeNo: ' ' }, { chequeNo: undefined }, { chequeBank: '' }, { chequeDate: '' }, { chequeDate: '2027-02-30' }]) {
    assert.equal((await cheque(wrong)).status, 400);
  }
  assert.equal((await cheque({}, null)).body.code, 'NO_CUSTOMER');
  assert.equal(await prisma.bill.count(), 0);

  const { status, body } = await cheque();
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual([body.method, body.chequeNo, body.chequeBank, body.chequeDate.slice(0, 10), body.chequeOwner, body.customer.name], ['CHEQUE', '004512', 'BOC', '2027-01-15', null, 'Hotel']);
  assert.equal((await cheque({ chequeOwner: 'Nimal Stores' })).body.chequeOwner, 'Nimal Stores');
  const [saved] = await call('GET', '/customers', { token }).then((r) => r.body);
  assert.deepEqual([saved.openBills, body.cashReceived, body.creditAmount], [[], null, '0']);
});

test('one bill paid in parts: the parts must add up, and each part goes to its own place', async () => {
  const customer = await addCustomer();
  const card = { amount: '300', cardType: 'VISA', cardLast4: '1234' };
  const cheque = { amount: '500', chequeNo: '9', chequeBank: 'BOC', chequeDate: '2027-01-15', chequeOwner: '' };
  const split = (parts, over) => pay(sale({ customerId: customer.id, payment: { method: 'SPLIT', cash: '0', card: null, cheque: null, credit: '0', ...parts }, ...over }));
  for (const wrong of [
    { cash: '1000', card }, // short
    { cash: '1580.01', card }, // a cent too much
    { cash: '1880' }, // one way only
    { cash: '1580', card: { ...card, cardLast4: '' } },
    { cash: '1380', cheque: { ...cheque, chequeBank: '' } },
    { cash: '-300', card, credit: '1880' },
  ]) assert.equal((await split(wrong)).status, 400, JSON.stringify(wrong));
  assert.equal((await split({ cash: '1380', cheque }, { customerId: null })).body.code, 'NO_CUSTOMER');
  assert.equal((await split({ cash: '1380', credit: '500' }, { customerId: null })).body.code, 'NO_CUSTOMER');
  assert.equal(await prisma.bill.count(), 0);

  const parts = (b) => [b.method, b.cashAmount, b.cardAmount, b.chequeAmount, b.creditAmount];
  const all = await split({ cash: '580', card, cheque, credit: '500' });
  assert.equal(all.status, 200, JSON.stringify(all.body));
  assert.deepEqual(parts(all.body), ['CREDIT', '580', '300', '500', '500']);
  assert.deepEqual(parts((await split({ cash: '1580', card })).body), ['SPLIT', '1580', '300', '0', '0']);
  const [owes] = (await call('GET', '/customers', { token })).body;
  assert.deepEqual(owes.openBills.map((b) => b.left), ['500']);

  // Only the credit part counts against the limit of Rs. 2,000.
  assert.equal((await split({ cash: '380', credit: '1500' })).status, 200);
  assert.equal((await split({ cash: '1870', credit: '10' })).status, 403);

  const { split: sums, total } = (await call('GET', '/home', { token: asOwner })).body.sales;
  assert.deepEqual([sums, total], [{ CASH: '2540', CHEQUE: '500', CARD: '600', CREDIT: '2000' }, '5640']);
  await call('POST', '/day/count', { token, body: { total: '7540' } });
  assert.equal((await call('GET', '/day/end', { token })).body.count.expected, '7540'); // 5000 opening + the cash parts
});

test('a card sale keeps the card type and only the last 4 numbers', async () => {
  const card = (more) => pay(sale({ payment: { method: 'CARD', cardType: 'MASTER', cardLast4: '0042', ...more } }));
  for (const wrong of [{ cardType: undefined }, { cardType: 'CASH' }, { cardLast4: undefined }, { cardLast4: '42' }, { cardLast4: '4111111111111111' }, { cardLast4: '12a4' }]) {
    assert.equal((await card(wrong)).status, 400);
  }
  assert.equal(await prisma.bill.count(), 0);
  const { body } = await card();
  assert.deepEqual([body.method, body.cardType, body.cardLast4], ['CARD', 'MASTER', '0042']);
  const cash = (await pay(sale())).body;
  assert.deepEqual([cash.cardType, cash.cardLast4], [null, null]);
});

test('the same sale sent twice at once is one bill', async () => {
  const body = sale();
  const [a, b] = await Promise.all([pay(body), pay(body)]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.equal(a.body.id, b.body.id);
  const edited = { ...body, lines: [{ itemId: eggs.id, qty: '20' }], expectedTotal: '960' };
  assert.equal((await pay(edited)).body.code, 'ALREADY_SAVED');
  assert.equal(await prisma.bill.count(), 1);
  assert.equal(await stock(eggs), '90');
});

test('a price changed while the bill was open is reported, not charged silently', async () => {
  await prisma.item.update({ where: { id: eggs.id }, data: { sell_price: 50 } });
  assert.equal((await pay(sale())).body.code, 'PRICES_CHANGED');
  assert.equal(await prisma.bill.count(), 0);
});

test('bad bills are refused', async () => {
  const cases = [
    [{ payment: { method: 'CASH', cashReceived: '1879' } }, 'SHORT'],
    [{ lines: [{ itemId: eggs.id, qty: '1.5' }], expectedTotal: '72' }, 'WHOLE_UNITS'],
    [{ lines: [{ itemId: eggs.id, qty: '0' }] }, 'INVALID'],
    [{ lines: [{ itemId: eggs.id, qty: '-1' }] }, 'INVALID'],
    [{ lines: [] }, 'INVALID'],
    [{ lines: [{ itemId: 999999, qty: '1' }] }, 'ITEM_GONE'],
    [{ discount: '5000' }, 'DISCOUNT'],
  ];
  for (const [over, code] of cases) assert.equal((await pay(sale(over))).body.code, code);
  assert.equal(await prisma.bill.count(), 0);
});

test('nothing can be sold before the day is open', async () => {
  await prisma.day.update({ where: { id: day.id }, data: { status: 'CLOSED' } });
  assert.equal((await pay(sale())).body.code, 'DAY_NOT_OPEN');
});

test('a small discount is allowed; a big one and a new price share one owner PIN', async () => {
  assert.equal((await pay(sale({ discount: '30', expectedTotal: '1850' }))).status, 200);
  const body = sale({
    lines: [{ itemId: eggs.id, qty: '10', price: '40' }],
    discount: '100',
    expectedTotal: '300',
  });
  const res = await withOwnerPin('POST', '/bills/pay', { token, body });
  assert.deepEqual(res.blocked.actions.sort(), ['billing.change_price', 'billing.discount']);
  assert.match(res.blocked.summary, /Eggs: Rs\. 48\.00 to Rs\. 40\.00/);
  assert.equal(res.status, 200);
  assert.equal(res.body.lines[0].originalPrice, '48');
  const log = (await call('GET', '/activity', { token: asOwner })).body.entries.map((a) => a.action);
  assert.ok(log.includes('bill_price') && log.includes('owner_pin'));
});

test('credit: part paid now, the rest owed, due after the credit days', async () => {
  const customer = await addCustomer();
  const { body } = await pay(credit(customer, '880'));
  assert.deepEqual([body.cashAmount, body.creditAmount], ['880', '1000']);
  const due = (new Date(body.dueDate) - new Date(day.businessDate)) / 86_400_000;
  assert.equal(due, 30);
  const [listed] = (await call('GET', '/customers', { token })).body;
  assert.equal(listed.openBills[0].left, '1000');
});

test('credit: past the limit needs the owner PIN, and two at once cannot both slip through', async () => {
  const customer = await addCustomer();
  const results = await Promise.all([pay(credit(customer)), pay(credit(customer))]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 403]);
  const res = await withOwnerPin('POST', '/bills/pay', { token, body: credit(customer) });
  assert.deepEqual(res.blocked.actions, ['billing.over_limit']);
  assert.equal(res.status, 200);
});

test('credit: refused without a customer, for a stopped customer, or when all is paid now', async () => {
  const stopped = await addCustomer({ can_buy_on_credit: false });
  const fine = await addCustomer();
  assert.equal((await pay(sale({ payment: { method: 'CREDIT', paidNow: '0' } }))).body.code, 'NO_CUSTOMER');
  assert.equal((await pay(credit(stopped))).body.code, 'NO_CREDIT');
  assert.equal((await pay(credit(fine, '1880'))).body.code, 'NOTHING_ON_CREDIT');
});

test('a held bill keeps its number, moves no stock, and can be paid only once', async () => {
  const lines = [{ itemId: eggs.id, qty: '5' }];
  const held = (await call('POST', '/bills/hold', { token, body: { discount: '0', lines } })).body;
  assert.deepEqual([held.billNo, held.status], [1, 'HELD']);
  assert.equal(await stock(eggs), '100');
  assert.equal((await pay(sale())).body.billNo, 2);
  const paid = await pay(sale({ heldId: held.id }));
  assert.deepEqual([paid.body.id, paid.body.billNo, paid.body.lines.length], [held.id, 1, 2]);
  assert.equal((await pay(sale({ heldId: held.id }))).body.code, 'NOT_HELD');
});

test('deleting a held bill needs a reason, keeps the row and is logged', async () => {
  const body = { discount: '0', lines: [{ itemId: eggs.id, qty: '5' }] };
  const { id } = (await call('POST', '/bills/hold', { token, body })).body;
  assert.equal((await call('POST', `/bills/${id}/discard`, { token, body: { reason: ' ' } })).status, 400);
  assert.equal((await call('POST', `/bills/${id}/discard`, { token, body: { reason: 'Left' } })).status, 204);
  assert.equal((await prisma.bill.findUnique({ where: { id } })).status, 'DISCARDED');
  assert.match((await call('GET', '/activity', { token: asOwner })).body.entries[0].summary, /held bill B-1.*Left/);
});

test('cancelling: owner PIN, stock back, credit gone, only once', async () => {
  const customer = await addCustomer();
  const { id } = (await pay(credit(customer))).body;
  const cancel = () => withOwnerPin('POST', `/bills/${id}/cancel`, { token, body: { reason: 'Mistake' } });
  const res = await cancel();
  assert.deepEqual(res.blocked.actions, ['billing.cancel']);
  assert.equal(res.body.status, 'CANCELLED');
  assert.equal(await stock(eggs), '100');
  assert.equal(await ledger(eggs), '0');
  assert.equal((await call('GET', '/customers', { token })).body[0].openBills.length, 0);
  assert.equal((await cancel()).body.code, 'NOT_PAID');
});

test("a closed day's bill cannot be cancelled", async () => {
  const { id } = (await pay(sale())).body;
  await prisma.day.update({ where: { id: day.id }, data: { status: 'CLOSED' } });
  await call('POST', '/day/open', { token, body: { openingCash: '0' } });
  const res = await call('POST', `/bills/${id}/cancel`, { token: asOwner, body: { reason: 'Late' } });
  assert.equal(res.body.code, 'DAY_CLOSED');
  assert.equal((await call('GET', '/bills?view=today', { token })).body.length, 0);
  assert.equal((await call('GET', '/bills?view=week', { token })).body.length, 1);
});

test('nothing is sold above the price printed on the pack, not even with the owner PIN', async () => {
  await prisma.item.update({ where: { id: eggs.id }, data: { printed_price: '50' } });
  const at = (price, total) => sale({ lines: [{ itemId: eggs.id, qty: '1', price }], expectedTotal: total, payment: { method: 'CARD', cardType: 'VISA', cardLast4: '1234' } });
  assert.equal((await pay(at('51', '51'), asOwner)).body.code, 'ABOVE_PRINTED');
  assert.equal((await pay(at('50', '50'), asOwner)).status, 200);
});
