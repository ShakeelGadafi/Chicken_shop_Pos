import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import bcrypt from 'bcrypt';
import { prisma } from '../src/config/prisma.js';
import { businessDate } from '../src/logic/dates.js';
import { call, device, login, override, reset, start, stop, url } from './helpers.js';

let owner, cashier, other;
before(start);
after(stop);
beforeEach(async () => ({ owner, cashier, other } = await reset()));

test('an unknown computer sees nothing', async () => {
  const saved = device.token;
  device.token = null;
  assert.equal((await call('GET', '/auth/shop')).body.code, 'DEVICE_LOCKED');
  assert.equal((await login(owner, '9876')).status, 401);
  assert.equal((await call('POST', '/device/unlock', { body: { password: 'wrong' } })).status, 401);
  device.token = saved;
});

test('the right PIN logs in; the hash is never sent', async () => {
  const res = await login(cashier, '1111');
  assert.equal(res.status, 200);
  assert.equal(res.body.user.name, 'Cashier');
  assert.ok(!JSON.stringify(res.body).includes('pin_hash'));
});

test('the login screen does not say who works here', async () => {
  assert.deepEqual((await call('GET', '/auth/shop')).body, { shopName: 'Shop' });
  assert.equal((await call('GET', '/auth/users')).body.code, 'LOGIN_NEEDED');
});

test('the PIN alone says who it is, and someone switched off cannot use theirs', async () => {
  assert.equal((await login(other, '2222')).body.user.name, 'Other');
  assert.equal((await login(owner, '9876')).body.user.name, 'Owner');
  await prisma.user.update({ where: { id: other.id }, data: { is_active: false } });
  assert.equal((await login(other, '2222')).body.code, 'WRONG_PIN');
});

test('5 wrong PINs stop the login for a while, also when sent at once or with a right one in between', async (t) => {
  // Starts clean, whatever the tests before typed.
  const start = Date.now() + 10 * 60_000;
  const clock = t.mock.method(Date, 'now', () => start);
  assert.equal((await login(cashier, '0000')).body.code, 'WRONG_PIN');
  assert.equal((await login(cashier, '1111')).status, 200);
  const burst = await Promise.all(Array.from({ length: 10 }, () => login(cashier, '0000')));
  assert.equal(burst.filter((r) => r.body.code === 'WRONG_PIN').length, 4);
  const locked = await login(cashier, '1111');
  assert.equal(locked.status, 423);
  assert.match(locked.body.message, /5 min/);
  clock.mock.mockImplementation(() => start + 5 * 60_000 + 1);
  assert.equal((await login(cashier, '1111')).status, 200);
});

test('a login can be refreshed until logout', async () => {
  const { refreshToken } = (await login(cashier, '1111')).body;
  assert.equal((await call('POST', '/auth/refresh', { body: { refreshToken } })).status, 200);
  assert.equal((await call('POST', '/auth/logout', { body: { refreshToken } })).status, 204);
  assert.equal((await call('POST', '/auth/refresh', { body: { refreshToken } })).status, 401);
});

test('a user switched off while logged in is refused at once', async () => {
  const { token, refreshToken } = (await login(cashier, '1111')).body;
  await prisma.user.update({ where: { id: cashier.id }, data: { is_active: false } });
  assert.equal((await call('GET', '/day/current', { token })).status, 401);
  assert.equal((await call('POST', '/auth/refresh', { body: { refreshToken } })).status, 401);
});

test('the owner PIN allows one action once, for one person, and is logged', async () => {
  const { token } = (await login(cashier, '1111')).body;
  const add = (t, headers) => call('POST', '/categories', { token: t, body: { name: 'Eggs' }, headers });
  const blocked = await add(token);
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.code, 'NEEDS_OWNER_PIN');
  assert.deepEqual(blocked.body.actions, ['master.items']);

  assert.equal((await override(token, '1111')).body.code, 'WRONG_PIN');
  const withToken = (t, o) => add(t, { 'X-Override-Token': o });

  const wrongAction = (await override(token, '9876', ['billing.cancel'])).body.overrideToken;
  assert.equal((await withToken(token, wrongAction)).status, 403);

  const { overrideToken } = (await override(token, '9876')).body;
  const otherToken = (await login(other, '2222')).body.token;
  assert.equal((await withToken(otherToken, overrideToken)).status, 403);

  const allowed = await withToken(token, overrideToken);
  assert.equal(allowed.status, 201);
  const asOwner = (await login(owner, '9876')).body.token;
  const { entries } = (await call('GET', '/activity', { token: asOwner })).body;
  const used = entries.find((e) => e.action === 'owner_pin');
  assert.deepEqual([used.user, used.allowedBy], ['Cashier', 'Owner']);
  assert.equal((await withToken(token, overrideToken)).status, 403);
});

test('an override runs out after 60 seconds', async (t) => {
  const { token } = (await login(cashier, '1111')).body;
  const { overrideToken } = (await override(token, '9876')).body;
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 61_000);
  const res = await call('POST', '/categories', { token, body: { name: 'Eggs' }, headers: { 'X-Override-Token': overrideToken } });
  assert.equal(res.status, 403);
});

test('5 wrong owner PINs stop the approvals for a while, also when sent at once', async (t) => {
  const { token } = (await login(cashier, '1111')).body;
  // Counted here, because the answer does not say if a PIN was still checked.
  const checked = t.mock.method(bcrypt, 'compare').mock;
  await Promise.all(Array.from({ length: 10 }, () => override(token, '0000')));
  assert.equal(checked.callCount(), 5);
  const locked = await override(token, '9876');
  assert.equal(locked.status, 423);
  assert.match(locked.body.message, /5 min/);
  await prisma.user.update({ where: { id: owner.id }, data: { locked_until: new Date() } });
  assert.equal((await override(token, '9876')).status, 200);
});

test('two people opening the day at once get one day', async () => {
  const { token } = (await login(cashier, '1111')).body;
  const open = () => call('POST', '/day/open', { token, body: { openingCash: '5000.50' } });
  const results = await Promise.all([open(), open()]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  const { day, notClosed } = (await call('GET', '/day/current', { token })).body;
  assert.equal(day.openingCash, '5000.5');
  assert.equal(day.businessDate, businessDate());
  assert.equal(notClosed, false);
});

test('bad opening cash is refused', async () => {
  const { token } = (await login(cashier, '1111')).body;
  for (const openingCash of ['-5', '', '5.123', 'abc', 5000]) {
    assert.equal((await call('POST', '/day/open', { token, body: { openingCash } })).status, 400);
  }
});

test('a wrong number in an address or a form is refused before it reaches the database', async () => {
  const { token } = (await login(owner, '9876')).body;
  for (const wrong of ['abc', '0', '-1', '1.5', '99999999999']) {
    const asked = await Promise.all([
      call('GET', `/deliveries/${wrong}/photo`, { token }),
      call('GET', `/customers/${wrong}/statement`, { token }),
      call('GET', `/items/${wrong}/prices`, { token }),
      call('GET', `/stock/movements?itemId=${wrong}`, { token }),
      call('POST', `/bills/${wrong}/cancel`, { token, body: { reason: 'Test' } }),
      call('POST', `/cheques/${wrong}/bank`, { token }),
    ]);
    assert.deepEqual(asked.map((r) => [r.status, r.body.code]), Array(6).fill([400, 'INVALID']), wrong);
  }
  assert.equal((await fetch(url('/photos/99999999999'))).status, 404);
  const lines = [{ itemId: 99_999_999_999, qty: '1', cost: '1' }];
  assert.equal((await call('POST', '/purchase-orders', { token, body: { supplierId: 1, expectedDate: null, send: false, lines } })).status, 400);
  assert.equal((await call('GET', '/stock/movements', { token })).status, 200);
});

test('a day left open is kept and flagged; closing cash is suggested next time', async () => {
  const { token } = (await login(cashier, '1111')).body;
  const old = await prisma.day.create({
    data: { business_date: new Date('2026-01-01'), opening_cash: 100, opened_by: owner.id },
  });
  assert.equal((await call('GET', '/day/current', { token })).body.notClosed, true);
  assert.equal((await call('POST', '/day/open', { token, body: { openingCash: '1' } })).status, 409);
  await prisma.day.update({ where: { id: old.id }, data: { status: 'CLOSED', cash_left: '3000' } });
  assert.deepEqual((await call('GET', '/day/current', { token })).body, { day: null, notClosed: false, suggestedOpeningCash: '3000', backupError: null });
});

test('the business date follows Colombo, not UTC', () => {
  assert.equal(businessDate(new Date('2026-12-24T19:00:00Z')), '2026-12-25');
  assert.equal(businessDate(new Date('2026-12-24T18:00:00Z')), '2026-12-24');
});
