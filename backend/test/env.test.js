import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const file = new URL('../src/config/env.js', import.meta.url).href;
const { HOST, RENDER, ...rest } = process.env;

/** Loads the settings in a new process. It runs in this folder, where there is no .env. */
const load = (settings) =>
  spawnSync(process.execPath, ['--input-type=module', '-e', `import { env } from '${file}'; process.stdout.write(env.HOST)`], {
    cwd: import.meta.dirname,
    env: { ...rest, ...settings },
    encoding: 'utf8',
  });

test('the shop PC can be reached from itself only', () => {
  assert.equal(load({}).stdout, '127.0.0.1');
});

test('on Render the backend can be reached from outside without setting HOST', () => {
  assert.equal(load({ RENDER: 'true' }).stdout, '0.0.0.0');
});

test('on Render it does not start without a long shop password', () => {
  const { status, stderr } = load({ RENDER: 'true', SHOP_PASSWORD: 'short' });
  assert.equal(status, 1);
  assert.match(stderr, /SHOP_PASSWORD of at least 12 characters/);
});
