import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sameText, similar } from '../src/lib/items.js';

test('a drop-down shows only what fits the typing, and knows a name it already has', () => {
  const brands = ['Anchor', 'Highland', 'Maliban'];
  assert.deepEqual(similar(brands, ' AN'), ['Anchor', 'Highland', 'Maliban']);
  assert.deepEqual(similar(brands, 'anc'), ['Anchor']);
  assert.deepEqual(similar(brands, 'Milo'), []);
  assert.ok(sameText('Anchor', ' anchor '));
  assert.ok(!sameText('Anchor', 'Anch'));
});
