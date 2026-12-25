import test from 'node:test';
import assert from 'node:assert/strict';
import { draftCountsByBrand, packsInScope, scopeAfterBrandChange, scopeForOpenedPack } from './brandScope';

const p = (id: string, brandId: string, status: 'draft' | 'approved' = 'draft') => ({ id, brandId, status });

test('packsInScope keeps every pack for all brands and one brand otherwise', () => {
  const packs = [p('1', 'a'), p('2', 'b'), p('3', 'a')];
  assert.deepEqual(packsInScope(packs, 'all').map((x) => x.id), ['1', '2', '3']);
  assert.deepEqual(packsInScope(packs, 'a').map((x) => x.id), ['1', '3']);
});

test('a brand picked in Create Studio narrows the scope only when one brand is already shown', () => {
  assert.equal(scopeAfterBrandChange('all', 'b'), 'all');
  assert.equal(scopeAfterBrandChange('a', 'b'), 'b');
});

test('opening a pack of another brand widens the scope so the queue can show it', () => {
  assert.equal(scopeForOpenedPack('all', 'a'), 'all');
  assert.equal(scopeForOpenedPack('a', 'a'), 'a');
  assert.equal(scopeForOpenedPack('a', 'b'), 'all');
});

test('draftCountsByBrand counts drafts only', () => {
  assert.deepEqual(draftCountsByBrand([p('1', 'a'), p('2', 'a'), p('3', 'b', 'approved')]), { a: 2 });
});
