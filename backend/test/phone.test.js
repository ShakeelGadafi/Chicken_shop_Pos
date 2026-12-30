import assert from 'node:assert/strict';
import { after, before, beforeEach, mock, test } from 'node:test';

process.env.PHONE_PORT = '4999'; // read once, when the settings are loaded
const { call, device, login, reset, start, stop, url } = await import('./helpers.js');
const { phoneApp } = await import('../src/app.js');
const { prisma } = await import('../src/config/prisma.js');

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 1, 2]);
let server, token, other;
/** What a phone sees: the small server only, with no login. */
const phone = (path, options) => fetch(`http://127.0.0.1:${server.address().port}${path}`, options);
const send = (code, body = JPEG) => phone(`/phone/${code}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body });
const ask = async (as = token) => (await call('POST', '/deliveries/phone-photo', { token: as })).body;
const look = (code, as = token) => call('GET', `/deliveries/phone-photo/${code}`, { token: as });

before(async () => {
  await start();
  server = phoneApp.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
});
after(async () => {
  server?.close();
  await stop();
});
beforeEach(async () => {
  const people = await reset();
  token = (await login(people.cashier, '1111')).body.token;
  other = (await login(people.other, '2222')).body.token;
});

test('a photo taken on a phone comes back to the computer that asked, once', async () => {
  const { code, url: address } = await ask();
  assert.match(address, new RegExp(`^http://[0-9.]+:4999/phone/#${code}$`));
  assert.ok(code.length >= 22); // cannot be guessed
  assert.equal((await look(code)).status, 204);
  assert.equal((await send(code)).status, 204);
  assert.equal((await look(code, other)).status, 404); // someone else's
  const got = await fetch(url(`/api/deliveries/phone-photo/${code}`), { headers: { Authorization: `Bearer ${token}`, 'X-Device-Token': device.token } });
  assert.deepEqual([got.status, got.headers.get('content-type')], [200, 'image/jpeg']);
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), JPEG);
  assert.equal((await look(code)).status, 404);
  assert.equal((await send(code)).status, 404);
});

test('a code works for one photo, for ten minutes, and only the newest one', async () => {
  assert.equal((await send('x'.repeat(22))).status, 404);
  const { code } = await ask();
  assert.equal((await (await send(code, Buffer.from('not a photo'))).json()).code, 'BAD_PHOTO');
  assert.equal((await send(code)).status, 204); // a wrong file does not use up the code
  assert.equal((await send(code)).status, 404);

  const old = (await ask()).code;
  const now = (await ask()).code;
  assert.equal((await send(old)).status, 404);
  mock.timers.enable({ apis: ['Date'], now: Date.now() + 11 * 60_000 });
  try {
    assert.equal((await send(now)).status, 404);
  } finally {
    mock.timers.reset();
  }
});

test('the phone reaches its own page and nothing else of the shop', async () => {
  const page = await phone('/phone/');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /type="file"/);
  assert.doesNotMatch(page.headers.get('content-security-policy'), /upgrade-insecure/); // the shop's network has no https
  assert.equal((await phone('/phone/phone.js')).status, 200);
  for (const path of ['/', '/api/auth/shop', '/api/deliveries', '/photos/1', '/health']) assert.equal((await phone(path)).status, 404, path);
});

test('only staff who see costs can ask for a photo', async () => {
  await prisma.user.updateMany({ where: { role: 'CASHIER' }, data: { permissions: ['billing.sell'] } });
  assert.equal((await call('POST', '/deliveries/phone-photo', { token })).body.code, 'NOT_ALLOWED');
  assert.equal((await call('POST', '/deliveries/phone-photo')).status, 401);
});
