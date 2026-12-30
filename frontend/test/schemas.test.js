import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

// "@/lib/money" is src/lib/money.js, the same as in vite.config.js.
registerHooks({ resolve: (name, context, next) => next(name.startsWith('@/') ? new URL(`../src/${name.slice(2)}.js`, import.meta.url).href : name, context) });
const s = await import('@/lib/schemas');
const { todayText } = await import('@/lib/buying');
const noCheque = { chequeNo: '', chequeBank: '', chequeDate: '' };
const cheque = { chequeNo: '12', chequeBank: 'BOC', chequeDate: '2027-01-05' };

/** { box: message }, the first message of each box */
const wrong = (schema, values) => {
  const errors = {};
  for (const { path, message } of schema.safeParse(values).error?.issues ?? []) errors[path.join('.')] ??= message;
  return errors;
};
const boxes = (schema, values) => Object.keys(wrong(schema, values)).sort();
const today = todayText();
const day = (n) => new Date(new Date(today).getTime() + n * 86_400_000).toISOString().slice(0, 10);

test('an empty form names every box that must be filled in, all at once', () => {
  assert.deepEqual(boxes(s.unlockForm, { password: '' }), ['password']);
  assert.deepEqual(boxes(s.openDayForm, { openingCash: '' }), ['openingCash']);
  assert.deepEqual(boxes(s.reasonForm, { reason: '  ' }), ['reason']);
  assert.deepEqual(boxes(s.categoryForm, { name: '' }), ['name']);
  assert.deepEqual(boxes(s.supplierForm, { name: '', creditDays: '' }), ['creditDays', 'name']);
  assert.deepEqual(boxes(s.customerForm, { name: '', creditLimit: '', creditDays: '' }), ['creditDays', 'creditLimit', 'name']);
  assert.deepEqual(boxes(s.oldDebtForm, { partyId: '', amount: '', owedFrom: '' }), ['amount', 'owedFrom', 'partyId']);
  assert.deepEqual(boxes(s.orderForm, { supplierId: '', expectedDate: '', lines: [] }), ['', 'supplierId']);
  assert.deepEqual(boxes(s.purchaseForm, { supplierId: '', receivedDate: '', payNow: '', creditDays: '', lines: [], ...noCheque }), ['', 'receivedDate', 'supplierId']);
  assert.deepEqual(boxes(s.settingsForm, { shopName: '', normalLossPct: '', lossWarnPoints: '', lossPinPoints: '', cashDiffLimit: '' }), ['cashDiffLimit', 'lossPinPoints', 'lossWarnPoints', 'normalLossPct', 'shopName']);
});

test('money may have commas and cents, and nothing else', () => {
  for (const openingCash of ['0', '5000', '1,650.50', ' 20 ']) assert.deepEqual(boxes(s.openDayForm, { openingCash }), [], openingCash);
  for (const openingCash of ['-5', 'abc', '5.123', '.', '1234567890']) assert.deepEqual(boxes(s.openDayForm, { openingCash }), ['openingCash'], openingCash);
  assert.deepEqual(boxes(s.cashMoveForm, { amount: '0', reason: 'ICE', note: '' }), ['amount']);
});

test('a payment cannot be more than what is owed, and a cheque needs its number, bank and date', () => {
  const take = (more) => wrong(s.customerPaymentForm, { amount: '100', owed: 10000, method: 'CASH', ...noCheque, party: 'OWN', chequeOwner: '', ...more });
  assert.deepEqual(take(), {});
  assert.deepEqual(take({ amount: '100.01' }), { amount: 'Only Rs. 100.00 is left to pay.' });
  assert.deepEqual(Object.keys(take({ method: 'CHEQUE' })).sort(), ['chequeBank', 'chequeDate', 'chequeNo']);
  assert.deepEqual(take({ method: 'CHEQUE', ...cheque }), {});
  assert.deepEqual(take({ method: 'CHEQUE', ...cheque, party: 'OTHER' }), { chequeOwner: 'Enter whose cheque it is.' });

  const pay = (more) => boxes(s.supplierPaymentForm, { split: false, method: 'CASH', amount: '100', cash: '', bank: '', cheque: '', ticked: 0, owed: 10000, ...noCheque, ...more });
  assert.deepEqual(pay(), []);
  assert.deepEqual([pay({ amount: '' }), pay({ amount: '100.01' })], [['amount'], ['amount']]);
  assert.deepEqual(pay({ method: 'CHEQUE' }), ['chequeBank', 'chequeDate', 'chequeNo']);
  assert.deepEqual(pay({ method: 'CHEQUE', ...cheque }), []);
});

test('a supplier paid in parts, or with the cheques of customers', () => {
  const pay = (more) => wrong(s.supplierPaymentForm, { split: true, method: 'CASH', amount: '', cash: '', bank: '', cheque: '', ticked: 0, owed: 10000, ...noCheque, ...more });
  assert.deepEqual(pay(), { '': 'Enter the amount.' });
  assert.deepEqual(pay({ cash: '40', bank: '60' }), {});
  assert.deepEqual(pay({ cash: '40', ticked: 6001 }), { '': 'Only Rs. 100.00 is left to pay.' });
  assert.deepEqual(pay({ cash: 'x', bank: '-1' }), { cash: 'Check this amount.', bank: 'Check this amount.' });
  assert.deepEqual(Object.keys(pay({ cheque: '50' })).sort(), ['chequeBank', 'chequeDate', 'chequeNo']);
  assert.deepEqual([pay({ cheque: '50', ...cheque }), pay({ cash: '50', cheque: '0' })], [{}, {}]);
  const party = (ticked) => pay({ split: false, method: 'PARTY_CHEQUE', ticked });
  assert.deepEqual([party(0), party(10000), party(10001)], [{ '': 'Tick the cheques you give.' }, {}, { '': 'Only Rs. 100.00 is left to pay.' }]);
});

test('a sale asks only for what its way of paying needs', () => {
  const pay = (more) => boxes(s.payForm, { method: 'CASH', total: 50000, received: '', cardType: null, cardLast4: '', customerId: undefined, paidNow: '', parts: { CASH: '', CHEQUE: '', CARD: '', CREDIT: '' }, ...noCheque, party: 'OWN', chequeOwner: '', ...more });
  assert.deepEqual(pay(), ['received']);
  assert.deepEqual(pay({ received: '499.99' }), ['received']);
  assert.deepEqual(pay({ received: '500' }), []);
  assert.deepEqual(pay({ method: 'CARD' }), ['cardLast4', 'cardType']);
  assert.deepEqual(pay({ method: 'CARD', cardType: 'VISA', cardLast4: '1234' }), []);
  assert.deepEqual(pay({ method: 'CREDIT' }), ['customerId']);
  assert.deepEqual(pay({ method: 'CREDIT', customerId: 1, paidNow: '500' }), ['paidNow']);
  assert.deepEqual(pay({ method: 'CREDIT', customerId: 1, paidNow: '499' }), []);
  assert.deepEqual(pay({ method: 'CHEQUE' }), ['chequeBank', 'chequeDate', 'chequeNo', 'customerId']);
  assert.deepEqual(pay({ method: 'CHEQUE', customerId: 1, ...cheque }), []);

  const split = (parts, more) => pay({ method: 'SPLIT', parts: { CASH: '', CHEQUE: '', CARD: '', CREDIT: '', ...parts }, ...more });
  assert.deepEqual([split({}), split({ CASH: '300' }), split({ CASH: '500' }), split({ CASH: '500', CARD: '1' })], [[''], [''], [''], ['', 'cardLast4', 'cardType']]);
  assert.deepEqual(split({ CASH: 'x', CARD: '-5' }), ['parts.CARD', 'parts.CASH']);
  assert.deepEqual(split({ CASH: '300', CREDIT: '200' }), ['customerId']);
  assert.deepEqual(split({ CASH: '300', CREDIT: '200' }, { customerId: 1 }), []);
  assert.deepEqual(split({ CARD: '300', CHEQUE: '200' }), ['cardLast4', 'cardType', 'chequeBank', 'chequeDate', 'chequeNo', 'customerId']);
  assert.deepEqual(split({ CARD: '300', CHEQUE: '200' }, { customerId: 1, cardType: 'VISA', cardLast4: '1234', ...cheque }), []);
});

test('a price without a box of its own shows its problem at the bottom', () => {
  const sell = (more) => boxes(s.saleLineForm, { qty: 1000, unit: 'PACK', price: '100', priceShown: false, printedPrice: '90', ...more });
  assert.deepEqual(sell(), ['']);
  assert.deepEqual(sell({ priceShown: true }), ['price']);
  assert.deepEqual(sell({ price: '90' }), []);
  assert.deepEqual(sell({ price: '90', qty: 1500 }), ['']);
  assert.deepEqual(sell({ price: '90', qty: 1500, unit: 'KG' }), []);
});

test('an item: what its kind does not have is not checked', () => {
  const item = (more) => boxes(s.itemForm, { kind: 'GROCERY', name: 'Milk', code: '', categoryId: '1', sellPrice: '100', costPrice: '', lowStockLevel: '', cartonQty: '', printedPrice: '', ...more });
  const junk = { costPrice: 'x', lowStockLevel: 'x', cartonQty: '0', printedPrice: '0' };
  assert.deepEqual(item(), []);
  assert.deepEqual(item(junk), ['cartonQty', 'costPrice', 'lowStockLevel', 'printedPrice']);
  assert.deepEqual(item({ ...junk, kind: 'PART' }), []);
  assert.deepEqual(item({ printedPrice: '99' }), ['sellPrice']);
  assert.deepEqual(item({ name: '', categoryId: '', sellPrice: '', code: 'a b' }), ['categoryId', 'code', 'name', 'sellPrice']);
});

test('staff: only a new person must get a PIN', () => {
  const staff = (more) => boxes(s.staffForm, { name: 'Nimal', pin: '', isNew: false, opensPage: true, givesDiscount: false, discountLimitPct: 'x', ...more });
  assert.deepEqual(staff(), []);
  assert.deepEqual(staff({ isNew: true }), ['pin']);
  assert.deepEqual(staff({ pin: '123' }), ['pin']);
  assert.deepEqual(staff({ givesDiscount: true, opensPage: false }), ['', 'discountLimitPct']);
});

test('wastage: the note is needed only for Other', () => {
  const waste = (more) => boxes(s.wastageForm, { itemId: '1', unit: 'PACK', qty: '1', reason: 'Spoiled', note: '', ...more });
  assert.deepEqual(waste(), []);
  assert.deepEqual(waste({ reason: 'Other', qty: '1.5' }), ['note', 'qty']);
  assert.deepEqual(waste({ itemId: '', unit: undefined, qty: '' }), ['itemId']);
});

test('an order: a past day is refused, but not the one it already had', () => {
  const line = { name: 'Milk', unit: 'PACK', qty: '2', cost: '100' };
  const order = (more) => boxes(s.orderForm, { supplierId: '1', expectedDate: day(-1), lines: [line, { ...line, qty: '', cost: '0' }], ...more });
  assert.deepEqual(order(), ['expectedDate', 'lines.1.cost', 'lines.1.qty']);
  assert.deepEqual(order({ oldDate: day(-1), lines: [line] }), []);
  assert.deepEqual(order({ expectedDate: today, lines: [line] }), []);
});

test('a purchase: an ordered item left empty did not come; one added by hand must be filled in', () => {
  const line = { name: 'Milk', unit: 'PACK', qty: '2', cost: '100', expiryDate: '' };
  const buy = (lines, more) => boxes(s.purchaseForm, { supplierId: '1', receivedDate: today, payNow: '', creditDays: '30', lines, ...noCheque, ...more });
  assert.deepEqual(buy([line, { ...line, qty: '', cost: '', ordered: 5000 }]), []);
  assert.deepEqual(buy([line, { ...line, qty: '' }]), ['lines.1.qty']);
  assert.deepEqual(buy([{ ...line, qty: '', ordered: 5000 }]), ['']);
  assert.deepEqual(buy([{ ...line, trackExpiry: true }]), ['lines.0.expiryDate']);
  assert.deepEqual(buy([{ ...line, trackExpiry: true, expiryDate: day(-1) }]), ['lines.0.expiryDate']);
  assert.deepEqual(buy([{ ...line, trackExpiry: true, expiryDate: day(30) }]), []);
  assert.deepEqual(buy([{ ...line, sellPrice: '' }]), ['lines.0.sellPrice']);
  assert.deepEqual(buy([line], { receivedDate: day(1) }), ['receivedDate']);
  for (const creditDays of ['', 'x', '1.5', '366']) assert.deepEqual(buy([line], { creditDays }), ['creditDays'], creditDays);
  assert.deepEqual([buy([line], { creditDays: '0' }), buy([line], { creditDays: '', payNow: 'CASH' })], [[], []]);
  assert.deepEqual([buy([line], { payNow: 'CHEQUE' }), buy([line], { payNow: 'CHEQUE', ...cheque })], [['chequeBank', 'chequeDate', 'chequeNo'], []]);
  // Half a carton of 24 is 12 whole packs. Half a pack is not.
  assert.deepEqual(buy([{ ...line, qty: '0.5', cartons: true, cartonQty: 24 }]), []);
  assert.deepEqual(buy([{ ...line, qty: '0.5' }]), ['lines.0.qty']);
  assert.deepEqual(buy([{ ...line, cost: '0.01', cartons: true, cartonQty: 24 }]), ['lines.0.cost']);
});

test('counts, weights, prices and closing the day', () => {
  const count = (text, unit) => boxes(s.countForm, { reason: 'Stock count', items: [{ name: 'Milk', unit, text }] });
  assert.deepEqual([count('0', 'PACK'), count('2.5', 'KG')], [[], []]);
  assert.deepEqual([count('2.5', 'PACK'), count('-1', 'KG'), count('x', 'KG')], Array(3).fill(['items.0.text']));
  const dates = (...rows) => boxes(s.countDatesForm, { unit: 'PACK', rows: rows.map(([date, qty]) => ({ date, qty })) });
  assert.deepEqual(dates([today, '1'], ['', ''], ['', '0'], [null, '2']), []);
  assert.deepEqual(dates([today, '1'], [today, '2'], ['', '1'], [null, '1.5']), ['rows.1.date', 'rows.2.date', 'rows.3.qty']);
  const weigh = (weight, overTheStock, reason = '') => boxes(s.weighForm, { weight, overTheStock, reason });
  assert.deepEqual([weigh('0', false), weigh('', false), weigh('5', true), weigh('5', true, 'Late purchase')], [[], ['weight'], ['reason'], []]);
  assert.deepEqual(boxes(s.pricesForm, { prices: [{ name: 'Leg', price: '1,650' }, { name: 'Wing', price: '' }] }), ['prices.1.price']);
  const cash = (notes, wholesale = false) => boxes(s.cashCountForm, { wholesale, notes });
  assert.deepEqual([cash({}, true), cash({ 500: '3' }, true), cash({ total: '1500' }, true)], [['notes.total'], ['notes.total'], []]);
  assert.deepEqual([cash({}), cash({ 500: '1.5' }), cash({ 500: '3', total: undefined }), cash({ total: '0' }), cash({ total: '-1' })], [[''], ['notes.500'], [], [], ['notes.total']]);
  const close = (more) => boxes(s.closeDayForm, { needsReason: true, reason: '', cashLeft: '', counted: 10000, ...more });
  assert.deepEqual([close(), close({ needsReason: false, cashLeft: '100.01' }), close({ reason: 'Wrong change', cashLeft: '100' })], [['cashLeft', 'reason'], ['cashLeft'], []]);
});
