import test from 'node:test';
import assert from 'node:assert/strict';
import { isHttpUrl, packPublishTime, sanitizePostedLinks } from './posting';
import { SEED_PACKS } from '../data/seedData';
import type { ContentPack } from '../types/content';

test('isHttpUrl accepts only absolute http(s) URLs', () => {
  assert.equal(isHttpUrl('https://x.com/acme/status/1'), true);
  assert.equal(isHttpUrl('http://instagram.com/p/abc'), true);
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'x.com/acme', '', 'https://', 'ftp://a.b/c', ' https://x.com']) {
    assert.equal(isHttpUrl(bad), false, bad);
  }
});

test('sanitizePostedLinks keeps trimmed http(s) links for known posts and drops the rest', () => {
  assert.deepEqual(
    sanitizePostedLinks({
      x: '  https://x.com/acme/status/1 ',
      carousel: 'javascript:alert(1)',
      reels: 'https://instagram.com/reel/abc',
      tiktok: 'https://tiktok.com/x',
    }),
    { x: 'https://x.com/acme/status/1', reels: 'https://instagram.com/reel/abc' },
  );
  assert.deepEqual(sanitizePostedLinks({ x: `https://x.com/${'a'.repeat(600)}` }), undefined);
  assert.equal(sanitizePostedLinks({ x: 42 }), undefined);
  assert.equal(sanitizePostedLinks('https://x.com'), undefined);
  assert.equal(sanitizePostedLinks(null), undefined);
  assert.equal(sanitizePostedLinks(undefined), undefined);
});

const pack = (patch: Partial<ContentPack>): ContentPack => ({ ...SEED_PACKS[0], scheduledFor: undefined, ...patch });

test('packPublishTime is the planned time of scheduled packs and the planned or marked time of posted ones', () => {
  assert.equal(packPublishTime(pack({ status: 'scheduled', scheduledFor: '2026-12-24T09:00:00.000Z' })), '2026-12-24T09:00:00.000Z');
  assert.equal(packPublishTime(pack({ status: 'scheduled' })), undefined);
  assert.equal(
    packPublishTime(pack({ status: 'posted', scheduledFor: '2026-12-24T09:00:00.000Z', postedAt: '2026-12-24T11:00:00.000Z' })),
    '2026-12-24T09:00:00.000Z',
  );
  assert.equal(packPublishTime(pack({ status: 'posted', postedAt: '2026-12-24T11:00:00.000Z' })), '2026-12-24T11:00:00.000Z');
  for (const status of ['draft', 'approved', 'rejected'] as const) {
    assert.equal(packPublishTime(pack({ status, scheduledFor: '2026-12-24T09:00:00.000Z' })), undefined, status);
  }
});
