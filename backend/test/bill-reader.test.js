import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';

// A Claude of our own. These win over backend/.env, so the real one is never asked and costs nothing.
const asked = [];
let answer; // [status, body]
const claude = createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  asked.push({ key: req.headers.authorization, body: JSON.parse(Buffer.concat(chunks)) });
  const [status, body] = answer;
  res.writeHead(status, { 'content-type': 'application/json', 'retry-after-ms': '1' }).end(JSON.stringify(body));
});
await new Promise((r) => claude.listen(0, '127.0.0.1', r));
Object.assign(process.env, { ANTHROPIC_BASE_URL: `http://127.0.0.1:${claude.address().port}`, ANTHROPIC_API_KEY: 'test-key' });
const { call, login, reset, start, stop } = await import('./helpers.js');
const { env } = await import('../src/config/env.js');
const { prisma } = await import('../src/config/prisma.js');
const { businessDate } = await import('../src/logic/dates.js');

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 1, 2]);
const today = businessDate();
let token, bread, farm;
const reply = (text, stop_reason = 'end_turn') => [200, { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: text === null ? [] : [{ type: 'text', text }], stop_reason, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }];
const line = (over) => ({ text: 'BREAD 450G', itemId: bread.id, qty: 10, inCartons: false, lineTotal: 600, expiryDate: null, batchNo: '', ...over });
const bill = (over) => ({ readable: true, supplierId: farm.id, supplierName: 'Farm', invoiceNo: 'A-17', date: today, total: 600, lines: [line()], ...over });
const read = (body = JPEG, as = token) => call('POST', '/deliveries/read-photo', { token: as, raw: body, headers: { 'Content-Type': 'image/jpeg' } });

before(start);
after(async () => {
  claude.close();
  await stop();
});
beforeEach(async () => {
  const { cashier } = await reset();
  const { id } = await prisma.category.create({ data: { name: 'All' } });
  const make = (data) => prisma.item.create({ data: { unit: 'EACH', sell_price: '100', cost_price: '51.37', category_id: id, ...data } });
  bread = await make({ name: 'Bread', brand: 'Prima', code: '31', carton_qty: 12 });
  await make({ name: 'Old biscuits', is_active: false });
  await make({ name: 'Chicken wings', unit: 'KG', chicken_role: 'PART' });
  farm = await prisma.supplier.create({ data: { name: 'Farm' } });
  await prisma.supplier.create({ data: { name: 'Closed shop', is_active: false } });
  token = (await login(cashier, '1111')).body.token;
  asked.length = 0;
  env.ANTHROPIC_API_KEY = 'test-key';
});

test('a photo of a bill comes back as a purchase, and nothing is saved', async () => {
  answer = reply(JSON.stringify(bill()));
  const { status, body } = await read();
  assert.equal(status, 200);
  assert.deepEqual(body, { supplierId: farm.id, supplierName: 'Farm', invoiceNo: 'A-17', date: today, total: 600, lines: [line()] });
  assert.equal(await prisma.grn.count(), 0);

  const [{ key, body: sent }] = asked;
  assert.equal(key, 'Bearer test-key');
  assert.equal(sent.model, 'claude-haiku-5-5'); // the owner's choice, for its low cost
  const [image, { text }] = sent.messages[0].content;
  assert.equal(image.source.data, JPEG.toString('base64'));
  assert.match(text, /Bread.*Prima/);
  assert.match(text, /Farm/);
  // Only what can be bought, and never what the shop pays.
  for (const secret of ['Old biscuits', 'Chicken wings', 'Closed shop', '51.37']) assert.ok(!JSON.stringify(sent).includes(secret), secret);
});

test('what cannot be right is left empty for staff to fill in', async () => {
  answer = reply(
    JSON.stringify(
      bill({
        supplierId: 999_999, supplierName: ' New Farm ', date: '2099-01-01', total: -5, invoiceNo: 'x'.repeat(80),
        lines: [line({ itemId: 999_999, qty: 0, lineTotal: -1, expiryDate: '31/12/2026', batchNo: ` ${'9'.repeat(50)}` }), line({ qty: 1.23456, lineTotal: 600.129, expiryDate: '2099-01-02' }), line({ text: '  ', itemId: null })],
      }),
    ),
  );
  const { body } = await read();
  assert.deepEqual([body.supplierId, body.supplierName, body.date, body.total, body.invoiceNo.length], [null, 'New Farm', null, null, 60]);
  assert.deepEqual(body.lines, [line({ itemId: null, qty: null, lineTotal: null, batchNo: '9'.repeat(40) }), line({ qty: 1.235, lineTotal: 600.13, expiryDate: '2099-01-02' })]);
});

test('each thing that can go wrong says what to do', async () => {
  const says = async (status, code) => {
    const res = await read();
    assert.deepEqual([res.status, res.body.code], [status, code]);
    assert.ok(res.body.message.length > 20);
  };
  answer = reply(JSON.stringify(bill({ readable: false })));
  await says(422, 'BILL_NOT_READ');
  answer = reply(JSON.stringify(bill({ lines: [] })));
  await says(422, 'BILL_NOT_READ');
  answer = reply(null, 'refusal');
  await says(422, 'BILL_NOT_READ');
  answer = reply('{"readable": true, "supp', 'max_tokens');
  await says(422, 'BILL_NOT_READ');
  answer = [401, { type: 'error', error: { type: 'authentication_error', message: 'bad key' } }];
  await says(503, 'AI_NOT_SET_UP');
  answer = [529, { type: 'error', error: { type: 'overloaded_error', message: 'busy' } }];
  await says(503, 'AI_BUSY');

  asked.length = 0;
  env.ANTHROPIC_API_KEY = '';
  await says(503, 'AI_NOT_SET_UP');
  env.ANTHROPIC_API_KEY = 'test-key';
  assert.equal((await read(Buffer.from('not a photo'))).body.code, 'BAD_PHOTO');
  await prisma.user.updateMany({ where: { name: 'Cashier' }, data: { permissions: [] } });
  assert.equal((await read()).body.code, 'NOT_ALLOWED');
  assert.equal(asked.length, 0);
});
