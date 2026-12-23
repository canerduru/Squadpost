import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createZernioClient, DEFAULT_ZERNIO_BASE_URL, ZernioError } from './zernioService.ts';

type Call = { method: string; url: string; headers: Record<string, string>; body: unknown };

function fakeFetch(routes: Array<(call: Call) => Response | undefined>) {
  const calls: Call[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const raw = init?.body;
    const body = typeof raw === 'string' ? JSON.parse(raw) : raw instanceof Uint8Array ? `bytes:${raw.byteLength}` : raw;
    const call = { method: init?.method ?? 'GET', url: String(input), headers, body };
    calls.push(call);
    for (const route of routes) {
      const res = route(call);
      if (res) return res;
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  return { impl, calls };
}

const json = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

test('the client targets Zernio API v2 with Bearer auth', async () => {
  assert.equal(DEFAULT_ZERNIO_BASE_URL, 'https://api.zernio.com/v2');
  const { impl, calls } = fakeFetch([() => json(200, { data: [], pagination: { nextCursor: null, hasMore: false } })]);
  await createZernioClient({ apiKey: 'sk_test', fetchImpl: impl }).listAccounts();
  assert.equal(calls[0].url, 'https://api.zernio.com/v2/accounts?limit=100');
  assert.equal(calls[0].headers.authorization, 'Bearer sk_test');
});

test('listAccounts follows the cursor and keeps the fields Squadpost needs', async () => {
  const account = (id: string, platform: string) => ({
    id,
    platform,
    username: `${id}-user`,
    displayName: null,
    status: 'connected',
    profileId: 'p1',
    platformUserId: 'u',
  });
  const { impl, calls } = fakeFetch([
    (c) => (c.url.includes('cursor=c2') ? json(200, { data: [account('b', 'instagram')], pagination: { nextCursor: null, hasMore: false } }) : undefined),
    () => json(200, { data: [account('a', 'twitter')], pagination: { nextCursor: 'c2', hasMore: true } }),
  ]);
  const accounts = await createZernioClient({ apiKey: 'k', baseUrl: 'https://z.test/v2/', fetchImpl: impl }).listAccounts();
  assert.deepEqual(accounts, [
    { id: 'a', platform: 'twitter', username: 'a-user', displayName: null, status: 'connected' },
    { id: 'b', platform: 'instagram', username: 'b-user', displayName: null, status: 'connected' },
  ]);
  assert.equal(calls[1].url, 'https://z.test/v2/accounts?limit=100&cursor=c2');
});

test('uploadMedia creates an upload, PUTs the bytes with their content type, completes it and returns the url', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'squadpost-zernio-'));
  try {
    const file = path.join(dir, 'slide-01.jpg');
    fs.writeFileSync(file, Buffer.from([1, 2, 3, 4]));
    const { impl, calls } = fakeFetch([
      (c) =>
        c.method === 'POST' && c.url.endsWith('/media/uploads')
          ? json(201, { id: 'up1', uploadUrl: 'https://s3.test/put?sig=1', url: 'https://cdn.test/slide-01.jpg', expiresIn: 3600 })
          : undefined,
      (c) => (c.method === 'PUT' ? new Response(null, { status: 200 }) : undefined),
      (c) => (c.url.endsWith('/media/uploads/up1/complete') ? json(200, { id: 'up1', url: 'https://cdn.test/final.jpg', status: 'completed' }) : undefined),
    ]);
    const url = await createZernioClient({ apiKey: 'k', fetchImpl: impl }).uploadMedia(file);
    assert.equal(url, 'https://cdn.test/final.jpg');
    assert.deepEqual(calls[0].body, { filename: 'slide-01.jpg', contentType: 'image/jpeg', size: 4 });
    assert.ok(calls[0].headers['idempotency-key']);
    assert.equal(calls[1].url, 'https://s3.test/put?sig=1');
    assert.equal(calls[1].headers['content-type'], 'image/jpeg');
    assert.equal(calls[1].headers.authorization, undefined, 'the presigned PUT carries no API key');
    assert.equal(calls[1].body, 'bytes:4');
    assert.equal(calls[2].method, 'POST');

    fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
    await assert.rejects(createZernioClient({ apiKey: 'k', fetchImpl: impl }).uploadMedia(path.join(dir, 'notes.txt')), /Unsupported media type/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('createPost sends the body with an Idempotency-Key derived from it, so a retry repeats the same key', async () => {
  const { impl, calls } = fakeFetch([
    () =>
      json(201, {
        id: 'post1',
        status: 'scheduled',
        platforms: [{ id: 'leg1', platform: 'twitter', accountId: 'acc', status: 'pending', platformPostUrl: null }],
      }),
  ]);
  const client = createZernioClient({ apiKey: 'k', fetchImpl: impl });
  const body = {
    content: 'Hello',
    platforms: [{ platform: 'twitter' as const, accountId: 'acc' }],
    scheduledFor: '2026-12-24T09:00:00.000Z',
    metadata: { packId: 'p', brandId: 'b', target: 'x' as const },
    externalId: 'p:x',
  };
  const post = await client.createPost(body);
  await client.createPost(body);
  await client.createPost({ ...body, content: 'Other' });
  assert.deepEqual(post, {
    id: 'post1',
    status: 'scheduled',
    platforms: [{ platform: 'twitter', accountId: 'acc', status: 'pending', platformPostUrl: null, error: null }],
  });
  assert.equal(calls[0].url, 'https://api.zernio.com/v2/posts');
  assert.deepEqual(calls[0].body, body);
  assert.equal(calls[0].headers['idempotency-key'], calls[1].headers['idempotency-key']);
  assert.notEqual(calls[0].headers['idempotency-key'], calls[2].headers['idempotency-key']);
});

test('getPost maps per-platform status, url and error; deletePost treats 404 as already gone', async () => {
  const { impl, calls } = fakeFetch([
    (c) =>
      c.method === 'GET'
        ? json(200, {
            id: 'post1',
            status: 'partial',
            platforms: [
              { platform: 'instagram', accountId: 'ig', status: 'published', platformPostUrl: 'https://instagram.com/p/1' },
              { platform: 'instagram', accountId: 'ig2', status: 'failed', platformPostUrl: null, error: { message: 'Token expired' } },
            ],
          })
        : undefined,
    (c) => (c.method === 'DELETE' && c.url.endsWith('/posts/gone') ? json(404, { error: { code: 'post_not_found', message: 'nope' } }) : undefined),
    (c) => (c.method === 'DELETE' ? json(200, { id: 'post1', deleted: true }) : undefined),
  ]);
  const client = createZernioClient({ apiKey: 'k', fetchImpl: impl });
  const post = await client.getPost('post1');
  assert.deepEqual(post.platforms.map((leg) => [leg.status, leg.platformPostUrl, leg.error]), [
    ['published', 'https://instagram.com/p/1', null],
    ['failed', null, 'Token expired'],
  ]);
  await client.deletePost('post1');
  await client.deletePost('gone');
  assert.equal(calls[1].url, 'https://api.zernio.com/v2/posts/post1');
});

test('errors carry the v2 error code and timeouts become a timeout error', async () => {
  const { impl } = fakeFetch([
    () => json(402, { error: { code: 'insufficient_balance', message: 'Your balance is at or below zero.', retryable: false } }),
  ]);
  const err = await createZernioClient({ apiKey: 'k', fetchImpl: impl })
    .createPost({ content: 'x', platforms: [], scheduledFor: 'T', metadata: { packId: 'p', brandId: 'b', target: 'x' }, externalId: 'p:x' })
    .catch((e) => e);
  assert.ok(err instanceof ZernioError);
  assert.equal(err.status, 402);
  assert.equal(err.code, 'insufficient_balance');
  assert.match(err.message, /balance/);

  const hanging = (async (_input: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
    })) as typeof fetch;
  const timeout = await createZernioClient({ apiKey: 'k', fetchImpl: hanging, timeoutMs: 20 }).getPost('p').catch((e) => e);
  assert.ok(timeout instanceof ZernioError);
  assert.equal(timeout.code, 'timeout');
});
