import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import { app } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import { CASHIER_PRESET, PAGES } from '../src/logic/permissions.js';
import { files } from '../src/services/photo.service.js';

// Every test erases all records. Run directly, without test/run.js, this would be the shop's own database from .env.
if (!/^\/chicken_pos_test_/.test(new URL(process.env.DATABASE_URL).pathname)) {
  throw new Error('Not a test database. Run the tests with: npm test');
}

/** The photos that are in R2: key and picture. The tests never reach the real one; photos.test.js checks the real calls. */
export const stored = new Map();
Object.assign(files, {
  put: async (key, data) => void stored.set(key, data),
  get: async (key) => stored.get(key) ?? null,
  delete: async (key) => void stored.delete(key),
});

let server, base;
export const device = { token: null };

export const start = async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  device.token = (await call('POST', '/device/unlock', { body: { password: 'test shop password' } })).body.deviceToken;
};
export const stop = async () => {
  server.close();
  await prisma.$disconnect();
};
export const url = (path) => base + path;

export const call = async (method, path, { body, token, headers, raw } = {}) => {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      ...(!raw && { 'Content-Type': 'application/json' }),
      ...(device.token && { 'X-Device-Token': device.token }),
      ...(token && { Authorization: `Bearer ${token}` }),
      ...headers,
    },
    body: raw ?? (body && JSON.stringify(body)),
  });
  const text = await res.text();
  return { status: res.status, body: /^[{[]/.test(text) ? JSON.parse(text) : text };
};

/** The PIN alone says who it is; `user` only makes the tests readable. */
export const login = (user, pin) => call('POST', '/auth/login', { body: { pin } });
export const override = (token, pin, actions = ['master.items']) =>
  call('POST', '/auth/override', { token, body: { actions, pin } });

/** Sends a request, and if it needs the owner PIN, gives it and sends again, as the screen does. */
export const withOwnerPin = async (method, path, options) => {
  const blocked = await call(method, path, options);
  if (blocked.body.code !== 'NEEDS_OWNER_PIN') return { blocked: null, ...blocked };
  const { overrideToken } = (await override(options.token, '9876', blocked.body.actions)).body;
  return { blocked: blocked.body, ...(await call(method, path, { ...options, headers: { ...options.headers, 'X-Override-Token': overrideToken } })) };
};

// Staff here may open every page; what a page blocks is tested in access.test.js.
const makeUser = async (name, role, pin, permissions = []) =>
  prisma.user.create({ data: { name, role, permissions, pages: Object.keys(PAGES), discount_limit_pct: 2, pin_hash: await bcrypt.hash(pin, 4) } });

/** Plain deletes, children first: truncating rewrites every related table and takes seconds per test. */
export const reset = async () => {
  for (const model of [
    'activityLog', 'refreshToken', 'reconcileLine', 'reconcile', 'stockMovement', 'batch', 'cashMove',
    'supplierPaymentAlloc', 'supplierPayment', 'supplierBill', 'grnLine', 'grnPhoto', 'grn', 'poLine', 'purchaseOrder',
    'cheque', 'customerPaymentAlloc', 'customerPayment', 'billLine', 'bill', 'customer', 'supplier', 'day',
  ]) {
    await prisma[model].deleteMany();
  }
  stored.clear();
  for (const model of ['photoBin', 'priceChange', 'itemPhoto', 'settings', 'item', 'category', 'user']) await prisma[model].deleteMany();
  return {
    owner: await makeUser('Owner', 'OWNER', '9876'),
    cashier: await makeUser('Cashier', 'CASHIER', '1111', CASHIER_PRESET),
    other: await makeUser('Other', 'CASHIER', '2222', CASHIER_PRESET),
  };
};

/** The balance is the sum of the ledger, and batches agree with their movements and fit in the stock. */
export const checkStock = async () => {
  for (const item of await prisma.item.findMany({ include: { movements: true, batches: true } })) {
    const sum = (rows, key) => rows.reduce((n, r) => n + Number(r[key]), 0).toFixed(3);
    assert.equal(sum(item.movements, 'qty'), Number(item.stock_qty).toFixed(3), `${item.name} ledger`);
    for (const b of item.batches) {
      assert.equal(sum(item.movements.filter((m) => m.batch_id === b.id), 'qty'), Number(b.qty_left).toFixed(3), `${item.name} batch`);
      assert.ok(Number(b.qty_left) >= 0);
    }
    assert.ok(Number(sum(item.batches, 'qty_left')) <= Math.max(0, Number(item.stock_qty)), `${item.name} batches over stock`);
  }
};
