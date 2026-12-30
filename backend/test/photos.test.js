import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, mock, test } from 'node:test';

// A small R2 of our own. These win over backend/.env, so the real one is never touched.
const kept = new Map();
let broken = false;
const requests = [];
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  requests.push([req.method, req.url, req.headers.authorization]);
  if (broken) return res.writeHead(500).end();
  if (req.method === 'PUT') kept.set(req.url, Buffer.concat(chunks));
  if (req.method === 'GET') return kept.has(req.url) ? res.end(kept.get(req.url)) : res.writeHead(404).end();
  if (req.method === 'DELETE' && !kept.delete(req.url)) return res.writeHead(404).end();
  res.end();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
Object.assign(process.env, {
  R2_ENDPOINT: `http://127.0.0.1:${server.address().port}`,
  R2_ACCOUNT_ID: 'test', R2_ACCESS_KEY_ID: 'test-key', R2_SECRET_ACCESS_KEY: 'test-secret', R2_BUCKET: 'shared', R2_FOLDER: 'ChickenPOS',
});
const { binPhoto, emptyBin, files, keepPhoto, putPhoto } = await import('../src/services/photo.service.js');
const { prisma } = await import('../src/config/prisma.js');

before(() => prisma.photoBin.deleteMany());
after(async () => {
  server.close();
  await prisma.$disconnect();
});

test('photos go to our own folder of the shared bucket, signed, and come back the same', async () => {
  await files.put('bills/a.jpg', Buffer.from([1, 2, 3]));
  assert.deepEqual([...kept.keys()], ['/shared/ChickenPOS/bills/a.jpg']);
  assert.match(requests[0][2], /^AWS4-HMAC-SHA256 Credential=test-key\//);
  assert.deepEqual(await files.get('bills/a.jpg'), Buffer.from([1, 2, 3]));
  await files.delete('bills/a.jpg');
  assert.equal(kept.size, 0);
  assert.equal(await files.get('bills/a.jpg'), null);
  await files.delete('bills/a.jpg'); // already gone is fine
});

test('a photo that is replaced or never used is deleted, also when R2 was down at first', async () => {
  const first = await putPhoto('bills', Buffer.from([1]));
  assert.match(first, /^bills\/[0-9a-f-]{36}\.jpg$/);
  await keepPhoto(prisma, first, null);
  await emptyBin();
  assert.equal(kept.size, 1); // in use

  const second = await putPhoto('bills', Buffer.from([2]));
  await keepPhoto(prisma, second, first);
  broken = true;
  await emptyBin(); // does not fail the person's work
  broken = false;
  assert.equal(kept.size, 2);
  await emptyBin();
  assert.deepEqual([...kept.keys()], [`/shared/ChickenPOS/${second}`]);

  await putPhoto('bills', Buffer.from([3])); // what should have used it failed
  await emptyBin();
  assert.equal(kept.size, 2); // not yet: it may still be on its way
  await prisma.photoBin.updateMany({ data: { delete_after: new Date(0) } });
  await emptyBin();
  assert.deepEqual([...kept.keys()], [`/shared/ChickenPOS/${second}`]);
  assert.equal(await prisma.photoBin.count(), 0);
});

test('when R2 does not answer, the person gets a message they understand', async () => {
  broken = true;
  await assert.rejects(files.put('bills/b.jpg', Buffer.from([1])), { status: 502, code: 'PHOTO_STORE' });
  broken = false;
});

test('a deleted photo goes at once, also when the clock of Node is behind that of the database', async () => {
  const key = await putPhoto('bills', Buffer.from([9]));
  await keepPhoto(prisma, key);
  mock.timers.enable({ apis: ['Date'], now: Date.now() - 1000 });
  try {
    await binPhoto(prisma, key);
    await emptyBin();
  } finally {
    mock.timers.reset();
  }
  assert.equal(await files.get(key), null);
});
