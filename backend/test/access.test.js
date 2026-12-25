import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { prisma } from '../src/config/prisma.js';
import { businessDate } from '../src/logic/dates.js';
import { CASHIER_PRESET, PERMISSIONS } from '../src/logic/permissions.js';
import { call, login, override, reset, start, stop, withOwnerPin } from './helpers.js';

let owner, cashier, asOwner, asCashier, category;
before(start);
after(stop);
beforeEach(async () => {
  ({ owner, cashier } = await reset());
  category = await prisma.category.create({ data: { name: 'Grocery' } });
  await prisma.settings.create({ data: { shop_name: 'Shop' } });
  asOwner = (await login(owner, '9876')).body.token;
  asCashier = (await login(cashier, '1111')).body.token;
});

const allow = (pages, permissions = CASHIER_PRESET) => prisma.user.update({ where: { id: cashier.id }, data: { pages, permissions } });
const get = (path, token = asCashier) => call('GET', path, { token });
const history = async (query = '') => (await get(`/activity${query}`, asOwner)).body.entries;
const staff = (over = {}) => ({
  name: 'Nimal', role: 'CASHIER', permissions: ['billing.sell'], pages: ['billing'], discountLimitPct: '2', isActive: true, ...over,
});
const item = (over = {}) => ({
  name: 'Milk', code: '101', categoryId: category.id, unit: 'PACK', sellPrice: '500', costPrice: '400', barcode: '',
  lowStockLevel: '2', chickenPart: false, trackExpiry: false, dailyPrice: false, isActive: true, ...over,
});

test('staff reach only the pages the owner ticked', async () => {
  // One request that belongs to each page alone.
  const own = {
    home: '/home', bills: '/bills?view=today', items: '/items/prices/yesterday', stock: '/stock/movements',
    buying: '/deliveries', suppliers: '/supplier-payments', reports: `/reports?from=${businessDate()}&to=${businessDate()}`, customers: '/customer-payments', 'day-end': '/day/end',
  };
  for (const page of Object.keys(own)) {
    await allow(page === 'reports' ? [] : [page], Object.keys(PERMISSIONS).filter((p) => p !== 'reports.view' || page === 'reports'));
    for (const [other, path] of Object.entries(own)) {
      const { body } = await get(path);
      assert.equal(body.code === 'PAGE_NOT_ALLOWED', other !== page, `${path} for someone with ${page}: ${JSON.stringify(body)}`);
    }
  }
});

test('the owner PIN does not open a page that is not ticked', async () => {
  await allow(['billing']);
  const { overrideToken } = (await override(asCashier, '9876')).body;
  const res = await call('POST', '/categories', { token: asCashier, body: { name: 'Eggs' }, headers: { 'X-Override-Token': overrideToken } });
  assert.equal(res.body.code, 'PAGE_NOT_ALLOWED');
});

test('a page still gets what it needs from other pages', async () => {
  await allow(['billing']);
  for (const path of ['/items', '/categories', '/settings', '/customers', '/day/current', '/notifications', '/bills?view=held']) {
    assert.equal((await get(path)).status, 200, path);
  }
  assert.equal((await get('/bills?view=today')).body.code, 'PAGE_NOT_ALLOWED');
  await call('POST', '/day/open', { token: asCashier, body: { openingCash: '1000' } });
  const ice = { requestId: randomUUID(), direction: 'OUT', reason: 'ICE', amount: '200', note: '' };
  assert.equal((await call('POST', '/cash-moves', { token: asCashier, body: ice })).status, 200); // from the counter
  assert.equal((await get('/cash-moves')).body.code, 'PAGE_NOT_ALLOWED');
  assert.equal((await get('/suppliers')).body.code, 'PAGE_NOT_ALLOWED');
  await allow(['buying'], [...CASHIER_PRESET, 'master.items']);
  assert.equal((await call('POST', '/items', { token: asCashier, body: item() })).status, 201); // the popup on a new delivery
  assert.equal((await call('POST', '/categories', { token: asCashier, body: { name: 'Dairy' } })).status, 201); // from that popup
  assert.equal((await call('PUT', `/categories/${category.id}`, { token: asCashier, body: { name: 'Other' } })).body.code, 'PAGE_NOT_ALLOWED');
});

test('someone who only sells can add a credit customer while taking a payment, but not change one', async () => {
  await allow(['billing']);
  const body = { name: 'Sunil', phone: '0771234567', address: '', creditLimit: '30000', creditDays: 30, canBuyOnCredit: true };
  const made = await withOwnerPin('POST', '/customers', { token: asCashier, body });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  // The popup covers the form, so it must say which limit the owner is allowing.
  assert.deepEqual([made.blocked.actions, made.blocked.summary], [['master.parties'], 'Add credit customer Sunil with a limit of Rs. 30,000.00']);
  assert.equal((await call('PUT', `/customers/${made.body.id}`, { token: asCashier, body })).body.code, 'PAGE_NOT_ALLOWED');
});

test('an address written another way does not get round the page check', async () => {
  await allow(['billing']);
  for (const path of ['/Users', '/users/', '/ACTIVITY', '/Settings/', '//users', '/%75sers', '/bills/HELD/../', '/Supplier-Payments']) {
    const { status } = await get(path);
    assert.ok(status === 403 || status === 404 || (status === 200 && /^.settings/i.test(path)), `${path}: ${status}`);
  }
});

test('staff, settings, history and backup are for the owner only, whatever is ticked', async () => {
  await allow(['home', 'billing', 'bills', 'items', 'stock', 'buying', 'suppliers', 'customers', 'day-end'], Object.keys(PERMISSIONS));
  const tries = [
    ['GET', '/users'], ['POST', '/users', staff({ pin: '5555' })], ['PUT', `/users/${cashier.id}`, staff()],
    ['GET', '/activity'], ['PUT', '/settings', {}], ['GET', '/backup'], ['PUT', '/backup', { dir: 'C:/' }],
  ];
  for (const [method, path, body] of tries) {
    assert.equal((await call(method, path, { token: asCashier, body })).status, 403, `${method} ${path}`);
  }
});

test('a page taken away is closed at once, without logging in again', async () => {
  assert.equal((await get('/deliveries')).status, 200);
  const res = await call('PUT', `/users/${cashier.id}`, { token: asOwner, body: staff({ name: 'Cashier', pages: ['billing', 'home'] }) });
  assert.equal(res.status, 200);
  assert.equal((await get('/deliveries')).body.code, 'PAGE_NOT_ALLOWED');
});

test('staff need at least one page', async () => {
  assert.equal((await call('POST', '/users', { token: asOwner, body: staff({ pages: [], pin: '5555' }) })).status, 400);
  assert.equal((await call('POST', '/users', { token: asOwner, body: staff({ pages: ['settings'], pin: '5555' }) })).status, 400);
  const made = await call('POST', '/users', { token: asOwner, body: staff({ pin: '5555' }) });
  assert.equal(made.status, 201);
  assert.deepEqual((await login({ id: made.body.id }, '5555')).body.user.pages, ['billing']);
});

test('two people cannot have the same PIN', async () => {
  const add = (pin) => call('POST', '/users', { token: asOwner, body: staff({ pin }) });
  assert.equal((await add('1111')).body.code, 'PIN_USED');
  const made = (await add('5555')).body;
  const change = (pin) => call('PUT', `/users/${made.id}`, { token: asOwner, body: staff({ pin }) });
  assert.equal((await change('9876')).body.code, 'PIN_USED');
  assert.equal((await change('5555')).status, 200); // their own again
});

test('history: a staff change says what changed, and never the PIN', async () => {
  const body = staff({ name: 'Cashier', permissions: CASHIER_PRESET, pages: ['billing'], pin: '4321' });
  await call('PUT', `/users/${cashier.id}`, { token: asOwner, body });
  const [entry] = await history(`?record=user&recordId=${cashier.id}`);
  assert.equal(entry.user, 'Owner');
  assert.deepEqual(entry.changes.find((c) => c.label === 'Page: Stock'), { label: 'Page: Stock', from: 'Yes', to: 'No' });
  assert.ok(entry.changes.some((c) => c.label === 'PIN' && c.to === 'New PIN set'));
  assert.ok(!JSON.stringify(entry).includes('4321'));
});

test('history: an item shows who changed what, from what, to what, and who allowed it', async () => {
  const made = (await call('POST', '/items', { token: asOwner, body: item() })).body;
  const edit = item({ name: 'Milk 1L', sellPrice: '520' });
  assert.equal((await withOwnerPin('PUT', `/items/${made.id}`, { token: asCashier, body: edit })).status, 200);
  const [changed, price, added, ...rest] = await history(`?record=item&recordId=${made.id}`);
  assert.equal(rest.length, 0);
  assert.deepEqual([changed.user, changed.allowedBy, changed.changes], ['Cashier', 'Owner', [{ label: 'Name', from: 'Milk', to: 'Milk 1L' }]]);
  assert.deepEqual(price.changes, [{ label: 'Selling price', from: 'Rs. 500.00', to: 'Rs. 520.00' }]);
  assert.equal(added.summary, 'Added item Milk');

  await call('PUT', `/items/${made.id}`, { token: asOwner, body: edit }); // saved without a change
  assert.equal((await history(`?record=item&recordId=${made.id}`)).length, 3);
});

test('history: customers, suppliers, settings, orders and deliveries are written too', async () => {
  const token = asOwner;
  const customer = { name: 'Sunil', phone: '0771234567', address: '', creditLimit: '30000', creditDays: 30, canBuyOnCredit: true };
  const { id } = (await call('POST', '/customers', { token, body: customer })).body;
  await call('PUT', `/customers/${id}`, { token, body: { ...customer, creditLimit: '50000' } });
  assert.deepEqual((await history(`?record=customer&recordId=${id}`))[0].changes, [{ label: 'Credit limit', from: 'Rs. 30,000.00', to: 'Rs. 50,000.00' }]);

  const supplier = (await call('POST', '/suppliers', { token, body: { name: 'Farm', phone: '', address: '', creditDays: 14, supplies: '', isActive: true } })).body;
  const settings = { shopName: 'New name', address: '', phone: '', receiptFooter: '', printAfterSale: true, wholeChickenItemId: null, normalLossPct: '10', lossWarnPoints: '3', lossPinPoints: '5', cashDiffLimit: '50' };
  assert.equal((await call('PUT', '/settings', { token, body: settings })).status, 200);
  assert.ok((await history('?area=shop'))[0].changes.some((c) => c.from === 'Shop' && c.to === 'New name'));

  const milk = (await call('POST', '/items', { token, body: item() })).body;
  const order = (qty) => ({ supplierId: supplier.id, expectedDate: null, send: false, lines: [{ itemId: milk.id, qty, cost: '400' }] });
  const po = await call('POST', '/purchase-orders', { token, body: order('10') });
  assert.equal(po.status, 201, JSON.stringify(po.body));
  assert.equal((await call('PUT', `/purchase-orders/${po.body.id}`, { token, body: order('12') })).status, 200);
  assert.deepEqual((await history('?area=buying'))[0].changes, [{ label: 'Milk', from: '10 packs at Rs. 400.00', to: '12 packs at Rs. 400.00' }]);
});

test('history: filters by person and date, and comes 100 at a time', async () => {
  await prisma.activityLog.createMany({
    data: Array.from({ length: 120 }, (_, i) => ({ user_id: owner.id, action: 'wastage', summary: `Old ${i}`, at: new Date('2026-01-05T06:00:00Z') })),
  });
  const first = (await get('/activity?area=stock', asOwner)).body;
  assert.deepEqual([first.entries.length, first.more], [100, true]);
  const next = (await get(`/activity?area=stock&before=${first.entries.at(-1).id}`, asOwner)).body;
  assert.deepEqual([next.entries.length, next.more], [20, false]);
  assert.equal((await history('?from=2026-01-05&to=2026-01-05')).length, 100);
  assert.equal((await history('?from=2026-01-06&to=2026-01-07')).length, 0);
  assert.deepEqual([...new Set((await history(`?userId=${cashier.id}`)).map((e) => e.user))], ['Cashier']);
  assert.equal((await get('/activity?area=nonsense', asOwner)).status, 400);
});
