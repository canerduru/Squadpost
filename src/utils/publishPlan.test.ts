import test from 'node:test';
import assert from 'node:assert/strict';
import { availableTargets, buildPublishPlan, toZernioBody } from './publishPlan';
import { carouselFingerprint, xCardFingerprint } from './packOverview';
import { slideAltText } from './altText';
import { SEED_BRANDS, SEED_PACKS } from '../data/seedData';
import type { BrandProfile, ContentPack } from '../types/content';

const brand: BrandProfile = {
  ...SEED_BRANDS[0],
  socialAccounts: { ...SEED_BRANDS[0].socialAccounts, zernioXAccountId: ' acc-x ', zernioIgAccountId: 'acc-ig' },
};
const seed = SEED_PACKS[0];
const pack = (patch: Partial<ContentPack> = {}): ContentPack => ({
  ...seed,
  xPost: { ...seed.xPost!, thread: ['Reply one', '  ', 'Reply two'], bioOrReplyNote: '' },
  ...patch,
});
const slideFiles = (p: ContentPack) =>
  p.carousel!.slides.map((_, i) => `renders/b/p/carousel/slide-${String(i + 1).padStart(2, '0')}.jpg`);
const artifacts = (p: ContentPack) => ({
  carousel: { files: slideFiles(p) },
  reels: { outputFile: 'renders/b/p/reel-1080p.mp4' },
});

test('availableTargets lists the posts a pack actually contains', () => {
  assert.deepEqual(availableTargets(pack()), ['x', 'carousel', 'reels']);
  assert.deepEqual(availableTargets(pack({ carousel: undefined, reels: undefined })), ['x']);
});

test('buildPublishPlan makes one post per target with the brand accounts and local media', () => {
  const p = pack();
  const plan = buildPublishPlan(p, brand, artifacts(p));
  assert.deepEqual(plan.problems, []);
  assert.deepEqual(plan.posts.map((post) => [post.target, post.platform, post.accountId]), [
    ['x', 'twitter', 'acc-x'],
    ['carousel', 'instagram', 'acc-ig'],
    ['reels', 'instagram', 'acc-ig'],
  ]);
  const [x, carousel, reels] = plan.posts;
  assert.equal(x.content, p.xPost!.mainPost);
  assert.deepEqual(x.threadItems, ['Reply one', 'Reply two']);
  assert.deepEqual(x.media, []);
  assert.equal(carousel.content, p.carousel!.caption);
  assert.deepEqual(
    carousel.media,
    slideFiles(p).map((path, i) => ({ path, type: 'image', altText: slideAltText(p.carousel!.slides[i]) })),
  );
  assert.equal(reels.content, p.reels!.caption);
  assert.deepEqual(reels.media, [{ path: 'renders/b/p/reel-1080p.mp4', type: 'video' }]);
  assert.deepEqual(reels.platformOptions, { shareToFeed: true });
});

test('buildPublishPlan only includes the chosen targets that the pack has', () => {
  const p = pack({ reels: undefined });
  assert.deepEqual(
    buildPublishPlan(p, brand, artifacts(p), ['carousel', 'reels']).posts.map((post) => post.target),
    ['carousel'],
  );
});

test('buildPublishPlan reports unconnected accounts and missing or stale renders', () => {
  const p = pack({
    carousel: { ...seed.carousel!, renderFingerprint: 'old' },
    xPost: { ...seed.xPost!, mediaPath: 'renders/p/x-card.jpg', renderFingerprint: 'old' },
  });
  const unconnected: BrandProfile = { ...brand, socialAccounts: { ...brand.socialAccounts, zernioIgAccountId: '' } };
  const plan = buildPublishPlan(p, unconnected, { carousel: null, reels: null });
  assert.deepEqual(plan.problems, [
    { target: 'x', code: 'render_stale' },
    { target: 'carousel', code: 'not_connected' },
    { target: 'carousel', code: 'render_missing' },
    { target: 'reels', code: 'not_connected' },
    { target: 'reels', code: 'render_missing' },
  ]);

  const fresh = pack({
    carousel: { ...seed.carousel!, renderFingerprint: carouselFingerprint(seed.carousel!) },
    xPost: { ...seed.xPost!, mediaPath: 'renders/p/x-card.jpg' },
  });
  fresh.xPost!.renderFingerprint = xCardFingerprint(fresh.xPost!);
  const freshPlan = buildPublishPlan(fresh, brand, artifacts(fresh));
  assert.deepEqual(freshPlan.problems, []);
  assert.deepEqual(freshPlan.posts[0].media, [{ path: 'renders/p/x-card.jpg', type: 'image' }]);

  const partial = buildPublishPlan(fresh, brand, { carousel: { files: slideFiles(fresh).slice(1) }, reels: null });
  assert.ok(partial.problems.some((problem) => problem.target === 'carousel' && problem.code === 'render_missing'));
});

test('buildPublishPlan warns that the X reply note is not posted automatically', () => {
  const p = pack({ xPost: { ...seed.xPost!, bioOrReplyNote: 'Link: https://acme.dev' } });
  assert.deepEqual(buildPublishPlan(p, brand, artifacts(p)).warnings, ['reply_note_not_posted']);
  assert.deepEqual(buildPublishPlan(p, brand, artifacts(p), ['carousel']).warnings, []);
});

test('toZernioBody builds the documented v2 body: X thread items carry the root media', () => {
  const p = pack();
  const [x] = buildPublishPlan(p, brand, artifacts(p)).posts;
  const body = toZernioBody({ ...x, media: [{ path: 'renders/p/x.jpg', type: 'image' }] }, ['https://cdn.z/x.jpg'], {
    packId: p.id,
    brandId: brand.id,
    scheduledFor: '2026-12-24T09:00:00.000Z',
  });
  assert.deepEqual(body, {
    content: p.xPost!.mainPost,
    platforms: [
      {
        platform: 'twitter',
        accountId: 'acc-x',
        platformOptions: {
          threadItems: [
            { content: p.xPost!.mainPost, mediaItems: [{ type: 'image', url: 'https://cdn.z/x.jpg' }] },
            { content: 'Reply one' },
            { content: 'Reply two' },
          ],
        },
      },
    ],
    scheduledFor: '2026-12-24T09:00:00.000Z',
    metadata: { packId: p.id, brandId: brand.id, target: 'x' },
    externalId: `${p.id}:x`,
  });

  const single = toZernioBody({ ...x, threadItems: [] }, [], { packId: p.id, brandId: brand.id, scheduledFor: 'T' });
  assert.deepEqual(single.platforms, [{ platform: 'twitter', accountId: 'acc-x' }]);
  assert.equal(single.mediaItems, undefined);
});

test('toZernioBody puts Instagram media and alt text in mediaItems and caps alt text at 1000 characters', () => {
  const p = pack();
  const carousel = buildPublishPlan(p, brand, artifacts(p)).posts[1];
  const long = { ...carousel, media: [{ ...carousel.media[0], altText: 'a'.repeat(1200) }, { path: 'v.mp4', type: 'video' as const }] };
  const body = toZernioBody(long, ['https://cdn.z/1.jpg', 'https://cdn.z/2.mp4'], {
    packId: p.id,
    brandId: brand.id,
    scheduledFor: 'T',
  });
  assert.deepEqual(body.mediaItems, [
    { type: 'image', url: 'https://cdn.z/1.jpg', altText: 'a'.repeat(1000) },
    { type: 'video', url: 'https://cdn.z/2.mp4' },
  ]);
  assert.deepEqual(body.platforms, [{ platform: 'instagram', accountId: 'acc-ig' }]);
  assert.throws(() => toZernioBody(long, ['only-one'], { packId: p.id, brandId: brand.id, scheduledFor: 'T' }));
});

test('buildPublishPlan marks Instagram posts as AI-generated when the pack says it contains realistic AI imagery', () => {
  const p = pack({ aiImagery: true });
  const [x, carousel, reels] = buildPublishPlan(p, brand, artifacts(p)).posts;
  assert.equal(x.platformOptions, undefined, 'X has no such field');
  assert.deepEqual(carousel.platformOptions, { isAiGenerated: true });
  assert.deepEqual(reels.platformOptions, { shareToFeed: true, isAiGenerated: true });
  assert.equal(buildPublishPlan(pack(), brand, artifacts(pack())).posts[1].platformOptions, undefined);
});

test('buildPublishPlan never plans the X post of a trend pack', () => {
  const p = pack({ trendSource: { topic: 'News', title: 'Source', url: 'https://example.com/a' } });
  const plan = buildPublishPlan(p, brand, artifacts(p), ['x', 'carousel']);
  assert.deepEqual(plan.posts.map((post) => post.target), ['carousel']);
  assert.deepEqual(plan.problems, [{ target: 'x', code: 'trend_manual' }]);
});
