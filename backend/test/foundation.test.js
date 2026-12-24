import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import bcrypt from 'bcrypt';
import { app } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import { businessDate } from '../src/logic/dates.js';
import { CASHIER_PRESET } from '../src/logic/permissions.js';

let server, base, device, owner, cashier, other;

const call = async (method, path, { body, token, headers } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(device && { 'X-Device-Token': device }),
      ...(token && { Authorization: `Bearer ${token}` }),
      ...headers,
    },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text };
};
const login = (user, pin) => call('POST', '/auth/login', { body: { userId: user.id, pin } });
const override = (token, pin, action = 'master.users') => call('POST', '/auth/override', { token, body: { action, pin } });

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
  device = (await call('POST', '/device/unlock', { body: { password: 'test shop password' } })).body.deviceToken;
});
after(async () => {
  server.close();
  await prisma.$disconnect();
});
beforeEach(async () => {
  // Plain deletes: truncating rewrites every related table and takes seconds per test.
  await prisma.activityLog.deleteMany();
  await prisma.refreshToken.deleteMany();
  await prisma.day.deleteMany();
  await prisma.user.deleteMany();
  const make = async (name, role, pin, permissions = []) =>
    prisma.user.create({ data: { name, role, permissions, pin_hash: await bcrypt.hash(pin, 4) } });
  owner = await make('Owner', 'OWNER', '9876');
  cashier = await make('Cashier', 'CASHIER', '1111', CASHIER_PRESET);
  other = await make('Other', 'CASHIER', '2222', CASHIER_PRESET);
});

test('an unknown computer sees nothing, not even the names', async () => {
  const saved = device;
  device = null;
  assert.equal((await call('GET', '/auth/users')).body.code, 'DEVICE_LOCKED');
  assert.equal((await login(owner, '9876')).status, 401);
  assert.equal((await call('POST', '/device/unlock', { body: { password: 'wrong' } })).status, 401);
  device = saved;
});

test('the right PIN logs in; the hash is never sent', async () => {
  const res = await login(cashier, '1111');
  assert.equal(res.status, 200);
  assert.equal(res.body.user.name, 'Cashier');
  assert.ok(!JSON.stringify(res.body).includes('pin_hash'));
});

test('5 wrong PINs lock the user, even for the right PIN', async () => {
  for (let i = 0; i < 4; i++) assert.equal((await login(cashier, '0000')).body.code, 'WRONG_PIN');
  assert.equal((await login(cashier, '0000')).body.code, 'PIN_LOCKED');
  const locked = await login(cashier, '1111');
  assert.equal(locked.status, 423);
  assert.match(locked.body.message, /5 min/);
  await prisma.user.update({ where: { id: cashier.id }, data: { locked_until: new Date(Date.now() - 1000) } });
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
  const blocked = await call('GET', '/activity', { token });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.code, 'NEEDS_OWNER_PIN');
  assert.equal(blocked.body.action, 'master.users');

  assert.equal((await override(token, '1111')).body.code, 'WRONG_PIN');
  const withToken = async (t, o) => call('GET', '/activity', { token: t, headers: { 'X-Override-Token': o } });

  const wrongAction = (await override(token, '9876', 'billing.cancel')).body.overrideToken;
  assert.equal((await withToken(token, wrongAction)).status, 403);

  const { overrideToken } = (await override(token, '9876')).body;
  const otherToken = (await login(other, '2222')).body.token;
  assert.equal((await withToken(otherToken, overrideToken)).status, 403);

  const allowed = await withToken(token, overrideToken);
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body[0].user, 'Cashier');
  assert.equal(allowed.body[0].allowedBy, 'Owner');
  assert.equal((await withToken(token, overrideToken)).status, 403);
});

test('an override runs out after 60 seconds', async (t) => {
  const { token } = (await login(cashier, '1111')).body;
  const { overrideToken } = (await override(token, '9876')).body;
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 61_000);
  const res = await call('GET', '/activity', { token, headers: { 'X-Override-Token': overrideToken } });
  assert.equal(res.status, 403);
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

test('a day left open is kept and flagged; closing cash is suggested next time', async () => {
  const { token } = (await login(cashier, '1111')).body;
  const old = await prisma.day.create({
    data: { business_date: new Date('2026-01-01'), opening_cash: 100, opened_by: owner.id },
  });
  assert.equal((await call('GET', '/day/current', { token })).body.notClosed, true);
  assert.equal((await call('POST', '/day/open', { token, body: { openingCash: '1' } })).status, 409);
  await prisma.day.update({ where: { id: old.id }, data: { status: 'CLOSED', cash_left: '3000' } });
  assert.deepEqual((await call('GET', '/day/current', { token })).body, { day: null, notClosed: false, suggestedOpeningCash: '3000' });
});

test('the business date follows Colombo, not UTC', () => {
  assert.equal(businessDate(new Date('2026-12-24T19:00:00Z')), '2026-12-25');
  assert.equal(businessDate(new Date('2026-12-24T18:00:00Z')), '2026-12-24');
});
