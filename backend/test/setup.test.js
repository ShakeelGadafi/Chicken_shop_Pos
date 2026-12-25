import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { prisma } from '../src/config/prisma.js';
import { CASHIER_PAGES, CASHIER_PRESET } from '../src/logic/permissions.js';
import { call, login, reset, start, stop, stored, url, withOwnerPin } from './helpers.js';

let owner, cashier, asOwner, asCashier, category;
before(start);
after(stop);
beforeEach(async () => {
  ({ owner, cashier } = await reset());
  category = await prisma.category.create({ data: { name: 'Chicken' } });
  asOwner = (await login(owner, '9876')).body.token;
  asCashier = (await login(cashier, '1111')).body.token;
});

const item = (over = {}) => ({
  name: 'Breast', code: '101', categoryId: category.id, unit: 'KG', sellPrice: '1650', costPrice: '1300', barcode: '',
  lowStockLevel: '2', chickenPart: true, trackExpiry: false, dailyPrice: true, isActive: true, ...over,
});
const addItem = async (over) => (await call('POST', '/items', { token: asOwner, body: item(over) })).body;
const user = (over = {}) => ({
  name: 'New', role: 'CASHIER', permissions: CASHIER_PRESET, pages: CASHIER_PAGES, discountLimitPct: '2', isActive: true, ...over,
});

test('items: cashiers see prices but not costs, and need the owner PIN to edit', async () => {
  const made = await addItem();
  assert.equal(made.chickenRole, 'PART');
  assert.equal((await call('GET', '/items', { token: asOwner })).body[0].costPrice, '1300');
  assert.ok(!('costPrice' in (await call('GET', '/items', { token: asCashier })).body[0]));
  const saved = await withOwnerPin('PUT', `/items/${made.id}`, { token: asCashier, body: item({ sellPrice: '1700' }) });
  assert.deepEqual(saved.blocked.actions, ['master.items']);
  assert.equal(saved.blocked.summary, 'Change an item. Breast: Rs. 1,650.00 to Rs. 1,700.00');
  assert.equal(saved.status, 200);
  assert.equal((await prisma.item.findUnique({ where: { id: made.id } })).cost_price.toString(), '1300');
});

test('items: a used barcode, a bad price and a part not sold by kg are refused', async () => {
  await addItem({ barcode: '479' });
  assert.equal((await call('POST', '/items', { token: asOwner, body: item({ code: '102', barcode: '479' }) })).body.code, 'BARCODE_USED');
  for (const bad of [{ sellPrice: '0' }, { sellPrice: '-1' }, { unit: 'EACH' }, { name: ' ' }, { code: ' ' }, { code: 'a b' }]) {
    assert.equal((await call('POST', '/items', { token: asOwner, body: item(bad) })).status, 400);
  }
});

test('items: a grocery item keeps its code, brand, supplier, carton and printed price', async () => {
  const farm = await prisma.supplier.create({ data: { name: 'Farm' } });
  const milk = { name: 'Milk powder', unit: 'PACK', chickenPart: false, barcode: '4790001', supplierId: farm.id, cartonQty: 24, printedPrice: '1700' };
  const made = await addItem({ ...milk, brand: 'Anchor', code: 'mp-400' });
  assert.deepEqual([made.code, made.brand, made.supplierId, made.cartonQty, made.printedPrice], ['MP-400', 'Anchor', farm.id, 24, '1700']);
  const next = await addItem({ ...milk, name: 'Butter', code: '102', barcode: '', brand: 'ANCHOR' });
  assert.deepEqual([next.code, next.brand], ['102', 'Anchor']);

  const post = async (over) => (await call('POST', '/items', { token: asOwner, body: item({ chickenPart: false, ...over }) })).body.code;
  assert.equal(await post({ code: 'MP-400' }), 'CODE_USED');
  assert.equal(await post({ code: '4790001' }), 'CODE_USED'); // another item's barcode
  assert.equal(await post({ code: '103', barcode: '102' }), 'CODE_USED'); // another item's code
  assert.equal((await call('POST', '/items', { token: asOwner, body: item({ code: '104', supplierId: 99999 }) })).status, 400);
  assert.equal((await call('PUT', `/items/${made.id}`, { token: asOwner, body: item({ ...milk, code: '' }) })).status, 400);
});

test('items: whether the price changes every day is kept, and written in the history', async () => {
  const made = await addItem({ chickenPart: false, unit: 'PACK', dailyPrice: false });
  assert.equal(made.dailyPrice, false);
  const saved = await call('PUT', `/items/${made.id}`, { token: asOwner, body: item({ chickenPart: false, unit: 'PACK', dailyPrice: true }) });
  assert.equal(saved.body.dailyPrice, true);
  const [entry] = (await call('GET', `/activity?record=item&recordId=${made.id}`, { token: asOwner })).body.entries;
  assert.deepEqual(entry.changes, [{ label: 'Price changes every day', from: 'No', to: 'Yes' }]);
});

test('prices: nothing can be priced above what is printed on the pack', async () => {
  const milk = { unit: 'PACK', chickenPart: false, printedPrice: '1700' };
  assert.equal((await call('POST', '/items', { token: asOwner, body: item({ ...milk, sellPrice: '1700.01' }) })).status, 400);
  const made = await addItem({ ...milk, sellPrice: '1700' });
  const set = (price) => call('PUT', '/items/prices', { token: asCashier, body: { prices: [{ id: made.id, price }] } });
  assert.equal((await set('1701')).body.code, 'ABOVE_PRINTED'); // said before the owner PIN is asked for
  assert.equal((await set('1690')).body.code, 'NEEDS_OWNER_PIN');
});

test('items: how an item is sold is fixed once it has stock history', async () => {
  const made = await addItem({ chickenPart: false });
  await prisma.stockMovement.create({ data: { item_id: made.id, qty: 1, type: 'ADJUST', user_id: owner.id } });
  const res = await call('PUT', `/items/${made.id}`, { token: asOwner, body: item({ unit: 'EACH', chickenPart: false }) });
  assert.equal(res.body.code, 'UNIT_FIXED');
});

test('prices: changes are recorded, logged, and compared with yesterday', async () => {
  const made = await addItem();
  await prisma.priceChange.updateMany({ data: { created_at: new Date(Date.now() - 2 * 86_400_000) } });
  assert.equal((await call('PUT', '/items/prices', { token: asOwner, body: { prices: [{ id: made.id, price: '1700' }] } })).status, 204);
  assert.equal((await call('GET', '/items/prices/yesterday', { token: asOwner })).body[made.id], '1650');
  const history = (await call('GET', `/items/${made.id}/prices`, { token: asOwner })).body;
  assert.deepEqual(history.map((h) => h.price), ['1700', '1650']);
  assert.match((await call('GET', '/activity', { token: asOwner })).body.entries[0].summary, /1,650\.00 to Rs\. 1,700\.00/);
});

test('photos: a JPEG is stored and served; other files are refused', async () => {
  const made = await addItem();
  const send = (bytes) =>
    call('PUT', `/items/${made.id}/photo`, { token: asOwner, raw: Buffer.from(bytes), headers: { 'Content-Type': 'image/jpeg' } });
  assert.equal((await send([60, 104, 116, 109, 108])).body.code, 'BAD_PHOTO');
  const saved = await send([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
  assert.equal(saved.status, 200);
  const photo = await fetch(url(saved.body.photo));
  assert.equal(photo.headers.get('content-type'), 'image/jpeg');
  assert.match(photo.headers.get('content-security-policy'), /img-src[^;]*blob:/); // the preview before saving
  assert.equal((await photo.arrayBuffer()).byteLength, 6);

  // Another photo: the first one is deleted from R2.
  const [first] = stored.keys();
  assert.match(first, /^items\//);
  const changed = await send([0xff, 0xd8, 0xff, 9]);
  assert.equal((await (await fetch(url(changed.body.photo))).arrayBuffer()).byteLength, 4);
  assert.equal(stored.size, 1);
  assert.ok(!stored.has(first));

  // One from before R2 is still in the database.
  await prisma.itemPhoto.update({ where: { item_id: made.id }, data: { key: null, data: Buffer.from([0xff, 0xd8, 0xff]) } });
  assert.equal((await (await fetch(url(changed.body.photo))).arrayBuffer()).byteLength, 3);
});

test('categories: one with items cannot be deleted', async () => {
  await addItem();
  assert.equal((await call('DELETE', `/categories/${category.id}`, { token: asOwner })).body.code, 'CATEGORY_USED');
  assert.equal((await call('POST', '/categories', { token: asOwner, body: { name: 'Chicken' } })).body.code, 'NAME_USED');
  const extra = (await call('POST', '/categories', { token: asOwner, body: { name: 'Frozen' } })).body;
  assert.equal((await call('DELETE', `/categories/${extra.id}`, { token: asOwner })).status, 204);
});

test('customers and suppliers can be added and edited', async () => {
  const customer = { name: 'Sunil', phone: '0771234567', address: '', creditLimit: '30000', creditDays: 30, canBuyOnCredit: true };
  const made = (await call('POST', '/customers', { token: asOwner, body: customer })).body;
  const edited = await call('PUT', `/customers/${made.id}`, { token: asOwner, body: { ...customer, creditDays: 14 } });
  assert.equal(edited.body.creditDays, 14);
  assert.equal((await call('POST', '/customers', { token: asCashier, body: customer })).status, 403);
  const supplier = { name: 'Farm', phone: '', address: '', creditDays: 14, supplies: 'Chicken', isActive: true };
  assert.equal((await call('POST', '/suppliers', { token: asOwner, body: supplier })).status, 201);
  assert.equal((await call('PUT', '/suppliers/99999', { token: asOwner, body: supplier })).status, 404);
});

test('a new customer needs a Sri Lankan phone number, which is kept in one form', async () => {
  const customer = { name: 'Sunil', address: '', creditLimit: '30000', creditDays: 30, canBuyOnCredit: true };
  const send = (phone, method = 'POST', path = '/customers') => call(method, path, { token: asOwner, body: { ...customer, phone } });
  for (const phone of ['', '077', '077 123 456', '077 123 45678', '1771234567', '0071234567', '+1 555 123 4567', 'call Sunil']) {
    assert.equal((await send(phone)).status, 400, phone);
  }
  for (const phone of ['0771234567', ' 077 123 4567', '077-123-4567', '+94 77 123 4567', '94771234567']) {
    assert.equal((await send(phone)).body.phone, '0771234567', phone);
  }
  assert.equal((await send('011 234 5678')).body.phone, '0112345678');

  // A customer from before this rule has no number, and can still be changed.
  const old = await prisma.customer.create({ data: { name: 'Old', credit_limit: '1000', credit_days: 30 } });
  assert.equal((await send('', 'PUT', `/customers/${old.id}`)).status, 200);
  assert.equal((await send('077', 'PUT', `/customers/${old.id}`)).status, 400);
});

test('users: the last owner cannot be switched off or made a cashier', async () => {
  for (const change of [{ isActive: false }, { role: 'CASHIER' }]) {
    const res = await call('PUT', `/users/${owner.id}`, { token: asOwner, body: user({ name: 'Owner', role: 'OWNER', ...change }) });
    assert.equal(res.body.code, 'LAST_OWNER');
  }
});

test('users: a new PIN works, and ends the old logins', async () => {
  const { refreshToken } = (await login(cashier, '1111')).body;
  const res = await call('PUT', `/users/${cashier.id}`, { token: asOwner, body: user({ name: 'Cashier', pin: '4321' }) });
  assert.equal(res.status, 200);
  assert.ok(!JSON.stringify(res.body).includes('hash'));
  assert.equal((await call('POST', '/auth/refresh', { body: { refreshToken } })).status, 401);
  assert.equal((await login(cashier, '4321')).status, 200);
});

test('settings: choosing the whole chicken item moves its role', async () => {
  await prisma.settings.create({ data: { shop_name: 'Shop' } });
  assert.equal((await call('GET', '/settings', { token: asOwner })).body.printAfterSale, false); // a receipt prints only when asked
  const first = await addItem({ name: 'Whole A', chickenPart: false });
  const second = await addItem({ name: 'Whole B', code: '102', chickenPart: false });
  const eggs = await addItem({ name: 'Eggs', code: '103', unit: 'EACH', chickenPart: false });
  const save = (wholeChickenItemId, over) =>
    call('PUT', '/settings', {
      token: asOwner,
      body: {
        shopName: 'Shop', address: '', phone: '', receiptFooter: '', printAfterSale: true, wholeChickenItemId,
        normalLossPct: '10', lossWarnPoints: '3', lossPinPoints: '5', cashDiffLimit: '50', ...over,
      },
    });
  assert.equal((await save(first.id)).status, 200);
  assert.equal((await save(second.id)).status, 200);
  const whole = await prisma.item.findMany({ where: { chicken_role: 'WHOLE' } });
  assert.deepEqual(whole.map((i) => i.id), [second.id]);
  assert.equal((await save(eggs.id)).status, 400);
  assert.equal((await save(second.id, { lossPinPoints: '1' })).status, 400);
  assert.equal((await call('PUT', `/items/${second.id}`, { token: asOwner, body: item({ isActive: false, chickenPart: false }) })).body.code, 'WHOLE_CHICKEN');
});
