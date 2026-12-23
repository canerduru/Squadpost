import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_BRANDS, SEED_PACKS } from '../src/data/seedData.ts';
import { createBrandDb } from './db.ts';
import { checkHardGuardrails, localRemoteStatus, syncRemotePosts } from './publishService.ts';
import { ZernioError, type ZernioClient, type ZernioPost } from './zernioService.ts';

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

function syncFixture(posts: Record<string, ZernioPost | Error>) {
  const db = createBrandDb(':memory:');
  const client = {
    async getPost(id: string) {
      const post = posts[id];
      if (post instanceof Error) throw post;
      return post;
    },
  } as unknown as ZernioClient;
  db.savePack({ ...SEED_PACKS[0], id: 'p1', brandId: SEED_BRANDS[0].id, reels: undefined, postedLinks: { carousel: 'https://instagram.com/p/mine' } });
  db.updatePackStatus('p1', 'scheduled', '2026-12-24T09:00:00.000Z');
  const row = (target: 'x' | 'carousel', remoteId: string) =>
    db.saveRemotePost({ packId: 'p1', target, remoteId, status: 'scheduled', scheduledFor: '2026-12-24T09:00:00.000Z' });
  row('x', 'rx');
  row('carousel', 'rc');
  return { db, client };
}
const leg = (status: string, url: string | null = null, error: string | null = null): ZernioPost => ({
  id: 'r',
  status,
  platforms: [{ platform: 'twitter', accountId: 'a', status, platformPostUrl: url, error }],
});

test('sync marks the pack posted once every post is published and fills links without overwriting mine', async () => {
  const { db, client } = syncFixture({ rx: leg('published', 'https://x.com/a/status/1'), rc: leg('published', 'https://instagram.com/p/1') });
  try {
    await syncRemotePosts(db, client);
    const pack = db.getPack('p1')!;
    assert.equal(pack.status, 'posted');
    assert.ok(pack.postedAt);
    assert.deepEqual(pack.postedLinks, { x: 'https://x.com/a/status/1', carousel: 'https://instagram.com/p/mine' });
    assert.deepEqual(db.listRemotePosts('p1').map((r) => r.status), ['published', 'published']);
  } finally {
    db.close();
  }
});

test('sync keeps the pack scheduled while a post is pending or failed, and records the failure', async () => {
  const { db, client } = syncFixture({ rx: leg('published', 'https://x.com/a/status/1'), rc: leg('failed', null, 'Token expired') });
  try {
    await syncRemotePosts(db, client);
    assert.equal(db.getPack('p1')!.status, 'scheduled');
    const carousel = db.listRemotePosts('p1').find((r) => r.target === 'carousel')!;
    assert.equal(carousel.status, 'failed');
    assert.equal(carousel.error, 'Token expired');
    assert.equal(db.getPack('p1')!.postedLinks?.x, 'https://x.com/a/status/1');
  } finally {
    db.close();
  }
});

test('sync treats a post Zernio no longer has as cancelled and leaves rows alone on other errors', async () => {
  const { db, client } = syncFixture({
    rx: new ZernioError(404, 'post_not_found', 'gone'),
    rc: new ZernioError(0, 'timeout', 'slow'),
  });
  try {
    await syncRemotePosts(db, client);
    assert.deepEqual(db.listRemotePosts('p1').map((r) => [r.target, r.status]), [
      ['carousel', 'scheduled'],
      ['x', 'cancelled'],
    ]);
    assert.equal(db.getPack('p1')!.status, 'scheduled');
  } finally {
    db.close();
  }
});

test('sync marks a pack posted when every post sent to Zernio is published, ignoring cancelled ones and unsent formats', async () => {
  const { db, client } = syncFixture({ rx: leg('published', 'https://x.com/a/status/1'), rc: leg('published', 'https://instagram.com/p/1') });
  try {
    db.savePack({ ...db.getPack('p1')!, reels: SEED_PACKS[0].reels });
    db.saveRemotePost({ packId: 'p1', target: 'reels', remoteId: 'old-reel', status: 'cancelled', scheduledFor: 'T' });
    await syncRemotePosts(db, client);
    assert.equal(db.getPack('p1')!.status, 'posted', 'the Reel was left out of this schedule on purpose');
  } finally {
    db.close();
  }
});
