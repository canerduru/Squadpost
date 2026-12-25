import test from 'node:test';
import assert from 'node:assert/strict';
import { isBrandDraftDirty } from './brandDraft';
import { SEED_BRANDS } from '../data/seedData';

const brand = SEED_BRANDS[0];

test('a draft equal to the last committed brand is clean', () => {
  assert.equal(isBrandDraftDirty(brand, brand), false);
  assert.equal(isBrandDraftDirty({ ...brand }, brand), false);
});

test('a typed but uncommitted change is dirty', () => {
  assert.equal(isBrandDraftDirty({ ...brand, name: `${brand.name} 2` }, brand), true);
  assert.equal(isBrandDraftDirty({ ...brand, visualKit: { ...brand.visualKit, bgColor: '#000000' } }, brand), true);
});

test('nothing loaded yet is clean', () => {
  assert.equal(isBrandDraftDirty(null, brand), false);
  assert.equal(isBrandDraftDirty(brand, null), false);
});
