import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

// "@/lib/money" is src/lib/money.js, the same as in vite.config.js.
registerHooks({ resolve: (name, context, next) => next(name.startsWith('@/') ? new URL(`../src/${name.slice(2)}.js`, import.meta.url).href : name, context) });
const { billDiffers, emptyDelivery, fillFromBill, fromPurchase, placeUnknown } = await import('@/lib/buying');

const items = new Map([
  [1, { id: 1, name: 'Chicken', unit: 'KG', cartonQty: null }],
  [2, { id: 2, name: 'Bread', unit: 'EACH', cartonQty: 12 }],
  [3, { id: 3, name: 'Milk', unit: 'PACK', cartonQty: null }],
]);
const read = (over) => ({ text: 'x', itemId: 1, qty: 10, inCartons: false, lineTotal: 1000, expiryDate: null, ...over });
const bill = (lines, over) => ({ supplierId: 7, supplierName: 'Farm', invoiceNo: 'A-17', date: '2026-12-20', total: 1000, lines, ...over });
const shown = (form) => form.lines.map((l) => [l.itemId, l.qty, l.cost, Boolean(l.cartons), l.expiryDate]);

test('a bill fills an empty purchase', () => {
  const form = fillFromBill(emptyDelivery(), bill([read({ qty: 47.35, lineTotal: 47350 }), read({ itemId: 2, qty: 2, inCartons: true, lineTotal: 1500 }), read({ itemId: 2, qty: 5, lineTotal: 300, expiryDate: '2027-01-02' })]), items);
  assert.deepEqual([form.supplierId, form.invoiceNo, form.receivedDate, form.bill.supplierName], ['7', 'A-17', '2026-12-20', '']);
  assert.deepEqual(shown(form), [[1, '47.350', '1000.00', false, ''], [2, '2', '750.00', true, ''], [2, '5', '60.00', false, '2027-01-02']]);
});

test('what the bill does not say stays as it was typed', () => {
  const typed = { ...emptyDelivery(), supplierId: '4', invoiceNo: 'B-1', receivedDate: '2026-12-01', creditDays: '14', lines: [{ key: 'a', itemId: 1, qty: '3', cost: '900', expiryDate: '', sellPrice: '1200' }, { key: 'b', itemId: 3, qty: '4', cost: '50', expiryDate: '' }] };
  const form = fillFromBill(typed, bill([read({ qty: null, lineTotal: null })], { supplierId: null, supplierName: 'New Farm', invoiceNo: '', date: null }), items);
  assert.deepEqual([form.supplierId, form.invoiceNo, form.receivedDate, form.creditDays, form.bill.supplierName], ['4', 'B-1', '2026-12-01', '14', 'New Farm']);
  assert.deepEqual(form.lines, typed.lines);
});

test('an order keeps its supplier, and the same lines are filled in', () => {
  const order = { ...emptyDelivery(), supplierId: '4', poId: 9, poNo: 9, lines: [{ key: 'a', itemId: 1, qty: '50.000', cost: '900.00', expiryDate: '', ordered: 50_000 }] };
  const form = fillFromBill(order, bill([read({ qty: 48, lineTotal: 45600 })]), items);
  assert.deepEqual([form.supplierId, form.bill.supplierName], ['4', 'Farm']);
  assert.deepEqual([form.lines.length, form.lines[0].key, form.lines[0].ordered, form.lines[0].qty, form.lines[0].cost], [1, 'a', 50_000, '48.000', '950.00']);
});

test('a better photo replaces what the first one gave', () => {
  const first = fillFromBill(emptyDelivery(), bill([read(), read({ itemId: 3 }), read({ itemId: null })]), items);
  const second = fillFromBill(first, bill([read({ qty: 12, lineTotal: 1200 })]), items);
  assert.deepEqual([shown(second), second.bill.unknown], [[[1, '12.000', '100.00', false, '']], []]);
});

test('a carton of an item with no carton size is not guessed', () => {
  assert.deepEqual(shown(fillFromBill(emptyDelivery(), bill([read({ itemId: 3, qty: 2, inCartons: true })]), items)), [[3, '', '', false, '']]);
});

test('a line that is not in the shop waits until staff say what it is', () => {
  const form = fillFromBill(emptyDelivery(), bill([read({ text: 'MILK 400', itemId: null, qty: 4, lineTotal: 1000 }), read({ text: 'Bags', itemId: 99 })]), items);
  assert.deepEqual([form.lines, form.bill.unknown.map((u) => u.text)], [[], ['MILK 400', 'Bags']]);
  const placed = placeUnknown(form, form.bill.unknown[0].key, items.get(3));
  assert.deepEqual([shown(placed), placed.bill.unknown.map((u) => u.text)], [[[3, '4', '250.00', false, '']], ['Bags']]);
});

test('the batch number comes from the bill, and is there again when a purchase is entered again', () => {
  const form = fillFromBill(emptyDelivery(), bill([read({ itemId: 3, batchNo: 'LOT-7' }), read({ batchNo: '' })]), items);
  assert.deepEqual(form.lines.map((l) => l.batchNo ?? ''), ['LOT-7', '']);
  const typed = { ...form, lines: [{ ...form.lines[0], batchNo: 'LOT-9' }] };
  assert.equal(fillFromBill(typed, bill([read({ itemId: 3, batchNo: '' })]), items).lines[0].batchNo, 'LOT-9');

  const line = { itemId: 3, qty: '4', cost: '50.00', total: '200.00', expiryDate: '2027-01-02', batchNo: 'LOT-7' };
  const purchase = { supplier: { id: 7 }, poId: null, poNo: null, invoiceNo: '', receivedDate: '2026-12-20', dueDate: '2026-12-27', lines: [line] };
  assert.deepEqual(fromPurchase(purchase, items, null, null).lines.map((l) => [l.expiryDate, l.batchNo]), [['2027-01-02', 'LOT-7']]);
});

test('a bill total that the lines do not make is noticed, but not a rounded cent', () => {
  const total = (n) => ({ bill: { total: n } });
  assert.equal(billDiffers(total(1000), 99_999), false);
  assert.equal(billDiffers(total(1000), 95_000), true);
  assert.equal(billDiffers(total(null), 95_000), false);
  assert.equal(billDiffers({ bill: null }, 95_000), false);
});
