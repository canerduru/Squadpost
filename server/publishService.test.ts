import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_BRANDS, SEED_PACKS } from '../src/data/seedData.ts';
import { checkHardGuardrails, localRemoteStatus } from './publishService.ts';

const brand = { ...SEED_BRANDS[0], forbiddenWords: ['game-changer'] };
const withX = (mainPost: string, thread: string[] = []) => ({
  ...SEED_PACKS[0],
  xPost: { mainPost, thread, bioOrReplyNote: '' },
});

test('hard guardrails block a link in the main X post, an over-long X thread reply and forbidden words', () => {
  assert.match(checkHardGuardrails(withX('Release at https://example.com now'), brand, ['x']) ?? '', /external URL/);
  assert.match(checkHardGuardrails(withX('Clean main post.', ['x'.repeat(275)]), brand, ['x']) ?? '', /thread reply #2 exceeds 270/);
  assert.match(checkHardGuardrails(withX('A real game-changer.'), brand, ['x']) ?? '', /forbidden word\(s\) detected \(game-changer\)/);
  assert.equal(checkHardGuardrails(withX('Clean main post.'), brand, ['x']), null);
});

test('hard guardrails only check the targets being scheduled', () => {
  const pack = withX('Release at https://example.com, a real game-changer');
  assert.equal(checkHardGuardrails(pack, brand, ['carousel']), null);
});

test('localRemoteStatus maps Zernio post and leg states to the four local states', () => {
  const leg = (status: string) => ({ id: 'p', status: 'scheduled', platforms: [{ platform: 'x', accountId: 'a', status, platformPostUrl: null, error: null }] });
  assert.equal(localRemoteStatus(leg('pending')), 'scheduled');
  assert.equal(localRemoteStatus(leg('processing')), 'scheduled');
  assert.equal(localRemoteStatus(leg('published')), 'published');
  assert.equal(localRemoteStatus(leg('failed')), 'failed');
  assert.equal(localRemoteStatus(leg('cancelled')), 'cancelled');
  assert.equal(localRemoteStatus({ id: 'p', status: 'failed', platforms: [] }), 'failed');
  assert.equal(localRemoteStatus({ id: 'p', status: 'published', platforms: [] }), 'published');
});
