import test from 'node:test';
import assert from 'node:assert/strict';
import { trimShownKeys } from './browserNotify';

test('shown keys keep the newest 200', () => {
  const keys = Array.from({ length: 250 }, (_, i) => `k${i}`);
  const kept = trimShownKeys(new Set(keys));
  assert.equal(kept.length, 200);
  assert.equal(kept[0], 'k50');
  assert.equal(kept.at(-1), 'k249');
});
