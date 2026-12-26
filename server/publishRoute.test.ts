import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createBrandDb, type BrandDb } from './db.ts';
import { ZernioError, type ZernioClient } from './zernioService.ts';
import { SEED_BRANDS, SEED_PACKS } from '../src/data/seedData.ts';
import type { BrandProfile, ContentPack } from '../src/types/content.ts';
import type { ZernioCreatePostBody } from '../src/utils/publishPlan.ts';

for (const key of ['GEMINI_API_KEY', 'ZERNIO_API_KEY', 'FAL_KEY', 'TELEGRAM_BOT_TOKEN']) process.env[key] = '';
const { createApp } = await import('../server.ts');

function fakeZernio(opts: { failCreateFor?: string[]; failDelete?: boolean } = {}) {
  const calls = { uploads: [] as string[], creates: [] as ZernioCreatePostBody[], deletes: [] as string[] };
  let next = 0;
  const client: ZernioClient = {
    async listAccounts() {
      return [{ id: 'acc-x', platform: 'twitter', username: 'acme', displayName: 'Acme', status: 'connected' }];
    },
    async uploadMedia(absPath: string) {
      calls.uploads.push(path.basename(absPath));
      return `https://cdn.test/${path.basename(absPath)}`;
    },
    async createPost(body: ZernioCreatePostBody) {
      calls.creates.push(body);
      if (opts.failCreateFor?.includes(body.metadata.target)) {
        throw new ZernioError(402, 'insufficient_balance', 'Zernio POST /posts failed (402): Your balance is at or below zero.');
      }
      next += 1;
      return {
        id: `post-${next}`,
        status: 'scheduled',
        platforms: [{ platform: body.platforms[0].platform, accountId: body.platforms[0].accountId, status: 'pending', platformPostUrl: null, error: null }],
      };
    },
    async getPost(postId: string) {
      return { id: postId, status: 'scheduled', platforms: [] };
    },
    async deletePost(postId: string) {
      calls.deletes.push(postId);
      if (opts.failDelete) throw new ZernioError(0, 'timeout', 'Zernio did not answer within 30 s.');
    },
  };
  return { client, calls };
}

async function startApp(zernio: ZernioClient | null) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'squadpost-publish-test-'));
  const db = createBrandDb(path.join(rootDir, 'data', 'queue.db'));
  const app = createApp({
    db,
    rootDir,
    backupDir: path.join(rootDir, 'data', 'backups'),
    telegramBridge: { getStatus: () => ({ enabled: false }) as never },
    zernioClient: () => zernio,
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    db,
    rootDir,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      db.close();
      fs.rmSync(rootDir, { recursive: true, force: true });
    },
  };
}

const post = (base: string, route: string, body: unknown) =>
  fetch(`${base}${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const connectedBrand = (db: BrandDb): BrandProfile =>
  db.saveBrand({
    ...SEED_BRANDS[0],
    forbiddenWords: [],
    socialAccounts: { ...SEED_BRANDS[0].socialAccounts, zernioXAccountId: 'acc-x', zernioIgAccountId: 'acc-ig' },
  });

const PACK_ID = 'pack-publish';
function savePack(db: BrandDb, patch: Partial<ContentPack> = {}): ContentPack {
  return db.savePack({
    ...SEED_PACKS[0],
    id: PACK_ID,
    brandId: SEED_BRANDS[0].id,
    status: 'approved',
    scheduledFor: undefined,
    xPost: { mainPost: 'We cut onboarding from 42 minutes to 4.', thread: [], bioOrReplyNote: '' },
    reels: undefined,
    ...patch,
  });
}

function renderCarousel(h: { db: BrandDb; rootDir: string }, slideCount: number) {
  const dir = path.join('renders', SEED_BRANDS[0].id, 'pack-publish', 'carousel');
  fs.mkdirSync(path.join(h.rootDir, dir), { recursive: true });
  const files = Array.from({ length: slideCount }, (_, i) => {
    const rel = path.join(dir, `slide-${String(i + 1).padStart(2, '0')}.jpg`);
    fs.writeFileSync(path.join(h.rootDir, rel), `jpeg ${i + 1}`);
    return rel;
  });
  h.db.saveRenderArtifact(PACK_ID, 'carousel', { outputDir: dir, files });
}

test('only approved or scheduled packs can be scheduled', async () => {
  const h = await startApp(null);
  try {
    connectedBrand(h.db);
    for (const status of ['draft', 'rejected', 'posted'] as const) {
      savePack(h.db);
      h.db.updatePackStatus(PACK_ID, status);
      const res = await post(h.base, '/api/publish/schedule', { packId: PACK_ID });
      assert.equal(res.status, 409, status);
      assert.equal((await res.json()).code, 'pack_not_approved');
      assert.equal(h.db.getPack(PACK_ID)!.status, status);
    }
    h.db.updatePackStatus(PACK_ID, 'approved');
    const ok = await post(h.base, '/api/publish/schedule', { packId: PACK_ID });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).mode, 'local-schedule-only');
    assert.equal(h.db.getPack(PACK_ID)!.status, 'scheduled');
  } finally {
    await h.close();
  }
});

test('the route uses the stored brand and saves a sent pack as a content save first', async () => {
  const h = await startApp(null);
  try {
    h.db.saveBrand({ ...SEED_BRANDS[0], forbiddenWords: ['synergy'] });
    const stored = savePack(h.db);

    const injected = await post(h.base, '/api/publish/schedule', {
      packId: PACK_ID,
      pack: { ...stored, xPost: { ...stored.xPost!, mainPost: 'Pure synergy today.' } },
      brand: { ...SEED_BRANDS[0], forbiddenWords: [] },
    });
    assert.equal(injected.status, 400, 'the forbidden word list comes from the database, not the request');
    assert.equal((await injected.json()).code, 'guardrail_blocked');
    assert.equal(h.db.getPack(PACK_ID)!.xPost!.mainPost, 'Pure synergy today.', 'the sent copy was saved first');

    const edited = await post(h.base, '/api/publish/schedule', {
      packId: PACK_ID,
      pack: { ...stored, title: 'Latest title', status: 'draft' },
    });
    assert.equal(edited.status, 200);
    assert.equal(h.db.getPack(PACK_ID)!.title, 'Latest title');
    assert.equal(h.db.getPack(PACK_ID)!.status, 'scheduled', 'a status inside the sent pack is ignored');
  } finally {
    await h.close();
  }
});

test('a live schedule uploads each file once, creates one post per target and records them', async () => {
  const zernio = fakeZernio();
  const h = await startApp(zernio.client);
  try {
    connectedBrand(h.db);
    savePack(h.db);
    renderCarousel(h, SEED_PACKS[0].carousel!.slides.length);

    const res = await post(h.base, '/api/publish/schedule', { packId: PACK_ID, scheduledFor: '2026-12-30T09:00:00.000Z' });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.mode, 'zernio-live');
    assert.equal(body.dispatchedTargets, 2);
    assert.deepEqual(
      body.results.map((r: { target: string; ok: boolean; remoteId: string }) => [r.target, r.ok, r.remoteId]),
      [
        ['x', true, 'post-1'],
        ['carousel', true, 'post-2'],
      ],
    );
    assert.deepEqual(zernio.calls.uploads, ['slide-01.jpg', 'slide-02.jpg', 'slide-03.jpg', 'slide-04.jpg', 'slide-05.jpg']);
    const carouselBody = zernio.calls.creates[1];
    assert.equal(carouselBody.platforms[0].accountId, 'acc-ig');
    assert.equal(carouselBody.mediaItems?.[0].url, 'https://cdn.test/slide-01.jpg');
    assert.equal(carouselBody.scheduledFor, '2026-12-30T09:00:00.000Z');
    assert.equal(h.db.getPack(PACK_ID)!.status, 'scheduled');
    assert.deepEqual(
      h.db.listRemotePosts(PACK_ID).map((r) => [r.target, r.remoteId, r.status]),
      [
        ['carousel', 'post-2', 'scheduled'],
        ['x', 'post-1', 'scheduled'],
      ],
    );
    assert.deepEqual(
      h.db.listPublishLogs(PACK_ID).map((log) => log.mode),
      ['zernio-live', 'zernio-attempt'],
    );

    const again = await post(h.base, '/api/publish/schedule', { packId: PACK_ID, scheduledFor: '2026-12-31T09:00:00.000Z' });
    assert.equal(again.status, 200);
    assert.deepEqual(zernio.calls.deletes, ['post-2', 'post-1'], 'rescheduling cancels the earlier posts first');
    assert.equal(zernio.calls.uploads.length, 5, 'uploaded files are reused by content hash');
    assert.deepEqual(h.db.listRemotePosts(PACK_ID).map((r) => r.remoteId), ['post-4', 'post-3']);
  } finally {
    await h.close();
  }
});

test('a live schedule refuses missing renders and keeps the pack as it was', async () => {
  const zernio = fakeZernio();
  const h = await startApp(zernio.client);
  try {
    connectedBrand(h.db);
    savePack(h.db);
    renderCarousel(h, 2);
    const res = await post(h.base, '/api/publish/schedule', { packId: PACK_ID });
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.code, 'render_missing');
    assert.deepEqual(body.problems, [{ target: 'carousel', code: 'render_missing' }]);
    assert.equal(zernio.calls.creates.length, 0);
    assert.equal(h.db.getPack(PACK_ID)!.status, 'approved');

    const xOnly = await post(h.base, '/api/publish/schedule', { packId: PACK_ID, targets: ['x'] });
    assert.equal(xOnly.status, 200, 'choosing only X skips the carousel render check');
    assert.deepEqual(zernio.calls.creates.map((c) => c.metadata.target), ['x']);
  } finally {
    await h.close();
  }
});

test('a failed target is reported; if every target fails the pack stays approved', async () => {
  const partial = fakeZernio({ failCreateFor: ['x'] });
  const h = await startApp(partial.client);
  try {
    connectedBrand(h.db);
    savePack(h.db);
    renderCarousel(h, SEED_PACKS[0].carousel!.slides.length);
    const res = await post(h.base, '/api/publish/schedule', { packId: PACK_ID });
    assert.equal(res.status, 200);
    const body = await res.json();
    const x = body.results.find((r: { target: string }) => r.target === 'x');
    assert.equal(x.ok, false);
    assert.equal(x.code, 'insufficient_balance');
    assert.equal(h.db.getPack(PACK_ID)!.status, 'scheduled');
    assert.deepEqual(h.db.listRemotePosts(PACK_ID).map((r) => r.target), ['carousel']);
  } finally {
    await h.close();
  }

  const none = fakeZernio({ failCreateFor: ['x', 'carousel'] });
  const h2 = await startApp(none.client);
  try {
    connectedBrand(h2.db);
    savePack(h2.db);
    renderCarousel(h2, SEED_PACKS[0].carousel!.slides.length);
    const res = await post(h2.base, '/api/publish/schedule', { packId: PACK_ID });
    assert.equal(res.status, 502);
    assert.equal((await res.json()).code, 'publish_failed');
    assert.equal(h2.db.getPack(PACK_ID)!.status, 'approved');
    assert.deepEqual(h2.db.listPublishLogs(PACK_ID).map((log) => log.mode), ['zernio-failed', 'zernio-attempt']);
  } finally {
    await h2.close();
  }
});

test('rescheduling never re-sends a target that is already published, and stops if a cancel fails', async () => {
  const zernio = fakeZernio({ failDelete: true });
  const h = await startApp(zernio.client);
  try {
    connectedBrand(h.db);
    savePack(h.db);
    renderCarousel(h, SEED_PACKS[0].carousel!.slides.length);
    h.db.updatePackStatus(PACK_ID, 'scheduled', '2026-12-30T09:00:00.000Z');
    h.db.saveRemotePost({ packId: PACK_ID, target: 'x', remoteId: 'old-x', status: 'published', scheduledFor: '2026-12-30T09:00:00.000Z' });
    h.db.saveRemotePost({ packId: PACK_ID, target: 'carousel', remoteId: 'old-c', status: 'scheduled', scheduledFor: '2026-12-30T09:00:00.000Z' });

    const res = await post(h.base, '/api/publish/schedule', { packId: PACK_ID });
    assert.equal(res.status, 502);
    assert.equal((await res.json()).code, 'remote_cancel_failed');
    assert.deepEqual(zernio.calls.deletes, ['old-c']);
    assert.equal(zernio.calls.creates.length, 0);
    assert.equal(h.db.listRemotePosts(PACK_ID).find((r) => r.target === 'carousel')!.remoteId, 'old-c');
  } finally {
    await h.close();
  }

  const ok = fakeZernio();
  const h2 = await startApp(ok.client);
  try {
    connectedBrand(h2.db);
    savePack(h2.db);
    renderCarousel(h2, SEED_PACKS[0].carousel!.slides.length);
    h2.db.updatePackStatus(PACK_ID, 'scheduled', '2026-12-30T09:00:00.000Z');
    h2.db.saveRemotePost({ packId: PACK_ID, target: 'x', remoteId: 'old-x', status: 'published', scheduledFor: '2026-12-30T09:00:00.000Z' });
    const res = await post(h2.base, '/api/publish/schedule', { packId: PACK_ID });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(ok.calls.creates.map((c) => c.metadata.target), ['carousel']);
    assert.ok(body.warnings.includes('already_published:x'));
  } finally {
    await h2.close();
  }
});

test('dry run returns the exact bodies and problems without calling Zernio or changing the pack', async () => {
  const zernio = fakeZernio();
  const h = await startApp(zernio.client);
  try {
    connectedBrand(h.db);
    savePack(h.db, { xPost: { mainPost: 'We cut onboarding from 42 minutes to 4.', thread: [], bioOrReplyNote: 'https://acme.dev' } });
    const res = await post(h.base, '/api/publish/schedule', { packId: PACK_ID, dryRun: true, scheduledFor: '2026-12-30T09:00:00.000Z' });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.mode, 'dry-run');
    assert.equal(body.live, true);
    assert.deepEqual(body.bodies.map((b: ZernioCreatePostBody) => b.metadata.target), ['x', 'carousel']);
    assert.deepEqual(body.problems, [{ target: 'carousel', code: 'render_missing' }]);
    assert.deepEqual(body.warnings, ['reply_note_not_posted']);
    assert.equal(zernio.calls.creates.length + zernio.calls.uploads.length, 0);
    assert.equal(h.db.getPack(PACK_ID)!.status, 'approved');
    assert.deepEqual(h.db.listPublishLogs(PACK_ID), []);
  } finally {
    await h.close();
  }
});

test('targets without a connected account are skipped; with none connected the pack is scheduled locally', async () => {
  const zernio = fakeZernio();
  const h = await startApp(zernio.client);
  try {
    h.db.saveBrand({
      ...SEED_BRANDS[0],
      forbiddenWords: [],
      socialAccounts: { ...SEED_BRANDS[0].socialAccounts, zernioXAccountId: 'acc-x', zernioIgAccountId: '' },
    });
    savePack(h.db);
    const res = await post(h.base, '/api/publish/schedule', { packId: PACK_ID });
    assert.equal(res.status, 200, 'the unrendered carousel is not checked because it is not connected');
    const body = await res.json();
    assert.deepEqual(zernio.calls.creates.map((c) => c.metadata.target), ['x']);
    assert.ok(body.warnings.includes('not_connected:carousel'));

    h.db.saveBrand({ ...SEED_BRANDS[0], forbiddenWords: [], socialAccounts: { ...SEED_BRANDS[0].socialAccounts, zernioXAccountId: '', zernioIgAccountId: '' } });
    h.db.updatePackStatus(PACK_ID, 'approved');
    h.db.saveRemotePost({ packId: PACK_ID, target: 'x', remoteId: 'post-1', status: 'cancelled', scheduledFor: 'T' });
    const local = await post(h.base, '/api/publish/schedule', { packId: PACK_ID });
    assert.equal((await local.json()).mode, 'local-schedule-only');
    assert.equal(zernio.calls.creates.length, 1);
  } finally {
    await h.close();
  }
});

test('GET /api/publish/accounts lists Zernio accounts, and says when Zernio is not configured', async () => {
  const h = await startApp(fakeZernio().client);
  try {
    const res = await fetch(`${h.base}/api/publish/accounts`);
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).accounts.map((a: { id: string }) => a.id), ['acc-x']);
  } finally {
    await h.close();
  }
  const off = await startApp(null);
  try {
    const res = await fetch(`${off.base}/api/publish/accounts`);
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, 'zernio_not_configured');
  } finally {
    await off.close();
  }
});

function scheduledRemotely(db: BrandDb) {
  connectedBrand(db);
  savePack(db);
  db.updatePackStatus(PACK_ID, 'scheduled', '2026-12-30T09:00:00.000Z');
  db.saveRemotePost({ packId: PACK_ID, target: 'x', remoteId: 'remote-x', status: 'scheduled', scheduledFor: '2026-12-30T09:00:00.000Z' });
  db.saveRemotePost({ packId: PACK_ID, target: 'carousel', remoteId: 'remote-c', status: 'published', scheduledFor: '2026-12-30T09:00:00.000Z' });
}

const send = (base: string, method: string, route: string, body?: unknown) =>
  fetch(`${base}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

test('moving a scheduled pack out of scheduled cancels its pending Zernio posts first', async () => {
  const zernio = fakeZernio();
  const h = await startApp(zernio.client);
  try {
    scheduledRemotely(h.db);
    const res = await send(h.base, 'PATCH', `/api/packs/${PACK_ID}/status`, { status: 'approved' });
    assert.equal(res.status, 200);
    assert.deepEqual(zernio.calls.deletes, ['remote-x'], 'published posts are left alone');
    assert.equal(h.db.listRemotePosts(PACK_ID).find((r) => r.target === 'x')!.status, 'cancelled');
    assert.equal(h.db.getPack(PACK_ID)!.status, 'approved');
  } finally {
    await h.close();
  }
});

test('a failed cancel refuses the status change, the pack delete and the brand delete', async () => {
  const zernio = fakeZernio({ failDelete: true });
  const h = await startApp(zernio.client);
  try {
    scheduledRemotely(h.db);
    const patched = await send(h.base, 'PATCH', `/api/packs/${PACK_ID}/status`, { status: 'rejected' });
    assert.equal(patched.status, 502);
    assert.equal((await patched.json()).code, 'remote_cancel_failed');
    assert.equal(h.db.getPack(PACK_ID)!.status, 'scheduled');

    const deleted = await send(h.base, 'DELETE', `/api/packs/${PACK_ID}`);
    assert.equal(deleted.status, 502);
    assert.ok(h.db.getPack(PACK_ID));

    const brandDeleted = await send(h.base, 'DELETE', `/api/brands/${SEED_BRANDS[0].id}`);
    assert.equal(brandDeleted.status, 502);
    assert.ok(h.db.getBrand(SEED_BRANDS[0].id));
    assert.equal(h.db.listRemotePosts(PACK_ID).find((r) => r.target === 'x')!.status, 'scheduled');
  } finally {
    await h.close();
  }
});

test('deleting a pack or brand with pending Zernio posts cancels them, then deletes', async () => {
  const zernio = fakeZernio();
  const h = await startApp(zernio.client);
  try {
    scheduledRemotely(h.db);
    assert.equal((await send(h.base, 'DELETE', `/api/packs/${PACK_ID}`)).status, 204);
    assert.deepEqual(zernio.calls.deletes, ['remote-x']);
    assert.equal(h.db.getPack(PACK_ID), null);

    scheduledRemotely(h.db);
    assert.equal((await send(h.base, 'DELETE', `/api/brands/${SEED_BRANDS[0].id}`)).status, 204);
    assert.deepEqual(zernio.calls.deletes, ['remote-x', 'remote-x']);
    assert.equal(h.db.getBrand(SEED_BRANDS[0].id), null);
  } finally {
    await h.close();
  }
});

test('without ZERNIO_API_KEY a pack with pending Zernio posts cannot leave scheduled silently', async () => {
  const h = await startApp(null);
  try {
    scheduledRemotely(h.db);
    const res = await send(h.base, 'PATCH', `/api/packs/${PACK_ID}/status`, { status: 'approved' });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).code, 'zernio_not_configured');
    assert.equal(h.db.getPack(PACK_ID)!.status, 'scheduled');
    assert.equal((await send(h.base, 'PATCH', `/api/packs/${PACK_ID}/status`, { status: 'scheduled' })).status, 200);
  } finally {
    await h.close();
  }
});

test('a demo reset cancels pending Zernio posts before wiping the data', async () => {
  const zernio = fakeZernio({ failDelete: true });
  const h = await startApp(zernio.client);
  try {
    scheduledRemotely(h.db);
    const res = await send(h.base, 'POST', '/api/workspace/reset-demo');
    assert.equal(res.status, 502);
    assert.ok(h.db.getPack(PACK_ID), 'nothing is wiped while a post is still scheduled on Zernio');
  } finally {
    await h.close();
  }
});

test('POST /api/publish/sync refreshes remote post states on demand', async () => {
  const zernio = fakeZernio();
  const h = await startApp({
    ...zernio.client,
    async getPost(id: string) {
      return { id, status: 'published', platforms: [{ platform: 'twitter', accountId: 'acc-x', status: 'published', platformPostUrl: 'https://x.com/acme/status/9', error: null }] };
    },
  });
  try {
    scheduledRemotely(h.db);
    const res = await send(h.base, 'POST', '/api/publish/sync');
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).packs.map((p: ContentPack) => [p.id, p.status]), [[PACK_ID, 'posted']]);
    assert.equal(h.db.getPack(PACK_ID)!.status, 'posted');
    assert.equal(h.db.getPack(PACK_ID)!.postedLinks?.x, 'https://x.com/acme/status/9');
  } finally {
    await h.close();
  }
  const off = await startApp(null);
  try {
    const res = await send(off.base, 'POST', '/api/publish/sync');
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, 'zernio_not_configured');
  } finally {
    await off.close();
  }
});

test('a trend pack never sends its X post to Zernio and says so', async () => {
  const zernio = fakeZernio();
  const h = await startApp(zernio.client);
  try {
    h.db.saveBrand({
      ...SEED_BRANDS[0],
      forbiddenWords: [],
      socialAccounts: { ...SEED_BRANDS[0].socialAccounts, zernioXAccountId: 'acc-x', zernioIgAccountId: '' },
    });
    savePack(h.db, { trendSource: { topic: 'News', title: 'Source', url: 'https://example.com/a' } });
    const res = await post(h.base, '/api/publish/schedule', { packId: PACK_ID, targets: ['x'] });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.mode, 'local-schedule-only');
    assert.ok(body.warnings.includes('trend_manual:x'));
    assert.equal(zernio.calls.creates.length, 0);
  } finally {
    await h.close();
  }
});

test('plan entries of the same brand count in the schedule cadence gate', async () => {
  const h = await startApp(null);
  try {
    connectedBrand(h.db);
    savePack(h.db);
    for (const id of ['e1', 'e2', 'e3']) {
      h.db.savePlanEntry({
        id,
        brandId: SEED_BRANDS[0].id,
        platform: 'x',
        status: 'planned',
        plannedFor: '2026-12-30T10:00:00.000Z',
        title: id,
        note: '',
        source: 'plan',
        createdAt: 'c',
        updatedAt: 'u',
      });
    }
    const res = await post(h.base, '/api/publish/schedule', { packId: PACK_ID, scheduledFor: '2026-12-30T09:00:00.000Z', targets: ['x'] });
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.ok(body.risks.some((r: { rule: string }) => r.rule === 'cadence'));
    assert.equal(h.db.getPack(PACK_ID)!.status, 'approved');
  } finally {
    await h.close();
  }
});
